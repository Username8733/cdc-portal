import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import https from "node:https";
import { setTimeout as wait } from "node:timers/promises";
import { randomInt } from "node:crypto";

const path = fs.mkdtempSync(os.tmpdir() + "/cdc-poc-"),
  port = randomInt(21000, 44000),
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
    get: async (url, status) => (await request(url, null, status)).text,
    post: (url, body, status = 303, o) => request(url, body, status, o),
    login: (name) => request("/login", { name, password: accounts[name] }, 303),
  };
}
test("CDC isolerad HTTPS", async (ctx) => {
  const child = spawn(process.execPath, ["server.js"], {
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
  ctx.after(() => {
    child.kill();
    fs.rmSync(path, { recursive: true, force: true });
  });
  for (let i = 0; i < 120 && !fs.existsSync(path + "/web-localhost.crt"); i++)
    await wait(150);
  await wait(350);
  ca = fs.readFileSync(path + "/web-localhost.crt");
  accounts = JSON.parse(fs.readFileSync(path + "/konton.json"));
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
  await ctx.test("Vyer och kundgränser för tio kunder", async () => {
    for (const page of [
      "/",
      "/cases",
      "/customers",
      "/new",
      "/ioc",
      "/inbox",
      "/tasks",
      "/cases/1",
      "/admin",
    ])
      assert.match(await a.get(page), /Logga ut/);
    for (let i = 1; i <= 10; i++) {
      const c = client(),
        own = (i - 1) * 8 + 1,
        other = i === 10 ? 1 : own + 8;
      await c.login("kund" + String(i).padStart(2, "0"));
      assert.doesNotMatch(
        await c.get("/cases/" + own),
        /INTERN TEST|Intern anteckning|Tilldela uppgift/,
      );
      await c.get("/cases/" + other, 404);
      await c.get("/?cid=" + (i === 1 ? "C02" : "C01"), 404);
      await c.get("/ioc?cid=" + (i === 1 ? "C02" : "C01"), 404);
      await c.post(
        "/cases/" + other + "/post",
        { mode: "Portal", body: "privattext" },
        404,
      );
      await c.post(
        "/cases/" + own + "/post",
        { mode: "Intern", body: "privattext" },
        403,
      );
      await c.get("/admin", 403);
      assert.match(await c.get("/"), /8 ärenden skapade/);
    }
    assert.match(await s.get("/"), /80 ärenden skapade/);
    assert.doesNotMatch(await a.get("/inbox"), /privattext/);
    await k.post(
      "/new",
      { cid: "C02", title: "Test", priority: "Low", description: "Test" },
      404,
    );
    await k.post("/new", {}, 403, "https://other.example");
  });
  await ctx.test(
    "Rapport, IOC, delning, uppgift, länk, delegering och versionskonflikt",
    async () => {
      const b = {
        cid: "C01",
        title: "Test <script>",
        priority: "High",
        description: "203.0.113.85 Test[.]example TEST.example",
      };
      const loc = (await k.post("/new", b)).location;
      assert.equal(loc, "/poc/cases/81");
      assert.match(await k.get("/cases/81"), /&lt;script&gt;/);
      assert.doesNotMatch(await k.get("/ioc"), /203\.0\.113\.85/);
      const detail = await s.get("/cases/81");
      assert.match(detail, /203\.0\.113\.85/);
      assert.match(detail, /IOC:er · 2/);
      const indicator = detail.match(/name="indicator" value="(\d+)"/)[1];
      await s.post("/cases/81/review", {
        indicator,
        visible: "yes",
        verdict: "Bekräftad",
      });
      assert.match(await k.get("/ioc"), /Bekräftad/);
      assert.doesNotMatch(await foreign.get("/ioc"), /Bekräftad/);
      await s.post("/cases/81/link", { other: "9" }, 404);
      await s.post("/cases/81/link", { other: "CDC-0001" });
      assert.match(await k.get("/cases/1"), /SK01-0081/);
      await s.post("/cases/81/task", { title: "privattext", team: "TI" });
      assert.match(await s.get("/tasks?team=TI"), /privattext/);
      assert.doesNotMatch(await k.get("/cases/81"), /privattext/);
      const edit = {
        team: "IRT",
        owner: "irt",
        status: "WaitingCustomer",
        kind: "Incident",
        priority: "High",
        revision: 1,
      };
      await s.post("/cases/81/assign", edit);
      await s.post("/cases/81/assign", edit, 409);
      await k.post("/cases/81/assign", edit, 403);
      await k.post("/cases/81/post", { mode: "Portal", body: "Svar" });
      assert.match(await k.get("/cases/81"), /Pågår/);
    },
  );
  await ctx.test(
    "S/MIME och OpenPGP för personal, kunder svarar enbart i portalen",
    async () => {
      for (const mode of ["S/MIME", "OpenPGP"]) {
        await k.post("/cases/81/post", { mode, body: "Test" }, 403);
        const body = "Leverans åäö " + mode;
        await s.post("/cases/81/post", { mode, body });
        const page = await k.get("/cases/81");
        assert.ok(page.includes(body));
        assert.match(page, /Signatur verifierad/);
        const url = page.match(/href="\/poc(\/cases\/81\/mail\/\d+)"/)[1];
        const eml = await k.get(url);
        assert.ok(!eml.includes(body));
        assert.match(
          eml,
          mode === "S/MIME" ? /pkcs7-mime/ : /BEGIN PGP MESSAGE/,
        );
        await foreign.get(url, 404);
      }
    },
  );
  await ctx.test("Bilagor och interna anteckningar", async () => {
    const file = (flag) =>
      Buffer.from(
        '--testBoundary\r\nContent-Disposition: form-data; name="internal"\r\n\r\n' +
          flag +
          '\r\n--testBoundary\r\nContent-Disposition: form-data; name="file"; filename="test.txt"\r\nContent-Type: text/plain\r\n\r\nprovfil\r\n--testBoundary--\r\n',
      );
    await s.post("/cases/1/files", file("yes"));
    await k.get("/cases/1/files/1", 404);
    await k.post("/cases/1/files", file("no"));
    assert.equal(await k.get("/cases/1/files/2"), "provfil");
    await foreign.get("/cases/1/files/2", 404);
    await s.post("/cases/1/post", { mode: "Intern", body: "privattext" });
    assert.doesNotMatch(await k.get("/inbox"), /privattext/);
  });
  await ctx.test(
    "Grupp, person, avaktivering och återkallad session",
    async () => {
      const reply = { body: "Test", mode: "Portal" },
        path = "/cases/1/post";
      await l.post(path, reply, 403);
      await a.post("/admin/group", {
        role: "Kundläsare",
        read: "yes",
        reply: "yes",
      });
      await l.post(path, reply);
      const p = {
        name: "las01",
        role: "Kundläsare",
        active: "yes",
        reply: "no",
        work: "yes",
      };
      await a.post("/admin/person", p);
      await l.get("/cases/1", 401);
      await l.login("las01");
      await l.post(path, reply, 403);
      await l.get("/tasks", 403);
      await a.post("/admin/person", { ...p, active: "no" });
      await l.get("/cases/1", 401);
    },
  );
  const irt = client(),
    ti = client();
  await irt.login("irt");
  await ti.login("ti");
  await ctx.test(
    "Kundkort, kontakt, kontouppgifter, historik och prefixalias",
    async () => {
      const profile = {
        revision: 1,
        prefix: "NORD",
        name: "Norr AB",
        sector: "Energi",
        description: "Övningskund",
        email: "kontakt@norr.example",
        response: 3,
        resolution: 14,
        SOC: "yes",
        TI: "yes",
      };
      await k.post("/customers/C01/profile", profile, 403);
      await foreign.get("/customers/C01", 404);
      await s.post(
        "/customers/C01/profile",
        { ...profile, prefix: "SK02" },
        422,
      );
      await s.post("/customers/C01/profile",profile,403);
 await a.post("/access",{name:"soc",contracts:"1"});
 await s.post("/customers/C01/profile",profile);
      await irt.post("/customers/C01/profile", profile, 409);
      await irt.post("/customers/C01/contact", {
        revision: 2,
        name: "Övningsledare",
        email: "test@norr.example",
        job: "Övning",
        phone: "123",
        active: "yes",
      });
      await ti.post(
        "/customers/C01/person",
        {
          revision: 3,
          name: "kund02",
          display: "Test",
          email: "test@norr.example",
          phone: "",
        },
        404,
      );
      await ti.post("/customers/C01/person", {
        revision: 3,
        name: "kund01",
        display: "Kontoinnehavare",
        email: "test@norr.example",
        phone: "456",
      });
      const page = await s.get("/customers/C01");
      for (const value of [
        "Kontoinnehavare",
        "Övningsledare",
        "SK01 → NORD",
        "Ärendeprefix",
        "Norr AB",
        "Uppdateringar",
      ])
        assert.ok(page.includes(value), value);
      const customerPage = await k.get("/customers/C01");
      assert.doesNotMatch(
        customerPage.split(/<main[^>]*>/)[1],
        /Kontoinnehavare|456|Ärendeprefix|Inaktiv|Uppdateringar/,
      );
      assert.match(customerPage, /Övningsledare/);
      assert.match(customerPage, /<strong>Kontoinnehavare<\/strong>/);
      for (const id of ["CDC-0081", "SK01-0081", "NORD-0081"]) {
        assert.match(await k.get("/cases/" + id), /NORD-0081/);
        assert.match(await k.get("/cases?search=" + id), /NORD-0081/);
        await foreign.get("/cases/" + id, 404);
      }
      await k.get("/cases/SK02-0081", 404);
      await a.post(
        "/admin/customer",
        {
          cid: "C11",
          name: "Syd AB",
          sector: "Test",
          email: "syd@test.example",
          prefix: "SK01",
        },
        422,
      );
      await a.post("/admin/customer", {
        cid: "C11",
        name: "Syd AB",
        sector: "Test",
        email: "syd@test.example",
        prefix: "SYD",
        SOC: "yes",
      });
      assert.match(await ti.get("/customers/C11"), /SYD/);
    },
  );
  await ctx.test("Incident, underärenden och playbook", async () => {
    const action = "/actions/81/";
    for (const kind of ["Utredning", "Motåtgärd"]) {
      const form = {
        kind,
        title: "Del " + kind,
        description: "Test",
        team: "IRT",
      };
      await k.post(action + "child", form, 403);
      await s.post(action + "child", form);
    }
    assert.match(await k.get("/cases/81"), /Del Motåtgärd/);
    assert.match(await k.get("/cases/82"), /Huvudincident/);
    await foreign.get("/cases/82", 404);
    await s.post(action + "book", { book: "Avvikande DNS" });
    await s.post(action + "book", { book: "Avvikande DNS" }, 409);
    assert.match(await ti.get("/tasks?team=TI"), /Jämför domänen/);
    const html = await s.get("/cases/81");
    const revision = html.match(/name="revision" value="(\d+)"/)[1];
    await s.post(
      "/cases/81/assign",
      {
        kind: "Incident",
        team: "IRT",
        owner: "irt",
        status: "Closed",
        priority: "High",
        revision,
      },
      409,
    );
    await s.post(action + "ack", {});
  });
  await ctx.test(
    "Hotbild, TLP, bevakning, omnämnande och kvitterad överlämning",
    async () => {
      const action = "/actions/81/";
      const item = {
        campaign: "Vinter",
        actor: "Fiktiv grupp",
        technique: "T1071.004",
        summary: "Endast i hotbild",
        tlp: "TLP:RED",
      };
      await ti.post(action + "intel", item);
      assert.doesNotMatch(await s.get("/intel"), /Vinter/);
      assert.match(await ti.get("/intel"), /Vinter/);
      await ti.post(action + "intel", {
        ...item,
        campaign: "Höst",
        tlp: "TLP:GREEN",
      });
      assert.match(await s.get("/intel"), /Höst/);
      await k.get("/intel", 403);
      await ti.post(action + "watch", {});
      await s.post("/cases/81/post", {
        body: "@irt Kontrollera underlag",
        mode: "Intern",
      });
      assert.match(await irt.get("/alerts"), /Omnämnd av soc/);
      assert.match(await ti.get("/alerts"), /Bevakat ärende/);
      await s.post(action + "shift", { recipient: "ti", body: "kvällspasset" });
      await irt.post(action + "accept", { shift: 1 }, 409);
      await ti.post(action + "accept", { shift: 1 });
      await ti.post(action + "accept", { shift: 1 }, 409);
      assert.doesNotMatch(
        await k.get("/cases/81"),
        /Vinter|Höst|kvällspasset|Endast i hotbild/,
      );
      assert.doesNotMatch(
        await k.get("/alerts"),
        /kvällspasset|Omnämnd av soc|Bevakat ärende/,
      );
      await k.post(action + "watch", {}, 403);
      await s.post("/alerts/read", {});
    },
  );
  await ctx.test("Rapport, CSV och funktionsnycklar", async () => {
    const report = await k.get("/reports?month=2026-11");
    assert.match(report, /MTTA/);
    assert.match(report, /NORD-0001/);
    assert.doesNotMatch(report, /SK02-/);
    await foreign.get("/reports?cid=C01&export=csv", 404);
    assert.match(await s.get("/reports?cid=C01&export=csv"), /MTTR/);
    await s.get("/mailboxes", 403);
    await k.get("/mailboxes/soc/asc", 403);
    const publicKey = await a.get("/mailboxes/irt/asc");
    assert.match(publicKey, /PUBLIC KEY/);
    assert.doesNotMatch(publicKey, /PRIVATE KEY/);
    await a.get("/mailboxes/irt/key", 404);
    await s.post(
      "/cases/81/post",
      { mode: "SMTP OpenPGP", body: "Spärrad" },
      403,
    );
  });
  await ctx.test("Automatisk eskalering endast en gång", async () => {
    const { execFileSync } = await import("node:child_process");
    execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `
 import {run,escalate,one} from './store.js'
 const now=Date.now()
 run("update tickets set replyDue=?,priority='Low' where id=82",now)
 escalate(now+100);escalate(now+200)
 if(one("select count(*) n from events where ticket=82 and author='Automatik'").n!==1)throw Error()
 `,
      ],
      { env: { ...process.env, STATE: path } },
    );
    assert.match(await s.get("/cases/82"), /Svarsfrist passerad/);
    assert.doesNotMatch(await k.get("/cases/82"), /Svarsfrist passerad/);
  });
  const m = client(),
    m2 = client(),
    reader = client();
  await m.login("sdm");
  await m2.login("sdm2");
  await reader.login("las02");
  await ctx.test(
    "Tjänster, Mina kunder och en mötesförfrågan per tjänst",
    async () => {
      const catalog = await k.get("/services");
      for (const name of [
        "SOC",
        "IRT",
        "TI",
        "Pentest",
        "Red Teaming",
        "Era tjänster",
        "Fler tjänster att välja på",
      ])
        assert.ok(catalog.includes(name), name);
      assert.doesNotMatch(
        catalog,
        /href="\/poc\/customers"|>Kunder<|Inställningar/,
      );
      await k.get("/customers", 403);
      await k.get("/portfolio", 403);
      await k.get("/services?cid=C02", 404);
      await k.post("/services/Pentest/request", { cid: "C02" }, 404);
      await reader.post("/services/TI/request", {}, 403);
      await s.post("/services/TI/request", {}, 403);
      assert.match(await m.get("/portfolio"), /Norr AB/);
      assert.doesNotMatch(await m2.get("/portfolio"), /Norr AB/);
      await k.post("/services/Pentest/request", {});
      await k.post("/services/Pentest/request", {});
      assert.equal((await m.get("/portfolio")).match(/#request-1/g)?.length, 1);
      assert.match(await m.get("/alerts"), /Norr AB · Pentest/);
      assert.doesNotMatch(await m2.get("/alerts"), /Norr AB · Pentest/);
      assert.match(await k.get("/services"), /Förfrågan skickad/);
      const plan = { revision: 1, state: "planned", slot: "2027-02-01T14:00" };
      await m2.post("/meetings/C01/request/1", plan, 403);
      await m.post("/meetings/C02/request/1", plan, 404);
      await m.post("/meetings/C01/request/1", plan);
      await m.post("/meetings/C01/request/1", plan, 409);
      assert.match(await k.get("/services"), /2027-02-01 14:00/);
    },
  );
  await ctx.test(
    "Separat publicering, intern del, versionskontroll och byte av SDM",
    async () => {
      const data = {
        day: "2026-11-27",
        request: "1",
        requestRevision: 2,
        shared: "Gemensamt beslut",
        privateNote: "Endast leveransansvarig",
        publish: "yes",
      };
      await k.post("/meetings/C01", data, 403);
      await m2.post("/meetings/C01", data, 403);
      await m.post("/meetings/C01", data);
      await m.post("/meetings/C01", data, 409);
      await m.post("/meetings/C01", {
        day: "2026-11-26",
        privateNote: "Helt privat möte",
        shared: "Ej publicerad text",
      });
      const html = await k.get("/meetings/C01");
      assert.match(html, /Gemensamt beslut/);
      assert.doesNotMatch(
        html,
        /Endast leveransansvarig|Helt privat möte|Ej publicerad text|2026-11-26|privateNote/,
      );
      await foreign.get("/meetings/C01", 404);
      await k.get("/meetings/C01?edit=1", 404);
      for (const path of [
        "/customers/C01",
        "/inbox",
        "/services",
        "/reports",
        "/cases",
      ])
        assert.doesNotMatch(
          await k.get(path),
          /Endast leveransansvarig|Helt privat möte|Ej publicerad text/,
        );
      assert.match(await m.get("/meetings/C01"), /Endast leveransansvarig/);
      assert.doesNotMatch(
        await s.get("/meetings/C01"),
        /Endast leveransansvarig/,
      );
      const rev = (await a.get("/customers/C01")).match(
        /name="revision" value="(\d+)"/,
      )[1];
      await m.post("/manager/C01", { manager: "sdm2", revision: rev }, 403);
      await a.post("/manager/C01", { manager: "kund01", revision: rev }, 400);
      await a.post("/manager/C01", { manager: "sdm2", revision: rev });
      assert.doesNotMatch(
        await m.get("/meetings/C01"),
        /Endast leveransansvarig/,
      );
      assert.match(await m2.get("/meetings/C01"), /Endast leveransansvarig/);
      const edit = {
        id: 1,
        revision: 1,
        day: data.day,
        shared: data.shared,
        privateNote: data.privateNote,
      };
      await m.post("/meetings/C01", edit, 403);
      await m2.post("/meetings/C01", edit);
      await m2.post("/meetings/C01", edit, 409);
      assert.doesNotMatch(await k.get("/meetings/C01"), /Gemensamt beslut/);
    },
  );
  await ctx.test(
    "Inställningar kräver administratör vid läsning och ändring",
    async () => {
      const options = {
        label: "Testportal",
        response: 2,
        resolution: 8,
        revision: 0,
        contact: "Kontakt",
      };
      await k.get("/settings", 403);
      await s.get("/settings", 403);
      await m.post("/settings", options, 403);
      await a.post("/settings", options);
      await k.post("/services/RedTeam/request", {}, 403);
      await a.post("/admin/person", {
        name: "ti",
        role: "TI",
        active: "yes",
        admin: "yes",
      });
      await ti.login("ti");
      assert.match(await ti.get("/settings"), /Testportal/);
      await ti.post("/settings", { ...options, requests: "yes", revision: 1 });
      await a.post("/admin/person", { name: "ti", role: "TI", active: "yes" });
      await ti.login("ti");
      await ti.get("/settings", 403);
      await k.post("/services/RedTeam/request", {});
    },
  );
  await ctx.test(
    "Personlig profil och lösenord avslutar alla egna sessioner",
    async () => {
      const second = client();
      await second.login("kund01");
      await k.post("/account", {
        display: "Profiltest",
        name: "kund02",
        email: "profil@test.example",
        phone: "12345",
        role: "Admin",
      });
      assert.match(await k.get("/account"), /Profiltest/);
      assert.doesNotMatch(await foreign.get("/account"), /Profiltest/);
      await k.get("/settings", 403);
      const next = crypto.randomUUID();
      await k.post(
        "/account/password",
        { current: "fel", next, repeat: next },
        403,
      );
      await k.post("/account/password", {
        current: accounts.kund01,
        next,
        repeat: next,
      });
      await second.get("/account", 401);
      await k.post(
        "/login",
        { name: "kund01", password: accounts.kund01 },
        401,
      );
      await k.post("/login", { name: "kund01", password: next });
      assert.match(await k.get("/account"), /Profiltest/);
    },
  );
  await ctx.test("Sortering av ärenden och tjänstefilter", async () => {
    for (const key of ["priority", "status", "due", "owner", "id", "cid"]) {
      const html = await s.get("/cases?sort=" + key + "&dir=asc&cid=C01");
      assert.match(html, /aria-sort="ascending"/);
      assert.ok(html.includes("cid=C01&amp;sort=" + key + "&amp;dir=desc"));
      assert.doesNotMatch(html, /SK02-00/);
    }
    const match = await s.get("/customers?service=IRT");
    assert.ok(
      match.includes("Syntetisk Kund 02") && !match.includes("Norr AB"),
    );
    await s.get("/customers?service=ogiltig", 400);
  });

  const multi = client();
  function form(values, roles) {
    const params = new URLSearchParams(values);
    for (const role of roles) params.append("role", role);
    return params;
  }
  await ctx.test(
    "cdc har fyra roller, saknar administration och behåller överlämnat team",
    async () => {
      await multi.login("cdc");
      for (const page of [
        "/portfolio",
        "/customers",
        "/intel",
        "/tasks",
        "/ioc",
        "/reports",
      ])
        assert.ok(
          (await multi.get(page)).includes("SOC · IRT · TI · SDM"),
          page,
        );
      for (const page of [
        "/settings",
        "/admin",
        "/admin/customer",
        "/admin/user",
      ])
        await multi.get(page, 403);
      await multi.post("/admin/user", {}, 403);
      await multi.post("/admin/customer", {}, 403);
      await multi.post("/admin/person", {}, 403);
      assert.ok(
        !(await multi.get("/meetings/C01")).includes("Endast leveransansvarig"),
      );
      await ti.post("/actions/81/shift", {
        recipient: "cdc",
        body: "Överlämna till flerrollskonto",
      });
      await multi.post("/actions/81/accept", { shift: 2 });
      assert.ok(
        (await multi.get("/cases/81")).includes("TI@cdc.example".toLowerCase()),
      );
    },
  );
  await ctx.test(
    "Ny kund, nytt kundkonto och växling mellan kort och lista",
    async () => {
      assert.ok((await a.get("/admin/customer")).includes('value="C12"'));
      const record = {
        cid: "C12",
        name: "Exempel Öst",
        sector: "Test",
        email: "test@ost.example",
        prefix: "OST",
        manager: "cdc",
        RedTeam: "yes",
      };
      assert.equal(
        (await a.post("/admin/customer", record)).location,
        "/poc/customers/C12",
      );
      await a.post("/admin/customer", record, 400);
      for (const page of [
        "/customers?service=RedTeam&q=ost",
        "/customers?q=cdc&layout=list",
      ]) {
        const html = await multi.get(page);
        assert.ok(
          html.includes("Exempel Öst") &&
            html.includes("Red Teaming") &&
            !html.includes("Syd AB"),
        );
      }
      assert.ok((await multi.get("/portfolio")).includes("Exempel Öst"));
      assert.ok(
        (await a.get("/admin/user?cid=C12")).includes('value="C12" selected'),
      );
      const data = {
        name: "east",
        password: crypto.randomUUID(),
        kind: "user",
      };
      for (const cid of ["", "C99"])
        await a.post("/admin/user", { ...data, cid, role: "Kund" }, 400);
      for (const roles of [
        [],
        ["Kund", "SOC"],
        ["Admin"],
        ["IRT"],
        ["Kund", "Kund"],
      ])
        await a.post("/admin/user", form({ ...data, cid: "C12" }, roles), 400);
      await a.post(
        "/admin/user",
        { ...data, cid: "C12", role: "Kund", admin: "yes" },
        403,
      );
      await a.post(
        "/admin/user",
        form({ ...data, cid: "C12" }, ["Kund", "Kundläsare"]),
      );
      const east = client();
      await east.post("/login", { name: data.name, password: data.password });
      assert.ok((await east.get("/services")).includes("Exempel Öst"));
      for (const page of ["/admin", "/tasks", "/customers", "/settings"])
        await east.get(page, 403);
      await east.get("/customers/C01", 404);
      await east.get("/cases/1", 404);
      await east.post("/admin/customer", record, 403);
      await a.post(
        "/admin/person",
        { name: "east", role: "Kund", cid: "C01" },
        400,
      );
      await a.post(
        "/admin/person",
        form({ name: "east" }, ["Kund", "IRT"]),
        400,
      );
      await a.post("/admin/person", {
        name: "east",
        role: "Kundläsare",
        active: "yes",
      });
      await east.get("/services", 401);
      await east.post("/login", { name: data.name, password: data.password });
      await east.get("/new", 403);
      assert.ok(
        (await a.get("/customers/C12")).includes(
          "Kund, Kundläsare → Kundläsare",
        ),
      );
    },
  );
  await ctx.test(
    "Flera interna roller, ärvda grupprättigheter och personliga undantag",
    async () => {
      const data = {
        name: "west",
        password: crypto.randomUUID(),
        kind: "staff",
      };
      for (const roles of [[], ["Admin"], ["SOC", "Kund"], ["Kundläsare"]])
        await a.post("/admin/user", form(data, roles), 400);
      assert.ok(
        (await a.get("/admin/user?kind=staff")).includes("Nytt internt konto"),
      );
      await a.post("/admin/user", form(data, ["SOC", "TI", "SDM"]));
      const west = client();
      const login = () =>
        west.post("/login", { name: data.name, password: data.password });
      await login();
      await west.get("/portfolio");
      await a.post("/admin/group", { role: "SOC", read: "yes" });
      await west.get("/tasks");
      await s.get("/tasks", 403);
      await a.post(
        "/admin/person",
        form({ name: "west", active: "yes", work: "no" }, ["SOC", "TI", "SDM"]),
      );
      await west.get("/tasks", 401);
      await login();
      await west.get("/tasks", 403);
      await west.get("/intel");
      await a.post(
        "/admin/person",
        form({ name: "west", active: "yes" }, ["SOC", "IRT"]),
      );
      await login();
      await west.get("/tasks");
      assert.ok(!(await west.get("/account")).includes("Mina kunder"));
      assert.ok((await a.get("/settings")).includes("SOC, TI, SDM → SOC, IRT"));
      await a.post("/admin/person", {
        name: "west",
        role: "SOC",
        active: "yes",
      });
      await login();
      await west.get("/tasks", 403);
      await west.get("/intel", 403);
      await west.get("/settings", 403);
    },
  );

  const guest = client(),
    member = client(),
    second = client();
  await member.login("kund03");
  const defaultLanguage = async (language) => {
    const revision = (await a.get("/settings")).match(
      /name="revision" value="(\d+)"/,
    )[1];
    return {
      revision,
      language,
      label: "Testportal",
      response: 2,
      resolution: 8,
      contact: "Kontakt",
      requests: "yes",
    };
  };
  await ctx.test(
    "Tillfälligt språk på inloggningen och felmeddelanden",
    async () => {
      assert.match(await guest.get("/"), /<html lang="sv"/);
      assert.match(await guest.get("/?lang=en"), />Sign in</);
      assert.match(
        (
          await guest.post(
            "/login?lang=en",
            { name: "kund03", password: crypto.randomUUID() },
            401,
          )
        ).text,
        /Incorrect username/,
      );
      assert.match(await guest.get("/?lang=de"), /<html lang="sv"/);
      await guest.post("/account/language", { language: "en" }, 401);
    },
  );
  await ctx.test(
    "Endast admin styr standarden, eget språk har företräde",
    async () => {
      await a.post("/settings", await defaultLanguage("fr"), 400);
      const en = await defaultLanguage("en");
      await member.post("/settings", en, 403);
      await multi.post("/settings", en, 403);
      await member.post("/account/language", { name: "admin", language: "sv" });
      await a.post("/settings", en);
      assert.match(await guest.get("/"), />Sign in</);
      assert.match(await a.get("/settings"), />Default language</);
      assert.match(await multi.get("/account"), /Use portal default/);
      assert.match(await member.get("/account?lang=en"), />Min profil</);
      await member.post("/account/language", { language: "default" });
      assert.match(await member.get("/account"), />My profile</);
      assert.match(await member.get("/settings", 403), /Access denied/);
      assert.match(await member.get("/customers/C01", 404), /Not found/);
      assert.match(await member.get("/services"), /Your services/);
      assert.match(await multi.get("/reports?export=csv"), /Month;Count;Open/);
      await multi.post("/cases/81/post", {
        body: "Spara ändringar",
        mode: "Intern",
      });
      const detail = await multi.get("/cases/81");
      assert.match(detail, /value="Utredning">Investigation</);
      assert.match(detail, /Spara ändringar/);
    },
  );
  await ctx.test(
    "Språkval följer kontot mellan sessioner och kan nollställas",
    async () => {
      await member.post("/account/language", { language: "en", name: "admin" });
      await a.post("/settings", await defaultLanguage("sv"));
      await second.login("kund03");
      for (const bad of ["", "fr", "constructor", "__proto__"])
        await member.post("/account/language", { language: bad }, 400);
      assert.match(await a.get("/settings"), />Standardspråk</);
      assert.match(await guest.get("/"), />Logga in</);
      assert.match(await second.get("/account"), />My profile</);
      assert.match(await member.get("/cases"), /<html lang="en"/);
      await second.post("/account/language", { language: "default" });
      assert.match(await member.get("/account"), />Min profil</);
    },
  );

  const report = {
    title: "Specifik incident",
    priority: "Medium",
    description: "192.0.2.11, 192.0.2.11:443 192.0.2.12 och test[.]example.",
  };
  await a.post("/admin/group", { role: "Kundläsare", read: "yes", kpi: "yes" });
  const ccReader = client();
  await ccReader.login("las03");
  await ctx.test(
    "Kund utan kundval, fem köer och spärrad manipulation",
    async () => {
      const page = await member.get("/new");
      assert.doesNotMatch(page, /name="cid"|kund02|las01|value="admin"/);
      assert.doesNotMatch(page, /las03/);
      const opts=JSON.parse(await member.get("/api/options?kind=recipient&term=las"));
      assert.deepEqual(opts.rows.map(x=>x.value),["las03"]);
      await member.get("/api/options?kind=recipient&term=las&cid=C02",404);
      await member.get("/api/options?kind=staff&term=a",403);
      await member.get("/new/people?cid=C03", 403);
      await ccReader.get("/new", 403);
      await ccReader.post("/new/indicators", { text: "test" }, 403);
      assert.match(await a.get("/new"), /name="cid"/);
      assert.doesNotMatch(await a.get("/new/people?cid=C03"), /kund02/);
      for (const key of ["person", "copy"])
        await member.post("/new", { ...report, [key]: "kund02" }, 404);
      for (const bad of [
        { team: "Admin" },
        { tlp: "TLP:WHITE" },
        { group: "Admin" },
        { external: "bad@email" },
        { technique: "1234" },
        { manual: "192.0.2.987" },
      ])
        await member.post("/new", { ...report, ...bad }, 400);
      assert.doesNotMatch(
        await a.get("/cases?search=Specifik"),
        /Specifik incident/,
      );
      for (const team of ["SOC", "TI", "IRT", "SDM", "Pentest"]) {
        const url = (
          await member.post("/new", {
            ...report,
            title: "Ärende för " + team,
            team,
          })
        ).location.slice(4);
        const html = await member.get(url);
        assert.match(html, /SK03-/);
        assert.doesNotMatch(html, /name="mode"|SMTP OpenPGP|Lokal e-post/);
        assert.ok(
          (await a.get("/cases?team=" + team)).includes("Ärende för " + team),
        );
        await member.post(url + "/post", { body: "Enkelt svar" });
        assert.match(await a.get(url), /Enkelt svar/);
        for (const mode of ["Intern", "S/MIME", "OpenPGP", "SMTP S/MIME"])
          await member.post(url + "/post", { body: "fel", mode }, 403);
      }
      assert.match(await a.get("/alerts"), /Ärende för Pentest/);
    },
  );
  await ctx.test(
    "Manuella och föreslagna indikatorer, bortvald IP och sökbar klassning",
    async () => {
      const text =
        report.description +
        " [2001:db8::1]:80 https://test.example/?a=2 " +
        "a".repeat(64);
      const preview = JSON.parse(
        (await member.post("/new/indicators", { text }, 200)).text,
      );
      assert.equal(preview.list.length, 6);
      const url = (
        await member.post("/new", {
          ...report,
          description: text,
          review: "yes",
          exclude: "192.0.2.12",
          manual: "192.0.2.11\nmanual.example",
          tlp: "TLP:AMBER+STRICT",
          technique: "t1071.004, T1078",
        })
      ).location.slice(4);
      for (const u of [a, member, ccReader]) {
        const html = await u.get(url);
        assert.match(html, /T1071.004 DNS · T1078 Valid Accounts/);
        assert.match(html, /TLP:AMBER\+STRICT/);
        assert.match(html, /IOC:er · 6/);
        assert.match(html, /manual.example/);
        assert.doesNotMatch(
          html.split('id="ioc"')[1].split("</section>")[0],
          /192\.0\.2\.12/,
        );
        assert.match(
          await u.get("/cases?search=T1071.004"),
          /Specifik incident/,
        );
      }
      assert.doesNotMatch(
        await foreign.get("/cases?search=T1071.004"),
        /Specifik incident/,
      );
    },
  );
  await ctx.test(
    "Kopior och taggar aviserar behöriga användare utan kundläckage",
    async () => {
      const url = (
        await member.post("/new", {
          ...report,
          title: "Ny notifiering",
          copy: "las03",
          group: "TI",
          external: "demo@example.org, demo@example.org",
        })
      ).location.slice(4);
      assert.match(await ccReader.get("/alerts"), /Kopia av ärende/);
      assert.match(await multi.get("/alerts"), /Din grupp har taggats/);
      assert.doesNotMatch(await foreign.get("/alerts"), /Ny notifiering/);
      assert.doesNotMatch(await ccReader.get(url), /demo@example.org/);
      assert.equal((await a.get(url)).match(/demo@example.org/g).length, 1);
      await ccReader.post(url + "/tag", { group: "TI" }, 403);
      await member.post(url + "/tag", { person: "kund02" }, 404);
      await member.post(url + "/tag", { person: "las03", group: "IRT" });
      assert.match(await ccReader.get("/alerts"), /Du har taggats/);
      await ccReader.post("/alerts/read", {});
      await a.post(url + "/tag", { person: "cdc" });
      assert.doesNotMatch(await member.get(url), /value="cdc"|>cdc<\/span>/);
      await a.post(url + "/post", { body: "Privat @las03", mode: "Intern" });
      assert.doesNotMatch(await ccReader.get("/alerts"), /Privat|Omnämnd av/);
      await foreign.get(url, 404);
    },
  );
});
