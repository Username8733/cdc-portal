import {
  cap,
  get,
  query,
  schema,
  exec,
  must,
  log,
  read,
  person,
  covers,
} from "./security.js";
import { transaction, memberships } from "../store.js";
import { records, active } from "./model.js";
import { randomUUID } from "node:crypto";
import nodemailer from "nodemailer";
import { instant, local } from "./rota.js";
export const sender = (u) =>
  read(u) &&
  !u.cid &&
  cap(u, "publish") &&
  memberships(u).some((r) => ["Admin", "SDM", "Manager"].includes(r));
const globalOK = (u) => sender(u) && cap(u, "broadcast") && covers(u, null);
const grants = (u, cid) =>
  sender(u) &&
  covers(u, cid, "*") &&
  (cap(u, "manager") ||
    memberships(u).includes("Admin") ||
    get("select 1 from managers where cid=? and person=?", cid, u.name));
export function customers(u) {
  return query("select cid,name from customers order by cid").filter((c) =>
    grants(u, c.cid),
  );
}
function contacts(cid) {
  return [
    ...new Set(
      records(cid, "contact")
        .filter(
          (x) =>
            !x.ticket &&
            active(x.d) &&
            ["Incident", "CISO", "Decision"].includes(x.d.role) &&
            ["Email", "E-post", "Mail"].includes(x.d.channel) &&
            read(person(x.d.person)) &&
            person(x.d.person).cid === cid,
        )
        .map((x) => x.d.person),
    ),
  ];
}
const join =
  "select c.id,c.author,c.global,c.kind,c.revoked,e.* from communications c join editions e on e.message=c.id and c.version=e.version ";
const ids = (x) =>
  query(
    "select cid from audience where message=? and version=?",
    x.id,
    x.version,
  ).map((o) => o.cid);
const permitted = (u, x) =>
  x.status !== "archived" &&
  (x.global
    ? globalOK(u)
    : ids(x).length && ids(x).every((cid) => grants(u, cid)));
function visibleTo(x, u, now = Date.now(), archive = false) {
  if (
    !x ||
    !u?.cid ||
    !read(u) ||
    x.revoked ||
    x.status !== "published" ||
    x.start > now ||
    (x.end <= now &&
      !(archive && x.kind === "flash" && x.end > now - 90 * 86400000))
  )
    return false;
  return (
    (x.global || ids(x).includes(u.cid)) &&
    (x.global ? globalOK(person(x.editor)) : grants(person(x.editor), u.cid))
  );
}
const current = (id) => get(join + "where c.id=?", +id);
const receipt = (x, u) =>
  get(
    "select seen,ack,reminded from receipts_ui where message=? and version=? and person=? and cid=?",
    x.id,
    x.version,
    u.name,
    u.cid,
  );
function visibleMessages(u, archive = false) {
  if (!u.cid || !read(u)) return [];
  return query(join + "where c.revoked=0 order by e.start desc")
    .filter((x) => visibleTo(x, u, Date.now(), archive))
    .map((x) => ({
      expired: x.end <= Date.now(),
      id: x.id,
      kind: x.kind,
      ...JSON.parse(x.data),
      version: x.version,
      ...receipt(x, u),
    }));
}
export function publish(u, p) {
  must(sender(u), 403);
  if (p.global) must(globalOK(u), 403);
  const old = p.id ? current(p.id) : null;
  if (p.id)
    must(
      old &&
        permitted(u, old) &&
        !old.revoked &&
        old.version === p.version &&
        old.kind === p.kind &&
        old.global === p.global,
      409,
    );
  const cids = p.global ? customers(u).map((x) => x.cid) : p.cids;
  must(cids.length > 0 && cids.every((cid) => grants(u, cid)), 403);
  const id =
    p.id ||
    exec(
      "insert into communications(author,kind,global,version) values(?,?,?,1)",
      u.name,
      p.kind,
      p.global,
    ).lastInsertRowid;
  const v = p.version + 1;
  if (old) {
    exec("update communications set version=? where id=?", v, id);
    exec(
      "update distribution set state='cancelled' where message=? and state not in ('sink','cancelled')",
      id,
    );
  }
  exec(
    "insert into editions values(?,?,?,?,?,?,?,?,?)",
    id,
    v,
    u.name,
    Date.now(),
    p.start,
    p.end,
    JSON.stringify(p.data),
    p.status,
    p.email,
  );
  for (const cid of cids) {
    exec("insert into audience values(?,?,?)", id, v, cid);
    if (p.email && p.status === "published") {
      const list = contacts(cid);
      for (const name of list.length ? list : [""])
        exec(
          "insert into distribution(message,version,cid,person,state,next) values(?,?,?,?,?,?)",
          id,
          v,
          cid,
          name,
          name ? "pending" : "no-contact",
          p.start,
        );
    }
    log("communication." + p.status, id, cid, null, "ok", {
      version: v,
      email: p.email,
    });
  }
  return id;
}
let busy = false;
export async function distribute(now = Date.now()) {
  if (busy) return;
  busy = true;
  try {
    for (const j of query(
      "select * from distribution where state in ('pending','retry') and next<=? order by next limit 20",
      now,
    )) {
      const x = current(j.message);
      const valid = () =>
        x &&
        x.version === j.version &&
        current(j.message).version === j.version &&
        visibleTo(current(j.message), person(j.person), now) &&
        contacts(j.cid).includes(j.person);
      let state = "cancelled";
      if (valid()) {
        if (!["sink", "failure"].includes(process.env.CDC_COMM_MAIL))
          state = "unconfigured";
        else
          try {
            if (process.env.CDC_COMM_MAIL === "failure") throw Error();
            const m = await nodemailer
              .createTransport({ streamTransport: true, buffer: true })
              .sendMail({
                from: "portal@cdc.example",
                to: j.person + "@" + j.cid.toLowerCase() + ".example",
                subject: "CDC Portal",
                text: "CDC Portal · /poc/messages/" + j.message,
              });
            if (valid()) {
              exec(
                "insert or ignore into mail_sink values(?,?,?,?,?)",
                j.message,
                j.version,
                j.cid,
                j.person,
                m.message,
              );
              state = "sink";
            }
          } catch {
            state = j.attempts < 2 ? "retry" : "failed";
          }
      }
      exec(
        "update distribution set attempts=attempts+1,state=?,next=? where message=? and version=? and cid=? and person=?",
        state,
        now + 30000 * 2 ** j.attempts,
        j.message,
        j.version,
        j.cid,
        j.person,
      );
      log("communication.channel", j.message, j.cid, null, state);
    }
  } finally {
    busy = false;
  }
}
export const purge = (now = Date.now()) =>
  transaction(() => {
    const older = now - 90 * 86400000;
    for (const x of query(
      "select message,version from editions where end<=? and status!='archived'",
      older,
    )) {
      for (const t of ["mail_sink", "distribution", "receipts_ui", "audience"])
        exec(
          "delete from " + t + " where message=? and version=?",
          x.message,
          x.version,
        );
      exec(
        "update editions set data='{}',status='archived' where message=? and version=?",
        x.message,
        x.version,
      );
      log("communication.retention", x.message);
    }
  });

const previews = new Map();
export function attachCommunications(router, { view, go, field }) {
  schema(
    "create table if not exists mail_sink(message integer,version integer,cid text,person text,data blob,primary key(message,version,cid,person))",
  );
  purge();
  setInterval(() => {
    try {
      purge();
    } catch {
      console.error("Communications retention failed");
    }
  }, 3600000).unref();
  setInterval(
    () => distribute().catch(() => console.error("Distribution paused")),
    15000,
  ).unref();
  router.use((r, s, next) => {
    updateNews(r, s);
    next();
  });
  function updateNews(r, s) {
    s.locals.unread -= s.locals.flashCount || 0;
    s.locals.news = visibleMessages(r.u, r.path === "/inbox");
    s.locals.flashCount = s.locals.news.filter(
      (n) =>
        n.kind === "flash" &&
        !n.expired &&
        (!n.seen || (n.reminded > n.seen && !n.ack)),
    ).length;
    s.locals.unread += s.locals.flashCount;
  }
  router.get("/messages/:id", (r, s) => {
    const x = current(r.params.id),
      u = r.u;
    must(visibleTo(x, u, Date.now(), true), 404);
    exec(
      "insert into receipts_ui(message,version,cid,person,seen) values(?,?,?,?,?) on conflict(message,version,person) do update set seen=excluded.seen",
      x.id,
      x.version,
      u.cid,
      u.name,
      Date.now(),
    );
    updateNews(r, s);
    log("communication.read", x.id, u.cid);
    view(s, "message", {
      item: {
        ...JSON.parse(x.data),
        mayAck: x.end > Date.now() && cap(u, "ackFlash"),
        kind: x.kind,
        id: x.id,
        version: x.version,
        ...receipt(x, u),
      },
    });
  });
  router.post("/messages/:id/ack", (r, s) => {
    const x = current(r.params.id),
      u = r.u;
    must(visibleTo(x, u) && x.kind === "flash", 404);
    must(cap(u, "ackFlash"), 403);
    must(
      exec(
        "update receipts_ui set ack=? where message=? and version=? and version=? and person=? and cid=? and seen is not null and ack is null",
        Date.now(),
        x.id,
        x.version,
        +r.body.version,
        u.name,
        u.cid,
      ).changes,
      409,
    );
    log("communication.ack", x.id, u.cid);
    go(s, "/messages/" + x.id);
  });
  function render(r, s, preview = null) {
    const u = r.u;
    must(sender(u), 403);
    const items = query(join + "order by e.at desc")
      .filter((x) => permitted(u, x))
      .map((x) => ({
        ...x,
        d: JSON.parse(x.data),
        ids: ids(x),
        stats: query(
          "select * from receipts_ui where message=? and version=?",
          x.id,
          x.version,
        ),
        jobs: query(
          "select * from distribution where message=? and version=?",
          x.id,
          x.version,
        ),
        history: query(
          "select * from editions where message=? order by version desc",
          x.id,
        ).filter((v) => permitted(u, { ...x, ...v })),
      }));
    const edit = items.find((x) => x.id === +r.query.edit);
    if (r.query.edit) must(edit, 404);
    const mode =
      preview?.kind ||
      edit?.kind ||
      (["flash", "history"].includes(r.query.tab) ? r.query.tab : "banner");
    view(s, "communications", {
      mode,
      items,
      edit,
      preview,
      local,
      targets: customers(u),
      globalOK: globalOK(u),
    });
  }
  router.get("/communications", renderPage);
  function renderPage(r, s) {
    render(r, s);
  }
  router.post("/communications/preview", (r, s) => {
    const b = r.body,
      u = r.u;
    must(sender(u) && (!b.global || globalOK(u)), 403);
    const allowed = customers(u).map((c) => c.cid);
    const cids = b.global ? allowed : [...new Set([b.cid || []].flat())];
    must(cids.length && cids.every((cid) => allowed.includes(cid)), 403);
    const p = {
      cids,
      global: +!!b.global,
      kind: b.kind,
      version: +b.version || 0,
      id: +b.id || 0,
      email: +(b.email === "yes"),
      status: b.status,
      start: instant(b.start),
      end: instant(b.end),
      data: {
        summary: String(b.summary || "").slice(0, 250),
        title: field(b.title, 150),
        body: field(b.body, 4000),
        category: field(b.category, 90),
        language: b.language,
        recommendation: String(b.recommendation || "").slice(0, 600),
        link: String(b.link || ""),
      },
    };
    must(
      p.end > p.start &&
        p.end > Date.now() &&
        ["draft", "published"].includes(p.status) &&
        ["flash", "banner"].includes(b.kind) &&
        ["sv", "en"].includes(b.language) &&
        (!p.data.link ||
          /^\/poc\/(services|reports|inbox|work)$/.test(p.data.link)),
    );
    if (p.id) must(current(p.id) && permitted(u, current(p.id)), 404);
    const token = randomUUID(),
      recipients = cids
        .flatMap((cid) => contacts(cid).map((n) => cid + "/" + n))
        .sort();
    previews.set(token, {
      p,
      recipients,
      owner: u.name,
      expires: Date.now() + 600000,
    });
    for (const [k, v] of previews)
      if (v.expires < Date.now() || previews.size > 200) previews.delete(k);
    render(r, s, { ...p, token, count: recipients.length });
  });
  router.post("/communications/confirm", (r, s) => {
    const x = previews.get(r.body.token);
    must(
      sender(r.u) &&
        x?.owner === r.u.name &&
        x.expires > Date.now() &&
        r.body.confirm === "yes",
      403,
    );
    const p = x.p;
    must(p.end > Date.now(), 409);
    const ids = p.global ? customers(r.u).map((c) => c.cid) : p.cids;
    must(
      ids.join() === p.cids.join() &&
        (!p.email ||
          ids
            .flatMap((cid) => contacts(cid).map((n) => cid + "/" + n))
            .sort()
            .join() === x.recipients.join()),
      409,
    );
    transaction(() => publish(r.u, p));
    previews.delete(r.body.token);
    go(s, "/communications?tab=history");
  });
  router.post("/communications/:id/:action", (r, s) => {
    const x = current(r.params.id),
      u = r.u,
      b = r.body;
    must(sender(u) && x && permitted(u, x), 403);
    must(!x.revoked && x.version === +b.version, 409);
    transaction(() => {
      if (r.params.action === "revoke") {
        exec("update communications set revoked=1 where id=?", x.id);
        exec(
          "update distribution set state='cancelled' where message=? and state not in ('sink','cancelled')",
          x.id,
        );
      } else if (r.params.action === "retry") {
        exec(
          "update distribution set state='pending',next=?,attempts=0 where message=? and version=? and state in ('unconfigured','failed')",
          Date.now(),
          x.id,
          x.version,
        );
      } else {
        must(
          !get(
            "select 1 from receipts_ui where message=? and version=? and cid=? and ack is not null",
            x.id,
            x.version,
            b.cid || "",
          ),
          409,
        );
        must(
          r.params.action === "remind" &&
            x.kind === "flash" &&
            grants(u, b.cid) &&
            (x.global || ids(x).includes(b.cid)),
          403,
        );
        for (const p of query(
          "select * from users where cid=? and active",
          b.cid,
        ))
          if (visibleTo(x, p) && cap(p, "ackFlash")) {
            exec(
              "insert into receipts_ui(message,version,cid,person,reminded) values(?,?,?,?,?) on conflict(message,version,person) do update set reminded=excluded.reminded where ack is null and coalesce(reminded,0)<?",
              x.id,
              x.version,
              b.cid,
              p.name,
              Date.now(),
              Date.now() - 86400000,
            );
          }
      }
      log("communication." + r.params.action, x.id);
    });
    go(s, "/communications?tab=history");
  });
}
