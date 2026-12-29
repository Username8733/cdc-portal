import { upgrade, upgradeChannels, upgradeWatches } from "./upgrade.js";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID, createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
export const context = new AsyncLocalStorage();
export const req = () => context.getStore();
export function must(ok, status = 400) {
  if (!ok) throw Object.assign(Error("Denied"), { status });
}
let db;
export const iterate = (sql, ...args) => db.prepare(sql).iterate(...args);
export const query = (sql, ...args) => db.prepare(sql).all(...args);
export const get = (sql, ...args) => db.prepare(sql).get(...args);
export const exec = (sql, ...args) => db.prepare(sql).run(...args);
export const person = (name) =>
  get("select name,role,active,rules,cid from users where name=?", name);
export const hash = (s) => createHash("sha256").update(s).digest("hex");
export const caps = [
  "profile",
  "edit",
  "contracts",
  "mandate",
  "command",
  "approve",
  "schedule",
  "manager",
  "time",
  "correlate",
  "hunt",
  "detection",
  "audit",
  "release",
  "export",
  "acl",
  "scope",
  "connect",
  "request",
  "incident",
  "publish",
  "broadcast",
  "ackFlash",
];
const defaults = {
  Admin:
    "profile edit contracts mandate command schedule manager time detection export acl scope connect hunt",
  SOC: "profile edit time export",
  IRT: "profile edit time export",
  TI: "profile edit time export hunt",
  Pentest: "profile edit time export",
  SDM: "profile edit time export",
  Kund: "profile request export ackFlash",
  Kundläsare: "profile export",
};
export function cap(u, k) {
  if (
    !u?.active ||
    !caps.includes(k) ||
    (u.cid &&
      !["profile", "export", "request", "incident", "ackFlash"].includes(k))
  )
    return false;
  const p = get(
    "select grantValue v from grants where name=? and capability=?",
    u.name,
    k,
  );
  if (p) return !!p.v;
  if (
    query("select role from memberships where name=?", u.name).some(
      ({ role }) => roleCapability(role, k),
    )
  )
    return true;
  return (
    groupRights(u.cid).includes(k) &&
    !!get(
      "select 1 from access_members m join access_groups g on m.gid=g.id,json_each(g.permissions) j where m.name=? and not g.archived and g.cid is ? and j.value=?",
      u.name,
      u.cid,
      k,
    )
  );
}
export const groupRights = (cid) =>
  cid
    ? ["profile", "request", "export", "ackFlash"]
    : [
        "profile",
        "edit",
        "contracts",
        "time",
        "hunt",
        "detection",
        "export",
        "approve",
      ];
export const roleCapability = (role, k) =>
  get(
    "select grantValue v from grants where name=? and capability=?",
    "@" + role,
    k,
  )?.v ?? defaults[role]?.split(" ").includes(k);
export function read(u) {
  return !!(
    u?.active &&
    (JSON.parse(u.rules).read ??
      get(
        "select 1 from memberships m join groups g on g.name=m.role,json_each(g.grants) j where m.name=? and j.value='read'",
        u.name,
      ))
  );
}
export function covers(u, cid, mission) {
  if (!u?.active) return false;
  if (u.cid) return u.cid === cid;
  if (!get("select 1 from limited where name=?", u.name)) return true;
  return !!get(
    "select 1 from scopes where name=? and cid=? and (mission='*' or mission=? or ? is null)",
    u.name,
    cid,
    mission ?? null,
    mission ?? null,
  );
}
export function chain(id) {
  return query(
    `with recursive ancestors(id) as (select ? union select child.parent from children child join ancestors on child.child=ancestors.id)
 select t.id,t.cid,t.team,c.tlp,m.mission from ancestors a join tickets t on t.id=a.id left join classification c on c.ticket=a.id left join case_meta m on m.ticket=a.id`,
    id,
  );
}
export function visible(u, id) {
  if (!read(u)) return false;
  const parents = chain(id);
  return (
    parents.length > 0 &&
    parents.every(
      (t) =>
        covers(u, t.cid, t.mission || t.team) &&
        (t.tlp !== "TLP:RED" ||
          get("select 1 from red where ticket=? and name=?", t.id, u.name)),
    )
  );
}
export const restricted = (id) =>
  chain(id).some((x) => ["TLP:RED", "TLP:AMBER+STRICT"].includes(x.tlp));
export function log(
  action,
  object = "",
  cid = null,
  ticket = null,
  result = "ok",
  meta = {},
) {
  const r = req();
  exec(
    "insert into ledger values(?,?,?,?,?,?,?,?,?,?)",
    randomUUID(),
    Date.now(),
    r?.u?.name || r?.identity || "service",
    cid,
    action,
    String(object),
    ticket,
    result,
    r?.trace || randomUUID(),
    JSON.stringify(meta),
  );
}
export function start(database, root) {
  db = database;
  db.exec("pragma busy_timeout=5000;pragma recursive_triggers=on");
  if (
    get("pragma user_version").user_version < 11 &&
    get("select 1 from sqlite_master where name='tickets'")
  ) {
    const file =
      root +
      "/before-" +
      (get("pragma user_version").user_version < 7
        ? "7"
        : get("pragma user_version").user_version === 10
          ? "11"
          : get("pragma user_version").user_version === 9
            ? "10"
            : "8") +
      "-" +
      randomUUID() +
      ".sqlite";
    exec("vacuum into ?", file);
    const copy = new DatabaseSync(file, { readOnly: true });
    must(
      copy.prepare("pragma integrity_check").get().integrity_check === "ok" &&
        !copy.prepare("pragma foreign_key_check").get() &&
        copy.prepare("select count(*) n from tickets").get().n ===
          get("select count(*) n from tickets").n,
      503,
    );
    copy.close();
    fs.chmodSync(file, 0o600);
  }
  db.function("actor", () => req()?.u?.name || "service");
  db.function("trace", () => req()?.trace || randomUUID());
  db.function("uuid", () => randomUUID());
  db.function("can_view", (id) => (req()?.u ? +visible(req().u, id) : 1));
  db.function("tenant", (cid) => (req()?.u ? +covers(req().u, cid) : 1));
}
export function migrate() {
  if (get("pragma user_version").user_version < 7) {
    const stewards = JSON.parse(process.env.CDC_RED_STEWARDS || "{}");
    const legacy = query(
      "select ticket,(select author from events where ticket=c.ticket order by id limit 1) author from classification c where c.tlp='TLP:RED'",
    );
    for (const row of legacy) {
      row.owner = stewards[row.ticket] || row.author;
      const p = person(row.owner);
      if (!read(p) || p.cid || (!stewards[row.ticket] && p.role !== "Admin"))
        throw Error(
          "RED migration requires explicit eligible CDC_RED_STEWARDS mapping",
        );
    }
    db.exec(`begin immediate;
 create table clocks(ticket integer references tickets,cycle integer,mark text,start integer,due integer,stop integer,policy text,paused integer,excluded integer default 0,primary key(ticket,cycle,mark));
 create table grants(name text,capability text,grantValue integer,primary key(name,capability));
 create table limited(name text primary key references users);
 create table scopes(name text references users,cid text references customers,mission text,primary key(name,cid,mission));
 create table red(ticket integer references tickets,name text references users,steward integer,primary key(ticket,name));
 create table case_meta(ticket integer primary key references tickets,mission text,severity text,cycle integer default 1,version integer default 1);
 insert into case_meta(ticket,mission,severity) select id,team,priority from tickets;

 create table ledger(id text primary key,at integer,actor text,cid text,action text,object text,ticket integer,result text,trace text,meta text);
 create index audit_scope on ledger(cid,ticket,at);
 create trigger lock_update before update on ledger begin select raise(abort,'append only');end;
 create trigger lock_delete before delete on ledger begin select raise(abort,'append only');end;
 create table requests(id integer primary key,cid text references customers,requester text references users,ticket integer references tickets,started integer,ended integer,purpose text,status text default 'pending',reason text,package text,expires integer,reviewer text);
 create table records(id integer primary key,cid text references customers,ticket integer references tickets,kind text,owner text,title text,data text,version integer,at integer,author text,published integer default 0,foreign key(owner) references users);
 create index records_scope on records(cid,kind,ticket);
 create table revisions(record integer references records,version integer,at integer,author text,data text,title text,owner text,published integer,primary key(record,version));
 create table edges(source integer references records,target integer references records,field text,primary key(source,target,field));
 create table jobs(id integer primary key,dedup text unique,ticket integer references tickets,cid text references customers,recipient text,kind text,payload text,state text,next integer,attempts integer default 0,ack integer,created integer);
 create index due_jobs on jobs(state,next);
 create index ticket_cid on tickets(cid,status);
 create index events_by_case on events(ticket,at);
 create index alert_person on alerts(person,seen);
 create index ioc_value on iocs(value);
 create table intel_acl(intel integer references intel,name text references users,primary key(intel,name));
 create table ledger_config(key text primary key,value text);
 `);
    for (const row of legacy) {
      const t = get("select cid from tickets where id=?", row.ticket);
      exec("insert into red values(?,?,1)", row.ticket, row.owner);
      exec("insert or ignore into grants values(?, 'acl',1)", row.owner);
      log("acl.migration", row.ticket, t.cid, row.ticket, "ok", {
        owner: row.owner,
        explicit: !!stewards[row.ticket],
      });
    }
    db.exec("pragma user_version=7;commit");
  }
  if (get("pragma user_version").user_version === 7)
    db.exec(`begin immediate;
 create table ui_preferences(name text primary key references users,theme text,density text,landing text,favorites text);
 pragma user_version=8;commit;`);
  upgrade(db);
  upgradeChannels(db);
  upgradeWatches(db);
  db.exec(`create temp view permitted as select * from tickets where can_view(id);
 create temp view organisations as select * from customers where tenant(cid);`);
  installTracking();
}
export function installTracking() {
  for (const { name } of query(
    "select name from sqlite_master where type='table' and name not like 'sqlite_%' and name<>'ledger'",
  )) {
    if (
      [
        "delivered",
        "watch_start",
        "watches",
        "observables",
        "alert_events",
      ].includes(name)
    )
      continue;
    const fields = query("pragma table_info(" + name + ")").map((c) => c.name);
    for (const action of ["insert", "update", "delete"]) {
      const ref = action === "delete" ? "old" : "new";
      const ticket =
        name === "tickets"
          ? ref + ".id"
          : ["channel_jobs", "channel_sink"].includes(name)
            ? "(select ticket from jobs where id=" + ref + ".job)"
            : fields.includes("ticket")
              ? ref + ".ticket"
              : fields.includes("ioc")
                ? "(select ticket from iocs where id=" + ref + ".ioc)"
                : fields.includes("record")
                  ? "(select ticket from records where id=" + ref + ".record)"
                  : name === "edges"
                    ? "(select ticket from records where id=" + ref + ".source)"
                    : name === "children"
                      ? ref + ".child"
                      : name === "links"
                        ? ref + "." + fields[0]
                        : "null";
      const cid = fields.includes("cid")
        ? ref + ".cid"
        : ticket !== "null"
          ? "(select cid from tickets where id=" + ticket + ")"
          : "null";
      const keys = fields.filter((k) =>
        [
          "status",
          "team",
          "role",
          "priority",
          "severity",
          "active",
          "tlp",
          "version",
          "state",
          "capability",
          "kind",
          "published",
          "grantValue",
          "owner",
        ].includes(k),
      );
      const meta = keys
        .flatMap((k) => [
          "'" + k + "'",
          ref + "." + k,
          ...(action === "update" ? ["'old_" + k + "'", "old." + k] : []),
        ])
        .join(",");
      db.exec(`create temp trigger if not exists track_${name}_${action} after ${action} on ${name} begin
   insert into ledger values(uuid(),cast(unixepoch('subsec')*1000 as integer),actor(),${cid},'${name}.${action}',${ref}.${fields[0]},${ticket},'ok',trace(),json_object(${meta}));end;`);
    }
  }
}
export function auditRequest(r, s, next) {
  r.trace = randomUUID();
  context.run(r, () => {
    const end = s.end;
    s.end = function (...args) {
      s.end = end;
      try {
        const code = s.statusCode,
          path = r.route?.path;
        const action =
          code >= 400
            ? "denied"
            : r.path === "/login"
              ? "login"
              : r.path === "/logout"
                ? "logout"
                : s.hasHeader("content-disposition")
                  ? "export"
                  : r.method === "GET"
                    ? r.query.search
                      ? "search"
                      : "read"
                    : "change";
        if (r.u || code >= 400 || r.path === "/login") {
          const id = r.ticketId || null;
          const ticket = r.ticketId || null;
          log(
            action,
            id || r.object || "",
            r.tenant || r.u?.cid || null,
            ticket,
            String(code),
            { route: String(path || "unknown").slice(0, 100) },
          );
        }
      } catch {
        if (s.headersSent) return s.destroy();
        s.statusCode = 503;
        for (const h of s.getHeaderNames()) s.removeHeader(h);
        return end.call(s, "Audit unavailable");
      }
      return end.apply(s, args);
    };
    next();
  });
}
export function setRed(id, u, raw, owner, reason) {
  const t = get("select * from tickets where id=?", id);
  must(
    cap(u, "acl") &&
      !u.cid &&
      covers(u, t.cid) &&
      reason?.trim() &&
      reason.length < 500,
    403,
  );
  const names = [...new Set([raw || []].flat())];
  must(names.includes(owner));
  for (const name of names) {
    const who = person(name);
    must(
      read(who) &&
        !who.cid &&
        covers(
          who,
          t.cid,
          get("select mission from case_meta where ticket=?", id)?.mission ||
            t.team,
        ) &&
        !chain(id).some((x) => x.id !== id && !visible(who, x.id)),
      403,
    );
    if (name === owner) must(cap(who, "acl"), 403);
  }
  const before = query("select name from red where ticket=?", id).map(
    (x) => x.name,
  );
  exec("delete from red where ticket=?", id);
  for (const name of names)
    exec("insert into red values(?,?,?)", id, name, +(name === owner));
  log("acl", id, t.cid, id, "ok", { before, names, owner, reason });
}
export function register(name, fn) {
  db.function(name, fn);
}
export function schema(sql) {
  db.exec(sql);
}
