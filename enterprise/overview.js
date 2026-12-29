import { query, covers } from "./security.js";
import { listFor } from "./model.js";
import { clocks, risk } from "./sla.js";
import { actual } from "./rota.js";
import { closed, late } from "../store.js";

const fields = [
  "cid",
  "days",
  "status",
  "team",
  "priority",
  "severity",
  "service",
  "risk",
  "mine",
  "search",
  "sort",
  "dir",
  "segment",
  "onlyOpen",
];
export function filters(q, update = {}) {
  const params = new URLSearchParams();
  for (const k of fields) {
    const v = Object.hasOwn(update, k) ? update[k] : q[k];
    if (typeof v === "string" && v) params.set(k, v.slice(0, 200));
  }
  return params.toString();
}
const segments = {
  incident: (t) => !closed(t) && t.kind === "Incident",
  critical: (t) => !closed(t) && t.severity === "Critical",
  exposed: (t) => !closed(t) && ["Late", "At risk"].includes(t.sla),
  new: (t) => t.status === "New",
  unassigned: (t) => !closed(t) && !t.owner,
};
export function queue(u, cid, q) {
  const now = Date.now(),
    days = Number(q.days);
  const pool = query(
    "select t.*,m.severity,m.mission from permitted t left join case_meta m on m.ticket=t.id where (? is null or t.cid=?) order by t.id desc",
    cid,
    cid,
  );
  const services = new Set();
  const rows = [];
  for (const t of pool) {
    if ([7, 30, 90].includes(days) && t.created < now - days * 86400000)
      continue;
    t.service = t.mission || t.team;
    if (!u.cid) services.add(t.service);
    if (
      q.status &&
      q.status !== t.status &&
      !(q.status === "open" && !closed(t)) &&
      !(q.status === "late" && late(t))
    )
      continue;
    if (
      (q.team && q.team !== t.team) ||
      (q.priority && q.priority !== t.priority) ||
      (q.severity && q.severity !== t.severity) ||
      (q.mine && t.owner !== u.name) ||
      (q.service && (u.cid || q.service !== t.service))
    )
      continue;
    const current = clocks(t.id);
    t.deadlines = current
      .filter((c) => !c.stop && !c.paused)
      .map((c) => ({
        id: t.id,
        due: c.due,
        mark: c.mark,
        state: risk(c, now),
      }));
    t.sla =
      ["Late", "At risk", "On time"].find((s) =>
        t.deadlines.some((d) => d.state === s),
      ) ||
      (current.some((c) => c.paused && !c.stop)
        ? "Paused"
        : current.length
          ? "Stopped"
          : "Unknown");
    if (q.risk && t.sla !== q.risk) continue;
    if (q.onlyOpen === "1" && closed(t)) continue;
    if (
      q.segment &&
      (!Object.hasOwn(segments, q.segment) || !segments[q.segment](t))
    )
      continue;
    rows.push(t);
  }
  const counts = Object.fromEntries(
    Object.entries(segments).map(([k, fn]) => [k, rows.filter(fn).length]),
  );
  return {
    rows,
    counts,
    missions: [...services].sort(),
    queueLink: (update = {}) => "/poc/cases?" + filters(q, update),
  };
}
export function operations(u, rows) {
  const ids = new Set(rows.map((t) => t.id)),
    now = Date.now();
  const majors = [...new Set(rows.map((t) => t.cid))]
    .flatMap((cid) => listFor(u, cid, "major"))
    .filter((x) => ids.has(x.ticket) && x.d.state !== "Closed");
  const shifts = covers(u, null)
    ? actual(now, now + 1).filter((x) => x.who)
    : [];
  return { majors, shifts };
}
