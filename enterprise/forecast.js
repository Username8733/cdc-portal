// Input rows have already passed ticket, team and customer scope checks.
const hour = 3600000,
  day = 24 * hour;
// Merge concurrent bookings for the same person instead of doubling their capacity.
function staffed(rows) {
  let total = 0;
  for (const parts of Object.values(Object.groupBy(rows, (x) => x.who))) {
    let until = -Infinity;
    for (const { a, b } of parts.sort((x, y) => x.a - y.a)) {
      total += Math.max(0, b - Math.max(until, a));
      until = Math.max(until, b);
    }
  }
  return total / hour;
}
export function forecast({ team, rota, cases, entries, actions, days, now }) {
  const shifts = rota.filter(
    (x) =>
      x.d.team === team &&
      !["Primary", "Secondary", "Absence"].includes(x.d.role),
  );
  const available = staffed(shifts.filter((x) => x.who));
  const planned = staffed(shifts.map((x) => ({ ...x, who: x.d.person })));
  const workload = cases.filter((x) => x.team === team);
  const open = workload.filter(
    (x) => !["Closed", "Resolved"].includes(x.status),
  );
  const historical = new Map();
  for (const { ticket, d } of entries) {
    if (
      ticket &&
      d.team === team &&
      d.state === "Approved" &&
      Date.parse(d.day) <= now
    )
      historical.set(
        ticket,
        (historical.get(ticket) || 0) + Number(d.minutes) / 60,
      );
  }
  const sample = historical.size;
  const average = sample
    ? [...historical.values()].reduce((a, b) => a + b, 0) / sample
    : null;
  const incoming =
    (workload.filter((x) => x.created > now - 28 * day && x.created <= now)
      .length *
      days) /
    28;
  const tasks = actions.filter(
    (x) => x.d.team === team && !["Verified", "Done"].includes(x.d.state),
  );
  const explicit = tasks.filter(
    (x) => x.d.remaining !== undefined && x.d.remaining !== "",
  );
  const estimated = new Set(explicit.map((x) => x.ticket));
  const remaining = explicit.reduce(
    (n, x) => n + Number(x.d.remaining) / 60,
    0,
  );
  const unknown = open.filter((t) => !estimated.has(t.id)).length;
  const need = unknown + incoming;
  const expected =
    (!sample && need > 0) || tasks.length !== explicit.length
      ? null
      : remaining + need * (average || 0);
  return {
    team,
    planned,
    available,
    open: open.length,
    late: open.filter((t) => t.due < now).length,
    incoming,
    remaining,
    estimated: estimated.size,
    expected,
    gap: expected === null ? null : available - expected,
    sample,
    average,
    owners: Object.entries(Object.groupBy(open, (x) => x.owner || "–")).map(
      ([k, v]) => k + " · " + v.length,
    ),
  };
}
export function timeSummary(rows) {
  const groups = new Map();
  for (const { cid, d } of rows) {
    const service = d.service || d.team;
    const key = JSON.stringify([cid, service]);
    const current = groups.get(key) || {
      cid,
      service,
      approved: 0,
      pending: 0,
      billable: 0,
    };
    if (d.state === "Approved") {
      current.approved += +d.minutes;
      if (d.billable === "Yes") current.billable += +d.minutes;
    } else current.pending += +d.minutes;
    groups.set(key, current);
  }
  return [...groups.values()];
}
