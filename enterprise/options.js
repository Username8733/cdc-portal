import {
  cap,
  read,
  covers,
  chain,
  visible,
  get,
  query,
  must,
  register,
  iterate,
} from "./security.js";
import { allowed, memberships, num } from "../store.js";
import { models, listFor } from "./model.js";
import { customers, sender } from "./comms.js";
import { editScope } from "./planning.js";

const fold = (v) =>
  String(v || "")
    .normalize("NFC")
    .toLowerCase();
function rank(term, ...fields) {
  const values = fields.map(fold);
  return values.includes(term)
    ? 0
    : values.some((v) => v.startsWith(term))
      ? 1
      : values.some((v) => v.includes(term))
        ? 2
        : 3;
}
function page(items, offset) {
  const rows = [];
  for (const item of items) {
    if (offset-- > 0) continue;
    if (rows.length === 10) return { rows, more: true };
    rows.push(item);
  }
  return { rows, more: false };
}
export function attachOptions(router) {
  register("match_person", (term, name, display, email) =>
    rank(term, name, display, email),
  );
  router.get("/api/options", (r, s) => {
    const u = r.u,
      q = r.query;
    must(read(u), 403);
    must(
      Object.values(q).every((v) => typeof v === "string" && v.length <= 256),
    );
    const { kind, model, field } = q,
      term = fold(q.term?.trim()),
      offset = Number(q.offset || 0);
    must(
      term && Number.isSafeInteger(offset) && offset >= 0 && offset <= 100000,
    );
    const cid = q.cid || u.cid || null,
      id = Number(q.ticket || 0);
    must(Number.isSafeInteger(id) && id >= 0);
    if (cid)
      must(
        covers(u, cid) && get("select 1 from organisations where cid=?", cid),
        404,
      );
    const t = id && get("select id,team,cid from permitted where id=?", id);
    if (id) must(t && t.cid === cid && visible(u, id), 404);
    if (cid) r.tenant = cid;
    if (id) r.ticketId = id;
    const scope = t ? chain(id).find((x) => x.id === id) : null;
    const mission =
      scope?.mission || t?.team || q.mission || q.team || undefined;
    const full = !u.cid && !get("select 1 from limited where name=?", u.name);
    const admin = full && allowed(u, "admin");
    const m = Object.hasOwn(models, model) && models[model];
    const f = m && m.fields.find((x) => x.key === field);
    const canEdit =
      m &&
      !u.cid &&
      cap(u, m.right) &&
      covers(u, cid) &&
      (["time", "skill", "shift"].includes(model) ||
        (cid && cap(u, "profile"))) &&
      (!m.view || cap(u, m.view) || m.self);
    s.set("Cache-Control", "private, no-store");
    const send = (items) => s.json(page(items, offset));
    const local = (rows) =>
      send(
        rows
          .map((o) => ({ ...o, score: rank(term, o.label, o.value, o.detail) }))
          .filter((o) => o.score < 3)
          .sort(
            (a, b) => a.score - b.score || a.label.localeCompare(b.label, "sv"),
          )
          .map(({ score, ...o }) => o),
      );
    if (kind === "audience" || kind === "customer") {
      if (kind === "audience") must(sender(u), 403);
      return local(
        (kind === "audience"
          ? customers(u)
          : query("select cid,name from organisations")
        )
          .filter((c) => covers(u, c.cid))
          .map((c) => ({ value: c.cid, label: c.name, detail: c.cid })),
      );
    }
    if (kind === "case") {
      must(cid, 400);
      return local(
        query(
          "select id,title from permitted where cid=? order by id",
          cid,
        ).map((x) => ({
          value: String(x.id),
          label: x.title,
          detail: num(x.id),
        })),
      );
    }
    if (kind === "record") {
      must(canEdit && f?.type.startsWith("@"), 403);
      return local(
        listFor(u, cid, f.type.slice(1))
          .filter((x) => x.id !== +q.exclude && (!x.ticket || x.ticket === id))
          .map((x) => ({
            value: String(x.id),
            label: x.title,
            detail: "#" + x.id,
          })),
      );
    }
    if (kind === "ioc") {
      must(canEdit && f?.key === "ioc" && id, 403);
      return local(
        query(
          "select id,value,type from listed_indicators where ticket=? and cid=?",
          id,
          cid,
        ).map((x) => ({
          value: String(x.id),
          label: x.value,
          detail: x.type + " · #" + x.id,
        })),
      );
    }
    // Policy is chosen by purpose. Never use a caller-supplied role or scope as authority.
    let eligible;
    switch (kind) {
      case "member":
        must(admin && cap(u, "scope"), 403);
        eligible = (p) =>
          p.cid === cid && p.name !== u.name && !allowed(p, "admin");
        break;
      case "subject":
        must(full && cap(u, "scope"), 403);
        eligible = () => true;
        break;
      case "manager":
        must(admin, 403);
        eligible = (p) => !p.cid && read(p) && covers(p, cid);
        break;
      case "recipient":
        must(cid && allowed(u, id ? "reply" : "create"), 403);
        eligible = (p) =>
          (!u.cid || p.cid === u.cid) &&
          (!p.cid || p.cid === cid) &&
          read(p) &&
          covers(p, cid, mission) &&
          (!id || visible(p, id));
        break;
      case "work":
      case "handover":
        must(id && allowed(u, "work") && !u.cid, 403);
        eligible = (p) =>
          !p.cid &&
          (kind !== "handover" || p.name !== u.name) &&
          allowed(p, "work") &&
          visible(p, id);
        break;
      case "acl":
      case "steward":
      case "readers":
        must(
          !u.cid && cap(u, "acl") && cid && (id || allowed(u, "create")),
          403,
        );
        eligible = (p) =>
          !p.cid &&
          read(p) &&
          covers(p, cid, mission) &&
          (kind !== "steward" || cap(p, "acl")) &&
          (!id ||
            chain(id).every(
              (x) => (x.id === id && kind !== "readers") || visible(p, x.id),
            ));
        break;
      case "activity":
        must(editScope(u, cid), 403);
        eligible = (p) =>
          !p.cid &&
          read(p) &&
          covers(p, cid, q.service || "*") &&
          (!id || visible(p, id));
        break;
      case "registry":
        must(canEdit && (field === "owner" || f?.type === "user"), 403);
        eligible = (p) =>
          (!p.cid || (field !== "owner" && p.cid === cid)) &&
          (model !== "major" ||
            !["commander", "deputy"].includes(field) ||
            cap(p, "command")) &&
          read(p) &&
          covers(p, cid) &&
          (!id || visible(p, id));
        break;
      case "staff":
        must(full, 403);
        eligible = (p) =>
          !p.cid &&
          read(p) &&
          covers(p, null) &&
          (field !== "approver" || cap(p, "schedule"));
        break;
      default:
        must(false);
    }
    function* results() {
      if (kind === "subject" && term.startsWith("@"))
        for (const x of query("select name from groups order by name"))
          if (rank(term, "@" + x.name) < 3)
            yield { value: "@" + x.name, label: "@" + x.name, roles: [x.name] };
      // Do not match on hidden mail addresses. Stop checking permissions after one page plus lookahead.
      for (const p of iterate(
        `with hits as materialized (
    select u.name,u.role,u.rules,u.cid,u.active,p.display,case when ? then p.email end email,
    match_person(?,u.name,p.display,case when ? then p.email end) score
    from users u left join people p on u.name=p.name
    where (u.active or ?) and (? or u.cid is null or u.cid=?) and (? is null or u.cid=?))
    select * from hits where score<3 order by score,name`,
        +admin,
        term,
        +admin,
        +(kind === "subject"),
        +(kind === "subject"),
        cid,
        u.cid,
        u.cid,
      )) {
        if (!eligible(p)) continue;
        yield {
          value: p.name,
          label: p.display || p.name,
          detail: p.email || "",
          account: p.cid ? "customer" : "staff",
          roles: memberships(p),
          inactive: !p.active,
        };
      }
    }
    return send(results());
  });
}
