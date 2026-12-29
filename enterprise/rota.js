import {
  exec,
  query,
  get,
  person,
  must,
  cap,
  read,
  covers,
  log,
} from "./security.js";
import { save, records } from "./model.js";
import { transaction } from "../store.js";
export const day = 86400000;
const formatters = new Map();
export const policy = () => get("select * from calendar_policy where id=1");
export function local(t, z = policy().zone) {
  if (!formatters.has(z))
    formatters.set(
      z,
      new Intl.DateTimeFormat("sv-SE", {
        timeZone: z,
        dateStyle: "short",
        timeStyle: "short",
        hourCycle: "h23",
      }),
    );
  return formatters.get(z).format(t).replace(" ", "T");
}
export const utc = (t) => new Date(t).toISOString().slice(0, 16);
export function instant(s, z = policy().zone) {
  must(
    /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(s) &&
      Number.isFinite(Date.parse(s + "Z")),
  );
  const t = Date.parse(s + "Z");
  const offsets = new Set(
    [t - day, t, t + day].map((n) => Date.parse(local(n, z) + "Z") - n),
  );
  const possible = [...offsets]
    .map((o) => t - o)
    .filter((n) => local(n, z) === s);
  must(possible.length === 1, 409);
  return possible[0];
}
export const plus = (s, n) =>
  utc(Date.parse(s + "Z") + day * n).slice(0, s.length);
export function week(s) {
  must(
    typeof s === "string" &&
      /^\d{4}-\d\d-\d\d$/.test(s) &&
      Number.isFinite(Date.parse(s)) &&
      plus(s, 0) === s,
  );
  const start = plus(s, -((new Date(s).getUTCDay() + 6) % 7)),
    thu = plus(start, 3);
  return {
    start,
    number:
      Math.floor(
        (Date.parse(thu) - Date.parse(thu.slice(0, 4) + "-01-01")) / (7 * day),
      ) + 1,
    year: thu.slice(0, 4),
  };
}
export function holiday(date, c, en = false) {
  const custom = JSON.parse(c.custom);
  if (Object.hasOwn(custom, date)) return custom[date];
  if (!c.swedish) return "";
  const y = +date.slice(0, 4),
    floor = Math.floor,
    a = y % 19,
    b = floor(y / 100),
    d = y % 100,
    h =
      (19 * a +
        b -
        floor(b / 4) -
        floor((b - floor((b + 8) / 25) + 1) / 3) +
        15) %
      30,
    l = (32 + 2 * (b % 4) + 2 * floor(d / 4) - h - (d % 4)) % 7,
    p = h + l - 7 * floor((a + 11 * h + 22 * l) / 451) + 114;
  const easter = utc(Date.UTC(y, floor(p / 31) - 1, (p % 31) + 1)).slice(0, 10);
  const fixed = {
    "01-01": "Nyårsdagen|New Year",
    "01-06": "Trettondedag jul|Epiphany",
    "05-01": "Första maj|May Day",
    "06-06": "Nationaldagen|National Day",
    "12-25": "Juldagen|Christmas",
    "12-26": "Annandag jul|Boxing Day",
  };
  const movable = {
    "-2": "Långfredag|Good Friday",
    0: "Påskdagen|Easter",
    1: "Annandag påsk|Easter Monday",
    39: "Kristi himmelsfärd|Ascension",
    49: "Pingstdagen|Pentecost",
  };
  const weekday = new Date(date).getUTCDay(),
    md = date.slice(5);
  const label =
    fixed[md] ||
    movable[(Date.parse(date) - Date.parse(easter)) / day] ||
    (weekday === 6 && md >= "06-20" && md <= "06-26"
      ? "Midsommardagen|Midsummer"
      : weekday === 6 && md >= "10-31" && md <= "11-06"
        ? "Alla helgons dag|All Saints"
        : weekday === 0
          ? "Söndag|Sunday"
          : "|");
  return label.split("|")[+en];
}
export function slots() {
  const pending = new Set(
    query("select record from internal_origin where state<>'mapped'").map(
      (x) => x.record,
    ),
  );
  return records(null, "shift").filter(
    (x) =>
      !pending.has(x.id) &&
      x.d.status === "Approved" &&
      (x.d.role === "Absence" || x.d.availability !== "Unavailable"),
  );
}
// Evaluate one role during one local day at every change in attendance.
export function coverage(rows, from, to) {
  const changes = new Set(
    rows.flatMap((x) => [Math.max(x.a, from), Math.min(x.b, to)]),
  );
  let worst = null;
  for (const t of changes) {
    const at = rows.filter((x) => x.a <= t && t < x.b && t < to);
    if (!at.length) continue;
    const n = new Set(at.map((x) => x.who).filter(Boolean)).size;
    const required = Math.max(1, ...at.map((x) => Number(x.d.reqCount) || 1));
    if (
      !worst ||
      n - required < worst.n - worst.required ||
      (n - required === worst.n - worst.required && n < worst.n)
    )
      worst = { n, required };
  }
  return worst || { n: 0, required: 1 };
}
export function actual(from, to) {
  const shifts = slots(),
    changes = query(
      "select * from overrides where cancelled=0 and start<? and end>?",
      to,
      from,
    );
  const result = [];
  for (const x of shifts) {
    const d = x.d,
      start = Math.max(from, Date.parse(d.start + "Z")),
      end = Math.min(to, Date.parse(d.end + "Z"));
    if (d.role === "Absence" || end <= start) continue;
    const exceptions = changes.filter(
      (e) => e.shift === x.id && e.start < end && e.end > start,
    );
    const absences = shifts.filter(
      (y) =>
        y.d.role === "Absence" &&
        (y.d.person === (d.substitute || d.person) ||
          exceptions.some((e) => e.person === y.d.person)) &&
        Date.parse(y.d.start + "Z") < end &&
        Date.parse(y.d.end + "Z") > start,
    );
    const cuts = [
      ...new Set([
        start,
        end,
        ...exceptions.flatMap((e) => [e.start, e.end]),
        ...absences.flatMap((y) => [
          Date.parse(y.d.start + "Z"),
          Date.parse(y.d.end + "Z"),
        ]),
      ]),
    ]
      .filter((v) => v >= start && v <= end)
      .sort((a, b) => a - b);
    for (let i = 1; i < cuts.length; i++) {
      const a = cuts[i - 1],
        b = cuts[i],
        override = exceptions.find((e) => e.start <= a && e.end > a);
      const who = override?.person || d.substitute || d.person;
      const off =
        !read(person(who)) ||
        absences.some(
          (y) =>
            y.d.person === who &&
            Date.parse(y.d.start + "Z") <= a &&
            Date.parse(y.d.end + "Z") > a,
        );
      result.push({
        ...x,
        a,
        b,
        off,
        override,
        d: { ...d, substitute: override?.person || d.substitute },
        who: off ? null : who,
      });
    }
  }
  return result;
}
function teamAccess(u, t) {
  return (
    covers(u, null) ||
    !!get("select 1 from scopes where name=? and mission in ('*',?)", u.name, t)
  );
}
export function attachRota(router, { view, go, can, field }) {
  function guard(r, write = false) {
    can(r, "read");
    must(
      !r.u.cid && (!write || (cap(r.u, "schedule") && covers(r.u, null))),
      403,
    );
  }
  router.get(["/rota/:mode", "/api/rota/:mode"], (r, s) => {
    guard(r);
    const soc = r.params.mode === "soc";
    must(soc || r.params.mode === "duty", 404);
    const c = policy(),
      selected = r.query.date || local(Date.now()).slice(0, 10),
      w = week(selected),
      plan = cap(r.u, "schedule") && covers(r.u, null);
    const dates = Array.from({ length: 7 }, (_, i) => plus(w.start, i));
    const rows = dates.map((date) => {
      const start = instant(date + "T00:00"),
        end = instant(plus(date, 1) + "T00:00");
      const items = actual(start, end).filter(
        (x) =>
          teamAccess(r.u, x.d.team) &&
          ["Day", "Night", "Evening"].includes(x.d.role) === soc &&
          (!r.query.mine || [x.d.person, x.who].includes(r.u.name)) &&
          (!r.query.team || x.d.team === r.query.team),
      );
      const deficits = r.query.mine
        ? []
        : Object.entries(
            Object.groupBy(items, (x) => x.d.team + " " + x.d.role),
          )
            .filter(([, xs]) => {
              const { n, required } = coverage(xs, start, end);
              return n < required;
            })
            .map(([role]) => role);
      return {
        date,
        deficits,
        holiday: holiday(date, c, s.locals.en),
        items: items.map((x) => ({
          id: x.id,
          version: x.version,
          role: x.d.role,
          team: x.d.team,
          regular: x.d.person,
          who: x.who,
          contact: x.d.contact,
          leader: x.d.leader,
          required: x.d.reqCount,
          skill: x.d.skill,
          handover: x.d.handover,
          active: x.a <= Date.now() && Date.now() < x.b,
          range:
            local(x.a).slice(11) +
            "–" +
            (x.b === end ? "24:00" : local(x.b).slice(11)),
          override: x.override && (plan ? x.override : true),
        })),
      };
    });
    const display = r.query.day
      ? rows.filter((d) => d.date === selected)
      : rows;
    log("rota.read", r.params.mode, null);
    if (r.path.startsWith("/api/")) return s.json({ week: w, rows: display });
    const roles = [
      ...new Set([
        ...(soc
          ? ["SOC Day", "SOC Evening", "SOC Night"]
          : ["IRT Primary", "IRT Secondary", "TI Primary", "SOC Primary"]),
        ...rows.flatMap((d) => d.items.map((x) => x.team + " " + x.role)),
      ]),
    ].filter(
      (k) =>
        teamAccess(r.u, k.split(" ")[0]) &&
        (!r.query.team || k.startsWith(r.query.team + " ")),
    );
    const available = plan
      ? query(
          "select name from users where active and cid is null order by name",
        )
      : [];
    const options = plan
      ? slots().filter(
          (x) =>
            x.d.role !== "Absence" &&
            x.d.end > plus(w.start, -1) &&
            x.d.start < plus(w.start, 8),
        )
      : [];
    const edit =
      plan && r.query.edit
        ? get(
            "select * from overrides where id=? and cancelled=0",
            +r.query.edit,
          )
        : null;
    view(s, "rota", {
      soc,
      w,
      c,
      plan,
      roles,
      rows: display,
      selected,
      available,
      options,
      edit,
      local,
      plus,
      q: r.query,
      review: plan
        ? query("select record from internal_origin where state='review'")
        : [],
    });
  });
  router.post("/rota/:mode", (r, s) => {
    guard(r, true);
    const b = r.body,
      u = r.u,
      c = policy(),
      soc = r.params.mode === "soc",
      date = week(b.date).start;
    transaction(() => {
      if (b.action === "policy") {
        try {
          local(Date.now(), b.zone);
        } catch {
          must(false);
        }
        const custom = {};
        for (const line of String(b.custom || "")
          .split(/\r?\n/)
          .filter(Boolean)) {
          const [dt, ...name] = line.split("=");
          week(dt);
          must(name.length && line.length < 100);
          custom[dt] = name.join("=");
        }
        exec(
          "update calendar_policy set zone=?,custom=?,swedish=? where id=1",
          b.zone,
          JSON.stringify(custom),
          +(b.swedish === "yes"),
        );
      } else if (b.action === "rotation") {
        const repeats = +b.repeat;
        must(Number.isInteger(repeats) && repeats >= 1 && repeats <= 52);
        must(
          (soc
            ? ["Day", "Night", "Evening"]
            : ["Primary", "Secondary", "Absence"]
          ).includes(b.role),
        );
        for (let i = 0; i < repeats; i++) {
          const start = plus(b.start, i * 7),
            end = plus(b.end, i * 7);
          if (!soc && b.role !== "Absence")
            must(
              week(start.slice(0, 10)).start === start.slice(0, 10) &&
                end === plus(start, 7),
            );
          save(u, null, "shift", {
            ...b,
            title: b.team + " · " + b.role,
            status: "Approved",
            repeat: "1",
            zone: c.zone,
            start: utc(instant(start)),
            end: utc(instant(end)),
          });
        }
      } else {
        must(["exception", "cancel"].includes(b.action));
        const old = b.id
          ? get("select * from overrides where id=? and cancelled=0", +b.id)
          : null;
        if (b.id) must(old?.version === +b.version, 409);
        const shift = slots().find((x) => x.id === +b.shift);
        must(
          shift &&
            shift.d.role !== "Absence" &&
            (!old || old.shift === shift.id),
          404,
        );
        const a = instant(b.start),
          z = instant(b.end);
        must(
          a < z &&
            a >= Date.parse(shift.d.start + "Z") &&
            z <= Date.parse(shift.d.end + "Z"),
        );
        const off = b.action === "cancel";
        if (off)
          must(
            old && b.person === old.person && a === old.start && z === old.end,
          );
        else {
          must(
            read(person(b.person)) &&
              !person(b.person).cid &&
              b.person !== (shift.d.substitute || shift.d.person) &&
              (!b.approver || cap(person(b.approver), "schedule")),
          );
          must(
            !get(
              "select 1 from overrides where cancelled=0 and id<>? and (shift=? or person=?) and start<? and end>?",
              old?.id || 0,
              shift.id,
              b.person,
              z,
              a,
            ),
            409,
          );
          must(
            !slots().some(
              (x) =>
                x.id !== shift.id &&
                (x.d.substitute || x.d.person) === b.person &&
                Date.parse(x.d.start + "Z") < z &&
                Date.parse(x.d.end + "Z") > a,
            ),
            409,
          );
        }
        const v = (old?.version || 0) + 1;
        const change = exec(
          "insert or replace into overrides values(?,?,?,?,?,?,?,?,?,?)",
          old?.id || null,
          shift.id,
          b.person,
          a,
          z,
          field(b.reason, 160),
          u.name,
          b.approver || null,
          v,
          +off,
        );
        const id = old?.id || change.lastInsertRowid;
        exec(
          "insert into planning_history values('override',?,?,?,?,?)",
          id,
          v,
          u.name,
          Date.now(),
          JSON.stringify(get("select * from overrides where id=?", id)),
        );
      }
      log("rota." + b.action, b.shift || date);
    });
    go(s, "/rota/" + (soc ? "soc" : "duty") + "?date=" + date);
  });
}
