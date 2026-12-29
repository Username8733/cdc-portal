import { start, migrate, visible, person } from "./enterprise/security.js";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";

export const root = process.env.STATE || "state";
process.umask(0o077);
fs.mkdirSync(root, { recursive: true, mode: 0o700 });
if (process.env.CDC_EXERCISE === "1" && !fs.existsSync(root + "/cdc.sqlite"))
  fs.writeFileSync(root + "/.new-enterprise-lab", "", { flag: "wx" });
const db = new DatabaseSync(root + "/cdc.sqlite");
start(db, root);
export const all = (q, ...a) => db.prepare(q).all(...a);
export const one = (q, ...a) => db.prepare(q).get(...a);
export const run = (q, ...a) => db.prepare(q).run(...a);
export function transaction(fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const r = fn();
    db.exec("COMMIT");
    return r;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
export const coreTeams = ["SOC", "IRT", "TI"];
export const teams = [...coreTeams, "SDM", "Pentest"];
export const rights = {
  read: "Visa ärenden",
  create: "Skapa ärenden",
  reply: "Kunddialog",
  mail: "Funktionspost",
  kpi: "Nyckeltal",
  work: "Analys och delegering",
  ioc: "Bedöm IOC",
  admin: "Administration",
};
const customer = ["read", "create", "reply", "mail", "kpi"];
export const roles = {
  Kund: customer,
  SDM: ["read", "kpi", "create", "reply"],
  Kundläsare: ["read", "kpi"],
  SOC: [...customer, "work", "ioc"],
  IRT: [...customer, "work", "ioc"],
  Pentest: [...customer, "work", "ioc"],
  TI: [...customer, "work", "ioc"],
  Admin: Object.keys(rights),
};
export const personal = (u) => !u.cid;
export const roleOptions = (cid) => (cid ? ["Kund", "Kundläsare"] : teams);
export function memberships(u) {
  return [
    u.role,
    ...all(
      "select role from additional_roles where name=? order by rowid",
      u.name,
    ).map((row) => row.role),
  ];
}
export function setAdditionalRoles(name, selected) {
  run("delete from additional_roles where name=?", name);
  for (const role of selected.slice(1))
    run("insert into additional_roles(name,role) values(?,?)", name, role);
}
export function allowed(u, key) {
  if (!u || !u.active || (!personal(u) && !customer.includes(key)))
    return false;
  const rule = JSON.parse(u.rules)[key];
  if (rule !== undefined) return rule === true;
  return !!one(
    `select 1 from memberships m join groups g on g.name=m.role,
      json_each(g.grants) p where m.name=? and p.value=? limit 1`,
    u.name,
    key,
  );
}
export function password(p, salt = randomBytes(16).toString("hex")) {
  return salt + ":" + scryptSync(p, salt, 32).toString("hex");
}
export function verify(p, hash) {
  return timingSafeEqual(
    Buffer.from(password(p, hash.split(":")[0])),
    Buffer.from(hash),
  );
}
export const statuses = {
  New: "Nytt",
  InProgress: "Pågår",
  WaitingCustomer: "Väntar på kund",
  Resolved: "Löst",
  Closed: "Stängt",
};
export const priorities = {
  Critical: "Kritisk",
  High: "Hög",
  Medium: "Medel",
  Low: "Låg",
};
export const kinds = ["Rapport", "Incident", "Utredning", "Motåtgärd"];
export const verdicts = ["Observerad", "Bekräftad", "Falsklarm"];
export const closed = (t) => ["Resolved", "Closed"].includes(t.status);
export const late = (t) =>
  !closed(t) && ((!t.first && t.replyDue < Date.now()) || t.due < Date.now());
export const num = (id) =>
  (one(
    "select p.prefix from tickets t join profiles p on p.cid=t.cid where t.id=?",
    id,
  )?.prefix || "CDC") +
  "-" +
  String(id).padStart(4, "0");
export function resolveNumber(value) {
  const m = /^(?:([A-Z][A-Z0-9]{1,11})-)?([0-9]{1,12})$/.exec(
    String(value).trim().toUpperCase(),
  );
  if (!m) return 0;
  const id = Number(m[2]);
  if (!m[1] || m[1] === "CDC") return id;
  return (
    one(
      "select t.id from tickets t join prefixes p on p.cid=t.cid where t.id=? and p.prefix=?",
      id,
      m[1],
    )?.id || 0
  );
}
export function safeIndicator(value) {
  const type = indicator(value)?.[0];
  if (!["URL", "Domän", "Email"].includes(type)) return value;
  return value
    .replace(/^http/i, "hxxp")
    .replaceAll(".", "[.]")
    .replace("@", "[@]");
}
export function indicator(input) {
  const v = input
    .trim()
    .replaceAll("[.]", ".")
    .replace("[@]", "@")
    .replace(/^hxxp/i, "http");
  if (!v || v.length > 512) return;
  if (isIP(v))
    return [
      "IP",
      isIP(v) === 6 ? new URL("http://[" + v + "]/").hostname.slice(1, -1) : v,
    ];
  if (/^[a-f0-9]{32}$/i.test(v)) return ["MD5", v.toLowerCase()];
  if (/^[a-f0-9]{40}$/i.test(v)) return ["SHA-1", v.toLowerCase()];
  if (/^[^@\s]+@(?:[a-z0-9-]+\.)+[a-z]{2,63}$/i.test(v))
    return ["Email", v.toLowerCase()];
  if (/^[a-f0-9]{64}$/i.test(v)) return ["SHA-256", v.toLowerCase()];
  if (/^https?:\/\//i.test(v)) {
    try {
      const u = new URL(v);
      if (!u.username && !u.password) return ["URL", u.href];
    } catch {}
  }
  if (/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}\.?$/i.test(v))
    return ["Domän", v.toLowerCase().replace(/\.$/, "")];
}
export function record(id, input, source, visible) {
  const pair = indicator(input);
  if (!pair) return false;
  const inserted = run(
    "insert or ignore into iocs(ticket,type,value,source,visible,verdict) values(?,?,?,?,?,?)",
    id,
    ...pair,
    source,
    +visible,
    verdicts[0],
  );
  if (
    !inserted.changes &&
    one("select 1 from sqlite_master where name='sightings'")
  ) {
    const x = one(
      "select s.* from sightings s join iocs i on s.ioc=i.id where i.ticket=? and i.value=?",
      id,
      pair[1],
    );
    if (x) {
      const now = Date.now();
      run("update sightings set last=? where ioc=?", now, x.ioc);
      run(
        "update relations set last=?,version=version+1 where automatic and (src=? or dst=?)",
        now,
        "i:" + x.ioc,
        "i:" + x.ioc,
      );
      run(
        "insert into signals(node,ticket,kind,created) values(?,?,'observation',?)",
        "o:" + x.object,
        id,
        now,
      );
    }
  }
  return true;
}
export function extract(id, body, source) {
  for (const token of body.split(/[\s<>()",;]+/).slice(0, 2000))
    record(id, token.replace(/[.!?]+$/, ""), source, false);
}
export function event(
  id,
  author,
  body,
  internal = 0,
  at = Date.now(),
  channel = "Portal",
  eml = null,
) {
  const result = run(
    "insert into events(ticket,author,body,internal,at,channel,eml) values(?,?,?,?,?,?,?)",
    id,
    author,
    body,
    +internal,
    at,
    channel,
    eml,
  ).lastInsertRowid;
  if (one("select 1 from profiles limit 1")) notify(id, author, body);
  return result;
}
db.exec(`
PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS profiles(cid text primary key references customers,prefix text unique,services text,description text default '',revision integer default 1);
CREATE TABLE IF NOT EXISTS prefixes(prefix text primary key,cid text references customers);
CREATE TABLE IF NOT EXISTS contacts(id integer primary key,cid text references customers,name text,job text,email text,phone text,active integer default 1);
CREATE TABLE IF NOT EXISTS customer_log(id integer primary key,cid text references customers,author text,at integer,body text);
CREATE TABLE IF NOT EXISTS people(name text primary key references users,display text,email text,phone text);
CREATE TABLE IF NOT EXISTS children(child integer primary key references tickets,parent integer references tickets);
CREATE TABLE IF NOT EXISTS intel(id integer primary key,ticket integer references tickets,campaign text,actor text,technique text,tlp text,summary text,author text,at integer);
CREATE TABLE IF NOT EXISTS watching(ticket integer references tickets,person text references users,primary key(ticket,person));
CREATE TABLE IF NOT EXISTS alerts(id integer primary key,person text references users,ticket integer references tickets,reason text,at integer,seen integer default 0);
CREATE TABLE IF NOT EXISTS handovers(id integer primary key,ticket integer references tickets,sender text,recipient text,body text,at integer,accepted integer);
CREATE TABLE IF NOT EXISTS applied(ticket integer references tickets,rule text,primary key(ticket,rule));
CREATE TABLE IF NOT EXISTS acknowledgement(ticket integer primary key references tickets,at integer);
CREATE TABLE IF NOT EXISTS receipts(digest text primary key,ticket integer references tickets);
CREATE TABLE IF NOT EXISTS settings(key text primary key,value text);

CREATE TABLE IF NOT EXISTS customers(cid text primary key,name text,sector text,email text,response integer,resolution integer);
CREATE TABLE IF NOT EXISTS groups(name text primary key,grants text);
CREATE TABLE IF NOT EXISTS users(name text primary key,hash text,role text references groups,cid text references customers,rules text default '{}',active integer default 1);
CREATE TABLE IF NOT EXISTS user_language(
 name text primary key references users(name) on delete cascade,
 language text not null check(language in ('sv','en'))
);
CREATE TABLE IF NOT EXISTS additional_roles(
  name text not null references users, role text not null references groups,
  primary key(name,role), check(role<>'Admin')
);
CREATE VIEW IF NOT EXISTS memberships AS
  SELECT name,role FROM users UNION ALL SELECT name,role FROM additional_roles;
CREATE TRIGGER IF NOT EXISTS user_scope_insert BEFORE INSERT ON users
WHEN new.role IS NULL OR (new.role IN ('Kund','Kundläsare')) <> (new.cid IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'invalid account scope'); END;
CREATE TRIGGER IF NOT EXISTS user_scope_update BEFORE UPDATE OF role,cid ON users
WHEN new.cid IS NOT old.cid OR new.role IS NULL OR (new.role IN ('Kund','Kundläsare')) <> (new.cid IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'invalid account scope'); END;
CREATE TRIGGER IF NOT EXISTS membership_scope BEFORE INSERT ON additional_roles
WHEN NOT EXISTS (SELECT 1 FROM users WHERE name=new.name AND role NOT IN ('Admin',new.role)
                 AND (cid IS NOT NULL)=(new.role IN ('Kund','Kundläsare')))
BEGIN SELECT RAISE(ABORT,'invalid additional role'); END;
CREATE TRIGGER IF NOT EXISTS membership_immutable BEFORE UPDATE ON additional_roles
BEGIN SELECT RAISE(ABORT,'replace membership instead'); END;
CREATE TABLE IF NOT EXISTS tickets(id integer primary key,cid text references customers,title text,description text,kind text,team text,owner text,priority text,status text,created integer,replyDue integer,due integer,first integer,finished integer,ref text default '',contact text default '',revision integer default 1);
CREATE TABLE IF NOT EXISTS classification(ticket integer primary key references tickets,tlp text,technique text);
CREATE TABLE IF NOT EXISTS recipients(ticket integer references tickets,kind text,value text,author text references users,primary key(ticket,kind,value));
CREATE TABLE IF NOT EXISTS events(id integer primary key,ticket integer references tickets,author text,body text,internal integer,at integer,channel text,eml blob);
CREATE TABLE IF NOT EXISTS tasks(id integer primary key,ticket integer references tickets,team text,title text,done integer default 0);
CREATE TABLE IF NOT EXISTS links(a integer references tickets,b integer references tickets,primary key(a,b));
CREATE TABLE IF NOT EXISTS iocs(id integer primary key,ticket integer references tickets,type text,value text,source text,visible integer,verdict text,unique(ticket,value));
CREATE TABLE IF NOT EXISTS settings_log(id integer primary key,at integer,person text,body text);
CREATE TABLE IF NOT EXISTS managers(cid text primary key references customers,person text references users);
CREATE TABLE IF NOT EXISTS appointment(id integer primary key,cid text not null references customers,service text not null,requester text not null references users,created integer,state text not null,slot text,revision integer default 1);
CREATE UNIQUE INDEX IF NOT EXISTS active_request ON appointment(cid,service) WHERE state in ('new','planned');
CREATE TABLE IF NOT EXISTS meetings(id integer primary key,cid text not null references customers,day text not null,service text,shared text not null,privateNote text not null,published integer not null default 0,author text references users,edited integer,request integer unique references appointment,revision integer default 1);
CREATE TABLE IF NOT EXISTS files(id integer primary key,ticket integer references tickets,name text,data blob,sha text,internal integer);
`);
if (!one("select 1 from groups"))
  transaction(() => {
    const load = (name) =>
      JSON.parse(fs.readFileSync("seed/" + name + ".json"));
    const credentials = {};
    for (const [role, list] of Object.entries(roles))
      run("insert into groups values(?,?)", role, JSON.stringify(list));
    function account(name, role, cid = null) {
      const secret = randomBytes(18).toString("base64url");
      run(
        "insert into users(name,hash,role,cid) values(?,?,?,?)",
        name,
        password(secret),
        role,
        cid,
      );
      credentials[name] = secret;
    }
    account("admin", "Admin");
    for (const team of coreTeams) account(team.toLowerCase(), team);
    for (const c of load("customers")) {
      if (!c.synthetic) throw Error("Endast syntetiska data");
      run(
        "insert into customers values(?,?,?,?,?,?)",
        c.customer_id,
        c.name,
        c.sector,
        c.contacts[0].email,
        c.sla.response_hours,
        c.sla.resolution_hours,
      );
      account("kund" + c.customer_id.slice(1), "Kund", c.customer_id);
      account("las" + c.customer_id.slice(1), "Kundläsare", c.customer_id);
    }
    const indicators = new Map(
      load("indicators").map((i) => [i.indicator_id, i.value]),
    );
    for (const t of load("cases")) {
      if (!t.synthetic) throw Error("Endast syntetiska data");
      const id = Number(t.case_id.slice(4)),
        team = t.functions[0],
        owner = team.toLowerCase(),
        s = t.sla;
      run(
        "insert into tickets(id,cid,title,description,kind,team,owner,priority,status,created,replyDue,due,first,finished) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        id,
        t.customer_id,
        t.title,
        t.description,
        t.status === "New" ? "Rapport" : "Incident",
        team,
        owner,
        t.severity,
        t.status,
        Date.parse(t.created_at),
        Date.parse(s.response_due_at),
        Date.parse(s.resolution_due_at),
        s.first_response_at ? Date.parse(s.first_response_at) : null,
        t.closed_at ? Date.parse(t.closed_at) : null,
      );
      for (const c of t.comments)
        event(
          id,
          c.author,
          c.body,
          c.visibility !== "customer",
          Date.parse(c.created_at),
          "Import",
        );
      for (const i of t.indicator_ids)
        record(id, indicators.get(i), "Import " + num(id), true);
      for (const task of t.tasks)
        run(
          "insert into tasks(ticket,title,team,done) values(?,?,?,?)",
          id,
          task.title,
          t.functions.at(-1),
          +closed(t),
        );
    }
    fs.writeFileSync(
      root + "/konton.json",
      JSON.stringify(credentials, null, 2),
      { flag: "wx", mode: 0o600 },
    );
  });

export function audit(cid, author, body) {
  if (cid)
    run(
      "insert into customer_log(cid,author,at,body) values(?,?,?,?)",
      cid,
      author,
      Date.now(),
      body,
    );
}
export function initProfile(c, author, prefix, services = coreTeams) {
  run(
    "insert into profiles(cid,prefix,services) values(?,?,?)",
    c.cid,
    prefix,
    services.join(","),
  );
  run("insert into prefixes values(?,?)", prefix, c.cid);
  run(
    "insert into contacts(cid,name,job,email,phone) values(?,?,?,?,?)",
    c.cid,
    "Säkerhetsfunktionen",
    "Funktionskontakt",
    c.email,
    "",
  );
  audit(
    c.cid,
    author,
    "Kundprofil skapad · " + prefix + " · " + services.join(", "),
  );
}
transaction(() => {
  for (const c of all(
    "select * from customers where cid not in (select cid from profiles)",
  ))
    initProfile(c, "System", "SK" + c.cid.slice(1));
  run(
    "insert or ignore into groups values(?,?)",
    "Pentest",
    JSON.stringify(roles.Pentest),
  );
  // Only explicit historical public replies count as an acknowledgement proxy on migration.
  if (!one("select 1 from settings where key='v2'")) {
    run(
      "insert or ignore into acknowledgement select id,first from tickets where first is not null",
    );
    run("insert into settings values('v2',?)", String(Date.now()));
  }
});
export const internalUsers = () =>
  all(
    "select name,role,active,cid,rules from users where active and cid is null",
  ).filter((u) => allowed(u, "read"));
export function alert(name, id, reason) {
  if (!visible(person(name), id)) return;
  run(
    "insert into alerts(person,ticket,reason,at) values(?,?,?,?)",
    name,
    id,
    reason,
    Date.now(),
  );
}
function notify(id, author, body) {
  const staff = internalUsers(),
    t = one("select team,owner from tickets where id=?", id);
  const mentions = new Set(
    [...body.matchAll(/(?:^|\s)@([a-z0-9._-]+)/gi)].map((m) =>
      m[1].toLowerCase().replace(/\.$/, ""),
    ),
  );
  const watching = new Set(
    all("select person from watching where ticket=?", id).map((x) => x.person),
  );
  const unstaffed =
    !t.owner && !staff.some((u) => memberships(u).includes(t.team));
  for (const u of staff) {
    if (u.name === author) continue;
    const reason = mentions.has(u.name)
      ? "Omnämnd av " + author
      : watching.has(u.name)
        ? "Bevakat ärende uppdaterat"
        : t.owner === u.name
          ? "Ditt ärende uppdaterat"
          : !t.owner &&
              (memberships(u).includes(t.team) ||
                (unstaffed && allowed(u, "admin")))
            ? "Ändring i teamets kö"
            : null;
    if (reason) alert(u.name, id, reason);
  }
}
export function escalate(now = Date.now()) {
  transaction(() => {
    for (const t of all(
      "select * from tickets where status not in ('Closed','Resolved') and (due<? or (first is null and replyDue<?))",
      now,
      now,
    )) {
      const start = Number(
        one("select value from settings where key='v2'").value,
      );
      if (t.due < now ? t.due < start : t.replyDue < start) continue;
      const rule =
        t.due < now ? "Lösningsfrist passerad" : "Svarsfrist passerad";
      if (!run("insert or ignore into applied values(?,?)", t.id, rule).changes)
        continue;

      event(
        t.id,
        "Automatik",
        rule +
          " · " +
          priorities[t.priority] +
          " prioritet. Ansvarigt team och administratör notifierade.",
        1,
      );
      if (
        one(
          "select 1 from clocks where ticket=? and policy not like '%Legacy%'",
          t.id,
        )
      )
        continue;
      for (const u of internalUsers().filter(
        (u) => memberships(u).includes(t.team) || allowed(u, "admin"),
      ))
        alert(u.name, t.id, rule);
    }
  });
}
export const demoMode = () => fs.existsSync(root + "/demo-pass");
export function demoSecret() {
  return fs.readFileSync(root + "/demo-pass", "utf8").trim();
}

// One-time additive migration for the synthetic demo. Never reset existing credentials.
transaction(() => {
  if (one("select 1 from settings where key='sdm-v1'")) return;
  run(
    "insert or ignore into groups values('SDM',?)",
    JSON.stringify(roles.SDM),
  );
  const file = root + "/konton.json";
  const credentials = fs.existsSync(file)
    ? JSON.parse(fs.readFileSync(file, "utf8"))
    : {};
  for (const name of ["sdm", "sdm2"]) {
    if (one("select name from users where name=?", name)) continue;
    const secret = demoMode()
      ? demoSecret()
      : randomBytes(18).toString("base64url");
    run(
      "insert into users(name,hash,role) values(?,?,'SDM')",
      name,
      password(secret),
    );
    credentials[name] = secret;
    for (const c of all(
      "select cid from customers where length(cid)=3 and cid between ? and ?",
      name === "sdm" ? "C01" : "C06",
      name === "sdm" ? "C05" : "C10",
    )) {
      run("insert or ignore into managers values(?,?)", c.cid, name);
      audit(c.cid, "System", "Kundansvarig tilldelad · " + name);
    }
  }
  fs.writeFileSync(file + ".sdm", JSON.stringify(credentials, null, 2), {
    mode: 0o600,
  });
  fs.renameSync(file + ".sdm", file);
  run("insert into settings values('sdm-v1','1')");
});

// Apply once. Never take over an existing identity or re-grant revoked roles.
transaction(() => {
  if (one("select 1 from settings where key='cdc-v4'")) return;
  if (!one("select 1 from users where name='cdc'")) {
    const file = root + "/konton.json";
    const credentials = fs.existsSync(file)
      ? JSON.parse(fs.readFileSync(file, "utf8"))
      : {};
    credentials.cdc = demoMode()
      ? demoSecret()
      : randomBytes(18).toString("base64url");
    run(
      "insert into users(name,hash,role) values('cdc',?,'SOC')",
      password(credentials.cdc),
    );
    setAdditionalRoles("cdc", ["SOC", "IRT", "TI", "SDM"]);
    run(
      "insert into settings_log(at,person,body) values(?,?,?)",
      Date.now(),
      "System",
      "Nytt konto · cdc · SOC, IRT, TI, SDM",
    );
    fs.writeFileSync(file + ".cdc", JSON.stringify(credentials, null, 2), {
      mode: 0o600,
    });
    fs.renameSync(file + ".cdc", file);
  }
  run("insert into settings values('cdc-v4','1')");
});

migrate();
