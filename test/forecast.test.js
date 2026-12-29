import test from "node:test";
import assert from "node:assert/strict";
import { forecast, timeSummary } from "../enterprise/forecast.js";
const hour = 3600000,
  now = Date.parse("2026-12-29T12:00Z");
const shift = (a, b, who = "a", role = "Day") => ({
  a: a * hour,
  b: b * hour,
  who,
  d: { person: "a", team: "SOC", role },
});
const input = {
  team: "SOC",
  rota: [
    shift(0, 4),
    shift(4, 6, null),
    shift(6, 8, "b"),
    shift(6, 8, "b"),
    shift(8, 11, "a", "Primary"),
  ],
  now,
  days: 7,
  cases: [
    {
      id: 1,
      team: "SOC",
      created: now - 50 * 24 * hour,
      status: "New",
      due: now + hour,
    },
  ],
  entries: [],
  actions: [],
};
test("Planerat åtta timmar, sex tillgängliga med frånvaro, överlapp och jour", () => {
  const x = forecast(input);
  assert.equal(x.planned, 8);
  assert.equal(x.available, 6);
  assert.equal(x.gap, null);
  assert.equal(x.average, null);
  assert.equal(x.expected, null);
});
test("Återstående åtgärdsestimat ersätter motsvarande backlog, inflöde kräver historik", () => {
  const actions = [
    { ticket: 1, d: { team: "SOC", state: "Blocked", remaining: "90" } },
  ];
  const x = forecast({ ...input, actions });
  assert.equal(x.remaining, 1.5);
  assert.equal(x.expected, 1.5);
  assert.equal(x.gap, 4.5);
  const cases = [
    ...input.cases,
    { id: 2, team: "SOC", created: now - hour, status: "Closed" },
  ];
  assert.equal(forecast({ ...input, cases, actions }).gap, null);
  const entries = [30, 90].map((minutes) => ({
    ticket: 2,
    d: { team: "SOC", state: "Approved", day: "2026-12-28", minutes },
  }));
  const y = forecast({ ...input, entries, cases, actions });
  assert.equal(y.sample, 1);
  assert.equal(y.average, 2);
  assert.equal(y.incoming, 0.25);
  assert.equal(y.expected, 2);
  assert.equal(
    forecast({
      ...input,
      entries,
      cases,
      actions: [
        ...actions,
        { ticket: 1, d: { team: "SOC", state: "Planned" } },
      ],
    }).expected,
    null,
  );
});
test("Tid per kund och intern funktion håller isär godkänd, debiterbar och inskickad tid", () => {
  const d = { team: "SOC", state: "Approved", minutes: "45", billable: "Yes" };
  const result = timeSummary([
    { cid: "C01", d },
    { cid: "C01", d: { ...d, state: "Submitted" } },
    { cid: null, d: { ...d, billable: "No" } },
  ]);
  assert.deepEqual(
    result.map((x) => [x.cid, x.approved, x.pending, x.billable]),
    [
      ["C01", 45, 45, 45],
      [null, 45, 0, 0],
    ],
  );
});
