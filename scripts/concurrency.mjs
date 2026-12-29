import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
const root = process.env.STATE;
const db = new DatabaseSync(root + "/cdc.sqlite", { readOnly: true });
assert.ok(
  db.prepare("select * from settings where key='isolated-exercise'").get(),
);
const credentials = JSON.parse(fs.readFileSync(root + "/konton.json"));
const origin = "https://127.0.0.1:" + Number(process.env.PORT);
const users = Object.keys(credentials).filter((x) => /^kund\d+$/.test(x));
assert.equal(users.length, 10);
const extra =
  process.env.MIXED === "1"
    ? {
        auditor: [
          "/audit?cid=C01",
          "/audit?format=pdf&cid=C01",
          "/api/audit?format=csv&cid=C01",
          "/api/audit?q=read",
          "/audit?format=pdf&cid=C02",
        ],
        manager: [
          "/capacity?cid=C01&export=csv",
          "/calendar.ics?mode=year",
          "/calendar",
          "/capacity?export=csv",
          "/calendar.ics?mode=month",
        ],
      }
    : {};
users.push(...Object.keys(extra));
const durations = [];
const clients = await Promise.all(
  users.map(async (name) => {
    const res = await fetch(origin + "/poc/login", {
      method: "POST",
      headers: { origin },
      body: new URLSearchParams({ name, password: credentials[name] }),
      redirect: "manual",
    });
    assert.equal(res.status, 303);
    return { name, cookie: res.headers.get("set-cookie").split(";")[0] };
  }),
);
const start = performance.now();
await Promise.all(
  clients.map(async ({ name, cookie }) => {
    const routes = extra[name] ?? [
      "/",
      "/work",
      "/cases",
      "/metrics",
      "/metrics?export=csv",
      "/ioc",
      "/cases?search=example",
      "/alerts",
    ];
    if (name === "kund01" || name === "kund02")
      routes.push("/api/graph?node=t:" + (80 + Number(name.slice(-2))));
    for (const path of routes) {
      const began = performance.now();
      const res = await fetch(origin + "/poc" + path, {
        headers: { cookie },
        redirect: "manual",
      });
      assert.equal(res.status, 200, path);
      const body = await res.text();
      assert.doesNotMatch(body, /restricted\.example|Vintergatan/);
      if (!extra[name]) {
        if (name !== "kund01") assert.ok(!body.includes("Nordvind · C01"));
        if (name !== "kund02") assert.ok(!body.includes("Nordvind · C02"));
      } else if (path.includes("format=pdf")) {
        assert.match(body, /^%PDF-/);
        assert.match(body, /%%EOF\s*$/);
      } else if (path.includes("=csv")) {
        assert.match(res.headers.get("content-type"), /text\/csv/);
        assert.ok(body.trim().length > 10);
      } else if (path.includes(".ics")) {
        assert.match(body, /^BEGIN:VCALENDAR/);
        assert.match(body, /END:VCALENDAR\s*$/);
      }
      durations.push(performance.now() - began);
    }
    await fetch(origin + "/poc/logout", {
      method: "POST",
      headers: { origin, cookie },
      redirect: "manual",
    });
  }),
);
durations.sort((a, b) => a - b);
console.log(
  JSON.stringify({
    users: users.length,
    requests: durations.length,
    elapsed_ms: Math.round(performance.now() - start),
    p50_ms: Math.round(durations[Math.floor(durations.length / 2)]),
    p95_ms: Math.round(durations[Math.ceil(0.95 * durations.length) - 1]),
    max_ms: Math.round(durations.at(-1)),
  }),
);
