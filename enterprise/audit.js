import {
  cap,
  register,
  req,
  covers,
  visible,
  restricted,
  exec,
  get,
  query,
  log,
  must,
  person,
  hash,
} from "./security.js";
import { node, edgeAllowed } from "./graph.js";
import { send } from "./exports.js";
import { root, transaction } from "../store.js";
import fs from "node:fs";
// Do not reveal protected graph metadata through a second, less restrictive
// listing. Apply this predicate before LIMIT/OFFSET and before rendering CSV.
function objectVisible(action, object, cid, ticket) {
  const u = req()?.u;
  if (!u || (!cid && get("select 1 from limited where name=?", u.name)))
    return 0;
  // Older channel triggers did not record the parent ticket. Never expose
  // an unscoped job identifier in listings or exports.
  if (/^(channel_jobs|channel_sink)\./.test(action) && (!ticket || !cid))
    return 0;
  if (
    /^(signals|watch_items|watch_groups|watch_outbox|watch_routes|enrich_queue)\./.test(
      action,
    )
  )
    return 0;
  if (
    action === "watch" ||
    action === "graph.read" ||
    (action === "graph.export" && object.includes(":"))
  )
    return +!!node(u, object, cid);
  if (
    action === "graph.relation" ||
    action === "graph.export" ||
    action.startsWith("relations.")
  ) {
    const edge = get(
      "select * from relations where id=? and cid=? and ticket=?",
      object,
      cid,
      ticket,
    );
    return +!!edgeAllowed(u, edge);
  }
  if (action === "correlation") return +cap(u, "correlate");
  if (action.startsWith("observable.")) return +!!node(u, "i:" + object, cid);
  return 1;
}
function releasable(e) {
  // Reviewers select only case-level facts, never internal delivery, graph,
  // approval, credential or operational metadata.
  if (
    [
      "tickets.insert",
      "tickets.update",
      "classification.insert",
      "classification.update",
      "case_meta.insert",
      "case_meta.update",
    ].includes(e.action)
  )
    return true;
  if (!["read", "export"].includes(e.action) || e.result !== "200")
    return false;
  const route = JSON.parse(e.meta).route;
  return ["/api/cases/:id", "/cases/:id", "/cases/:id/:type/:file"].includes(
    route,
  );
}
function rows(u, cid, from, to, ticket) {
  return query(
    "select * from ledger where cid=? and at between ? and ? and (? is null or ticket=?) order by at desc limit 2000",
    cid,
    from,
    to,
    ticket,
    ticket,
  ).filter(
    (x) =>
      x.ticket &&
      releasable(x) &&
      visible(u, x.ticket) &&
      !restricted(x.ticket) &&
      x.result !== "denied" &&
      !["denied", "failure", "search"].includes(x.action),
  );
}
export function attach(router, { view, go, field, ticket }) {
  register("audit_object_visible", objectVisible);
  function expire() {
    exec(
      "update requests set package=null where package is not null and expires<=?",
      Date.now(),
    );
  }
  expire();
  setInterval(() => {
    try {
      expire();
    } catch {
      console.error("Audit retention unavailable");
    }
  }, 3600000).unref();
  router.get(["/audit", "/api/audit"], (r, s) => {
    must(cap(r.u, "audit"), 403);
    const cid = r.query.cid || null,
      q = String(r.query.q || "").slice(0, 100);
    const pageNo = Number(r.query.page || 0);
    must(Number.isSafeInteger(pageNo) && pageNo >= 0 && pageNo < 1000000);
    if (cid) must(typeof cid === "string" && covers(r.u, cid), 404);
    const format = r.query.format;
    if (format)
      must(cap(r.u, "export") && ["csv", "pdf"].includes(format), 403);
    const events = query(
      "select * from ledger where (ticket is null or can_view(ticket)) and (cid is null or tenant(cid)) and action not glob 'observables.*' and action not glob 'relation_versions.*' and action not glob 'sightings.*' and action not glob 'assertions.*' and action not glob 'watches.*' and action not glob 'watch_start.*' and action not glob 'delivered.*' and action not glob 'alert_events.*' and action not glob 'enrichment.*' and (? is null or cid=?) and instr(lower(action||actor||object||trace),lower(?)) and audit_object_visible(action,object,cid,ticket) order by at desc,id limit 200 offset ?",
      cid,
      cid,
      q,
      pageNo * 200,
    ).filter(
      (x) =>
        (x.cid
          ? covers(r.u, x.cid)
          : !get("select 1 from limited where name=?", r.u.name)) &&
        (!x.ticket || visible(r.u, x.ticket)),
    );
    log("audit.search", "", cid);
    if (format) {
      log("audit.export", "", cid, null, "ok", {
        format,
        count: events.length,
        pageNo,
      });
      return send(
        s,
        "CDC · Audit",
        [
          [
            "UTC",
            "Actor",
            "Tenant",
            "Case",
            "Action",
            "Object",
            "Result",
            "Event",
            "Trace",
          ],
          ...events.map((e) => [
            new Date(e.at).toISOString(),
            e.actor,
            e.cid,
            e.ticket,
            e.action,
            e.object,
            e.result,
            e.id,
            e.trace,
          ]),
        ],
        format,
        "Page " + (pageNo + 1),
      );
    }
    if (r.path.includes("api")) return s.json(events);
    const disk = fs.statfsSync(root);
    view(s, "audit", {
      events,
      q,
      space: Math.round((disk.bavail * disk.bsize) / 1048576),
      pageNo,
      cid,
    });
  });
  router.get("/requests", (r, s) => {
    const u = r.u;
    must(u.cid ? cap(u, "request") : cap(u, "audit"), 403);
    const requests = query(
      "select * from requests where (? is null or requester=?) order by id desc",
      u.cid,
      u.name,
    ).filter((x) => covers(u, x.cid) && (!x.ticket || visible(u, x.ticket)));
    const current = requests.find((x) => x.id === Number(r.query.id));
    const preview =
      !u.cid && current
        ? rows(
            u,
            current.cid,
            current.started,
            current.ended,
            current.ticket,
          ).filter((x) => visible(person(current.requester), x.ticket))
        : [];
    view(s, "audit", {
      requests,
      current,
      preview,
      preselect: r.query.ticket || "",
    });
  });
  router.post("/requests", (r, s) => {
    must(r.u.cid && cap(r.u, "request"), 403);
    const b = r.body,
      id = b.ticket ? ticket(r, b.ticket).id : null,
      start = Date.parse(b.start),
      end = Date.parse(b.end) + 86399999;
    must(
      Number.isFinite(start) && end >= start && end - start <= 366 * 86400000,
    );
    exec(
      "insert into requests(cid,requester,ticket,started,ended,purpose) values(?,?,?,?,?,?)",
      r.u.cid,
      r.u.name,
      id,
      start,
      end,
      field(b.purpose, 500),
    );
    go(s, "/requests");
  });
  router.post("/requests/:id", (r, s) => {
    must(cap(r.u, "audit") && cap(r.u, "release") && cap(r.u, "export"), 403);
    const x = get("select * from requests where id=?", Number(r.params.id));
    must(x && covers(r.u, x.cid) && (!x.ticket || visible(r.u, x.ticket)), 404);
    const target = person(x.requester),
      b = r.body;
    must(
      target?.cid === x.cid &&
        cap(target, "request") &&
        ["approved", "partial", "denied"].includes(b.status),
    );
    const selection = [b.include || []].flat();
    const data =
      b.status === "denied"
        ? []
        : rows(r.u, x.cid, x.started, x.ended, x.ticket)
            .filter(
              (e) => selection.includes(e.id) && visible(target, e.ticket),
            )
            .map((e) => [
              new Date(e.at).toISOString(),
              e.ticket,
              e.action,
              e.result,
            ]);
    must(data.length || b.status === "denied");
    const pkg = JSON.stringify(data);
    transaction(() => {
      must(
        exec(
          "update requests set status=?,reviewer=?,package=?,reason=?,expires=? where id=? and status='pending'",
          b.status,
          r.u.name,
          pkg,
          field(b.reason, 400),
          Date.now() + 7 * 86400000,
          x.id,
        ).changes,
        409,
      );
      log("audit.review", x.id, x.cid, x.ticket, b.status, {
        count: data.length,
        hash: hash(pkg),
      });
    });
    go(s, "/requests");
  });
  router.get("/requests/:id/:format", (r, s) => {
    const x = get("select * from requests where id=?", Number(r.params.id));
    must(
      x &&
        x.expires > Date.now() &&
        ["approved", "partial"].includes(x.status) &&
        covers(r.u, x.cid) &&
        ["csv", "pdf"].includes(r.params.format),
      404,
    );
    must(
      cap(person(x.requester), "request") &&
        cap(r.u, "export") &&
        (r.u.cid
          ? r.u.name === x.requester
          : cap(r.u, "audit") && cap(r.u, "release")),
      403,
    );
    const data = JSON.parse(x.package);
    must(
      data.every(
        ([, id]) =>
          visible(r.u, id) &&
          visible(person(x.requester), id) &&
          !restricted(id),
      ),
      403,
    );
    log("audit.delivery", x.id, x.cid, x.ticket, "ok", {
      format: r.params.format,
    });
    send(
      s,
      "CDC · Audit " + x.cid,
      [
        [
          x.cid,
          new Date(x.started).toISOString(),
          new Date(x.ended).toISOString(),
          x.status,
          x.reason,
        ],
        ["UTC", "Case", "Action", "Result"],
        ...data,
      ],
      r.params.format,
      "#" + x.id,
    );
  });
}
