import { watchSummary } from "./enterprise/graph.js";
import { cap, visible, restricted } from "./enterprise/security.js";
import { stop } from "./enterprise/sla.js";
import { opened } from "./enterprise/routes.js";
import { serviceKeys } from "./sdm.js";
import {
  all,
  one,
  run,
  transaction,
  teams,
  memberships,
  num,
  resolveNumber,
  event,
  extract,
  allowed,
  personal,
  internalUsers,
  alert,
  audit,
  escalate,
  closed,
  late,
} from "./store.js";
export const techniques = {
  "T1071.004": "DNS",
  "T1566.001": "Spearphishing Attachment",
  "T1566.002": "Spearphishing Link",
  "T1059.001": "PowerShell",
  T1078: "Valid Accounts",
  T1041: "Exfiltration Over C2 Channel",
  T1021: "Remote Services",
  T1486: "Data Encrypted for Impact",
};
export const tlps = [
  "TLP:RED",
  "TLP:AMBER+STRICT",
  "TLP:AMBER",
  "TLP:GREEN",
  "TLP:CLEAR",
];
const books = {
  "Misstänkt nätfiske": [
    ["SOC", "Kontrollera rapportens avsändare och mottagare"],
    ["TI", "Bedöm länk och avsändardomän"],
    ["IRT", "Fastställ om någon öppnat länken"],
  ],
  "Avvikande DNS": [
    ["SOC", "Avgränsa tidsfönster och berörda klienter"],
    ["TI", "Jämför domänen med tidigare observationer"],
    ["IRT", "Verifiera omfattning och dokumentera rekommendation"],
  ],
  Incidentavslut: [
    ["IRT", "Verifiera motåtgärder och återstående risk"],
    ["TI", "Ompröva indikatorernas bedömning"],
    ["SOC", "Sammanfatta resultatet för kunden"],
  ],
};
const templates = {
  Mottagen:
    "Vi har tagit emot {id} och påbörjat granskningen. Vi återkommer med en första bedömning.",
  Komplettering:
    "Kan ni komplettera {id} med tidpunkt, tidszon och berörda system?",
  Återkoppling:
    "Vi har slutfört utredningen i {id}. Här är vår bedömning och våra rekommenderade åtgärder.",
};
export function details(t, u) {
  const id = t.id,
    staff = personal(u);
  return {
    books,
    templates,
    techniques,
    tlps,
    parent: one(
      "select t.id,t.title from children c join permitted t on t.id=c.parent where child=? and t.cid=?",
      id,
      t.cid,
    ),
    children: all(
      "select t.id,t.title,t.kind,t.status,t.team from children c join permitted t on t.id=c.child where parent=? and t.cid=?",
      id,
      t.cid,
    ),
    intel: staff
      ? all(
          "select * from intel where ticket=? and (tlp<>'TLP:RED' or author=? or exists(select 1 from intel_acl a where a.intel=intel.id and a.name=?)) order by id desc",
          id,
          u.name,
          u.name,
        )
      : [],
    handovers: staff
      ? all("select * from handovers where ticket=? order by id desc", id)
      : [],
    watching:
      staff &&
      one("select 1 from watching where ticket=? and person=?", id, u.name),
    applied: staff
      ? all("select rule from applied where ticket=?", id).map((x) => x.rule)
      : [],
    ack: one("select at from acknowledgement where ticket=?", id)?.at,
  };
}
export function prefixFor(prefix, cid, check) {
  const v = String(prefix || "")
    .trim()
    .toUpperCase();
  check(
    /^[A-Z][A-Z0-9]{1,11}$/.test(v) &&
      v !== "CDC" &&
      !one("select 1 from prefixes where prefix=? and cid<>?", v, cid),
    422,
  );
  return v;
}
const fmt = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Stockholm",
  year: "numeric",
  month: "2-digit",
});
const monthOf = (n) => fmt.format(new Date(n)).slice(0, 7);
export function features(
  router,
  { can, scope, view, go, check, field, pick, ticket },
) {
  router.get("/customers/:cid", (r, s) => {
    can(r, "read");
    check(cap(r.u, "profile"), 403);
    const cid = scope(r, r.params.cid),
      c = s.locals.customers.find((c) => c.cid === cid);
    check(c, 404);
    const staff = personal(r.u);
    view(s, "profile", {
      c,
      contacts: all(
        "select * from contacts where cid=? and (active or ?) order by active desc,id",
        cid,
        +staff,
      ),
      accounts: staff
        ? all(
            "select u.name,u.role,u.active,p.display,p.email,p.phone from users u left join people p on u.name=p.name where u.cid=? order by u.name",
            cid,
          )
        : [],
      history: staff
        ? all("select * from customer_log where cid=? order by id desc", cid)
        : [],
      recent: all(
        "select * from permitted where cid=? order by id desc limit 5",
        cid,
      ),
    });
  });
  router.post("/customers/:cid/:op", (r, s) => {
    can(r, "read");
    check(personal(r.u), 403);
    check(cap(r.u, "edit"), 403);
    scope(r, r.params.cid);
    const cid = r.params.cid,
      c = s.locals.customers.find((x) => x.cid === cid),
      b = r.body;
    check(c, 404);
    const mail = (v) => {
      const x = field(v, 150);
      check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x));
      return x;
    };
    const diff = (old, data, labels) =>
      Object.entries(data)
        .filter(([k, v]) => v !== (old?.[k] ?? ""))
        .map(
          ([k, v]) =>
            labels[k] + " · " + (old?.[k] || "–") + " → " + (v || "–"),
        )
        .join("\n");
    let anchor = "history";
    transaction(() => {
      check(
        run(
          "update profiles set revision=revision+1 where cid=? and revision=?",
          cid,
          Number(b.revision),
        ).changes,
        409,
      );
      let change;
      switch (r.params.op) {
        case "profile": {
          const prefix = prefixFor(b.prefix, cid, check),
            services = serviceKeys.filter((x) => b[x] === "yes").join(",");
          const name = field(b.name),
            sector = field(b.sector),
            email = mail(b.email),
            description = field(b.description, 3000, 0),
            response = Number(b.response),
            resolution = Number(b.resolution);
          check(
            Number.isInteger(response) &&
              Number.isInteger(resolution) &&
              response >= 1 &&
              resolution >= response &&
              resolution <= 8760,
          );
          if (
            response !== c.response ||
            resolution !== c.resolution ||
            services !== c.services
          )
            check(cap(r.u, "contracts"), 403);
          change = diff(
            c,
            {
              name,
              sector,
              email,
              prefix,
              services,
              description,
              response,
              resolution,
            },
            {
              name: "Namn",
              sector: "Bransch",
              email: "Kontaktadress",
              prefix: "Ärendeprefix",
              services: "Tjänster",
              description: "Beskrivning",
              response: "Svarstid (h)",
              resolution: "Lösningstid (h)",
            },
          );
          run(
            "update customers set name=?,sector=?,email=?,response=?,resolution=? where cid=?",
            name,
            sector,
            email,
            response,
            resolution,
            cid,
          );
          run("insert or ignore into prefixes values(?,?)", prefix, cid);
          run(
            "update profiles set prefix=?,services=?,description=? where cid=?",
            prefix,
            services,
            description,
            cid,
          );
          break;
        }
        case "contact": {
          const old = b.id
            ? one(
                "select * from contacts where cid=? and id=?",
                cid,
                Number(b.id),
              )
            : null;
          if (b.id) check(old, 404);
          const name = field(b.name),
            job = field(b.job),
            email = mail(b.email),
            phone = field(b.phone, 50, 0),
            active = +(b.active === "yes");
          const changes = diff(
            old,
            { name, job, email, phone, active },
            {
              name: "Namn",
              job: "Roll",
              email: "E-post",
              phone: "Telefon",
              active: "Aktiv",
            },
          );
          if (old)
            run(
              "update contacts set name=?,job=?,email=?,phone=?,active=? where id=? and cid=?",
              name,
              job,
              email,
              phone,
              active,
              old.id,
              cid,
            );
          else
            run(
              "insert into contacts(cid,name,job,email,phone,active) values(?,?,?,?,?,?)",
              cid,
              name,
              job,
              email,
              phone,
              active,
            );
          if (changes)
            change =
              (old ? "Ändrad kontakt · " : "Ny kontakt · ") +
              name +
              "\n" +
              changes;
          break;
        }
        case "person": {
          const old = one(
            "select u.name,p.display,p.email,p.phone from users u left join people p on p.name=u.name where u.name=? and u.cid=?",
            field(b.name),
            cid,
          );
          check(old, 404);
          const display = field(b.display),
            email = mail(b.email),
            phone = field(b.phone, 50, 0);
          const changes = diff(
            old,
            { display, email, phone },
            { display: "Visningsnamn", email: "E-post", phone: "Telefon" },
          );
          run(
            "insert into people values(?,?,?,?) on conflict(name) do update set display=excluded.display,email=excluded.email,phone=excluded.phone",
            old.name,
            display,
            email,
            phone,
          );
          if (changes) change = "Användare · " + old.name + "\n" + changes;
          break;
        }
        default:
          check(false, 404);
      }
      if (change) audit(cid, r.u.name, change);
    });
    go(s, "/customers/" + cid + "#" + anchor);
  });
  router.get("/alerts", (r, s) => {
    can(r, "read");
    view(s, "alerts", {
      alerts: all(
        "select a.*,t.title from permitted_alerts a join permitted t on a.ticket=t.id where a.person=? and (? is null or t.cid=?) order by seen,id desc limit 150",
        r.u.name,
        r.u.cid,
        r.u.cid,
      ).map((a) => ({ ...a, watch: watchSummary(r.u, a.id) })),
      shifts: !personal(r.u)
        ? []
        : all(
            "select h.*,t.title from handovers h join permitted t on t.id=h.ticket where h.recipient=? and accepted is null",
            r.u.name,
          ),
    });
  });
  router.post("/alerts/read", (r, s) => {
    can(r, "read");
    run(
      "update alerts set seen=1 where person=? and id in (select a.id from permitted_alerts a join permitted t on t.id=a.ticket)",
      r.u.name,
    );
    go(s, "/alerts");
  });
  router.get("/intel", (r, s) => {
    can(r, "read");
    can(r, "ioc");
    const q = String(r.query.search || "").toLowerCase();
    const hits = all(
      "select i.*,t.cid,t.title from intel i join permitted t on t.id=i.ticket where i.tlp<>'TLP:RED' or i.author=? or exists(select 1 from intel_acl a where a.intel=i.id and a.name=?) order by i.at desc",
      r.u.name,
      r.u.name,
    ).filter((i) =>
      [i.campaign, i.actor, i.technique, i.tlp, i.cid, i.summary]
        .join(" ")
        .toLowerCase()
        .includes(q),
    );
    view(s, "intel", { hits, q, techniques });
  });
  router.post("/actions/:id/:op", (r, s) => {
    const t = ticket(r, r.params.id),
      id = t.id,
      author = r.u.name,
      b = r.body,
      op = r.params.op;
    check(personal(r.u), 403);
    if (op !== "watch") can(r, op === "intel" ? "ioc" : "work");
    let path = "/cases/" + id + "#coord";
    transaction(() => {
      switch (op) {
        case "watch":
          if (b.stop)
            run("delete from watching where ticket=? and person=?", id, author);
          else run("insert or ignore into watching values(?,?)", id, author);
          break;
        case "ack":
          stop(id, "ack");
          if (
            run(
              "insert or ignore into acknowledgement values(?,?)",
              id,
              Date.now(),
            ).changes
          )
            event(id, author, "Mottagande kvitterat", 1);
          break;
        case "child": {
          check(t.kind === "Incident" && !closed(t), 409);
          const kind = pick(b.kind, ["Utredning", "Motåtgärd"]),
            team = pick(b.team, teams),
            now = Date.now(),
            c = one("select * from organisations where cid=?", t.cid);
          const child = run(
            "insert into tickets(cid,title,description,kind,team,owner,priority,status,created,replyDue,due) values(?,?,?,?,?,'',?,'New',?,?,?)",
            t.cid,
            field(b.title),
            field(b.description, 5000),
            kind,
            team,
            t.priority,
            now,
            now + c.response * 3600000,
            now + c.resolution * 3600000,
          ).lastInsertRowid;
          run("insert into children values(?,?)", child, id);
          opened(child, r.u, { mission: t.team }, id);
          event(id, author, kind + " skapad · " + num(child));
          event(child, author, "Huvudincident · " + num(id));
          extract(child, b.title + " " + b.description, "Underärende");
          path = "/cases/" + child;
          break;
        }
        case "intel": {
          const campaign = field(b.campaign, 120),
            actor = field(b.actor, 120),
            technique = field(b.technique, 12).toUpperCase(),
            tlp = pick(b.tlp, tlps),
            summary = field(b.summary, 4000);
          check(/^T\d{4}(\.\d{3})?$/.test(technique));
          run(
            "insert into intel(ticket,campaign,actor,technique,tlp,summary,author,at) values(?,?,?,?,?,?,?,?)",
            id,
            campaign,
            actor,
            technique,
            tlp,
            summary,
            author,
            Date.now(),
          );
          if (tlp === "TLP:RED" && b.readers) {
            check(cap(r.u, "acl"), 403);
            const intel = one("select last_insert_rowid() id").id;
            for (const name of new Set(
              String(b.readers).split(/[, ]+/).filter(Boolean),
            )) {
              const u = one("select * from users where name=?", name);
              check(u && !u.cid && visible(u, id), 403);
              run("insert into intel_acl values(?,?)", intel, name);
            }
          }
          if (tlp !== "TLP:RED")
            event(id, author, "Intern hotbedömning tillagd · " + tlp, 1);
          path = "/cases/" + id + "#intel";
          break;
        }
        case "shift": {
          check(
            !one(
              "select 1 from handovers where ticket=? and accepted is null",
              id,
            ),
            409,
          );
          const recipient = field(b.recipient),
            body = field(b.body, 3000);
          check(
            internalUsers().some(
              (u) =>
                u.name === recipient &&
                u.name !== author &&
                allowed(u, "work") &&
                visible(u, id),
            ),
          );
          run(
            "insert into handovers(ticket,sender,recipient,body,at) values(?,?,?,?,?)",
            id,
            author,
            recipient,
            body,
            Date.now(),
          );
          event(
            id,
            author,
            "Skiftöverlämning till " + recipient + "\n" + body,
            1,
          );
          alert(recipient, id, "Kvittera överlämning från " + author);
          break;
        }
        case "accept": {
          check(
            run(
              "update handovers set accepted=? where ticket=? and id=? and recipient=? and accepted is null",
              Date.now(),
              id,
              Number(b.shift),
              author,
            ).changes,
            409,
          );
          const queues = memberships(r.u).filter((role) =>
            teams.includes(role),
          );
          run(
            "update tickets set owner=?,team=?,revision=revision+1 where id=?",
            author,
            queues.includes(t.team) ? t.team : queues[0] || t.team,
            id,
          );
          event(id, author, "Överlämning kvitterad · ny ansvarig " + author, 1);
          alert(
            one("select sender from handovers where id=?", Number(b.shift))
              .sender,
            id,
            "Överlämning kvitterad av " + author,
          );
          break;
        }
        case "book": {
          const book = pick(b.book, Object.keys(books));
          check(
            run("insert or ignore into applied values(?,?)", id, book).changes,
            409,
          );
          for (const [team, title] of books[book])
            run(
              "insert into tasks(ticket,title,team) values(?,?,?)",
              id,
              title,
              team,
            );
          event(
            id,
            author,
            "Playbook · " + book + " · tre uppgifter skapade",
            1,
          );
          path = "/cases/" + id + "#tasks";
          break;
        }
        default:
          check(false, 404);
      }
    });
    go(s, path);
  });
  router.get("/reports", (r, s) => {
    can(r, "kpi");
    const cid = scope(r, r.query.cid || r.u.cid),
      month = r.query.month || monthOf(Date.now());
    check(/^\d{4}-(0[1-9]|1[0-2])$/.test(month));
    if (cid)
      check(
        s.locals.customers.some((c) => c.cid === cid),
        404,
      );
    const rows = all(
      "select * from permitted where (? is null or cid=?)",
      cid,
      cid,
    );
    const first = new Date(month + "-01T00:00:00Z");
    const metrics = (items, label) => {
      const ack = items
        .map((t) => (t.ack ? t.ack - t.created : null))
        .filter((n) => n !== null);
      const solved = items
        .filter((t) => t.finished)
        .map((t) => t.finished - t.created);
      const mean = (a) =>
        a.length
          ? Math.round(a.reduce((n, x) => n + x, 0) / 60000 / a.length)
          : null;
      return {
        label,
        count: items.length,
        open: items.filter((t) => !closed(t)).length,
        late: items.filter(late).length,
        mtta: mean(ack),
        mttr: mean(solved),
        ack: ack.length,
        solved: solved.length,
      };
    };
    const acks = new Map(
      all(
        "select a.* from acknowledgement a join permitted t on t.id=a.ticket where (? is null or t.cid=?)",
        cid,
        cid,
      ).map((x) => [x.ticket, x.at]),
    );
    for (const row of rows) row.ack = acks.get(row.id);
    const series = Array.from({ length: 6 }, (_, i) => {
      const m = new Date(
        Date.UTC(first.getUTCFullYear(), first.getUTCMonth() - 5 + i, 1),
      )
        .toISOString()
        .slice(0, 7);
      return metrics(
        rows.filter((t) => monthOf(t.created) === m),
        m,
      );
    });
    const selected = rows.filter((t) => monthOf(t.created) === month);
    if (r.query.export === "csv") {
      check(cap(r.u, "export"), 403);
      const csv = [
        s.locals.tr(
          "Månad;Antal;Öppna;Försenade;MTTA min;MTTR min;Kvitterade;Lösta",
        ),
        ...series.map((v) => Object.values(v).join(";")),
      ];
      return s
        .attachment((cid || "CDC") + "-" + month + ".csv")
        .type("text/csv")
        .send("\ufeff" + csv.join("\r\n"));
    }
    view(s, "reports", {
      series,
      month,
      q: r.query,
      cid,
      selected,
      byTeam: teams.map((team) =>
        metrics(
          selected.filter((t) => t.team === team),
          team,
        ),
      ),
    });
  });
  escalate();
  setInterval(() => escalate(), 60000).unref();
}
