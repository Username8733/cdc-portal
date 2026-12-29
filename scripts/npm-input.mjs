// Prepare only public packages listed by integrity in this project's lockfile.
// No user npm configuration, registry credentials or cache metadata are copied.
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
const root = fileURLToPath(new URL("../", import.meta.url));
const lock = JSON.parse(
  await readFile(join(root, "package-lock.json"), "utf8"),
);
const packages = new Map();
for (const [id, p] of Object.entries(lock.packages)) {
  if (!id || p.dev) continue;
  const url = new URL(p.resolved);
  assert(
    url.origin === "https://registry.npmjs.org" &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      url.pathname.endsWith(".tgz"),
    "Only public npm archives are supported",
  );
  assert(
    /^sha512-[A-Za-z0-9+/]{86}==$/.test(p.integrity),
    "SHA-512 integrity required",
  );
  const hash = Buffer.from(p.integrity.slice(7), "base64").toString("hex");
  packages.set(hash, url);
}
const queue = [...packages];
const verify = process.argv.includes("--verify");
let fetched = 0;
async function worker() {
  while (queue.length) {
    const [hash, url] = queue.pop();
    const file = join(
      root,
      "npm-input",
      "_cacache",
      "content-v2",
      "sha512",
      hash.slice(0, 2),
      hash.slice(2, 4),
      hash.slice(4),
    );
    let bytes;
    try {
      bytes = await readFile(file);
    } catch (e) {
      if (verify || e.code !== "ENOENT") throw e;
      const res = await fetch(url, {
        redirect: "error",
        signal: AbortSignal.timeout(30000),
      });
      assert.equal(res.status, 200);
      bytes = Buffer.from(await res.arrayBuffer());
      assert.equal(createHash("sha512").update(bytes).digest("hex"), hash);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, bytes, { flag: "wx" });
      fetched++;
      continue;
    }
    assert.equal(createHash("sha512").update(bytes).digest("hex"), hash);
  }
}
await Promise.all(Array.from({ length: 6 }, worker));
console.log(
  "Verified",
  packages.size,
  "unique production archives, fetched",
  fetched,
);
