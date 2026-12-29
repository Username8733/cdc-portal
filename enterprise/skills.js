// Input is restricted to the planner's readable skill and shift records.
// Filtering a name must never turn a team with two specialists into a dependency.
export function matrix(skills, shifts, { team, gap, q }, today, available) {
  const groups = new Map();
  function group(d, area) {
    const key = JSON.stringify([d.team, area.trim().toLowerCase()]);
    if (!groups.has(key))
      groups.set(key, {
        team: d.team,
        area,
        people: [],
        qualified: new Set(),
        required: false,
      });
    return groups.get(key);
  }
  for (const { d } of shifts)
    if (
      d.skill &&
      d.status === "Approved" &&
      d.role !== "Absence" &&
      d.availability !== "Unavailable" &&
      d.end.slice(0, 10) >= today
    )
      group(d, d.skill).required = true;
  for (const row of skills) {
    const { d } = row,
      g = group(d, d.area);
    const valid = (!d.until || d.until >= today) && available(d.person);
    g.people.push({ id: row.id, d, valid });
    if (valid) g.qualified.add(d.person);
  }
  const teams = Array.from(
    new Set(Array.from(groups.values(), (g) => g.team)),
  ).sort();
  const rows = Array.from(groups.values())
    .filter(
      (g) =>
        (!team || team === g.team) &&
        (!gap || g.qualified.size < 2) &&
        (!q ||
          g.area.toLowerCase().includes(q) ||
          g.people.some((p) => JSON.stringify(p.d).toLowerCase().includes(q))),
    )
    .sort(
      (a, b) =>
        a.qualified.size - b.qualified.size ||
        a.team.localeCompare(b.team) ||
        a.area.localeCompare(b.area),
    );
  return { teams, rows, team, gap, q, today };
}
