import { navigation, attachShell } from "./enterprise/shell.js";
import catalog from "./enterprise/attack.json" with { type: "json" };
import { listFor, active } from "./enterprise/model.js";
import { stop, lifecycle } from "./enterprise/sla.js";
import {
  auditRequest,
  cap,
  covers,
  person,
  visible,
  restricted,
  get,
  log as journal,
} from "./enterprise/security.js";
import { enterprise, opened, panel } from "./enterprise/routes.js";
import { locale, validLanguage } from "./i18n.js";
import { settings, attachPreferences, caseOrder } from "./preferences.js";
import { customerContext, attachSDM, serviceKeys, assign } from "./sdm.js";
import { attachMail, destination, outbound } from "./connector.js";
import {
  directory,
  recipients,
  addRecipients,
  candidates,
  saveIndicators,
  classify,
} from "./intake.js";
import { features, details, prefixFor, techniques, tlps } from "./features.js";
import {
  memberships,
  safeIndicator,
  roleOptions,
  setAdditionalRoles,
  demoMode,
  demoSecret,
  initProfile,
  resolveNumber,
  audit,
} from "./store.js";
import express from "express";
import multer from "multer";
import { randomBytes, createHash } from "node:crypto";
import https from "node:https";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import {
  root,
  all,
  one,
  run,
  transaction,
  password,
  verify,
  allowed,
  personal,
  rights,
  roles,
  teams,
  statuses,
  priorities,
  kinds,
  verdicts,
  closed,
  late,
  num,
  event,
  extract,
  record,
  indicator,
} from "./store.js";
import { deliver } from "./mail.js";

const app = express(),
  router = express.Router(),
  base = "/poc",
  sessions = new Map();
const fail = (status = 400) => {
  throw Object.assign(Error(), { status });
};
const check = (condition, status) => {
  if (!condition) fail(status);
};
const field = (v, max = 200, min = 1) => {
  check(
    typeof v === "string" && v.trim().length >= min && v.trim().length <= max,
  );
  return v.trim();
};
const pick = (v, list) => {
  check(list.includes(v));
  return v;
};
const user = (n) => one("select * from users where name=?", n);
const can = (r, k) => check(allowed(r.u, k), 403);
const scope = (r, id) => {
  if (id) {
    check(covers(r.u, id), 404);
    r.tenant = id;
  } else check(!r.u.cid, 404);
  return id;
};
const ticket = (r, id) => {
  can(r, "read");
  const t = one("select * from permitted where id=?", resolveNumber(id));
  check(t, 404);
  scope(r, t.cid);
  r.ticketId = t.id;
  return t;
};
const go = (s, path) => s.redirect(303, base + path);
const view = (s, page, data = {}) => s.render("index", { page, ...data });
const sid = (r) =>
  r.headers.cookie?.match(/(?:^|; *)cdc_poc=([0-9a-f]{64})(?:;|$)/)?.[1];
function current(r) {
  const session = sessions.get(sid(r));
  if (session?.end > Date.now()) {
    const u = user(session.name);
    if (u?.active) return u;
  }
}
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 4 },
});
app.disable("x-powered-by");
app.set("view engine", "ejs");
app.use((r, s, next) => {
  s.set({
    "Content-Security-Policy":
      "default-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'; object-src 'none'",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "same-origin",
  });

  next();
});
app.get("/", (r, s) => go(s, "/"));
app.use(base, router);
router.get("/static/roboto.woff2", (r, s) =>
  s.sendFile(
    "node_modules/@fontsource-variable/roboto/files/roboto-latin-wght-normal.woff2",
    { root: process.cwd() },
  ),
);
router.get("/static/cytoscape.js", (r, s) =>
  s.sendFile("node_modules/cytoscape/dist/cytoscape.min.js", {
    root: process.cwd(),
  }),
);
router.use("/static", express.static("public"));
router.use(auditRequest);
router.use((r, s, next) => {
  r.u = current(r);
  const portal = settings();
  const preferredLanguage = r.u
    ? one("select language from user_language where name=?", r.u.name)
        ?.language || "default"
    : "default";
  const guestLanguage =
    !r.u && ["/", "/login"].includes(r.path) && validLanguage(r.query.lang)
      ? r.query.lang
      : portal.language;
  const language =
    preferredLanguage === "default" ? guestLanguage : preferredLanguage;
  Object.assign(s.locals, { portal, preferredLanguage, ...locale(language) });
  s.set("Content-Language", language);
  if (r.method === "POST")
    check(r.headers.origin === "https://" + r.headers.host, 403);
  next();
});
router.use(express.urlencoded({ extended: false, limit: "64kb" }));
router.post("/login", (r, s) => {
  const u = user(field(r.body.name, 64));
  r.identity = u?.name || "unknown";
  if (!u?.active || !verify(field(r.body.password, 200), u.hash))
    return s.status(401).render("login", { error: true, portal: settings() });
  sessions.delete(sid(r));
  const id = randomBytes(32).toString("hex");
  sessions.set(id, { name: u.name, end: Date.now() + 8 * 3600000 });
  s.cookie("cdc_poc", id, {
    secure: true,
    httpOnly: true,
    sameSite: "strict",
    path: base,
    maxAge: 8 * 3600000,
  });
  go(s, navigation(u).landing?.path || "/");
});
router.use((r, s, next) => {
  s.locals.changed = r.query.changed === "1";
  if (!r.u)
    return r.method === "GET"
      ? s.status(r.path === "/" ? 200 : 401).render("login", { error: false })
      : s.sendStatus(401);
  const u = r.u;
  if (
    get("select 1 from limited where name=?", u.name) &&
    /^\/(admin|settings|mailboxes)(\/|$)/i.test(r.path)
  )
    check(false, 403);
  next();
});
attachOptions(router);
router.use((r, s, next) => {
  const u = r.u,
    staff = personal(u);
  const customers = all(
    "select c.*,p.prefix,p.services,p.revision,p.description from organisations c join profiles p on p.cid=c.cid where (? is null or c.cid=?) order by c.cid",
    u.cid,
    u.cid,
  );
  const delivery = customerContext(customers, u);
  Object.assign(s.locals, {
    ...delivery,
    has: (k) => cap(u, k),
    slaLabel: (k) =>
      s.locals.language === "en"
        ? k
        : {
            "On time": "I tid",
            "At risk": "I riskzon",
            Late: "Försenad",
            Paused: "Pausad",
            Stopped: "Stoppad",
            Unknown: "Okänd",
          }[k],
    segmentLabel: (k) =>
      (s.locals.language === "en"
        ? {
            incident: "Active incidents",
            critical: "Critical",
            exposed: "SLA at risk or late",
            new: "New cases",
            unassigned: "Unassigned",
          }
        : {
            incident: "Aktiva incidenter",
            critical: "Kritiska",
            exposed: "SLA-risk eller försenat",
            new: "Nya ärenden",
            unassigned: "Ej tilldelade",
          })[k],
    en: s.locals.language === "en",
    profile:
      one("select display,email,phone from people where name=?", u.name) || {},
    me: u.name,
    shared: demoMode(),
    unread: allowed(u, "read")
      ? one(
          "select count(*) n from permitted_alerts a join permitted t on a.ticket=t.id where a.person=? and a.seen=0 and (? is null or t.cid=?)",
          u.name,
          u.cid,
          u.cid,
        ).n +
        (staff ? delivery.pending.filter((x) => x.state === "new").length : 0)
      : 0,
    staff,
    role: memberships(u).map(s.locals.tr).join(" · "),
    roleOptions,
    memberships,
    safeIndicator,
    can: (k) => allowed(u, k),
    customers,
    teams,
    statuses: s.locals.labels(statuses),
    priorities: s.locals.labels(priorities),
    kinds,
    verdicts,
    closed,
    late,
    num,
    rights: s.locals.labels(rights),
    roles,
  });
  next();
});
router.post("/logout", (r, s) => {
  sessions.delete(sid(r));
  s.clearCookie("cdc_poc", { path: base });
  go(s, "/");
});

import { attachOptions } from "./enterprise/options.js";
attachShell(router, { go });
enterprise(router, { ticket, view, can, scope, go, check, field });
attachPreferences(router, { can, check, view, field, go, sessions });
attachSDM(router, { can, scope, view, go, check, field, pick });
attachMail(router, { can, go, check, view });
features(router, { can, scope, view, go, check, field, pick, ticket });
import { queue, operations, filters } from "./enterprise/overview.js";
function list(r) {
  return queue(r.u, scope(r, r.query.cid || r.u.cid), r.query);
}
router.get("/", (r, s) => {
  if (!allowed(r.u, "kpi"))
    return allowed(r.u, "read")
      ? go(s, "/cases")
      : allowed(r.u, "admin")
        ? go(s, "/admin")
        : view(s, "locked");
  const result = list(r),
    rows = result.rows,
    open = rows.filter((t) => !closed(t)),
    answered = rows.filter((t) => t.first),
    solved = rows.filter((t) => t.finished);
  const mean = (arr, key) =>
    arr.length
      ? Math.round(
          arr.reduce((n, t) => n + t[key] - t.created, 0) / arr.length / 60000,
        ) + " min"
      : "–";
  const within = answered.filter((t) => t.first <= t.replyDue).length;
  const assessed =
    answered.length +
    rows.filter((t) => !t.first && t.replyDue < Date.now()).length;
  const access = allowed(r.u, "read"),
    cid = r.u.cid;
  const deadlines = access
    ? open.flatMap((t) => t.deadlines).sort((a, b) => a.due - b.due)
    : [];
  const publications =
    cid && access
      ? ["report", "bulletin"]
          .flatMap((kind) => listFor(r.u, cid, kind))
          .sort((a, b) => b.at - a.at)
          .slice(0, 5)
      : [];
  const serviceTools =
    access && cap(r.u, "profile")
      ? [...new Set(cid ? [cid] : rows.map((t) => t.cid))].flatMap((id) =>
          listFor(r.u, id, "tool")
            .filter((o) => active(o.d) && !o.ticket)
            .map((o) => ({
              cid: id,
              status: o.d.status,
              platform: o.d.platform,
            })),
        )
      : [];
  view(s, "home", {
    serviceTools,
    ...result,
    deadlines,
    publications,
    ops: access && !cid ? operations(r.u, rows) : null,
    q: r.query,
    rows,
    open,
    answered,
    solved,
    mean,
    within,
    assessed,
  });
});
router.get("/cases", (r, s) => {
  can(r, "read");
  const q = r.query,
    str = String(q.search || "").toLowerCase();
  const filter =
    q.cid ||
    r.u.cid ||
    (!cap(r.u, "correlate") ? s.locals.customers[0]?.cid : null);
  if (str && !filter && cap(r.u, "correlate")) journal("correlation.search");
  const matches = str
    ? all(
        "select ticket,cid,object,value from listed_indicators where (? is null or cid=?) and instr(lower(value),?) order by value,cid,ticket",
        filter,
        filter,
        str,
      )
    : [];
  const hits = new Set(matches.map((i) => i.ticket));
  if (str)
    for (const match of all(
      "select c.ticket from classification c join permitted t on t.id=c.ticket where (? is null or t.cid=?) and (instr(lower(c.technique),?) or instr(lower(c.tlp),?))",
      r.u.cid,
      r.u.cid,
      str,
      str,
    ))
      hits.add(match.ticket);
  const result = list(r),
    rows = result.rows.filter(
      (t) =>
        (!q.status ||
          q.status === t.status ||
          (q.status === "open" && !closed(t)) ||
          (q.status === "late" && late(t))) &&
        (!q.team || t.team === q.team) &&
        (!q.mine || t.owner === r.u.name) &&
        (!q.priority || t.priority === q.priority) &&
        (!str ||
          hits.has(t.id) ||
          resolveNumber(str) === t.id ||
          [
            t.cid,
            t.title,
            num(t.id),
            t.ref,
            s.locals.customers.find((c) => c.cid === t.cid).name,
          ]
            .join(" ")
            .toLowerCase()
            .includes(str)),
    );
  const shown = new Set(rows.map((t) => t.id));
  const indicators = Map.groupBy(
    matches.filter((i) => shown.has(i.ticket)),
    (i) => i.object,
  );
  if (indicators.size && filter) journal("indicator.search", "", filter);
  view(s, "cases", {
    indicators,
    ...result,
    rows,
    q,
    queryString: filters(q),
    order: caseOrder(rows, q, s.locals.language),
  });
});
router.get("/customers", (r, s) => {
  can(r, "read");
  check(personal(r.u), 403);
  const service = r.query.service ? pick(r.query.service, serviceKeys) : "";
  const query = field(r.query.q || "", 100, 0);
  const rows = s.locals.customers
    .filter(
      (c) =>
        (!service || c.services.split(",").includes(service)) &&
        [c.name, c.cid, c.prefix, c.sector, c.manager]
          .join(" ")
          .toLowerCase()
          .includes(query.toLowerCase()),
    )
    .map((c) => ({
      ...c,
      tools: cap(r.u, "profile")
        ? listFor(r.u, c.cid, "tool").filter(
            (x) => active(x.d) && x.d.url && !x.ticket,
          )
        : [],
      open: one(
        "select count(*) n from permitted where cid=? and status not in ('Closed','Resolved')",
        c.cid,
      ).n,
      accounts: one(
        "select count(*) n from users where cid=? and active",
        c.cid,
      ).n,
    }));
  view(s, "customers", {
    service,
    query,
    total: s.locals.customers.length,
    customers: rows,
    layout: r.query.layout === "list" ? "list" : "cards",
  });
});
router.get("/new", (r, s) => {
  can(r, "create");
  can(r, "read");
  view(s, "new", {
    techniques: {
      ...techniques,
      ...Object.fromEntries(
        catalog.entries
          .filter((t) => !t.deprecated)
          .map((t) => [t.code, t.name]),
      ),
    },
    tlps,
  });
});
router.get("/new/people", (r, s) => {
  can(r, "create");
  can(r, "read");
  check(personal(r.u), 403);
  const cid = field(r.query.cid, 7);
  check(
    s.locals.customers.some((c) => c.cid === cid),
    404,
  );
  const term = String(r.query.term || "")
    .trim()
    .toLowerCase();
  s.json(
    term
      ? directory(r.u, cid)
          .filter((x) =>
            [x.name, x.display].some((v) => v?.toLowerCase().includes(term)),
          )
          .slice(0, 10)
      : [],
  );
});
router.post("/new/indicators", (r, s) => {
  can(r, "create");
  can(r, "read");
  const list = candidates(field(r.body.text, 10201, 0));
  const manual = field(r.body.manual ?? "", 10000, 0)
    .split(/[\s;]+/)
    .filter(Boolean);
  s.json({
    list: list.map(({ type, value }) => ({ type: s.locals.tr(type), value })),
    invalid: manual.find((x) => !indicator(x)) || "",
  });
});
router.post("/new", (r, s) => {
  can(r, "create");
  can(r, "read");
  const b = r.body,
    c = one(
      "select * from organisations where cid=?",
      scope(r, b.cid ?? r.u.cid),
    );
  check(c);
  const title = field(b.title),
    description = field(b.description, 10000),
    priority = pick(b.priority, Object.keys(priorities)),
    now = Date.now();
  const id = transaction(() => {
    const id = run(
      "insert into tickets(cid,title,description,kind,team,owner,priority,status,created,replyDue,due) values(?,?,?,'Rapport',?,'',?,'New',?,?,?)",
      c.cid,
      title,
      description,
      pick(b.team ?? "SOC", teams),
      priority,
      now,
      now + c.response * 3600000,
      now + c.resolution * 3600000,
    ).lastInsertRowid;
    classify(id, b, tlps, check);
    opened(id, r.u, b);
    r.ticketId = id;
    saveIndicators(id, r.u, b, title + " " + description, check);
    const cursor = one("select coalesce(max(id),0) id from alerts").id;
    event(id, r.u.name, "Rapport registrerad");
    addRecipients({ id, cid: c.cid }, r.u, b, check, cursor);
    return id;
  });
  go(s, "/cases/" + id);
});
router.get("/ioc", (r, s) => {
  can(r, "read");
  const cid = scope(
    r,
    r.query.cid ||
      r.u.cid ||
      (!cap(r.u, "correlate") ? s.locals.customers[0]?.cid : null),
  );
  if (!cid) check(cap(r.u, "correlate"), 403);
  journal(cid ? "indicator.search" : "correlation", "", cid);
  const rows = all(
    "select * from listed_indicators where (? is null or cid=?) and instr(lower(value),lower(?)) order by value,ticket desc",
    cid,
    cid,
    String(r.query.search || ""),
  );
  view(s, "ioc", {
    groups: Map.groupBy(rows, (i) => i.value),
    q: { ...r.query, cid, one: !cap(r.u, "correlate") },
  });
});
function safeReference(e) {
  const ref =
    /^(?:Huvudincident|Utredning skapad ·|Motåtgärd skapad ·|Länkat till) ([A-Z0-9]+-[0-9]+)$/.exec(
      e.body,
    );
  return (
    !ref || !!one("select id from permitted where id=?", resolveNumber(ref[1]))
  );
}
router.get("/inbox", (r, s) => {
  can(r, "read");
  const rows = all(
    "select e.id,e.at,e.author,e.body,e.ticket,e.channel,t.title,t.cid from events e join permitted t on t.id=e.ticket where (? is null or t.cid=?) and (not e.internal or ?) order by e.at desc,e.id desc limit 80",
    r.u.cid,
    r.u.cid,
    +personal(r.u),
  );
  view(s, "inbox", { rows: rows.filter(safeReference) });
});
router.get("/tasks", (r, s) => {
  can(r, "read");
  can(r, "work");
  const rows = all(
    "select a.*,t.title as subject,t.cid from tasks a join permitted t on a.ticket=t.id where not a.done and (?='' or a.team=?) order by a.id desc",
    String(r.query.team || ""),
    String(r.query.team || ""),
  );
  view(s, "tasks", { rows, q: r.query });
});
router.get("/cases/:id", (r, s) => {
  const t = ticket(r, r.params.id),
    id = t.id,
    staff = +personal(r.u);
  const events = all(
    "select id,author,body,internal,at,channel,eml is not null as mail from events where ticket=? and (not internal or ?) order by at desc,id desc",
    id,
    staff,
  );
  const files = all(
    "select id,name,sha,internal from files where ticket=? and (not internal or ?)",
    id,
    staff,
  );
  const tasks = staff ? all("select * from tasks where ticket=?", id) : [];
  const iocs = all("select * from listed_indicators where ticket=?", id);
  const links = all(
    "select t.id,t.title,t.kind from permitted t join links l on (l.a=t.id and l.b=?) or (l.b=t.id and l.a=?) where t.cid=?",
    id,
    id,
    t.cid,
  );
  view(s, "detail", {
    backToQueue: "/poc/cases?" + filters(r.query),
    t,
    events: events.filter(safeReference),
    files,
    tasks,
    iocs,
    ...details(t, r.u),
    ...panel(t, r.u, s.locals),
    classification: one("select * from classification where ticket=?", id),
    recipients: recipients(t, r.u),
    external: staff && !restricted(id) ? destination(t) : null,
    links,
    customer: s.locals.customers.find((c) => c.cid === t.cid),
  });
});
router.get("/cases/:id/:type/:file", (r, s) => {
  const t = ticket(r, r.params.id),
    file = Number(r.params.file);
  const mail = pick(r.params.type, ["mail", "files"]) === "mail";
  const row = one(
    mail
      ? "select eml as data,internal from events where ticket=? and id=?"
      : "select data,internal from files where ticket=? and id=?",
    t.id,
    file,
  );
  check(row?.data && (!row.internal || personal(r.u)), 404);
  s.attachment(num(t.id) + "-" + file + (mail ? ".eml" : ".bin")).send(
    Buffer.from(row.data),
  );
});
router.post("/cases/:id/files", upload.single("file"), (r, s) => {
  const t = ticket(r, r.params.id),
    internal = r.body.internal === "yes",
    f = r.file;
  can(r, internal ? "work" : "reply");
  check(f?.size);
  const sha = createHash("sha256").update(f.buffer).digest("hex");
  transaction(() => {
    run(
      "insert into files(ticket,name,data,sha,internal) values(?,?,?,?,?)",
      t.id,
      f.originalname,
      f.buffer,
      sha,
      +internal,
    );
    event(t.id, r.u.name, "Bilaga · " + f.originalname, internal);
  });
  go(s, "/cases/" + t.id + "#files");
});
router.post("/cases/:id/:op", async (r, s) => {
  const t = ticket(r, r.params.id),
    id = t.id,
    b = r.body,
    op = r.params.op,
    author = r.u.name;
  const log = (msg, internal = true) => event(id, author, msg, internal);
  let anchor = "dialog";
  if (op === "tag") {
    can(r, "reply");
    transaction(() => {
      addRecipients(t, r.u, b, check);
      run(
        "insert into events(ticket,author,body,internal,at,channel) values(?,?,?,?,?,?)",
        id,
        author,
        "Taggar tillagda",
        +personal(r.u),
        Date.now(),
        "Portal",
      );
    });
    return go(s, "/cases/" + id + "#tags");
  }
  if (op === "post") {
    if (!personal(r.u)) check(b.mode === undefined || b.mode === "Portal", 403);
    const mode = pick(b.mode ?? "Portal", [
        "Portal",
        "Intern",
        "S/MIME",
        "OpenPGP",
        "SMTP S/MIME",
        "SMTP OpenPGP",
      ]),
      internal = mode === "Intern",
      mail = !["Portal", "Intern"].includes(mode);
    can(r, internal ? "work" : "reply");
    const text = field(b.body, 10000),
      staff = personal(r.u);
    let m;
    if (mail) {
      check(!restricted(t.id), 403);
      can(r, "mail");
      if (mode.startsWith("SMTP ")) {
        check(staff && destination(t), 403);
        m = await outbound(t, mode.slice(5), text, () => {
          check(r.u?.name === author, 403);
          check(!restricted(t.id), 403);
          can(r, "mail");
          can(r, "reply");
          check(ticket(r, id).revision === t.revision, 409);
        });
      } else m = await deliver(t, staff, mode, text);
      check(r.u?.name === author, 403);
      check(!restricted(t.id), 403);
      can(r, "mail");
      can(r, "reply");
      check(ticket(r, id).revision === t.revision, 409);
    }
    transaction(() => {
      const n = event(
        id,
        author,
        m?.body || text,
        internal,
        Date.now(),
        m?.channel || mode,
        m?.eml || null,
      );
      if (staff && !internal) {
        stop(id, "notify");
        stop(id, "update");
      }
      extract(id, text, "Inlägg #" + n);
      if (!internal && staff)
        run(
          "insert or ignore into acknowledgement values(?,?)",
          id,
          Date.now(),
        );
      if (!internal && staff)
        run(
          "update tickets set first=coalesce(first,?) where id=?",
          Date.now(),
          id,
        );
      if (!staff && (closed(t) || t.status === "WaitingCustomer")) {
        run(
          "update tickets set status='InProgress',finished=null,revision=revision+1 where id=?",
          id,
        );
        lifecycle(t);
        log("Kundsvar · ärendet återupptaget", false);
      }
    });
  } else
    transaction(() => {
      can(r, op === "ioc" || op === "review" ? "ioc" : "work");
      switch (op) {
        case "assign": {
          check(t.revision === Number(b.revision), 409);
          const team = pick(b.team, teams),
            owner = b.owner || "",
            status = pick(b.status, Object.keys(statuses)),
            priority = pick(b.priority, Object.keys(priorities)),
            kind = pick(b.kind, kinds);
          if (one("select 1 from children where child=?", id))
            check(["Utredning", "Motåtgärd"].includes(kind), 409);
          if (one("select 1 from children where parent=?", id))
            check(kind === "Incident", 409);
          if (closed({ status }))
            check(
              !one(
                "select 1 from children c join permitted t on t.id=c.child where c.parent=? and t.status not in ('Closed','Resolved')",
                id,
              ),
              409,
            );
          if (owner) {
            const u = user(owner);
            check(u && allowed(u, "work") && visible(u, id));
          }
          const finished = closed({ status }) ? t.finished || Date.now() : null;
          run(
            "update tickets set team=?,owner=?,status=?,kind=?,priority=?,finished=?,revision=revision+1 where id=?",
            team,
            owner,
            status,
            kind,
            priority,
            finished,
            id,
          );
          lifecycle(t);
          log(
            [
              kind,
              team,
              owner || "Ej tilldelat",
              statuses[status],
              priorities[priority],
            ].join(" · "),
            false,
          );
          anchor = "assign";
          break;
        }
        case "contact":
          run(
            "update tickets set ref=?,contact=? where id=?",
            field(b.ref, 100, 0),
            field(b.contact, 120, 0),
            id,
          );
          log("Kontakt och referens uppdaterade");
          anchor = "contact";
          break;
        case "task":
          run(
            "insert into tasks(ticket,title,team) values(?,?,?)",
            id,
            field(b.title),
            pick(b.team, teams),
          );
          log(b.team + " · " + b.title);
          anchor = "tasks";
          break;
        case "toggle": {
          const a = one(
            "select * from tasks where id=? and ticket=?",
            Number(b.task),
            id,
          );
          check(a, 404);
          run("update tasks set done=1-done where id=?", a.id);
          log((a.done ? "Återöppnad" : "Klar") + " · " + a.title);
          anchor = "tasks";
          break;
        }
        case "link": {
          const other = ticket(r, resolveNumber(field(b.other, 26)));
          check(other.cid === t.cid && other.id !== id, 404);
          run(
            "insert or ignore into links values(?,?)",
            Math.min(id, other.id),
            Math.max(id, other.id),
          );
          log("Länkat till " + num(other.id));
          event(other.id, author, "Länkat till " + num(id), 1);
          anchor = "links";
          break;
        }
        case "ioc":
          check(record(id, field(b.value, 512), "Manuell · " + author, false));
          log("IOC registrerad · " + b.value);
          anchor = "ioc";
          break;
        case "review": {
          const i = one(
            "select * from listed_indicators where id=? and ticket=?",
            Number(b.indicator),
            id,
          );
          check(i, 404);
          const verdict = pick(b.verdict, verdicts),
            visible = +(b.visible === "yes");
          check(!visible || i.sighting_tlp !== "TLP:RED", 403);
          run(
            "update iocs set visible=?,verdict=? where id=?",
            visible,
            verdict,
            i.id,
          );
          log(
            i.value +
              " · " +
              verdict +
              (visible ? " · delad med kund" : " · intern"),
          );
          anchor = "ioc";
          break;
        }
        default:
          fail(404);
      }
    });
  go(s, "/cases/" + id + "#" + anchor);
});
import {
  attachGroups,
  directory as userDirectory,
} from "./enterprise/groups.js";
attachGroups(router, { view, go, can, field });
router.get("/admin/roles", (r, s) => {
  can(r, "admin");
  view(s, "baseRoles", {
    groups: all("select * from groups"),
    users: all("select name,role from users").map((u) => ({
      ...u,
      selected: memberships(u),
    })),
  });
});
router.get(["/admin", "/admin/user", "/admin/customer"], (r, s) => {
  can(r, "admin");
  const mode =
    r.path === "/admin/customer"
      ? "customer"
      : r.path === "/admin/user"
        ? r.query.kind === "staff"
          ? "staff"
          : "user"
        : "manage";
  const cid = r.query.cid || "";
  check(
    !cid || (mode === "user" && s.locals.customers.some((c) => c.cid === cid)),
  );
  const users = all(
    "select name,role,cid,rules,active from users order by cid,name",
  ).map((u) => ({ ...u, selected: memberships(u) }));
  let n = 1;
  while (
    s.locals.customers.some((c) => c.cid === "C" + String(n).padStart(2, "0"))
  )
    n++;
  view(s, "admin", {
    users,
    mode,
    cid,
    nextId: "C" + String(n).padStart(2, "0"),
    saved: users.find((u) => u.name === r.query.saved)?.name,
    groups: all("select * from groups"),
    directory: mode === "manage" ? userDirectory(r, users) : null,
  });
});
function selectedRoles(raw, cid) {
  const values = Array.isArray(raw) ? raw : [raw];
  const selected = roleOptions(cid).filter((role) => values.includes(role));
  check(selected.length && selected.length === values.length);
  return selected;
}
function accountAudit(cid, actor, body) {
  if (cid) audit(cid, actor, body);
  else
    run(
      "insert into settings_log(at,person,body) values(?,?,?)",
      Date.now(),
      actor,
      body,
    );
}
router.post("/admin/:op", (r, s) => {
  can(r, "admin");
  const b = r.body;
  let destination = "/admin";
  let affected = [];
  if (r.params.op === "status") {
    check(r.u.role === "Admin" && !r.u.cid && cap(r.u, "scope"), 403);
    const names = [...new Set([b.account].flat())];
    const state = pick(b.state, ["0", "1"]);
    check(
      names.length > 0 &&
        names.length <= 50 &&
        names.every((n) => typeof n === "string"),
    );
    const session = sessions.get(sid(r));
    const valid = () =>
      names.every((n) => {
        const u = person(n);
        return (
          u &&
          u.name !== r.u.name &&
          u.role !== "Admin" &&
          !allowed(u, "admin") &&
          !JSON.parse(u.rules).admin &&
          u.active !== +state
        );
      });
    check(valid(), 409);
    if (!b.confirm) {
      session.review = {
        names,
        state,
        key: randomBytes(24).toString("hex"),
        until: Date.now() + 300000,
      };
      return view(s, "statusReview", { review: session.review });
    }
    const review = session.review;
    delete session.review;
    check(
      review &&
        review.key === b.confirm &&
        review.state === state &&
        review.until > Date.now() &&
        JSON.stringify(review.names) === JSON.stringify(names),
      409,
    );
    affected = names;
    destination = "/admin?changed=1";
  }
  transaction(() => {
    switch (r.params.op) {
      case "status": {
        for (const n of affected) {
          const u = person(n);
          run("update users set active=? where name=?", +b.state, n);
          accountAudit(
            u.cid,
            r.u.name,
            "Kontostatus · " +
              n +
              " · " +
              (b.state === "1" ? "aktivt" : "inaktivt"),
          );
          journal("users.status", n, u.cid, null, "ok", { active: +b.state });
        }
        break;
      }
      case "customer": {
        const cid = field(b.cid, 7).toUpperCase();
        check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(field(b.email)));
        destination = allowed(r.u, "read")
          ? "/customers/" + cid
          : "/admin/user?cid=" + cid;
        check(
          /^C[0-9]{2,6}$/.test(cid) &&
            !one("select * from organisations where cid=?", cid),
        );
        run(
          "insert into customers values(?,?,?,?,?,?)",
          cid,
          field(b.name),
          field(b.sector),
          field(b.email),
          s.locals.portal.response,
          s.locals.portal.resolution,
        );
        initProfile(
          { cid, email: b.email },
          r.u.name,
          prefixFor(b.prefix || "SK" + cid.slice(1), cid, check),
          serviceKeys.filter((x) => b[x] === "yes"),
        );
        if (b.manager) {
          const manager = user(b.manager);
          check(
            manager &&
              !manager.cid &&
              allowed(manager, "read") &&
              covers(manager, cid),
          );
          assign(cid, b.manager, r.u.name);
        }
        break;
      }
      case "user": {
        const name = field(b.name, 50).toLowerCase();
        check(/^[a-z0-9._-]+$/.test(name) && !user(name));
        const cid = b.cid || null;
        check(!cid || s.locals.customers.some((c) => c.cid === cid));
        const selected = selectedRoles(b.role, cid);
        check(!b.kind || b.kind === (cid ? "user" : "staff"));
        check(
          !b.admin || (!cid && r.u.role === "Admin" && b.admin === "yes"),
          403,
        );
        run(
          "insert into users(name,hash,role,cid) values(?,?,?,?)",
          name,
          password(
            !b.password && demoMode()
              ? demoSecret()
              : field(b.password, 200, 8),
          ),
          selected[0],
          cid,
        );
        setAdditionalRoles(name, selected);
        if (b.admin)
          run(
            "update users set rules=? where name=?",
            JSON.stringify({ admin: true }),
            name,
          );
        accountAudit(
          cid,
          r.u.name,
          "Nytt konto · " +
            name +
            " · " +
            selected.join(", ") +
            (b.admin ? " · Administratör" : ""),
        );
        destination = "/admin?saved=" + name + "#person-" + name;
        break;
      }
      case "group": {
        destination = "/admin/roles";
        const role = pick(b.role, Object.keys(roles));
        check(role !== "Admin");
        const grants = Object.keys(rights).filter(
          (k) =>
            b[k] === "yes" &&
            k !== "admin" &&
            (!role.startsWith("Kund") || roles.Kund.includes(k)),
        );
        run(
          "update groups set grants=? where name=?",
          JSON.stringify(grants),
          role,
        );
        accountAudit(
          null,
          r.u.name,
          "Grupp " + role + " · " + grants.map((k) => rights[k]).join(", "),
        );
        for (const row of all(
          "select distinct u.cid from users u join memberships m on u.name=m.name where m.role=? and u.cid is not null",
          role,
        ))
          audit(
            row.cid,
            r.u.name,
            "Grupp " + role + " · " + grants.map((k) => rights[k]).join(", "),
          );
        break;
      }
      case "person": {
        const u = user(field(b.name));
        check(u && u.name !== r.u.name && u.role !== "Admin");
        check(b.cid === undefined || b.cid === (u.cid || ""));
        const selected = selectedRoles(b.role, u.cid);
        const previousRoles = memberships(u);
        check(
          !b.admin || (!u.cid && r.u.role === "Admin" && b.admin === "yes"),
          403,
        );
        destination = "/admin?saved=" + u.name + "#person-" + u.name;
        const rules = {};
        if (!u.cid) {
          const previous = !!JSON.parse(u.rules).admin;
          check(r.u.role === "Admin" || !previous, 403);
          if (r.u.role === "Admin" && b.admin === "yes") rules.admin = true;
          if (previous !== !!rules.admin)
            run(
              "insert into settings_log(at,person,body) values(?,?,?)",
              Date.now(),
              r.u.name,
              "Administratörsrättigheter · " +
                u.name +
                (rules.admin ? " tilldelade" : " återkallade"),
            );
        }
        for (const k of Object.keys(rights)) {
          if (k === "admin" || (u.cid && !roles.Kund.includes(k))) continue;
          if (["yes", "no"].includes(b[k])) rules[k] = b[k] === "yes";
        }
        const hash = b.password ? password(field(b.password, 200, 12)) : u.hash;
        run(
          "update users set hash=?,active=?,role=?,rules=? where name=?",
          hash,
          +(b.active === "yes"),
          selected[0],
          JSON.stringify(rules),
          u.name,
        );
        setAdditionalRoles(u.name, selected);
        accountAudit(
          u.cid,
          r.u.name,
          "Konto · " +
            u.name +
            " · " +
            previousRoles.join(", ") +
            " → " +
            selected.join(", ") +
            " · " +
            (b.active === "yes" ? "aktivt" : "inaktivt") +
            " · behörigheter " +
            u.rules +
            " → " +
            JSON.stringify(rules) +
            (b.password ? " · lösenord ändrat" : ""),
        );
        break;
      }
      default:
        fail(404);
    }
    for (const a of all("select name,ticket from red where steward=1"))
      check(
        visible(person(a.name), a.ticket) && cap(person(a.name), "acl"),
        409,
      );
  });
  if (r.params.op === "person") affected = [b.name];
  for (const [id, v] of sessions)
    if (affected.includes(v.name)) sessions.delete(id);
  go(s, destination);
});
app.use((e, r, s, next) => {
  if (r.u) journal("failure", r.ticketId || "", r.tenant, r.ticketId, "denied");
  const code = e instanceof multer.MulterError ? 413 : e.status || 500;
  if (code >= 500)
    console.error(
      "CDC",
      e.name,
      e.code || "",
      e.stack
        ?.split("\n")
        .find((x) => x.includes("file://"))
        ?.trim()
        .slice(0, 120),
    );
  s.status(code)
    .type("text")
    .send(
      (s.locals.tr || String)(
        {
          400: "Kontrollera inmatningen, vald grupp och kund.",
          403: "Åtkomst nekad.",
          404: "Hittades inte.",
          409: "Ändringen är inte längre möjlig. Kontrollera öppna underärenden och uppdatera sidan.",
          413: "För stor fil.",
          422: "Ange ett ledigt prefix med 2–12 bokstäver eller siffror. Börja med A–Z. CDC är reserverat.",
        }[code] || "Åtgärden kunde inte genomföras.",
      ),
    );
});
if (process.env.CDC_EXERCISE === "1")
  (await import("./enterprise/exercise.js")).exercise();
const port = Number(process.env.PORT || 8443),
  host = process.env.BIND || "127.0.0.1";
if (process.env.TLS_PROXY === "1") app.listen(port, host);
else {
  const dns = process.env.DNS_NAME || "localhost";
  check(/^[a-zA-Z0-9.-]+$/.test(dns));
  const key = root + "/web-" + dns + ".key",
    cert = root + "/web-" + dns + ".crt";
  if (!fs.existsSync(key))
    execFileSync(
      "openssl",
      [
        "req",
        "-newkey",
        "rsa:3072",
        "-x509",
        "-nodes",
        "-days",
        "365",
        "-keyout",
        key,
        "-out",
        cert,
        "-subj",
        "/CN=" + dns,
        "-addext",
        "subjectAltName=DNS:" + dns + ",DNS:localhost,IP:127.0.0.1",
      ],
      { stdio: "ignore" },
    );
  https
    .createServer(
      { key: fs.readFileSync(key), cert: fs.readFileSync(cert) },
      app,
    )
    .listen(port, host);
}
