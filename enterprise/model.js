import {
  query,
  get,
  exec,
  must,
  visible,
  covers,
  cap,
  person,
  read,
  restricted,
  log,
} from "./security.js";
import { transaction, allowed as hasRight } from "../store.js";
import { matrix } from "./skills.js";
import { nextReview } from "./planning.js";
export const models = {};
export const checks = {};
export const onSaved = [];
export function define(kind, section, right, label, fields, options = {}) {
  const [sv, en] = label.split("/");
  models[kind] = {
    kind,
    section,
    right,
    sv,
    en,
    fields: fields.split("|").map((x) => {
      const [key, title, english, type = "text"] = x.split("/");
      return {
        key,
        sv: title,
        en: english,
        type: type.replace(/^!/, ""),
        required: type.startsWith("!"),
      };
    }),
    ...options,
  };
}
const common =
  "|from/Gäller från/Valid from/date|until/Gäller till/Valid until/date";
const context =
  "|service/Tjänst/Service|environment/Miljö/Environment|incident/Incidenttyp/Incident type";
const asset = "|asset/Tillgång/Asset/@asset";
const pub = { share: true };
function customer(id, label, fields, right = "edit", opts = pub) {
  define(id, "work", right, label, fields + common, opts);
}
customer(
  "org",
  "Organisation/Organisation",
  "type/Typ/Type/Company,Subsidiary,Division|parent/Överordnad/Parent/@org|contact/Kontakt/Contact|region/Region/Region|zone/Tidszon/Time zone/!zone|scope/Omfattning/Scope",
);
customer(
  "tool",
  "Teknisk miljö/Technology",
  "platform/Plattform/Platform/SIEM,EDR,IAM,Firewall,Cloud,Logs,Other|instance/Instans/Instance/!text|status/Status/Status/Active,Testing,Offline|description/Beskrivning/Description/area|url/Direktlänk/Direct link/url" +
    context,
);
customer(
  "asset",
  "Kritiska tillgångar/Critical assets",
  "type/Typ/Type|org/Organisation/Organisation/@org|criticality/Kritikalitet/Criticality/Critical,High,Medium,Low|dependency/Beroende/Dependency/@asset|cmdb/CMDB-ID/CMDB ID|environment/Miljö/Environment|system/System/System/@tool",
);
customer(
  "contact",
  "Kontaktvägar/Contacts",
  "role/Roll/Role/Technical,CISO,Decision,Incident,On-call,Backup,Manager,Deputy SDM|person/Konto/Account/user|channel/Kanal/Channel/Portal,Phone,Email,Chat|address/Kontaktväg/Contact details|responsibility/Ansvar/Responsibility|hours/Tillgänglighet/Availability|verified/Verifierad/Verified/date|org/Organisation/Organisation/@org",
);
customer(
  "escalation",
  "Eskalering/Escalation",
  "severity/Allvar/Severity/Critical,High,Medium,Low|step/Steg/Step/number|recipient/Mottagare/Recipient/!@contact|backup/Reserv/Backup/@contact|wait/Väntan i minuter/Wait minutes/number|start/Från timme UTC/From hour UTC/number|end/Till timme UTC/Until hour UTC/number|channel/Kanal/Channel/Portal,Email,Chat|ack/Kvittens/Acknowledgement/Required,Optional" +
    context,
  "contracts",
);
customer(
  "agreement",
  "Tjänsteavtal/Agreements",
  "level/Nivå/Level|scope/Omfattning/Scope/area|exceptions/Undantag/Exceptions|our/CDC:s ansvar/CDC obligations|client/Kundens ansvar/Customer obligations|contact/Kontakt/Contact/@contact|budget/Timmar/Hours/number|policy/SLA/SLA/@sla" +
    context,
  "contracts",
);
customer(
  "mandate",
  "Responsmandat/Response authority",
  "action/Åtgärd/Action/!text|decision/Mandat/Authority/Approval,Forbidden,Allowed|approver/Godkännare/Approver/user|agreement/Avtal/Agreement/@agreement" +
    context,
  "mandate",
);
customer(
  "playbook",
  "Instruktioner/Playbooks",
  "steps/Parametrar och steg/Parameters and steps/area|exceptions/Avvikelser/Exceptions|status/Status/Status/Draft,Approved,Retired|url/Instruktion/Instructions/url" +
    context,
  "mandate",
);
customer(
  "maintenance",
  "Underhåll/Maintenance",
  "start/Start UTC/Start UTC/!datetime|end/Slut UTC/End UTC/!datetime|zone/Tidszon/Time zone/zone|system/Datakälla/Data source/@tool|contact/Kontakt/Contact/@contact|impact/Påverkan/Impact/area" +
    asset,
);
customer(
  "risk",
  "Riskregister/Risks",
  "description/Beskrivning/Description/area|rating/Bedömning/Assessment|action/Åtgärd/Action|decision/Beslut/Decision|due/Förfallodatum/Due/date" +
    asset,
);
customer(
  "doc",
  "Dokumentation/Documentation",
  "url/Instruktion/Instructions/!url|system/Plattform/Platform/@tool|description/Beskrivning/Description/area" +
    asset +
    context,
);
export const active = (d, now = Date.now()) =>
  (!d.from || Date.parse(d.from) <= now) &&
  (!d.until || Date.parse(d.until) + 86400000 > now);
export const parse = (row) => row && { ...row, d: JSON.parse(row.data) };
export function records(cid, kind) {
  return query(
    "select * from records where cid is ? and kind=? order by at desc,id desc",
    cid,
    kind,
  ).map(parse);
}
export function allowedRecord(u, o, visited = new Set()) {
  if (!o || !read(u)) return false;
  if (visited.has(o.id)) return true;
  visited.add(o.id);
  if (["shift", "skill", "time"].includes(o.kind) && u.cid) return false;
  if (!o.cid && !covers(u, null)) return false;
  const m = models[o.kind];
  if (
    !m ||
    (u.cid && (!o.published || !m.share)) ||
    (o.cid && !covers(u, o.cid, o.d.mission || o.d.service || "*")) ||
    (o.ticket && !visible(u, o.ticket))
  )
    return false;
  if (u.cid) return !o.ticket || !restricted(o.ticket);
  if (m.view && !cap(u, m.view) && !(m.self && o.d.person === u.name))
    return false;
  if (o.d.tlp === "TLP:RED" && o.author !== u.name) return false;
  return query("select target from edges where source=?", o.id).every((x) =>
    allowedRecord(
      u,
      parse(get("select * from records where id=?", x.target)),
      visited,
    ),
  );
}
export function safeUrl(url, cid) {
  let u;
  try {
    u = new URL(url);
  } catch {
    must(false);
  }
  const domains = JSON.parse(process.env.CDC_LINK_HOSTS || "{}");
  must(
    u.protocol === "https:" &&
      !u.password &&
      !u.username &&
      !u.search &&
      !u.hash &&
      (u.hostname === cid.toLowerCase() + ".example" ||
        domains[cid]?.includes(u.host)),
    403,
  );
  return u.href;
}
export function save(u, cid, kind, b, id = 0) {
  if (["shift", "skill"].includes(kind)) cid = null;
  const m = models[kind];
  must(m && !u.cid && read(u) && cap(u, m.right) && covers(u, cid), 403);
  const existing = id
    ? parse(get("select * from records where id=?", id))
    : null;
  if (id)
    must(
      existing?.cid === cid &&
        existing.kind === kind &&
        allowedRecord(u, existing) &&
        existing.version === +b.version,
      409,
    );
  const title = String(b.title || "").trim(),
    owner = b.owner || u.name,
    ticket = +b.ticket || null;
  must(
    title.length &&
      title.length <= 160 &&
      read(person(owner)) &&
      !person(owner).cid &&
      covers(person(owner), cid),
  );
  if (ticket)
    must(
      visible(u, ticket) &&
        get("select cid from tickets where id=?", ticket).cid === cid,
      404,
    );
  if (existing?.ticket) must(existing.ticket === ticket, 409);
  if (["shift", "skill", "adapter", "sla"].includes(kind)) must(!ticket, 403);
  if (ticket) must(visible(person(owner), ticket), 403);
  const d = {},
    edges = [];
  for (const f of m.fields) {
    let v = b[f.key] ?? "";
    must(typeof v === "string" && v.length <= (f.type === "area" ? 6000 : 500));
    v = v.trim();
    if (!v) {
      must(!f.required);
      continue;
    }
    if (f.type.startsWith("@")) {
      const x = parse(get("select * from records where id=?", +v));
      must(
        x &&
          x.id !== id &&
          x.cid === cid &&
          x.kind === f.type.slice(1) &&
          allowedRecord(u, x) &&
          (!x.ticket || ticket === x.ticket),
        404,
      );
      edges.push([x.id, f.key]);
    } else if (f.type.includes(",")) must(f.type.split(",").includes(v));
    else if (f.type === "url") v = safeUrl(v, cid);
    else if (f.type === "number")
      must(Number.isFinite(+v) && +v >= 0 && +v <= 1e7);
    else if (f.type === "date")
      must(/^\d{4}-\d\d-\d\d$/.test(v) && Number.isFinite(Date.parse(v)));
    else if (f.type === "datetime")
      must(
        /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(v) &&
          Number.isFinite(Date.parse(v + "Z")),
      );
    else if (f.type === "user")
      must(
        read(person(v)) &&
          covers(person(v), cid) &&
          (!ticket || visible(person(v), ticket)),
        404,
      );
    else if (f.type === "zone")
      try {
        new Intl.DateTimeFormat("sv", { timeZone: v });
      } catch {
        must(false);
      }
    d[f.key] = v;
  }
  must(
    active({ ...d, from: null }, Date.parse(d.from || "1970-01-01")) &&
      (!d.end || !d.start || !d.end.includes("T") || d.end > d.start),
  );
  must(covers(u, cid, d.mission || d.service || "*"), 403);
  const published = +((m.share && b.publish === "yes") || false);
  if (published)
    must(
      (!ticket || !restricted(ticket)) &&
        !["TLP:RED", "TLP:AMBER+STRICT"].includes(d.tlp),
      403,
    );
  checks[kind]?.({ u, cid, d, existing, ticket, published, owner, id, title });
  const version = (existing?.version || 0) + 1,
    at = Date.now(),
    data = JSON.stringify(d);
  if (id)
    must(
      exec(
        "update records set data=?,version=?,at=?,author=?,published=?,owner=?,title=?,ticket=? where id=? and version=?",
        data,
        version,
        at,
        u.name,
        published,
        owner,
        title,
        ticket,
        id,
        version - 1,
      ).changes,
      409,
    );
  else
    id = exec(
      "insert into records(cid,ticket,kind,owner,title,data,version,at,author,published) values(?,?,?,?,?,?,?,?,?,?)",
      cid,
      ticket,
      kind,
      owner,
      title,
      data,
      version,
      at,
      u.name,
      published,
    ).lastInsertRowid;
  exec(
    "insert into revisions values(?,?,?,?,?,?,?,?)",
    id,
    version,
    at,
    u.name,
    data,
    title,
    owner,
    published,
  );
  exec("delete from edges where source=?", id);
  for (const [target, key] of edges)
    exec("insert into edges values(?,?,?)", id, target, key);
  for (const hook of onSaved)
    hook(parse(get("select * from records where id=?", id)));
  log("record." + kind, id, cid, ticket, "ok", { version, published });
  if (kind === "shift" && version > 1)
    exec(
      "update internal_origin set state='mapped' where record=? and state='review'",
      id,
    );
  if (kind === "shift" && version === 1 && +d.repeat > 1) {
    const stamp = (x, i) =>
      new Date(Date.parse(x + "Z") + i * 604800000).toISOString().slice(0, 16);
    for (let i = 1; i < +d.repeat; i++)
      save(u, cid, kind, {
        ...b,
        start: stamp(d.start, i),
        end: stamp(d.end, i),
        repeat: "1",
      });
  }
  return id;
}
export function listFor(u, cid, kind) {
  return records(cid, kind).filter(
    (x) =>
      allowedRecord(u, x) &&
      (!["skill", "shift"].includes(kind) ||
        !get(
          "select 1 from internal_origin where record=? and state='duplicate'",
          x.id,
        )),
  );
}
export function modelRoutes(router, { view, go, scope, ticket }) {
  router.get(["/work", "/registry/:kind"], (r, s) => {
    const u = r.u,
      internal = ["shift", "skill", "time"].includes(r.params.kind);
    if (internal) must(!u.cid, 403);
    const cid =
      internal && (r.params.kind !== "time" || !r.query.cid)
        ? null
        : scope(r, r.query.cid || s.locals.customers[0]?.cid);
    must(internal || (cid && cap(u, "profile")), 403);
    const customer = !cid
      ? { name: "CDC" }
      : s.locals.customers.find((x) => x.cid === cid);
    must(customer, 404);
    const kind = r.params.kind,
      m = models[kind];
    const allowed = Object.values(models).filter(
      (x) =>
        (internal || !["shift", "skill", "time"].includes(x.kind)) &&
        (!u.cid || x.share) &&
        (!x.view || cap(u, x.view) || (x.self && !u.cid)),
    );
    const common = {
      indicatorLink: (id, t) =>
        get(
          "select object,value from listed_indicators where id=? and ticket=?",
          +id,
          t,
        ),
      cid,
      customer,
      models,
      allowed,
      active,
      section: r.query.section || m?.section || "work",
      records: (k) => listFor(u, cid, k),
      stamp: (n) =>
        new Date(n).toISOString().slice(0, 16).replace("T", " ") + " UTC",
    };
    if (!kind) {
      const current = query(
        "select id,status from permitted where cid=? and status not in ('Closed','Resolved')",
        cid,
      );
      const next = nextReview(u, cid);
      const measured = hasRight(u, "kpi")
        ? get(
            "select count(*) n,sum(c.stop<=c.due) met from clocks c join permitted t on t.id=c.ticket where t.cid=? and c.mark='ack' and c.stop is not null",
            cid,
          )
        : null;
      const actions = common
        .records("action")
        .filter((a) => !["Done", "Verified"].includes(a.d.state));
      log("profile.view", cid, cid);
      return view(s, "work", { ...common, current, next, measured, actions });
    }
    must(m && allowed.includes(m), 403);
    const write = !u.cid && cap(u, m.right);
    const data = listFor(u, cid, kind);
    const current = data.find((x) => x.id === +r.query.id);
    if (r.query.id) must(current, 404);
    const q = String(r.query.q || "").toLowerCase(),
      offset = Math.max(0, +r.query.p || 0) * 25;
    const skillView =
      kind === "skill" && !current
        ? matrix(
            data,
            listFor(u, null, "shift").filter(
              (x) =>
                !get(
                  "select 1 from internal_origin where record=? and state='review'",
                  x.id,
                ),
            ),
            { team: String(r.query.team || ""), gap: !!r.query.gap, q },
            new Date().toISOString().slice(0, 10),
            (name) => read(person(name)),
          )
        : null;
    if (kind === "skill") log("skills.read", current?.id || "", null);
    const skillIds =
      skillView &&
      new Set(skillView.rows.flatMap((g) => g.people.map((p) => p.id)));
    const rows = data.filter(
      (x) =>
        (!current || x.id === current.id) &&
        (!skillIds || skillIds.has(x.id)) &&
        (!r.query.ticket || x.ticket === +r.query.ticket) &&
        JSON.stringify([x.title, x.d]).toLowerCase().includes(q),
    );
    const history =
      current && !u.cid
        ? query(
            "select * from revisions where record=? order by version desc",
            current.id,
          )
        : [];
    if (r.query.ticket) must(ticket(r, r.query.ticket).cid === cid);
    view(s, "registry", {
      skillView,
      suggest: r.query.ioc || "",
      ...common,
      m,
      internal,
      write,
      rows: rows.slice(offset, offset + 25),
      current,
      history,
      offset,
      total: rows.length,
      q,
      caseId: r.query.ticket || current?.ticket || "",
      staffList: query("select name from users where active").filter(
        (x) => covers(person(x.name), cid) && read(person(x.name)),
      ),
    });
  });
  router.post("/registry/:kind", (r, s) => {
    const internal = ["shift", "skill", "time"].includes(r.params.kind);
    if (internal) must(!r.u.cid, 403);
    const cid = internal && !r.body.cid ? null : scope(r, r.body.cid);
    must(internal || (cid && cap(r.u, "profile")), 403);
    const id = transaction(() =>
      save(r.u, cid, r.params.kind, r.body, +r.body.id || 0),
    );
    go(s, "/registry/" + r.params.kind + "?cid=" + (cid || "") + "&id=" + id);
  });
}
