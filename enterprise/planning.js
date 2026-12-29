import {
  cap,
  get,
  query,
  exec,
  log,
  person,
  visible,
  covers,
  read,
  must,
  restricted,
} from "./security.js";
import { transaction, teams } from "../store.js";
import { day, local, instant, plus, week, policy, holiday } from "./rota.js";
import { calendarFile } from "./calendar-export.js";
import { safeUrl } from "./model.js";
const options = [
  "Meeting",
  "Service review",
  "Exercise",
  "Training",
  "Delivery",
  "Maintenance",
  "Audit",
  "Tabletop",
  "Improvement",
  "Leadership",
  "Custom",
];
const states = ["Planned", "Confirmed", "Completed", "Cancelled"];
const zones = () => [
  ...new Set([policy().zone, "UTC", ...Intl.supportedValuesOf("timeZone")]),
];
const unpack = (r) => r && { ...r, d: JSON.parse(r.data) };
const permitted = (u, x) =>
  read(u) &&
  x &&
  covers(u, x.cid, x.d.service || "*") &&
  (!x.ticket || visible(u, x.ticket)) &&
  (!u.cid ||
    (x.shared &&
      x.cid === u.cid &&
      x.d.status === "Confirmed" &&
      (!x.ticket || !restricted(x.ticket))));
export const editScope = (u, cid) =>
  !u.cid &&
  read(u) &&
  covers(u, cid, "*") &&
  (cap(u, "schedule") ||
    !!get("select 1 from managers where person=? and cid=?", u.name, cid));
function list(u) {
  if (!read(u)) return [];
  return query(
    "select * from activities where (? is null or (shared and cid=?)) order by start",
    u.cid,
    u.cid,
  )
    .map(unpack)
    .filter((x) => permitted(u, x));
}
export function nextReview(u, cid) {
  const x = list(u).find(
    (r) =>
      r.cid === cid &&
      r.end > Date.now() &&
      r.d.type === "Service review" &&
      ["Planned", "Confirmed"].includes(r.d.status),
  );
  return x ? data(u, x) : null;
}
function data(u, x) {
  const { id, start, end, cid, ticket, d } = x;
  const common = {
    id,
    start,
    end,
    cid,
    ticket,
    title: d.title,
    type: d.type,
    service: d.service,
    location: d.location,
    url: d.url,
    zone: d.zone,
    publicNote: d.publicNote,
    allDay: d.allDay,
    status: d.status,
  };
  return u.cid
    ? common
    : {
        ...common,
        ...d,
        version: x.version,
        series: x.series || x.id,
        instance: x.instance,
        shared: x.shared,
        owner: x.owner,
      };
}
function repeat(s, i, rule) {
  if (!i) return s;
  if (rule === "weekly") return plus(s, 7 * i);
  const dt = new Date(s + "Z");
  const date = dt.getUTCDate();
  dt.setUTCDate(1);
  dt.setUTCMonth(dt.getUTCMonth() + i);
  const last = new Date(
    Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0),
  ).getUTCDate();
  dt.setUTCDate(Math.min(date, last));
  return dt.toISOString().slice(0, 16);
}
export function activity(u, b, atomic = transaction) {
  const old = b.id
    ? unpack(get("select * from activities where id=?", +b.id))
    : null;
  if (b.id) {
    must(permitted(u, old), 404);
    must(old.version === +b.version, 409);
  }
  const cid = b.cid || null,
    ticket = b.ticket ? Number(b.ticket) : null,
    owner = b.owner || u.name,
    shared = +(b.shared === "yes");
  must(
    editScope(u, cid) && (!old || (old.cid === cid && old.ticket === ticket)),
    403,
  );
  if (cid) must(get("select 1 from customers where cid=?", cid), 404);
  if (b.ticket)
    must(
      Number.isSafeInteger(ticket) &&
        visible(u, ticket) &&
        get("select 1 from tickets where id=? and cid=?", ticket, cid),
      404,
    );
  const text = (k, max = 400) => {
    const s = String(b[k] || "").trim();
    must(s.length <= max && !s.includes("\0"));
    return s;
  };
  const d = {
    title: text("title", 150),
    type: b.type,
    category: b.type === "Custom" ? text("category", 60) : "",
    status: b.status,
    service: text("service"),
    team: text("team"),
    project: text("project"),
    zone: b.zone,
    allDay: b.allDay === "yes",
    description: text("description", 3000),
    tasks: text("tasks", 2000),
    location: text("location"),
    url: text("url"),
    publicNote: text("publicNote", 2000),
    attendees: [
      ...new Set(
        text("attendees", 4000)
          .split(/[,\s]+/)
          .filter(Boolean),
      ),
    ],
  };
  must(
    d.title &&
      options.includes(d.type) &&
      (d.type !== "Custom" || d.category) &&
      states.includes(d.status) &&
      zones().includes(d.zone) &&
      (!d.team || [...teams, "RedTeam"].includes(d.team)),
  );
  if (d.service)
    must(
      cid &&
        get("select services from profiles where cid=?", cid)
          .services.split(",")
          .includes(d.service),
    );
  if (d.url) safeUrl(d.url, cid || "cdc");
  if (shared)
    must(
      cid &&
        options.slice(0, 2).includes(d.type) &&
        d.status === "Confirmed" &&
        (!ticket || !restricted(ticket)) &&
        b.approve === "yes",
      403,
    );
  for (const n of [owner, ...d.attendees]) {
    const p = person(n);
    must(
      read(p) &&
        !p.cid &&
        covers(p, cid, d.service || "*") &&
        (!ticket || visible(p, ticket)),
      403,
    );
  }
  must(
    typeof b.start === "string" &&
      typeof b.end === "string" &&
      Number.isFinite(Date.parse(b.start.slice(0, 10))) &&
      Number.isFinite(Date.parse(b.end.slice(0, 10))),
  );
  const start = d.allDay ? String(b.start).slice(0, 10) + "T00:00" : b.start,
    end = d.allDay ? plus(String(b.end).slice(0, 10), 1) + "T00:00" : b.end;
  const rule = b.rule || "once",
    count = rule === "once" ? 1 : Number(b.count);
  must(
    ["once", "weekly", "monthly"].includes(rule) &&
      Number.isInteger(count) &&
      count >= 1 &&
      count <= 52 &&
      (!old || count === 1),
  );
  const json = JSON.stringify(d);
  return atomic(() => {
    let first;
    for (let i = 0; i < count; i++) {
      const a = instant(repeat(start, i, rule), d.zone),
        z = instant(repeat(end, i, rule), d.zone);
      must(z > a && z - a < 367 * day);
      let id;
      if (old) {
        id = old.id;
        exec(
          "update activities set owner=?,start=?,end=?,data=?,shared=?,version=version+1 where id=?",
          owner,
          a,
          z,
          json,
          shared,
          id,
        );
        exec("delete from reminders where activity=?", id);
      } else
        id = exec(
          "insert into activities(cid,ticket,series,instance,owner,start,end,version,data,shared) values(?,?,?,?,?,?,?,1,?,?)",
          cid,
          ticket,
          first || null,
          i,
          owner,
          a,
          z,
          json,
          shared,
        ).lastInsertRowid;
      first ??= id;
      const v = old ? old.version + 1 : 1;
      exec(
        "insert into planning_history values('event',?,?,?,?,?)",
        id,
        v,
        u.name,
        Date.now(),
        JSON.stringify({ d, owner, start: a, end: z, shared, rule, count }),
      );
      log(old ? "planning.edit" : "planning.create", id, cid, ticket, "ok", {
        version: v,
        shared,
      });
    }
    return first;
  });
}
const dateOf = (t) => local(t).slice(0, 10);
function upcoming(u) {
  if (!read(u)) return [];
  const now = Date.now();
  return query(
    "select a.* from activities a where start<=? and end>? and not exists(select 1 from reminders r where r.activity=a.id and r.instance=a.instance and r.person=?)",
    now + day,
    now,
    u.name,
  )
    .map(unpack)
    .filter(
      (x) =>
        permitted(u, x) &&
        ["Planned", "Confirmed"].includes(x.d.status) &&
        (u.cid || x.owner === u.name || x.d.attendees.includes(u.name)),
    )
    .map((x) => data(u, x));
}
export function attachPlanning(router, { view, go }) {
  router.use((r, s, next) => {
    s.locals.agenda = upcoming(r.u);
    s.locals.unread += s.locals.agenda.length;
    next();
  });
  router.post("/calendar", (r, s) => {
    must(!r.u.cid, 403);
    const id = activity(r.u, r.body);
    go(s, "/calendar?id=" + id);
  });
  router.post("/calendar/:id/seen", (r, s) => {
    const x = unpack(get("select * from activities where id=?", +r.params.id));
    must(permitted(r.u, x) && upcoming(r.u).some((y) => y.id === x.id), 404);
    exec(
      "insert or ignore into reminders values(?,?,?,?)",
      x.id,
      x.instance,
      r.u.name,
      Date.now(),
    );
    log("planning.seen", x.id, x.cid, x.ticket);
    go(s, "/inbox");
  });
  router.get(["/calendar", "/api/calendar", "/calendar.ics"], (r, s) => {
    const u = r.u,
      f = r.query,
      conf = policy();
    must(read(u), 403);
    if (u.cid)
      must(
        !f.new &&
          !f.edit &&
          !f.category &&
          !f.team &&
          !f.owner &&
          (!f.cid || f.cid === u.cid),
        403,
      );
    const all = list(u).map((x) => data(u, x));
    const item = all.find((x) => x.id === +f.id);
    if (f.id) must(item, 404);
    const mode = ["year", "month", "week", "list"].includes(f.mode)
      ? f.mode
      : u.cid
        ? "list"
        : "year";
    const date = String(
      f.date || (item ? dateOf(item.start) : dateOf(Date.now())),
    );
    must(
      /^(19|20|21)\d\d-\d\d-\d\d$/.test(date) &&
        Number.isFinite(Date.parse(date)) &&
        plus(date, 0) === date,
    );
    const year = date.slice(0, 4),
      month = date.slice(0, 7);
    const from =
      mode === "week"
        ? week(date).start
        : mode === "month"
          ? month + "-01"
          : year + "-01-01";
    const shift = (n) =>
      mode === "week"
        ? plus(from, n * 7)
        : new Date(
            Date.UTC(
              +year,
              mode === "month" ? +date.slice(5, 7) - 1 + n : n * 12,
              1,
            ),
          )
            .toISOString()
            .slice(0, 10);
    const until = shift(1);
    const items = all.filter(
      (x) =>
        (!f.cid || x.cid === f.cid) &&
        (!f.owner || x.owner === f.owner) &&
        (!f.team || x.team === f.team) &&
        (!f.type || x.type === f.type) &&
        (!f.category || x.category === f.category) &&
        (!f.status || x.status === f.status) &&
        (!f.area || (f.area === "customer" ? !!x.cid : !x.cid)),
    );
    const select = (a, z) =>
      items.filter((x) => dateOf(x.start) < z && dateOf(x.end - 1) >= a);
    const rows = select(from, until);
    const exportable = (x) =>
      cap(u, "export") && (!x.ticket || !restricted(x.ticket));
    if (r.path === "/calendar.ics") {
      must(cap(u, "export"), 403);
      must(!f.new && !f.edit, 400);
      if (item) must(exportable(item), 403);
      const selected = item ? [item] : rows.filter(exportable);
      must(selected.length > 0, 404);
      const output = calendarFile(selected);
      transaction(() => {
        for (const x of selected) log("planning.export", x.id, x.cid, x.ticket);
      });
      return s
        .attachment("cdc-calendar.ics")
        .type("text/calendar")
        .send(output);
    }
    log(
      "planning.read",
      item?.id || "",
      item?.cid || u.cid,
      item?.ticket || null,
    );
    if (r.path.startsWith("/api")) return s.json({ rows, item });
    const targets = s.locals.customers.filter((c) => editScope(u, c.cid));
    const scope = item?.cid || f.cid || "";
    const writable = editScope(u, scope || null);
    if (f.new || f.edit) must(writable && (!f.edit || item), 403);
    const days = [];
    if (mode === "month" || mode === "week")
      for (let d = from; d < until; d = plus(d, 1))
        days.push({
          date: d,
          holiday: holiday(d, conf, s.locals.en),
          entries: select(d, plus(d, 1)),
        });
    const months = Array.from({ length: 12 }, (_, i) => {
      const m = year + "-" + String(i + 1).padStart(2, "0") + "-01";
      return {
        date: m,
        entries: select(
          m,
          new Date(Date.UTC(+year, i + 1, 1)).toISOString().slice(0, 10),
        ),
      };
    });
    const link = (opts) =>
      "?" + new URLSearchParams({ ...f, id: "", new: "", edit: "", ...opts });
    view(s, "calendar", {
      f,
      scope,
      targets,
      writable,
      mode,
      days,
      months,
      rows,
      item,
      from,
      date,
      shift,
      local,
      plus,
      link,
      options,
      states,
      zones: zones(),
      zone: conf.zone,
      exportable,
      categories: u.cid
        ? []
        : Array.from(
            new Set(all.map((x) => x.category).filter(Boolean)),
          ).sort(),
      nextItems: items
        .filter(
          (x) =>
            x.end > Date.now() && ["Confirmed", "Planned"].includes(x.status),
        )
        .slice(0, 6),
    });
  });
}
