import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import https from "node:https";
import { setTimeout as wait } from "node:timers/promises";
import { randomInt } from "node:crypto";

const port = randomInt(21000, 44000),
  origin = "https://127.0.0.1:" + port;
let accounts, ca;
function client() {
  let cookie = "";
  async function request(url, body, status = 200, customOrigin = origin) {
    const file = Buffer.isBuffer(body);
    const data = file
      ? body
      : body
        ? new URLSearchParams(body).toString()
        : null;
    const result = await new Promise((ok, no) => {
      const req = https.request(
        origin + "/poc" + url,
        {
          ca,
          method: body ? "POST" : "GET",
          headers: {
            Cookie: cookie,
            Origin: customOrigin,
            "Content-Type": file
              ? "multipart/form-data; boundary=testBoundary"
              : "application/x-www-form-urlencoded",
          },
        },
        (res) => {
          const chunks = [];
          res.on("data", (chunk) => chunks.push(chunk));
          res.on("end", () => {
            if (res.headers["set-cookie"])
              cookie = res.headers["set-cookie"][0].split(";")[0];
            ok({
              code: res.statusCode,
              cache: res.headers["cache-control"],
              digest: res.headers["x-content-hash"],
              text: Buffer.concat(chunks).toString(),
              location: res.headers.location,
            });
          });
        },
      );
      req.on("error", no);
      req.end(data);
    });
    assert.equal(
      result.code,
      status,
      url + " fick " + result.code + " väntade " + status,
    );
    if (status >= 400)
      assert.doesNotMatch(result.text, /INTERN TEST|CDC-00|privattext/);
    return result;
  }
  return {
    response: (url, status = 200) => request(url, null, status),
    get: async (url, status) => (await request(url, null, status)).text,
    post: (url, body, status = 303, o) => request(url, body, status, o),
    login: (name) => request("/login", { name, password: accounts[name] }, 303),
  };
}
async function lab(ctx) {
  const path = fs.mkdtempSync(os.tmpdir() + "/cdc-poc-");
  let child;
  async function stop() {
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const exited = once(child, "exit");
    child.kill();
    await exited;
  }
  ctx.after(async () => {
    await stop();
    fs.rmSync(path, { recursive: true, force: true });
  });
  async function start() {
    child = spawn(process.execPath, ["server.js"], {
      stdio: "inherit",
      env: {
        ...process.env,
        BIND: "127.0.0.1",
        TLS_PROXY: "0",
        STATE: path,
        PORT: port,
        DNS_NAME: "localhost",
      },
    });
    for (let i = 0; i < 120; i++) {
      if (child.exitCode !== null) throw Error("Testservern avslutades");
      if (fs.existsSync(path + "/web-localhost.crt")) {
        ca = fs.readFileSync(path + "/web-localhost.crt");
        try {
          await client().get("/login", 401);
          accounts = JSON.parse(fs.readFileSync(path + "/konton.json"));
          return;
        } catch (e) {
          if (e.code !== "ECONNREFUSED") throw e;
        }
      }
      await wait(150);
    }
    throw Error("Testservern startade inte");
  }
  await start();
  return { path, start, stop };
}
test("Enterprise isolerad HTTPS", async (ctx) => {
  const { path } = await lab(ctx);
  const a = client(),
    s = client(),
    k = client(),
    l = client(),
    foreign = client();
  await a.login("admin");
  await s.login("soc");
  await k.login("kund01");
  await l.login("las01");
  await foreign.login("kund02");

  const db = new DatabaseSync(path + "/cdc.sqlite");
  const sql = (q, ...args) => db.prepare(q).all(...args);
  ctx.after(() => db.close());
  const irt = client(),
    ti = client(),
    manager = client(),
    other = client();
  await irt.login("irt");
  await ti.login("ti");
  await manager.login("sdm");
  await other.login("cdc");
  const report = {
    title: "RED-KANEL",
    description: "restricted.example",
    cid: "C01",
    priority: "High",
    severity: "Critical",
    tlp: "TLP:RED",
    acl: "ti,irt",
  };
  await ctx.test("RED, uppdragsgräns, arv och snabb återkallelse", async () => {
    await a.post("/access", { name: "soc", acl: "1" });
    await s.post("/new", report);
    const url = "/cases/81";
    const lookup = "/api/options?kind=work&cid=C01&ticket=81&term=";
    await a.get(lookup + "soc", 404);
    await k.get(lookup + "soc", 404);
    assert.deepEqual(JSON.parse(await s.get(lookup + "admin")).rows, []);
    assert.equal(JSON.parse(await s.get(lookup + "irt")).rows[0].value, "irt");
    await s.post(url + "/tag", { person: "admin" }, 404);
    await s.post(
      "/actions/81/shift",
      { recipient: "admin", body: "skift" },
      400,
    );
    for (const u of [s, irt, ti]) assert.match(await u.get(url), /RED-KANEL/);
    await s.post(
      url + "/files",
      Buffer.from(
        '--testBoundary\r\nContent-Disposition: form-data; name="file"; filename="a.txt"\r\nContent-Type: text/plain\r\n\r\nRED-KANEL\r\n--testBoundary--\r\n',
      ),
    );
    await s.post(url + "/assign", {
      team: "SOC",
      kind: "Incident",
      status: "New",
      owner: "soc",
      priority: "High",
      revision: 1,
    });
    await s.post("/actions/81/child", {
      team: "IRT",
      title: "RED-KANEL",
      description: "Underlag",
      kind: "Utredning",
    });
    await ti.get("/cases/82");
    await s.post("/security/81", {
      version: 1,
      owner: "soc",
      acl: "soc,irt",
      tlp: "TLP:RED",
      reason: "Handlagt",
    });
    for (const u of [a, ti, other, manager, k, foreign]) {
      for (const p of [url, url + "/files/1", "/api/cases/81", "/cases/82"])
        await u.get(p, 404);
      for (const p of [
        "/",
        "/cases?search=kanel",
        "/alerts",
        "/ioc",
        "/inbox",
        "/customers/C01",
      ].slice(0, u === foreign ? 5 : 6))
        assert.doesNotMatch(
          await u.get(p),
          /RED-KANEL|restricted(?:\.|\[\.\])example/,
        );
    }
    await a.post("/access", {
      name: "cdc",
      mode: "limited",
      scopeList: "C01:IRT",
    });
    await other.get("/customers/C02", 404);
    await other.get("/cases/9", 404);
    await other.post("/new", { ...report, tlp: "", team: "SOC" }, 403);
    await a.post("/access", { name: "cdc", mode: "all" });
  });
  await ctx.test("Läsaudit, skydd, redaktion och leverans", async () => {
    await k.get("/cases/1");
    await l.get("/cases/1");
    await foreign.get("/cases/1", 404);
    for (const u of [a, k, l, foreign, s]) await u.get("/api/audit", 403);
    assert.throws(() => db.exec("delete from ledger"), /append only/);
    assert.throws(() => db.exec("update ledger set actor='u'"), /append only/);
    await a.post("/access", {
      name: "irt",
      audit: "1",
      release: "1",
      export: "1",
    });
    const events = JSON.parse(await irt.get("/api/audit?q=read"));
    for (const n of ["kund01", "las01"])
      assert.ok(events.some((x) => x.actor === n && x.ticket === 1));
    assert.ok(
      sql("select 1 from ledger where actor='kund02' and action='denied'")
        .length,
    );
    const date = new Date().toISOString().slice(0, 10);
    await k.post("/requests", {
      ticket: "1",
      purpose: "Revision",
      start: date,
      end: date,
    });
    const e = events.find((x) => x.actor === "kund01" && x.ticket === 1);
    await irt.get("/requests?id=1");
    await irt.post("/requests/1", {
      status: "partial",
      include: e.id,
      reason: "=test",
    });
    assert.match(await k.get("/requests/1/csv"), /'=test/);
    assert.doesNotMatch(
      await k.get("/requests/1/csv"),
      /kund01|las01|RED-KANEL/,
    );
    assert.match(await k.get("/requests/1/pdf"), /^%PDF/);
    await foreign.get("/requests/1/pdf", 404);
    await l.get("/requests/1/pdf", 403);
    assert.ok(sql("select 1 from ledger where action='audit.delivery'").length);
  });

  const create = async (kind, fields, who = a) => {
    const res = await who.post("/registry/" + kind, {
      cid: "C01",
      title: "Nord · " + kind,
      ...fields,
    });
    return new URL(res.location, origin).searchParams.get("id");
  };
  await ctx.test(
    "Customer 360, länkar, SLA och kritiska övergångar",
    async () => {
      await a.get("/work?cid=C01");
      await a.get("/registry/tool?cid=C01");
      await s.post("/registry/mandate", { cid: "C01", title: "X" }, 403);
      await a.post(
        "/registry/tool",
        {
          title: "Test",
          cid: "C01",
          instance: "SIEM",
          url: "https://c02.example/",
        },
        403,
      );
      const tool = await create("tool", {
        instance: "SOC",
        url: "https://c01.example/console",
        publish: "yes",
      });
      await k.get("/registry/tool?cid=C02", 404);
      assert.match(await k.get("/work"), /c01.example/);
      assert.doesNotMatch(await foreign.get("/work"), /c01.example/);
      await a.post(
        "/registry/tool",
        { cid: "C01", id: tool, version: "0", title: "old" },
        409,
      );
      for (const [role, p] of [
        ["Incident", "kund01"],
        ["Manager", "cdc"],
        ["Deputy SDM", "sdm2"],
      ])
        await create("contact", { role, person: p });
      const policy = {
        zone: "Europe/Stockholm",
        ack: 5,
        notify: 10,
        resolve: 60,
        pausable: "resolve",
        severity: "Critical",
      };
      await create("sla", policy);
      await a.post(
        "/registry/sla",
        { ...policy, cid: "C01", title: "Overlap" },
        409,
      );
      await s.post("/new", { ...report, title: "Kritisk", tlp: "TLP:AMBER" });
      assert.equal(
        sql("select count(*) n from clocks where ticket=83")[0].n,
        3,
      );
      const jobs = () => sql("select * from jobs where ticket=83");
      for (const name of ["kund01", "cdc", "sdm", "sdm2", "soc"])
        assert.ok(jobs().some((x) => x.recipient === name));
      assert.ok(!jobs().some((x) => x.recipient === "kund02"));
      assert.ok(
        sql(
          "select * from jobs where ticket=81 and recipient='sdm' and state='conflict'",
        ).length,
      );
      const count = jobs().length;
      await s.post("/service/83", { version: 1, severity: "Critical" });
      assert.equal(jobs().length, count);
      await s.post("/service/83", { version: 2, severity: "High" });
      await s.post("/service/83", { version: 3, severity: "Critical" });
      assert.equal(jobs().length, 2 * count);
      await s.post("/service/83", {
        mark: "resolve",
        op: "pause",
        reason: "Kund",
      });
      await s.post("/service/83", {
        mark: "resolve",
        op: "resume",
        reason: "Svar",
      });
      await s.post("/service/83", { mark: "ack", op: "stop" });
      assert.equal(
        sql("select stop from clocks where ticket=83 and mark='notify'")[0]
          .stop,
        null,
      );
      await s.post("/cases/83/post", { body: "Status", mode: "Portal" });
      assert.ok(
        sql("select stop from clocks where ticket=83 and mark='notify'")[0]
          .stop,
      );
      await k.get("/metrics?cid=C02", 404);
      await a.get("/metrics");
      await k.get("/metrics?export=csv");
      await s.post("/cases/83/assign", {
        priority: "High",
        team: "IRT",
        owner: "irt",
        status: "Resolved",
        kind: "Incident",
        revision: 1,
      });
      await k.post("/cases/83/post", { body: "Ny uppgift" });
      assert.equal(
        sql("select cycle from case_meta where ticket=83")[0].cycle,
        2,
      );
      assert.equal(
        sql("select priority from tickets where id=83")[0].priority,
        "High",
      );
    },
  );

  await ctx.test("Kalender, sommartid, fristbrott och beständig kö", () => {
    const { execFileSync } = process.getBuiltinModule("node:child_process");
    execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        [
          "import {calendar,tick,installSLA} from './enterprise/sla.js';import assert from 'node:assert/strict';installSLA()",
          "const d={zone:'Europe/Stockholm',open:'08:00',close:'17:00',days:'1,2,3,4,5',holidays:'2026-03-30'}",
          "assert.equal(calendar(Date.parse('2026-03-27T15:00Z'),120,d),Date.parse('2026-03-31T07:00Z'))",
          "assert.equal(calendar(Date.parse('2026-03-29T00:00Z'),120,{zone:d.zone,days:'7'}),Date.parse('2026-03-29T02:00Z'))",
          "assert.equal(calendar(1000,60,{}),3601000)",
          "const now=Date.now()+86400000;tick(now);tick(now);tick(now+1e6);tick(now+2e6);tick(now+3e6)",
        ].join("\n"),
      ],
      { env: { ...process.env, STATE: path } },
    );
    assert.equal(
      sql("select priority from tickets where id=83")[0].priority,
      "High",
    );
    assert.ok(
      sql("select * from jobs where ticket=83 and state='escalated'").length,
    );
    assert.equal(
      sql(
        "select count(*) n from notices where ticket=83 and cycle=2 and kind like 'SLA ack 100%'",
      )[0].n,
      1,
    );
  });

  await ctx.test(
    "Major Incident och beslut, byte av ledare och två kunduppdateringar",
    async () => {
      for (const name of ["soc", "irt"])
        await a.post("/access", { name, command: 1, approve: 1 });
      const fields = {
        ticket: 83,
        commander: "soc",
        deputy: "irt",
        investigator: "ti",
        contact: "sdm",
        reason: "Stor påverkan",
        impact: "Kritisk",
        facts: "Avbrott",
      };
      const id = await create("major", fields, s);
      await create(
        "major",
        { ...fields, id, version: 1, commander: "irt", deputy: "soc" },
        irt,
      );
      assert.equal(
        sql("select count(*) n from revisions where record=?", id)[0].n,
        2,
      );
      await create(
        "decision",
        {
          ticket: 83,
          basis: "Test",
          person: "irt",
          decided: "2026-12-29T04:30",
          result: "Godkänt",
        },
        irt,
      );
      await s.post(
        "/registry/action",
        {
          title: "Isolera",
          ticket: 83,
          cid: "C01",
          action: "Isolera",
          environment: "Lab",
          state: "Done",
        },
        403,
      );
      for (const body of ["Mottagen", "Återställt"])
        await create(
          "update",
          {
            ticket: 83,
            body,
            audience: "Kund",
            approval: "Approved",
            publish: "yes",
          },
          irt,
        );
      const report = await create(
        "report",
        {
          ticket: 83,
          timeline: "Start",
          impact: "Test",
          result: "Klar",
          approval: "Approved",
          publish: "yes",
        },
        irt,
      );
      assert.match(await k.get("/operations"), /Återställt/);
      assert.doesNotMatch(await foreign.get("/operations"), /Återställt/);
      await k.post("/acknowledge/" + report, {});
      assert.match(await k.get("/document/" + report), /^%PDF/);
      await foreign.get("/document/" + report, 404);
    },
  );

  await ctx.test(
    "Graf, bevakning, korrelation och isolering av relationer",
    async () => {
      await a.post("/access", {
        name: "ti",
        correlate: 1,
        detection: 1,
        approve: 1,
      });
      const x = sql(
        "select i.id,s.object from sightings s join iocs i on i.id=s.ioc where i.ticket=83",
      )[0];
      const detailPath = "/indicator/" + x.object + "?cid=C01",
        key = "o:" + x.object;
      await ti.get(detailPath);
      await k.get(detailPath, 404);
      const red = sql("select i.id from iocs i where i.ticket=81")[0];
      const graph = "/api/graph?cid=C01&node=" + key;
      for (const u of [a, ti, manager, foreign, k]) {
        for (const route of ["/graph", "/api/graph", "/graph/export"])
          await u.get(route + "?cid=C01&node=t:81", 404);
      }
      assert.doesNotMatch(await ti.get(graph), new RegExp("i:" + red.id + '"'));
      await s.get("/graph?cid=C01&node=t:81");
      await ti.post("/cases/83/review", {
        indicator: x.id,
        verdict: "Observerad",
        visible: "yes",
      });
      await k.get(detailPath);
      await foreign.get(detailPath, 404);
      await k.get("/graph/export?cid=C01&node=" + key);
      const watchResult = await ti.post("/watch", {
        cid: "C01",
        node: key,
        kinds: "relation",
      });
      assert.equal(
        watchResult.location,
        "/poc/indicator/" + x.object + "?cid=C01",
      );
      await ti.get(watchResult.location.slice(4));
      assert.deepEqual(JSON.parse(await ti.get(graph)).preferences, [
        {
          node: key,
          audience: "personal",
          kinds: "relation",
          digest: 0,
          channel: null,
        },
      ]);
      assert.deepEqual(JSON.parse(await k.get(graph)).preferences, []);
      assert.equal(
        JSON.parse(await ti.get("/graph/export?cid=C01&node=" + key))
          .preferences,
        undefined,
      );
      const entity = await create(
        "entity",
        { ticket: 83, title: "Orion", type: "Malware", source: "Fixture" },
        ti,
      );
      const b = {
        ticket: 83,
        src: key,
        dst: "r:" + entity,
        kind: "possible",
        direction: "out",
        source: "Analys",
        confidence: 52,
      };
      await ti.post("/relation", b);
      const data = JSON.parse(await ti.get(graph));
      const edge = data.edges.find((e) => e.label === "possible");
      assert.ok(edge);
      await ti.post("/relation", {
        ...b,
        id: edge.id,
        version: 1,
        kind: "confirmed",
      });
      await ti.post("/relation", { ...b, id: edge.id, version: 1 }, 409);
      assert.doesNotMatch(await k.get(graph), /Malware|Orion|Analys/);
      await k.get("/api/graph?node=r:" + entity + "&cid=C01", 404);
      await ti.post("/observe/" + x.id, {
        verdict: "Bekräftad",
        confidence: 83,
        source: "Lab",
        note: "Nytt underlag",
        version: 1,
        expiry: "2099-01-01",
      });
      assert.match(await ti.get(detailPath), /Nytt underlag/);
      assert.doesNotMatch(await k.get(detailPath), /Nytt underlag/);
      await create("adapter", {
        provider: "MISP",
        mode: "Fixture",
        permit: "Lookup",
        until: "2099-01-01",
      });
      await ti.post("/enrich/" + x.id, { provider: "MISP" });
      await ti.post("/enrich/" + x.id, { provider: "MISP" }, 409);
      await ti.post("/enrich/" + red.id, { provider: "MISP" }, 403);
      await ti.get("/intelligence?cid=C01&q=T1071");
      await k.get("/intelligence", 403);
      const { execFileSync } = process.getBuiltinModule("node:child_process");
      execFileSync(
        process.execPath,
        [
          "--input-type=module",
          "-e",
          "import {dispatch} from './enterprise/graph.js';import {processQueue} from './enterprise/ti.js';dispatch();await processQueue()",
        ],
        { env: { ...process.env, STATE: path } },
      );
      const notice = await ti.get("/alerts");
      assert.match(notice, /Bevakning|Watch/);
      assert.match(notice, /Relation(?:ship)? × 1/);
      assert.ok(notice.includes("/poc/indicator/" + x.object));
      assert.match(await ti.get(detailPath), /DNS cluster/);
    },
  );
  await ctx.test(
    "Detection, godkänd täckning och förnyad version",
    async () => {
      const rule = {
        code: "DNS-01",
        platform: "Elastic",
        purpose: "DNS",
        threat: "DNS",
        sources: "Resolver",
        technique: "T1071.004",
        deployment: "Active",
        approval: "Approved",
      };
      const id = await create("detection", rule, ti);
      await create(
        "test",
        {
          rule: id,
          revision: 1,
          tested: "2026-01-01",
          next: "2099-01-01",
          result: "Pass",
          method: "Replay",
          evidence: "LAB",
          approval: "Approved",
        },
        ti,
      );
      assert.match(await k.get("/detection"), /Verified/);
      assert.doesNotMatch(await foreign.get("/detection"), /DNS-01/);
      await create("detection", { ...rule, id, version: 1 }, ti);
      assert.match(await k.get("/detection"), /Unknown/);
      await k.get("/registry/detection?cid=C01", 403);
    },
  );

  await ctx.test(
    "Resurser, frånvaro, överlapp, planering och tidsrapport",
    async () => {
      const slot = {
        person: "soc",
        role: "Day",
        team: "SOC",
        start: "2027-01-03T08:00",
        end: "2027-01-03T16:00",
        zone: "Europe/Stockholm",
        status: "Approved",
        skill: "EDR",
        repeat: 2,
      };
      await create("shift", slot);
      assert.equal(sql("select * from records where kind='shift'").length, 2);
      await a.post(
        "/registry/shift",
        { title: "Duplicate", cid: "C01", ...slot },
        409,
      );
      await s.post(
        "/registry/shift",
        { title: "Duplicate", cid: "C01", ...slot },
        403,
      );
      const plan = await a.get("/capacity?cid=C01&start=2027-01-03");
      assert.match(plan, /Obemannat/);
      assert.match(plan, /Kompetensgap/);
      const entry = {
        team: "SOC",
        area: "EDR",
        level: "Independent",
        person: "soc",
        role: "Primary",
      };
      await create("skill", { ...entry, until: "2000-01-01" });
      const grid = "/registry/skill?team=SOC&q=edr&gap=1";
      assert.match(await a.get(grid), /Saknar täckning/);
      await create("skill", entry);
      await create("skill", { ...entry, role: "Secondary" });
      assert.match(await a.get(grid), /Endast en specialist/);
      await create("skill", { ...entry, person: "ti", role: "Secondary" });
      assert.match(await a.get(grid), /Inga träffar i matrisen/);
      assert.match(await a.get("/registry/skill?q=soc"), /2 personer/);
      assert.doesNotMatch(
        await a.get("/capacity?start=2027-01-03&role=Day&q=annat"),
        /Kompetensgap/,
      );
      await k.get(grid, 403);
      await create("time", {
        team: "SOC",
        person: "soc",
        day: "2027-01-03",
        minutes: 90,
        billable: "Yes",
        state: "Approved",
        ticket: 83,
      });
      assert.match(
        await manager.get("/capacity?cid=C01&start=2027-01-03"),
        /1.5 h/,
      );
      for (const u of [k, l, foreign])
        for (const p of [
          "/capacity",
          "/registry/shift",
          "/registry/skill",
          "/registry/time",
        ])
          await u.get(p, 403);
      await s.get("/registry/skill", 403);
    },
  );

  await ctx.test(
    "Filtrerad graf, export av synliga kanter och återkallad delning",
    async () => {
      const x = sql(
        "select i.id,s.object from sightings s join iocs i on i.id=s.ioc where i.ticket=83",
      )[0];
      const url = "/api/graph?cid=C01&node=o:" + x.object;
      const d = JSON.parse(
        await ti.get(
          url + "&source=Analys&confidence=52&type=Malware&search=Orion",
        ),
      );
      assert.equal(d.edges.length, 1);
      assert.equal(d.edges[0].history.length, 2);
      const e = d.edges[0];
      assert.equal(
        JSON.parse(await ti.get(url + "&confidence=53&source=Analys")).edges
          .length,
        0,
      );
      await k.post(
        "/graph/export",
        { cid: "C01", ids: JSON.stringify([e.id]) },
        404,
      );
      await foreign.post(
        "/graph/export",
        { cid: "C01", ids: JSON.stringify([e.id]) },
        404,
      );
      await ti.post(
        "/graph/export",
        { cid: "C01", ids: JSON.stringify([e.id]) },
        200,
      );
      const b = {
        id: e.id,
        version: e.version,
        ticket: 83,
        kind: "possible",
        direction: "out",
        source: "Analys",
        confidence: 58,
        tlp: "TLP:RED",
      };
      await ti.post("/relation", { ...b, publish: "yes" }, 403);
      await ti.post("/relation", b);
      assert.doesNotMatch(await s.get(url), /Analys/);
      await ti.post("/cases/83/review", {
        indicator: x.id,
        verdict: "Observerad",
      });
      await k.get(url, 404);
      await k.get("/indicator/" + x.object + "?cid=C01", 404);
    },
  );
  await ctx.test(
    "Adapterfel, tre försök, utgånget värde och spärrad anropare",
    async () => {
      const i = sql("select id from iocs where ticket=83")[0].id;
      const policy = {
        provider: "OpenCTI",
        mode: "Failure",
        permit: "Lookup",
        until: "2099-01-01",
      };
      await create("adapter", policy);
      await k.post("/enrich/" + i, { provider: "OpenCTI" }, 403);
      await ti.post("/enrich/" + i, { provider: "OpenCTI" });
      const { execFileSync } = process.getBuiltinModule("node:child_process");
      execFileSync(
        process.execPath,
        [
          "--input-type=module",
          "-e",
          "import {processQueue} from './enterprise/ti.js';for(let n=1;n<=4;n++)await processQueue(Date.now()+n*60000)",
        ],
        { env: { ...process.env, STATE: path } },
      );
      const j = sql(
        "select * from enrich_queue where provider='OpenCTI' and ioc=?",
        i,
      )[0];
      assert.equal(j.status, "failed");
      assert.equal(j.attempts, 3);
      const version = sql("select revision from sightings where ioc=?", i)[0]
        .revision;
      await ti.post("/observe/" + i, {
        version,
        verdict: "Conflicting",
        expiry: "2020-01-01",
        confidence: 40,
        note: "Två källor",
        source: "Lab",
      });
      await ti.post("/enrich/" + i, { provider: "OpenCTI" }, 403);
      await ti.post("/observe/" + i, {
        version: version + 1,
        verdict: "Revoked",
        confidence: 0,
        note: "Avslutad",
        source: "Lab",
      });
      await ti.post("/enrich/" + i, { provider: "OpenCTI" }, 403);
    },
  );
  await ctx.test(
    "Samtidiga ändringar och skydd för sista RED-förvaltare",
    async () => {
      const fields = { title: "Version", instance: "SIEM", cid: "C01" };
      const id = await create("tool", fields);
      const [p, q] = await Promise.allSettled(
        ["v2A", "v2B"].map((title) =>
          a.post("/registry/tool", { ...fields, id, version: 1, title }),
        ),
      );
      assert.equal([p, q].filter((x) => x.status === "fulfilled").length, 1);
      assert.equal(
        sql("select version from records where id=?", id)[0].version,
        2,
      );
      await a.post("/access", { name: "soc", acl: "0" }, 409);
      await a.post("/admin/person", { name: "soc", role: "SOC" }, 409);
      await s.get("/cases/81");
    },
  );

  await ctx.test(
    "Provanslutning, kundavgränsad jakt, granskning och dubblettskydd",
    async () => {
      const provider = "SIEM";
      const policy = await create("adapter", {
        provider,
        mode: "Fixture",
        permit: "Retrospective",
        until: "2099-01-01",
      });
      await k.post("/probe/" + policy, {}, 403);
      await a.post("/probe/" + policy, {});
      assert.match(await a.get("/intelligence?cid=C01"), /Fixture OK/);
      await a.post("/probe/" + policy, {}, 409);
      await s.post("/cases/83/ioc", { value: "203.0.113.97" });
      const ioc = sql(
        "select id from iocs where ticket=83 and value='203.0.113.97'",
      )[0].id;
      const hunt = await create(
        "hunt",
        {
          ticket: 83,
          provider,
          ioc,
          hypothesis: "syntetisk match",
          scope: "Labb",
          start: "2026-03-01T04:30",
          end: "2026-03-02T04:30",
        },
        ti,
      );
      await ti.post("/enrich/" + ioc, { provider, hunt });
      process
        .getBuiltinModule("node:child_process")
        .execFileSync(
          process.execPath,
          [
            "--input-type=module",
            "-e",
            "import {processQueue} from './enterprise/ti.js';await processQueue()",
          ],
          { env: { ...process.env, STATE: path } },
        );
      const j = sql(
        "select id from enrich_queue where status='done' and hunt=?",
        hunt,
      )[0];
      const url = "/matches/" + j.id,
        review = { action: "create", reason: "Kontrollerad labbträff" };
      await foreign.post(url, review, 403);
      await ti.post(url, review);
      const child = sql(
        "select ticket from reviewed_matches where job=?",
        j.id,
      )[0];
      assert.match(
        await ti.get("/cases/" + child.ticket),
        /Kontrollerad labbträff/,
      );
      assert.doesNotMatch(
        await k.get("/cases/" + child.ticket),
        /Kontrollerad labbträff/,
      );
      await foreign.get("/cases/" + child.ticket, 404);
      await ti.post(url, review, 409);
    },
  );

  await ctx.test(
    "Samma värde i flera ärenden röjer ingen dold samobservation",
    async () => {
      const make = async (value) => {
        await k.post("/new", {
          title: "Test av förekomst",
          description: value,
          priority: "High",
          team: "SOC",
          review: "yes",
        });
        return sql(
          "select i.*,s.object from sightings s join iocs i on i.id=s.ioc where i.value=? order by i.id desc",
          value,
        )[0];
      };
      const a = await make("a72.example"),
        b = await make("b72.example");
      await s.post("/cases/" + a.ticket + "/ioc", { value: b.value });
      const p = "/indicator/" + a.object + "?cid=C01";
      assert.match(await ti.get(p), /b72\[\.\]example/);
      assert.doesNotMatch(await k.get(p), /b72(?:\.|\[\.\])example/);
      assert.doesNotMatch(
        await k.get("/api/graph?node=t:" + a.ticket + "&cid=C01"),
        new RegExp("o:" + b.object),
      );
      const hidden = sql(
        "select id from iocs where ticket=? and value=?",
        a.ticket,
        b.value,
      )[0];
      const url = "/cases/" + a.ticket + "/review";
      await ti.post(url, {
        indicator: hidden.id,
        visible: "yes",
        verdict: "Observerad",
      });
      assert.match(await k.get(p), /b72\[\.\]example/);
      await ti.post(url, { indicator: hidden.id, verdict: "Observerad" });
      assert.doesNotMatch(await k.get(p), /b72(?:\.|\[\.\])example/);
    },
  );
  await ctx.test(
    "Teambaserad och kundstyrd bevakning, ingen retroaktiv leverans, gruppering",
    async () => {
      const x = sql(
        "select i.id,i.ticket,s.object from sightings s join iocs i on i.id=s.ioc where i.value='a72.example'",
      )[0];
      const w = {
        cid: "C01",
        node: "o:" + x.object,
        kinds: "assessment",
        digest: "yes",
      };
      await k.post("/watch", { ...w, audience: "team:TI" }, 403);
      await s.post("/watch", { ...w, audience: "team:TI" });
      await s.post("/watch", { ...w, audience: "customer" });
      const dispatch = () =>
        process
          .getBuiltinModule("node:child_process")
          .execFileSync(
            process.execPath,
            [
              "--input-type=module",
              "-e",
              "import {dispatch} from './enterprise/graph.js';dispatch()",
            ],
            { env: { ...process.env, STATE: path } },
          );
      const count = (n) =>
        sql(
          "select count(*) n from alerts where ticket=? and person=? and reason='Indicator digest'",
          x.ticket,
          n,
        )[0].n;
      dispatch();
      assert.equal(count("kund01"), 0);
      for (const verdict of ["Bekräftad", "Observerad"])
        await ti.post("/cases/" + x.ticket + "/review", {
          indicator: x.id,
          visible: "yes",
          verdict,
        });
      dispatch();
      dispatch();
      for (const n of ["kund01", "las01", "ti"]) assert.equal(count(n), 1);
      assert.equal(count("kund02"), 0);
      const digestHtml = await k.get("/alerts");
      assert.match(digestHtml, /Indikatorsammanfattning|Indicator digest/);
      assert.match(digestHtml, /Bedömning × 2|Assessment × 2/);
      assert.ok(digestHtml.includes("/poc/indicator/" + x.object));
      await ti.post("/cases/" + x.ticket + "/review", {
        indicator: x.id,
        verdict: "Observerad",
      });
      assert.doesNotMatch(
        await k.get("/alerts"),
        /Indikatorsammanfattning|Indicator digest/,
      );
    },
  );
  await ctx.test(
    "Progressiv graf med över hundra interna grenar och ingen dold sidmarkör",
    async () => {
      const x = sql(
        "select i.ticket,s.object from sightings s join iocs i on i.id=s.ioc where i.value='b72.example' order by i.id",
      )[0];
      const key = "o:" + x.object;
      const url = "/api/graph?node=" + key + "&cid=C01";
      const before = JSON.parse(await k.get(url));
      for (let i = 0; i < 105; i++)
        await ti.post("/relation", {
          src: key,
          dst: "t:" + x.ticket,
          ticket: x.ticket,
          kind: "possible",
          direction: "out",
          confidence: i % 100,
          source: "Lab " + i,
        });
      assert.deepEqual(JSON.parse(await k.get(url)), before);
      const seen = new Set();
      let cursor = "",
        pages = 0;
      do {
        const data = JSON.parse(
          await ti.get(url + "&source=Lab&after=" + cursor),
        );
        for (const e of data.edges) seen.add(e.id);
        assert.ok(data.edges.length <= 40);
        cursor = data.next;
        assert.ok(++pages <= 3);
      } while (cursor);
      assert.equal(seen.size, 105);
      assert.equal(pages, 3);
    },
  );

  await ctx.test(
    "Tema, täthet, favoriter och behörig startsida följer kontot",
    async () => {
      const p = {
        full: "yes",
        density: "compact",
        theme: "dark",
        landing: "ioc",
        favorites: "cases",
      };
      await k.post("/account/ui", p);
      const second = client();
      assert.equal((await second.login("kund01")).location, "/poc/ioc");
      assert.match(
        await second.get("/account"),
        /data-theme="dark" data-density="compact"/,
      );
      assert.doesNotMatch(await foreign.get("/account"), /data-theme="dark"/);
      for (const landing of [
        "capacity",
        "admin",
        "audit",
        "https://example.com",
      ])
        await k.post("/account/ui", { ...p, landing }, 403);
      await k.post("/account/ui", { ...p, favorites: "admin" }, 403);
      await k.post("/account/ui", { theme: "pink" }, 400);
      await k.post("/account/ui", { theme: "system" }, 200);
      assert.match(await second.get("/"), /data-theme="system"/);
    },
  );

  await ctx.test(
    "Gemensam ISO-jour, helgdag, undantag, överlapp, återgång och sommartid",
    async () => {
      const b = {
        action: "rotation",
        date: "2026-12-28",
        start: "2026-12-28T00:00",
        end: "2027-01-04T00:00",
        team: "IRT",
        role: "Primary",
        person: "irt",
        repeat: 1,
      };
      await k.post("/rota/duty", b, 403);
      await s.post("/rota/duty", b, 403);
      await a.post("/rota/duty", b);
      const pathRoot = path;
      const endpoint = "/api/rota/duty?date=2027-01-01";
      for (const u of [k, l, foreign])
        for (const p of [
          endpoint,
          "/internal",
          "/rota/soc",
          "/capacity?export=csv",
        ])
          await u.get(p, 403);
      const d = JSON.parse(await a.get(endpoint));
      assert.equal(d.week.number, 53);
      assert.equal(d.rows[4].holiday, "Nyårsdagen");
      const x = d.rows[4].items[0];
      const change = {
        ...b,
        shift: x.id,
        action: "exception",
        reason: "Helg",
        person: "ti",
        start: "2027-01-01T10:00",
        end: "2027-01-01T14:00",
      };
      await a.post("/rota/duty", change);
      await a.post("/rota/duty", change, 409);
      const conflict = {
        ...b,
        person: "ti",
        role: "Day",
        team: "SOC",
        start: "2027-01-01T11:00",
        end: "2027-01-01T15:00",
      };
      await a.post("/rota/soc", conflict, 409);
      const rows = JSON.parse(await a.get(endpoint)).rows[4].items;
      assert.deepEqual(
        rows.map((x) => x.who),
        ["irt", "ti", "irt"],
      );
      await a.get("/rota/duty?date=2027-01-01&edit=" + rows[1].override.id);
      await a.get("/internal");
      await s.get("/rota/soc");
      process
        .getBuiltinModule("node:child_process")
        .execFileSync(
          process.execPath,
          [
            "--input-type=module",
            "-e",
            [
              "import {targets} from './enterprise/sla.js';import {instant,week,holiday,policy} from './enterprise/rota.js';import assert from 'node:assert/strict'",
              "const t={id:83,team:'SOC',cid:'C01'};assert.ok(targets(t,instant('2027-01-01T11:00')).schedule.some(x=>x.d.substitute==='ti'))",
              "assert.equal(instant('2027-03-29T00:00')-instant('2027-03-28T00:00'),23*3600000);assert.equal(instant('2027-11-01T00:00')-instant('2027-10-31T00:00'),25*3600000)",
              "assert.throws(()=>instant('2027-03-28T02:30'));assert.throws(()=>instant('2027-10-31T02:30'));assert.equal(week('2027-01-04').number,1);assert.equal(holiday('2027-03-26',policy()),'Långfredag')",
            ].join("\n"),
          ],
          { env: { ...process.env, STATE: pathRoot } },
        );
      await a.post("/rota/duty", {
        ...change,
        id: rows[1].override.id,
        version: 1,
        action: "cancel",
      });
      assert.equal(JSON.parse(await a.get(endpoint)).rows[4].items.length, 1);
      await a.post("/rota/soc", conflict);
      const day = JSON.parse(await a.get("/api/rota/soc?date=2027-01-01"))
        .rows[4].items[0];
      await a.post("/rota/soc", {
        ...change,
        shift: day.id,
        person: "soc",
        start: "2027-01-01T12:00",
      });
      await a.post("/rota/soc", {
        ...conflict,
        role: "Night",
        person: "soc",
        reqCount: 2,
        start: "2027-01-01T22:00",
        end: "2027-01-02T06:00",
        handover: "Night report",
      });
      const url = "/rota/soc?date=2027-01-02&day=1&team=SOC";
      const overnight = JSON.parse(await a.get("/api" + url)).rows;
      assert.equal(overnight.length, 1);
      assert.equal(overnight[0].items[0].range, "00:00–06:00");
      assert.deepEqual(overnight[0].deficits, ["SOC Night"]);
      assert.match(await a.get(url), /Night report/);
      await k.get("/api" + url, 403);
      await a.get("/api/rota/soc?date=2027-02-31", 400);
      const matrix = await a.get("/internal?start=2027-01-01&days=1");
      assert.match(matrix, /href="#day-2027-01-01">1 \/ 1</);
      assert.doesNotMatch(matrix, /href="#day-2027-01-01">[23] \/ 1</);
      await a.post("/registry/time", {
        title: "Utbildning",
        day: "2027-01-01",
        person: "soc",
        team: "SOC",
        minutes: 60,
        billable: "No",
        state: "Approved",
      });
      assert.match(await a.get("/registry/time"), /Utbildning/);
      assert.doesNotMatch(
        await a.get("/work?cid=C01"),
        /registry\/shift[^a-z]/,
      );
    },
  );

  await ctx.test(
    "Communication • scoped audience, approval, revocation, per-contact delivery, reminders and history",
    async () => {
      for (const n of ["admin", "sdm", "soc"])
        db.prepare("insert or replace into grants values(?,?,1)").run(
          n,
          "publish",
        );
      db.prepare(
        "insert or replace into grants values('admin','broadcast',1)",
      ).run();
      const third = client();
      await third.login("kund03");
      for (const cid of ["C01", "C02", "C03"])
        await create("contact", {
          cid,
          role: "Incident",
          channel: "Email",
          person: "kund" + cid.slice(1),
        });
      const form = {
        kind: "banner",
        category: "Important",
        language: "sv",
        title: "Pine-alert <img onerror=alert()>",
        body: "Portal only",
        start: "2025-01-03T10:00",
        end: "2099-12-01T10:00",
        status: "published",
        email: "yes",
      };
      const preview = "/communications/preview";
      const token = async (fields = {}) => {
        const data = new URLSearchParams({ ...form, ...fields });
        data.append("cid", "C01");
        data.append("cid", "C03");
        const html = (await a.post(preview, data, 200)).text;
        assert.doesNotMatch(html, /<img onerror/);
        return html.match(/name="token" value="([^"]+)"/)[1];
      };
      const publish = async (fields = {}) => {
        const ok = { token: await token(fields), confirm: "yes" };
        await k.post("/communications/confirm", ok, 403);
        await a.post("/communications/confirm", ok);
        await a.post("/communications/confirm", ok, 403);
        return sql("select max(id) id from communications")[0].id;
      };
      await a.get("/communications");
      for (const user of [s, irt, ti, k, l])
        await user.get("/communications", 403);
      for (const user of [s, manager])
        await user.post(preview, { ...form, global: "yes" }, 403);
      await a.post(
        preview,
        { ...form, cid: "C01", link: "javascript:alert()" },
        400,
      );
      const id = await publish();
      for (const user of [k, l, third])
        assert.match(await user.get("/cases"), /Pine-alert &lt;img/);
      assert.doesNotMatch(await foreign.get("/"), /Pine-alert/);
      await foreign.get("/messages/" + id, 404);
      assert.deepEqual(
        sql("select person from distribution order by person").map(
          (r) => r.person,
        ),
        ["kund01", "kund03"],
      );
      const send = (mode, offset = 0) =>
        process
          .getBuiltinModule("node:child_process")
          .execFileSync(
            process.execPath,
            [
              "--input-type=module",
              "-e",
              "import {distribute} from './enterprise/comms.js';await distribute(Date.now()+" +
                offset +
                ")",
            ],
            { env: { ...process.env, STATE: path, CDC_COMM_MAIL: mode } },
          );
      send("failure");
      send("failure", 40000);
      send("failure", 120000);
      assert.match(await a.get("/communications?tab=history"), /failed/);
      await a.post("/communications/" + id + "/retry", { version: 1 });
      db.prepare("update users set active=0 where name='kund03'").run();
      send("sink");
      send("sink");
      db.prepare("update users set active=1 where name='kund03'").run();
      const out = sql("select * from mail_sink");
      assert.equal(out.length, 1);
      assert.equal(out[0].person, "kund01");
      assert.doesNotMatch(
        Buffer.from(out[0].data).toString(),
        /kund03|Pine-alert|kund02/,
      );
      await a.get("/communications?edit=" + id);
      const gid = await publish({
        global: "yes",
        title: "Global-411",
        email: "",
      });
      for (let i = 1; i <= 10; i++)
        for (const role of ["kund", "las"]) {
          const u = client();
          await u.login(role + String(i).padStart(2, "0"));
          assert.match(await u.get("/"), /Global-411/);
        }
      db.prepare("update editions set end=? where message=?").run(
        Date.now() - 1,
        gid,
      );
      assert.doesNotMatch(await k.get("/"), /Global-411/);
      const flash = await publish({
        kind: "flash",
        title: "FLASH-488",
        email: "",
      });
      assert.equal(sql("select * from distribution").length, 2);
      assert.match(await k.get("/inbox"), /FLASH-488/);
      assert.match(await k.get("/alerts"), /FLASH-488/);
      assert.doesNotMatch(await foreign.get("/alerts"), /FLASH-488/);
      assert.doesNotMatch(await foreign.get("/inbox"), /FLASH-488/);
      const link = "/messages/" + flash;
      await k.post(link + "/ack", { version: 1 }, 409);
      await l.get(link);
      await l.post(link + "/ack", { version: 1 }, 403);
      await k.get(link);
      await k.post(link + "/ack", { version: 1 });
      await foreign.post(link + "/ack", { version: 1 }, 404);
      assert.deepEqual(
        sql("select cid from receipts_ui where ack is not null").map(
          (r) => r.cid,
        ),
        ["C01"],
      );
      await a.post(
        "/communications/" + flash + "/remind",
        { version: 1, cid: "C02" },
        403,
      );
      await a.post("/communications/" + flash + "/remind", {
        version: 1,
        cid: "C03",
      });
      assert.match(await third.get("/inbox"), /Påminnelse|Reminder/);
      await publish({
        id: flash,
        version: 1,
        kind: "flash",
        title: "Updated-488",
        email: "",
      });
      await k.post(link + "/ack", { version: 1 }, 409);
      await a.post("/communications/" + flash + "/revoke", { version: 2 });
      await third.get(link, 404);
      assert.doesNotMatch(await k.get("/inbox"), /Updated-488|FLASH-488/);
      assert.ok(
        sql("select * from ledger where action='communication.ack'").length,
      );
    },
  );

  await ctx.test(
    "Directory • status review, restricted targets, rollback, replay and session revocation",
    async () => {
      const path = "/admin/status";
      await a.get("/admin/roles");
      await k.get("/admin/roles", 403);
      await k.post(path, { account: "las02", state: 0 }, 403);
      await a.post(path, { account: "admin", state: 0 }, 409);
      await a.post(path, { account: "las02", state: 0, confirm: "none" }, 409);
      const target = client();
      await target.login("las02");
      const rows = [
        ["account", "las02"],
        ["account", "las03"],
        ["state", "0"],
      ];
      async function prepare(list) {
        const { text } = await a.post(path, list, 200);
        return ["confirm", text.match(/name="confirm" value="([a-f0-9]+)"/)[1]];
      }
      const token = await prepare(rows);
      await target.get("/account");
      await a.post(path, [rows[0], rows[2], token], 409);
      const ok = await prepare(rows);
      await a.post(path, [...rows, ok]);
      await target.get("/account", 401);
      await a.post(path, [...rows, ok], 409);
      assert.equal(
        sql("select * from users where name in ('las02','las03') and active=0")
          .length,
        2,
      );
      rows[2][1] = "1";
      await a.post(path, [...rows, await prepare(rows)]);
      assert.equal(
        sql("select * from ledger where action='users.status'").length,
        4,
      );
      await target.login("las02");
    },
  );
  await ctx.test(
    "Groups • tenant, role inheritance, explicit deny, immediate session revocation and RED",
    async () => {
      const url = "/admin/groups";
      await a.get("/admin?type=staff&role=SOC&sort=cid");
      await a.get("/admin?selected=cdc");
      await a.get(url + "?new=yes&cid=C01");
      await k.get(url, 403);
      await s.get(url, 403);
      const b = {
        title: "C01 Granskare",
        cid: "C01",
        member: "las01",
        permission: "request",
      };
      await l.get("/requests", 403);
      for (const member of ["las02", "soc", "admin"])
        await a.post(url, { ...b, member }, 403);
      for (const permission of [
        "acl",
        "scope",
        "approve",
        "broadcast",
        "audit",
      ])
        await a.post(url, { ...b, permission }, 403);
      const id = new URL(
        (await a.post(url, b)).location,
        origin,
      ).searchParams.get("id");
      await l.get("/requests");
      assert.equal(
        sql("select tlp from classification where ticket=81")[0].tlp,
        "TLP:RED",
      );
      await l.get("/cases/81", 404);
      assert.match(
        await a.get(url + "?id=" + id + "&member=las01"),
        /C01 Granskare/,
      );
      assert.match(await a.get("/admin?gid=" + id), /las01/);
      await a.post("/access", { name: "las01", request: "0" });
      await l.get("/requests", 403);
      await a.post("/access", { name: "las01", request: "inherit" });
      await l.get("/requests");
      await a.post(url, { ...b, id, version: 1, archive: "yes" });
      await l.get("/requests", 403);
      await a.post(url, { ...b, id, version: 1 }, 409);
      await a.post(url, { ...b, cid: "", member: "sdm", permission: "hunt" });
      await manager.get("/cases/81", 404);
      await manager.get("/cases/82", 404);
      assert.ok(
        sql("select * from ledger where action='group.archive'").length,
      );
    },
  );

  await ctx.test(
    "Planning • tenant publication, DST, exception, inbox, ACL",
    async () => {
      const b = {
        title: "Intern-Sigma",
        type: "Exercise",
        status: "Planned",
        team: "IRT",
        owner: "admin",
        zone: "Europe/Stockholm",
        start: "2027-03-22T09:00",
        end: "2027-03-22T10:00",
        rule: "weekly",
        count: 3,
      };
      const url = "/calendar";
      await a.get(url + "?new=1");
      await k.get(url + "?new=1", 403);
      await k.post(url, b, 403);
      await a.post(url, b);
      const series = sql("select * from activities order by id");
      assert.equal(series.length, 3);
      assert.equal((series[1].start - series[0].start) / 3600000, 167);
      for (const mode of ["week", "month", "year", "list"])
        assert.match(
          await a.get(url + "?date=2027-03-22&mode=" + mode),
          /Intern-Sigma/,
        );
      const id = series[1].id;
      await a.get(url + "?id=" + id + "&edit=1");
      const change = {
        ...b,
        rule: "once",
        id,
        version: 1,
        title: "Exception",
        start: "2027-03-30T14:00",
        end: "2027-03-30T15:00",
      };
      await a.post(url, change);
      await a.post(url, change, 409);
      assert.equal(
        sql(
          "select count(*) n from activities where data like '%Intern-Sigma%'",
        )[0].n,
        2,
      );
      await k.get("/api/calendar?id=" + id, 404);
      const stamp = (t) => new Date(t).toISOString().slice(0, 16);
      const m = {
        ...b,
        rule: "once",
        zone: "UTC",
        cid: "C01",
        start: stamp(Date.now() + 3600000),
        end: stamp(Date.now() + 7200000),
        type: "Meeting",
        title: "Delta-Meeting",
        status: "Confirmed",
        description: "Internal-Planning",
        attendees: "soc",
        approve: "yes",
        shared: "yes",
      };
      await a.post(url, { ...m, ticket: 81 }, 404);
      await a.post(url, { ...m, approve: "" }, 403);
      const event = new URL(
        (await a.post(url, m)).location,
        origin,
      ).searchParams.get("id");
      await foreign.get("/api/calendar?id=" + event, 404);
      await foreign.get("/calendar?id=" + event, 404);
      const download = "/calendar.ics?id=" + event;
      const ics = await k.get(download);
      assert.match(ics, /SUMMARY:Delta-Meeting/);
      assert.doesNotMatch(
        ics,
        /Internal-Planning|ATTENDEE|Intern-Sigma|soc|admin/,
      );
      await foreign.get(download, 404);
      await k.get("/calendar.ics?id=" + id, 404);
      await a.post("/access", { name: "kund01", export: "0" });
      await k.get(download, 403);
      await a.post("/access", { name: "kund01", export: "inherit" });
      assert.ok(
        sql(
          "select 1 from ledger where action='planning.export' and actor='kund01' and object=?",
          event,
        ).length,
      );
      for (const u of [k, l]) {
        const json = await u.get("/api/calendar?id=" + event);
        assert.match(json, /Delta-Meeting/);
        assert.doesNotMatch(
          json,
          /Internal-Planning|attendees|owner|Intern-Sigma/,
        );
        assert.match(await u.get("/inbox"), /Delta-Meeting/);
        assert.match(await u.get("/alerts"), /Delta-Meeting/);
        await u.post("/calendar/" + event + "/seen", {});
        assert.doesNotMatch(await u.get("/inbox"), /Delta-Meeting/);
      }
      await a.post(url, { ...m, id: event, version: 1, shared: "" });
      await k.get("/calendar?id=" + event, 404);
      await k.get(download, 404);
      const custom = {
        ...b,
        type: "Custom",
        rule: "once",
        allDay: "yes",
        start: "2027-03-28T00:00",
        end: "2027-03-28T00:00",
        title: "Revisionsdag",
        location: "Plan 1, Sal A; övning",
        publicNote:
          "Första raden\r\nATTENDEE:ingen@example.org" + "å".repeat(90),
      };
      await a.post(url, custom, 400);
      await a.post(url, { ...custom, category: "Larmövning" });
      const days = await a.get(
        "/calendar.ics?category=Larm%C3%B6vning&date=2027-03-01&mode=month",
      );
      assert.match(days, /DTSTART;VALUE=DATE:20270328/);
      assert.match(days, /DTEND;VALUE=DATE:20270329/);
      assert.doesNotMatch(days, /\r\nATTENDEE:|Intern-Sigma|Delta-Meeting/);
      assert.ok(days.includes("Plan 1\\, Sal A\\; övning"));
      assert.ok(days.split("\r\n").every((l) => Buffer.byteLength(l) <= 75));
      assert.ok(days.replaceAll("\r\n ", "").includes("å".repeat(90)));
      await k.get("/calendar.ics?category=Larm%C3%B6vning", 403);
      assert.doesNotMatch(
        await k.get("/calendar?date=2027-03-01"),
        /Larmövning|Revisionsdag/,
      );
      assert.match(await a.get("/calendar?date=2027-03-01"), /Larmövning/);
    },
  );

  await ctx.test(
    "Overview • drilldowns, scoped timer filters and return links",
    async () => {
      const pick = async (client, params) => {
        const home = await client.get("/?" + params);
        const links = [
          ...home.matchAll(
            /class="stat" href="\/poc(\/cases\?[^"]*segment=[^"]+)"><span>[^<]+<\/span><strong>(\d+)<\/strong>/g,
          ),
        ];
        assert.equal(links.length, 5);
        for (const [, raw, expected] of links) {
          const url = raw.replaceAll("&amp;", "&");
          const html = await client.get(url);
          assert.equal(
            (html.match(/<tr><td><a href="\/poc\/cases\//g) || []).length,
            Number(expected),
            url,
          );
        }
      };
      await pick(s, "cid=C01&days=30&severity=Critical");
      await pick(a, "cid=C01&status=open");
      const q = "/cases?cid=C01&severity=Critical&sort=sla&dir=asc";
      const html = await s.get(q);
      assert.match(html, /aria-sort="ascending"/);
      assert.match(
        html,
        /\/cases\/81\?cid=C01&amp;severity=Critical&amp;sort=sla&amp;dir=asc/,
      );
      assert.match(
        await s.get("/cases/81?" + q.split("?")[1]),
        /cases\?cid=C01&amp;severity=Critical&amp;sort=sla&amp;dir=asc/,
      );
      for (const user of [k, l, foreign, a, manager]) {
        const html = await user.get(q.replace("cid=C01&", ""));
        assert.doesNotMatch(html, /RED-KANEL|\/cases\/81\?/);
      }
      const cust = await k.get("/work");
      assert.doesNotMatch(
        cust,
        /Intern-Sigma|Delta-Meeting|\/registry\/shift|\/registry\/skill/,
      );
      assert.match(cust, /\/poc\/metrics\?cid=C01/);
      assert.doesNotMatch(
        await k.get("/"),
        /name="service"|opsStats|\/poc\/rota\//,
      );
      assert.match(await s.get("/cases/81"), /id="decisions"/);
    },
  );

  await ctx.test(
    "SIEM/EDR • bound intake, ACL before notification, replay and denied switch",
    async () => {
      const url = "/integrations/intake";
      for (const u of [k, l, manager, s]) {
        await u.get("/integrations?cid=C01", 403);
        await u.post(url, { cid: "C01" }, 403);
      }
      const ids = [];
      for (const provider of ["SIEM", "EDR"]) {
        const policy = await create("adapter", {
          provider,
          mode: "Fixture",
          permit: "Retrospective",
          intake: "Yes",
          until: "2099-12-30",
        });
        const b = {
          cid: "C01",
          policy,
          version: 1,
          external: "EX-129",
          severity: "Critical",
          title: "Restricted-AL129",
          description: "Exercise alert at 192.0.2.199",
        };
        await a.post(url, { ...b, cid: "C02" }, 403);
        await a.post(url, { ...b, version: 0 }, 409);
        await a.post(url, { ...b, external: "https://bad.example" }, 400);
        const res = await a.post("/api" + url, b, 200);
        const { id } = JSON.parse(res.text);
        ids.push(id);
        assert.equal((await a.post(url, b)).location, "/poc/cases/" + id);
        assert.deepEqual(
          sql("select name from red where ticket=?", id).map((x) => x.name),
          ["admin"],
        );
        assert.equal(sql("select * from iocs where ticket=?", id).length, 1);
        assert.equal(
          sql(
            "select * from jobs where ticket=? and state='queued' and recipient!='admin'",
            id,
          ).length,
          0,
        );
        for (const u of [s, k, l, other, foreign])
          await u.get("/cases/" + id, 404);
      }
      assert.notEqual(ids[0], ids[1]);
      assert.equal(
        sql("select * from alert_intake where external='EX-129'").length,
        2,
      );
      assert.match(await a.get("/integrations?cid=C01"), /Restricted-AL129/);
      assert.doesNotMatch(
        await a.get("/integrations?cid=C02"),
        /Restricted-AL129/,
      );
      assert.doesNotMatch(await k.get("/alerts"), /Restricted-AL129/);
    },
  );
  await ctx.test(
    "Channels • durable failure, cancelled destination, local delivery and no duplicate",
    async () => {
      const contact = await create("contact", {
        role: "Incident",
        person: "kund01",
        channel: "Chat",
      });
      const escalation = await create("escalation", {
        severity: "Critical",
        recipient: contact,
        channel: "Chat",
        step: 1,
        wait: 60,
      });
      const run = (mode, delta = 0) =>
        process
          .getBuiltinModule("node:child_process")
          .execFileSync(
            process.execPath,
            [
              "--input-type=module",
              "-e",
              "import {tick} from './enterprise/sla.js';tick(Date.now()+" +
                delta +
                ")",
            ],
            { env: { ...process.env, STATE: path, CDC_CHAT: mode } },
          );
      const make = async () => {
        await a.post("/new", {
          cid: "C01",
          team: "SOC",
          severity: "Critical",
          priority: "High",
          tlp: "TLP:AMBER",
          title: "INTERN TEST",
          description: "Restricted-channel-data",
        });
        return sql("select max(id) id from tickets")[0].id;
      };
      const rows = (id) =>
        sql(
          "select c.state,c.tries,c.job from channel_jobs c join jobs j on j.id=c.job where j.ticket=? and c.channel='Chat'",
          id,
        );
      const first = await make();
      run("failure");
      assert.equal(rows(first)[0].state, "retry");
      db.prepare("update users set active=0 where name='kund01'").run();
      run("sink", 45000);
      db.prepare("update users set active=1 where name='kund01'").run();
      assert.equal(rows(first)[0].state, "cancelled");
      const id = await make();
      run("sink");
      run("sink");
      const results = sql(
        "select payload from channel_sink where job=?",
        rows(id)[0].job,
      );
      assert.equal(results.length, 1);
      assert.doesNotMatch(
        results[0].payload,
        /Restricted-channel-data|INTERN TEST|C01|kund01/,
      );
      assert.match(results[0].payload, /\/poc\/cases\//);
      const denied = sql(
        "select q.job from channel_jobs q join jobs j on j.id=q.job join classification c on c.ticket=j.ticket where c.tlp='TLP:RED'",
      );
      assert.equal(denied.length, 0);
    },
  );
  await ctx.test(
    "Communication • archived contents purged once after 90 days",
    () => {
      const id = sql("select min(id) id from communications")[0].id;
      db.prepare("update editions set end=? where message=?").run(
        Date.now() - 91 * 86400000,
        id,
      );
      const { execFileSync } = process.getBuiltinModule("node:child_process");
      execFileSync(
        process.execPath,
        [
          "--input-type=module",
          "-e",
          "import {purge} from './enterprise/comms.js';purge();purge()",
        ],
        { env: { ...process.env, STATE: path } },
      );
      for (const table of [
        "mail_sink",
        "receipts_ui",
        "distribution",
        "audience",
      ])
        assert.equal(
          sql("select * from " + table + " where message=?", id).length,
          0,
        );
      assert.equal(
        sql("select data from editions where message=?", id)[0].data,
        "{}",
      );
      assert.equal(
        sql(
          "select * from ledger where action='communication.retention' and object=?",
          String(id),
        ).length,
        1,
      );
    },
  );

  await ctx.test(
    "Bevakning • kanalval, återkallad mottagare, dubblettskydd och återförsök",
    async () => {
      const x = sql(
        "select i.id,i.ticket,s.object from sightings s join iocs i on i.id=s.ioc where i.value='a72.example'",
      )[0];
      const b = {
        cid: "C01",
        node: "o:" + x.object,
        kinds: "assessment",
        channel: "Chat",
      };
      const url = "/api/graph?node=" + b.node + "&cid=C01";
      await s.post("/watch", { ...b, audience: "team:TI" }, 403);
      await ti.post("/watch", { ...b, channel: "unsafe" }, 403);
      await ti.post("/watch", b);
      const pref = JSON.parse(await ti.get(url)).preferences.find(
        (w) => w.node === b.node && w.audience === "personal",
      );
      assert.equal(pref.channel, "Chat");
      const run = (mode, offset) =>
        process
          .getBuiltinModule("node:child_process")
          .execFileSync(
            process.execPath,
            [
              "--input-type=module",
              "-e",
              "import {dispatch} from './enterprise/graph.js';dispatch(Date.now()+" +
                offset +
                ")",
            ],
            { env: { ...process.env, STATE: path, CDC_CHAT: mode } },
          );
      const jobs = () =>
        sql(
          "select w.* from watch_outbox w join alerts a on a.id=w.alert where a.person='ti' and a.ticket=? order by alert",
          x.ticket,
        );
      const change = async (verdict) =>
        ti.post("/cases/" + x.ticket + "/review", {
          indicator: x.id,
          verdict,
          visible: "yes",
        });
      await change("Bekräftad");
      run("failure", 0);
      assert.equal(jobs()[0].state, "retry");
      await ti.post("/watch", { node: b.node, cid: b.cid });
      run("sink", 60000);
      assert.equal(jobs()[0].state, "cancelled");
      assert.equal(jobs()[0].delivered, null);
      await ti.post("/watch", b);
      await change("Observerad");
      run("sink", 0);
      run("sink", 60000);
      assert.deepEqual(
        jobs().map((j) => j.state),
        ["cancelled", "sink"],
      );
      assert.equal(jobs()[1].tries, 1);
      assert.match(await ti.get("/alerts"), /Mottagen lokalt|Received locally/);
      assert.doesNotMatch(
        await k.get("/alerts"),
        /Mottagen lokalt|Received locally/,
      );
      await ti.post("/watch", { node: b.node, cid: b.cid });
    },
  );
  await ctx.test(
    "Graf • avvisa ogiltiga urval och kontrollera hela exporten före loggning",
    async () => {
      const url = "/api/graph?node=t:83&cid=C01";
      for (const params of [
        "confidence=101",
        "source=a&source=b",
        "end=2027-02-31",
        "start=2027-09-11&end=2027-09-01",
      ])
        await ti.get(url + "&" + params, 400);
      for (const ids of ["bad", "[{}]", "[null]"])
        await ti.post("/graph/export", { cid: "C01", ids }, 400);
      const publicId = JSON.parse(await ti.get(url)).edges[0].id;
      const secret = sql("select id from relations where ticket=81 limit 1")[0]
        .id;
      const exports = () =>
        sql(
          "select count(*) n from ledger where action='graph.export' and object=?",
          publicId,
        )[0].n;
      const before = exports();
      await ti.post(
        "/graph/export",
        { cid: "C01", ids: JSON.stringify([publicId, secret]) },
        404,
      );
      assert.equal(exports(), before);
      const out = await ti.post(
        "/graph/export",
        { cid: "C01", ids: JSON.stringify([publicId, publicId]) },
        200,
      );
      assert.equal(JSON.parse(out.text).edges.length, 1);
      assert.equal(exports(), before + 1);
    },
  );

  await ctx.test(
    "Audit • objektpolicy före paginering, intern export och indragna rättigheter",
    async () => {
      const secret = sql(
        "select id from relations where ticket=83 and tlp='TLP:RED' and automatic=0",
      )[0].id;
      const url = "/api/audit?cid=C01&q=" + secret;
      assert.deepEqual(JSON.parse(await irt.get(url)), []);
      assert.ok(!(await irt.get(url + "&format=csv")).includes(secret));
      await a.post("/access", { name: "ti", audit: "1", export: "1" });
      assert.ok(JSON.parse(await ti.get(url)).some((e) => e.object === secret));
      assert.ok((await ti.get(url + "&format=csv")).includes(secret));
      assert.match(
        await ti.get("/audit?cid=C01&format=pdf&q=graph.relation"),
        /^%PDF/,
      );
      await a.post("/access", { name: "ti", export: "0" });
      await ti.get(url + "&format=csv", 403);
      await a.post("/access", {
        name: "ti",
        audit: "inherit",
        export: "inherit",
      });
      await ti.get(url, 403);
      await k.get("/audit?format=csv", 403);
      await a.post("/access", { name: "soc", request: "1" });
      await s.get("/requests", 403);
      await a.post("/access", { name: "soc", request: "inherit" });
      await a.post("/access", { name: "kund01", export: "0" });
      for (const format of ["pdf", "csv"])
        await k.get("/requests/1/" + format, 403);
      await a.post("/access", { name: "kund01", export: "inherit" });
      assert.ok(
        sql("select count(*) n from ledger where action='audit.export'")[0].n >=
          3,
      );
    },
  );

  await ctx.test(
    "Sökning länkar till rätt kund och en RED-observation behåller sin egen klassning",
    async () => {
      const x = sql(
        "select i.value,s.object from sightings s join iocs i on i.id=s.ioc where i.value='b72.example' and i.visible=1",
      )[0];
      assert.ok(x);
      const path = "/cases?search=" + encodeURIComponent(x.value);
      const link = "/poc/indicator/" + x.object + "?cid=C01";
      assert.ok((await k.get(path)).includes(link));
      assert.ok(!(await foreign.get(path)).includes(link));
      assert.ok(
        (await k.get("/ioc?search=" + encodeURIComponent(x.value))).includes(
          link,
        ),
      );
      await s.post("/new", {
        ...report,
        title: "Skyddad analys",
        description: "Manuellt tillagd observation",
        manual: "private-signal.example",
      });
      const item = sql(
        "select i.id,i.ticket,s.object,m.version from iocs i join sightings s on s.ioc=i.id join case_meta m on i.ticket=m.ticket where i.value='private-signal.example'",
      )[0];
      const review = "/cases/" + item.ticket + "/review";
      const share = {
        indicator: item.id,
        verdict: "Observerad",
        visible: "yes",
      };
      await s.post(review, share, 403);
      await s.post("/security/" + item.ticket, {
        tlp: "TLP:AMBER",
        version: item.version,
        reason: "Dela sammanfattningen, behåll skydd på observationen",
      });
      await s.post(review, share, 403);
      const uri = "/indicator/" + item.object + "?cid=C01";
      await k.get(uri, 404);
      await s.get(uri);
      for (const url of [
        "/ioc",
        "/cases/" + item.ticket,
        "/cases?search=private-signal",
        "/api/graph?node=t:" + item.ticket + "&cid=C01",
      ])
        assert.ok(!(await k.get(url)).includes(item.object));
      assert.ok(
        (await s.get("/cases?search=private-signal")).includes("/poc" + uri),
      );
    },
  );

  await ctx.test(
    "Tre länkade objekttyper bildar en cykel utan dubbletter eller delning med kund",
    async () => {
      await k.post("/new", {
        title: "Observation hos kund",
        description: "cycle-link.example",
        priority: "High",
        team: "SOC",
        review: "yes",
      });
      const x = sql(
        "select i.*,s.object from sightings s join iocs i on i.id=s.ioc where i.value='cycle-link.example'",
      )[0];
      const keys = ["o:" + x.object, "i:" + x.id, "t:" + x.ticket];
      const url = (key) => "/api/graph?node=" + key + "&cid=C01";
      const baseline = await Promise.all(keys.map((id) => k.get(url(id))));
      await ti.post("/relation", {
        src: keys[2],
        dst: keys[0],
        ticket: x.ticket,
        kind: "possible",
        direction: "out",
        confidence: 46,
        source: "Korrelation",
      });
      const nodes = new Set(),
        edges = new Set();
      for (const id of keys) {
        const graph = JSON.parse(await ti.get(url(id)));
        assert.equal(graph.next, null);
        assert.equal(graph.edges.length, 2);
        assert.equal(graph.nodes.length, 3);
        for (const node of graph.nodes) nodes.add(node.id);
        for (const e of graph.edges) edges.add(e.id);
        await foreign.get(url(id), 404);
      }
      assert.deepEqual(nodes, new Set(keys));
      assert.equal(edges.size, 3);
      assert.deepEqual(
        await Promise.all(keys.map((id) => k.get(url(id)))),
        baseline,
      );
    },
  );
});

test("Kritisk kö över omstart", async (ctx) => {
  const { path, start, stop } = await lab(ctx);
  const db = new DatabaseSync(path + "/cdc.sqlite", { readOnly: true });
  ctx.after(() => db.close());
  const rows = (q, ...args) => db.prepare(q).all(...args);
  const admin = client(),
    customer = client();
  await admin.login("admin");
  async function save(kind, data) {
    const res = await admin.post("/registry/" + kind, {
      cid: "C01",
      title: kind,
      ...data,
    });
    return new URL(res.location, origin).searchParams.get("id");
  }
  const stamp = (delta) =>
    new Date(Date.now() + delta).toISOString().slice(0, 16);
  const shift = {
    cid: "",
    person: "irt",
    team: "IRT",
    role: "Primary",
    status: "Approved",
    start: stamp(-3600000),
    end: stamp(3600000),
    zone: "UTC",
  };
  const duty = await save("shift", shift);
  const backup = await save("contact", { role: "Backup", person: "admin" });
  const expired = await save("contact", {
    role: "Backup",
    person: "las01",
    until: "2000-01-01",
  });
  const routes = [];
  for (const channel of ["Chat", "Email"]) {
    const recipient = await save("contact", {
      role: "Incident",
      person: "kund01",
      channel,
    });
    const policy = {
      severity: "Critical",
      recipient,
      channel,
      wait: 1,
      step: 1,
      backup,
    };
    routes.push({ ...policy, id: await save("escalation", policy) });
    await save("escalation", { ...policy, step: 2, backup: expired });
  }
  const action = { action: "Isolera", environment: "Lab", service: "SOC" };
  const mandate = await save("mandate", { ...action, decision: "Allowed" });
  const make = async () => {
    const res = await admin.post("/new", {
      cid: "C01",
      team: "SOC",
      severity: "Critical",
      priority: "High",
      tlp: "TLP:AMBER",
      title: "INTERN TEST",
      description: "Restricted-channel-data",
    });
    return Number(res.location.split("/").at(-1));
  };
  const retry = await make(),
    ack = await make(),
    red = await make(),
    lower = await make();
  const job = (ticket, recipient = "kund01") =>
    rows(
      "select * from jobs where ticket=? and recipient=? and kind='Critical'",
      ticket,
      recipient,
    )[0];
  const alerts = (ticket, reason = "Critical · ACK") =>
    rows(
      "select person from alerts where ticket=? and reason=? order by person",
      ticket,
      reason,
    ).map((x) => x.person);
  const audit = (ticket, action) =>
    rows(
      "select result,meta,actor from ledger where ticket=? and object=? and action=? order by rowid",
      ticket,
      String(job(ticket).id),
      action,
    );
  const sink = (ticket) =>
    rows(
      "select channel,attempt from channel_sink where job=? order by attempt,channel",
      job(ticket).id,
    ).map((x) => [x.channel, x.attempt]);
  assert.equal(job(retry, "irt").state, "queued");
  await save("shift", { ...shift, id: duty, version: 1, substitute: "ti" });
  const previous = client();
  await previous.login("irt");
  await previous.post("/service/" + retry, { job: job(retry, "irt").id }, 403);
  await stop();
  const base = Date.now();
  function run(offset, mode = "sink") {
    execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        "import {tick} from './enterprise/sla.js';tick(" +
          (base + offset) +
          ")",
      ],
      {
        env: {
          ...process.env,
          STATE: path,
          CDC_CHAT: mode,
          CDC_COMM_MAIL: mode,
        },
      },
    );
  }
  run(0, "failure");
  await ctx.test(
    "Ny jour får en portalnotis, gammal jour och annan kund får ingen",
    () => {
      assert.equal(job(retry, "irt").state, "conflict");
      assert.equal(alerts(retry).filter((n) => n === "ti").length, 1);
      assert.equal(alerts(retry).filter((n) => n === "kund01").length, 1);
      assert.ok(!alerts(retry).some((n) => ["irt", "kund02"].includes(n)));
      assert.equal(job(retry, "ti").created, job(retry).created);
    },
  );
  await start();
  await admin.login("admin");
  await customer.login("kund01");
  await ctx.test(
    "Kvittens är personlig och stoppar båda kanalerna",
    async () => {
      const body = { job: job(ack).id };
      await admin.post("/service/" + ack, body, 403);
      await customer.post("/service/" + ack, body);
      await customer.post("/service/" + ack, body, 403);
    },
  );
  await admin.post("/security/" + red, {
    version: 1,
    tlp: "TLP:RED",
    owner: "admin",
    acl: "admin",
    reason: "Avgränsa",
  });
  await customer.get("/cases/" + red, 404);
  await admin.post("/service/" + lower, { version: 1, severity: "High" });
  await ctx.test(
    "Indraget responsmandat spärrar åtgärden separat från kvittens",
    async () => {
      await admin.post("/access", { name: "irt", command: 1 });
      await admin.post("/cases/" + retry + "/assign", {
        priority: "High",
        team: "SOC",
        owner: "soc",
        status: "New",
        kind: "Incident",
        revision: 1,
      });
      await save("major", {
        ticket: retry,
        commander: "admin",
        deputy: "irt",
        reason: "Test",
        impact: "Test",
      });
      const plan = {
        ticket: retry,
        action: action.action,
        environment: action.environment,
        mandate,
      };
      const id = await save("action", { ...plan, state: "Planned" });
      await save("mandate", {
        ...action,
        id: mandate,
        version: 1,
        decision: "Forbidden",
      });
      await admin.post(
        "/registry/action",
        { ...plan, cid: "C01", title: "Test", id, version: 1, state: "Done" },
        403,
      );
      assert.equal(
        rows("select version from records where id=?", id)[0].version,
        1,
      );
    },
  );
  await stop();
  run(30000, "failure");
  run(60000);
  run(90000);
  run(90000);
  await ctx.test(
    "Omstart efter kvittens, RED och sänkt allvar stoppar fortsatt leverans",
    () => {
      for (const [ticket, reason] of [
        [ack, "ack"],
        [red, "restricted"],
        [lower, "cancelled"],
      ]) {
        assert.deepEqual(sink(ticket), []);
        assert.equal(alerts(ticket).filter((n) => n === "kund01").length, 1);
        for (const channel of ["Chat", "Email"]) {
          const events = audit(ticket, "channel." + channel);
          assert.deepEqual(
            events.map((x) => x.result),
            ["retry", "cancelled"],
          );
          assert.equal(JSON.parse(events.at(-1).meta).reason, reason);
        }
      }
      assert.deepEqual(
        audit(ack, "notification.ack").map((x) => x.actor),
        ["kund01"],
      );
      assert.equal(job(red).state, "conflict");
      assert.equal(job(lower).state, "cancelled");
    },
  );
  await ctx.test("En ny påminnelse ersätter äldre kanalåterförsök", () => {
    assert.deepEqual(sink(retry), [
      ["Chat", 2],
      ["Email", 2],
    ]);
    for (const channel of ["Chat", "Email"]) {
      const cancelled = audit(retry, "channel." + channel).filter(
        (e) => e.result === "cancelled",
      );
      assert.deepEqual(
        cancelled.map((e) => JSON.parse(e.meta)),
        [{ attempt: 1, reason: "superseded" }],
      );
    }
    assert.equal(alerts(retry).filter((n) => n === "ti").length, 2);
  });
  run(120000);
  run(180000);
  run(180000);
  await ctx.test(
    "Endast aktiv reserv, en gång trots flera regler och jobb",
    () => {
      assert.deepEqual(alerts(retry, "Escalation · Critical"), ["admin"]);
      assert.deepEqual(
        audit(retry, "notification.escalation").map((e) => e.result),
        ["sent"],
      );
      for (const ticket of [ack, red, lower])
        assert.deepEqual(alerts(ticket, "Escalation · Critical"), []);
    },
  );

  await ctx.test(
    "Ändrad e-postregel stoppar gammalt försök, oförändrad chatt levererar en gång",
    async () => {
      await start();
      await admin.login("admin");
      const id = await make();
      await stop();
      run(200000, "failure");
      await start();
      await admin.login("admin");
      const email = routes.find((x) => x.channel === "Email");
      await save("escalation", { ...email, version: 1, step: 3 });
      await stop();
      run(230000);
      run(230000);
      assert.deepEqual(sink(id), [["Chat", 1]]);
      assert.deepEqual(
        audit(id, "channel.Chat").map((x) => x.result),
        ["retry", "sink"],
      );
      const events = audit(id, "channel.Email");
      assert.deepEqual(
        events.map((x) => x.result),
        ["retry", "cancelled"],
      );
      assert.equal(JSON.parse(events.at(-1).meta).reason, "route");
    },
  );
  await ctx.test(
    "Automatisk kanalaudit är knuten till samma ärende och kund som köjobbet",
    () => {
      const entries = rows(
        "select l.cid,l.ticket,j.ticket expected,j.cid tenant from ledger l join jobs j on l.object=cast(j.id as text) where l.action in ('channel_jobs.insert','channel_jobs.update','channel_sink.insert')",
      );
      assert.ok(entries.length > 0);
      assert.ok(
        entries.every((e) => e.cid === e.tenant && e.ticket === e.expected),
      );
    },
  );

  await ctx.test(
    "Auditgranskare ser kanalhistorik för tillåtet ärende men inte RED",
    async () => {
      await start();
      await admin.login("admin");
      await admin.post("/access", { name: "irt", audit: 1, export: 1 });
      const reviewer = client();
      await reviewer.login("irt");
      const url = "/api/audit?q=channel_jobs.";
      const entries = JSON.parse(await reviewer.get(url));
      assert.ok(entries.some((e) => e.ticket === retry));
      assert.ok(
        entries.every((e) => e.cid === "C01" && e.ticket && e.ticket !== red),
      );
      const csv = await reviewer.get(url + "&format=csv");
      assert.ok(csv.includes("channel_jobs.insert"));
      const hidden = rows(
        "select id from ledger where ticket=? and action like 'channel_jobs.%'",
        red,
      );
      assert.ok(hidden.length);
      assert.ok(hidden.every((e) => !csv.includes(e.id)));
    },
  );
});

test("Kritisk jour återgår efter tillfälligt byte", async (ctx) => {
  const { path, start, stop } = await lab(ctx);
  const admin = client(),
    irt = client();
  await admin.login("admin");
  const db = new DatabaseSync(path + "/cdc.sqlite", { readOnly: true });
  ctx.after(() => db.close());
  const stamp = (offset) =>
    new Date(Date.now() + offset).toISOString().slice(0, 16);
  const shift = {
    title: "Jour",
    person: "irt",
    team: "IRT",
    role: "Primary",
    status: "Approved",
    zone: "UTC",
    start: stamp(-3600000),
    end: stamp(7200000),
  };
  const res = await admin.post("/registry/shift", shift);
  const id = new URL(res.location, origin).searchParams.get("id");
  const make = async () =>
    Number(
      (
        await admin.post("/new", {
          cid: "C02",
          team: "SOC",
          severity: "Critical",
          priority: "High",
          tlp: "TLP:AMBER",
          title: "Jour",
          description: "Återgång",
        })
      ).location
        .split("/")
        .at(-1),
    );
  const open = await make(),
    acknowledged = await make(),
    denied = await make();
  const job = (ticket, name = "irt") =>
    db
      .prepare(
        "select * from jobs where ticket=? and recipient=? and kind='Critical'",
      )
      .get(ticket, name);
  const count = (ticket, name) =>
    db
      .prepare(
        "select count(*) n from alerts where ticket=? and person=? and reason='Critical · ACK'",
      )
      .get(ticket, name).n;
  const original = job(open).id;
  const base = Date.now();
  function tick(minutes) {
    execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        "import {tick} from './enterprise/sla.js';tick(" +
          (base + minutes * 60000) +
          ")",
      ],
      { env: { ...process.env, STATE: path } },
    );
  }
  await stop();
  tick(0);
  assert.equal(count(open, "irt"), 1);
  await start();
  await irt.login("irt");
  await admin.login("admin");
  await irt.post("/service/" + acknowledged, { job: job(acknowledged).id });
  await admin.post("/security/" + denied, {
    version: 1,
    tlp: "TLP:RED",
    owner: "admin",
    acl: "admin,ti",
    reason: "Bytt uppdrag",
  });
  await admin.post("/registry/shift", {
    ...shift,
    id,
    version: 1,
    substitute: "ti",
  });
  await stop();
  tick(15);
  assert.equal(job(open).state, "conflict");
  assert.equal(job(acknowledged).state, "ack");
  assert.equal(job(denied).state, "conflict");
  for (const ticket of [open, acknowledged, denied])
    assert.equal(count(ticket, "ti"), 1);
  await start();
  await admin.login("admin");
  await admin.post("/registry/shift", { ...shift, id, version: 2 });
  await admin.post("/security/" + denied, {
    version: 2,
    tlp: "TLP:RED",
    owner: "admin",
    acl: "admin,ti,irt",
    reason: "Läsrätt åter",
  });
  await stop();
  tick(30);
  tick(30);
  assert.equal(job(open).id, original);
  assert.equal(job(open).state, "sent");
  assert.equal(job(open).attempts, 2);
  assert.equal(count(open, "irt"), 2);
  assert.equal(count(acknowledged, "irt"), 1);
  assert.equal(count(denied, "irt"), 1);
  assert.equal(job(denied).state, "conflict");
  for (const ticket of [open, acknowledged, denied])
    assert.equal(count(ticket, "ti"), 1);
  assert.equal(
    db
      .prepare(
        "select count(*) n from ledger where action='notification.resume' and ticket=?",
      )
      .get(open).n,
    1,
  );
});

test("Kritisk kontaktordning, personliga frister och byte av kanal", async (ctx) => {
  const { path, stop, start } = await lab(ctx);
  const admin = client(),
    customer = client(),
    extra = client();
  await admin.login("admin");
  const db = new DatabaseSync(path + "/cdc.sqlite", { readOnly: true });
  ctx.after(() => db.close());
  const save = async (kind, data) =>
    new URL(
      (
        await admin.post("/registry/" + kind, {
          cid: "C03",
          title: kind,
          ...data,
        })
      ).location,
      origin,
    ).searchParams.get("id");
  const rule = async (person, role, channel, step, wait, ack = "Required") => {
    const recipient = await save("contact", { role, person, channel });
    await save("escalation", {
      severity: "Critical",
      recipient,
      channel,
      step,
      wait,
      ack,
    });
    return recipient;
  };
  // Deliberately register the second step first.
  const second = await rule("kund03", "Incident", "Email", 2, 4);
  await rule("kund03", "Incident", "Chat", 1, 2);
  await rule("ti", "Technical", "Portal", 2, 3);
  await rule("irt", "Manager", "Portal", 1, 1, "Optional");
  await ctx.test(
    "Ogiltiga steg, väntetider och ofullständiga UTC-intervall nekas",
    async () => {
      for (const invalid of [
        { step: 0 },
        { step: 1.5 },
        { wait: 0 },
        { wait: 2.5 },
        { start: 12 },
        { end: 14 },
        { start: 24, end: 8 },
        { start: 8, end: 8 },
      ]) {
        await admin.post(
          "/registry/escalation",
          {
            cid: "C03",
            title: "Test",
            recipient: second,
            step: 1,
            wait: 2,
            ...invalid,
          },
          400,
        );
      }
      assert.equal(
        db
          .prepare(
            "select count(*) n from records where cid='C03' and kind='escalation'",
          )
          .get().n,
        4,
      );
    },
  );
  const make = async () =>
    Number(
      (
        await admin.post("/new", {
          cid: "C03",
          team: "SOC",
          severity: "Critical",
          priority: "High",
          tlp: "TLP:AMBER",
          title: "Kontaktordning",
          description: "Prov",
        })
      ).location
        .split("/")
        .at(-1),
    );
  const main = await make(),
    ack = await make();
  const job = (ticket, name = "kund03") =>
    db
      .prepare(
        "select * from jobs where ticket=? and recipient=? and kind='Critical'",
      )
      .get(ticket, name);
  const delivered = (ticket) =>
    db
      .prepare(
        "select channel from channel_sink where job=? order by attempt,channel",
      )
      .all(job(ticket).id)
      .map((x) => x.channel);
  const count = (ticket, name) =>
    db
      .prepare(
        "select count(*) n from alerts where ticket=? and person=? and reason like 'Critical%'",
      )
      .get(ticket, name).n;
  await stop();
  // A delayed worker must still allow the first contact time to respond.
  const base = Date.now() + 5 * 60000;
  function run(minutes) {
    execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        "import {tick} from './enterprise/sla.js';tick(" +
          (base + minutes * 60000) +
          ")",
      ],
      {
        env: {
          ...process.env,
          STATE: path,
          CDC_CHAT: "sink",
          CDC_COMM_MAIL: "sink",
        },
      },
    );
  }
  run(0);
  assert.deepEqual(delivered(main), ["Chat"]);
  assert.equal(job(main).next, base + 120000);
  assert.equal(count(main, "ti"), 0);
  assert.equal(count(main, "irt"), 1);
  await start();
  await customer.login("kund03");
  await extra.login("ti");
  assert.ok(
    !(await extra.get("/cases/" + main)).includes(
      'name="job" value="' + job(main, "ti").id + '"',
    ),
  );
  await extra.post("/service/" + main, { job: job(main, "ti").id }, 403);
  await customer.post("/service/" + ack, { job: job(ack).id });
  await stop();
  run(1);
  assert.deepEqual(delivered(main), ["Chat"]);
  assert.equal(count(main, "ti"), 0);
  run(2);
  run(2);
  assert.deepEqual(delivered(main), ["Chat", "Email"]);
  assert.equal(job(main).next, base + 360000);
  assert.equal(count(main, "ti"), 1);
  assert.equal(job(main, "ti").next, base + 300000);
  assert.equal(count(ack, "ti"), 0);
  assert.deepEqual(delivered(ack), ["Chat"]);
  run(5);
  assert.equal(count(main, "ti"), 2);
  assert.equal(count(main, "irt"), 1);
  assert.equal(job(main).attempts, 2);
  await start();
  await admin.login("admin");
  await save("contact", {
    id: second,
    version: 1,
    role: "Incident",
    person: "kund03",
    channel: "Email",
    address: "ny@example.invalid",
  });
  await stop();
  run(6);
  assert.deepEqual(delivered(main), ["Chat", "Email"]);
  assert.equal(count(main, "kund03"), 3);
  assert.equal(count(main, "kund04"), 0);
});

test("RED i flera led, bilagor, kanalhistorik och export efter återkallning", async (ctx) => {
  const { path } = await lab(ctx);
  const admin = client(),
    reviewer = client(),
    foreign = client();
  await admin.login("admin");
  await admin.post("/access", { name: "irt", audit: 1, export: 1 });
  await reviewer.login("irt");
  await foreign.login("kund02");
  const db = new DatabaseSync(path + "/cdc.sqlite");
  ctx.after(() => db.close());
  const make = async (title) =>
    Number(
      (
        await admin.post("/new", {
          title,
          description: "Syntetisk övning",
          cid: "C01",
          team: "SOC",
          priority: "High",
          severity: "Critical",
          tlp: "TLP:RED",
          acl: "irt",
        })
      ).location
        .split("/")
        .at(-1),
    );
  const root = await make("Huvudärende");
  await admin.post("/cases/" + root + "/assign", {
    team: "SOC",
    kind: "Incident",
    status: "New",
    owner: "irt",
    priority: "High",
    revision: 1,
  });
  const children = [];
  for (const kind of ["Utredning", "Motåtgärd"]) {
    const res = await admin.post("/actions/" + root + "/child", {
      team: "IRT",
      title: "Skyddad gren",
      kind,
      description: "Begränsad",
    });
    children.push(Number(res.location.split("/").at(-1)));
  }
  // The UI allows one level. Also cover an imported, deeper hierarchy.
  const nested = await make("Skyddat delärende");
  db.prepare("insert into children values(?,?)").run(nested, children[0]);
  const nodes = [root, ...children, nested];
  await admin.post(
    "/cases/" + nested + "/files",
    Buffer.from(
      '--testBoundary\r\nContent-Disposition: form-data; name="file"; filename="demo.txt"\r\nContent-Type: text/plain\r\n\r\nEndast granskargruppen\r\n--testBoundary--\r\n',
    ),
  );
  const file = db.prepare("select id from files where ticket=?").get(nested).id;
  const paths = nodes.flatMap((id) => [
    "/cases/" + id,
    "/api/cases/" + id,
    "/api/graph?node=t:" + id + "&cid=C01",
    "/graph/export?node=t:" + id + "&cid=C01",
  ]);
  paths.push("/cases/" + nested + "/files/" + file);
  const insert = db.prepare(
    "insert into ledger values(?,?,'service',?,'channel_jobs.update',?,?,'ok','historical-fixture','{}')",
  );
  insert.run("unscoped", Date.now(), null, "legacy-route", null);
  insert.run("linked", Date.now(), "C01", "linked-route", nested);
  const url = "/api/audit?q=historical-fixture";
  async function audit(expected) {
    const list = JSON.parse(await reviewer.get(url));
    assert.deepEqual(
      list.map((x) => x.id),
      expected ? ["linked"] : [],
    );
    const csv = await reviewer.response(url + "&format=csv");
    const pdf = await reviewer.response(url + "&format=pdf");
    assert.equal(csv.cache, "no-store");
    assert.equal(pdf.cache, "no-store");
    assert.ok(csv.digest && csv.digest === pdf.digest);
    assert.match(pdf.text, /^%PDF-/);
    assert.ok(!csv.text.includes("legacy-route"));
    assert.equal(csv.text.includes("linked-route"), expected);
    return csv.digest;
  }
  for (const route of paths) {
    assert.equal((await reviewer.response(route)).cache, "no-store");
    await foreign.get(route, 404);
  }
  const before = await audit(true);
  await admin.post("/security/" + root, {
    version: 1,
    owner: "admin",
    acl: "admin",
    tlp: "TLP:RED",
    reason: "Uppdrag avslutat",
  });
  for (const route of paths)
    assert.equal((await reviewer.response(route, 404)).cache, "no-store");
  assert.notEqual(await audit(false), before);
  assert.match(await admin.get(paths.at(-1)), /Endast granskargruppen/);
});

test("Sökval, avgränsning, inaktivering och manipulerade medlemskap", async (ctx) => {
  const { path } = await lab(ctx);
  const db = new DatabaseSync(path + "/cdc.sqlite");
  ctx.after(() => db.close());
  const a = client(),
    k = client(),
    soc = client();
  await a.login("admin");
  await k.login("kund01");
  await soc.login("soc");
  const url = "/api/options?kind=";
  const rows = async (c, params) => JSON.parse(await c.get(url + params)).rows;
  await a.get(url + "staff&term=", 400);
  await a.get(url + "staff&term=a&term=b", 400);
  await soc.get(url + "member&term=irt", 403);
  await k.get(url + "subject&term=admin", 403);
  await k.get(url + "case&cid=C02&term=1", 404);
  await k.get(url + "registry&model=contact&field=person&term=admin", 403);
  assert.deepEqual(await rows(k, "recipient&term=admin"), []);
  assert.deepEqual(await rows(k, "recipient&term=kund02"), []);
  assert.deepEqual(
    (await rows(a, "member&cid=C01&term=kund")).map((x) => x.value),
    ["kund01"],
  );
  assert.deepEqual(await rows(a, "member&term=admin"), []);
  db.prepare(
    "insert or replace into people(name,display,email) values(?,?,?)",
  ).run("irt", "Åsa Test", "synthetic@example.test");
  const found = await rows(a, "staff&term=synthetic%40");
  assert.equal(found[0].value, "irt");
  assert.deepEqual(await rows(soc, "staff&term=synthetic%40"), []);
  assert.equal((await rows(soc, "staff&term=%C3%A5s"))[0].detail, "");
  const body = { title: "Analys", member: "irt" };
  await a.post("/admin/groups", body);
  const g = db
    .prepare("select id,version from access_groups where title=?")
    .get(body.title);
  db.exec("update users set active=0 where name='irt'");
  assert.deepEqual(await rows(a, "member&term=irt"), []);
  await a.post("/admin/groups", { ...body, title: "Inaktiv" }, 403);
  await a.post("/admin/groups", { ...body, ...g, member: "kund02" }, 403);
  await a.post("/admin/groups", { ...body, ...g, title: "Analysgrupp" });
  assert.ok(
    db
      .prepare("select 1 from access_members where gid=? and name='irt'")
      .get(g.id),
  );
  await a.post("/access", { name: "soc", mode: "limited", scopeList: "C01:*" });
  await soc.get(url + "recipient&cid=C02&term=kund", 404);
  await soc.get(url + "staff&term=a", 403);
  assert.equal((await rows(soc, "customer&term=C0")).length, 1);
});
