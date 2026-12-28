import fs from "node:fs";
import os from "node:os";
import tls from "node:tls";
import net from "node:net";
import { randomBytes } from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import { ImapFlow } from "imapflow";
import nodemailer from "nodemailer";
import assert from "node:assert/strict";
const dir = (process.env.STATE = fs.mkdtempSync(os.tmpdir() + "/poc-interop-"));
const pass = randomBytes(16).toString("hex"),
  host = "127.0.0.1";
const props = dir + "/params";
fs.writeFileSync(
  props,
  [
    "-Dgreenmail.setup.test.smtp",
    "-Dgreenmail.setup.test.imap",
    "-Dgreenmail.api.port=0",
    "-Dgreenmail.users=soc:" +
      pass +
      "@cdc.example,c01:" +
      pass +
      "@cdc.example",
  ].join("\n"),
  { mode: 0o600 },
);
const server = spawn(
  process.env.JAVA || "java",
  ["-Xmx128m", "@" + props, "-jar", process.env.GREENMAIL],
  { stdio: "ignore" },
);
const tunnels = [];
try {
  execFileSync(
    "openssl",
    [
      "req",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-x509",
      "-days",
      "1",
      "-subj",
      "/CN=localhost",
      "-addext",
      "subjectAltName=IP:127.0.0.1,DNS:localhost",
      "-keyout",
      dir + "/tls.key",
      "-out",
      dir + "/mail-ca.crt",
    ],
    { stdio: "ignore" },
  );
  const ca = fs.readFileSync(dir + "/mail-ca.crt");
  async function proxy(target) {
    const server = tls.createServer(
      { cert: ca, key: fs.readFileSync(dir + "/tls.key") },
      (socket) => {
        const up = net.connect(target, host);
        socket.on("error", () => up.destroy());
        up.on("error", () => socket.destroy());
        socket.pipe(up).pipe(socket);
      },
    );
    await new Promise((ok) => server.listen(0, host, ok));
    tunnels.push(server);
    return server.address().port;
  }
  const b = {
    email: "soc@cdc.example",
    user: "soc",
    pass,
    team: "SOC",
    smtp: host,
    imap: host,
    customCA: true,
    smtpPort: await proxy(3025),
    imapPort: await proxy(3143),
    peers: [{ cid: "C01", email: "c01@cdc.example" }],
  };
  fs.writeFileSync(dir + "/mailboxes.json", JSON.stringify([b]));
  const { mailbox, compose, decrypt } = await import("../mail.js");
  const { outbound, poll } = await import("../connector.js");
  const { one } = await import("../store.js");
  await wait(1800);
  assert.equal(server.exitCode, null);
  const auth = { user: "c01", pass };
  const transport = nodemailer.createTransport({
    host,
    port: b.smtpPort,
    secure: true,
    tls: { ca },
    auth,
  });
  for (const mode of ["OpenPGP", "S/MIME"]) {
    const peer = await mailbox("c01", mode),
      local = await mailbox("soc", mode, b.email);
    if (mode === "S/MIME") fs.copyFileSync(peer.cert, dir + "/peer-C01.crt");
    else fs.writeFileSync(dir + "/peer-C01.asc", peer.publicKey.armor());
    const t = one("select * from tickets where id=1");
    await outbound(t, mode, "Svar till kund", () => {});
    const imap = new ImapFlow({
      host,
      port: b.imapPort,
      secure: true,
      auth,
      tls: { ca },
      logger: false,
    });
    imap.on("error", () => {});
    await imap.connect();
    try {
      await imap.mailboxOpen("INBOX");
      const mail = await imap.fetchOne("*", { source: true });
      const clear = await decrypt(local, peer, mode, mail.source);
      assert.ok(
        clear
          .toString()
          .includes(Buffer.from("Svar till kund").toString("base64")),
      );
    } finally {
      await imap.logout();
    }
    const send = (raw) =>
      transport.sendMail({ envelope: { from: peer.email, to: b.email }, raw });
    const { raw } = await compose(
      peer,
      local,
      mode,
      "Signerad återkoppling",
      "SK01-0001",
    );
    await send(raw);
    await send(raw);
    await send((await compose(peer, local, mode, "Ny incident", "")).raw);
    await send((await compose(peer, local, mode, "Fel kund", "SK02-0009")).raw);
    const answer = await poll(b);
    assert.equal(answer.imported, 2);
    assert.equal(
      one(
        "select count(*) n from events where ticket=1 and body=?",
        "Signerad återkoppling",
      ).n,
      mode === "OpenPGP" ? 1 : 2,
    );
    assert.equal(
      one("select count(*) n from events where body='Fel kund'").n,
      0,
    );
    console.log(
      mode,
      "SMTP + IMAP, new report, reply, replay and foreign tenant rejection PASS",
    );
  }
} catch (e) {
  console.error(
    e.name,
    e.code || "",
    e.stack
      ?.split("\n")
      .filter((l) => l.includes("file:"))
      .slice(-2)
      .join("\n"),
  );
  process.exitCode = 1;
} finally {
  for (const t of tunnels) t.close();
  server.kill();
  fs.rmSync(dir, { recursive: true, force: true });
}
