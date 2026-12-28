// Run only after an explicit request to reset the demo. No password in arguments or logs.
import fs from "node:fs";
import { root, all, run, transaction, password, audit } from "./store.js";
const value = fs.readFileSync(0, "utf8").trim();
if (value.length < 8 || value.length > 200)
  throw Error("Ange ett demolösenord via stdin");
const accounts = all("select name,cid from users");
transaction(() => {
  for (const u of accounts) {
    run("update users set hash=? where name=?", password(value), u.name);
    audit(u.cid, "System", "Demolösenord ändrat för " + u.name);
  }
});
for (const [file, data] of [
  ["demo-pass", value],
  [
    "konton.json",
    JSON.stringify(
      Object.fromEntries(accounts.map((u) => [u.name, value])),
      null,
      2,
    ),
  ],
]) {
  const dest = root + "/" + file;
  fs.writeFileSync(dest + ".new", data, { mode: 0o600 });
  fs.renameSync(dest + ".new", dest);
}
console.log(accounts.length, "demokonton uppdaterade");
