import { cap, get, exec, must, log, read } from "./security.js";
import { allowed, memberships } from "../store.js";
import { models } from "./model.js";

import { sender } from "./comms.js";
export function navigation(u, en = false) {
  const l = (a, b) => (en ? b : a),
    internal = !u.cid,
    can = (k) => allowed(u, k),
    has = (k) => cap(u, k),
    r = read(u);
  const full = !get("select 1 from limited where name=?", u.name),
    admin = internal && full && can("admin");
  const sections = [];
  function area(id, a, b) {
    const group = { id, label: l(a, b), items: [] };
    sections.push(group);
    return (id, sv, english, path, ok = false, icon = "grid") => {
      if (ok)
        group.items.push({
          id,
          label: l(sv, english),
          path,
          icon,
          area: group.id,
        });
    };
  }
  const ops = area("ops", "CDC-drift", "Operations");
  ops(
    "home",
    internal ? "Lägesbild" : "Översikt",
    "Overview",
    "/",
    can("kpi"),
    "home",
  );
  ops("cases", "Ärenden", "Cases", "/cases", r, "layers");
  if (internal) {
    ops("tasks", "Uppgifter", "Tasks", "/tasks", r && can("work"), "check");
    ops(
      "operations",
      "Major Incidents",
      "Major Incidents",
      "/operations",
      r,
      "alert",
    );
    ops("ioc", "IOC-arbetsyta", "IOC workspace", "/ioc", r, "graph");
    ops(
      "intel",
      "Hotbild",
      "Threat landscape",
      "/intel",
      r && can("ioc"),
      "shield",
    );
    ops(
      "intelligence",
      "TI och hunting",
      "TI and hunting",
      "/intelligence",
      r && (has("hunt") || has("connect")),
      "search",
    );
    ops(
      "detection",
      "Detection Engineering",
      "Detection Engineering",
      "/detection",
      r && has("detection"),
      "code",
    );
    ops(
      "playbook",
      "Playbooks",
      "Playbooks",
      "/registry/playbook",
      r && has("profile"),
      "book",
    );
    ops("inbox", "Meddelanden", "Messages", "/inbox", r, "mail");
    const c = area("customer", "Kundleverans", "Customer delivery");
    c(
      "portfolio",
      "Mina kunder",
      "My customers",
      "/portfolio",
      r &&
        (memberships(u).includes("SDM") ||
          admin ||
          get("select 1 from managers where person=? and tenant(cid)", u.name)),
      "users",
    );
    c("customers", "Kunder", "Customers", "/customers", r, "layers");
    c(
      "work",
      "Customer 360",
      "Customer 360",
      "/work",
      r && has("profile"),
      "grid",
    );
    c(
      "communications",
      "Kundkommunikation",
      "Customer communications",
      "/communications",
      !!sender(u),
      "mail",
    );
    c("services", "Tjänster", "Services", "/services", r, "shield");
    c(
      "agreement",
      "Tjänsteavtal",
      "Agreements",
      "/registry/agreement",
      r && has("profile"),
      "book",
    );
    c(
      "metrics",
      "SLA och OLA",
      "SLA and OLA",
      "/metrics",
      r && can("kpi"),
      "clock",
    );
    c("reports", "Rapporter", "Reports", "/reports", r && can("kpi"), "chart");
    c(
      "requests",
      "Auditunderlag",
      "Audit requests",
      "/requests",
      r && has("audit"),
      "check",
    );
    const i = area("internal", "Intern verksamhet", "Internal operations");
    i(
      "internal",
      "Ledningsöversikt",
      "Internal overview",
      "/internal",
      r,
      "grid",
    );
    i(
      "calendar",
      "Årshjul och kalender",
      "Annual plan and calendar",
      "/calendar",
      r,
      "clock",
    );
    i("soc", "SOC-schema", "SOC shifts", "/rota/soc", r, "clock");
    i("duty", "Jour och beredskap", "On-call", "/rota/duty", r, "shield");
    i(
      "skill",
      "Kompetensmatris",
      "Skills",
      "/registry/skill",
      r && has("schedule"),
      "users",
    );
    i(
      "time",
      "Tid och arbetsbelastning",
      "Time and workload",
      "/registry/time",
      r && has("time"),
      "clock",
    );
    i("capacity", "Kapacitetsplanering", "Capacity", "/capacity", r, "chart");
    const a = area("admin", "Administration", "Administration");
    a("admin", "Användare", "Users", "/admin", admin, "users");
    a(
      "baseRoles",
      "Grundroller",
      "Base roles",
      "/admin/roles",
      admin,
      "shield",
    );
    a("groups", "Grupper", "Groups", "/admin/groups", admin, "layers");
    a(
      "access",
      "Behörigheter",
      "Permissions",
      "/access",
      full && has("scope") && r,
      "shield",
    );
    a(
      "mailboxes",
      "Funktionsbrevlådor",
      "Mailboxes",
      "/mailboxes",
      admin,
      "mail",
    );
    a(
      "adapter",
      "Integrationer",
      "Integrations",
      "/integrations",
      has("connect") && r && has("profile"),
      "layers",
    );
    a("audit", "Auditlogg", "Audit log", "/audit", has("audit") && r, "book");
    a("settings", "Inställningar", "Settings", "/settings", admin, "settings");
  } else {
    ops(
      "calendar",
      "Bokade möten",
      "Scheduled meetings",
      "/calendar",
      r,
      "clock",
    );
    ops("services", "Tjänster", "Services", "/services", r, "shield");
    ops(
      "bulletin",
      "Hotinformation",
      "Threat reports",
      "/registry/bulletin",
      r && has("profile"),
      "alert",
    );
    ops(
      "reports",
      "Rapporter",
      "Reports",
      "/reports",
      r && can("kpi"),
      "chart",
    );
    ops("inbox", "Meddelanden", "Messages", "/inbox", r, "mail");
    ops(
      "work",
      "Min organisation",
      "My organisation",
      "/work",
      r && has("profile"),
      "users",
    );
    ops(
      "meetings",
      "Mötesjournal",
      "Meetings",
      "/meetings/" + u.cid,
      r,
      "book",
    );
    ops("ioc", "IOC-arbetsyta", "IOC workspace", "/ioc", r, "graph");
    ops(
      "operations",
      "Incidentstatus",
      "Incident updates",
      "/operations",
      r,
      "layers",
    );
    ops("metrics", "SLA", "SLA", "/metrics", r && can("kpi"), "clock");
    ops("detection", "Täckning", "Coverage", "/detection", r, "code");
    ops(
      "requests",
      "Auditunderlag",
      "Audit requests",
      "/requests",
      has("request") && r,
      "check",
    );
  }
  const menu = sections.filter((g) => g.items.length),
    items = menu.flatMap((g) => g.items);
  const prefs = get("select * from ui_preferences where name=?", u.name) || {
    theme: "system",
    density: "normal",
    landing: "",
    favorites: "[]",
  };
  const find = (id) => items.find((x) => x.id === id);
  const favorites = JSON.parse(prefs.favorites).map(find).filter(Boolean);
  const landing =
    find(prefs.landing) ||
    (internal && u.role !== "Admin" && has("manager") && find("internal")) ||
    (memberships(u).includes("SDM") && find("portfolio")) ||
    items[0];
  return {
    menu,
    items,
    prefs,
    favorites,
    landing,
    active: (page, kind) => {
      if (
        page === "capacity" &&
        typeof kind === "string" &&
        kind === "internal"
      )
        return find("internal");
      if (page === "integrations") return find("adapter");
      if (page === "message") return find("inbox");
      const m = models[kind];
      return (
        find(kind) ||
        find(
          {
            detail: "cases",
            new: "cases",
            indicator: "ioc",
            graph: "ioc",
            profile: internal ? "customers" : "work",
            meetings: internal ? "customers" : "meetings",
            registry: m?.section === "metrics" ? "metrics" : m?.section,
          }[page] || page,
        ) ||
        landing
      );
    },
  };
}
export function attachShell(router, { go }) {
  router.use((r, s, next) => {
    s.locals.nav = navigation(r.u, s.locals.en);
    next();
  });
  router.post("/account/ui", (r, s) => {
    const { items, prefs } = s.locals.nav,
      b = r.body;
    const theme = b.theme || prefs.theme,
      density = b.density || prefs.density,
      landing =
        b.landing ??
        (items.some((x) => x.id === prefs.landing) ? prefs.landing : "");
    const favorites = b.full
      ? Array.from(new Set([b.favorites || []].flat()))
      : s.locals.nav.favorites.map((x) => x.id);
    must(
      ["system", "light", "dark"].includes(theme) &&
        ["normal", "compact"].includes(density),
    );
    must(!landing || items.some((x) => x.id === landing), 403);
    must(
      favorites.every((k) => items.some((x) => x.id === k)),
      403,
    );
    exec(
      "insert or replace into ui_preferences values(?,?,?,?,?)",
      r.u.name,
      theme,
      density,
      landing,
      JSON.stringify(favorites),
    );
    log("preferences", r.u.name, r.u.cid);
    if (b.full) go(s, "/account#appearance");
    else s.json({ theme, density });
  });
}
