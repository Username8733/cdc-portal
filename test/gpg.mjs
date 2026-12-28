// Interoperability check in a disposable container. Only freshly generated test keys.
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
process.env.STATE = fs.mkdtempSync(path.join(os.tmpdir(), "mail-"));
process.env.GNUPGHOME = fs.mkdtempSync(path.join(os.tmpdir(), "gpg-"));
const run = (args, input) =>
  execFileSync("gpg", ["--batch", "--no-auto-key-retrieve", ...args], {
    input,
    stdio: ["pipe", "pipe", "pipe"],
  });
try {
  const { deliver } = await import("../mail.js");
  const mail = await deliver(
    { id: 1, cid: "C01", team: "SOC" },
    true,
    "OpenPGP",
    "Test GnuPG",
  );
  for (const name of ["soc", "c01"])
    run(["--import"], fs.readFileSync(process.env.STATE + "/" + name + ".asc"));
  const cipher = mail.eml
    .toString()
    .match(/-----BEGIN PGP MESSAGE-----[\s\S]*?-----END PGP MESSAGE-----/)[0];
  const data = run(["--status-fd", "1", "--decrypt"], cipher).toString();
  assert.match(data, /\[GNUPG:\] VALIDSIG /);
  assert.match(data, /\[GNUPG:\] DECRYPTION_OKAY/);
  assert.ok(data.includes(Buffer.from("Test GnuPG").toString("base64")));
  console.log(
    execFileSync("gpg", ["--version"]).toString().split("\n")[0],
    "OpenPGP.js → GnuPG PASS",
  );
} finally {
  for (const dir of [process.env.GNUPGHOME, process.env.STATE])
    fs.rmSync(dir, { recursive: true, force: true });
}
