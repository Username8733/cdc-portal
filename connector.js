import { lock, lifecycle } from "./enterprise/sla.js";
import { restricted } from "./enterprise/security.js";
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import nodemailer from "nodemailer";
import * as pgp from "openpgp";
import { createHash, X509Certificate } from "node:crypto";
import fs from "node:fs";
import { mailbox, compose, decrypt } from "./mail.js";
import {
  root,
  teams,
  all,
  one,
  run,
  transaction,
  num,
  resolveNumber,
  event,
  extract,
  closed,
} from "./store.js";

const config = root + "/mailboxes.json";
const validate = (v) => {
  if (!v) throw Error("Kontrollera funktionsbrevlådan");
};
const address = /^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;
function load() {
  if (!fs.existsSync(config)) return [];
  const boxes = JSON.parse(fs.readFileSync(config));
  for (const b of boxes) {
    validate(
      teams.includes(b.team) &&
        address.test(b.email) &&
        b.user &&
        b.pass &&
        b.smtp &&
        b.imap,
    );
    validate(boxes.filter((x) => x.team === b.team).length === 1);
    for (const p of b.peers) {
      validate(
        /^C[0-9]{2,6}$/.test(p.cid) &&
          address.test(p.email) &&
          one("select 1 from customers where cid=?", p.cid),
      );
      validate(
        b.peers.filter((x) => x.cid === p.cid || x.email === p.email).length ===
          1,
      );
    }
  }
  return boxes;
}
const boxes = load(),
  options = (b, protocol) => ({
    host: b[protocol],
    port: b[protocol + "Port"] || (protocol === "imap" ? 993 : 465),
    secure: true,
    auth: { user: b.user, pass: b.pass },
    tls: b.customCA ? { ca: fs.readFileSync(root + "/mail-ca.crt") } : {},
    connectionTimeout: 10000,
    socketTimeout: 20000,
    logger: false,
  });
export const destination = (t) =>
  boxes.find((b) => b.team === t.team)?.peers.find((p) => p.cid === t.cid)
    ?.email;
const local = (b, mode) => mailbox(b.team.toLowerCase(), mode, b.email);
async function peer(p, mode) {
  const path = root + "/peer-" + p.cid;
  if (mode === "S/MIME") {
    const cert = path + ".crt",
      x = new X509Certificate(fs.readFileSync(cert));
    validate(
      x.checkEmail(p.email) &&
        Date.parse(x.validTo) > Date.now() &&
        Date.parse(x.validFrom) <= Date.now(),
    );
    return { cert, email: p.email };
  }
  const publicKey = await pgp.readKey({
    armoredKey: fs.readFileSync(path + ".asc", "utf8"),
  });
  validate(
    !publicKey.isPrivate() &&
      publicKey
        .getUserIDs()
        .some((v) => v.endsWith("<" + p.email + ">") || v === p.email),
  );
  return { publicKey, email: p.email };
}
export async function outbound(t, mode, body, authorize) {
  const b = boxes.find((x) => x.team === t.team),
    p = b?.peers.find((x) => x.cid === t.cid);
  validate(p);
  const a = await local(b, mode),
    target = await peer(p, mode);
  const { raw } = await compose(a, target, mode, body, num(t.id));
  authorize();
  const result = await nodemailer
    .createTransport(options(b, "smtp"))
    .sendMail({ envelope: { from: b.email, to: p.email }, raw });
  validate(result.accepted.includes(p.email));
  return {
    body,
    eml: raw,
    channel: "SMTP · " + mode + " · " + a.email + " → " + p.email,
  };
}
const only = (v, email) =>
  v?.value?.length === 1 && v.value[0].address === email;
export async function ingest(b, raw) {
  validate(raw.length <= 300000);
  const outer = await simpleParser(raw, { skipHtmlToText: true });
  const p = b.peers.find((x) => only(outer.from, x.email));
  validate(p && only(outer.to, b.email));
  const mode =
    outer.headers.get("content-type")?.value === "multipart/encrypted"
      ? "OpenPGP"
      : "S/MIME";
  const clear = await decrypt(
    await peer(p, mode),
    await local(b, mode),
    mode,
    raw,
  );
  // Bind routing to the signed inner headers, never just the SMTP subject.
  const msg = await simpleParser(clear, { skipHtmlToText: true });
  validate(
    only(msg.from, p.email) &&
      only(msg.to, b.email) &&
      msg.messageId &&
      msg.text?.trim() &&
      msg.text.length <= 10000,
  );
  const digest = createHash("sha256")
    .update(p.cid + "|" + msg.messageId)
    .digest("hex");
  const match = /^\[([a-z][a-z0-9]{1,11}-\d{1,12})\]$/i.exec(msg.subject || "");
  validate(match || msg.subject === "Incident report");
  return transaction(() => {
    if (one("select 1 from receipts where digest=?", digest))
      return "duplicate";
    let id,
      now = Date.now();
    if (match) {
      id = resolveNumber(match[1]);
      const t = one("select * from tickets where id=? and cid=?", id, p.cid);
      validate(t && !restricted(id));
      if (closed(t) || t.status === "WaitingCustomer")
        run(
          "update tickets set status='InProgress',finished=null,revision=revision+1 where id=?",
          id,
        );
      lifecycle(t);
    } else {
      const c = one("select * from customers where cid=?", p.cid);
      id = run(
        "insert into tickets(cid,title,description,kind,team,owner,priority,status,created,replyDue,due) values(?,?,?,'Rapport',?,'','Medium','New',?,?,?)",
        p.cid,
        msg.text.trim().split("\n")[0].slice(0, 120),
        msg.text.trim(),
        b.team,
        now,
        now + c.response * 3600000,
        now + c.resolution * 3600000,
      ).lastInsertRowid;
      run(
        "insert into case_meta(ticket,mission,severity) values(?,?,?)",
        id,
        b.team,
        "Medium",
      );
      lock(one("select * from tickets where id=?", id), "Medium");
    }
    run("insert into receipts values(?,?)", digest, id);
    const n = event(
      id,
      p.email,
      msg.text.trim(),
      0,
      now,
      "IMAP · " + mode,
      raw,
    );
    extract(id, msg.text, "Inlägg #" + n);
    return id;
  });
}
const result = new Map();
export async function poll(b) {
  const client = new ImapFlow(options(b, "imap"));
  client.on("error", () => {});
  let imported = 0,
    rejected = 0;
  try {
    await client.connect();
    await client.mailboxOpen("INBOX");
    const ids = await client.search({ seen: false }, { uid: true });
    for (const uid of ids || []) {
      const meta = await client.fetchOne(
        String(uid),
        { size: true },
        { uid: true },
      );
      if (!meta || meta.size > 300000) {
        rejected++;
        continue;
      }
      const m = await client.fetchOne(
        String(uid),
        { source: true },
        { uid: true },
      );
      try {
        const id = await ingest(b, m.source);
        if (id !== "duplicate") imported++;
        await client.messageFlagsAdd(String(uid), ["\\Seen"], { uid: true });
      } catch {
        rejected++;
      }
    }
    result.set(b.team, "Importerade " + imported + " · avvisade " + rejected);
    return { imported, rejected };
  } finally {
    await client.logout().catch(() => {});
  }
}
let polling = false;
export async function sync() {
  if (polling) return;
  polling = true;
  try {
    for (const b of boxes)
      try {
        await poll(b);
      } catch {
        result.set(b.team, "Anslutningen misslyckades");
      }
  } finally {
    polling = false;
  }
}
export function mailboxHealth(cid) {
  return boxes
    .filter((b) => b.peers.some((p) => p.cid === cid))
    .map((b) => ({ team: b.team, state: result.get(b.team) }));
}
export function attachMail(router, { can, go, check, view }) {
  if (boxes.length) {
    sync();
    setInterval(sync, 60000).unref();
  }
  router.get("/mailboxes", (r, s) => {
    can(r, "admin");
    const keys = [];
    for (const team of teams) {
      const box = boxes.find((b) => b.team === team);
      for (const source of box
        ? [team.toLowerCase(), "box-" + team.toLowerCase()]
        : [team.toLowerCase()]) {
        const base = root + "/" + source;
        for (const ext of ["asc", "crt"]) {
          if (!fs.existsSync(base + "." + ext)) continue;
          const id =
            ext === "crt"
              ? new X509Certificate(fs.readFileSync(base + ".crt"))
                  .fingerprint256
              : "OpenPGP";
          keys.push({ source, ext, id: ext === "crt" ? id : "OpenPGP" });
        }
      }
    }
    view(s, "mailboxes", {
      keys,
      boxes: boxes.map((b) => ({
        team: b.team,
        email: b.email,
        state: result.get(b.team),
        peers: b.peers,
      })),
    });
  });
  router.get("/mailboxes/:source/:type", async (r, s) => {
    can(r, "admin");
    const { source, type } = r.params;
    check(
      /^(box-)?(soc|irt|ti)$/.test(source) && ["asc", "crt"].includes(type),
      404,
    );
    const file = root + "/" + source + "." + type;
    check(fs.existsSync(file), 404);
    const data =
      type === "crt"
        ? new X509Certificate(fs.readFileSync(file)).toString()
        : (
            await pgp.readPrivateKey({
              armoredKey: fs.readFileSync(file, "utf8"),
            })
          )
            .toPublic()
            .armor();
    s.attachment(source + "." + type).send(data);
  });
  router.post("/mailboxes/sync", async (r, s) => {
    can(r, "admin");
    await sync();
    go(s, "/mailboxes");
  });
}
