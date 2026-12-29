import {
  query,
  get,
  person,
  exec,
  log,
  must,
  cap,
  caps,
  groupRights,
} from "./security.js";
import { allowed, memberships, rights, transaction } from "../store.js";

const members = (id) =>
  query("select name from access_members where gid=? order by name", id).map(
    (x) => x.name,
  );
const allGroups = () =>
  query("select * from access_groups order by title").map((g) => ({
    ...g,
    permissions: JSON.parse(g.permissions),
    members: members(g.id),
  }));
const matches = (q, s) =>
  String(s)
    .toLowerCase()
    .includes(String(q || "").toLowerCase());
const list = (v) => [...new Set([v || []].flat())];
const typeMatches = (type, x) => !type || (type === "staff" ? !x.cid : !!x.cid);

export function directory(r, users) {
  const f = r.query,
    groups = allGroups().filter((g) => !g.archived);
  for (const u of users) {
    u.teams = groups.filter(
      (g) => g.cid === u.cid && g.members.includes(u.name),
    );
    u.limited = !!get("select 1 from limited where name=?", u.name);
    u.scopes = u.cid
      ? [u.cid]
      : u.limited
        ? query("select cid,mission from scopes where name=?", u.name).map(
            (x) => x.cid + "/" + x.mission,
          )
        : ["*"];
  }
  const sort = ["name", "cid", "role", "active"].includes(f.sort)
    ? f.sort
    : "name";
  const found = users
    .filter(
      (u) =>
        matches(f.find, u.name) &&
        typeMatches(f.type, u) &&
        (!f.role || u.selected.includes(f.role)) &&
        (!f.gid || u.teams.some((g) => g.id === +f.gid)) &&
        (!f.scope || u.scopes.some((s) => matches(f.scope, s))) &&
        (!f.status || String(u.active) === f.status),
    )
    .sort(
      (a, b) =>
        (f.desc ? -1 : 1) *
        String(a[sort] ?? "").localeCompare(String(b[sort] ?? ""), "sv", {
          numeric: true,
        }),
    );
  const pages = Math.max(1, Math.ceil(found.length / 25));
  const page = Math.min(pages, Math.max(1, parseInt(f.p) || 1));
  const selected = users.find((u) => u.name === (f.selected || f.saved));
  const link = (opts) =>
    "?" + new URLSearchParams({ ...f, selected: "", saved: "", ...opts });
  return {
    f,
    groups,
    page,
    pages,
    link,
    selected,
    total: found.length,
    rows: found.slice((page - 1) * 25, page * 25),
    matrix: selected ? matrix(selected) : [],
    history:
      selected && cap(r.u, "audit")
        ? query(
            "select at,action,actor from ledger where object=? and ticket is null and action like 'users.%' order by at desc limit 10",
            selected.name,
          )
        : [],
  };
}
function matrix(u) {
  const roles = memberships(u);
  const personal = JSON.parse(u.rules);
  const grants = query(
    "select capability,grantValue from grants where name=?",
    u.name,
  );
  const teams = allGroups().filter(
    (g) => !g.archived && g.cid === u.cid && g.members.includes(u.name),
  );
  return [
    ...Object.keys(rights).map((k) => ({
      key: k,
      on: allowed(u, k),
      direct: personal[k],
      roles: roles.filter((n) =>
        JSON.parse(
          get("select grants from groups where name=?", n).grants,
        ).includes(k),
      ),
      teams: [],
    })),
    ...caps.map((k) => ({
      key: k,
      on: cap(u, k),
      direct: grants.find((g) => g.capability === k)?.grantValue,
      roles: roles.filter((n) => roleCapability(n, k)),
      teams: teams.filter((t) => t.permissions.includes(k)).map((t) => t.title),
    })),
  ];
}
import { roleCapability } from "./security.js";
export function attachGroups(router, { view, go, can, field }) {
  const manage = (u) =>
    cap(u, "scope") &&
    !u.cid &&
    !get("select 1 from limited where name=?", u.name);
  router.get("/admin/groups", (r, s) => {
    can(r, "admin");
    const f = r.query,
      users = query(
        "select name,cid,role,active,rules from users order by name",
      ).map((u) => ({ ...u, selected: memberships(u) }));
    const all = allGroups();
    const groups = query("select * from groups");
    const g = all.find((g) => g.id === +f.id);
    if (f.id) must(g, 404);
    const cid = g ? g.cid : f.cid || null;
    if (cid)
      must(
        s.locals.customers.some((c) => c.cid === cid),
        404,
      );
    const selected = users.find(
      (u) => u.name === f.member && g?.members.includes(u.name),
    );
    view(s, "groups", {
      f,
      groups,
      g,
      cid,
      users,
      groupRights,
      editable: manage(r.u),
      selected,
      matrix: selected ? matrix(selected) : [],
      items: all.filter(
        (x) =>
          typeMatches(f.type, x) &&
          matches(f.find, [x.title, x.cid, ...x.members].join(" ")) &&
          (!f.cid || x.cid === f.cid),
      ),
    });
  });
  router.post("/admin/groups", (r, s) => {
    can(r, "admin");
    must(manage(r.u), 403);
    const b = r.body,
      g = b.id ? get("select * from access_groups where id=?", +b.id) : null;
    if (b.id) must(g && !g.archived && g.version === +b.version, 409);
    const cid = b.cid || null;
    must(!g || g.cid === cid, 403);
    if (cid)
      must(
        s.locals.customers.some((c) => c.cid === cid),
        403,
      );
    const title = field(b.title, 90),
      perms = list(b.permission),
      names = list(b.member);
    must(
      perms.every((k) => groupRights(cid).includes(k)),
      403,
    );
    const prior = g ? members(g.id) : [];
    must(!prior.includes(r.u.name) && !names.includes(r.u.name), 403);
    for (const n of names) {
      const p = person(n);
      must(p?.active && p.cid === cid && !allowed(p, "admin"), 403);
    }
    const archive = +(b.archive === "yes");
    must(g || !archive);
    const id = transaction(() => {
      const data = JSON.stringify(perms);
      const id =
        g?.id ||
        exec(
          "insert into access_groups(title,cid,permissions,version) values(?,?,?,1)",
          title,
          cid,
          data,
        ).lastInsertRowid;
      if (g)
        exec(
          "update access_groups set title=?,permissions=?,version=version+1,archived=? where id=?",
          title,
          data,
          archive,
          id,
        );
      exec("delete from access_members where gid=?", id);
      for (const n of names)
        exec("insert into access_members values(?,?)", id, n);
      log(
        archive ? "group.archive" : g ? "group.edit" : "group.create",
        id,
        cid,
        null,
        "ok",
        { prior, names, permissions: perms, previous: g?.permissions },
      );
      return id;
    });
    go(s, "/admin/groups?id=" + id);
  });
}
