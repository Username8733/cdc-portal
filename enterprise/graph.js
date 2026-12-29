import { channelMode } from "./channels.js";
import {
  register,
  req,
  schema,
  query,
  get,
  exec,
  must,
  cap,
  person,
  visible,
  covers,
  log,
  restricted,
  read,
} from "./security.js";
import { transaction, allowed, alert, num, indicator } from "../store.js";
import { models, parse, allowedRecord, listFor } from "./model.js";
import { randomUUID } from "node:crypto";
export const events = [
  "observation",
  "case",
  "relation",
  "assessment",
  "enrichment",
  "campaign",
  "hunt",
  "expiry",
  "revoked",
];
export const types = [
  "IPv4",
  "IPv6",
  "Domän",
  "URL",
  "SHA-256",
  "SHA-1",
  "MD5",
  "Email",
  "File",
  "Path",
  "Account",
  "Client",
  "Server",
  "Asset",
  "Malware",
  "Actor",
  "Campaign",
  "ATT&CK",
  "Detection",
  "Case",
  "Incident",
  "Hunt",
  "Observation",
];
export function initGraph() {
  schema(`create table if not exists observables(id text primary key,type text,value text unique);
 create table if not exists sightings(ioc integer primary key references iocs,object text references observables,first integer,last integer,confidence integer,expiry integer,tlp text,revision integer default 1);
 create index if not exists by_object on sightings(object);
 create table if not exists assertions(id integer primary key,ioc integer references iocs,at integer,actor text,source text,verdict text,confidence integer,expiry integer,note text,tlp text);
 create table if not exists relations(id text primary key,src text,dst text,kind text,direction text,source text,confidence integer,first integer,last integer,cid text references customers,ticket integer references tickets,tlp text,shared integer,automatic integer,author text,created integer,version integer);
 create index if not exists src on relations(src,cid);
 create index if not exists dst on relations(dst,cid);
 create table if not exists relation_versions(id text,version integer,actor text,at integer,data text,primary key(id,version));
 create table if not exists watches(node text,person text,cid text,audience text,kinds text,digest integer,primary key(node,person,cid,audience));
 create table if not exists signals(id integer primary key,node text,ticket integer,kind text,created integer,relation text,processed integer default 0);
 create table if not exists watch_start(node text,person text,cid text,audience text,after integer,primary key(node,person,cid,audience));
 create table if not exists alert_events(alert integer primary key references alerts,signal integer references signals);
 create index if not exists pending_signals on signals(processed,id);
 create table if not exists delivered(k text primary key);
 create table if not exists enrichment(id integer primary key,ioc integer,provider text,actor text,at integer,expires integer,body text);
 create temp trigger if not exists before_graph_update before update of shared,confidence,last,tlp on relations begin
 insert or ignore into relation_versions values(old.id,old.version,actor(),unixepoch()*1000,json_object('source',old.source,'first',old.first,'last',old.last,'tlp',old.tlp,'confidence',old.confidence));end;
 create temp trigger if not exists sight_new after insert on iocs begin
 insert or ignore into observables select uuid(),case when new.type='IP' then case when instr(new.value,':') then 'IPv6' else 'IPv4' end else new.type end,new.value;
 insert or ignore into sightings(ioc,object,first,last,tlp) select new.id,o.id,t.created,t.created,coalesce(nullif(c.tlp,''),'TLP:AMBER') from observables o,tickets t left join classification c on c.ticket=t.id where o.value=new.value and t.id=new.ticket;
 end;
 create temp trigger if not exists sight_edges after insert on sightings begin
 insert into relations select uuid(),'o:'||new.object,'i:'||new.ioc,'observed','out',i.source,0,new.first,new.last,t.cid,t.id,new.tlp,i.visible,1,actor(),new.first,1 from iocs i join tickets t on t.id=i.ticket where i.id=new.ioc;
 insert into relations select uuid(),'i:'||new.ioc,'t:'||i.ticket,'case','out',i.source,0,new.first,new.last,t.cid,t.id,new.tlp,i.visible,1,actor(),new.first,1 from iocs i join tickets t on t.id=i.ticket where i.id=new.ioc;
 insert into signals(node,ticket,kind,created) select 'o:'||new.object,ticket,'observation',new.first from iocs where id=new.ioc;
 insert into signals(node,ticket,kind,created) select 'o:'||new.object,ticket,'case',new.first from iocs where id=new.ioc;
 end;
 create temp trigger if not exists propagate_signal after insert on signals when new.node like 'o:%' and new.relation is null begin
 insert into signals(node,ticket,kind,created) select 'i:'||i.id,new.ticket,new.kind,new.created from sightings s join iocs i on s.ioc=i.id where s.object=substr(new.node,3) and i.ticket=new.ticket and exists(select 1 from watches w where w.node='i:'||i.id);
 end;
 create temp trigger if not exists review_ioc after update of visible,verdict on iocs begin
 update relations set shared=new.visible,version=version+1,confidence=coalesce((select confidence from sightings where ioc=new.id),0) where automatic=1 and (src='i:'||new.id or dst='i:'||new.id);
 insert into signals(node,ticket,kind,created) select 'o:'||object,new.ticket,'assessment',unixepoch()*1000 from sightings where ioc=new.id;
 end;
 insert or ignore into observables select uuid(),case when type='IP' then case when instr(value,':') then 'IPv6' else 'IPv4' end else type end,value from iocs;
 insert into sightings(ioc,object,first,last,tlp) select i.id,o.id,t.created,t.created,coalesce(nullif(c.tlp,''),'TLP:AMBER') from iocs i join observables o on o.value=i.value join tickets t on t.id=i.ticket left join classification c on c.ticket=t.id where not exists(select 1 from sightings s where s.ioc=i.id);`);
}
export function observations(u, id, cid) {
  return query(
    `select i.*,s.object,s.first,s.last,s.confidence,s.expiry,s.tlp,s.revision,t.cid,t.title,t.kind from sightings s join iocs i on i.id=s.ioc join tickets t on t.id=i.ticket where s.object=? and (? is null or t.cid=?) order by last desc`,
    id,
    cid,
    cid,
  ).filter(
    (x) =>
      visible(u, x.ticket) &&
      (!u.cid || x.visible) &&
      (!u.cid || x.tlp !== "TLP:RED"),
  );
}
export function node(u, key, cid) {
  if (typeof key !== "string" || !covers(u, cid) || !read(u)) return;
  const [k, v] = key.split(":");
  if (!v || key !== k + ":" + v) return;
  if (k === "o") {
    const o = get("select * from observables where id=?", v);
    if (o && observations(u, v, cid).length)
      return {
        id: key,
        label: o.value,
        type: o.type,
        url: "/poc/indicator/" + v + "?cid=" + cid,
      };
  }
  if (!/^[1-9]\d*$/.test(v)) return;
  if (k === "i") {
    const x = get("select object from sightings where ioc=?", +v);
    if (x && observations(u, x.object, cid).some((y) => y.id === +v))
      return {
        id: key,
        type: "Observation",
        label: "Observation " + v,
        url: "/poc/indicator/" + x.object + "?cid=" + cid + "#obs" + v,
      };
  }
  if (k === "t" && visible(u, +v)) {
    const t = get("select * from tickets where id=? and cid=?", +v, cid);
    if (t)
      return {
        id: key,
        type: t.kind === "Incident" ? "Incident" : "Case",
        label: num(+v) + " · " + t.title,
        url: "/poc/cases/" + v,
      };
  }
  if (k === "r") {
    const o = parse(get("select * from records where id=? and cid=?", +v, cid));
    if (allowedRecord(u, o))
      return {
        id: key,
        type:
          o.kind === "entity"
            ? o.d.type
            : {
                campaign: "Campaign",
                asset: "Asset",
                detection: "Detection",
                hunt: "Hunt",
                major: "Incident",
              }[o.kind] || o.kind,
        label: o.title,
        url: "/poc/registry/" + o.kind + "?cid=" + cid + "&id=" + v,
      };
  }
}
export function edgeAllowed(u, e) {
  return (
    e &&
    visible(u, e.ticket) &&
    (!u.cid || (e.shared && e.tlp !== "TLP:RED")) &&
    node(u, e.src, e.cid) &&
    node(u, e.dst, e.cid) &&
    (!u.cid || e.automatic || !restricted(e.ticket)) &&
    (e.tlp !== "TLP:RED" || e.automatic || e.author === u.name)
  );
}
export function signal(n, t, k, relation = null) {
  exec(
    "insert into signals(node,ticket,kind,created,relation) values(?,?,?,?,?)",
    n,
    t,
    k,
    Date.now(),
    relation,
  );
}
export function dispatch(now = Date.now()) {
  transaction(() => {
    for (const e of query(
      "select * from signals where processed=0 order by id limit 1000",
    )) {
      const t = get("select * from tickets where id=?", e.ticket);
      for (const w of query(
        "select * from watches where node=? and cid=? order by audience='personal' desc,person",
        e.node,
        t.cid,
      )) {
        if (
          (get(
            "select after from watch_start where node=? and person=? and cid=? and audience=?",
            w.node,
            w.person,
            w.cid,
            w.audience,
          )?.after || 0) >= e.id
        )
          continue;
        if (!w.kinds.split(",").includes(e.kind)) continue;
        const origin = person(w.person);
        if (!visible(origin, t.id) || !node(origin, e.node, t.cid)) continue;
        let who = [origin];
        if (w.audience !== "personal" && !cap(origin, "command")) continue;
        if (w.audience === "customer" && cap(origin, "command"))
          who = query("select * from users where cid=?", t.cid);
        if (w.audience.startsWith("team:") && cap(origin, "command"))
          who = query(
            "select u.* from memberships m join users u on u.name=m.name where m.role=?",
            w.audience.slice(5),
          );
        for (const u of who) {
          if (
            !visible(u, t.id) ||
            !node(u, e.node, t.cid) ||
            (e.relation &&
              !edgeAllowed(
                u,
                get("select * from relations where id=?", e.relation),
              ))
          )
            continue;
          if (
            u.cid &&
            (![
              "observation",
              "case",
              "assessment",
              "relation",
              "expiry",
              "revoked",
            ].includes(e.kind) ||
              !sharedEvent(e))
          )
            continue;
          recordNotification(u, e, t, w);
        }
      }
      exec("update signals set processed=1 where id=?", e.id);
    }
    deliverWatches(now);
  });
}
export function relation(u, b, t) {
  const old = b.id
    ? get("select * from relations where id=? and ticket=?", b.id, t.id)
    : null;
  if (b.id)
    must(
      old &&
        edgeAllowed(u, old) &&
        !old.automatic &&
        old.version === +b.version,
      409,
    );
  const src = old?.src || b.src,
    dst = old?.dst || b.dst;
  must(src !== dst && node(u, src, t.cid) && node(u, dst, t.cid), 404);
  const kind = b.kind,
    tlp = b.tlp || "TLP:AMBER",
    n = Date.now(),
    id = old?.id || randomUUID();
  must(
    ["confirmed", "possible", "co-observed"].includes(kind) &&
      ["out", "in", "both"].includes(b.direction) &&
      b.source?.trim() &&
      b.source.length <= 150 &&
      +b.confidence >= 0 &&
      +b.confidence <= 100,
  );
  must(
    [
      "TLP:RED",
      "TLP:AMBER+STRICT",
      "TLP:AMBER",
      "TLP:GREEN",
      "TLP:CLEAR",
    ].includes(tlp),
  );
  if (old && tlp === "TLP:RED") must(old.author === u.name, 403);
  const shared = +(b.publish === "yes");
  must(
    !shared ||
      (!restricted(t.id) && !["TLP:RED", "TLP:AMBER+STRICT"].includes(tlp)),
    403,
  );
  const first = b.first ? Date.parse(b.first + "Z") : old?.first || n,
    last = b.last ? Date.parse(b.last + "Z") : n;
  must(last >= first);
  exec(
    "insert or replace into relations values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    id,
    src,
    dst,
    kind,
    b.direction,
    b.source,
    +b.confidence,
    first,
    last,
    t.cid,
    t.id,
    tlp,
    shared,
    0,
    old?.author || u.name,
    old?.created || n,
    (old?.version || 0) + 1,
  );
  const result = get("select * from relations where id=?", id);
  exec(
    "insert into relation_versions values(?,?,?,?,?)",
    id,
    result.version,
    u.name,
    n,
    JSON.stringify(result),
  );
  for (const key of [src, dst])
    signal(
      key,
      t.id,
      [src, dst].some((x) =>
        ["Actor", "Campaign"].includes(node(u, x, t.cid)?.type),
      )
        ? "campaign"
        : "relation",
      id,
    );
  log("graph.relation", id, t.cid, t.id);
  return result;
}
function recordNotification(u, e, t, w) {
  if (
    get("select 1 from watch_items where person=? and signal=?", u.name, e.id)
  )
    return;
  const key = JSON.stringify([
    u.name,
    e.node,
    t.id,
    Math.floor(e.created / 86400000),
  ]);
  let id = w.digest
    ? get("select alert from watch_groups where k=?", key)?.alert
    : undefined;
  if (!id) {
    alert(u.name, t.id, w.digest ? "Indicator digest" : "Watch · " + e.kind);
    id = get("select last_insert_rowid() as id").id;
    exec("insert into alert_events values(?,?)", id, e.id);
    if (w.digest) exec("insert into watch_groups values(?,?)", key, id);
  }
  exec(
    "insert into watch_items values(?,?,?,?,?)",
    id,
    e.id,
    u.name,
    w.person,
    w.audience,
  );
  const route =
    w.audience === "personal" &&
    get(
      "select channel from watch_routes where node=? and person=? and cid=?",
      e.node,
      u.name,
      t.cid,
    );
  if (route && !restricted(t.id))
    exec(
      "insert or ignore into watch_outbox(alert,signal,channel,state,next) values(?,?,?,'pending',0)",
      id,
      e.id,
      route.channel,
    );
}
function itemVisible(u, e) {
  if (!u || !visible(u, e.ticket) || !node(u, e.node, e.cid)) return false;
  if (e.audience && e.audience !== "personal") {
    const subscriber = person(e.subscription);
    if (
      !cap(subscriber, "command") ||
      !visible(subscriber, e.ticket) ||
      !node(subscriber, e.node, e.cid)
    )
      return false;
    if (
      e.audience.startsWith("team:") &&
      !get(
        "select 1 from memberships where name=? and role=?",
        u.name,
        e.audience.slice(5),
      )
    )
      return false;
    if (e.audience === "customer" && u.cid !== e.cid) return false;
  }
  if (
    e.relation &&
    !edgeAllowed(u, get("select * from relations where id=?", e.relation))
  )
    return false;
  return !u.cid || sharedEvent(e);
}
function watchItems(u, id) {
  const events = query(
    "select s.*,t.cid,i.subscription,i.audience from watch_items i join signals s on s.id=i.signal join tickets t on t.id=s.ticket where i.alert=? and i.person=? order by s.id",
    id,
    u.name,
  );
  if (events.length) return events;
  return query(
    "select s.*,t.cid from alert_events a join signals s on s.id=a.signal join tickets t on t.id=s.ticket where a.alert=?",
    id,
  );
}
export function watchVisible(u, id) {
  if (!get("select 1 from alert_events where alert=?", id)) return true;
  return !!u && watchItems(u, id).some((e) => itemVisible(u, e));
}
export function watchSummary(u, id) {
  if (!get("select 1 from alert_events where alert=?", id)) return;
  const items = watchItems(u, id).filter((e) => itemVisible(u, e));
  if (!items.length) return;
  const first = items[0],
    n = node(u, first.node, first.cid);
  const kinds = {};
  for (const item of items) kinds[item.kind] = (kinds[item.kind] || 0) + 1;
  const route = get(
    "select channel,state,signal from watch_outbox where alert=?",
    id,
  );
  return {
    url: n.url,
    label: n.label,
    kinds,
    route: route && items.some((e) => e.id === route.signal) ? route : null,
  };
}
// Additional channels only acknowledge local receipt of an alert reference.
// They do not transmit the observable, case title or any message externally.
function deliverWatches(now) {
  for (const job of query(
    "select w.*,s.node,s.ticket,s.kind,t.cid,a.person from watch_outbox w join alerts a on a.id=w.alert join signals s on s.id=w.signal join tickets t on t.id=s.ticket where w.state in ('pending','retry') and w.next<=? order by w.next limit 100",
    now,
  )) {
    const u = person(job.person);
    const current = get(
      "select w.kinds from watches w join watch_routes r using(person,cid,node) join watch_start s using(person,cid,node,audience) where w.person=? and w.cid=? and w.node=? and w.audience='personal' and r.channel=? and s.after<?",
      job.person,
      job.cid,
      job.node,
      job.channel,
      job.signal,
    );
    let state = "cancelled";
    if (
      current?.kinds.split(",").includes(job.kind) &&
      !restricted(job.ticket) &&
      watchItems(u, job.alert).some(
        (e) => e.id === job.signal && itemVisible(u, e),
      )
    ) {
      const mode = channelMode(job.channel);
      state = mode === "failure" ? (job.tries < 2 ? "retry" : "failed") : mode;
    }
    exec(
      "update watch_outbox set state=?,tries=tries+1,next=?,delivered=? where alert=?",
      state,
      now + 30000 * 2 ** job.tries,
      state === "sink" ? now : null,
      job.alert,
    );
    log("watch." + job.channel, job.alert, job.cid, job.ticket, state);
  }
}
function sharedEvent(e) {
  if (e.relation) return true;
  if (e.node.startsWith("i:"))
    return !!get(
      "select 1 from iocs i join sightings s on s.ioc=i.id where i.id=? and i.ticket=? and i.visible and s.tlp<>'TLP:RED'",
      +e.node.slice(2),
      e.ticket,
    );
  return (
    e.node.startsWith("o:") &&
    !!get(
      "select 1 from sightings s join iocs i on i.id=s.ioc where s.object=? and i.ticket=? and i.visible and s.tlp<>'TLP:RED'",
      e.node.slice(2),
      e.ticket,
    )
  );
}
function describe(u, e) {
  const base = {
    id: e.id,
    source: e.src,
    target: e.dst,
    label: e.kind,
    provenance: u.cid ? "Portal" : e.source,
    confidence: e.confidence,
    first: e.first,
    last: e.last,
    direction: e.direction,
    tlp: e.tlp,
    automatic: e.automatic,
    ticket: e.ticket,
    cid: e.cid,
  };
  if (u.cid) return base;
  return {
    ...base,
    author: e.author,
    created: e.created,
    shared: e.shared,
    version: e.version,
    history: query(
      "select version,actor,at,data from relation_versions where id=? order by version desc limit 25",
      e.id,
    )
      .filter(
        (r) => JSON.parse(r.data).tlp !== "TLP:RED" || e.author === u.name,
      )
      .map((r) => {
        const x = JSON.parse(r.data);
        return [
          r.version,
          r.actor,
          new Date(r.at).toISOString(),
          x.kind,
          x.source,
          x.confidence,
          x.tlp,
        ].join(" · ");
      }),
  };
}
function page(u, key, cid, q) {
  const root = node(u, key, cid);
  must(root, 404);
  const nodes = new Map([[key, root]]),
    edges = [];
  let cursor = String(q.after || ""),
    more = false;
  let scan = cursor;
  outer: while (true) {
    const rows = query(
      "select * from relations where (src=? or dst=?) and cid=? and id>? order by id limit 101",
      key,
      key,
      cid,
      scan,
    );
    for (const e of rows) {
      scan = e.id;
      if (
        !edgeAllowed(u, e) ||
        (q.kind && q.kind !== e.kind) ||
        (q.confidence && +q.confidence > e.confidence) ||
        (q.start && Date.parse(q.start) > e.last) ||
        (q.end && Date.parse(q.end) + 86400000 <= e.first)
      )
        continue;
      const other = node(u, e.src === key ? e.dst : e.src, cid);
      const source = u.cid ? "Portal" : e.source;
      if (
        (q.type && q.type !== other.type) ||
        (q.source && !source.toLowerCase().includes(q.source.toLowerCase())) ||
        (q.search &&
          !other.label.toLowerCase().includes(q.search.toLowerCase()))
      )
        continue;
      if (edges.length === 40) {
        more = true;
        break outer;
      }
      cursor = e.id;
      nodes.set(other.id, other);
      edges.push(describe(u, e));
    }
    if (rows.length < 101) break;
  }
  return { nodes: [...nodes.values()], edges, next: more ? cursor : null };
}
export function graphRoutes(router, { ticket, view, go, can, scope, field }) {
  initGraph();
  // Request-bound lists only. Delivery checks each recipient independently.
  register("indicator_staff", () => +(!!req()?.u && !req().u.cid));
  schema(`create temp view listed_indicators as
    select i.*,s.object,s.tlp as sighting_tlp,t.cid,t.title
    from iocs i join sightings s on s.ioc=i.id join permitted t on t.id=i.ticket
    where indicator_staff() or (i.visible and s.tlp<>'TLP:RED')`);
  register("watch_visible", (id) => +!!watchVisible(req()?.u, id));
  schema(
    "create temp view permitted_alerts as select * from alerts where watch_visible(id)",
  );
  setInterval(() => {
    try {
      dispatch();
    } catch {
      console.error("Signals paused");
    }
  }, 10000).unref();
  function preferences(u, cid, keys) {
    return query(
      "select node,audience,kinds,digest,case when audience='personal' then (select channel from watch_routes r where r.node=w.node and r.person=w.person and r.cid=w.cid) end as channel from watches w where person=? and cid=? and node in (select value from json_each(?)) and (audience='personal' or ?) order by node,audience",
      u.name,
      cid,
      JSON.stringify(keys),
      +cap(u, "command"),
    );
  }
  function tenant(r) {
    can(r, "read");
    const cid = scope(r, r.u.cid || r.query.cid || r.body?.cid);
    must(cid && (!r.query.cid || cid === r.query.cid), 404);
    return cid;
  }
  router.get("/indicator/:id", (r, s) => {
    const cid = tenant(r),
      u = r.u,
      id = r.params.id;
    const o = get("select * from observables where id=?", id);
    const items = observations(u, id, cid);
    must(o && items.length, 404);
    const key = "o:" + id;
    const other =
      !u.cid && cap(u, "correlate") && r.query.cross === "yes"
        ? observations(u, id, null)
        : [];
    if (other.length) log("correlation", id, cid, items[0].ticket);
    for (const i of items) {
      log("observable.read", i.id, cid, i.ticket);
      i.notes = u.cid
        ? []
        : query("select * from assertions where ioc=? order by at desc", i.id);
      i.sources = u.cid
        ? []
        : query(
            "select * from enrichment where ioc=? order by at desc",
            i.id,
          ).map((x) => ({ ...x, body: JSON.parse(x.body) }));
    }
    const graph = page(u, key, cid, {});
    const choices = query(
      "select id from records where cid=? and kind in ('asset','entity','campaign','hunt','detection','major') order by id desc limit 200",
      cid,
    )
      .map((x) => node(u, "r:" + x.id, cid))
      .filter(Boolean);
    for (const i of items)
      for (const x of query(
        "select s.object from sightings s join iocs i on i.id=s.ioc where i.ticket=? and s.object<>? and (i.visible or ?)",
        i.ticket,
        id,
        +!u.cid,
      )) {
        const n = node(u, "o:" + x.object, cid);
        if (n && !choices.some((c) => c.id === n.id)) choices.push(n);
      }
    const watches = preferences(u, cid, [key]);
    view(s, "indicator", {
      related: choices.filter((n) => n.id.startsWith("o:")),
      o,
      items,
      other,
      graph,
      key,
      cid,
      events,
      watches,
      choices,
      types,
    });
  });
  router.post("/observe/:id", (r, s) => {
    can(r, "ioc");
    const b = r.body,
      u = r.u,
      id = +r.params.id,
      x = get(
        "select i.*,s.object,s.expiry,s.revision,s.tlp from iocs i join sightings s on s.ioc=i.id where i.id=?",
        id,
      );
    must(x, 404);
    const t = ticket(r, x.ticket);
    const verdict = field(b.verdict),
      confidence = +b.confidence,
      expiry = b.expiry ? Date.parse(b.expiry) : null;
    must(
      [
        "Observerad",
        "Bekräftad",
        "Falsklarm",
        "Revoked",
        "Conflicting",
      ].includes(verdict) &&
        confidence >= 0 &&
        confidence <= 100 &&
        (!b.expiry || expiry),
    );
    transaction(() => {
      must(
        exec(
          "update sightings set revision=revision+1,confidence=?,expiry=? where ioc=? and revision=?",
          confidence,
          expiry,
          id,
          +b.version,
        ).changes,
        409,
      );
      exec(
        "insert into assertions(ioc,at,actor,source,verdict,confidence,expiry,note,tlp) values(?,?,?,?,?,?,?,?,?)",
        id,
        Date.now(),
        u.name,
        field(b.source),
        verdict,
        confidence,
        expiry,
        field(b.note, 4000),
        x.tlp,
      );
      exec("update iocs set verdict=? where id=?", verdict, id);
      if (verdict === "Revoked") signal("o:" + x.object, t.id, "revoked");
      if (expiry !== x.expiry) signal("o:" + x.object, t.id, "expiry");
      log("observable.assess", id, t.cid, t.id, "ok", { confidence, verdict });
    });
    go(s, "/indicator/" + x.object + "?cid=" + t.cid);
  });
  router.post("/watch", (r, s) => {
    const cid = tenant(r),
      u = r.u,
      b = r.body,
      key = field(b.node, 80),
      audience = b.audience || "personal";
    must(node(u, key, cid), 404);
    must(
      audience === "personal" ||
        (cap(u, "command") &&
          /^(customer|team:(SOC|IRT|SDM|TI|Pentest))$/.test(audience)),
      403,
    );
    const kinds = [b.kinds || []].flat();
    must(kinds.every((x) => events.includes(x)));
    const channel = b.channel || "Portal";
    must(
      channel === "Portal" ||
        (audience === "personal" && ["Email", "Chat"].includes(channel)),
      403,
    );
    transaction(() => {
      if (audience === "personal") {
        exec(
          "delete from watch_routes where person=? and cid=? and node=?",
          u.name,
          cid,
          key,
        );
        if (kinds.length && channel !== "Portal")
          exec(
            "insert into watch_routes values(?,?,?,?)",
            u.name,
            cid,
            key,
            channel,
          );
      }
      if (kinds.length)
        exec(
          "insert or replace into watches values(?,?,?,?,?,?)",
          key,
          u.name,
          cid,
          audience,
          kinds.join(","),
          +(b.digest === "yes"),
        );
      else
        exec(
          "delete from watches where node=? and person=? and cid=? and audience=?",
          key,
          u.name,
          cid,
          audience,
        );
      exec(
        "insert or replace into watch_start select ?,?,?,?,coalesce(max(id),0) from signals",
        key,
        u.name,
        cid,
        audience,
      );
      log("watch", key, cid, null, "ok", {
        channel,
        audience,
        active: !!kinds.length,
      });
    });
    // Node URLs already include the portal mount path.
    s.redirect(303, node(u, key, cid).url);
  });
  router.post("/relation", (r, s) => {
    can(r, "ioc");
    const t = ticket(r, r.body.ticket);
    const e = transaction(() => relation(r.u, r.body, t));
    go(s, "/graph?cid=" + t.cid + "&node=" + e.src);
  });
  router.post("/graph/export", (r, s) => {
    const cid = tenant(r),
      u = r.u;
    must(cap(u, "export"), 403);
    let ids;
    try {
      ids = JSON.parse(field(r.body.ids, 60000));
    } catch {
      must(false);
    }
    must(
      Array.isArray(ids) &&
        ids.length <= 1200 &&
        ids.every(
          (id) => typeof id === "string" && id.length > 0 && id.length < 100,
        ),
    );
    const nodes = new Map(),
      edges = [];
    for (const id of new Set(ids)) {
      const e = get("select * from relations where cid=? and id=?", cid, id);
      must(edgeAllowed(u, e), 404);
      for (const n of [e.src, e.dst]) nodes.set(n, node(u, n, cid));
      edges.push(describe(u, e));
    }
    for (const edge of edges) log("graph.export", edge.id, cid, edge.ticket);
    s.attachment("cdc-graph.json").json({ nodes: [...nodes.values()], edges });
  });
  router.get(["/graph", "/api/graph", "/graph/export"], (r, s) => {
    const cid = tenant(r),
      key = field(r.query.node, 90),
      current = node(r.u, key, cid);
    must(current, 404);
    if (r.path === "/graph")
      return view(s, "graph", {
        key,
        cid,
        types,
        current,
        events,
        watches: preferences(r.u, cid, [key]),
      });
    if (r.path.includes("export")) must(cap(r.u, "export"), 403);
    for (const name of [
      "kind",
      "type",
      "source",
      "search",
      "after",
      "confidence",
      "start",
      "end",
    ]) {
      const value = r.query[name];
      if (!value) continue;
      must(typeof value === "string" && value.length <= 512);
      if (name === "start" || name === "end")
        must(
          /^\d{4}-\d{2}-\d{2}$/.test(value) &&
            Number.isFinite(Date.parse(value)) &&
            new Date(value).toISOString().slice(0, 10) === value,
        );
      if (name === "confidence")
        must(Number.isFinite(+value) && +value >= 0 && +value <= 100);
    }
    if (r.query.start && r.query.end) must(r.query.start <= r.query.end);
    const data = page(r.u, key, cid, r.query);
    if (r.path.includes("export")) {
      s.attachment("cdc-graph.json");
    }
    const exporting = r.path.includes("export");
    if (!exporting)
      data.preferences = preferences(
        r.u,
        cid,
        data.nodes.map((n) => n.id),
      );
    const tickets = new Set(data.edges.map((e) => e.ticket));
    if (!tickets.size) tickets.add(null);
    for (const t of tickets)
      log(exporting ? "graph.export" : "graph.read", key, cid, t);
    s.json(data);
  });
}
