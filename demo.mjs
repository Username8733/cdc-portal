import fs from "node:fs";
import assert from "node:assert/strict";
const credentials = JSON.parse(
  fs.readFileSync((process.env.STATE || "state") + "/konton.json"),
);
const origin = "https://127.0.0.1:8443",
  base = origin + "/poc",
  checks = [];
const title = "Avvikande DNS-trafik från klient 14";
async function login(name) {
  let cookie;
  async function request(url, form, status = form ? 303 : 200) {
    const res = await fetch(base + url, {
      method: form ? "POST" : "GET",
      headers: { origin, cookie: cookie || "" },
      body: form ? new URLSearchParams(form) : undefined,
      redirect: "manual",
    });
    assert.equal(res.status, status, url + " " + res.status);
    if (url === "/login") cookie = res.headers.get("set-cookie").split(";")[0];
    checks.push({ name, url, status });
    if (form) return res.headers.get("location");
    return res.text();
  }
  await request("/login", { name, password: credentials[name] });
  return request;
}
const k = await login("kund01"),
  s = await login("soc"),
  i = await login("irt"),
  ti = await login("ti"),
  other = await login("kund02");
let page = await k("/cases?search=" + encodeURIComponent(title));
let path = page.match(/href="\/poc(\/cases\/\d+)"/)?.[1];
if (!path) {
  const { one } = await import("./store.js");
  assert.equal(
    one("select max(id) as n from tickets").n,
    80,
    "Kör på en ny demo innan du registrerar egna ärenden",
  );
}
if (!path)
  path = (
    await k("/new", {
      title,
      cid: "C01",
      priority: "High",
      description:
        "Klient 14 har gjort upprepade uppslag mot beacon.cdc-test.example och anslutit till 203.0.113.85. Kan ni bedöma händelsen? Syntetisk övning.",
    })
  ).slice(4);
assert.equal(path, "/cases/81");
let h = await s(path);
if (!h.includes("Kontrollera DNS-loggen"))
  await s(path + "/task", {
    team: "IRT",
    title: "Kontrollera DNS-loggen för klient 14",
  });
if (!h.includes("Bedöm adressen"))
  await s(path + "/task", {
    team: "TI",
    title: "Bedöm adressen och jämför med tidigare observationer",
  });
if (!h.includes("Länkat till SK01-0001"))
  await s(path + "/link", { other: "SK01-0001" });
if (!h.includes("Vi har tagit emot rapporten. IRT"))
  await s(path + "/post", {
    mode: "S/MIME",
    body: "Vi har tagit emot rapporten. IRT granskar tidslinjen och TI bedömer indikatorerna.",
  });
if (!h.includes("Skicka inga"))
  await k(path + "/post", {
    mode: "Portal",
    body: "Skicka inga uppgifter utanför övningsmiljön. Vi kan bekräfta att det gäller klient 14.",
  });
if (!h.includes("Vi återkommer efter analys."))
  await s(path + "/post", {
    mode: "OpenPGP",
    body: "Vi återkommer efter analys.",
  });
if (!h.includes("Intern bedömning"))
  await ti(path + "/post", {
    mode: "Intern",
    body: "Intern bedömning från TI. Domänen förekommer även i ett tidigare ärende. Kontrollera tidsfönstret innan ni bedömer sambandet.",
  });
if (!h.includes("Incident · IRT"))
  await s(path + "/assign", {
    team: "IRT",
    owner: "irt",
    status: "InProgress",
    priority: "High",
    kind: "Incident",
    revision: 1,
  });
h = await i(path);
if (!h.includes("Bekräftad · Kundsynlig")) {
  const match = h
    .split('<article class="row">')
    .find(
      (part) =>
        part.includes("203.0.113.85") &&
        part.includes('name="indicator"') &&
        !part.includes("Ärendebeskrivning"),
    );
  assert.ok(match);
  await ti(path + "/review", {
    indicator: match.match(/name="indicator" value="(\d+)"/)[1],
    verdict: "Bekräftad",
    visible: "yes",
  });
}
const rev = async (client) =>
  (await client("/customers/C01")).match(/name="revision" value="(\d+)"/)[1];
if (!(await s("/customers/C01")).includes("Alva Exempel"))
  await s("/customers/C01/contact", {
    revision: await rev(s),
    name: "Alva Exempel",
    job: "Incidentansvarig",
    phone: "",
    email: "alva@customer01.example",
    active: "yes",
  });
if (!(await i("/customers/C01")).includes("Kundens incidentgrupp"))
  await i("/customers/C01/person", {
    revision: await rev(i),
    name: "kund01",
    display: "Kundens incidentgrupp",
    email: "incident@customer01.example",
    phone: "",
  });
if (!h.includes("Övning Norrsken"))
  await ti("/actions/81/intel", {
    actor: "Övningsgrupp 14",
    campaign: "Övning Norrsken",
    tlp: "TLP:AMBER+STRICT",
    technique: "T1071.004",
    summary:
      "Syntetisk bedömning av DNS-trafik från klient 14. Jämför tidslinjen med tidigare observationer.",
  });
for (const [kind, title, team] of [
  ["Utredning", "Fastställ tidslinjen för klient 14", "IRT"],
  ["Motåtgärd", "Följ upp rekommenderad DNS-policy", "SOC"],
]) {
  if (!h.includes(title))
    await i("/actions/81/child", {
      kind,
      title,
      team,
      description:
        "Övningsuppgift inom incidenten. Dokumentera bedömning och återkoppla i huvudärendet.",
    });
}
const readback = await k(path);
assert.ok(
  readback.includes("Fastställ tidslinjen") &&
    readback.includes("Följ upp rekommenderad") &&
    !readback.includes("Övning Norrsken"),
);
for (const text of [
  "Vi har tagit emot",
  "Skicka inga",
  "S/MIME",
  "OpenPGP",
  "Bekräftad",
  "SK01-0001",
])
  assert.ok(readback.includes(text), text);
assert.ok(!readback.includes("Intern bedömning"));
assert.ok((await i(path)).includes("Intern bedömning"));
assert.ok((await ti("/tasks?team=TI")).includes("Bedöm adressen"));
assert.ok((await i("/tasks?team=IRT")).includes("Kontrollera DNS-loggen"));
for (const link of readback.matchAll(/href="\/poc(\/cases\/81\/mail\/\d+)"/g)) {
  const raw = await k(link[1]);
  assert.ok(!raw.includes("Vi har tagit emot") && !raw.includes("Skicka inga"));
  await other(link[1], null, 404);
}
await other(path, null, 404);
assert.ok(!(await other("/ioc")).includes("203.0.113.85"));
const manager = await login("sdm");
const shared =
  "Vi enades om en gemensam genomgång av kvartalets incidenter. Kunden tar med sina frågor till nästa avstämning.";
const privateNote =
  "Internt underlag för SDM. Stäm av bemanning med IRT före uppföljningen.";
if (!(await manager("/meetings/C01")).includes(shared))
  await manager("/meetings/C01", {
    day: new Date().toLocaleDateString("sv-SE", {
      timeZone: "Europe/Stockholm",
    }),
    service: "IRT",
    shared,
    privateNote,
    publish: "yes",
  });
const journal = await k("/meetings/C01");
assert.ok(journal.includes(shared) && !journal.includes(privateNote));
assert.ok((await manager("/meetings/C01")).includes(privateNote));
await other("/meetings/C01", null, 404);
if (!(await other("/services")).includes("Förfrågan skickad"))
  await other("/services/Pentest/request", {});
assert.ok(
  (await manager("/portfolio")).includes("Syntetisk Kund 02 · Pentest"),
);
for (const req of [k, s, i, ti, other, manager]) await req("/logout", {});
console.log("Demo", path, checks.length);
