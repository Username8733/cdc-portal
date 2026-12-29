import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";
import assert from "node:assert/strict";
const root = process.env.STATE;
const db = new DatabaseSync(root + "/cdc.sqlite", { readOnly: true });
assert(
  db.prepare("select * from settings where key='isolated-exercise'").get(),
);
const credentials = JSON.parse(fs.readFileSync(root + "/konton.json"));
const origin = "https://127.0.0.1:" + Number(process.env.PORT),
  base = origin + "/poc";
assert.equal(process.env.NODE_EXTRA_CA_CERTS, root + "/web-localhost.crt");
const tag = randomUUID().slice(0, 8);
const browser = await chromium.launch();
const errors = [];
async function open(page, path) {
  const response = await page.goto(base + path);
  assert.equal(response.status(), 200, path);
  await page.evaluate(() => document.fonts.ready);
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
    path + " page width",
  );
}
async function submit(form, button = "button:visible") {
  const page = form.page();
  const [response] = await Promise.all([
    page.waitForResponse(
      (r) =>
        r.request().method() === "POST" && r.request().isNavigationRequest(),
    ),
    form.locator(button).last().click(),
  ]);
  assert.equal(
    response.status(),
    200,
    new URL(response.url()).pathname + " status " + response.status(),
  );
  await page.waitForLoadState("domcontentloaded");
  const next = response.headers()["x-qa-next"];
  if (next) {
    assert.match(next, /^\/poc\/(?!poc\/)/);
    // A redirect to a fragment of the POST URL needs a new document,
    // otherwise a browser reload could repeat the form submission.
    await page.goto("about:blank");
    await open(page, next.slice(4));
  }
}
async function login(account, width = 1440) {
  const page = await browser.newPage({
    viewport: { width, height: 900 },
    hasTouch: true,
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(7500);
  page.on("pageerror", (e) => errors.push(e.name));
  // Delegate local test certificate validation to Node. Keep browser cookies,
  // request headers and CSP. Playwright skips route interception on redirect
  // targets. Follow validated 303 paths as a fresh browser navigation.
  await page.route("**/*", async (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (
      url.origin !== origin ||
      !url.pathname.startsWith("/poc/") ||
      !["GET", "POST"].includes(req.method())
    )
      return route.abort();
    const h = await req.allHeaders();
    const headers = {};
    for (const k of ["content-type", "cookie", "origin", "accept"])
      if (h[k]) headers[k] = h[k];
    const r = await fetch(url, {
      headers,
      method: req.method(),
      redirect: "manual",
      body: req.postDataBuffer() || undefined,
    });
    const out = Object.fromEntries(r.headers);
    for (const key of [
      "content-length",
      "content-encoding",
      "transfer-encoding",
      "connection",
    ])
      delete out[key];
    if (r.status === 303 && req.isNavigationRequest()) {
      assert.match(out.location, /^\/poc\//);
      out["x-qa-next"] = out.location;
      delete out.location;
      await r.arrayBuffer();
      return route.fulfill({ status: 200, headers: out, body: "" });
    }
    await route.fulfill({
      status: r.status,
      headers: out,
      body: Buffer.from(await r.arrayBuffer()),
    });
  });
  await open(page, "/");
  await page.locator("#username").fill(account);
  await page.locator("#password").fill(credentials[account]);
  await submit(page.locator("#login-form"));
  await page.locator("main").waitFor({ timeout: 1500 });
  return page;
}
try {
  const user = await login("kund01", 390);
  const soc = await login("soc");
  const outsider = await login("kund02", 768);
  const title = "Nordvind övning " + tag;
  await open(user, "/new");
  const form = user.locator("#intake");
  assert.equal(await form.locator("[name=cid]").count(), 0);
  assert.deepEqual(
    (await form.locator("[name=team] option").allTextContents()).sort(),
    ["IRT", "Pentest", "SDM", "SOC", "TI"],
  );
  await form.locator("[name=team]").selectOption("SOC");
  await form.locator("[name=title]").fill(title);
  await form
    .locator("[name=description]")
    .fill(
      "Klienten kontaktade 192.0.2.61. DNS-resolver 192.0.2.62 ska exkluderas.",
    );
  await form.locator("[name=manual]").fill("journey-" + tag + ".example");
  await form.locator("[name=tlp]").selectOption("TLP:AMBER");
  await form.locator("[name=technique]").fill("T1071.004");
  await form
    .locator("#suggestions .line")
    .filter({ hasText: "192.0.2.62" })
    .locator("button")
    .tap();
  await submit(form, "[type=submit]");
  await user.waitForURL(/\/cases\/\d+/);
  const ticket = db
    .prepare("select id,cid from tickets where title=?")
    .get(title);
  assert.equal(ticket.cid, "C01");
  const values = db
    .prepare("select value from iocs where ticket=?")
    .all(ticket.id)
    .map((x) => x.value);
  assert(
    !values.includes("192.0.2.62") &&
      values.includes("192.0.2.61") &&
      values.includes("journey-" + tag + ".example"),
  );
  const path = "/cases/" + ticket.id;
  const comment = async (p, text, mode) => {
    await open(p, path);
    const f = p.locator(".comment-form");
    if (mode) await f.locator("[name=mode]").selectOption(mode);
    else assert.equal(await f.locator("select").count(), 0);
    await f.locator("[name=body]").fill(text);
    await submit(f, "button.primary");
  };
  await comment(soc, "Intern bedömning " + tag, "Intern");
  await comment(soc, "Bekräftad rapport " + tag, "Portal");
  await comment(user, "Återkoppling " + tag);
  await open(user, path);
  assert(!(await user.content()).includes("Intern bedömning " + tag));
  assert((await user.content()).includes("Bekräftad rapport " + tag));
  await open(soc, path);
  assert((await soc.content()).includes("Återkoppling " + tag));
  const canonical = await soc
    .locator('#ioc [data-observable="192.0.2.61"]')
    .getAttribute("href");
  assert.match(canonical, /^\/poc\/indicator\/[a-f0-9-]+\?cid=C01$/);
  assert.equal(
    await soc.locator(".description a").getAttribute("href"),
    canonical,
  );
  await open(soc, "/cases?cid=C01&search=192.0.2.61");
  const result = soc.locator("#indicatorMatches a").first();
  assert.equal(await result.getAttribute("href"), canonical);
  await result.click();
  await soc.waitForURL(origin + canonical);
  assert.equal(await soc.locator("#indicatorText").innerText(), "192.0.2.61");
  assert.equal((await outsider.goto(origin + canonical)).status(), 404);
  console.log(
    "PASS local links from case text, indicator list and search, foreign customer denied",
  );
  assert.equal((await outsider.goto(base + path)).status(), 404);
  console.log(
    "PASS customer intake, excluded observable, internal/public dialogue, customer reply and cross-customer denial",
  );
  const admin = await login("admin");
  const reader = await login("las01", 390);
  const job = db
    .prepare(
      "select id from jobs where ticket=81 and recipient='kund01' and kind='Critical'",
    )
    .get();
  assert.ok(job);
  const selector = '#sla button[name=job][value="' + job.id + '"]';
  await open(reader, "/cases/81#sla");
  assert.equal(await reader.locator(selector).count(), 0);
  await open(user, "/cases/81#sla");
  assert.equal(await user.locator(selector).innerText(), "Kvittera");
  await submit(
    user
      .locator("#sla form")
      .filter({ has: user.locator('button[value="' + job.id + '"]') }),
  );
  assert.equal(await user.locator(selector).count(), 0);
  assert.match(await user.locator("#sla").innerText(), /Kvitterad/);
  assert.equal(
    db.prepare("select state from jobs where id=?").get(job.id).state,
    "ack",
  );
  assert.equal(
    db
      .prepare(
        "select count(*) n from ledger where ticket=81 and action='notification.ack' and actor='kund01' and object=?",
      )
      .get(String(job.id)).n,
    1,
  );
  console.log(
    "PASS critical acknowledgement on mobile, reader isolation and audit",
  );
  const flash = "Övning om tjänstefönster " + tag;
  await open(admin, "/communications?tab=flash");
  const draft = admin.locator('form[action$="/preview"]');
  await draft.locator("[name=title]").fill(flash);
  await draft
    .locator("[name=body]")
    .fill("Gruppen bekräftar mottagandet innan övningen börjar.");
  await draft.locator("[name=status]").selectOption("published");
  await draft.locator("[name=cid][value=C01]").check();
  await submit(draft);
  const confirm = admin.locator('form[action$="/confirm"]');
  assert.match(await confirm.innerText(), /C01/);
  assert.doesNotMatch(await confirm.innerText(), /C02/);
  assert.equal(await admin.locator(".previewBoxes article").count(), 2);
  await confirm.locator("[name=confirm]").check();
  await submit(confirm);
  const history = admin.locator("article").filter({ hasText: flash });
  await history.waitFor();
  await open(outsider, "/alerts");
  assert(!(await outsider.content()).includes(tag));
  await open(reader, "/alerts");
  const href = await reader
    .locator("main a")
    .filter({ hasText: flash })
    .getAttribute("href");
  const msg = href.slice(4);
  await open(reader, msg);
  assert.equal(await reader.locator('form[action$="/ack"]').count(), 0);
  await open(admin, "/admin/groups?cid=C01&new=yes");
  const group = admin
    .locator("form")
    .filter({ has: admin.locator("[name=member]") });
  await group.locator("[name=title]").fill("Kvittensansvariga " + tag);
  assert.equal(await group.locator("[name=member][value=kund02]").count(), 0);
  await group.locator("[name=member][value=las01]").check();
  await group.locator("[name=permission][value=ackFlash]").check();
  await submit(group);
  await open(reader, msg);
  assert.equal(await reader.locator('form[action$="/ack"]').count(), 1);
  await submit(group, "button[name=archive]");
  await open(reader, msg);
  assert.equal(await reader.locator('form[action$="/ack"]').count(), 0);
  await open(user, msg);
  await submit(user.locator('form[action$="/ack"]'));
  assert.match(
    await user.locator("main").innerText(),
    /Kvitterat|Acknowledged/,
  );
  await open(admin, "/communications?tab=history");
  assert.match(await history.innerText(), /Kvitterat 1|Acknowledged 1/);
  await submit(history.locator('form[action$="/revoke"]'));
  assert.equal((await user.goto(base + msg)).status(), 404);
  console.log(
    "PASS preview, publish to one customer, group grant and immediate revocation, acknowledge and withdraw",
  );
  const ti = await login("ti", 768);
  const observation = db
    .prepare(
      "select object from sightings s join iocs i on i.id=s.ioc where i.ticket=? and i.value=?",
    )
    .get(ticket.id, "192.0.2.61");
  const indicator = "/indicator/" + observation.object + "?cid=C01";
  await open(ti, indicator);
  const tab = ti.locator('#indicatorTabs [href="#followIndicator"]');
  await tab.tap();
  const follow = ti.locator("#nodeWatch");
  await follow.locator("[name=channel]").selectOption("Email");
  await follow.locator("[name=kinds][value=assessment]").check();
  await follow.locator("[name=digest]").check();
  await submit(follow);
  await tab.tap();
  assert.equal(await follow.locator("[name=channel]").inputValue(), "Email");
  assert.ok(await follow.locator("[name=kinds][value=assessment]").isChecked());
  await follow.locator("[name=kinds][value=assessment]").uncheck();
  await submit(follow);
  await tab.tap();
  assert.equal(await follow.locator("[name=channel]").inputValue(), "Portal");
  console.log("PASS watch, persist test email channel and unsubscribe");
  const manager = await login("manager", 768);
  await open(manager, "/calendar?new=1");
  const plan = manager.locator('form[action="/poc/calendar"]');
  await plan.locator("[name=title]").fill("Kundgenomgång " + tag);
  await plan.locator("[name=cid]").selectOption("C01");
  await plan.locator("[name=status]").selectOption("Confirmed");
  await plan.locator("[name=type]").selectOption("Service review");
  await plan.locator("[name=team]").selectOption("SDM");
  await plan.locator("[name=publicNote]").fill("Offentlig mötespunkt " + tag);
  await plan.locator("[name=description]").fill("Privat mötespunkt " + tag);
  await plan.locator("[name=shared]").check();
  await plan.locator("[name=approve]").check();
  await submit(plan);
  const id = new URL(manager.url()).searchParams.get("id");
  assert.ok(id);
  await open(user, "/calendar?id=" + id);
  assert((await user.content()).includes("Offentlig mötespunkt " + tag));
  assert(!(await user.content()).includes("Privat mötespunkt " + tag));
  assert.equal(
    await user.locator('a[href$="calendar.ics?id=' + id + '"]').count(),
    1,
  );
  assert.equal(
    (await outsider.goto(base + "/calendar?id=" + id)).status(),
    404,
  );
  const sdm = await login("sdm");
  await open(sdm, "/meetings/C01");
  const journal = sdm.locator("#write");
  await journal.locator("[name=shared]").fill("Beslut " + tag);
  await journal.locator("[name=privateNote]").fill("Intern åtgärd " + tag);
  await journal.locator("[name=publish]").check();
  await submit(journal);
  await open(user, "/meetings/C01");
  assert((await user.content()).includes("Beslut " + tag));
  assert(!(await user.content()).includes("Intern åtgärd " + tag));
  console.log(
    "PASS manager publication, meeting isolation, SDM public/private journal",
  );
  const irt = await login("irt");
  await open(soc, path);
  const handover = soc.locator('form[action$="/shift"]');
  async function reveal(f) {
    const parent = f.locator("xpath=ancestor::details[1]");
    if ((await parent.count()) && (await parent.getAttribute("open")) === null)
      await parent.locator(":scope > summary").click();
  }
  await reveal(handover);
  await handover.locator("[name=recipient]").selectOption("irt");
  await handover.locator("[name=body]").fill("Granska kompletteringen " + tag);
  await submit(handover);
  await open(irt, path);
  const accept = irt.locator('form[action$="/accept"]');
  await reveal(accept);
  await submit(accept);
  assert(
    db
      .prepare(
        "select accepted from handovers where ticket=? and recipient='irt'",
      )
      .get(ticket.id).accepted,
  );
  await open(user, path);
  assert(!(await user.content()).includes("Granska kompletteringen " + tag));
  console.log("PASS SOC to IRT handover and acceptance");
  await open(user, "/requests?ticket=" + ticket.id);
  const req = user
    .locator("form")
    .filter({ has: user.locator("[name=purpose]") });
  const today = new Date().toISOString().slice(0, 10);
  for (const name of ["start", "end"])
    await req.locator("[name=" + name + "]").fill(today);
  await req.locator("[name=purpose]").fill("Underlag " + tag);
  await submit(req);
  const auditID = db
    .prepare("select id from requests where purpose=?")
    .get("Underlag " + tag).id;
  const auditor = await login("auditor");
  await open(auditor, "/requests?id=" + auditID);
  const review = auditor.locator('form[action$="/requests/' + auditID + '"]');
  await review.locator("[name=include]").first().check();
  await review.locator("[name=reason]").fill("Endast vald händelse");
  await review.locator("[name=status]").selectOption("partial");
  await submit(review);
  await open(user, "/requests?id=" + auditID);
  for (const file of ["csv", "pdf"]) {
    const target = "/requests/" + auditID + "/" + file;
    const r = await user.evaluate(async (url) => {
      const res = await fetch(url);
      return [
        res.status,
        res.headers.get("content-type"),
        (await res.arrayBuffer()).byteLength,
      ];
    }, "/poc" + target);
    assert.equal(r[0], 200);
    assert.ok(r[1].includes(file) && r[2] > 100);
    assert.equal((await outsider.goto(base + target)).status(), 404);
  }
  console.log(
    "PASS audit request, review, partial release, CSV/PDF and foreign customer denial",
  );

  await checkAppearance(manager);
  await checkGraph(user);
  async function checkGraph(page) {
    let release;
    const pending = new Promise((resolve) => {
      release = resolve;
    });
    await page.route(
      "**/poc/api/graph?*",
      async (route) => {
        await pending;
        await route.fallback();
      },
      { times: 1 },
    );
    try {
      await open(page, "/graph?node=t:81&cid=C01");
      await page.waitForSelector('#canvas[aria-busy="true"]');
      assert.match(
        await page.locator("#graphState").innerText(),
        /Laddar|Loading/,
      );
    } finally {
      release();
    }
    const loaded = "#nodes option:nth-child(2)";
    await page.waitForSelector(loaded, { state: "attached" });
    await page.tap(".graph-list summary");
    await page.locator("#visibleEdges button").first().tap();
    assert.ok((await page.locator("#metadata dl dd").count()) >= 8);
    assert.equal(
      await page.locator("#metadata a").getAttribute("href"),
      "/poc/cases/81",
    );
    assert.equal(await page.locator("#metadata details").count(), 0);
    await page.tap(".graph-list summary");
    const filter = page.locator("#filters");
    const search = filter.locator("input[name=search]");
    await search.fill("empty-" + tag);
    await filter.locator("button").tap();
    await page.waitForFunction(() =>
      /Inga synliga|No visible/.test(
        document.querySelector("#graphState")?.textContent,
      ),
    );
    assert.equal(await page.locator("#visibleEdges a").count(), 0);
    assert.equal(await page.locator("#nodes option").count(), 1);
    await search.fill("");
    await filter.locator("button").tap();
    await page.waitForSelector(loaded, { state: "attached" });
    assert.ok((await page.locator("#visibleEdges a").count()) > 0);
    await page.tap("#fold");
    const count = await page.locator("#visibleEdges .row").count();
    const status = await page.locator("#graphState").innerText();
    if (count) assert.ok(status.endsWith(String(count)));
    else assert.match(status, /Inga synliga|No visible/);
    // End the session on the server while the document remains open.
    await page.evaluate(() =>
      fetch("/poc/logout", { method: "POST", redirect: "manual" }).then(
        () => null,
      ),
    );
    const denied = page.waitForResponse((r) => r.url().includes("/api/graph?"));
    await page.tap("#expand");
    assert.equal((await denied).status(), 401);
    await page.waitForSelector("#graphError");
    assert.equal(
      await page
        .locator(
          "#nodes, #visibleEdges, #canvas, #nodeWatch, #metadata, #relation",
        )
        .count(),
      0,
    );
    assert.equal(
      (await page.goto(base + "/graph?node=t:81&cid=C01")).status(),
      401,
    );
    console.log(
      "PASS graph loading, empty selection, recovery, collapse, session expiry and stale data removal",
    );
  }
  async function checkAppearance(manager) {
    await open(manager, "/account");
    const appearance = manager.locator("#appearance");
    await appearance.locator("select[name=theme]").selectOption("system");
    await submit(appearance);
    const mobile = await login("manager", 390);
    for (const [page, mode] of [
      [manager, "light"],
      [mobile, "dark"],
      [manager, "dark"],
      [mobile, "light"],
    ]) {
      await page.emulateMedia({ colorScheme: mode });
      await page.waitForSelector(
        'html[data-theme="system"][data-mode="' + mode + '"]',
      );
      await open(page, "/internal");
      await page.keyboard.press("Tab");
      assert.ok(await page.locator(".skip:focus-visible").isVisible());
      const contrasts = await page.evaluate(() => {
        const styles = getComputedStyle(document.documentElement);
        const luminance = (value) => {
          value = value
            .trim()
            .replace(/^#([a-f0-9])([a-f0-9])([a-f0-9])$/i, "#$1$1$2$2$3$3");
          const channels = value.match(/[a-f0-9]{2}/gi).map((hex) => {
            const x = parseInt(hex, 16) / 255;
            return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
          });
          return (
            0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
          );
        };
        return [
          ["ink", "surface"],
          ["muted", "surface"],
          ["ink", "bg-page"],
          ["muted", "bg-page"],
          ["positive", "good"],
          ["critical", "bad"],
          ["warn", "amber"],
          ["focus", "surface"],
        ].map((pair) => {
          const vals = pair
            .map((name) => luminance(styles.getPropertyValue("--" + name)))
            .sort((a, b) => a - b);
          return [pair.join("/"), (vals[1] + 0.05) / (vals[0] + 0.05)];
        });
      });
      for (const [name, ratio] of contrasts)
        assert.ok(
          ratio >= (name.startsWith("focus") ? 3 : 4.5),
          mode + " " + name + " " + ratio,
        );
      assert.ok(
        await page
          .locator(".skip")
          .evaluate(
            (e) =>
              parseFloat(getComputedStyle(e).outlineWidth) >= 2 &&
              e.getBoundingClientRect().top >= 0,
          ),
      );
      await page.keyboard.press("Enter");
      await page.waitForSelector("#content:focus", { state: "attached" });
    }
    console.log(
      "PASS system theme across desktop and mobile, eight colour pairs, keyboard skip and focus",
    );
  }
} finally {
  await browser.close();
  db.close();
}
assert.deepEqual(errors, []);
