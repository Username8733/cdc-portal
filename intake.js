import { covers, person, visible } from "./enterprise/security.js";
import {
  all,
  one,
  run,
  allowed,
  personal,
  teams,
  memberships,
  alert,
  indicator,
  record,
  internalUsers,
} from "./store.js";

export function directory(user, cid) {
  // A customer never receives a staff directory or accounts from another tenant.
  return all(
    `select u.name,u.active,u.role,u.rules,u.cid,p.display from users u
    left join people p on p.name=u.name where u.active and
    ((? and u.cid is null) or u.cid=?) order by u.cid,u.name`,
    +personal(user),
    cid,
  )
    .filter((u) => allowed(u, "read") && covers(u, cid))
    .map(({ name, display, cid }) => ({ name, display, cid }));
}

function values(raw, check, limit = 50) {
  const list = raw == null ? [] : [raw].flat();
  check(list.length <= limit && list.every((x) => typeof x === "string"));
  return [...new Set(list.map((x) => x.trim()).filter(Boolean))];
}
export function addresses(body, check) {
  check(typeof (body.external ?? "") === "string");
  const list = values(
    (body.external || "").toLowerCase().split(/[\s,;]+/),
    check,
  );
  check(
    list.every(
      (v) =>
        v.length <= 254 &&
        /^[a-z0-9._%+'-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,63}$/.test(v),
    ),
  );
  return list;
}
export function recipients(t, user) {
  return all(
    `select r.kind,r.value from recipients r join users u on u.name=r.author
    where r.ticket=? and (? or (u.cid=? and (r.kind<>'external' or r.author=?)))
    order by r.kind,r.value`,
    t.id,
    +personal(user),
    t.cid,
    user.name,
  );
}
export function addRecipients(t, user, body, check, firstAlert = null) {
  const pending = new Map(),
    staff = internalUsers();
  let added = 0;
  for (const [kind, items] of [
    ["group", values(body.group, check)],
    ["person", values(body.person, check)],
    ...(firstAlert === null
      ? []
      : [
          ["copy", values(body.copy, check)],
          ["external", addresses(body, check)],
        ]),
  ]) {
    for (const value of items) {
      if (kind === "group") check(teams.includes(value));
      else if (kind !== "external") {
        const p = person(value);
        check(
          p &&
            (p.cid === t.cid || (personal(user) && !p.cid)) &&
            visible(p, t.id),
          404,
        );
      }
      if (
        !run(
          "insert or ignore into recipients values(?,?,?,?)",
          t.id,
          kind,
          value,
          user.name,
        ).changes
      )
        continue;
      added++;
      if (kind === "group") {
        const members = staff.filter((u) => memberships(u).includes(value));
        for (const u of members.length
          ? members
          : staff.filter((u) => allowed(u, "admin")))
          pending.set(u.name, "Din grupp har taggats");
      } else if (kind !== "external")
        pending.set(
          value,
          kind === "copy" ? "Kopia av ärende" : "Du har taggats",
        );
    }
  }
  if (firstAlert === null) check(added > 0);
  for (const [name, reason] of pending) {
    if (!visible(person(name), t.id)) continue;
    // Coalesce a simultaneous queue alert and direct notification on creation.
    if (
      firstAlert !== null &&
      run(
        "update alerts set reason=? where person=? and ticket=? and id>?",
        reason,
        name,
        t.id,
        firstAlert,
      ).changes
    )
      continue;
    alert(name, t.id, reason);
  }
  return added;
}

export function candidates(text) {
  const found = new Map();
  for (let raw of text.split(/[\s<>()",;]+/)) {
    if (!/^h(?:tt|xx)ps?:\/\//i.test(raw))
      raw = raw.replace(/^[\w-]+=(?=.)/, "");
    raw = raw
      .replace(/[.!?]+$/, "")
      .replace(/^\[([^\]]+)\](?::\d+)?$/, "$1")
      .replace(/^(\d+(?:\.\d+){3}):\d+$/, "$1");
    const pair = indicator(raw);
    if (pair) found.set(pair[1], pair[0]);
  }
  return [...found].map(([value, type]) => ({ value, type }));
}
export function saveIndicators(id, user, body, text, check) {
  const excluded = new Set(values(body.exclude, check, 500));
  const items = new Map();
  for (const { value } of candidates(text))
    if (!excluded.has(value)) items.set(value, "Rapport");
  check(typeof (body.manual ?? "") === "string");
  for (const entry of values((body.manual || "").split(/[\s;]+/), check, 250)) {
    const pair = indicator(entry);
    check(pair);
    items.set(pair[1], "Manuell · " + user.name);
  }
  for (const [value, source] of items)
    check(record(id, value, source, !!user.cid && body.review === "yes"));
}
export function classify(id, b, tlps, check) {
  check(typeof (b.technique ?? "") === "string");
  const techniques = values(
    (b.technique || "").toUpperCase().split(/[\s,;]+/),
    check,
    20,
  );
  check(techniques.every((x) => /^T\d{4}(?:\.\d{3})?$/.test(x)));
  check(b.tlp === undefined || b.tlp === "" || tlps.includes(b.tlp));
  if (b.tlp || techniques.length)
    run(
      "insert into classification values(?,?,?)",
      id,
      b.tlp || "",
      techniques.join(", "),
    );
}
