import fs from "node:fs";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
const state = process.env.STATE;
const db = new DatabaseSync(state + "/cdc.sqlite", { readOnly: true });
assert.ok(
  db.prepare("select * from settings where key='isolated-exercise'").get(),
);
const credentials = JSON.parse(fs.readFileSync(state + "/konton.json"));
const origin = "https://127.0.0.1:" + Number(process.env.PORT),
  out = process.env.QA_DIR || "../../reports/enterprise";
const obs = db
  .prepare(
    "select object from sightings s join iocs i on i.id=s.ioc where i.ticket=81 and i.value='192.0.2.54'",
  )
  .get().object;
const domain = db
  .prepare(
    "select object from sightings s join iocs i on i.id=s.ioc where i.ticket=81 and i.value='nordvind.example'",
  )
  .get().object;
const checks = [],
  errors = [];
const browser = await chromium.launch();
try {
  for (const [user, paths] of Object.entries({
    soc: [
      "/cases?cid=C01&sort=sla&dir=asc",
      "/",
      "/new",
      "/cases/81",
      "/cases/83",
      "/work?cid=C01",
      "/registry/asset?cid=C01",
      "/metrics",
      "/capacity",
      "/alerts",
    ],
    ti: [
      "/ioc",
      "/indicator/" + obs + "?cid=C01&cross=yes",
      "/indicator/" + domain + "?cid=C01",
      "/graph?node=o:" + obs + "&cid=C01",
      "/intelligence?cid=C01&code=NORD-7",
      "/detection?cid=C01",
    ],
    irt: [
      "/operations?cid=C01&ticket=81",
      "/registry/action?cid=C01&ticket=81",
      "/cases/81",
    ],
    sdm: ["/portfolio", "/capacity?cid=C01", "/meetings/C01"],
    manager: [
      "/calendar",
      "/calendar?mode=month",
      "/calendar?new=1",
      "/calendar?mode=week",
      "/internal",
      "/rota/duty",
      "/rota/soc",
      "/rota/soc?day=1",
      "/capacity?cid=C01",
      "/registry/shift?cid=C01",
      "/registry/skill?cid=C01",
    ],
    auditor: ["/audit", "/requests?id=1"],
    admin: [
      "/integrations?cid=C01",
      "/admin",
      "/admin?selected=cdc",
      "/admin/groups",
      "/admin/groups?id=1&tab=permissions",
      "/admin/groups?id=1&tab=members",
      "/admin/roles",
      "/admin/groups?cid=C01&new=yes",
      "/communications",
      "/communications?tab=flash",
      "/communications?tab=history",
      "/access?name=soc",
      "/registry/sla?cid=C01",
      "/registry/escalation?cid=C01",
      "/registry/adapter?cid=C01",
    ],
    kund01: [
      "/calendar",
      "/alerts",
      "/messages/2",
      "/inbox",
      "/",
      "/cases/81",
      "/new",
      "/work",
      "/operations",
      "/requests",
      "/detection",
      "/graph?node=t:81&cid=C01",
      "/indicator/" + obs + "?cid=C01",
    ],
    las01: ["/cases", "/cases/81", "/metrics", "/work", "/alerts"],
  })) {
    const page = await browser.newPage({
      locale: "sv-SE",
      hasTouch: true,
      serviceWorkers: "block",
    });
    page.setDefaultTimeout(5000);
    let cookie = "";
    async function post(url, body) {
      const res = await fetch(origin + "/poc" + url, {
        method: "POST",
        headers: { origin, cookie },
        body: new URLSearchParams(body),
        redirect: "manual",
      });
      assert.equal(res.status, 303, url);
      if (url === "/login")
        cookie = res.headers.get("set-cookie").split(";")[0];
    }
    await post("/login", { name: user, password: credentials[user] });
    await post("/account/language", { language: "sv" });
    const subscription = { node: "o:" + obs, cid: "C01" };
    if (user === "ti")
      await post("/watch", { ...subscription, kinds: "expiry", digest: "yes" });
    const theme = process.env.QA_THEME || "light";
    await post("/account/ui", {
      full: "yes",
      theme,
      density: "normal",
      landing: "",
    });
    page.on("pageerror", (e) => errors.push([user, e.message.slice(0, 120)]));
    await page.route("**/*", async (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (
        url.origin !== origin ||
        !url.pathname.startsWith("/poc/") ||
        (req.method() !== "GET" &&
          !(req.method() === "POST" && url.pathname === "/poc/account/ui"))
      )
        return route.abort();
      const res = await fetch(url, {
        method: req.method(),
        headers: {
          cookie,
          origin,
          "content-type": "application/x-www-form-urlencoded",
        },
        body: req.postData() || undefined,
        redirect: "manual",
      });
      if (res.status !== 200) errors.push([user, url.pathname, res.status]);
      await route.fulfill({
        status: res.status,
        contentType: res.headers.get("content-type") || "text/plain",
        headers: {
          "content-security-policy":
            res.headers.get("content-security-policy") || "",
        },
        body: Buffer.from(await res.arrayBuffer()),
      });
    });
    for (const width of [1440, 390, 768]) {
      if (width === 768) await post("/account/language", { language: "en" });
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      for (const path of paths) {
        const res = await page.goto(origin + "/poc" + path);
        if (res.status() !== 200) continue;
        if (
          (await page.locator("html").getAttribute("lang")) !==
          (width === 768 ? "en" : "sv")
        )
          errors.push([user, path, "language"]);
        await page.evaluate(() => document.fonts.ready);
        if (path === "/rota/soc?day=1") {
          assert.ok(
            await page
              .locator("table.dayplan")
              .evaluate(
                (table) =>
                  table.scrollWidth <= table.parentElement.clientWidth + 1,
              ),
          );
          assert.equal(await page.locator("table.dayplan thead th").count(), 2);
        }
        if (path === "/registry/escalation?cid=C01") {
          assert.ok(
            (await page.locator("main").innerText()).includes(
              width === 768 ? "Channels in one step" : "Samma steg använder",
            ),
          );
          assert.ok(
            (await page.locator("main article").first().innerText()).includes(
              width === 768 ? "Required" : "Obligatorisk",
            ),
          );
          for (const name of [
            "step",
            "wait",
            "ack",
            "recipient",
            "backup",
            "channel",
          ])
            assert.equal(
              await page.locator('main [name="' + name + '"]').count(),
              1,
            );
        }
        if (path === "/registry/skill?cid=C01") {
          assert.ok((await page.locator("main table tbody tr").count()) >= 3);
          assert.ok(
            (await page
              .locator('a[href^="/poc/registry/skill?id="]')
              .count()) >= 3,
          );
        }
        if (path.startsWith("/indicator/" + domain + "?")) {
          assert.equal(
            await page.locator("#indicatorText").innerText(),
            "nordvind[.]example",
          );
          await page.tap("#copyActions summary");
          assert.equal(
            await page.locator("#originalText").innerText(),
            "nordvind.example",
          );
          await page.tap('[data-copy="safe"]');
          await page.waitForFunction(
            () =>
              document.querySelector("#copyActions output").textContent.length >
              0,
          );
          await page.tap("#copyActions summary");
          for (const tab of [
            "indicatorCases",
            "history",
            "followIndicator",
            "summary",
          ]) {
            await page.tap('#indicatorTabs [href="#' + tab + '"]');
            await page.waitForSelector(
              '#indicatorTabs [aria-current][href="#' + tab + '"]',
            );
            assert.ok(await page.locator("#" + tab).isVisible());
          }
          await page.evaluate(() => window.scrollTo(0, 0));
        }
        if (path.startsWith("/graph")) {
          try {
            await page.waitForSelector("#nodes option:nth-child(2)", {
              state: "attached",
            });
            const before = await page.locator("#nodes option").count();
            const selectNode = async (id) => {
              const field = page.locator("[data-field=nodes] [role=combobox]");
              await field.fill(id);
              await page
                .locator('.pickItem[data-value="' + id + '"]:visible')
                .tap();
              assert.equal(await page.locator("#nodes").inputValue(), id);
            };
            await selectNode(
              await page
                .locator('#nodes option[value^="i:"]')
                .first()
                .getAttribute("value"),
            );
            if (user === "ti") {
              const expiry = page.locator(
                '#nodeWatch [name="kinds"][value="expiry"]',
              );
              const selected = await page.locator("#nodes").inputValue();
              assert.equal(await expiry.isChecked(), false);
              await selectNode(subscription.node);
              assert.ok(await expiry.isChecked());
              assert.ok(
                await page.locator('#nodeWatch [name="digest"]').isChecked(),
              );
              await selectNode(selected);
              assert.equal(await expiry.isChecked(), false);
            }
            await page.tap("#expand");
            await page.waitForFunction(
              (n) => document.querySelector("#nodes").options.length > n,
              before,
            );
            await page.tap("#zoomIn");
            await page.tap("#zoomOut");
          } catch (e) {
            errors.push([user, path, e.message.slice(0, 80)]);
          }
        }
        if (path.startsWith("/graph") && width >= 1000)
          await page.evaluate(() => window.scrollTo(0, 0));
        else if (path.startsWith("/graph"))
          await page
            .locator("#canvas")
            .evaluate((el) => el.scrollIntoView({ block: "center" }));
        assert.equal(
          await page.locator("html").getAttribute("data-mode"),
          theme,
        );
        if (width === 390 && path === "/") {
          await page.tap("#navButton");
          await page.waitForSelector("#rail a");
          await page.keyboard.press("Escape");
          await page.tap(".themeSwitch");
          await page.waitForSelector(".themeSwitch:enabled");
          assert.notEqual(
            await page.locator("html").getAttribute("data-mode"),
            theme,
          );
          await page.tap(".themeSwitch");
          await page.waitForSelector(".themeSwitch:enabled");
        }
        if (path === "/") {
          await page.locator(".extendedFilters summary").click();
          const sizes = await page
            .locator(
              ".overviewFilters select:visible, .overviewFilters .picker",
            )
            .evaluateAll((els) => els.map((e) => e.clientWidth));
          if (sizes.some((n) => n < 128))
            errors.push([user, width, "narrow filters", sizes]);
          if (
            await page.evaluate(
              () => document.documentElement.scrollWidth > innerWidth + 1,
            )
          )
            errors.push([user, width, "open filters"]);
          await page.locator(".extendedFilters summary").click();
          await page.evaluate(() => window.scrollTo(0, 0));
          await page.waitForTimeout(300);
        }
        if (path === "/admin") {
          await page.locator(".directoryTable .dots").first().click();
          await page.waitForSelector(".rowMenu:popover-open");
          await page.keyboard.press("Escape");
        }
        if (path === "/admin?selected=cdc") {
          await page.locator("input[form=bulk][value=cdc]").check();
          await page.locator("input[form=bulk][value=irt]").check();
          assert.equal(await page.locator("#bulk output").innerText(), "2");
          await page.evaluate(() => window.scrollTo(0, 0));
          assert.ok(await page.locator(".inspector").isVisible());
        }
        if (path.includes("tab=permissions")) {
          await page.locator("[data-tab=members]").click();
          assert.ok(await page.locator("#members").isVisible());
          await page.locator("[data-tab=permissions]").click();
          await page
            .locator("#permissions [name=permission][value=edit]")
            .check();
          assert.equal(
            await page.locator("#permissions .directGrant:visible").count(),
            1,
          );
          await page
            .locator("#permissions [name=permission][value=edit]")
            .uncheck();
          await page.locator(".inspector").evaluate((e) => (e.scrollTop = 0));
        }
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        );
        if (overflow > 1) errors.push([user, width, path, overflow]);
        if (/^(kund|las)/.test(user))
          assert.doesNotMatch(
            await page.locator("main").innerText(),
            /Vintergatan|restricted\.example|Syntetisk Kund 02/,
          );
        checks.push({ user, width, path, overflow });
        const route = new URL(path, origin);
        const label =
          (route.pathname.slice(1).replaceAll("/", "-") || "home") +
          (route.searchParams.has("day")
            ? "-day"
            : route.searchParams.has("mode")
              ? "-" + route.searchParams.get("mode")
              : route.searchParams.has("tab")
                ? "-" + route.searchParams.get("tab")
                : route.searchParams.has("new")
                  ? "-new"
                  : route.searchParams.has("selected")
                    ? "-selected"
                    : "");
        if (
          width === 1440 ||
          width === 768 ||
          width === 390 ||
          [
            "graph",
            "work",
            "new",
            "capacity",
            "indicator",
            "operations",
            "cases",
          ].includes(label)
        )
          await page.screenshot({
            path: out + "/" + user + "-" + label + "-" + width + ".png",
          });
      }
    }
    await post("/account/language", { language: "default" });
    if (user === "ti") await post("/watch", subscription);
    await post("/logout", {});
    await page.close();
    console.log(user, checks.length, errors.length);
  }
} finally {
  await browser.close();
  fs.writeFileSync(
    out + "/journeys.json",
    JSON.stringify({ checks, errors }, null, 2),
  );
}
console.log(errors.slice(0, 20));
assert.equal(errors.length, 0);
