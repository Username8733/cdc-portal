import { exec, query, visible, restricted, person, log } from "./security.js";
import { num } from "../store.js";

export const channelMode = (channel) => {
  const mode = process.env[channel === "Chat" ? "CDC_CHAT" : "CDC_COMM_MAIL"];
  return ["sink", "failure"].includes(mode) ? mode : "unconfigured";
};
// Keep only identifiers and revisions in the queue, never addresses.
// A step may use more than one channel for the same recipient.
export function contactPlan(route, recipient) {
  const groups = new Map(),
    earlier = new Map();
  const firstWait = Math.max(1, +(route.matrix[0]?.d.wait || 15)) * 60000;
  for (const { id, version, d } of route.matrix) {
    const contact = route.contacts.find((x) => x.id === +d.recipient);
    if (!contact?.d.person) continue;
    const step = +d.step || 1,
      wait = Math.max(1, +(d.wait || 15)) * 60000;
    if (contact.d.person !== recipient) {
      if (!groups.size && d.ack !== "Optional") {
        const previous = earlier.get(step) || { wait: 0, names: [] };
        previous.wait = Math.max(previous.wait, wait);
        previous.names.push(contact.d.person);
        earlier.set(step, previous);
      }
      continue;
    }
    const group = groups.get(step) || {
      step,
      wait: 0,
      optional: true,
      rules: [],
    };
    group.wait = Math.max(group.wait, wait);
    group.optional &&= d.ack === "Optional";
    group.rules.push({
      id,
      version,
      contact: contact.version,
      backup: route.contacts.find((x) => x.id === +d.backup)?.version,
    });
    groups.set(step, group);
  }
  const stages = [...groups.values()];
  const plan = { wait: stages[0]?.wait ?? firstWait, stages };
  if (stages.length && !route.mandatory.has(recipient)) {
    const before = [...earlier].filter(([step]) => step < stages[0].step);
    if (before.length) {
      plan.delay = before.reduce((n, [, x]) => n + x.wait, 0);
      plan.previous = [...new Set(before.flatMap(([, x]) => x.names))];
    }
  }
  return plan;
}
export function stepFor(plan, index) {
  return plan.stages?.[Math.min(index, plan.stages.length - 1)];
}
export function currentRules(route, recipient, plan, index) {
  const rules =
    index === undefined
      ? plan.stages?.flatMap((x) => x.rules)
      : stepFor(plan, index)?.rules;
  return route.matrix.filter((x) => {
    const c = route.contacts.find(
      (c) => c.id === +x.d.recipient && c.d.person === recipient,
    );
    if (!c) return false;
    // Legacy jobs only stored a wait interval.
    if (!plan.stages) return true;
    return rules?.some(
      (r) =>
        r.id === x.id &&
        r.version === x.version &&
        r.contact === c.version &&
        (index !== undefined ||
          r.backup ===
            route.contacts.find((b) => b.id === +x.d.backup)?.version),
    );
  });
}
function channels(route, recipient, plan, index) {
  return currentRules(route, recipient, plan, index).filter(
    (x) =>
      ["Chat", "Email"].includes(x.d.channel) &&
      route.contacts.some(
        (c) => c.id === +x.d.recipient && c.d.channel === x.d.channel,
      ),
  );
}
export function queueChannels(job, route, now, plan) {
  if (job.kind !== "Critical" || restricted(job.ticket)) return;
  for (const x of channels(route, job.recipient, plan, job.attempts))
    exec(
      "insert or ignore into channel_jobs(job,attempt,channel,policy,version,state,next) values(?,?,?,?,?,'pending',?)",
      job.id,
      job.attempts + 1,
      x.d.channel,
      x.id,
      x.version,
      now,
    );
}
// Run inside the same transaction as the in-app alert. The local sink never contacts a network.
export function deliverChannels(now, targets) {
  for (const j of query(
    "select q.*,j.ticket,j.recipient,j.cid,j.ack,j.payload,j.attempts,j.state as portal,j.created,t.team,t.kind from channel_jobs q join jobs j on j.id=q.job join tickets t on t.id=j.ticket where q.state in ('pending','retry') and q.next<=? order by q.next limit 100",
    now,
  )) {
    let reason;
    if (j.ack) reason = "ack";
    else if (!["sent", "delivered"].includes(j.portal)) reason = j.portal;
    else if (j.attempt !== j.attempts) reason = "superseded";
    else if (restricted(j.ticket)) reason = "restricted";
    else if (!visible(person(j.recipient), j.ticket)) reason = "access";
    else if (
      !channels(
        targets({ id: j.ticket, team: j.team, kind: j.kind, cid: j.cid }, now),
        j.recipient,
        JSON.parse(j.payload),
        j.attempt - 1,
      ).some(
        (x) =>
          x.id === j.policy &&
          x.version === j.version &&
          x.d.channel === j.channel,
      )
    )
      reason = "route";
    let state = "cancelled";
    if (!reason) {
      const mode = channelMode(j.channel);
      state = mode === "failure" ? (j.tries < 2 ? "retry" : "failed") : mode;
      if (mode === "sink") {
        const payload = JSON.stringify({
          severity: "Critical",
          case: num(j.ticket),
          at: j.created,
          action: j.portal === "delivered" ? "VIEW" : "ACK",
          url: "/poc/cases/" + j.ticket + "#sla",
        });
        exec(
          "insert or ignore into channel_sink values(?,?,?,?,?)",
          j.job,
          j.attempt,
          j.channel,
          now,
          payload,
        );
      }
    }
    exec(
      "update channel_jobs set state=?,tries=tries+1,next=? where job=? and attempt=? and channel=?",
      state,
      now + 30000 * 2 ** j.tries,
      j.job,
      j.attempt,
      j.channel,
    );
    log("channel." + j.channel, j.job, j.cid, j.ticket, state, {
      attempt: j.attempt,
      reason,
    });
  }
}
