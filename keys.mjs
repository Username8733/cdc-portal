import fs from "node:fs";
import { X509Certificate } from "node:crypto";
import { mailbox } from "./mail.js";
import { root, teams } from "./store.js";
const [action, team] = process.argv.slice(2);
if (!["init", "rotate"].includes(action) || !teams.includes(team))
  throw Error("init|rotate SOC|IRT|TI");
const b = JSON.parse(fs.readFileSync(root + "/mailboxes.json")).find(
  (x) => x.team === team,
);
if (!b || !/^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(b.email))
  throw Error("Konfigurera brevlådan först");
const name = team.toLowerCase(),
  path = root + "/box-" + name;
if (action === "rotate") {
  const archive = root + "/retired-" + name + "-" + Date.now();
  fs.mkdirSync(archive, { mode: 0o700 });
  for (const ext of ["key", "crt", "asc"])
    if (fs.existsSync(path + "." + ext))
      fs.renameSync(path + "." + ext, archive + "/" + name + "." + ext);
}
const pgp = await mailbox(name, "OpenPGP", b.email),
  cms = await mailbox(name, "S/MIME", b.email);
fs.writeFileSync(path + ".public.asc", pgp.publicKey.armor());
console.log(
  team,
  "OpenPGP",
  pgp.publicKey.getFingerprint(),
  "S/MIME",
  new X509Certificate(fs.readFileSync(cms.cert)).fingerprint256,
);
