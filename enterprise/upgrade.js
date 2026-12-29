// Called once per database, under the same verified pre-upgrade snapshot as v8.
export function upgrade(db) {
  if (db.prepare("pragma user_version").get().user_version !== 8) return;
  db.exec(`begin immediate;
 create table internal_origin(record integer primary key references records,cid text,canonical integer references records,state text);
 create table overrides(id integer primary key,shift integer references records,person text references users,start integer,end integer,reason text,author text,approver text,version integer,cancelled integer default 0);
 create index override_time on overrides(shift,start,end);
 create table calendar_policy(id integer primary key,zone text,custom text,swedish integer);
 insert into calendar_policy values(1,'Europe/Stockholm','{}',1);
 create table communications(id integer primary key,author text references users,kind text,global integer,version integer,revoked integer default 0);
 create table editions(message integer references communications,version integer,editor text,at integer,start integer,end integer,data text,status text,email integer,primary key(message,version));
 create table audience(message integer,version integer,cid text references customers,primary key(message,version,cid),foreign key(message,version) references editions);
 create table receipts_ui(message integer,version integer,cid text references customers,person text references users,seen integer,ack integer,reminded integer,primary key(message,version,person),foreign key(message,version) references editions);
 create table distribution(message integer,version integer,cid text,person text,state text,next integer,attempts integer default 0,primary key(message,version,cid,person),foreign key(message,version) references editions);
 create table access_groups(id integer primary key,title text,cid text references customers,permissions text,archived integer default 0,version integer);
 create table access_members(gid integer references access_groups,name text references users,primary key(gid,name));
 create table activities(id integer primary key,cid text references customers,ticket integer references tickets,series integer references activities,instance integer,owner text references users,start integer,end integer,version integer,data text,shared integer,unique(series,instance));
 create table planning_history(kind text,object integer,version integer,actor text,at integer,data text,primary key(kind,object,version));
 create table reminders(activity integer,instance integer,person text,at integer,primary key(activity,instance,person));
 `);
  const all = db
      .prepare(
        "select * from records where kind in ('skill','shift') order by id",
      )
      .all(),
    seen = new Map();
  for (const x of all) {
    const key = JSON.stringify([
      x.kind,
      x.data,
      x.owner,
      x.title,
      x.ticket,
      x.author,
      x.version,
    ]);
    const canonical = (x.version === 1 && seen.get(key)) || x.id;
    seen.set(key, canonical);
    const d = JSON.parse(x.data);
    const conflict =
      x.ticket ||
      (x.kind === "shift" &&
        all.some((y) => {
          if (
            y.kind !== x.kind ||
            y.id === x.id ||
            (key ===
              JSON.stringify([
                y.kind,
                y.data,
                y.owner,
                y.title,
                y.ticket,
                y.author,
                y.version,
              ]) &&
              y.version === 1)
          )
            return false;
          const t = JSON.parse(y.data);
          return (
            t.status === "Approved" &&
            d.status === "Approved" &&
            t.person === d.person &&
            d.start < t.end &&
            t.start < d.end
          );
        }));
    db.prepare("insert into internal_origin values(?,?,?,?)").run(
      x.id,
      x.cid,
      canonical,
      canonical !== x.id ? "duplicate" : conflict ? "review" : "mapped",
    );
  }
  db.exec(
    "update records set cid=null,published=0 where id in(select record from internal_origin) and ticket is null;pragma user_version=9;commit",
  );
}

// Preserve each delivery attempt independently of the portal acknowledgement.
export function upgradeChannels(db) {
  if (db.prepare("pragma user_version").get().user_version !== 9) return;
  db.exec(`begin immediate;
 create table alert_intake(cid text references customers,policy integer references records,external text,ticket integer unique references tickets,at integer,actor text,primary key(cid,policy,external));
 create table channel_jobs(job integer references jobs,attempt integer,channel text,policy integer references records,version integer,state text,tries integer default 0,next integer,primary key(job,attempt,channel));
 create table channel_sink(job integer,attempt integer,channel text,at integer,payload text,primary key(job,attempt,channel),foreign key(job,attempt,channel) references channel_jobs);
 pragma user_version=10;
 commit;`);
}

export function upgradeWatches(db) {
  if (db.prepare("pragma user_version").get().user_version !== 10) return;
  db.exec(`begin immediate;
 create table watch_routes(person text references users,cid text references customers,node text,channel text check(channel in ('Email','Chat')),primary key(person,cid,node));
 create table watch_items(alert integer references alerts,signal integer references signals,person text references users,subscription text references users,audience text not null,primary key(person,signal));
 create index watch_by_alert on watch_items(alert);
 create table watch_groups(k text primary key,alert integer unique references alerts);
 create table watch_outbox(alert integer primary key references alerts,signal integer references signals,channel text,state text,tries integer default 0,next integer,delivered integer);
 create index watch_pending on watch_outbox(state,next);
 pragma user_version=11;
 commit;`);
}
