// HTTPS regression for a fresh synthetic exercise only. Compare the rendered
// links against the fixture, independently of portal views and ACL helpers.
import fs from "node:fs";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
const dir = process.env.STATE;
assert.equal(process.env.NODE_EXTRA_CA_CERTS, dir + "/web-localhost.crt");
const db = new DatabaseSync(dir + "/cdc.sqlite", { readOnly: true });
assert.ok(
  db.prepare("select 1 from settings where key='isolated-exercise'").get(),
);
const credentials = JSON.parse(fs.readFileSync(dir + "/konton.json"));
const origin = "https://127.0.0.1:" + Number(process.env.PORT);
const all = db
  .prepare(
    "select i.id,i.ticket,i.visible,t.cid,s.object,s.tlp, c.tlp as classification from iocs i join sightings s on s.ioc=i.id join tickets t on t.id=i.ticket left join classification c on c.ticket=t.id",
  )
  .all();
const customers = Object.keys(credentials).filter((x) => /^kund\d+$/.test(x));
assert.equal(customers.length, 10);
const results = {
  accounts: 0,
  observations: all.length,
  caseLinks: 0,
  detailPages: 0,
  denied: 0,
  graphChecks: 0,
  exports: 0,
};
const path = (x) => "/poc/indicator/" + x.object + "?cid=" + x.cid;
const unique = (xs) => new Set(xs.map(path));
const rendered = (html) =>
  new Set(
    Array.from(
      html.matchAll(/href="(\/poc\/indicator\/[a-f0-9-]+\?cid=C\d+)"/g),
      (x) => x[1],
    ),
  );
try {
  for (const name of ["ti", ...customers]) {
    const cid = name === "ti" ? null : "C" + name.slice(-2);
    const login = await fetch(origin + "/poc/login", {
      method: "POST",
      headers: { origin },
      body: new URLSearchParams({ name, password: credentials[name] }),
      redirect: "manual",
    });
    assert.equal(login.status, 303);
    const cookie = login.headers.get("set-cookie").split(";")[0];
    const get = async (url, status = 200) => {
      const response = await fetch(origin + url, {
        headers: { cookie },
        redirect: "manual",
      });
      assert.equal(response.status, status, name + " " + url);
      const html = await response.text();
      if (status === 404) results.denied++;
      if (cid)
        assert.doesNotMatch(html, /Vintergatan|restricted(?:\.|\[\.\])example/);
      return html;
    };
    const expected = all.filter((x) =>
      cid
        ? x.cid === cid &&
          x.visible &&
          x.tlp !== "TLP:RED" &&
          x.classification !== "TLP:RED"
        : x.classification !== "TLP:RED" ||
          db
            .prepare("select 1 from red where ticket=? and name=?")
            .get(x.ticket, name),
    );
    for (const [client, rows] of Map.groupBy(expected, (x) => x.cid)) {
      assert.deepEqual(
        rendered(await get("/poc/ioc?cid=" + client)),
        unique(rows),
      );
      for (const [ticket, items] of Map.groupBy(rows, (x) => x.ticket)) {
        const html = await get("/poc/cases/" + ticket);
        assert.deepEqual(rendered(html), unique(items));
        assert.equal(
          (html.match(/data-observable=/g) || []).length,
          items.length,
        );
        results.caseLinks += items.length;
      }
    }
    for (const url of unique(expected)) {
      assert.match(await get(url), /id="indicatorText"/);
      results.detailPages++;
    }
    for (const x of all) {
      const node = "i:" + x.id;
      const q = "?node=" + node + "&cid=" + x.cid;
      const allowed = expected.includes(x);
      const raw = await get("/poc/api/graph" + q, allowed ? 200 : 404);
      const exported = await get("/poc/graph/export" + q, allowed ? 200 : 404);
      if (cid && x.cid !== cid) {
        await get("/poc/api/graph?node=" + node + "&cid=" + cid, 404);
      }
      if (allowed) {
        const graph = JSON.parse(raw);
        const snapshot = JSON.parse(exported);
        assert.deepEqual(snapshot.nodes, graph.nodes);
        assert.deepEqual(snapshot.edges, graph.edges);
        assert.equal(snapshot.preferences, undefined);
        if (cid)
          for (const edge of snapshot.edges)
            for (const key of [
              "history",
              "author",
              "created",
              "version",
              "shared",
            ])
              assert.ok(!Object.hasOwn(edge, key));
        results.exports++;
        assert.ok(
          graph.nodes.some(
            (n) => n.id === node && n.url === path(x) + "#obs" + x.id,
          ),
        );
        assert.ok(
          graph.edges.every((e) => e.cid === x.cid && e.ticket === x.ticket),
        );
        results.graphChecks++;
      }
    }
    if (cid) {
      const allowedLinks = unique(expected);
      for (const url of unique(all))
        if (!allowedLinks.has(url)) await get(url, 404);
    }
    await fetch(origin + "/poc/logout", {
      method: "POST",
      headers: { cookie, origin },
      redirect: "manual",
    });
    results.accounts++;
  }
  console.log("PASS", results);
} finally {
  db.close();
}
