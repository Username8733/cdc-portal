import {
  installTracking,
  cap,
  caps,
  person,
  visible,
  covers,
  setRed,
  query,
  get,
  exec,
  must,
  log,
  restricted,
  chain,
} from "./security.js";
import { transaction, priorities, internalUsers } from "../store.js";
import { models, modelRoutes } from "./model.js";
import { attachSLA, lock, notify, slaPanel } from "./sla.js";
import { attachCapacity } from "./capacity.js";
import { attachTI } from "./ti.js";
import { graphRoutes } from "./graph.js";
import { attachMajor } from "./major.js";
import { attach } from "./audit.js";
const tlps = [
  "TLP:RED",
  "TLP:AMBER+STRICT",
  "TLP:AMBER",
  "TLP:GREEN",
  "TLP:CLEAR",
];
const names = (s) =>
  String(s || "")
    .split(/[,\s]+/)
    .filter(Boolean);
export function opened(id, u, b, parent) {
  const t = get("select * from tickets where id=?", id);
  const mission = parent
    ? get("select mission from case_meta where ticket=?", parent).mission
    : u.cid
      ? t.team
      : b.mission || t.team;
  const severity = b.severity || "Medium";
  must(
    typeof mission === "string" &&
      mission.trim() &&
      mission.length <= 60 &&
      Object.hasOwn(priorities, severity),
  );
  must(covers(u, t.cid, mission), 403);
  exec(
    "insert into case_meta(ticket,mission,severity) values(?,?,?)",
    id,
    mission,
    severity,
  );
  if (b.tlp === "TLP:RED")
    setRed(id, u, [u.name, ...names(b.acl)], u.name, "Initial");
  lock(t, severity);
  if (severity === "Critical") notify(t, "Critical");
}
export function panel(t, u, l) {
  const meta = get("select * from case_meta where ticket=?", t.id);
  const acl = query("select * from red where ticket=?", t.id);
  return {
    eligible: cap(u, "acl")
      ? query("select name from users where active and cid is null").filter(
          (x) => {
            const p = person(x.name);
            return (
              covers(p, t.cid, meta?.mission || t.team) &&
              chain(t.id).every((y) => y.id === t.id || visible(p, y.id))
            );
          },
        )
      : [],
    workLabel: (k) => (l.en ? models[k].en : models[k].sv),
    ...slaPanel(t, u),
    meta,
    acl,
    tlps,
    canShare:
      cap(u, "acl") &&
      (!acl.length || acl.some((p) => p.name === u.name && p.steward)),
    secure: restricted(t.id),
  };
}
import { attachIntegrations } from "./integrations.js";
import { attachPlanning } from "./planning.js";
import { attachCommunications } from "./comms.js";
export function enterprise(router, helpers) {
  const { view, go, can, scope, ticket, field } = helpers;
  router.use((r, s, next) => {
    if (
      /^\/(work|audit|requests|access|operations|api|metrics|registry|capacity|intelligence)/i.test(
        r.path,
      )
    )
      can(r, "read");
    s.locals.L = (sv, en) => (s.locals.en ? en : sv);
    next();
  });
  attachPlanning(router, helpers);
  attachCommunications(router, helpers);
  attach(router, helpers);
  modelRoutes(router, helpers);
  attachSLA(router, helpers);
  attachMajor(router, helpers);
  graphRoutes(router, helpers);
  attachTI(router, { ...helpers, opened });
  attachCapacity(router, helpers);
  attachIntegrations(router, { ...helpers, opened });
  installTracking();
  router.get("/api/cases/:id", (r, s) => {
    const t = ticket(r, r.params.id);
    s.json({
      id: t.id,
      title: t.title,
      description: t.description,
      cid: t.cid,
      status: t.status,
      priority: t.priority,
      severity: get("select severity from case_meta where ticket=?", t.id)
        ?.severity,
    });
  });
  router.get("/access", (r, s) => {
    must(
      cap(r.u, "scope") && !get("select 1 from limited where name=?", r.u.name),
      403,
    );
    const subjects = [
      ...query("select name from users order by name").map((x) => x.name),
      ...query("select name from groups").map((x) => "@" + x.name),
    ];
    const target = r.query.name || subjects[0];
    must(subjects.includes(target));
    view(s, "access", {
      target,
      subjects,
      caps,
      grants: query("select * from grants where name=?", target),
      limited: get("select 1 from limited where name=?", target),
      scopes: query("select * from scopes where name=?", target),
    });
  });
  router.post("/access", (r, s) => {
    const b = r.body,
      n = field(b.name, 70);
    must(
      cap(r.u, "scope") &&
        !get("select 1 from limited where name=?", r.u.name) &&
        r.u.name !== n,
      403,
    );
    const group = n.startsWith("@");
    must(
      group ? get("select 1 from groups where name=?", n.slice(1)) : person(n),
    );
    transaction(() => {
      for (const k of caps) {
        if (!Object.hasOwn(b, k)) continue;
        must(["inherit", "0", "1"].includes(b[k]));
        const old = get(
          "select grantValue v from grants where name=? and capability=?",
          n,
          k,
        );
        if ((old ? String(old.v) : "inherit") === b[k]) continue;
        if (
          ["scope", "release", "audit", "acl", "publish", "broadcast"].includes(
            k,
          )
        )
          must(r.u.role === "Admin" && !group, 403);
        exec("delete from grants where name=? and capability=?", n, k);
        if (b[k] !== "inherit")
          exec("insert into grants values(?,?,?)", n, k, +b[k]);
      }
      if (!group && !person(n).cid && b.mode) {
        exec("delete from scopes where name=?", n);
        exec("delete from limited where name=?", n);
        if (b.mode !== "all") {
          exec("insert into limited values(?)", n);
          for (const line of String(b.scopeList || "")
            .split(/\r?\n/)
            .filter(Boolean)) {
            const [cid, mission] = line.trim().split(":");
            must(get("select 1 from customers where cid=?", cid));
            exec("insert into scopes values(?,?,?)", n, cid, mission || "*");
          }
        }
      }
      for (const x of query(
        "select ticket from red where name=? and steward=1",
        n,
      ))
        must(visible(person(n), x.ticket) && cap(person(n), "acl"), 409);
    });
    go(s, "/access?name=" + encodeURIComponent(n));
  });
  router.post("/security/:id", (r, s) => {
    const t = ticket(r, r.params.id),
      b = r.body,
      u = r.u;
    must(panel(t, u, s.locals).canShare, 403);
    const tlp = field(b.tlp);
    must(tlps.includes(tlp));
    const reason = field(b.reason, 400);
    transaction(() => {
      must(
        exec(
          "update case_meta set version=version+1 where ticket=? and version=?",
          t.id,
          +b.version,
        ).changes,
        409,
      );
      if (tlp === "TLP:RED")
        setRed(
          t.id,
          u,
          [
            ...names(b.acl),
            ...(!get("select 1 from red where ticket=?", t.id) ? [u.name] : []),
          ],
          field(b.owner),
          reason,
        );
      else exec("delete from red where ticket=?", t.id);
      exec(
        "insert into classification(ticket,tlp,technique) values(?,?,'') on conflict(ticket) do update set tlp=excluded.tlp",
        t.id,
        tlp,
      );
      log("classification", t.id, t.cid, t.id, "ok", { tlp, reason });
    });
    go(s, visible(u, t.id) ? "/cases/" + t.id : "/cases");
  });
}
