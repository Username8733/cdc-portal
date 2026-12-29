import {
  define,
  checks,
  records,
  active,
  listFor,
  allowedRecord,
  parse,
  save,
  models,
} from "./model.js";
import {
  get,
  query,
  exec,
  log,
  must,
  cap,
  visible,
  person,
  restricted,
  schema,
} from "./security.js";
import { transaction, alert, num } from "../store.js";
import { send } from "./exports.js";
const incident = (id, label, fields, options = {}) =>
  define(id, "operations", "command", label, fields, options);
incident(
  "major",
  "Incidentledning/Incident command",
  "commander/Incidentledare/Commander/!user|deputy/Ersättare/Deputy/!user|investigator/Utredning/Investigation/user|comms/Kommunikation/Communications/user|contact/Kundkontakt/Customer liaison/user|reason/Motivering och överlämning/Reason and handover/!area|impact/Affärspåverkan/Business impact/!area|scope/Omfattning/Scope|facts/Fakta/Facts/area|hypothesis/Hypotes/Hypothesis/area|asset/Tillgång/Asset/@asset|org/Verksamhet/Division/@org|next/Nästa uppdatering UTC/Next update UTC/datetime|state/Läge/State/Active,Monitoring,Closed",
);
incident(
  "timeline",
  "Tidslinje/Timeline",
  "occurred/Händelsetid UTC/Event UTC/!datetime|source/Källa/Source/!text|facts/Fakta/Facts/!area|correction/Korrigering/Correction/area",
);
incident(
  "decision",
  "Beslut/Decision",
  "basis/Underlag/Rationale/!area|person/Beslutsfattare/Decision maker/!user|decided/Tid UTC/Time UTC/!datetime|result/Resultat/Result/area",
);
incident(
  "action",
  "Åtgärder/Actions",
  "action/Åtgärd/Action/!text|mandate/Mandat/Mandate/@mandate|team/Team/Team/SOC,IRT,TI,SDM,Pentest|environment/Miljö/Environment/!text|state/Status/State/Planned,Blocked,Done,Verified|blocker/Hinder/Blocker|remaining/Återstår i minuter/Remaining minutes/number|deadline/Frist UTC/Deadline UTC/datetime|depends/Beroende/Depends on/@action|evidence/Verifiering/Verification/area|approval/Godkännande/Approval/@approval",
);
define(
  "approval",
  "operations",
  "approve",
  "Mandatbeslut/Authorisations",
  "target/Åtgärds-ID/Action ID/!number|revision/Version/Version/!number|decision/Beslut/Decision/!Approved,Rejected|basis/Underlag/Basis/!area",
);
incident(
  "update",
  "Kunduppdateringar/Customer updates",
  "audience/Målgrupp/Audience/!text|channel/Kanal/Channel/Portal|interval/Intervall minuter/Interval minutes/number|next/Nästa UTC/Next UTC/datetime|body/Status/Status/!area|approval/Beslut/Decision/Draft,Approved",
  { share: true },
);
incident(
  "report",
  "Slutrapport/Final report",
  "timeline/Tidslinje/Timeline/!area|impact/Påverkan/Impact/!area|result/Resultat/Outcome/!area|steps/Åtgärder/Actions/area|risk/Kvarstående risker/Residual risks/area|lessons/Lärdomar/Lessons learned/area|approval/Beslut/Decision/Draft,Approved",
  { share: true },
);
incident(
  "improvement",
  "Förbättringar/Improvements",
  "description/Beskrivning/Description/area|due/Frist/Due/date|report/Slutrapport/Final report/@report|detection/Detektion/Detection/@detection|status/Läge/State/Open,Done",
);
const major = (cid, id) => records(cid, "major").find((x) => x.ticket === id);
checks.major = ({ u, cid, ticket, d, id }) => {
  must(
    ticket &&
      get("select kind from tickets where id=?", ticket).kind === "Incident",
  );
  must(
    cap(person(d.commander), "command") &&
      cap(person(d.deputy), "command") &&
      d.commander !== d.deputy,
    403,
  );
  must(!major(cid, ticket) || major(cid, ticket).id === id, 409);
  for (const x of new Set(
    [d.commander, d.deputy, d.investigator, d.comms, d.contact].filter(Boolean),
  ))
    alert(x, ticket, "Major Incident");
};
for (const kind of [
  "timeline",
  "action",
  "decision",
  "approval",
  "report",
  "update",
])
  checks[kind] = ({ ticket, cid, d, u, existing, published }) => {
    must(ticket && major(cid, ticket), 409);
    if (kind === "approval") {
      const x = parse(get("select * from records where id=?", +d.target));
      must(
        !existing &&
          x?.kind === "action" &&
          x.ticket === ticket &&
          x.version === +d.revision &&
          x.author !== u.name,
        403,
      );
    }
    if (kind === "action" && ["Done", "Verified"].includes(d.state)) {
      const t = get("select * from tickets where id=?", ticket);
      const applicable = records(cid, "mandate").filter(
        (x) =>
          active(x.d) &&
          x.d.action === d.action &&
          (!x.d.service || x.d.service === t.team) &&
          (!x.d.environment || x.d.environment === d.environment) &&
          (!x.d.incident || x.d.incident === t.kind),
      );
      must(!applicable.some((x) => x.d.decision === "Forbidden"), 403);
      const m = applicable.find((x) => x.id === +d.mandate);
      if (!m || m.d.decision !== "Allowed" || applicable.length !== 1) {
        const a = records(cid, "approval").find((x) => x.id === +d.approval);
        must(
          existing &&
            existing.d.action === d.action &&
            existing.d.environment === d.environment &&
            a &&
            a.ticket === ticket &&
            a.d.decision === "Approved" &&
            +a.d.target === existing.id &&
            +a.d.revision === existing.version &&
            cap(person(a.author), "approve") &&
            applicable.every((x) => !x.d.approver || x.d.approver === a.author),
          403,
        );
      }
      if (d.state === "Verified") must(d.evidence);
    }
    if (published) approve({ ticket, d, u, cid });
  };
export function approve({ ticket, d, u, cid }) {
  must(d.approval === "Approved" && cap(u, "approve"), 403);
  if (ticket)
    for (const x of query("select name from users where active and cid=?", cid))
      alert(x.name, ticket, "Published · " + d.approval);
}
export function attachMajor(router, { view, go, scope, ticket }) {
  schema(
    "create table if not exists publication_ack(record integer references records,version integer,name text references users,at integer,primary key(record,version,name))",
  );
  router.get("/operations", (r, s) => {
    const cid = scope(r, r.query.cid || s.locals.customers[0]?.cid);
    must(cid, 404);
    const id = r.query.ticket ? ticket(r, r.query.ticket).id : null;
    const items = Object.values(models)
      .filter((m) => m.section === "operations" && (!r.u.cid || m.share))
      .flatMap((m) => listFor(r.u, cid, m.kind))
      .filter((o) => !id || id === o.ticket)
      .sort((a, b) => a.at - b.at);
    const incidents = listFor(r.u, cid, "major");
    view(s, "operations", { cid, items, incidents, id, models });
  });
  router.post("/acknowledge/:id", (r, s) => {
    const o = parse(get("select * from records where id=?", +r.params.id));
    must(
      r.u.cid &&
        o?.published &&
        allowedRecord(r.u, o) &&
        ["report", "update", "bulletin"].includes(o.kind),
      404,
    );
    exec(
      "insert or ignore into publication_ack values(?,?,?,?)",
      o.id,
      o.version,
      r.u.name,
      Date.now(),
    );
    log("delivery.ack", o.id, o.cid, o.ticket);
    go(s, "/operations");
  });
  router.get("/document/:id", (r, s) => {
    const o = parse(get("select * from records where id=?", +r.params.id));
    must(
      o &&
        allowedRecord(r.u, o) &&
        ["report", "update", "bulletin"].includes(o.kind) &&
        o.published &&
        cap(r.u, "export") &&
        (!o.ticket || !restricted(o.ticket)),
      404,
    );
    log("report.pdf", o.id, o.cid, o.ticket);
    send(
      s,
      o.title,
      models[o.kind].fields
        .filter((f) => o.d[f.key] && !f.type.startsWith("@"))
        .map((f) => [s.locals.en ? f.en : f.sv, o.d[f.key]]),
      "pdf",
      o.cid + " · v" + o.version,
    );
  });
}
