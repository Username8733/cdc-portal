// Deliberately opt-in, for a new disposable lab volume only.
import fs from "node:fs";
import { randomBytes } from "node:crypto";
import { root, password, transaction, record, event } from "../store.js";
import { get, query, exec, must, person } from "./security.js";
import { save } from "./model.js";
import { opened } from "./routes.js";
import { relation } from "./graph.js";
import { tick } from "./sla.js";
import { publish } from "./comms.js";
import { activity } from "./planning.js";
import { local } from "./rota.js";
// Deliberately empty grant sets. Membership adds no capabilities.
function exerciseGroups() {
  if (get("select 1 from access_groups limit 1")) return;
  transaction(() => {
    for (const [title, cid, names] of [
      ["SOC · Analys", null, ["soc", "cdc"]],
      ["Incidenthantering", null, ["irt", "cdc"]],
      ["Hotinformation", null, ["ti", "cdc"]],
      ["Kundleverans", null, ["sdm", "manager"]],
      ["Resursplanering", null, ["planner", "manager"]],
      ["Kund 01 · Kontakt", "C01", ["kund01", "las01"]],
      ["Kund 02 · Läsare", "C02", ["las02"]],
    ]) {
      const id = exec(
        "insert into access_groups(title,cid,permissions,version) values(?,?,'[]',1)",
        title,
        cid,
      ).lastInsertRowid;
      for (const name of names) {
        const u = person(name);
        if (
          u?.active &&
          u.cid === cid &&
          u.role !== "Admin" &&
          !JSON.parse(u.rules).admin
        )
          exec("insert into access_members values(?,?)", id, name);
      }
    }
  });
}
export function exercise() {
  if (get("select 1 from settings where key='isolated-exercise'"))
    return exerciseGroups();
  must(
    fs.existsSync(root + "/.new-enterprise-lab") &&
      get("select count(*) n from tickets").n === 80 &&
      get("select count(*) n from users").n === 27,
  );
  const credentials = JSON.parse(
    fs.readFileSync(root + "/konton.json", "utf8"),
  );
  const now = Date.now(),
    day = 86400000,
    zero = now - (now % day),
    stamp = (n) => new Date(n).toISOString().slice(0, 16),
    date = (n) => stamp(n).slice(0, 10),
    until = date(now + day * 200);
  transaction(() => {
    for (const [name, role, rights] of [
      ["planner", "SDM", "schedule manager time"],
      ["manager", "SDM", "schedule manager command time"],
      ["auditor", "SDM", "audit release"],
      ["soc", "SOC", "acl command"],
      ["irt", "IRT", "command approve acl"],
      ["ti", "TI", "correlate detection approve"],
      [
        "cdc",
        "SOC",
        "command approve hunt correlate detection schedule manager acl contracts mandate",
      ],
    ]) {
      if (!credentials[name]) {
        const pwd = randomBytes(22).toString("base64url");
        exec(
          "insert into users(name,hash,role) values(?,?,?)",
          name,
          password(pwd),
          role,
        );
        credentials[name] = pwd;
      }
      for (const right of rights.split(" "))
        exec("insert into grants values(?,?,1)", name, right);
    }
    for (const n of ["admin", "manager", "sdm"])
      exec("insert or ignore into grants values(?, 'publish',1)", n);
    exec("insert or ignore into grants values('admin','broadcast',1)");
    for (const kind of ["banner", "flash"])
      publish(person("admin"), {
        kind,
        cids: ["C01", "C03"],
        global: 0,
        email: 0,
        version: 0,
        id: 0,
        status: "published",
        start: now - 60000,
        end: now + 7 * 86400000,
        data: {
          language: "sv",
          category: "Säkerhetsinformation",
          title:
            kind === "banner"
              ? "Övning · fördröjd logginsamling"
              : "Övning · verifiera kontaktvägar",
          body:
            kind === "banner"
              ? "Loggar kan visas med 15 minuters fördröjning under servicefönstret. Ärenden hanteras som vanligt."
              : "Säkerställ att jourens kontaktuppgifter är aktuella inför övningen.",
          recommendation:
            kind === "flash" ? "Bekräfta att ni läst meddelandet." : "",
          link: "",
        },
      });
    const admin = person("admin"),
      ti = person("ti"),
      soc = person("soc"),
      irt = person("irt");
    const create = (cid, kind, title, fields = {}, by = admin) =>
      save(
        by,
        cid,
        kind,
        Object.fromEntries(
          Object.entries({ title, ...fields }).map(([k, v]) => [k, String(v)]),
        ),
      );
    const incident = (cid, title, classification, who = soc) => {
      const id = exec(
        "insert into tickets(cid,title,description,kind,team,owner,priority,status,created,replyDue,due) values(?,?,?,'Incident','SOC','soc','High','InProgress',?,?,?)",
        cid,
        title,
        "Övning · Kundens identitetstjänst visar avvikande anrop mot nordvind.example och 192.0.2.54. Två system har rapporterat avbrott.",
        now,
        now + 3600000,
        now + 4 * 3600000,
      ).lastInsertRowid;
      exec(
        "insert into classification values(?,?,?)",
        id,
        classification,
        "T1071.004",
      );
      opened(id, who, {
        severity: "Critical",
        tlp: classification,
        acl: "ti,irt",
      });
      event(id, who.name, "Syntetisk incident registrerad");
      return id;
    };
    for (let n = 1; n <= 10; n++) {
      const code = String(n).padStart(2, "0"),
        cid = "C" + code,
        k = "kund" + code,
        link = "https://" + cid.toLowerCase() + ".example/",
        pub = { publish: "yes" };
      const add = (...args) => create(cid, ...args);
      const org = add("org", "Region Nord · " + cid, {
        type: "Division",
        zone: "Europe/Stockholm",
        scope: "Identitet och kundtjänst",
        region: "SE",
        ...pub,
      });
      const system = add("tool", "Logganalys · " + cid, {
        platform: "SIEM",
        instance: "Prod-" + code,
        status: "Active",
        url: link + "siem/events",
        ...pub,
      });
      add("tool", "Klientskydd", {
        platform: "EDR",
        instance: "EU-" + code,
        status: "Active",
        url: link + "edr/devices",
      });
      const asset = add("asset", "Identitetstjänst " + code, {
        org,
        system,
        criticality: "Critical",
        environment: "Prod",
        cmdb: "LAB-" + code,
        ...pub,
      });
      const recipient = add("contact", "Incidentjour · " + cid, {
        role: "Incident",
        person: k,
        hours: "24/7",
        channel: n === 1 ? "Chat" : "Portal",
        address: (n === 1 ? "Chat" : "Portal") + " · " + cid,
        verified: date(now),
        ...pub,
      });
      add("contact", "Säkerhetsansvarig " + cid, {
        role: "CISO",
        person: k,
        channel: "Email",
        address: k + "@" + cid.toLowerCase() + ".example",
        verified: date(now),
      });
      const backup = add("contact", "Reservjour", {
        role: "Backup",
        person: "irt",
        channel: "Portal",
      });
      add("contact", "Leveranschef", { role: "Manager", person: "manager" });
      add("contact", "Ersättande SDM", {
        role: "Deputy SDM",
        person: n <= 5 ? "sdm2" : "sdm",
      });
      add("escalation", "P1 · dygnet runt", {
        step: 1,
        wait: 5,
        channel: n === 1 ? "Chat" : "Portal",
        severity: "Critical",
        recipient,
        backup,
        ack: "Required",
      });
      const policy = add("sla", "Larmberedskap 24/7", {
        severity: "Critical",
        zone: "Europe/Stockholm",
        ack: 15,
        analysis: 30,
        notify: 45,
        contain: 120,
        resolve: 480,
        update: 60,
        pausable: "resolve,contain",
        thresholds: "60,85",
        until,
        ...pub,
      });
      add("sla", "Ordinarie öppettider", {
        zone: "Europe/Stockholm",
        days: "1,2,3,4,5",
        open: "08:00",
        close: "17:00",
        ack: 60,
        resolve: 960,
        pausable: "resolve",
        holidays: "2027-01-01",
      });
      const agreement = add("agreement", "Säkerhetsleverans " + cid, {
        level: "Premium",
        scope: "Identitet",
        contact: recipient,
        budget: 160,
        policy,
        until,
        ...pub,
      });
      add("mandate", "Spärra identitet", {
        agreement,
        action: "Spärra identitet",
        decision: "Approval",
        approver: "irt",
        environment: "Prod",
        until,
      });
      add("playbook", "Verifiera avvikande inloggning", {
        status: "Approved",
        steps: "Bekräfta tidpunkt med jouren. Dokumentera påverkan.",
        url: link + "instructions",
        until,
      });
      add("doc", "Checklista för incidenter", {
        system,
        url: link + "docs/incident",
        ...pub,
      });
      add("risk", "Beroende av identitetsplattformen", {
        asset,
        rating: "High",
        action: "Öva alternativ inloggning",
        due: date(now + 30 * day),
      });
      add("maintenance", "Byte av reservnod", {
        asset,
        system,
        start: stamp(now - 3600000),
        end: stamp(now + day),
        zone: "Europe/Stockholm",
        impact: "Korta avbrott",
      });
      if (n > 2) continue;
      if (n === 1) {
        for (let d = 0; d < 7; d++) {
          const base = zero + d * day;
          for (const [offset, len, role, team, p] of [
            [0, 8, "Night", "SOC", "soc"],
            [8, 8, "Day", "SOC", "cdc"],
            [16, 8, "Evening", "SOC", "ti"],
            [0, 24, "Primary", "IRT", "irt"],
            [0, 24, "Secondary", "IRT", "manager"],
          ]) {
            if (d === 3 && role === "Evening") continue;
            add("shift", team + " · " + role, {
              start: stamp(base + offset * 3600000),
              end: stamp(base + (offset + len) * 3600000),
              status: "Approved",
              zone: "Europe/Stockholm",
              role,
              team,
              person: p,
              skill: team === "SOC" ? "EDR" : "Forensics",
            });
          }
        }
        for (const [team, p, area] of [
          ["SOC", "soc", "EDR"],
          ["IRT", "irt", "Forensics"],
          ["TI", "ti", "CTI"],
        ])
          add("skill", area, {
            team,
            person: p,
            area,
            level: "Expert",
            verified: date(now),
            verifiedBy: "planner",
            until,
          });
      }
      if (n === 1) {
        const shift = get(
          "select id from records where kind='shift' and json_extract(data,'$.role')='Primary' order by id limit 1",
        );
        exec(
          "insert into overrides(shift,person,start,end,reason,author,version) values(?,?,?,?,?,?,1)",
          shift.id,
          "planner",
          zero + 3600000,
          zero + 5 * 3600000,
          "Övning · avlösning",
          "manager",
        );
      }
      const ticket = incident(
        cid,
        "Övning Nordvind · " + cid + " · Störningar i central identitetsmiljö",
        "TLP:AMBER",
      );
      const indicators = [
        "192.0.2.54",
        "nordvind.example",
        "2001:db8::" + code,
        "198.51.100." + n,
        "cdn" + code + ".example",
        "a".repeat(64),
        String(n).repeat(64),
        "https://cdn" + code + ".example/demo",
        "info@nordvind.example",
      ];
      for (const v of indicators) record(ticket, v, "SIEM · " + cid, true);
      const { id: ioc, object } = get(
        "select i.id,s.object from sightings s join iocs i on i.id=s.ioc where ticket=? order by i.id",
        ticket,
      );
      exec(
        "update sightings set confidence=78,expiry=? where ioc=?",
        now + day * 14,
        ioc,
      );
      exec("update iocs set verdict='Bekräftad' where id=?", ioc);
      exec(
        "insert into assertions(ioc,at,actor,source,verdict,confidence,expiry,note,tlp) values(?,?,?,?,?,?,?,?,?)",
        ioc,
        now,
        "ti",
        "SIEM",
        "Bekräftad",
        78,
        now + day * 14,
        "Övning · DNS och proxyloggar visar samma destination.",
        "TLP:AMBER",
      );
      const actor = add(
        "entity",
        "Övningsaktör Vega",
        { type: "Actor", ticket, source: "CTI Lab" },
        ti,
      );
      for (const [type, label] of [
        ["File", "rapport-" + code + ".pdf"],
        ["Account", "lab-" + code],
        ["Client", "Laptop-" + code],
        ["Path", "/demo/rapport.pdf"],
        ["Server", "ID-" + cid],
        ["Malware", "Borealis Lab"],
        ["ATT&CK", "T1071.004"],
      ]) {
        const entity = add(
          "entity",
          label,
          { type, source: "SIEM", ticket },
          ti,
        );
        relation(
          ti,
          {
            src: "o:" + object,
            dst: "r:" + entity,
            source: "SIEM",
            kind: "co-observed",
            direction: "both",
            confidence: 66,
          },
          { id: ticket, cid },
        );
      }
      const campaign = add(
        "campaign",
        "Nordvind · " + cid,
        {
          ticket,
          code: "NORD-7",
          actor,
          technique: "T1071.004",
          ioc,
          status: "Active",
          assessment: "Två oberoende observationer",
          next: "Granska historik",
        },
        ti,
      );
      const hunt = add(
        "hunt",
        "Retroaktiv DNS-kontroll",
        {
          ticket,
          ioc,
          system,
          provider: "SIEM",
          hypothesis: "Återkommande DNS-trafik",
          scope: "Prod",
          campaign,
          technique: "T1071.004",
          start: stamp(now - day * 7),
          end: stamp(now),
        },
        ti,
      );
      for (const provider of ["MISP", "OpenCTI", "SIEM", "EDR"])
        add("adapter", provider + " · isolerad provkälla", {
          provider,
          mode: "Fixture",
          intake: provider === "SIEM" ? "Yes" : "No",
          permit: ["MISP", "OpenCTI"].includes(provider)
            ? "Lookup"
            : "Retrospective",
          until,
        });
      for (const provider of ["MISP", "OpenCTI"])
        exec(
          "insert into enrich_queue(ioc,provider,actor,at,status,next,cid,ticket) values(?,?,'ti',?,'pending',?,?,?)",
          ioc,
          provider,
          now,
          now,
          cid,
          ticket,
        );
      const rule = add(
        "detection",
        "DNS · ovanlig frekvens",
        {
          ticket,
          code: "DNS-17",
          purpose: "Upptäcka avvikande frekvens",
          threat: "DNS",
          sources: "Resolver",
          technique: "T1071.004",
          deployment: "Active",
          approval: "Approved",
          platform: n === 1 ? "Elastic" : "Sentinel",
          instance: system,
          asset,
          hunt,
          campaign,
          until,
        },
        ti,
      );
      add(
        "test",
        "Verifiering DNS-17",
        {
          ticket,
          rule,
          revision: 1,
          tested: date(now),
          next: date(now + 30 * day),
          method: "Synthetic replay",
          result: n === 1 ? "Pass" : "Fail",
          evidence: "LAB-" + cid,
          volume: 120,
          fp: 3,
          period: "30 d",
          recommendation: n === 1 ? "Behåll mätning" : "Återställ loggkälla",
          approval: "Approved",
        },
        ti,
      );
      add(
        "major",
        "Major · " + cid,
        {
          ticket,
          commander: "irt",
          deputy: "soc",
          contact: "sdm",
          investigator: "ti",
          comms: "cdc",
          asset,
          org,
          reason: "Påverkan på inloggningar",
          impact: "Kundtjänst påverkas",
          facts: "Två berörda noder",
          hypothesis: "Beroendefel",
          next: stamp(now + 1800000),
          state: "Monitoring",
        },
        irt,
      );
      add(
        "action",
        "Kontrollera loggkedjan " + cid,
        {
          ticket,
          team: "SOC",
          action: "Verifiera loggtider",
          environment: "Lab",
          state: n === 1 ? "Blocked" : "Planned",
          blocker: n === 1 ? "Inväntar godkänd kontaktväg" : "",
          remaining: n === 1 ? 90 : 45,
        },
        irt,
      );
      add(
        "timeline",
        "Larm mottaget",
        {
          ticket,
          occurred: stamp(now),
          source: "SIEM",
          facts: "Tre verifierade avbrott",
        },
        irt,
      );
      add(
        "decision",
        "Isolerad granskning",
        {
          ticket,
          person: "irt",
          decided: stamp(now),
          basis: "Verifierade händelser",
          result: "Analysera loggar",
        },
        irt,
      );
      for (const body of ["Analys pågår", "Inloggning återställd"])
        add(
          "update",
          body,
          {
            ticket,
            body,
            audience: "Incidentkontakt",
            approval: "Approved",
            interval: 30,
            ...pub,
          },
          irt,
        );
      add(
        "report",
        "Återställning " + cid,
        {
          ticket,
          timeline: "Jouren kontaktades",
          impact: "Begränsat avbrott",
          result: "Stabil tjänst",
          lessons: "Öva oftare",
          approval: "Approved",
          ...pub,
        },
        irt,
      );
      add(
        "bulletin",
        "DNS · råd till " + cid,
        {
          ticket,
          audience: "IT",
          threat: "Avvikande trafik",
          relevance: "Identitet",
          recommendation: "Följ upp loggning",
          tlp: "TLP:AMBER",
          approval: "Approved",
          ...pub,
        },
        ti,
      );
      add("time", "Utredning", {
        ticket,
        team: "SOC",
        person: "soc",
        day: date(now),
        minutes: 145,
        billable: "Yes",
        state: "Approved",
        service: "SOC",
      });
      add("delivery", "Månadsrapport", {
        period: date(now).slice(0, 7),
        service: "SOC",
        hours: 2.4,
        summary: "Incidentarbete",
        ...pub,
      });
      if (n === 1)
        exec(
          "insert into requests(cid,requester,ticket,started,ended,purpose) values(?,?,?,?,?,?)",
          cid,
          k,
          ticket,
          zero,
          zero + day,
          "Underlag för intern övningsrevision",
        );
    }
    const red = incident(
      "C01",
      "Övning Vintergatan · namngiven grupp",
      "TLP:RED",
    );
    record(red, "restricted.example", "Lab", false);
    for (const cid of [null, "C01", "C03"]) {
      const t = local(now + day / 2).slice(0, 10);
      activity(
        admin,
        {
          cid,
          title: cid ? "Kvartalsdialog · " + cid : "Analysövning · intern",
          type: cid ? "Service review" : "Exercise",
          status: "Confirmed",
          zone: "Europe/Stockholm",
          team: "SOC",
          owner: "sdm",
          start: t + "T11:00",
          end: t + "T12:00",
          rule: "monthly",
          count: 6,
          shared: cid ? "yes" : "",
          approve: "yes",
          description: "Intern avstämning av arbetsbelastning",
          publicNote: cid ? "Genomgång av leverans och svarstider." : "",
        },
        (fn) => fn(),
      );
    }
    exec("insert into settings values('isolated-exercise','1')");
  });
  fs.writeFileSync(
    root + "/konton.json",
    JSON.stringify(credentials, null, 2),
    { mode: 0o600 },
  );
  exerciseGroups();
  tick();
}
