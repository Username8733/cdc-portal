import { forecast, timeSummary } from "./forecast.js";
import {
  actual,
  coverage,
  attachRota,
  local,
  utc,
  instant,
  policy,
  plus,
  holiday,
} from "./rota.js";
import {
  define,
  checks,
  records,
  active,
  listFor,
  parse,
  save,
  allowedRecord,
} from "./model.js";
import {
  get,
  query,
  exec,
  must,
  cap,
  person,
  visible,
  covers,
  log,
  read,
} from "./security.js";
import { transaction, teams } from "../store.js";
import { send } from "./exports.js";
const team = "team/Team/Team/!SOC,IRT,TI,SDM,Pentest,RedTeam";
const personField = "|person/Medarbetare/Staff member/!user";
define(
  "shift",
  "capacity",
  "schedule",
  "Skift och jour/Shifts and on-call",
  team +
    personField +
    "|role/Pass/Shift/!Day,Evening,Night,Primary,Secondary,Absence|start/Start UTC/Start UTC/!datetime|end/Slut UTC/End UTC/!datetime|zone/Tidszon/Time zone/!zone|status/Status/Status/!Draft,Approved,Cancelled|availability/Tillgänglighet/Availability/Available,Unavailable|substitute/Ersättare/Substitute/user|handover/Överlämning/Handover/area|skill/Krav/Required skill|leader/Skiftledare/Shift lead/user|contact/Kontaktväg/Contact|reqCount/Minsta antal/Required staff/number|repeat/Antal veckor/Week count/number",
  { view: "schedule", self: true },
);
define(
  "skill",
  "capacity",
  "schedule",
  "Kompetenser/Skills",
  team +
    personField +
    "|area/Område/Skill/!text|level/Nivå/Level/!Basic,Independent,Advanced,Expert|definition/Definition/Definition|verified/Senast verifierad/Verified/date|verifiedBy/Verifierare/Verified by/user|certificate/Certifiering/Certificate|until/Giltighet/Valid until/date|training/Utvecklingsbehov/Training|role/Expertis/Speciality/Primary,Secondary",
  { view: "schedule" },
);
define(
  "time",
  "capacity",
  "time",
  "Tidsredovisning/Time entries",
  team +
    personField +
    "|day/Datum/Date/!date|minutes/Minuter/Minutes/!number|billable/Debiterbar/Billable/!Yes,No|service/Tjänst/Service|correction/Rättelse/Correction|state/Status/Status/Submitted,Approved",
  { view: "manager", self: true },
);
define(
  "delivery",
  "capacity",
  "manager",
  "Leveransöversikt/Delivery summary",
  "period/Period/Period/!text|hours/Timmar/Hours/!number|service/Tjänst/Service|summary/Sammanfattning/Summary/!area",
  { share: true },
);
const ms = (v) => Date.parse(v + "Z");
checks.time = ({ d, u, existing }) => {
  must(
    (cap(u, "manager") ||
      (d.person === u.name &&
        d.state !== "Approved" &&
        existing?.d.state !== "Approved")) &&
      d.minutes <= 1440 &&
      +d.minutes > 0 &&
      (!existing || d.correction),
    403,
  );
};
checks.shift = ({ cid, u, d, id }) => {
  must(
    !person(d.person).cid &&
      (!d.substitute || !person(d.substitute).cid) &&
      (!d.repeat || (Number.isInteger(+d.repeat) && d.repeat <= 52)),
  );
  if (id)
    must(
      !get("select 1 from overrides where shift=? and cancelled=0", id),
      409,
    );
  if (
    d.status === "Approved" &&
    d.role !== "Absence" &&
    d.availability !== "Unavailable"
  ) {
    must(
      !get(
        "select 1 from overrides where cancelled=0 and person=? and start<? and end>?",
        d.substitute || d.person,
        ms(d.end),
        ms(d.start),
      ),
      409,
    );

    must(
      !records(cid, "shift").some(
        (o) =>
          o.id !== id &&
          o.d.status === "Approved" &&
          o.d.role !== "Absence" &&
          o.d.availability !== "Unavailable" &&
          (o.d.substitute || o.d.person) === (d.substitute || d.person) &&
          d.start < o.d.end &&
          o.d.start < d.end,
      ),
      409,
    );
  }
};
checks.skill = ({ d }) => must(!person(d.person).cid);
export function attachCapacity(router, helpers) {
  const { view, scope, go, can } = helpers;
  attachRota(router, helpers);
  router.get(["/capacity", "/internal"], (r, s) => {
    const u = r.u;
    must(!u.cid && read(u), 403);
    const cid = scope(r, r.query.cid || null);
    const manager = cap(u, "manager"),
      plan = cap(u, "schedule"),
      sdm = get("select 1 from managers where person=? and cid=?", u.name, cid);
    const startDate = r.query.start || local(Date.now()).slice(0, 10);
    must(
      typeof startDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(startDate),
    );
    const start = instant(startDate + "T00:00");
    const days = [1, 7, 31].includes(+r.query.days) ? +r.query.days : 7,
      end = instant(plus(startDate, days) + "T00:00");
    must(Number.isFinite(start));
    const filter = (d) =>
      (!r.query.team || d.team === r.query.team) &&
      (!r.query.person || (d.substitute || d.person) === r.query.person) &&
      (!r.query.role || d.role === r.query.role);
    const rota = actual(start, end)
      .map((x) => ({
        ...x,
        plannedEnd: x.d.end,
        d: { ...x.d, start: utc(x.a), end: utc(x.b) },
      }))
      .filter(
        (o) =>
          covers(u, cid, o.d.team) &&
          filter(o.d) &&
          ms(o.d.start) < end &&
          ms(o.d.end) > start,
      );
    const shifts = rota
      .filter((x) => x.who)
      .filter(
        ({ d }) =>
          plan ||
          manager ||
          [d.person, d.substitute].includes(u.name) ||
          (["Primary", "Secondary"].includes(d.role) &&
            ms(d.start) <= Date.now() &&
            ms(d.end) > Date.now()),
      )
      .sort((a, b) => a.d.start.localeCompare(b.d.start));
    const qualifications =
      plan || manager
        ? listFor(u, null, "skill").filter(
            (o) =>
              !o.ticket &&
              covers(u, cid, o.d.team) &&
              (!r.query.team || o.d.team === r.query.team) &&
              read(person(o.d.person)),
          )
        : [];
    const skills = qualifications.filter(
      (o) =>
        active(o.d) &&
        (!r.query.person || r.query.person === o.d.person) &&
        (!r.query.q ||
          o.d.area.toLowerCase().includes(String(r.query.q).toLowerCase())),
    );
    const times = query(
      "select * from records where kind='time' and (? is null or cid=?)",
      cid,
      cid,
    )
      .map(parse)
      .filter(
        (o) =>
          filter(o.d) &&
          (!r.query.service || r.query.service === o.d.service) &&
          (!o.ticket || visible(u, o.ticket)) &&
          covers(u, o.cid, o.d.service || "*") &&
          (manager ||
            (sdm && o.d.state === "Approved") ||
            o.d.person === u.name),
      );
    const selected = times.filter(
      (o) => o.d.day >= startDate && o.d.day < plus(startDate, days),
    );
    const minutes = selected.reduce((sum, o) => sum + Number(o.d.minutes), 0);
    const slots = Array.from({ length: days }, (_, i) => plus(startDate, i));
    const actions = query(
      "select r.* from records r join permitted t on t.id=r.ticket where r.kind='action' and (? is null or t.cid=?)",
      cid,
      cid,
    )
      .map(parse)
      .filter(
        (x) =>
          allowedRecord(u, x) && (!r.query.team || r.query.team === x.d.team),
      );
    const blockedActions = actions.filter((x) => x.d.state === "Blocked");
    const cases = query(
      "select * from permitted where (? is null or cid=?)",
      cid,
      cid,
    );
    const capacity =
      manager || plan
        ? [...teams, "RedTeam"]
            .filter(
              (team) =>
                (!r.query.team || team === r.query.team) &&
                covers(u, cid, team),
            )
            .map((team) =>
              forecast({
                team,
                rota,
                cases,
                entries: times,
                actions,
                days,
                now: Date.now(),
              }),
            )
        : [];
    const totals = timeSummary(selected);
    const p = policy();
    const slotsByDate = slots.map((date) => {
      const from = instant(date + "T00:00"),
        to = instant(plus(date, 1) + "T00:00");
      const parts = shifts
        .filter((x) => x.a < to && x.b > from)
        .map((x) => ({
          ...x,
          range:
            local(Math.max(x.a, from)).slice(11) +
            "–" +
            (x.b >= to ? "24:00" : local(x.b).slice(11)),
        }));
      const counts = ["Day", "Evening", "Night"].map((role) => {
        const scheduled = rota.filter(
          (x) =>
            x.d.team === "SOC" && x.d.role === role && x.a < to && x.b > from,
        );
        return { role, ...coverage(scheduled, from, to) };
      });
      return { date, parts, counts, holiday: holiday(date, p, s.locals.en) };
    });
    const summaryEnabled =
      (plan || manager) &&
      !r.query.person &&
      !r.query.role &&
      (!r.query.team || r.query.team === "SOC") &&
      covers(u, cid, "SOC");
    const tasks = query(
      "select a.ticket,a.team,a.title from tasks a join permitted t on t.id=a.ticket where not a.done and (? is null or t.cid=?) and (?='' or a.team=?) order by a.id desc",
      cid,
      cid,
      String(r.query.team || ""),
      String(r.query.team || ""),
    );
    const live = shifts.filter((x) => x.a <= Date.now() && x.b > Date.now());
    const nowDuty = live.filter((x) =>
      ["Primary", "Secondary"].includes(x.d.role),
    );
    const handovers = shifts
      .filter((x) => x.b > Date.now() && x.b === ms(x.plannedEnd))
      .sort((a, b) => a.b - b.b)
      .slice(0, 5);

    log(
      r.query.export === "csv" ? "capacity.export.request" : "capacity.read",
      "",
      cid,
    );
    if (r.query.export === "csv") {
      must(cap(u, "export") && (manager || sdm), 403);
      return send(
        s,
        "Delivery",
        [
          ["Customer", "Date", "Service", "Minutes", "Billable"],
          ...selected.map(({ d, cid }) => [
            cid || "CDC",
            d.day,
            d.service,
            d.minutes,
            d.billable,
          ]),
        ],
        "csv",
      );
    }
    view(s, "capacity", {
      internalHome: r.path === "/internal",
      slotsByDate,
      zone: p.zone,
      summaryEnabled,
      nowDuty,
      handovers,
      live,
      local,
      tasks,
      backlog: query(
        "select a.team,count(*) n from tasks a join permitted t on t.id=a.ticket where not a.done and (? is null or t.cid=?) and (?='' or a.team=?) group by a.team",
        cid,
        cid,
        String(r.query.team || ""),
        String(r.query.team || ""),
      ),
      blocked: blockedActions.length,
      blockedActions,
      totals,
      cid,
      plan,
      manager,
      sdm,
      shifts,
      skills,
      qualifications,
      slots,
      capacity,
      selected,
      minutes,
      days,
      q: r.query,
    });
  });
}
