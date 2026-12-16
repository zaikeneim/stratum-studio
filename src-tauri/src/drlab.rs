//! Backup Validation Lab (SPEC §4.15): real backup and restore of synthetic data in throw-away
//! local containers, with integrity checks and RPO/RTO measured from timestamps.
//!
//! Safety:
//! - only `docker`, with arguments built here (SQL and scripts are constants plus validated numbers);
//! - containers run with `--network none` and publish no ports: nothing can reach them, and they
//!   cannot reach anything; trust authentication is therefore confined to the container;
//! - every container and volume carries the label `stratum.drlab=<run>` and is removed at the end,
//!   also when a step fails;
//! - one audit line per command in `audit/drlab-YYYY-MM.jsonl`.

use crate::dr::{Check, Run};
use crate::exec;
use crate::lab::Env;
use serde::Serialize;
use serde_json::json;
use std::time::{Duration, Instant};

pub const PG_IMAGE: &str = "postgres:17";
pub const MONGO_IMAGE: &str = "mongo:8.0";
pub const ROWS: &[u64] = &[1_000, 10_000, 100_000, 1_000_000];
const LONG: Duration = Duration::from_secs(900);
const SHORT: Duration = Duration::from_secs(60);
const AFTER_BACKUP: u64 = 5;

#[derive(Debug, Serialize)]
pub struct Doctor {
    pub docker: Option<String>,
    pub daemon: bool,
    /// (image, present locally)
    pub images: Vec<(String, bool)>,
    pub problems: Vec<String>,
}

/// Docker CLI runner shared by the labs: progress to the UI, one audit line per command,
/// resources labelled `stratum.<mode>=<label>`.
pub(crate) struct Docker<'a> {
    pub(crate) env: &'a Env<'a>,
    pub(crate) mode: &'static str,
    pub(crate) label: String,
    pub(crate) log: Vec<String>,
}

impl Docker<'_> {
    pub(crate) fn run(&mut self, args: &[&str], timeout: Duration) -> Result<exec::Output, String> {
        let args: Vec<String> = args.iter().map(|s| s.to_string()).collect();
        let shown = exec::display("docker", &args);
        let short: String = if shown.chars().count() > 180 { format!("{}…", shown.chars().take(180).collect::<String>()) } else { shown.clone() };
        (self.env.log)(&format!("$ {short}"));
        let out = exec::run("docker", &args, None, &[], timeout)?;
        let line = format!("{short}  → {} in {} ms", out.code.map(|c| c.to_string()).unwrap_or_else(|| "timeout".into()), out.elapsed.as_millis());
        self.log.push(line);
        if out.code != Some(0) {
            (self.env.log)(&exec::last_lines(&out.text(), 6));
        }
        let fields = json!({ "run": self.label, "command": short, "exit": out.code, "ms": out.elapsed.as_millis() as u64 });
        if let Err(e) = exec::audit(self.env.workspace, self.mode, fields) {
            (self.env.log)(&e);
        }
        Ok(out)
    }

    /// stdout of a command that must succeed.
    pub(crate) fn ok(&mut self, args: &[&str], timeout: Duration, what: &str) -> Result<String, String> {
        let out = self.run(args, timeout)?;
        out.ok(what)?;
        Ok(out.stdout.trim().to_string())
    }

    fn name(&self, role: &str) -> String {
        format!("stratum-{}-{}-{role}", self.mode, self.label)
    }

    fn label_arg(&self) -> String {
        format!("stratum.{}={}", self.mode, self.label)
    }

    /// Removes every container and volume of this run.
    fn cleanup(&mut self) {
        let filter = format!("label={}", self.label_arg());
        if let Ok(ids) = self.ok(&["ps", "-aq", "--filter", &filter], SHORT, "elenco container") {
            for id in ids.lines().filter(|l| !l.is_empty()) {
                let _ = self.run(&["rm", "-f", "-v", id], SHORT);
            }
        }
        if let Ok(vols) = self.ok(&["volume", "ls", "-q", "--filter", &filter], SHORT, "elenco volumi") {
            for v in vols.lines().filter(|l| !l.is_empty()) {
                let _ = self.run(&["volume", "rm", "-f", v], SHORT);
            }
        }
    }

    fn wait(&mut self, what: &str, timeout: Duration, mut ready: impl FnMut(&mut Self) -> bool) -> Result<(), String> {
        let start = Instant::now();
        while start.elapsed() < timeout {
            if ready(self) {
                return Ok(());
            }
            std::thread::sleep(Duration::from_millis(500));
        }
        Err(format!("{what}: non pronto entro {} s", timeout.as_secs()))
    }
}

pub fn doctor(env: &Env) -> Doctor {
    let mut d = Docker { env, mode: "drlab", label: "doctor".into(), log: vec![] };
    let docker = d.ok(&["version", "--format", "{{.Client.Version}}"], SHORT, "docker").ok();
    let daemon = d.ok(&["info", "--format", "{{.ServerVersion}}"], SHORT, "docker info").is_ok_and(|v| !v.is_empty());
    let images = [PG_IMAGE, MONGO_IMAGE]
        .iter()
        .map(|i| (i.to_string(), daemon && d.run(&["image", "inspect", "--format", "{{.Id}}", i], SHORT).is_ok_and(|o| o.code == Some(0))))
        .collect::<Vec<_>>();
    let mut problems = vec![];
    if docker.is_none() {
        problems.push("Docker non trovato: serve Docker Desktop o Docker Engine.".into());
    } else if !daemon {
        problems.push("Il demone Docker non risponde: avvia Docker Desktop e riprova.".into());
    }
    for (i, present) in &images {
        if daemon && !present {
            problems.push(format!("Immagine {i} non presente: sarà scaricata da Docker Hub al primo avvio dello scenario."));
        }
    }
    Doctor { docker, daemon, images, problems }
}

/// Timestamps come back from the database and go into SQL/JS: accept only their characters.
fn timestamp_ok(ts: &str) -> bool {
    !ts.is_empty() && ts.len() < 40 && ts.chars().all(|c| c.is_ascii_digit() || " -:.+TZ".contains(c))
}

fn check(name: &str, expected: &str, observed: &str) -> Check {
    Check { name: name.into(), expected: expected.into(), observed: observed.into(), ok: expected == observed }
}

const CHECK_NAMES: &[&str] = &[
    "Clienti (conteggio)", "Ordini (conteggio)", "Checksum clienti", "Checksum ordini", "Ordini senza cliente (integrità referenziale)",
    "Indici", "Permessi (ruolo app_reader)", "Test funzionale (ordini di clienti con id pari: numero:somma)",
];

fn integrity(before: &[String], after: &[String]) -> Vec<Check> {
    CHECK_NAMES.iter().enumerate().map(|(i, n)| check(n, before.get(i).map(String::as_str).unwrap_or("?"), after.get(i).map(String::as_str).unwrap_or("assente"))).collect()
}

/// Runs a scenario end to end. Never panics; failures end up in `Run::error`.
pub fn run(env: &Env, scenario: &str, rows: u64) -> Run {
    let label = exec::utc_now().1.replace([':', '-'], "").to_lowercase();
    let mut d = Docker { env, mode: "drlab", label, log: vec![] };
    let mut r = Run { scenario: match scenario { "pg-pitr" => "pg-pitr", "mongo-dump-oplog" => "mongo-dump-oplog", _ => "pg-dump" }, executed_at: exec::utc_now().1, rows, ..Default::default() };
    if !ROWS.contains(&rows) {
        r.error = Some(format!("dimensione del dataset non prevista: {rows}"));
        return r;
    }
    if let Ok(info) = d.ok(&["info", "--format", "{{.NCPU}} {{.MemTotal}} {{.ServerVersion}}"], SHORT, "docker info") {
        let parts: Vec<&str> = info.split_whitespace().collect();
        r.cpus = parts.first().unwrap_or(&"?").to_string();
        r.memory_gb = parts.get(1).and_then(|m| m.parse::<f64>().ok()).map(|b| format!("{:.1}", b / 1_073_741_824.0)).unwrap_or_default();
        r.docker_version = parts.get(2).unwrap_or(&"?").to_string();
    } else {
        r.error = Some("Docker non disponibile: avvia Docker Desktop e riprova.".into());
        r.log = d.log;
        return r;
    }
    let result = match r.scenario {
        "pg-pitr" => pg_pitr(&mut d, &mut r),
        "mongo-dump-oplog" => mongo_dump(&mut d, &mut r),
        _ => pg_dump(&mut d, &mut r),
    };
    if let Err(e) = result {
        (env.log)(&format!("Errore: {e}"));
        r.error = Some(e);
    }
    d.cleanup();
    r.log = std::mem::take(&mut d.log);
    r
}

// ------------------------------------------------------------------ PostgreSQL

fn psql(d: &mut Docker, container: &str, db: &str, sql: &[&str], timeout: Duration) -> Result<Vec<String>, String> {
    let mut args = vec!["exec", container, "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-At", "-d", db];
    for s in sql {
        args.push("-c");
        args.push(s);
    }
    Ok(d.ok(&args, timeout, "psql")?.lines().map(String::from).collect())
}

fn pg_dataset(rows: u64) -> String {
    let k = (rows / 10).max(1);
    format!("create table customers(id int primary key, name text not null, created date not null);
insert into customers select i, 'cliente-' || i, date '2024-01-01' + (i % 365) from generate_series(1, {k}) i;
create table orders(id bigint primary key, customer_id int not null references customers(id), amount numeric(10,2) not null, note text);
insert into orders select i, 1 + (i % {k}), ((i * 7919) % 100000) / 100.0, md5(i::text) from generate_series(1, {rows}) i;
create index orders_customer_idx on orders(customer_id);
create table markers(id serial primary key, ts timestamptz not null default clock_timestamp());
do $$ begin create role app_reader; exception when duplicate_object then null; end $$;
grant select on orders, customers to app_reader;")
}

const PG_STATE: &[&str] = &[
    "select count(*) from customers",
    "select count(*) from orders",
    "select md5(string_agg(c::text, ',' order by id)) from customers c",
    "select md5(string_agg(o::text, ',' order by id)) from orders o",
    "select count(*) from orders o left join customers c on c.id = o.customer_id where c.id is null",
    "select string_agg(indexname, ',' order by indexname) from pg_indexes where schemaname = 'public'",
    "select has_table_privilege('app_reader', 'orders', 'select')",
    "select count(*) || ':' || coalesce(sum(amount), 0) from orders join customers on customers.id = orders.customer_id where customers.id % 2 = 0",
];

fn pg_start(d: &mut Docker, role: &str, extra: &[&str], args: &[&str]) -> Result<String, String> {
    let name = d.name(role);
    let label = d.label_arg();
    let mut a = vec!["run", "-d", "--name", &name, "--label", &label, "--network", "none", "-e", "POSTGRES_HOST_AUTH_METHOD=trust"];
    a.extend_from_slice(extra);
    a.push(PG_IMAGE);
    a.extend_from_slice(args);
    d.ok(&a, LONG, "avvio PostgreSQL")?;
    Ok(name)
}

fn pg_wait_init(d: &mut Docker, c: &str) -> Result<(), String> {
    d.wait("PostgreSQL", Duration::from_secs(120), |d| {
        d.run(&["logs", c], SHORT).is_ok_and(|o| o.text().contains("init process complete"))
            && d.run(&["exec", c, "pg_isready", "-U", "postgres"], SHORT).is_ok_and(|o| o.code == Some(0))
    })
}

fn pg_prepare(d: &mut Docker, r: &mut Run, c: &str) -> Result<Vec<String>, String> {
    pg_wait_init(d, c)?;
    r.server_version = psql(d, c, "postgres", &["show server_version"], SHORT)?.join(" ");
    r.tool_version = d.ok(&["exec", c, "pg_dump", "--version"], SHORT, "pg_dump")?;
    psql(d, c, "postgres", &["create database app"], SHORT)?;
    psql(d, c, "app", &[&pg_dataset(r.rows)], LONG)?;
    r.dataset_bytes = psql(d, c, "app", &["select pg_database_size('app')"], SHORT)?.join("").parse().unwrap_or(0);
    let state = psql(d, c, "app", PG_STATE, LONG)?;
    psql(d, c, "app", &["insert into markers default values", "insert into markers default values", "insert into markers default values"], SHORT)?;
    Ok(state)
}

fn pg_markers_after(d: &mut Docker, c: &str) -> Result<(), String> {
    let sql: Vec<&str> = (0..AFTER_BACKUP).flat_map(|_| ["select pg_sleep(0.3)", "insert into markers default values"]).collect();
    psql(d, c, "app", &sql, SHORT).map(|_| ())
}

/// (RPO seconds, markers restored) relative to the event timestamp.
fn pg_loss(d: &mut Docker, c: &str, event: &str) -> Result<(f64, u64), String> {
    let sql = format!("select extract(epoch from (timestamptz '{event}' - max(ts))) || ' ' || count(*) from markers");
    let out = psql(d, c, "app", &[&sql], SHORT)?.join("");
    let mut p = out.split_whitespace();
    let rpo = p.next().and_then(|x| x.parse().ok()).ok_or("RPO non misurabile: marker assenti")?;
    Ok((rpo, p.next().and_then(|x| x.parse().ok()).unwrap_or(0)))
}

fn pg_dump(d: &mut Docker, r: &mut Run) -> Result<(), String> {
    r.image = PG_IMAGE.into();
    let c = pg_start(d, "pg", &[], &[])?;
    let before = pg_prepare(d, r, &c)?;
    let written_before = 3;

    let t = Instant::now();
    d.ok(&["exec", &c, "pg_dump", "-U", "postgres", "-Fc", "-f", "/tmp/app.dump", "app"], LONG, "pg_dump")?;
    r.backup_seconds = t.elapsed().as_secs_f64();
    r.backup_bytes = d.ok(&["exec", &c, "stat", "-c", "%s", "/tmp/app.dump"], SHORT, "dimensione backup")?.parse().unwrap_or(0);
    pg_markers_after(d, &c)?;
    r.writes_after_backup = AFTER_BACKUP;

    // The event: the database is lost. RTO starts here.
    let event = psql(d, &c, "postgres", &["select clock_timestamp()"], SHORT)?.join("");
    let t0 = Instant::now();
    psql(d, &c, "postgres", &["drop database app with (force)"], SHORT)?;
    if !timestamp_ok(&event) {
        return Err(format!("timestamp inatteso: {event}"));
    }

    let t = Instant::now();
    psql(d, &c, "postgres", &["create database app"], SHORT)?;
    d.ok(&["exec", &c, "pg_restore", "-U", "postgres", "-d", "app", "-j", "2", "--exit-on-error", "/tmp/app.dump"], LONG, "pg_restore")?;
    r.restore_seconds = t.elapsed().as_secs_f64();
    let after = psql(d, &c, "app", PG_STATE, LONG)?;
    r.checks = integrity(&before, &after);
    if r.checks.last().is_some_and(|c| c.ok) {
        r.rto_measured_seconds = Some(t0.elapsed().as_secs_f64());
    }
    let (rpo, restored) = pg_loss(d, &c, &event)?;
    r.rpo_observed_seconds = Some(rpo);
    r.lost_writes = Some((written_before + AFTER_BACKUP).saturating_sub(restored));
    r.checks.push(check("Scritture confermate prima del backup presenti", &written_before.to_string(), &restored.to_string()));
    r.limits.push("Backup scritto nello stesso container del database: il test valida procedura, integrità e tempi, non la separazione dello storage.".into());
    r.limits.push("Ripristino nella stessa istanza dopo la perdita del database: il tempo di provisioning di una nuova istanza non è incluso nell'RTO.".into());
    Ok(())
}

fn pg_pitr(d: &mut Docker, r: &mut Run) -> Result<(), String> {
    r.image = PG_IMAGE.into();
    let vol = d.name("base");
    let label = d.label_arg();
    d.ok(&["volume", "create", "--label", &label, &vol], SHORT, "volume")?;
    let mount = format!("{vol}:/base");
    d.ok(&["run", "--rm", "--label", &label, "--network", "none", "-v", &mount, "--entrypoint", "sh", PG_IMAGE, "-c",
        "mkdir -p /base/archive /base/data && chown -R postgres:postgres /base && chmod 700 /base/data"], SHORT, "preparazione volume")?;
    let a = pg_start(d, "primary", &["-v", &mount], &["-c", "wal_level=replica", "-c", "archive_mode=on",
        "-c", "archive_command=test ! -f /base/archive/%f && cp %p /base/archive/%f", "-c", "archive_timeout=60"])?;
    let before = pg_prepare(d, r, &a)?;
    r.tool_version = d.ok(&["exec", &a, "pg_basebackup", "--version"], SHORT, "pg_basebackup")?;

    let t = Instant::now();
    d.ok(&["exec", "-u", "postgres", &a, "pg_basebackup", "-D", "/base/data", "-Fp", "-Xs", "-c", "fast"], LONG, "pg_basebackup")?;
    r.backup_seconds = t.elapsed().as_secs_f64();
    r.backup_bytes = d.ok(&["exec", &a, "du", "-sb", "/base/data"], SHORT, "dimensione backup")?.split_whitespace().next().and_then(|x| x.parse().ok()).unwrap_or(0);
    // Writes after the base backup: WAL archiving must bring them back.
    pg_markers_after(d, &a)?;
    r.writes_after_backup = AFTER_BACKUP;

    // The event: a table dropped by mistake. Recovery target: just before it.
    let event = psql(d, &a, "app", &["select clock_timestamp()"], SHORT)?.join("");
    let t0 = Instant::now();
    psql(d, &a, "app", &["drop table orders"], SHORT)?;
    if !timestamp_ok(&event) {
        return Err(format!("timestamp inatteso: {event}"));
    }
    let archived = |d: &mut Docker| psql(d, &a, "postgres", &["select archived_count from pg_stat_archiver"], SHORT).ok().and_then(|o| o.join("").parse::<u64>().ok()).unwrap_or(0);
    let count = archived(d);
    psql(d, &a, "postgres", &["select pg_switch_wal()"], SHORT)?;
    d.wait("archiviazione WAL", Duration::from_secs(60), |d| archived(d) > count)?;
    d.ok(&["stop", &a], SHORT, "arresto primario")?;

    let t = Instant::now();
    d.ok(&["run", "--rm", "--label", &label, "--network", "none", "-v", &mount, "--entrypoint", "sh", PG_IMAGE, "-c",
        "touch /base/data/recovery.signal && chown postgres:postgres /base/data/recovery.signal"], SHORT, "recovery.signal")?;
    let target = format!("recovery_target_time={event}");
    let b = pg_start(d, "restored", &["-v", &mount, "-e", "PGDATA=/base/data"], &["-c", "restore_command=cp /base/archive/%f %p", "-c", &target, "-c", "recovery_target_action=promote"])?;
    d.wait("recovery", Duration::from_secs(300), |d| psql(d, &b, "postgres", &["select pg_is_in_recovery()"], SHORT).is_ok_and(|o| o.join("") == "f"))?;
    r.restore_seconds = t.elapsed().as_secs_f64();
    let after = psql(d, &b, "app", PG_STATE, LONG)?;
    r.checks = integrity(&before, &after);
    if r.checks.last().is_some_and(|c| c.ok) {
        r.rto_measured_seconds = Some(t0.elapsed().as_secs_f64());
    }
    let (rpo, restored) = pg_loss(d, &b, &event)?;
    r.rpo_observed_seconds = Some(rpo);
    let written = 3 + AFTER_BACKUP;
    r.lost_writes = Some(written.saturating_sub(restored));
    r.checks.push(check("Scritture confermate prima dell'evento presenti (WAL)", &written.to_string(), &restored.to_string()));
    let logs = d.run(&["logs", &b], SHORT).map(|o| o.text()).unwrap_or_default();
    r.checks.push(Check { name: "Recovery fermato al punto richiesto".into(), expected: "recovery stopping before commit".into(),
        observed: if logs.contains("recovery stopping before commit") { "recovery stopping before commit".into() } else { "messaggio assente nei log".into() },
        ok: logs.contains("recovery stopping before commit") });
    r.limits.push("Archivio WAL e base backup sullo stesso volume locale: il test valida la procedura di PITR, non la separazione dello storage.".into());
    r.limits.push("L'RTO include l'attesa dell'archiviazione dell'ultimo segmento WAL e l'avvio della nuova istanza.".into());
    Ok(())
}

// ------------------------------------------------------------------ MongoDB

fn mongosh(d: &mut Docker, c: &str, script: &str, timeout: Duration) -> Result<Vec<String>, String> {
    Ok(d.ok(&["exec", c, "mongosh", "--quiet", "app", "--eval", script], timeout, "mongosh")?.lines().map(String::from).collect())
}

fn mongo_dataset(rows: u64) -> String {
    let k = (rows / 10).max(1);
    format!("const n={rows},k={k};
for(let s=1;s<=k;s+=5000){{const b=[];for(let i=s;i<Math.min(s+5000,k+1);i++)b.push({{_id:i,name:'cliente-'+i,created:new Date(Date.UTC(2024,0,1+(i%365)))}});db.customers.insertMany(b);}}
for(let s=1;s<=n;s+=5000){{const b=[];for(let i=s;i<Math.min(s+5000,n+1);i++)b.push({{_id:i,customer_id:1+(i%k),amount:((i*7919)%100000)/100,note:'n'+i}});db.orders.insertMany(b);}}
db.orders.createIndex({{customer_id:1}},{{name:'orders_customer_idx'}});
db.createCollection('markers');
print(db.stats().dataSize);")
}

const MONGO_STATE: &str = "const H=c=>{const h=require('crypto').createHash('sha256');db.getCollection(c).find().sort({_id:1}).forEach(d=>h.update(EJSON.stringify(d)));return h.digest('hex')};
const L={$lookup:{from:'customers',localField:'customer_id',foreignField:'_id',as:'c'}};
print(db.customers.countDocuments());print(db.orders.countDocuments());print(H('customers'));print(H('orders'));
print((db.orders.aggregate([L,{$match:{c:{$size:0}}},{$count:'n'}]).toArray()[0]||{n:0}).n);
print(db.orders.getIndexes().map(i=>i.name).sort().join(','));
print('non applicabile');
const r=db.orders.aggregate([L,{$unwind:'$c'},{$match:{'c._id':{$mod:[2,0]}}},{$group:{_id:null,n:{$sum:1},s:{$sum:'$amount'}}}]).toArray()[0]||{n:0,s:0};
print(r.n+':'+r.s.toFixed(2));";

fn mongo_dump(d: &mut Docker, r: &mut Run) -> Result<(), String> {
    r.image = MONGO_IMAGE.into();
    let c = d.name("mongo");
    let label = d.label_arg();
    d.ok(&["run", "-d", "--name", &c, "--label", &label, "--network", "none", MONGO_IMAGE, "--replSet", "rs0"], LONG, "avvio MongoDB")?;
    d.wait("MongoDB", Duration::from_secs(120), |d| d.run(&["exec", &c, "mongosh", "--quiet", "--eval", "db.runCommand({ping:1}).ok"], SHORT).is_ok_and(|o| o.code == Some(0)))?;
    d.ok(&["exec", &c, "mongosh", "--quiet", "--eval", "rs.initiate({_id:'rs0',members:[{_id:0,host:'localhost:27017'}]}).ok"], SHORT, "replica set")?;
    d.wait("primary", Duration::from_secs(60), |d| d.run(&["exec", &c, "mongosh", "--quiet", "--eval", "db.hello().isWritablePrimary"], SHORT).is_ok_and(|o| o.stdout.trim() == "true"))?;
    r.server_version = mongosh(d, &c, "print(db.version())", SHORT)?.join("");
    r.tool_version = d.ok(&["exec", &c, "mongodump", "--version"], SHORT, "mongodump")?.lines().next().unwrap_or_default().to_string();
    r.dataset_bytes = mongosh(d, &c, &mongo_dataset(r.rows), LONG)?.last().and_then(|x| x.parse().ok()).unwrap_or(0);
    let before = mongosh(d, &c, MONGO_STATE, LONG)?;
    mongosh(d, &c, "for(let i=0;i<3;i++)db.markers.insertOne({ts:new Date()})", SHORT)?;
    let written_before = 3;

    let t = Instant::now();
    d.ok(&["exec", &c, "mongodump", "--quiet", "--oplog", "--gzip", "--archive=/tmp/dump.gz"], LONG, "mongodump")?;
    r.backup_seconds = t.elapsed().as_secs_f64();
    r.backup_bytes = d.ok(&["exec", &c, "stat", "-c", "%s", "/tmp/dump.gz"], SHORT, "dimensione backup")?.parse().unwrap_or(0);
    mongosh(d, &c, &format!("for(let i=0;i<{AFTER_BACKUP};i++){{sleep(300);db.markers.insertOne({{ts:new Date()}})}}"), SHORT)?;
    r.writes_after_backup = AFTER_BACKUP;

    let event = mongosh(d, &c, "print(new Date().toISOString())", SHORT)?.join("");
    let t0 = Instant::now();
    mongosh(d, &c, "db.dropDatabase()", SHORT)?;
    if !timestamp_ok(&event) {
        return Err(format!("timestamp inatteso: {event}"));
    }

    let t = Instant::now();
    d.ok(&["exec", &c, "mongorestore", "--quiet", "--oplogReplay", "--gzip", "--archive=/tmp/dump.gz"], LONG, "mongorestore")?;
    r.restore_seconds = t.elapsed().as_secs_f64();
    let after = mongosh(d, &c, MONGO_STATE, LONG)?;
    r.checks = integrity(&before, &after);
    if r.checks.last().is_some_and(|c| c.ok) {
        r.rto_measured_seconds = Some(t0.elapsed().as_secs_f64());
    }
    let loss = mongosh(d, &c, &format!("const m=db.markers.find().sort({{ts:-1}}).limit(1).toArray()[0];print(m?(new Date('{event}')-m.ts)/1000:'');print(db.markers.countDocuments())"), SHORT)?;
    let rpo: f64 = loss.first().and_then(|x| x.parse().ok()).ok_or("RPO non misurabile: marker assenti")?;
    let restored: u64 = loss.get(1).and_then(|x| x.parse().ok()).unwrap_or(0);
    r.rpo_observed_seconds = Some(rpo);
    r.lost_writes = Some((written_before + AFTER_BACKUP).saturating_sub(restored));
    r.checks.push(check("Scritture confermate prima del backup presenti", &written_before.to_string(), &restored.to_string()));
    r.limits.push("Replica set a un solo membro: valida mongodump/mongorestore con oplog, non un cluster sharded (che richiede snapshot coordinati).".into());
    r.limits.push("Backup scritto nello stesso container: il test valida procedura, integrità e tempi, non la separazione dello storage.".into());
    r.limits.push("Utenti e ruoli non verificati: l'istanza di laboratorio non usa l'autenticazione.".into());
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn timestamps_and_checks_are_strict() {
        assert!(timestamp_ok("2026-12-15 20:57:56.161509+00"));
        assert!(timestamp_ok("2026-12-15T20:58:18.340Z"));
        assert!(!timestamp_ok("2026'; drop table x; --"));
        assert!(!timestamp_ok(""));
        let before: Vec<String> = ["100", "1000", "a", "b", "0", "i", "t", "10:5.00"].iter().map(|s| s.to_string()).collect();
        let mut after = before.clone();
        assert!(integrity(&before, &after).iter().all(|c| c.ok));
        after[3] = "c".into();
        after.pop();
        let checks = integrity(&before, &after);
        assert!(!checks[3].ok && !checks[7].ok && checks[7].observed == "assente");
        assert!(pg_dataset(1000).contains("generate_series(1, 100)") && pg_dataset(1000).contains("generate_series(1, 1000)"));
    }

    /// Real containers: `cargo test --lib drlab -- --ignored` with Docker running.
    #[test]
    #[ignore]
    fn scenarios_restore_synthetic_data_and_measure_objectives() {
        let dir = tempfile::tempdir().unwrap();
        let log = |l: &str| eprintln!("{l}");
        let env = Env { data_dir: dir.path(), workspace: dir.path(), log: &log };
        for s in ["pg-dump", "pg-pitr", "mongo-dump-oplog"] {
            let r = run(&env, s, 1000);
            assert!(r.error.is_none(), "{s}: {:?}", r.error);
            assert!(r.checks.iter().all(|c| c.ok), "{s}: {:?}", r.checks);
            assert!(r.rpo_observed_seconds.unwrap() > 0.0 && r.rto_measured_seconds.unwrap() > 0.0);
            if s == "pg-pitr" {
                assert_eq!(r.lost_writes, Some(0), "PITR recovers writes after the base backup");
            } else {
                assert_eq!(r.lost_writes, Some(AFTER_BACKUP), "a dump loses what came after it");
            }
        }
    }
}
