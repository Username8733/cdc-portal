import catalog from "./attack.json" with { type: "json" };
import {
  define,
  models,
  checks,
  records,
  active,
  parse,
  allowedRecord,
  listFor,
  save,
  onSaved,
} from "./model.js";
import {
  query,
  exec,
  get,
  must,
  cap,
  person,
  visible,
  covers,
  log,
  restricted,
  schema,
  read,
} from "./security.js";
import { transaction, allowed, record, alert, event, num } from "../store.js";
import { types, node, signal, observations } from "./graph.js";
import { approve } from "./major.js";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
const ti = (id, label, fields, options = {}) =>
  define(id, "intelligence", "hunt", label, fields, {
    view: "hunt",
    ...options,
  });
ti(
  "entity",
  "Relaterade objekt/Related objects",
  "type/Objekttyp/Object type/!" +
    types.join(",") +
    "|source/Källa/Source/!text|facts/Fakta/Facts/area|tlp/TLP/TLP/TLP:AMBER,TLP:AMBER+STRICT,TLP:RED,TLP:GREEN,TLP:CLEAR",
);
ti(
  "campaign",
  "Kampanjer/Campaigns",
  "code/Samordningskod/Coordination ID/!text|actor/Hotaktör/Threat actor/@entity|technique/ATT&CK/ATT&CK|ioc/Observation/Observation/number|assessment/Bedömning/Assessment/area|status/Läge/State/Active,Monitoring,Closed|next/Nästa steg/Next steps|tlp/TLP/TLP/TLP:AMBER,TLP:RED",
);
ti(
  "hunt",
  "Hunting/Hunting",
  "ioc/Observation/Observation/!number|hypothesis/Hypotes/Hypothesis/!area|scope/Omfattning/Scope/!text|system/Datakälla/Data source/@tool|provider/Anslutning/Connector/SIEM,EDR|start/Från UTC/From UTC/!datetime|end/Till UTC/Until UTC/!datetime|campaign/Kampanj/Campaign/@campaign|technique/ATT&CK/ATT&CK|result/Resultat/Results/area|evidence/Underlag/Evidence/area|follow/Uppföljning/Follow-up/area",
);
ti(
  "bulletin",
  "Hotrapporter/Threat reports",
  "audience/Målgrupp/Audience/!text|threat/Hotbild/Threat landscape/!area|relevance/Relevans/Relevance/!area|recommendation/Rekommendationer/Recommendations/!area|tlp/TLP/TLP/!TLP:AMBER,TLP:GREEN,TLP:CLEAR|approval/Beslut/Decision/Draft,Approved",
  { share: true, view: null },
);
define(
  "adapter",
  "intelligence",
  "connect",
  "Integrationsavtal/Integration policy",
  "provider/Leverantör/Provider/!MISP,OpenCTI,SIEM,EDR|mode/Läge/Mode/!Off,Fixture,Failure,Live|permit/Tillåtet jobb/Permitted job/!Lookup,Retrospective|intake/Larmintag (SIEM eller EDR)/Alert intake (SIEM or EDR)/No,Yes|until/Giltigt till/Valid until/!date",
  { view: "connect" },
);
define(
  "detection",
  "detection",
  "detection",
  "Detektionsregler/Detection rules",
  "code/Regel-ID/Rule ID/!text|purpose/Syfte/Purpose/!text|threat/Hot/Threat/!text|category/Kategori/Category|technique/ATT&CK/ATT&CK/!text|sources/Datakällor/Data sources/!text|requirements/Loggkrav/Log requirements|platform/Plattform/Platform/!text|instance/Instans/Instance/@tool|asset/Tillgång/Asset/@asset|url/Regellänk/Rule link/url|deployment/Driftsättning/Deployment/!Planned,Active,Disabled,NoTelemetry,Error,NA|limits/Begränsningar/Limitations|improvement/Förbättring/Improvement/@improvement|hunt/Hunting/Hunting/@hunt|campaign/Kampanj/Campaign/@campaign|finding/Fynd/Finding|approval/Beslut/Decision/Draft,Approved|until/Giltighet/Valid until/date",
  { view: "detection" },
);
define(
  "test",
  "detection",
  "detection",
  "Verifiering/Verification",
  "rule/Regel/Rule/!@detection|revision/Regelversion/Rule version/!number|tested/Testat/Test date/!date|method/Metod/Method/!text|result/Resultat/Outcome/!Pass,Fail,Unknown|evidence/Underlag/Evidence/!area|next/Omtest/Retest/!date|volume/Larmvolym/Alerts/number|fp/Falsklarm/False positives/number|period/Mätperiod/Period|recommendation/Rekommendation/Recommendation|approval/Beslut/Decision/Draft,Approved",
  { view: "detection" },
);
checks.bulletin = (x) => {
  if (x.published) approve(x);
};
checks.test = ({ cid, d, u }) => {
  const rule = records(cid, "detection").find((x) => x.id === +d.rule);
  must(
    rule &&
      rule.version === +d.revision &&
      d.next >= d.tested &&
      +(d.fp || 0) <= +(d.volume || 0),
  );
  if (d.approval === "Approved") must(cap(u, "approve"), 403);
};
for (const k of ["hunt", "campaign", "detection", "entity"])
  checks[k] = ({ u, cid, d, ticket }) => {
    if (k === "entity" || k === "hunt" || k === "campaign") must(ticket);
    if (d.technique)
      must(
        catalog.entries.some((x) => x.code === d.technique && !x.deprecated),
      );
    if (d.approval === "Approved") must(cap(u, "approve"), 403);
    if (d.ioc)
      must(
        get("select id from iocs where ticket=? and id=?", ticket, +d.ioc),
        404,
      );
  };
function ruleMatrix(u, cid) {
  const internal = !u.cid;
  const data = records(cid, "detection").filter((x) =>
    internal
      ? allowedRecord(u, x)
      : x.d.approval === "Approved" &&
        (!x.ticket || (visible(u, x.ticket) && !restricted(x.ticket))),
  );
  const tests = records(cid, "test");
  return data.map((r) => {
    const x = tests.find(
      (x) =>
        +x.d.rule === r.id &&
        +x.d.revision === r.version &&
        (internal
          ? allowedRecord(u, x)
          : x.d.approval === "Approved" &&
            (!x.ticket || (visible(u, x.ticket) && !restricted(x.ticket)))),
    );
    const status = !active(r.d)
      ? "Expired"
      : r.d.deployment !== "Active"
        ? r.d.deployment
        : !x || Date.parse(x.d.next) + 86400000 < Date.now()
          ? "Unknown"
          : x.d.result === "Pass" &&
              r.d.approval === "Approved" &&
              x.d.approval === "Approved"
            ? "Verified"
            : x.d.result === "Fail"
              ? "Gap"
              : "Unknown";
    return {
      code: r.d.code,
      technique: r.d.technique,
      platform: r.d.platform,
      status,
      next: x?.d.next,
      tested: x?.d.tested,
      recommendation: x?.d.recommendation,
      fp: x?.d.volume > 0 ? Math.round((100 * x.d.fp) / x.d.volume) + "%" : "–",
      period: x?.d.period,
      id: r.id,
      version: r.version,
    };
  });
}
function addEdges(x) {
  if (!x.ticket) return;
  const d = x.d,
    key = "r:" + x.id;
  const nodes = [
    "t:" + x.ticket,
    ...query("select target from edges where source=?", x.id).map(
      (a) => "r:" + a.target,
    ),
  ];
  if (d.ioc)
    nodes.push(
      "o:" + get("select object from sightings where ioc=?", +d.ioc).object,
    );
  for (const old of query(
    "select * from relations where src=? and automatic=1",
    key,
  )) {
    if (!nodes.includes(old.dst)) {
      exec(
        "insert or ignore into relation_versions values(?,?,?,?,?)",
        old.id,
        old.version,
        x.author,
        x.at,
        JSON.stringify(old),
      );
      exec("delete from relations where id=?", old.id);
    } else if (
      old.shared !== x.published ||
      old.tlp !== (d.tlp || "TLP:AMBER")
    ) {
      exec(
        "update relations set shared=?,tlp=?,last=?,version=version+1 where id=?",
        x.published,
        d.tlp || "TLP:AMBER",
        x.at,
        old.id,
      );
    }
  }
  for (const dst of nodes) {
    if (
      get(
        "select 1 from relations where src=? and dst=? and automatic=1",
        key,
        dst,
      )
    )
      continue;
    const id = randomUUID();
    exec(
      "insert into relations values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      id,
      key,
      dst,
      "confirmed",
      "out",
      "Portal",
      100,
      x.at,
      x.at,
      x.cid,
      x.ticket,
      d.tlp || "TLP:AMBER",
      x.published,
      1,
      x.author,
      x.at,
      1,
    );
    signal(dst, x.ticket, x.kind === "campaign" ? "campaign" : "relation", id);
  }
  signal(key, x.ticket, "relation");
}
export async function lookup(provider, mode, cid, value, range = {}) {
  if (mode === "Failure") throw Error("Fixture");
  if (mode === "Fixture")
    return {
      summary: {
        MISP: "Exercise · DNS cluster · EV-17",
        OpenCTI: "Orion · Campaign Borealis · T1071.004",
        SIEM: "Synthetic match · LOG-41",
        EDR: "Synthetic match · HOST-14",
      }[provider],
      matches: 1,
      fixture: true,
    };
  must(mode === "Live", 403);
  const cfg = JSON.parse(process.env.CDC_CONNECTORS || "{}")[cid]?.[provider];
  must(
    cfg &&
      cfg.enabled === true &&
      new URL(cfg.origin).origin === cfg.origin &&
      cfg.origin.startsWith("https://") &&
      cfg.secretFile.startsWith("/run/secrets/"),
    403,
  );
  must(
    /^\/run\/secrets\/[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(cfg.secretFile),
    403,
  );
  const token = fs.readFileSync(cfg.secretFile, "utf8").trim();
  const path =
    provider === "MISP"
      ? "/attributes/restSearch"
      : provider === "OpenCTI"
        ? "/graphql"
        : "/v1/jobs/indicator-match";
  const body =
    provider === "MISP"
      ? { value, returnFormat: "json", limit: 20 }
      : provider === "OpenCTI"
        ? {
            query:
              "query Q($v: String!) { indicators(search:$v,first:10){ edges{node{id name confidence}}}}",
            variables: { v: value },
          }
        : { value, from: range.start, to: range.end };
  const res = await fetch(cfg.origin + path, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(6000),
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      Authorization: (provider === "MISP" ? "" : "Bearer ") + token,
    },
    body: JSON.stringify(body),
  });
  must(res.ok);
  const data = await res.json();
  must(!data.errors);
  const hits =
    provider === "MISP"
      ? data.response?.Attribute
      : provider === "OpenCTI"
        ? data.data?.indicators?.edges
        : data.matches;
  must(Array.isArray(hits));
  const sources = hits.slice(0, 8).flatMap((x) => {
    const id = provider === "MISP" ? x.event_id : x.node?.id;
    if (!id || !/^[a-zA-Z0-9-]+$/.test(String(id))) return [];
    const path =
      provider === "MISP"
        ? "/events/view/"
        : provider === "OpenCTI"
          ? "/dashboard/observations/indicators/"
          : null;
    return path
      ? [
          {
            id: String(id),
            url: cfg.origin + path + id,
            confidence: x.node?.confidence,
          },
        ]
      : [];
  });
  return {
    sources,
    matches: hits.length,
    summary: hits
      .slice(0, 8)
      .map((x) =>
        String(x.node?.name || x.uuid || x.id || "match").slice(0, 100),
      )
      .join(", "),
    fixture: false,
  };
}
function authorise(u, i, provider) {
  must(
    i &&
      visible(u, i.ticket) &&
      cap(u, "hunt") &&
      !restricted(i.ticket) &&
      !["Revoked", "Falsklarm"].includes(i.verdict) &&
      (!i.expiry || i.expiry > Date.now()),
    403,
  );
  const policy = records(i.cid, "adapter").find(
    (x) => x.d.provider === provider,
  );
  must(
    policy &&
      active(policy.d) &&
      policy.d.mode !== "Off" &&
      policy.d.permit ===
        (["SIEM", "EDR"].includes(provider) ? "Retrospective" : "Lookup"),
    403,
  );
  if (policy.d.mode === "Live")
    must(
      i.tlp === "TLP:CLEAR" &&
        get("select tlp from classification where ticket=?", i.ticket)?.tlp ===
          "TLP:CLEAR",
      403,
    );
  return policy;
}
const sight = (id) =>
  get(
    "select i.*,s.tlp,s.object,s.expiry,t.cid from iocs i join sightings s on s.ioc=i.id join tickets t on t.id=i.ticket where i.id=?",
    id,
  );
let busy = false;
export async function processQueue(now = Date.now()) {
  if (busy) return;
  busy = true;
  try {
    const j = get(
      "select * from enrich_queue where status='pending' and next<=? order by next,id limit 1",
      now,
    );
    if (!j) return;
    try {
      const i = sight(j.ioc),
        u = person(j.actor);
      const cfg = authorise(u, i, j.provider);
      const h =
        j.hunt && parse(get("select * from records where id=?", j.hunt));
      if (j.hunt)
        must(
          allowedRecord(u, h) &&
            h.ticket === i.ticket &&
            +h.d.ioc === i.id &&
            h.d.provider === j.provider,
          403,
        );
      const data = await lookup(j.provider, cfg.d.mode, i.cid, i.value, h?.d);
      transaction(() => {
        must(
          authorise(person(j.actor), sight(j.ioc), j.provider).version ===
            cfg.version,
          403,
        );
        if (h)
          must(
            get("select version from records where id=?", h.id)?.version ===
              h.version,
            403,
          );
        exec(
          "insert into enrichment(ioc,provider,actor,at,expires,body) values(?,?,?,?,?,?)",
          i.id,
          j.provider,
          u.name,
          now,
          now + 3600000,
          JSON.stringify(data),
        );
        exec(
          "update enrich_queue set status='done',attempts=attempts+1 where id=?",
          j.id,
        );
        if (!h || data.matches)
          signal("o:" + i.object, i.ticket, h ? "hunt" : "enrichment");
        log("connector." + j.provider, j.id, i.cid, i.ticket, "ok", {
          matches: data.matches,
          actor: j.actor,
        });
      });
    } catch (e) {
      const status =
        e.status === 403 ? "blocked" : j.attempts >= 2 ? "failed" : "pending";
      exec(
        "update enrich_queue set status=?,attempts=attempts+1,next=? where id=?",
        status,
        now + 5000 * 2 ** j.attempts,
        j.id,
      );
      log("connector.failure", j.id, j.cid, j.ticket, status);
    }
  } finally {
    busy = false;
  }
}
export function attachTI(
  router,
  { ticket, scope, view, go, can, field, opened },
) {
  schema(
    "create table if not exists connector_checks(policy integer,version integer,at integer,actor text,status text);create table if not exists reviewed_matches(job integer primary key references enrich_queue,actor text,at integer,ticket integer references tickets,reason text)",
  );
  router.post("/probe/:id", async (r, s) => {
    const policy = parse(
      get("select * from records where id=? and kind='adapter'", +r.params.id),
    );
    must(
      cap(r.u, "connect") &&
        allowedRecord(r.u, policy) &&
        active(policy.d) &&
        policy.d.mode !== "Off",
      403,
    );
    const { cid, d, id, version } = policy;
    must(
      !get(
        "select 1 from connector_checks where policy=? and at>?",
        id,
        Date.now() - 10000,
      ),
      409,
    );
    let status = "Failed";
    try {
      await lookup(d.provider, d.mode, cid, "connectivity-check.example", {
        start: "2020-01-01T00:00",
        end: "2020-01-01T00:01",
      });
      status = d.mode === "Live" ? "OK" : "Fixture OK";
    } catch {}
    must(
      cap(person(r.u.name), "connect") &&
        allowedRecord(person(r.u.name), policy),
      403,
    );
    exec(
      "insert into connector_checks values(?,?,?,?,?)",
      id,
      version,
      Date.now(),
      r.u.name,
      status,
    );
    log("connector.probe", id, cid, null, status);
    go(s, "/intelligence?cid=" + cid);
  });
  router.post("/matches/:id", (r, s) => {
    can(r, "work");
    must(cap(r.u, "hunt"), 403);
    const j = get(
      "select * from enrich_queue where id=? and status='done' and hunt is not null",
      +r.params.id,
    );
    must(j, 404);
    const t = ticket(r, j.ticket),
      i = sight(j.ioc);
    const h = parse(get("select * from records where id=?", j.hunt));
    must(
      allowedRecord(r.u, h) && h.ticket === i.ticket && +h.d.ioc === i.id,
      404,
    );
    must(
      !restricted(t.id) &&
        !["Revoked", "Falsklarm"].includes(i.verdict) &&
        (!i.expiry || i.expiry > Date.now()),
      403,
    );
    const result = get(
      "select * from enrichment where ioc=? and provider=? and at>=? order by at limit 1",
      i.id,
      j.provider,
      j.at,
    );
    must(result && JSON.parse(result.body).matches > 0, 409);
    const reason = field(r.body.reason, 400);
    const id = transaction(() => {
      must(!get("select 1 from reviewed_matches where job=?", j.id), 409);
      let id = t.id;
      if (r.body.action === "create") {
        const now = Date.now(),
          c = get("select * from customers where cid=?", t.cid);
        id = exec(
          "insert into tickets(cid,title,description,kind,team,owner,priority,status,created,replyDue,due) values(?,?,?,'Incident','TI',?,'Medium','New',?,?,?)",
          t.cid,
          "Threat hunting · " + j.id,
          "Granskad träff / Reviewed match",
          r.u.name,
          now,
          now + c.response * 3600000,
          now + c.resolution * 3600000,
        ).lastInsertRowid;
        exec("insert into children(child,parent) values(?,?)", id, t.id);
        exec(
          "insert into classification values(?,?,?)",
          id,
          i.tlp,
          h.d.technique || "",
        );
        opened(id, r.u, { severity: "Medium" }, t.id);
        record(id, i.value, "Hunting", false);
      } else must(r.body.action === "link");
      exec(
        "insert into reviewed_matches values(?,?,?,?,?)",
        j.id,
        r.u.name,
        Date.now(),
        id,
        reason,
      );
      event(id, r.u.name, "Threat hunting · " + j.id + " · " + reason, 1);
      log("hunt.review", j.id, t.cid, id);
      return id;
    });
    go(s, "/cases/" + id);
  });
  schema(
    "create table if not exists enrich_queue(id integer primary key,ioc integer,provider text,actor text,at integer,status text,next integer,attempts integer default 0,hunt integer,cid text,ticket integer)",
  );
  onSaved.push(addEdges);
  setInterval(
    () => processQueue().catch(() => console.error("Connector queue paused")),
    1500,
  ).unref();
  router.get("/intelligence", (r, s) => {
    must(cap(r.u, "hunt") || cap(r.u, "connect"), 403);
    const cid = scope(r, r.query.cid || s.locals.customers[0].cid),
      q = String(r.query.q || "").toLowerCase();
    const items = catalog.entries
      .filter((x) => JSON.stringify(x).toLowerCase().includes(q))
      .slice(0, 100);
    const campaign =
      r.query.code && cap(r.u, "correlate")
        ? s.locals.customers.flatMap((c) =>
            listFor(r.u, c.cid, "campaign").filter(
              (x) => x.d.code === r.query.code,
            ),
          )
        : [];
    if (r.query.code) log("campaign.correlation", "", cid);
    const jobs = query(
      "select j.* from enrich_queue j join permitted t on t.id=j.ticket where j.cid=? order by j.id desc limit 60",
      cid,
    );
    for (const j of jobs) {
      const result = get(
        "select * from enrichment where ioc=? and provider=? and at>=? order by at limit 1",
        j.ioc,
        j.provider,
        j.at,
      );
      if (j.status === "done" && result) j.result = JSON.parse(result.body);
      j.reviewed = get("select 1 from reviewed_matches where job=?", j.id);
      j.object = sight(j.ioc).object;
    }
    const policies = cap(r.u, "connect")
      ? listFor(r.u, cid, "adapter").map((x) => ({
          ...x,
          probe: get(
            "select * from connector_checks where policy=? and version=? order by at desc limit 1",
            x.id,
            x.version,
          ),
        }))
      : [];
    view(s, "intelligence", {
      cid,
      policies,
      items,
      campaign,
      jobs,
      catalog,
      q,
      hunts: listFor(r.u, cid, "hunt"),
      groups: listFor(r.u, cid, "campaign"),
    });
  });
  router.post("/enrich/:id", (r, s) => {
    must(cap(r.u, "hunt"), 403);
    const i = sight(+r.params.id),
      provider = field(r.body.provider);
    authorise(r.u, i, provider);
    const hunt = +r.body.hunt || null;
    if (hunt) {
      const h = parse(get("select * from records where id=?", hunt));
      must(
        h?.kind === "hunt" &&
          h.d.provider === provider &&
          h.ticket === i.ticket &&
          +h.d.ioc === i.id &&
          allowedRecord(r.u, h),
        403,
      );
    } else must(["MISP", "OpenCTI"].includes(provider));
    const now = Date.now();
    must(
      !get(
        "select 1 from enrich_queue where ioc=? and provider=? and hunt is ? and (status='pending' or (status='done' and at>?))",
        i.id,
        provider,
        hunt,
        now - 3600000,
      ),
      409,
    );
    exec(
      "insert into enrich_queue(ioc,provider,actor,at,status,next,hunt,cid,ticket) values(?,?,?,?,'pending',?,?,?,?)",
      i.id,
      provider,
      r.u.name,
      now,
      now,
      hunt,
      i.cid,
      i.ticket,
    );
    log("connector.queue", i.id, i.cid, i.ticket);
    go(s, "/intelligence?cid=" + i.cid);
  });
  router.get("/detection", (r, s) => {
    must(r.u.cid || cap(r.u, "detection"), 403);
    const cid = scope(r, r.query.cid || s.locals.customers[0]?.cid);
    const rows = ruleMatrix(r.u, cid).filter((x) =>
      [x.platform, x.technique, x.code]
        .join(" ")
        .toLowerCase()
        .includes(String(r.query.q || "").toLowerCase()),
    );
    view(s, "detection", { rows, cid });
  });
}
