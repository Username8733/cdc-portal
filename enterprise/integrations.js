import {
  cap,
  covers,
  visible,
  read,
  exec,
  get,
  query,
  log,
  must,
} from "./security.js";
import { active, listFor } from "./model.js";
import { transaction, allowed, event, priorities, extract } from "../store.js";
import { mailboxHealth } from "../connector.js";
import { channelMode } from "./channels.js";

const accepts = (p) =>
  p &&
  active(p.d) &&
  ["SIEM", "EDR"].includes(p.d.provider) &&
  ["Fixture", "Live"].includes(p.d.mode) &&
  p.d.intake === "Yes";
function manage(u, cid) {
  must(
    cid &&
      read(u) &&
      !u.cid &&
      cap(u, "connect") &&
      cap(u, "profile") &&
      covers(u, cid, "*"),
    403,
  );
  return listFor(u, cid, "adapter");
}
const canImport = (u) =>
  cap(u, "acl") && allowed(u, "create") && allowed(u, "work");
export function attachIntegrations(router, { opened, view, go, field }) {
  router.get("/integrations", (r, s) => {
    const cid = r.query.cid || s.locals.customers[0]?.cid;
    const policies = manage(r.u, cid).map((x) => ({
      ...x,
      last: get(
        "select at,status from connector_checks where policy=? and version=? order by at desc limit 1",
        x.id,
        x.version,
      ),
    }));
    const recent = query(
      "select i.external,i.at,t.id,t.title from alert_intake i join permitted t on t.id=i.ticket where i.cid=? order by i.at desc limit 25",
      cid,
    );
    const results = query(
      "select q.channel,q.state,count(*) as n from channel_jobs q join jobs j on j.id=q.job join permitted t on t.id=j.ticket where t.cid=? group by q.channel,q.state",
      cid,
    );
    log("integration.read", "", cid);
    view(s, "integrations", {
      cid,
      policies,
      results,
      recent,
      importers: canImport(r.u) ? policies.filter(accepts) : [],
      mail: mailboxHealth(cid),
      channelMode,
    });
  });
  router.post(["/integrations/intake", "/api/integrations/intake"], (r, s) => {
    const b = r.body,
      u = r.u,
      cid = b.cid;
    const policy = manage(u, cid).find((x) => x.id === +b.policy);
    must(canImport(u) && accepts(policy), 403);
    must(policy.version === +b.version, 409);
    const external = field(b.external, 96);
    must(
      /^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(external) &&
        Object.hasOwn(priorities, b.severity),
    );
    const title = field(b.title, 160),
      description = field(b.description, 10000);
    const now = Date.now(),
      customer = get("select * from customers where cid=?", cid);
    const id = transaction(() => {
      const prev = get(
        "select ticket from alert_intake where cid=? and policy=? and external=?",
        cid,
        policy.id,
        external,
      );
      if (prev) {
        must(visible(u, prev.ticket), 404);
        log("alert.duplicate", policy.id, cid, prev.ticket);
        return prev.ticket;
      }
      const id = exec(
        "insert into tickets(cid,title,description,kind,team,owner,priority,status,created,replyDue,due) values(?,?,?,'Rapport','SOC','',?,'New',?,?,?)",
        cid,
        title,
        description,
        b.severity,
        now,
        now + customer.response * 3600000,
        now + customer.resolution * 3600000,
      ).lastInsertRowid;
      exec("insert into classification values(?,'TLP:RED','')", id);
      opened(id, u, { tlp: "TLP:RED", severity: b.severity, mission: "SOC" });
      exec(
        "insert into alert_intake values(?,?,?,?,?,?)",
        cid,
        policy.id,
        external,
        id,
        now,
        u.name,
      );
      const source = policy.d.provider + " · " + policy.d.mode;
      event(id, u.name, source + " · " + external, 1, now);
      extract(id, description, source);
      log("alert.intake", policy.id, cid, id);
      return id;
    });
    const path = "/cases/" + id;
    if (r.path.startsWith("/api/")) return s.json({ id, url: "/poc" + path });
    go(s, path);
  });
}
