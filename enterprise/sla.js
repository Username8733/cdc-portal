import {
  queueChannels,
  deliverChannels,
  contactPlan,
  currentRules,
  stepFor,
} from "./channels.js";
import { actual } from "./rota.js";
import { define, checks, records, active, parse, listFor } from "./model.js";
import {
  get,
  query,
  exec,
  log,
  must,
  cap,
  visible,
  person,
  restricted,
  schema,
} from "./security.js";
import { transaction, alert, priorities, teams } from "../store.js";
import { send } from "./exports.js";
export const marks = [
  "ack",
  "analysis",
  "notify",
  "contain",
  "resolve",
  "update",
];
const min = 60000;
define(
  "sla",
  "metrics",
  "contracts",
  "SLA-profiler/SLA profiles",
  "service/Tjänst/Service|incident/Ärendetyp/Type|severity/Allvar/Severity/Critical,High,Medium,Low|zone/Tidszon/Time zone/!zone|days/Veckodagar 1–7/Weekdays 1–7|open/Start HH:mm/Start HH:mm|close/Slut HH:mm/End HH:mm|holidays/Helgdagar YYYY-MM-DD/Holidays YYYY-MM-DD|extra/Extra arbetsdagar/Extra working dates|ack/Kvittens min/Acknowledgement min/!number|analysis/Analys min/Analysis min/number|notify/Kundnotis min/Customer notice min/number|contain/Motåtgärd min/Containment min/number|resolve/Lösning min/Resolution min/!number|update/Uppdatering min/Update min/number|pausable/Pausbara klockor/Pausable clocks|thresholds/Trösklar i procent/Thresholds in percent|from/Gäller från/From/date|until/Gäller till/Until/date",
  { share: true },
);
define(
  "ola",
  "metrics",
  "command",
  "Intern överlämning/Internal handover",
  "team/Team/Team/!SOC,IRT,TI,SDM,Pentest|deadline/Frist UTC/Deadline UTC/!datetime|received/Kvitterad UTC/Accepted UTC/datetime|cause/Orsak/Cause|impact/Konsekvens/Impact|status/Status/Status/Open,Accepted,Closed",
);
define(
  "breach",
  "metrics",
  "contracts",
  "Avvikelser/Breaches",
  "mark/Klocka/Clock/!ack,analysis,notify,contain,resolve,update|cause/Orsak/Cause/!area|impact/Konsekvens/Impact/area|follow/Uppföljning/Follow-up/area",
);
export function installSLA() {
  schema(`create table if not exists clocks(ticket integer references tickets,cycle integer,mark text,start integer,due integer,stop integer,policy text,paused integer,excluded integer default 0,primary key(ticket,cycle,mark));
 create table if not exists pauses(id integer primary key,ticket integer,cycle integer,mark text,start integer,ended integer,reason text,author text);
 create index if not exists running_clocks on clocks(stop,paused,due);
 create table if not exists notices(ticket integer,cycle integer,kind text,at integer,primary key(ticket,cycle,kind));
 insert or ignore into clocks(ticket,cycle,mark,start,due,stop,policy) select t.id,1,'ack',created,replyDue,a.at,'{"name":"Legacy"}' from tickets t left join acknowledgement a on a.ticket=t.id where not exists(select 1 from clocks where ticket=t.id);
 insert or ignore into clocks(ticket,cycle,mark,start,due,stop,policy) select t.id,1,'resolve',created,due,finished,'{"name":"Legacy"}' from tickets t where exists(select 1 from clocks where ticket=t.id and policy like '%Legacy%');`);
}
const split = (v) =>
  String(v || "")
    .split(/[,\s]+/)
    .filter(Boolean);
const rank = (d) => +!!d.service * 12 + +!!d.incident * 10 + +!!d.severity * 9;
const minute = (s) => +s.slice(0, 2) * 60 + +s.slice(3);
checks.escalation = ({ d }) => {
  for (const key of ["step", "wait"])
    if (d[key]) must(Number.isInteger(+d[key]) && +d[key] > 0);
  if (d.start || d.end)
    must(
      [d.start, d.end].every(
        (v) => v !== undefined && Number.isInteger(+v) && +v >= 0 && +v <= 23,
      ) && +d.start !== +d.end,
    );
};
checks.sla = ({ cid, d, id }) => {
  must(
    !d.days ||
      (/^[1-7, ]+$/.test(d.days) &&
        split(d.days).every((x) => x.length === 1) &&
        split(d.days).length),
  );
  if (d.open || d.close)
    must(
      [d.open, d.close].every((s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s)) &&
        minute(d.close) - minute(d.open) >= 60,
    );
  must(
    marks.every(
      (k) => !d[k] || (Number.isInteger(+d[k]) && +d[k] > 0 && +d[k] <= 525600),
    ),
  );
  must(
    split(d.pausable).every((x) => marks.includes(x)) &&
      split(d.thresholds).every((n) => +n > 0 && +n <= 100),
  );
  must(
    !records(cid, "sla").some(
      (x) =>
        x.id !== id &&
        ["service", "incident", "severity"].every((k) => x.d[k] === d[k]) &&
        (x.d.until || "9999") >= (d.from || "") &&
        (x.d.from || "") <= (d.until || "9999"),
    ),
    409,
  );
};
const formats = new Map();
function part(t, d) {
  const z = d.zone || "UTC";
  if (!formats.has(z))
    formats.set(
      z,
      new Intl.DateTimeFormat("sv-SE", {
        timeZone: z,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }),
    );
  const s = formats.get(z).format(t),
    day = s.slice(0, 10),
    m = minute(s.slice(-5));
  const weekday = String(new Date(day).getUTCDay() || 7);
  const open =
    split(d.extra).includes(day) ||
    (!split(d.holidays).includes(day) &&
      (!d.days || split(d.days).includes(weekday)));
  return open && (!d.open || (m >= minute(d.open) && m < minute(d.close)));
}
// Walk absolute minutes. Repeated local minutes count twice, nonexistent minutes never occur.
export function calendar(start, n, d, end = Infinity) {
  if (n === 0) return start;
  if (!d.days && !d.holidays && !d.open)
    return isFinite(end) ? Math.max(0, end - start) : start + n * min;
  let t = start,
    total = 0;
  for (let i = 0; t < end && total < n * min; i++) {
    must(i < 6e6);
    const next = Math.min(end, t - (t % min) + min);
    if (part(t, d)) {
      const take = Math.min(next - t, n * min - total);
      total += take;
      if (total >= n * min) return t + take;
    }
    t = next;
  }
  return total;
}
export function lock(t, severity, cycle = 1, start = t.created) {
  const p = records(t.cid, "sla")
    .filter(
      (x) =>
        !x.ticket &&
        active(x.d, start) &&
        (!x.d.service || x.d.service === t.team) &&
        (!x.d.incident || x.d.incident === t.kind) &&
        (!x.d.severity || x.d.severity === severity),
    )
    .sort((a, b) => rank(b.d) - rank(a.d))[0];
  const c = get("select * from customers where cid=?", t.cid);
  const d = p
    ? { ...p.d, name: p.title, version: p.version }
    : {
        name: "Standard",
        ack: c.response * 60,
        resolve: c.resolution * 60,
        pausable: "resolve",
      };
  for (const mark of marks)
    if (+d[mark]) {
      const due = calendar(start, +d[mark], d);
      exec(
        "insert into clocks(ticket,cycle,mark,start,due,policy) values(?,?,?,?,?,?)",
        t.id,
        cycle,
        mark,
        start,
        due,
        JSON.stringify(d),
      );
      if (["ack", "resolve"].includes(mark))
        exec(
          "update tickets set " +
            (mark === "ack" ? "replyDue" : "due") +
            "=? where id=?",
          due,
          t.id,
        );
    }
}
export function stop(id, mark, now = Date.now()) {
  const { cycle } = get("select cycle from case_meta where ticket=?", id) || {};
  if (!cycle) return;
  const c = get(
    "select * from clocks where ticket=? and cycle=? and mark=? and stop is null",
    id,
    cycle,
    mark,
  );
  if (!c || c.paused) return;
  exec(
    "update clocks set stop=? where ticket=? and cycle=? and mark=?",
    now,
    id,
    cycle,
    mark,
  );
  if (mark === "ack")
    exec("insert or ignore into acknowledgement values(?,?)", id, now);
  if (mark === "update") {
    const d = JSON.parse(c.policy);
    exec(
      "insert into notices values(?,?,?,?)",
      id,
      cycle,
      "update-" + now,
      now,
    );
    exec(
      "update clocks set start=?,due=?,stop=null where ticket=? and cycle=? and mark='update'",
      now,
      calendar(now, +d.update, d),
      id,
      cycle,
    );
  }
}
export function changeClock(id, mark, type, actor, reason, now = Date.now()) {
  const c = get(
    "select c.* from clocks c join case_meta m on c.ticket=m.ticket and c.cycle=m.cycle where m.ticket=? and mark=? and stop is null",
    id,
    mark,
  );
  must(c, 409);
  const d = JSON.parse(c.policy);
  if (type === "pause") {
    must(!c.paused && reason && split(d.pausable).includes(mark), 409);
    exec(
      "insert into pauses(ticket,cycle,mark,start,reason,author) values(?,?,?,?,?,?)",
      id,
      c.cycle,
      mark,
      now,
      reason,
      actor,
    );
    exec(
      "update clocks set paused=? where ticket=? and cycle=? and mark=?",
      now,
      id,
      c.cycle,
      mark,
    );
  } else if (type === "resume") {
    must(c.paused, 409);
    const delta = calendar(c.paused, Infinity, d, now);
    const due = calendar(c.due, delta / min, d);
    exec(
      "update clocks set due=?,paused=null,excluded=excluded+? where ticket=? and cycle=? and mark=?",
      due,
      delta,
      id,
      c.cycle,
      mark,
    );
    exec(
      "update pauses set ended=? where ticket=? and cycle=? and mark=? and ended is null",
      now,
      id,
      c.cycle,
      mark,
    );
    if (["ack", "resolve"].includes(mark))
      exec(
        "update tickets set " +
          (mark === "ack" ? "replyDue" : "due") +
          "=? where id=?",
        due,
        id,
      );
  } else {
    must(type === "stop" && !c.paused);
    stop(id, mark, now);
  }
  log(
    "clock." + type,
    mark,
    get("select cid from tickets where id=?", id).cid,
    id,
    "ok",
    { actor, reason },
  );
}
export function lifecycle(before) {
  const t = get("select * from tickets where id=?", before.id);
  const closed = (x) => ["Closed", "Resolved"].includes(x.status);
  if (!closed(before) && closed(t)) {
    for (const c of clocks(t.id))
      if (c.paused) changeClock(t.id, c.mark, "resume", "system", "closed");
    stop(t.id, "resolve");
  } else if (closed(before) && !closed(t)) {
    const m = get(
      "update case_meta set cycle=cycle+1 where ticket=? returning *",
      t.id,
    );
    if (m) lock(t, m.severity, m.cycle, Date.now());
  }
}
export const clocks = (id) =>
  query(
    "select c.* from clocks c join case_meta m on m.ticket=c.ticket and m.cycle=c.cycle where c.ticket=? order by c.due",
    id,
  );
export function thresholdAt(c, p) {
  const policy = JSON.parse(c.policy);
  if (+p === 100) return c.due;
  if (!policy[c.mark]) return c.start + ((c.due - c.start) * p) / 100;
  return calendar(
    c.start,
    (+policy[c.mark] * p) / 100 + c.excluded / min,
    policy,
  );
}
export function risk(c, now = Date.now()) {
  return c.paused
    ? "Paused"
    : (c.stop || now) > c.due
      ? "Late"
      : c.stop
        ? "Met"
        : now >= thresholdAt(c, 80)
          ? "At risk"
          : "On time";
}
export function targets(t, now = Date.now()) {
  const recipients = new Set(),
    missing = [];
  for (const name of query("select name from memberships where role=?", t.team))
    recipients.add(name.name);
  const sdm = get("select person from managers where cid=?", t.cid)?.person;
  if (sdm) recipients.add(sdm);
  else missing.push("SDM");
  const contacts = records(t.cid, "contact").filter(
    (x) => (!x.ticket || x.ticket === t.id) && active(x.d, now),
  );
  for (const role of ["Manager", "Incident", "Deputy SDM"]) {
    const valid = contacts.filter((x) => x.d.role === role && x.d.person);
    if (!valid.length) missing.push(role);
    for (const x of valid) recipients.add(x.d.person);
  }
  const schedule = actual(now, now + 1).filter(
    (x) =>
      x.who &&
      x.d.status === "Approved" &&
      Date.parse(x.d.start + "Z") <= now &&
      Date.parse(x.d.end + "Z") > now &&
      [t.team, "IRT"].includes(x.d.team) &&
      x.d.person,
  );
  if (!schedule.length) missing.push("On-call");
  for (const x of schedule) recipients.add(x.who);
  const h = new Date(now).getUTCHours();
  const severity = get(
    "select severity from case_meta where ticket=?",
    t.id,
  )?.severity;
  const matrix = records(t.cid, "escalation")
    .filter(
      ({ d, ticket }) =>
        (!ticket || ticket === t.id) &&
        active(d, now) &&
        (!d.service || d.service === t.team) &&
        (!d.severity || d.severity === severity) &&
        (!d.incident || d.incident === t.kind) &&
        (!d.start ||
          (+d.start < +d.end
            ? h >= +d.start && h < +d.end
            : h >= +d.start || h < +d.end)),
    )
    .sort((a, b) => (+a.d.step || 1) - (+b.d.step || 1) || a.id - b.id);
  const mandatory = new Set(recipients);
  for (const x of matrix) {
    const p = contacts.find((y) => y.id === +x.d.recipient)?.d.person;
    if (p) recipients.add(p);
  }
  return {
    recipients: [...recipients],
    matrix,
    missing,
    schedule,
    contacts,
    mandatory,
  };
}
function enqueue(t, key, recipient, created, plan) {
  const who = person(recipient);
  if (key !== "Critical" && who?.cid) return;
  const allowed = visible(who, t.id) && (!who.cid || !restricted(t.id));
  const result = exec(
    "insert or ignore into jobs(dedup,ticket,cid,recipient,kind,payload,state,next,created) values(?,?,?,?,?,?,?,?,?)",
    [t.id, key, recipient, created].join(":"),
    t.id,
    t.cid,
    recipient,
    key,
    JSON.stringify(plan),
    !allowed ? "conflict" : plan.delay ? "waiting" : "queued",
    created + (plan.delay || 0),
    created,
  );
  if (result.changes && !allowed)
    log(
      "notification.conflict",
      result.lastInsertRowid,
      t.cid,
      t.id,
      "conflict",
      { reason: "access" },
    );
}
export function notify(t, key, now = Date.now()) {
  const route = targets(t, now);
  const { recipients, matrix, missing } = route;
  const wait = Math.max(1, +(matrix[0]?.d.wait || 15)) * min;
  for (const n of recipients)
    enqueue(
      t,
      key,
      n,
      now,
      key === "Critical" ? contactPlan(route, n) : { wait },
    );
  for (const reason of missing)
    log("routing.missing", reason, t.cid, t.id, "missing");
}
// Keep the event identity across restarts. Only current internal duty staff
// can be added here, never newly registered customer contacts.
function refreshDuty(due, now) {
  const routes = new Map();
  for (const j of due) {
    if (j.kind !== "Critical" || j.attempts >= 3) continue;
    const event = j.ticket + ":" + j.created;
    if (routes.has(event)) continue;
    const t = get("select * from tickets where id=?", j.ticket);
    const route = targets(t, now);
    routes.set(event, route);
    for (const { who } of route.schedule) {
      const u = person(who);
      if (!u || u.cid) continue;
      enqueue(t, j.kind, who, j.created, contactPlan(route, who));
      // A route change can be temporary. Access conflicts and acknowledged
      // jobs are terminal even when the person later regains read access.
      if (!visible(u, t.id)) continue;
      const resumed = get(
        `update jobs set state='queued',payload=json_remove(payload,'$.routePaused')
         where dedup=? and state='conflict' and ack is null and attempts<3
           and json_extract(payload,'$.routePaused')=1 returning id`,
        [t.id, j.kind, who, j.created].join(":"),
      );
      if (resumed)
        log("notification.resume", resumed.id, t.cid, t.id, "queued", {
          reason: "duty",
        });
    }
  }
  return routes;
}
function escalate(j, route, now) {
  exec("update jobs set state='escalated' where id=?", j.id);
  if (restricted(j.ticket)) {
    log("notification.escalation", j.id, j.cid, j.ticket, "blocked", {
      reason: "restricted",
    });
    return;
  }
  // An unrelated team's missing ACK must not trigger a customer's backup.
  for (const { d } of currentRules(route, j.recipient, JSON.parse(j.payload))) {
    const name = route.contacts.find((x) => x.id === +d.backup)?.d.person;
    if (
      !name ||
      name === j.recipient ||
      !visible(person(name), j.ticket) ||
      (j.kind !== "Critical" && person(name).cid)
    )
      continue;
    const key = JSON.stringify(["backup", j.kind, j.created, name]);
    if (
      exec("insert or ignore into notices values(?,0,?,?)", j.ticket, key, now)
        .changes
    ) {
      alert(name, j.ticket, "Escalation · " + j.kind);
      log("notification.escalation", j.id, j.cid, j.ticket, "sent", {
        recipient: name,
      });
    }
  }
}
export function tick(now = Date.now()) {
  transaction(() => {
    for (const entry of query(
      "select r.*,t.status from records r join tickets t on t.id=r.ticket where r.kind in ('major','update','ola','action') and t.status not in ('Closed','Resolved')",
    )) {
      const x = parse(entry),
        d = x.d;
      const when = d.deadline || d.next;
      if (
        !when ||
        Date.parse(when + "Z") > now ||
        d.received ||
        ["Closed", "Done", "Verified"].includes(d.state) ||
        d.status === "Closed"
      )
        continue;
      const key = "reminder-" + x.kind + "-" + x.id + "-" + x.version;
      const who = d.commander || x.owner;
      if (!visible(person(who), x.ticket)) continue;
      if (
        exec(
          "insert or ignore into notices values(?,?,?,?)",
          x.ticket,
          0,
          key,
          now,
        ).changes
      )
        alert(who, x.ticket, "Deadline · " + x.kind);
    }
    for (const c of query(
      "select c.*,t.cid,t.team,t.kind from clocks c join case_meta m on m.ticket=c.ticket and m.cycle=c.cycle join tickets t on t.id=m.ticket where stop is null and paused is null and t.status not in ('Closed','Resolved') and c.policy not like '%Legacy%'",
    )) {
      const d = JSON.parse(c.policy);
      for (const threshold of new Set([
        ...split(d.thresholds || "80"),
        "100",
      ])) {
        if (now < thresholdAt(c, threshold)) continue;
        const key = "SLA " + c.mark + " " + threshold + "% " + c.start;
        if (
          exec(
            "insert or ignore into notices values(?,?,?,?)",
            c.ticket,
            c.cycle,
            key,
            now,
          ).changes
        )
          notify({ ...c, id: c.ticket }, key, now);
      }
    }
    const due = () =>
      query(
        "select * from jobs where state in ('queued','sent','waiting') and next<=? order by next,id limit 100",
        now,
      );
    const batch = due();
    const routes = refreshDuty(batch, now);
    for (const j of routes.size ? due() : batch) {
      const who = person(j.recipient);
      const route =
        j.kind === "Critical"
          ? (routes.get(j.ticket + ":" + j.created) ??
            targets(get("select * from tickets where id=?", j.ticket), now))
          : null;
      const denied =
        !visible(who, j.ticket) || (who.cid && restricted(j.ticket));
      if (denied || (route && !route.recipients.includes(j.recipient))) {
        exec(
          "update jobs set state='conflict',payload=json_set(payload,'$.routePaused',?) where id=?",
          +!denied,
          j.id,
        );
        log("notification.conflict", j.id, j.cid, j.ticket, "conflict", {
          reason: denied ? "access" : "route",
        });
        continue;
      }
      const plan = JSON.parse(j.payload);
      const stage = stepFor(plan, j.attempts);
      if (j.state === "waiting" && !route.mandatory.has(j.recipient)) {
        const prior = query(
          "select recipient,state,json_extract(payload,'$.firstDue') as firstDue from jobs where ticket=? and created=? and kind='Critical'",
          j.ticket,
          j.created,
        );
        const unresolved = prior.filter(
          (p) =>
            plan.previous.includes(p.recipient) &&
            !["ack", "cancelled"].includes(p.state),
        );
        const acknowledged = !unresolved.length;
        // A restart may occur after the planned deadline but before the
        // first delivery. Measure the grace period from actual dispatch.
        const earliest = Math.max(
          now,
          ...unresolved.map((p) =>
            ["queued", "waiting"].includes(p.state)
              ? now + 30000
              : p.firstDue || now,
          ),
        );
        if (earliest > now) {
          exec("update jobs set next=? where id=?", earliest, j.id);
          continue;
        }
        const activeRule = currentRules(route, j.recipient, plan, 0).length;
        if (acknowledged || !activeRule) {
          exec("update jobs set state='cancelled' where id=?", j.id);
          log("notification.cancel", j.id, j.cid, j.ticket, "cancelled", {
            reason: acknowledged ? "prior-ack" : "route",
          });
          continue;
        }
      }
      if (j.attempts >= Math.max(3, plan.stages?.length || 0)) {
        escalate(
          j,
          route ??
            targets(get("select * from tickets where id=?", j.ticket), now),
          now,
        );
        continue;
      }
      if (route) queueChannels(j, route, now, plan);
      alert(j.recipient, j.ticket, j.kind + (stage?.optional ? "" : " · ACK"));
      const next = now + (stage?.wait ?? plan.wait);
      if (!j.attempts) plan.firstDue = next;
      exec(
        "update jobs set attempts=attempts+1,state=?,next=?,payload=? where id=?",
        stage?.optional ? "delivered" : "sent",
        next,
        JSON.stringify(plan),
        j.id,
      );
    }
    deliverChannels(now, targets);
  });
}
export function slaPanel(t, u) {
  const matrix = targets(t);
  const relevant = (k) =>
    listFor(u, t.cid, k).filter(
      ({ ticket, d }) =>
        (!ticket || ticket === t.id) &&
        active(d) &&
        (!d.service || d.service === t.team) &&
        (!d.incident || d.incident === t.kind) &&
        (k !== "playbook" || d.status === "Approved") &&
        (k !== "maintenance" ||
          (Date.parse(d.start + "Z") <= Date.now() &&
            Date.parse(d.end + "Z") >= Date.now())),
    );
  return {
    clocks: clocks(t.id),
    risk,
    relevant,
    route: matrix,
    workJobs: query(
      "select * from jobs where ticket=? and (recipient=? and (attempts>0 or state='queued') or (? and state='conflict'))",
      t.id,
      u.name,
      +cap(u, "command"),
    ),
  };
}
export function attachSLA(router, { view, go, ticket, can, scope, field }) {
  installSLA();
  const timer = setInterval(() => {
    try {
      tick();
    } catch (e) {
      console.error("Queue paused", e.code || "error");
    }
  }, 30000);
  timer.unref();
  router.post("/service/:id", (r, s) => {
    const t = ticket(r, r.params.id),
      b = r.body;
    transaction(() => {
      if (b.job) {
        const job = get(
          "select kind from jobs where id=? and recipient=? and ticket=? and state in ('queued','sent')",
          +b.job,
          r.u.name,
          t.id,
        );
        must(
          job &&
            (!r.u.cid || !restricted(t.id)) &&
            (job.kind !== "Critical" ||
              targets(t).recipients.includes(r.u.name)),
          403,
        );
        exec(
          "update jobs set ack=?,state='ack' where id=?",
          Date.now(),
          +b.job,
        );
        log("notification.ack", +b.job, t.cid, t.id);
      } else {
        can(r, "work");
        if (b.severity) {
          must(Object.hasOwn(priorities, b.severity));
          const old = get("select * from case_meta where ticket=?", t.id);
          must(
            exec(
              "update case_meta set severity=?,version=version+1 where ticket=? and version=?",
              b.severity,
              t.id,
              +b.version,
            ).changes,
            409,
          );
          if (old.severity === "Critical" && b.severity !== "Critical") {
            for (const job of query(
              "update jobs set state='cancelled' where ticket=? and kind='Critical' and state in ('queued','sent','waiting') returning id",
              t.id,
            ))
              log("notification.cancel", job.id, t.cid, t.id, "cancelled", {
                reason: "severity",
              });
          }
          if (old.severity !== "Critical" && b.severity === "Critical")
            notify(t, "Critical");
        } else
          changeClock(t.id, b.mark, b.op, r.u.name, field(b.reason || b.op));
      }
    });
    go(s, "/cases/" + t.id + "#sla");
  });
  router.get("/metrics", (r, s) => {
    can(r, "kpi");
    const cid = scope(r, r.query.cid || r.u.cid),
      team = r.query.team;
    const data = query(
      "select t.id,t.cid,t.team,t.title,c.* from permitted t join clocks c on t.id=c.ticket where (? is null or t.cid=?) order by c.due",
      cid,
      cid,
    ).filter((x) => !team || x.team === team);
    const summaries = marks.map((mark) => {
      const rows = data.filter((x) => x.mark === mark),
        n = rows.length;
      const done = rows.filter((x) => x.stop),
        times = done
          .map((c) => Math.round((c.stop - c.start) / min))
          .sort((a, b) => a - b);
      const pct = (p) => times[Math.ceil(p * times.length) - 1] ?? "–";
      const late = rows.filter((x) => risk(x) === "Late").length;
      return [
        mark,
        n,
        done.length,
        n - done.length,
        late,
        done.length
          ? Math.round(
              (done.filter((x) => x.stop <= x.due).length * 100) / done.length,
            ) + "%"
          : "–",
        times.length
          ? Math.round(times.reduce((a, b) => a + b) / times.length)
          : "–",
        pct(0.5),
        pct(0.95),
      ];
    });
    const header = [
      "SLA",
      "N",
      "Measured",
      "Open",
      "Late",
      "Met",
      "Mean min",
      "P50",
      "P95",
    ];
    const ola = cid && !r.u.cid ? listFor(r.u, cid, "ola") : [];
    if (["csv", "pdf"].includes(r.query.export)) {
      must(cap(r.u, "export"), 403);
      return send(
        s,
        "SLA",
        [
          header,
          ...summaries,
          ["Tenant", "ID", "Team", "Cycle", "Clock", "Status", "Deadline"],
          ...data.map((c) => [
            c.cid,
            c.id,
            c.team,
            c.cycle,
            c.mark,
            risk(c),
            new Date(c.due).toISOString(),
          ]),
        ],
        r.query.export,
      );
    }
    view(s, "metrics", { data, header, summaries, risk, ola, cid, q: r.query });
  });
}
