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
async function choose(form, name, value) {
  const picker = form.locator('.picker[data-field="' + name + '"]');
  const input = picker.getByRole("combobox");
  if (
    (await picker.locator(".pickChip").count()) &&
    (await form.locator('[name="' + name + '"]').inputValue()) === value
  )
    return;
  await input.fill(value);
  await form
    .page()
    .locator('.pickItem[data-value="' + value + '"]:visible')
    .click();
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
export { browser, db, origin, base, tag, errors, open, submit, login, choose };
