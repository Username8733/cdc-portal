import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
import {
  browser,
  base,
  origin,
  db,
  errors,
  open,
  login,
  choose,
} from "./browser-session.mjs";
const root = process.env.STATE,
  out = process.env.QA_DIR;
assert.equal(process.env.CDC_PICKER_EXERCISE, "1");
assert.ok(fs.existsSync(root + "/.new-enterprise-lab"));
assert.ok(out);
const seed = new DatabaseSync(root + "/cdc.sqlite");
const count = () =>
  db.prepare("select count(*) n from users where cid is null").get().n;
const add = seed.prepare("insert into users(name,hash,role) values(?,?,?)"),
  profile = seed.prepare(
    "insert into people(name,display,email) values(?,?,?)",
  );
function populate(total) {
  seed.exec("begin");
  for (let i = count(); i < total; i++) {
    const name = "lab" + String(i).padStart(4, "0"),
      last = ["Lind", "Berg", "Ek", "Holm", "Dal", "Lund", "Gran"][i % 7],
      display =
        ["Mira", "Noel", "Elsa", "Vera", "Leo", "Åsa", "Hugo", "Lo"][i % 8] +
        " " +
        last;
    add.run(name, "!", ["SOC", "TI", "IRT", "SDM"][i % 4]);
    profile.run(name, display, name + "@example.test");
  }
  seed.exec("commit");
  assert.equal(count(), total);
}
async function request(page, url, body) {
  const cookie = (await page.context().cookies(base))
    .map((x) => x.name + "=" + x.value)
    .join("; ");
  const start = performance.now();
  const r = await fetch(base + url, {
    headers: { origin, cookie },
    redirect: "manual",
    ...(body ? { method: "POST", body: new URLSearchParams(body) } : {}),
  });
  if (body) {
    await r.arrayBuffer();
    assert.equal(r.status, 303, url);
    return;
  }
  const result = await r.json();
  return { ms: performance.now() - start, status: r.status, ...result };
}
async function bench(page, size) {
  populate(size);
  const times = [];
  for (let i = 0; i < 24; i++) {
    const response = await request(
      page,
      "/api/options?kind=staff&term=lab&offset=" + (i % 5) * 10,
    );
    assert.equal(response.status, 200);
    assert.equal(response.rows.length, 10);
    assert.ok(response.more);
    times.push(response.ms);
  }
  times.sort((a, b) => a - b);
  console.log(
    JSON.stringify({
      users: size,
      requests: times.length,
      median: Math.round(times[12]),
      p95: Math.round(times[22]),
      max: Math.round(times.at(-1)),
    }),
  );
}
async function capture(page, file) {
  await page.evaluate(() => document.fonts.ready);
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
    file,
  );
  await page.screenshot({ path: out + "/" + file + ".png" });
}
try {
  const page = await login("admin");
  await bench(page, 80);
  const names = await request(page, "/api/options?kind=staff&term=a");
  assert.deepEqual(
    names.rows.slice(0, 2).map((o) => o.value),
    ["admin", "auditor"],
  );
  assert.equal(
    (await request(page, "/api/options?kind=staff&term=lab0021%40example.test"))
      .rows[0].value,
    "lab0021",
  );
  assert.match(
    (await request(page, "/api/options?kind=staff&term=%C3%A5sa")).rows[0]
      .label,
    /Åsa/,
  );
  await bench(page, 3000);
  await open(page, "/new");
  assert.ok(!(await page.content()).includes("lab0021"));
  const picker = (name) => page.locator('.picker[data-field="' + name + '"]');
  const input = (n) => picker(n).getByRole("combobox");
  const rows = page.locator(".pickItem:visible");
  await input("copy").fill("a");
  await rows.first().waitFor();
  assert.equal(await rows.first().getAttribute("data-value"), "admin");
  await input("copy").press("ArrowDown");
  await input("copy").press("Enter");
  await choose(page.locator("#intake"), "copy", "auditor");
  assert.equal(await picker("copy").locator(".pickChip").count(), 2);
  await input("copy").fill("admin");
  await picker("copy").getByText("Redan valda").waitFor();
  await input("copy").press("Escape");
  await picker("copy").getByRole("button").first().tap();
  assert.equal(await picker("copy").locator(".pickChip").count(), 1);
  await input("copy").fill("lab");
  await rows.first().waitFor();
  assert.equal(await rows.count(), 10);
  const before = await rows.first().getAttribute("data-value");
  await page.getByRole("button", { name: "Nästa", exact: true }).click();
  await rows.first().waitFor();
  assert.notEqual(await rows.first().getAttribute("data-value"), before);
  await input("copy").fill("kund01");
  await rows.first().waitFor();
  await rows.first().tap();
  await choose(page.locator("#intake"), "cid", "C02");
  await picker("copy").locator('[aria-invalid="true"]').waitFor();
  assert.equal(
    await page.locator("#intake").evaluate((f) => f.checkValidity()),
    false,
  );
  await input("copy").fill("ingen-träff");
  await picker("copy").getByText("Inga träffar").waitFor();
  await input("copy").fill("lab");
  await input("copy").fill("irt");
  await rows.first().waitFor();
  assert.equal(await rows.first().getAttribute("data-value"), "irt");
  console.log(
    "PASS rank, email, display, paging, keyboard, touch, remove, no duplicates, change of customer, no hits, debounce",
  );
  for (const theme of ["light", "dark"]) {
    for (const width of [1440, 768, 390]) {
      const en = width === 768;
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await request(page, "/account/language", { language: en ? "en" : "sv" });
      await request(page, "/account/ui", {
        full: "yes",
        theme,
        density: en ? "compact" : "normal",
        landing: "",
      });
      await open(page, "/admin/groups?id=1&tab=members");
      const member = input("member");
      await member.evaluate((e) => e.scrollIntoView({ block: "center" }));
      await member.fill("mira");
      await rows.first().waitFor();
      await member.press("ArrowDown");
      assert.ok(await rows.first().locator(".token").isVisible());
      assert.ok(
        await page.evaluate(() => {
          const r = document
            .querySelector(".pickMenu:not([hidden])")
            .getBoundingClientRect();
          return (
            r.left >= 0 &&
            r.right <= innerWidth &&
            r.top >= 0 &&
            r.bottom <= innerHeight + 1
          );
        }),
      );
      const ratios = await page.evaluate(() => {
        const context = document.createElement("canvas").getContext("2d");
        function light(css) {
          context.fillStyle = css;
          context.fillRect(0, 0, 1, 1);
          const rgb = [...context.getImageData(0, 0, 1, 1).data]
            .slice(0, 3)
            .map((v) => v / 255)
            .map((v) =>
              v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4,
            );
          return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
        }
        return [
          ...document.querySelectorAll(
            ".pickMenu:not([hidden]) .token,.pickMenu:not([hidden]) .portrait,.pickMenu:not([hidden]) small,.pickChip,.helpKey",
          ),
        ]
          .filter((n) => n.getClientRects().length)
          .map((n) => {
            let p = n;
            while (
              p.parentElement &&
              getComputedStyle(p).backgroundColor === "rgba(0, 0, 0, 0)"
            )
              p = p.parentElement;
            const a = light(getComputedStyle(n).color),
              b = light(getComputedStyle(p).backgroundColor);
            return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
          });
      });
      console.log(theme, width, "contrast min", Math.min(...ratios).toFixed(2));
      assert.ok(ratios.length > 0 && Math.min(...ratios) >= 4.5);
      await capture(page, "members-" + theme + "-" + width);
      await member.press("Escape");
      await open(page, "/new");
      const topic = page
        .locator("label .helpKey")
        .filter({ hasNotText: "x" })
        .first();
      await topic.focus();
      await topic.press("Enter");
      await page.locator(".contextHelp summary").tap();
      await capture(page, "help-" + theme + "-" + width);
      await page.keyboard.press("Escape");
      assert.ok(await topic.evaluate((e) => e === document.activeElement));
      await input("acl").evaluate((e) => e.scrollIntoView({ block: "center" }));
      await input("acl").fill("a");
      await rows.first().waitFor();
      await capture(page, "named-" + theme + "-" + width);
    }
  }
  const customer = await login("kund01", 390);
  await open(customer, "/new");
  const field = customer.locator("[data-field=copy] [role=combobox]");
  await field.evaluate((e) => e.scrollIntoView({ block: "center" }));
  await field.fill("las");
  await customer.locator(".pickItem:visible").first().waitFor();
  assert.deepEqual(
    await customer
      .locator(".pickItem:visible")
      .evaluateAll((xs) => xs.map((x) => x.dataset.value)),
    ["las01"],
  );
  await capture(customer, "customer-390");
  assert.deepEqual(errors, []);
  console.log(
    "PASS 19 screenshots, help, focus return, staff, customer, Swedish, English, compact and normal",
  );
} finally {
  seed.close();
  db.close();
  await browser.close();
}
