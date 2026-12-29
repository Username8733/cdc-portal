import { validLanguage, languages } from "./i18n.js";
import {
  all,
  one,
  run,
  transaction,
  password,
  verify,
  audit,
  priorities,
  statuses,
} from "./store.js";
export function settings() {
  const row = one("select value from settings where key='portal'");
  return row
    ? { language: "sv", ...JSON.parse(row.value) }
    : {
        language: "sv",
        label: "CDC",
        contact: "",
        response: 4,
        resolution: 48,
        requests: true,
        revision: 0,
      };
}
export function attachPreferences(
  router,
  { can, check, view, field, go, sessions },
) {
  router.get("/settings", (r, s) => {
    can(r, "admin");
    view(s, "settings", {
      saved: r.query.saved === "1",
      history: all("select * from settings_log order by id desc limit 25"),
    });
  });
  router.post("/settings", (r, s) => {
    can(r, "admin");
    const b = r.body,
      old = settings();
    check(old.revision === Number(b.revision), 409);
    const data = {
      language: b.language ?? old.language,
      label: field(b.label, 26),
      contact: field(b.contact || "", 180, 0),
      response: Number(b.response),
      resolution: Number(b.resolution),
      requests: b.requests === "yes",
      revision: old.revision + 1,
    };
    check(
      validLanguage(data.language) &&
        Number.isInteger(data.response) &&
        Number.isInteger(data.resolution) &&
        data.response >= 1 &&
        data.resolution >= data.response &&
        data.resolution <= 8760,
    );
    const labels = {
      language: "Standardspråk",
      label: "Portalnamn",
      contact: "Kontakt",
      response: "Svarstid",
      resolution: "Lösningstid",
      requests: "Mötesförfrågningar",
    };
    const display = (k, v) =>
      k === "language"
        ? languages[v]
        : typeof v === "boolean"
          ? v
            ? "På"
            : "Av"
          : v || "–";
    const changes = Object.keys(labels)
      .filter((k) => data[k] !== old[k])
      .map(
        (k) =>
          labels[k] + " · " + display(k, old[k]) + " → " + display(k, data[k]),
      )
      .join("\n");
    if (changes)
      transaction(() => {
        run(
          "insert into settings(key,value) values('portal',?) on conflict(key) do update set value=excluded.value",
          JSON.stringify(data),
        );
        run(
          "insert into settings_log(at,person,body) values(?,?,?)",
          Date.now(),
          r.u.name,
          changes,
        );
      });
    go(s, "/settings?saved=1");
  });
  router.post("/account/language", (r, s) => {
    const choice = r.body.language;
    check(choice === "default" || validLanguage(choice));
    const previous = s.locals.preferredLanguage;
    if (choice !== previous)
      transaction(() => {
        if (choice === "default")
          run("delete from user_language where name=?", r.u.name);
        else
          run(
            "insert into user_language(name,language) values(?,?) on conflict(name) do update set language=excluded.language",
            r.u.name,
            choice,
          );
        const label = (v) => languages[v] || "Portalens standard";
        audit(
          r.u.cid,
          r.u.name,
          "Språk · " + label(previous) + " → " + label(choice),
        );
      });
    go(s, "/account?saved=language#language");
  });
  router.get("/account", (r, s) =>
    view(s, "account", {
      saved: r.query.saved === "language" ? "language" : r.query.saved === "1",
      error: "",
    }),
  );
  router.post("/account", (r, s) => {
    const b = r.body,
      display = field(b.display, 100),
      phone = field(b.phone || "", 50, 0),
      email = field(b.email || "", 150, 0);
    check(!email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));
    const before = s.locals.profile;
    transaction(() => {
      run(
        "insert into people(name,display,email,phone) values(?,?,?,?) on conflict(name) do update set display=excluded.display,email=excluded.email,phone=excluded.phone",
        r.u.name,
        display,
        email,
        phone,
      );
      const changes = Object.entries({ display, email, phone })
        .filter(([k, v]) => v !== (before[k] || ""))
        .map(
          ([k, v]) =>
            ({ display: "Visningsnamn", phone: "Telefon", email: "E-post" })[
              k
            ] +
            " · " +
            (before[k] || "–") +
            " → " +
            (v || "–"),
        );
      if (changes.length)
        audit(r.u.cid, r.u.name, "Egen profil · " + changes.join("\n"));
    });
    go(s, "/account?saved=1");
  });
  router.post("/account/password", (r, s) => {
    const b = r.body;
    if (typeof b.current !== "string" || !verify(b.current.trim(), r.u.hash))
      return s.status(403).render("index", {
        page: "account",
        saved: false,
        error: "Nuvarande lösenord stämmer inte.",
      });
    if (
      typeof b.next !== "string" ||
      b.next.trim().length < 12 ||
      b.next.length > 200 ||
      b.next.trim() !== b.next ||
      b.next !== b.repeat ||
      b.next === b.current
    )
      return s.status(400).render("index", {
        page: "account",
        saved: false,
        error:
          "Ange samma nya lösenord två gånger med minst 12 tecken och utan inledande eller avslutande blanksteg.",
      });
    transaction(() => {
      run("update users set hash=? where name=?", password(b.next), r.u.name);
      audit(r.u.cid, r.u.name, "Eget lösenord ändrat");
    });
    for (const [id, v] of sessions)
      if (v.name === r.u.name) sessions.delete(id);
    s.clearCookie("cdc_poc", { path: "/poc" });
    go(s, "/?changed=1");
  });
}
export const columns = {
  id: "Ärende",
  cid: "Kund",
  status: "Status",
  priority: "Prioritet",
  severity: "Allvarlighetsgrad",
  sla: "SLA",
  owner: "Ansvar",
  due: "Lösningsfrist",
};
export function caseOrder(rows, q, language) {
  const sort =
    Object.hasOwn(columns, String(q.sort)) && typeof q.sort === "string"
      ? q.sort
      : "id";
  const dir =
    q.dir === "desc"
      ? "desc"
      : q.dir === "asc"
        ? "asc"
        : sort === "id"
          ? "desc"
          : "asc";
  const key = (t) =>
    ({
      status: Object.keys(statuses).indexOf(t.status),
      priority: Object.keys(priorities).indexOf(t.priority),
      severity: Object.keys(priorities).indexOf(t.severity),
      sla: [
        "Late",
        "At risk",
        "On time",
        "Paused",
        "Stopped",
        "Unknown",
      ].indexOf(t.sla),
      cid: t.cid,
      owner: t.team + " " + t.owner,
      id: t.id,
      due: t.due,
    })[sort];
  rows.sort((a, b) => {
    const x = key(a),
      y = key(b);
    return (
      (dir === "asc" ? 1 : -1) *
        (typeof x === "string"
          ? x.localeCompare(y, language, { numeric: true })
          : x - y) || b.id - a.id
    );
  });
  const url = (k) => {
    const query = new URLSearchParams();
    for (const f of [
      "cid",
      "days",
      "status",
      "team",
      "priority",
      "severity",
      "service",
      "risk",
      "segment",
      "onlyOpen",
      "mine",
      "search",
    ])
      if (typeof q[f] === "string" && q[f]) query.set(f, q[f]);
    query.set("sort", k);
    query.set("dir", sort === k && dir === "asc" ? "desc" : "asc");
    return "/poc/cases?" + query;
  };
  return { columns, sort, dir, url };
}
