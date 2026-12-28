import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import * as pgp from "openpgp";
import nodemailer from "nodemailer";
import { SMTPServer } from "smtp-server";
import { root, num } from "./store.js";

const ssl = (args, input) =>
  execFileSync("openssl", args, {
    input,
    stdio: ["pipe", "pipe", "pipe"],
    timeout: 20000,
  });
const keys = new Map();
export async function mailbox(name, mode, externalEmail = null) {
  if (!/^(soc|irt|ti|c[0-9]{2,6})$/.test(name)) throw Error("Ogiltig funktion");
  const email = externalEmail || name + "@cdc.example",
    path = root + "/" + (externalEmail ? "box-" : "") + name;
  if (mode === "S/MIME") {
    const key = path + ".key",
      cert = path + ".crt";
    if (!fs.existsSync(key) && !fs.existsSync(cert))
      ssl([
        "req",
        "-new",
        "-x509",
        "-newkey",
        "rsa:3072",
        "-nodes",
        "-days",
        "365",
        "-keyout",
        key,
        "-out",
        cert,
        "-subj",
        "/CN=" + name + "/emailAddress=" + email,
        "-addext",
        "extendedKeyUsage=emailProtection",
        "-addext",
        "subjectAltName=email:" + email,
      ]);
    return { key, cert, email };
  }
  if (!keys.has(email))
    keys.set(
      email,
      (async () => {
        const file = path + ".asc";
        if (!fs.existsSync(file)) {
          const { privateKey } = await pgp.generateKey({
            type: "ecc",
            curve: "curve25519Legacy",
            userIDs: [{ name, email }],
          });
          fs.writeFileSync(file, privateKey, { flag: "wx", mode: 0o600 });
        }
        const key = await pgp.readPrivateKey({
          armoredKey: fs.readFileSync(file, "utf8"),
        });
        return { key, publicKey: key.toPublic(), email };
      })(),
    );
  return keys.get(email);
}

// Only the encrypted MIME message crosses SMTP. No relay or persistent listener.
async function transport(from, to, raw) {
  let received;
  const server = new SMTPServer({
    disabledCommands: ["AUTH", "STARTTLS"],
    disableReverseLookup: true,
    size: 300000,
    onMailFrom: (a, s, cb) => cb(a.address === from ? null : Error("Sender")),
    onRcptTo: (a, s, cb) => cb(a.address === to ? null : Error("Recipient")),
    onData(stream, s, cb) {
      const chunks = [];
      stream.on("data", (b) => {
        if (!stream.sizeExceeded) chunks.push(b);
      });
      stream.on("end", () => {
        if (stream.sizeExceeded) return cb(Error("Size"));
        received = Buffer.concat(chunks);
        cb();
      });
    },
  });
  await new Promise((ok, no) => {
    server.once("error", no);
    server.listen(0, "127.0.0.1", ok);
  });
  try {
    const client = nodemailer.createTransport({
      host: "127.0.0.1",
      port: server.server.address().port,
      secure: false,
      name: "cdc.example",
      socketTimeout: 10000,
    });
    await client.sendMail({ envelope: { from, to }, raw });
    if (!received) throw Error("Ingen leverans");
    return received;
  } finally {
    server.close();
  }
}
export async function deliver(t, staff, mode, body) {
  const fn = t.team.toLowerCase(),
    customer = t.cid.toLowerCase();
  const [a, b] = await Promise.all(
    (staff ? [fn, customer] : [customer, fn]).map((x) => mailbox(x, mode)),
  );
  const { raw, mime } = await compose(a, b, mode, body, num(t.id));
  const eml = await transport(a.email, b.email, raw);
  const clear = await decrypt(a, b, mode, eml);
  if (!clear.equals(Buffer.from(mime))) throw Error("Fel brev");
  return { body, eml, channel: mode + " · " + a.email + " → " + b.email };
}
export async function compose(a, b, mode, body, subject) {
  const nonce = randomUUID();
  const headers =
    "From: " +
    a.email +
    "\r\nTo: " +
    b.email +
    "\r\nSubject: " +
    (subject ? "[" + subject + "]" : "Incident report") +
    "\r\nMessage-ID: <" +
    nonce +
    "@cdc.example>\r\nDate: " +
    new Date().toUTCString() +
    "\r\n";
  const mime =
    headers +
    "Content-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n" +
    Buffer.from(body)
      .toString("base64")
      .match(/.{1,76}/g)
      .join("\r\n") +
    "\r\n";
  let encrypted;
  if (mode === "S/MIME") {
    const signed = ssl(
      [
        "cms",
        "-sign",
        "-binary",
        "-nodetach",
        "-signer",
        a.cert,
        "-inkey",
        a.key,
        "-md",
        "sha256",
        "-outform",
        "DER",
      ],
      mime,
    );
    const cms = ssl(
      ["cms", "-encrypt", "-binary", "-aes256", "-outform", "DER", b.cert],
      signed,
    );
    encrypted =
      "Content-Type: application/pkcs7-mime; smime-type=enveloped-data; name=smime.p7m\r\nContent-Transfer-Encoding: base64\r\n\r\n" +
      cms
        .toString("base64")
        .match(/.{1,76}/g)
        .join("\r\n");
  } else {
    const data = await pgp.encrypt({
      message: await pgp.createMessage({ binary: Buffer.from(mime) }),
      encryptionKeys: b.publicKey,
      signingKeys: a.key,
    });
    encrypted = [
      'Content-Type: multipart/encrypted; protocol="application/pgp-encrypted"; boundary="' +
        nonce +
        '"',
      "",
      "--" + nonce,
      "Content-Type: application/pgp-encrypted",
      "",
      "Version: 1",
      "",
      "--" + nonce,
      'Content-Type: application/octet-stream; name="encrypted.asc"',
      "",
      data.trim(),
      "--" + nonce + "--",
    ].join("\r\n");
  }
  return {
    raw: Buffer.from(headers + "MIME-Version: 1.0\r\n" + encrypted + "\r\n"),
    mime,
  };
}
export async function decrypt(a, b, mode, eml) {
  let clear;
  if (mode === "S/MIME") {
    const signed = ssl(
      ["cms", "-decrypt", "-binary", "-recip", b.cert, "-inkey", b.key],
      eml,
    );
    clear = ssl(
      [
        "cms",
        "-verify",
        "-binary",
        "-inform",
        "DER",
        "-nointern",
        "-certfile",
        a.cert,
        "-CAfile",
        a.cert,
        "-verify_email",
        a.email,
      ],
      signed,
    );
  } else {
    const armoredMessage = eml
      .toString()
      .match(/-----BEGIN PGP MESSAGE-----[\s\S]+?-----END PGP MESSAGE-----/)[0];
    const result = await pgp.decrypt({
      message: await pgp.readMessage({ armoredMessage }),
      decryptionKeys: b.key,
      verificationKeys: a.publicKey,
      expectSigned: true,
      format: "binary",
    });
    await result.signatures[0].verified;
    clear = Buffer.from(result.data);
  }
  return clear;
}
export function clearKey(email) {
  keys.delete(email);
}
