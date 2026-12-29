import { person, covers } from "./enterprise/security.js";
import {
  all,
  one,
  run,
  transaction,
  allowed,
  personal,
  memberships,
  audit,
} from "./store.js";

// Service agreements are independent of operational case queues.
export const services = {
  SOC: {
    name: "SOC",
    title: "Övervakning och analys",
    lead: "Vilka larm behöver ni agera på i dag?",
    copy: "Våra analytiker granskar larmen, kopplar ihop händelser och lyfter det som kräver er uppmärksamhet. Ni får en prioriterad lägesbild och ett konkret nästa steg.",
  },
  IRT: {
    name: "IRT",
    title: "Incidenthantering",
    lead: "Vet alla vad de ska göra när en incident inträffar?",
    copy: "Vårt incidentteam hjälper er att avgränsa skadan och planera återgången till normal verksamhet. Efteråt får ni en tidslinje och förslag på hur ni kan undvika en upprepning.",
  },
  TI: {
    name: "TI",
    title: "Hotunderrättelser",
    lead: "Vilka hot berör just er verksamhet?",
    copy: "Vi kopplar aktuella hot till er bransch och era system. Ni får en riktad bedömning med tydliga prioriteringar inför nästa säkerhetsbeslut.",
  },
  Pentest: {
    name: "Pentest",
    title: "Penetrationstest",
    lead: "Ska ni lansera en ny tjänst eller förändra en befintlig?",
    copy: "Vi granskar den del av miljön ni väljer och visar vilka brister som får störst konsekvenser. Ert team får ett prioriterat åtgärdsunderlag att arbeta vidare med.",
  },
  RedTeam: {
    name: "Red Teaming",
    title: "Övning i realistiska scenarier",
    lead: "Hur väl fungerar ert försvar när flera team behöver agera tillsammans?",
    copy: "I en avgränsad övning får ni se hur teknik, människor och rutiner samspelar. En gemensam genomgång visar vad som fungerade och var nästa investering gör mest nytta.",
  },
};
export const serviceKeys = Object.keys(services);
const states = {
  new: "Förfrågan skickad",
  planned: "Möte planerat",
  done: "Genomfört",
  closed: "Avslutad",
};
const today = () =>
  new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Stockholm" });
const validDay = (d) =>
  /^\d{4}-\d{2}-\d{2}$/.test(d) &&
  Number.isFinite(Date.parse(d)) &&
  new Date(d).toISOString().slice(0, 10) === d;

function manages(u, c) {
  return personal(u) && (allowed(u, "admin") || c.manager === u.name);
}
function openQueue(customers, u) {
  if (!personal(u)) return [];
  const assigned = new Set(
    customers.filter((c) => manages(u, c)).map((c) => c.cid),
  );
  return all(
    "select r.*,c.name from appointment r join organisations c on c.cid=r.cid where state in ('new','planned') order by case state when 'new' then 0 else 1 end,slot,created",
  ).filter((x) => assigned.has(x.cid));
}
export function customerContext(customers, u) {
  // Reevaluate assignments on every request, including if an account lost access.

  for (const c of customers) {
    const manager = one(
      "select u.name,u.role,u.active,u.cid,u.rules from managers m join users u on u.name=m.person where m.cid=? and u.cid is null",
      c.cid,
    );
    c.manager = allowed(manager, "read") ? manager.name : null;
    c.managed = manages(u, c);
  }
  const mine = personal(u) ? customers.filter((c) => c.manager === u.name) : [];
  const pending = allowed(u, "read") ? openQueue(customers, u) : [];
  return {
    services,
    serviceKeys,
    mine,
    pending,
    states,
    showPortfolio:
      personal(u) &&
      (mine.length > 0 ||
        memberships(u).includes("SDM") ||
        allowed(u, "admin")),
    today: today(),
  };
}
export function assign(cid, name, actor) {
  const old = one("select person from managers where cid=?", cid)?.person;
  if (name === old) return;
  run(
    "insert into managers(cid,person) values(?,?) on conflict(cid) do update set person=excluded.person",
    cid,
    name || null,
  );
  audit(
    cid,
    actor,
    "Kundansvarig · " +
      (old || "Ej tilldelad") +
      " → " +
      (name || "Ej tilldelad"),
  );
}
export function attachSDM(
  router,
  { can, scope, view, go, check, field, pick },
) {
  function customer(r, s, cid) {
    can(r, "read");
    const id = scope(r, cid);
    const c = s.locals.customers.find((x) => x.cid === id);
    check(c, 404);
    return c;
  }
  router.get("/portfolio", (r, s) => {
    can(r, "read");
    check(personal(r.u), 403);
    const customers = s.locals.mine.map((c) => ({
      ...c,
      last: one("select max(day) d from meetings where cid=?", c.cid).d,
      meetings: one("select count(*) n from meetings where cid=?", c.cid).n,
      cases: one(
        "select count(*) n from permitted where cid=? and status not in ('Closed','Resolved')",
        c.cid,
      ).n,
    }));
    view(s, "portfolio", { portfolio: customers });
  });
  router.post("/manager/:cid", (r, s) => {
    can(r, "admin");
    const c = customer(r, s, r.params.cid);
    const name = field(r.body.manager, 50, 0);
    const candidate = name && person(name);
    check(
      !name ||
        (candidate &&
          !candidate.cid &&
          allowed(candidate, "read") &&
          covers(candidate, c.cid)),
    );
    transaction(() => {
      check(
        run(
          "update profiles set revision=revision+1 where cid=? and revision=?",
          c.cid,
          Number(r.body.revision),
        ).changes,
        409,
      );
      assign(c.cid, name, r.u.name);
    });
    go(s, "/customers/" + c.cid + "#manager");
  });
  router.get("/services", (r, s) => {
    can(r, "read");
    const cid =
      r.query.cid ||
      r.u.cid ||
      s.locals.mine[0]?.cid ||
      s.locals.customers[0]?.cid;
    const c = customer(r, s, cid);
    const requests = all(
      "select id,service,state,slot,created from appointment where cid=? order by id desc",
      c.cid,
    );
    view(s, "services", {
      c,
      requests,
      active: c.services.split(",").filter(Boolean),
    });
  });
  router.post("/services/:service/request", (r, s) => {
    check(!personal(r.u) && s.locals.portal.requests, 403);
    can(r, "create");
    const c = customer(r, s, r.u.cid);
    check(!r.body?.cid || r.body.cid === c.cid, 404);
    const service = pick(r.params.service, serviceKeys);
    transaction(() => {
      if (
        run(
          "insert or ignore into appointment(cid,service,requester,created,state) values(?,?,?,?,'new')",
          c.cid,
          service,
          r.u.name,
          Date.now(),
        ).changes
      )
        audit(c.cid, r.u.name, "Önskar möte om " + services[service].name);
    });
    go(s, "/services#service-" + service);
  });
  router.get("/meetings/:cid", (r, s) => {
    const c = customer(r, s, r.params.cid);
    const entries = c.managed
      ? all(
          "select * from meetings where cid=? order by day desc,id desc",
          c.cid,
        )
      : all(
          "select day,service,shared from meetings where cid=? and published=1 and length(shared)>0 order by day desc,id desc",
          c.cid,
        );
    const requests = c.managed
      ? all("select * from appointment where cid=? order by id desc", c.cid)
      : [];
    const chosen = r.query.request
      ? requests.find(
          (x) =>
            x.id === Number(r.query.request) &&
            ["new", "planned"].includes(x.state),
        )
      : null;
    if (r.query.request) check(chosen, 404);
    const edit =
      r.query.edit && c.managed
        ? entries.find((x) => x.id === Number(r.query.edit))
        : null;
    if (r.query.edit) check(edit, 404);
    view(s, "meetings", { c, entries, requests, edit, chosen });
  });
  router.post("/meetings/:cid/request/:id", (r, s) => {
    const c = customer(r, s, r.params.cid);
    check(c.managed, 403);
    const state = pick(r.body.state, ["planned", "closed"]);
    const slot = state === "planned" ? field(r.body.slot, 16) : null;
    if (slot)
      check(
        validDay(slot.slice(0, 10)) && /T([01]\d|2[0-3]):[0-5]\d$/.test(slot),
      );
    transaction(() => {
      const item = one(
        "select * from appointment where id=? and cid=?",
        Number(r.params.id),
        c.cid,
      );
      check(item, 404);
      check(
        run(
          "update appointment set state=?,slot=?,revision=revision+1 where cid=? and id=? and state in ('new','planned') and revision=?",
          state,
          slot,
          c.cid,
          item.id,
          Number(r.body.revision),
        ).changes,
        409,
      );
      audit(
        c.cid,
        r.u.name,
        states[state] +
          " · " +
          services[item.service].name +
          (slot ? " · " + slot.replace("T", " ") : ""),
      );
    });
    go(s, "/meetings/" + c.cid + "#requests");
  });
  router.post("/meetings/:cid", (r, s) => {
    const c = customer(r, s, r.params.cid),
      b = r.body;
    check(c.managed, 403);
    const day = field(b.day, 10),
      shared = field(b.shared || "", 8000, 0),
      privateNote = field(b.privateNote || "", 8000, 0),
      published = +(b.publish === "yes");
    check(
      validDay(day) &&
        day <= today() &&
        (shared || privateNote) &&
        (!published || shared),
    );
    let service = b.service ? pick(b.service, serviceKeys) : null;
    transaction(() => {
      let action = "Möte journalfört";
      if (b.id) {
        const prev = one(
          "select * from meetings where cid=? and id=?",
          c.cid,
          Number(b.id),
        );
        check(prev, 404);
        check(!b.request, 400);
        if (prev.request) service = prev.service;
        check(
          run(
            "update meetings set day=?,service=?,shared=?,privateNote=?,published=?,author=?,edited=?,revision=revision+1 where cid=? and id=? and revision=?",
            day,
            service,
            shared,
            privateNote,
            published,
            r.u.name,
            Date.now(),
            c.cid,
            prev.id,
            Number(b.revision),
          ).changes,
          409,
        );
        action = "Mötesanteckning ändrad";
      } else {
        let request = null;
        if (b.request) {
          const a = one(
            "select * from appointment where id=? and cid=?",
            Number(b.request),
            c.cid,
          );
          check(a, 404);
          check(
            run(
              "update appointment set state='done',revision=revision+1 where id=? and revision=? and state in ('new','planned')",
              a.id,
              Number(b.requestRevision),
            ).changes,
            409,
          );
          request = a.id;
          service = a.service;
        }
        run(
          "insert into meetings(cid,day,service,shared,privateNote,published,author,edited,request) values(?,?,?,?,?,?,?,?,?)",
          c.cid,
          day,
          service,
          shared,
          privateNote,
          published,
          r.u.name,
          Date.now(),
          request,
        );
      }
      audit(
        c.cid,
        r.u.name,
        action +
          " · " +
          day +
          (published ? " · Sammanfattning delad" : " · Ej delad"),
      );
    });
    go(s, "/meetings/" + c.cid + "#journal");
  });
}
