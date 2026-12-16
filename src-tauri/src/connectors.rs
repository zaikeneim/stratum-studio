//! Live Discovery connectors added in v0.9 (SPEC §4.9): PostgreSQL, MongoDB, RabbitMQ, Rancher, AWS.
//!
//! Same rules as Kubernetes and SonarQube: fixed read-only requests chosen here, never from the UI;
//! credentials from the OS keychain (or, for AWS, the user's own CLI profile); results rebuilt from an
//! allowlist of fields; one audit line per request, without credentials.

use crate::discovery::{self, loopback, Connection, Http};
use crate::exec;
use crate::infra::Lint;
use serde::Serialize;
use serde_json::{json, Value};
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};

pub fn run(root: &Path, conn: &Connection) -> Result<Value, String> {
    // MongoDB without a user and local Prometheus without a token may connect anonymously.
    let anonymous = conn.kind == "mongodb" && conn.user.is_empty();
    let secret = if conn.kind == "prometheus" {
        discovery::token(root, &conn.kind, &conn.id).unwrap_or_default()
    } else if discovery::needs_secret(&conn.kind) && !anonymous {
        discovery::token(root, &conn.kind, &conn.id)?
    } else {
        String::new()
    };
    let value = match conn.kind.as_str() {
        "postgresql" => serde_json::to_value(postgres(root, conn, &secret, READ_DEADLINE)?),
        "mongodb" => serde_json::to_value(mongodb(root, conn, &secret, READ_DEADLINE)?),
        "rabbitmq" => serde_json::to_value(rabbitmq(root, conn, &secret)?),
        "rancher" => serde_json::to_value(rancher(root, conn, &secret)?),
        "aws" => serde_json::to_value(aws(root, conn)?),
        "prometheus" => serde_json::to_value(prometheus(root, conn, &secret)?),
        "grafana" => serde_json::to_value(grafana(root, conn, &secret)?),
        other => return Err(format!("tipo di connessione sconosciuto: {other}")),
    }
    .map_err(|e| e.to_string())?;
    discovery::store(root, &conn.id, &value)?;
    Ok(value)
}

/// Database drivers bound connecting and selecting a server, not every later read on the socket:
/// the whole read gets one deadline.
const READ_DEADLINE: Duration = Duration::from_secs(120);

/// Runs an async read on a runtime of its own, bounded by `deadline`. On expiry the read is dropped and
/// the runtime shut down: every driver task (connections, monitors, pools) is cancelled and its sockets
/// closed before this returns, so nothing keeps the credential or sends more requests.
fn bounded<T>(service: &str, deadline: Duration, read: impl std::future::Future<Output = Result<T, String>>) -> Result<T, String> {
    let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().map_err(|e| format!("{service}: runtime non avviabile: {e}"))?;
    let result = rt.block_on(async { tokio::time::timeout(deadline, read).await });
    // Tasks are dropped here; only a pending DNS lookup in the blocking pool may outlive it, briefly.
    rt.shutdown_timeout(Duration::from_millis(200));
    result.unwrap_or_else(|_| Err(format!("{service}: nessuna risposta entro {} s; lettura interrotta e connessione chiusa", deadline.as_secs_f32())))
}

/// Runs one request of an async driver and audits it under `label`.
async fn step<T, E: std::fmt::Display>(root: &Path, conn: &Connection, label: &str, f: impl std::future::IntoFuture<Output = Result<T, E>>) -> Result<T, String> {
    let started = Instant::now();
    let result = f.await.map_err(|e| e.to_string());
    audit(root, conn, label, result.is_ok(), started)?;
    result
}

fn finding(file: &str, severity: &str, rule: &str, message: impl Into<String>) -> Lint {
    Lint::new(file, 0, severity, rule, message)
}

fn audit(root: &Path, conn: &Connection, request: &str, ok: bool, started: Instant) -> Result<(), String> {
    exec::audit(root, "discovery", json!({ "connection": conn.id, "request": request, "ok": ok, "ms": started.elapsed().as_millis() as u64 }))
}


// ---- PostgreSQL --------------------------------------------------------------------

#[derive(Debug, Clone, Serialize)]
pub struct PgDatabase {
    pub name: String,
    pub size_bytes: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct PgSnapshot {
    #[serde(rename = "type")]
    pub kind: &'static str,
    pub connection: String,
    pub environment: String,
    pub server: String,
    pub taken_at: String,
    pub version: String,
    pub version_num: i64,
    pub in_recovery: bool,
    pub databases: Vec<PgDatabase>,
    /// Allowlisted settings only (never `archive_command` or anything that may hold credentials).
    pub settings: Vec<(String, String)>,
    pub replicas: Vec<(String, String)>,
    pub extensions: Vec<(String, String)>,
    pub connections: i64,
    pub findings: Vec<Lint>,
}

const PG_SETTINGS: &[&str] = &["wal_level", "archive_mode", "max_connections", "ssl", "password_encryption", "synchronous_commit", "max_wal_senders", "hot_standby", "shared_buffers", "log_min_duration_statement"];

fn tls_config() -> Result<rustls::ClientConfig, String> {
    let mut roots = rustls::RootCertStore::empty();
    for cert in rustls_native_certs::load_native_certs().certs {
        let _ = roots.add(cert);
    }
    Ok(rustls::ClientConfig::builder_with_provider(Arc::new(rustls::crypto::aws_lc_rs::default_provider()))
        .with_safe_default_protocol_versions()
        .map_err(|e| e.to_string())?
        .with_root_certificates(roots)
        .with_no_client_auth())
}

/// Server message and SQLSTATE, or the cause chain: `Display` alone says only "db error".
fn pg_error(e: tokio_postgres::Error) -> String {
    if let Some(db) = e.as_db_error() {
        return match db.code().code() {
            "28P01" | "28000" => format!("PostgreSQL: autenticazione rifiutata ({})", db.code().code()),
            code => format!("PostgreSQL {code}: {}", db.message()),
        };
    }
    let mut text = e.to_string();
    let mut source = std::error::Error::source(&e);
    while let Some(cause) = source {
        text = format!("{text}: {cause}");
        source = cause.source();
    }
    text
}

fn postgres(root: &Path, conn: &Connection, password: &str, deadline: Duration) -> Result<PgSnapshot, String> {
    bounded("PostgreSQL", deadline, postgres_read(root, conn, password))
}

async fn postgres_read(root: &Path, conn: &Connection, password: &str) -> Result<PgSnapshot, String> {
    let port = if conn.port == 0 { 5432 } else { conn.port };
    let mut config = tokio_postgres::Config::new();
    config
        .host(&conn.host)
        .port(port)
        .user(&conn.user)
        .password(password)
        .dbname(if conn.database.is_empty() { "postgres" } else { &conn.database })
        .application_name("stratum-studio-discovery")
        .connect_timeout(Duration::from_secs(10))
        // Read-only enforced by the server for the whole session, whatever is sent.
        .options("-c default_transaction_read_only=on -c statement_timeout=10000");
    let server = format!("{}:{port}", conn.host);
    let label = format!("postgresql connect {server}");
    // The connection task lives on the read's runtime: cancelled with it, socket closed.
    let client = if conn.tls == "disable" {
        if !loopback(&conn.host) {
            return Err("TLS disattivato solo verso questo computer".into());
        }
        let (client, connection) = step(root, conn, &label, async { config.connect(tokio_postgres::NoTls).await.map_err(pg_error) }).await?;
        tokio::spawn(connection);
        client
    } else {
        config.ssl_mode(tokio_postgres::config::SslMode::Require);
        let tls = tokio_postgres_rustls::MakeRustlsConnect::new(tls_config()?);
        let (client, connection) = step(root, conn, &label, async { config.connect(tls).await.map_err(pg_error) }).await?;
        tokio::spawn(connection);
        client
    };
    let query = |label: &'static str, sql: String| {
        let client = &client;
        async move { step(root, conn, label, async { client.query(sql.as_str(), &[]).await.map_err(pg_error) }).await }
    };

    let head = query("SELECT version", "SELECT version(), current_setting('server_version_num')::int8, pg_is_in_recovery()".into()).await?;
    let (version, version_num, in_recovery): (String, i64, bool) = (head[0].get(0), head[0].get(1), head[0].get(2));
    let databases = query("SELECT pg_database", "SELECT datname::text, CASE WHEN has_database_privilege(datname, 'CONNECT') THEN pg_database_size(datname) END FROM pg_database WHERE NOT datistemplate ORDER BY 1".into()).await?
        .iter()
        .map(|r| PgDatabase { name: r.get(0), size_bytes: r.get(1) })
        .collect();
    let list = PG_SETTINGS.iter().map(|s| format!("'{s}'")).collect::<Vec<_>>().join(",");
    let settings: Vec<(String, String)> = query("SELECT pg_settings", format!("SELECT name::text, setting::text FROM pg_settings WHERE name IN ({list}) ORDER BY 1")).await?.iter().map(|r| (r.get(0), r.get(1))).collect();
    let replicas = query("SELECT pg_stat_replication", "SELECT coalesce(application_name, '')::text, coalesce(state, '')::text FROM pg_stat_replication".into()).await?.iter().map(|r| (r.get(0), r.get(1))).collect();
    let extensions = query("SELECT pg_extension", "SELECT extname::text, extversion::text FROM pg_extension ORDER BY 1".into()).await?.iter().map(|r| (r.get(0), r.get(1))).collect();
    let connections: i64 = query("SELECT pg_stat_activity", "SELECT count(*) FROM pg_stat_activity".into()).await?[0].get(0);

    let mut snap = PgSnapshot { kind: "postgresql", connection: conn.id.clone(), environment: conn.environment.clone(), server, taken_at: exec::utc_now().1, version, version_num, in_recovery, databases, settings, replicas, extensions, connections, findings: vec![] };
    snap.findings = pg_findings(&snap, conn.tls == "disable", &exec::utc_now().0);
    Ok(snap)
}

/// End of community support per major (https://www.postgresql.org/support/versioning/, checked 2026-12-15).
const PG_EOL: &[(i64, &str)] = &[(13, "2025-11-13"), (14, "2026-11-12"), (15, "2027-11-11"), (16, "2028-11-09"), (17, "2029-11-08"), (18, "2030-11-14")];

/// `today` is `YYYY-MM-DD`; dates compare as strings.
pub fn pg_findings(s: &PgSnapshot, plain: bool, today: &str) -> Vec<Lint> {
    let setting = |k: &str| s.settings.iter().find(|(n, _)| n == k).map(|(_, v)| v.as_str());
    let f = &s.server;
    let mut out = vec![];
    // 170002 → 17, and 90624 (9.6.24) → 9.
    let major = s.version_num / 10_000;
    let in_a_year = today.get(..4).and_then(|y| y.parse::<u32>().ok()).map(|y| format!("{}{}", y + 1, &today[4..])).unwrap_or_default();
    match PG_EOL.iter().find(|(m, _)| *m == major) {
        Some((_, eol)) if *eol <= today => out.push(finding(f, "error", "pg-eol", format!("PostgreSQL {major} fuori supporto della community dal {eol}: pianifica l'aggiornamento"))),
        Some((_, eol)) if *eol <= in_a_year.as_str() => out.push(finding(f, "warning", "pg-eol", format!("PostgreSQL {major} esce dal supporto della community il {eol}: pianifica l'aggiornamento"))),
        Some(_) => {}
        // Older than the table: long unsupported.
        None if major < PG_EOL[0].0 => out.push(finding(f, "error", "pg-eol", format!("PostgreSQL {major} fuori supporto della community: pianifica l'aggiornamento"))),
        None => {}
    }
    if setting("ssl") == Some("off") && !plain {
        out.push(finding(f, "error", "pg-ssl", "ssl disattivato sul server"));
    }
    if setting("password_encryption") == Some("md5") {
        out.push(finding(f, "warning", "pg-md5", "password_encryption md5: usa scram-sha-256"));
    }
    if setting("archive_mode") == Some("off") {
        out.push(finding(f, "warning", "pg-archive", "archive_mode off: nessun archivio WAL, point-in-time recovery non possibile da questo server"));
    }
    if !s.in_recovery && s.replicas.is_empty() {
        out.push(finding(f, "warning", "pg-replica", "primario senza repliche in streaming: single point of failure (se non gestito dal servizio, es. RDS Multi-AZ)"));
    }
    if let (Some(max), true) = (setting("max_connections").and_then(|v| v.parse::<i64>().ok()), s.connections > 0) {
        if s.connections * 10 >= max * 8 {
            out.push(finding(f, "warning", "pg-connections", format!("{} connessioni su {max} consentite", s.connections)));
        }
    }
    out
}

// ---- MongoDB -----------------------------------------------------------------------

#[derive(Debug, Serialize)]
pub struct MongoMember {
    pub name: String,
    pub state: String,
    pub health: bool,
}

#[derive(Debug, Serialize)]
pub struct MongoSnapshot {
    #[serde(rename = "type")]
    pub kind: &'static str,
    pub connection: String,
    pub environment: String,
    /// Hosts of the connection string, without options.
    pub hosts: String,
    pub taken_at: String,
    pub version: String,
    /// `standalone`, `replica-set` or `sharded`.
    pub topology: String,
    pub replica_set: Option<String>,
    pub members: Vec<MongoMember>,
    pub shards: Vec<String>,
    /// Voting members from the replica set configuration; `None` when it could not be read.
    pub voters: Option<u32>,
    pub databases: Vec<(String, u64)>,
    /// What could not be read (missing privileges, unsupported command): unknown, not healthy.
    pub gaps: Vec<String>,
    pub findings: Vec<Lint>,
}

fn mongodb(root: &Path, conn: &Connection, password: &str, deadline: Duration) -> Result<MongoSnapshot, String> {
    bounded("MongoDB", deadline, mongodb_read(root, conn, password))
}

async fn mongodb_read(root: &Path, conn: &Connection, password: &str) -> Result<MongoSnapshot, String> {
    use mongodb::bson::doc;
    use mongodb::options::{ClientOptions, Credential};
    discovery::mongo_uri_allowed(&conn.uri)?;
    let mut opts = step(root, conn, "mongodb parse connection string", ClientOptions::parse(&conn.uri)).await?;
    opts.app_name = Some("stratum-studio-discovery".into());
    opts.server_selection_timeout = Some(Duration::from_secs(10));
    opts.connect_timeout = Some(Duration::from_secs(10));
    if !conn.user.is_empty() {
        let source = if conn.database.is_empty() { "admin".to_string() } else { conn.database.clone() };
        opts.credential = Some(Credential::builder().username(conn.user.clone()).password(password.to_string()).source(source).build());
    }
    // Monitors and pool are spawned on the read's runtime and cancelled with it.
    let client = mongodb::Client::with_options(opts).map_err(|e| e.to_string())?;
    let admin = client.database("admin");
    let hello = step(root, conn, "mongodb hello", admin.run_command(doc! { "hello": 1 })).await?;
    let build = step(root, conn, "mongodb buildInfo", admin.run_command(doc! { "buildInfo": 1 })).await?;
    let sharded = hello.get_str("msg") == Ok("isdbgrid");
    let replica_set = hello.get_str("setName").ok().map(String::from);
    let mut members = vec![];
    let mut voters = None;
    let mut gaps = vec![];
    if replica_set.is_some() {
        match step(root, conn, "mongodb replSetGetStatus", admin.run_command(doc! { "replSetGetStatus": 1 })).await {
            Ok(status) => {
                for m in status.get_array("members").map(|a| a.to_vec()).unwrap_or_default() {
                    if let Some(m) = m.as_document() {
                        members.push(MongoMember {
                            name: m.get_str("name").unwrap_or_default().into(),
                            state: m.get_str("stateStr").unwrap_or_default().into(),
                            health: m.get("health").and_then(|h| h.as_f64().or_else(|| h.as_i32().map(f64::from))).unwrap_or(0.0) >= 1.0,
                        });
                    }
                }
            }
            Err(_) => gaps.push("stato dei membri del replica set (replSetGetStatus)".to_string()),
        }
        match step(root, conn, "mongodb replSetGetConfig", admin.run_command(doc! { "replSetGetConfig": 1 })).await {
            Ok(config) => {
                let list = config.get_document("config").and_then(|c| c.get_array("members")).map(|a| a.to_vec()).unwrap_or_default();
                let votes = |m: &mongodb::bson::Bson| m.as_document().and_then(|d| d.get("votes")).and_then(|v| v.as_i32().or_else(|| v.as_i64().map(|x| x as i32))).unwrap_or(1);
                voters = Some(list.iter().filter(|m| votes(m) > 0).count() as u32);
            }
            Err(_) => gaps.push("configurazione dei voti del replica set (replSetGetConfig)".to_string()),
        }
    }
    let mut shards = vec![];
    if sharded {
        match step(root, conn, "mongodb listShards", admin.run_command(doc! { "listShards": 1 })).await {
            Ok(list) => shards = list.get_array("shards").map(|a| a.iter().filter_map(|s| s.as_document()?.get_str("_id").ok().map(String::from)).collect()).unwrap_or_default(),
            Err(_) => gaps.push("elenco degli shard (listShards)".to_string()),
        }
    }
    let databases = step(root, conn, "mongodb listDatabases", client.list_databases()).await?.into_iter().map(|d| (d.name, d.size_on_disk)).collect();
    let hosts = conn.uri.split_once("://").map(|(_, r)| r.split(['/', '?']).next().unwrap_or_default().to_string()).unwrap_or_default();
    let topology = if sharded { "sharded" } else if replica_set.is_some() { "replica-set" } else { "standalone" };
    let mut snap = MongoSnapshot {
        kind: "mongodb",
        connection: conn.id.clone(),
        environment: conn.environment.clone(),
        hosts,
        taken_at: exec::utc_now().1,
        version: build.get_str("version").unwrap_or_default().into(),
        topology: topology.into(),
        replica_set,
        members,
        shards,
        voters,
        databases,
        gaps,
        findings: vec![],
    };
    snap.findings = mongo_findings(&snap);
    client.shutdown().await;
    Ok(snap)
}

pub fn mongo_findings(s: &MongoSnapshot) -> Vec<Lint> {
    let f = &s.hosts;
    let mut out = vec![];
    let major: u32 = s.version.split('.').next().and_then(|m| m.parse().ok()).unwrap_or(0);
    // 6.0 reached end of life in July 2025.
    if major > 0 && major < 7 {
        out.push(finding(f, "error", "mongo-eol", format!("MongoDB {} fuori supporto: pianifica l'aggiornamento", s.version)));
    }
    match s.topology.as_str() {
        "standalone" => out.push(finding(f, "warning", "mongo-standalone", "istanza standalone: nessuna replica, nessun failover automatico, single point of failure")),
        "replica-set" => match s.voters {
            Some(v) if v < 3 => out.push(finding(f, "warning", "mongo-voters", format!("replica set con {v} membri votanti: ne servono almeno 3 per un failover automatico che regga la perdita di un nodo"))),
            Some(_) => {}
            None => {}
        },
        _ => {}
    }
    for gap in &s.gaps {
        out.push(finding(f, "info", "mongo-unknown", format!("non letto: {gap}. Permessi insufficienti? Il ruolo clusterMonitor basta")));
    }
    for m in s.members.iter().filter(|m| !m.health || !matches!(m.state.as_str(), "PRIMARY" | "SECONDARY" | "ARBITER")) {
        out.push(finding(f, "error", "mongo-member-health", format!("membro {} in stato {}", m.name, m.state)));
    }
    out
}

// ---- RabbitMQ ----------------------------------------------------------------------

#[derive(Debug, Serialize)]
pub struct RabbitQueue {
    pub vhost: String,
    pub name: String,
    /// `classic`, `quorum` or `stream`.
    pub queue_type: String,
    pub messages: i64,
    pub consumers: i64,
    pub durable: bool,
    pub dead_letter: bool,
}

#[derive(Debug, Serialize)]
pub struct RabbitSnapshot {
    #[serde(rename = "type")]
    pub kind: &'static str,
    pub connection: String,
    pub environment: String,
    pub url: String,
    pub taken_at: String,
    pub version: String,
    pub cluster_name: String,
    pub nodes: Vec<(String, bool)>,
    pub alarms: Vec<String>,
    pub queues: Vec<RabbitQueue>,
    pub findings: Vec<Lint>,
}

fn base64(input: &str) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let b = input.as_bytes();
    let mut out = String::new();
    for chunk in b.chunks(3) {
        let n = (u32::from(chunk[0]) << 16) | (u32::from(*chunk.get(1).unwrap_or(&0)) << 8) | u32::from(*chunk.get(2).unwrap_or(&0));
        for i in 0..4 {
            out.push(if i <= chunk.len() { T[(n >> (18 - 6 * i) & 63) as usize] as char } else { '=' });
        }
    }
    out
}

fn rabbitmq(root: &Path, conn: &Connection, password: &str) -> Result<RabbitSnapshot, String> {
    let http = Http::new(root, conn, format!("Basic {}", base64(&format!("{}:{password}", conn.user))), "RabbitMQ")?;
    let overview = http.json("api/overview")?;
    let nodes_v = http.json("api/nodes?columns=name,running,mem_alarm,disk_free_alarm,partitions")?;
    let queues_v = http.json("api/queues?columns=name,vhost,type,messages,consumers,durable,arguments,effective_policy_definition")?;
    let list = |v: &Value, what: &str| v.as_array().cloned().ok_or(format!("RabbitMQ: risposta di /api/{what} senza elenco"));
    let mut alarms = vec![];
    let nodes = list(&nodes_v, "nodes")?
        .iter()
        .map(|n| {
            let name = n["name"].as_str().unwrap_or_default().to_string();
            if n["mem_alarm"] == true {
                alarms.push(format!("{name}: allarme memoria"));
            }
            if n["disk_free_alarm"] == true {
                alarms.push(format!("{name}: allarme disco"));
            }
            if n["partitions"].as_array().is_some_and(|p| !p.is_empty()) {
                alarms.push(format!("{name}: partizione di rete"));
            }
            (name, n["running"] == true)
        })
        .collect();
    // Without a `page` parameter the management API returns every queue in one list.
    let queues = list(&queues_v, "queues")?.iter().map(rabbit_queue).collect();
    let mut snap = RabbitSnapshot {
        kind: "rabbitmq",
        connection: conn.id.clone(),
        environment: conn.environment.clone(),
        url: conn.url.clone(),
        taken_at: exec::utc_now().1,
        version: overview["rabbitmq_version"].as_str().unwrap_or_default().into(),
        cluster_name: overview["cluster_name"].as_str().unwrap_or_default().into(),
        nodes,
        alarms,
        queues,
        findings: vec![],
    };
    snap.findings = rabbit_findings(&snap);
    Ok(snap)
}

/// Only names, counters and the dead-letter flag: arguments and policies are not stored.
pub fn rabbit_queue(q: &Value) -> RabbitQueue {
    let has_dlx = |v: &Value| v.get("x-dead-letter-exchange").or_else(|| v.get("dead-letter-exchange")).is_some_and(|x| x.as_str().is_some());
    RabbitQueue {
        vhost: q["vhost"].as_str().unwrap_or_default().into(),
        name: q["name"].as_str().unwrap_or_default().into(),
        queue_type: q["type"].as_str().unwrap_or("classic").into(),
        messages: q["messages"].as_i64().unwrap_or(0),
        consumers: q["consumers"].as_i64().unwrap_or(0),
        durable: q["durable"] == true,
        dead_letter: has_dlx(&q["arguments"]) || has_dlx(&q["effective_policy_definition"]),
    }
}

pub fn rabbit_findings(s: &RabbitSnapshot) -> Vec<Lint> {
    let f = |q: &RabbitQueue| format!("{}/{}", q.vhost, q.name);
    let mut out = vec![];
    for a in &s.alarms {
        out.push(finding(&s.cluster_name, "error", "rabbit-alarm", a.clone()));
    }
    for (name, running) in s.nodes.iter().filter(|(_, r)| !r) {
        out.push(finding(&s.cluster_name, "error", "rabbit-node-down", format!("nodo {name} non in esecuzione (running={running})")));
    }
    if s.nodes.len() == 1 {
        out.push(finding(&s.cluster_name, "warning", "rabbit-single-node", "broker a nodo singolo: nessuna ridondanza"));
    }
    for q in s.queues.iter().filter(|q| !q.name.starts_with("amq.")) {
        if q.messages > 1000 && q.consumers == 0 {
            out.push(finding(&f(q), "warning", "rabbit-backlog", format!("{} messaggi in coda senza consumer", q.messages)));
        }
        if q.durable && q.queue_type == "classic" && s.nodes.len() > 1 {
            out.push(finding(&f(q), "info", "rabbit-classic", "coda classica in un cluster: valuta una quorum queue per la replica"));
        }
        if q.durable && !q.dead_letter && q.queue_type != "stream" {
            out.push(finding(&f(q), "info", "rabbit-dlx", "nessuna dead-letter exchange: i messaggi rifiutati vanno persi"));
        }
    }
    out
}

// ---- Rancher -----------------------------------------------------------------------

#[derive(Debug, Serialize)]
pub struct RancherCluster {
    pub id: String,
    pub name: String,
    pub state: String,
    pub provider: String,
    pub version: String,
    pub nodes: Option<i64>,
    pub projects: usize,
}

#[derive(Debug, Serialize)]
pub struct RancherSnapshot {
    #[serde(rename = "type")]
    pub kind: &'static str,
    pub connection: String,
    pub environment: String,
    pub url: String,
    pub host: String,
    pub taken_at: String,
    pub version: String,
    pub clusters: Vec<RancherCluster>,
    pub findings: Vec<Lint>,
}

const RANCHER_PAGES: usize = 20;

/// Every page of a collection, or an error: an incomplete list would make assets look gone.
/// The `next` link is followed only on the same server and endpoint.
fn rancher_list(http: &Http, conn: &Connection, endpoint: &str) -> Result<Vec<Value>, String> {
    let base = format!("{}/", conn.url.trim_end_matches('/'));
    let mut path = format!("{endpoint}?limit=1000");
    let mut items = vec![];
    for _ in 0..RANCHER_PAGES {
        let page = http.json(&path)?;
        items.extend(page["data"].as_array().cloned().ok_or(format!("Rancher: risposta di /{endpoint} senza elenco"))?);
        match page["pagination"]["next"].as_str().filter(|n| !n.is_empty()) {
            None => return Ok(items),
            Some(next) => {
                path = next
                    .strip_prefix(&base)
                    .filter(|rel| rel.split('?').next() == Some(endpoint))
                    .ok_or(format!("Rancher: pagina successiva di /{endpoint} su un indirizzo diverso; lettura interrotta"))?
                    .to_string();
            }
        }
    }
    Err(format!("Rancher: /{endpoint} ha più di {RANCHER_PAGES} pagine; lettura interrotta"))
}

fn rancher(root: &Path, conn: &Connection, token: &str) -> Result<RancherSnapshot, String> {
    let http = Http::new(root, conn, format!("Bearer {token}"), "Rancher")?;
    let version = http.json("v3/settings/server-version").map(|v| v["value"].as_str().unwrap_or_default().to_string()).unwrap_or_default();
    let clusters_v = rancher_list(&http, conn, "v3/clusters")?;
    let projects_v = rancher_list(&http, conn, "v3/projects")?;
    let projects: Vec<&str> = projects_v.iter().filter_map(|p| p["clusterId"].as_str()).collect();
    let clusters: Vec<RancherCluster> = clusters_v
        .iter()
        .map(|c| {
            let id = c["id"].as_str().unwrap_or_default().to_string();
            RancherCluster {
                name: c["name"].as_str().unwrap_or(&id).into(),
                state: c["state"].as_str().unwrap_or_default().into(),
                provider: c["provider"].as_str().or_else(|| c["driver"].as_str()).unwrap_or_default().into(),
                version: c["version"]["gitVersion"].as_str().unwrap_or_default().into(),
                nodes: c["nodeCount"].as_i64(),
                projects: projects.iter().filter(|p| **p == id).count(),
                id,
            }
        })
        .collect();
    let host = conn.url.split_once("://").map(|(_, r)| r.split('/').next().unwrap_or_default().to_string()).unwrap_or_default();
    let findings = clusters
        .iter()
        .filter(|c| c.state != "active")
        .map(|c| finding(&c.name, "error", "rancher-cluster-state", format!("cluster {} in stato {}", c.name, if c.state.is_empty() { "sconosciuto" } else { &c.state })))
        .collect();
    Ok(RancherSnapshot { kind: "rancher", connection: conn.id.clone(), environment: conn.environment.clone(), url: conn.url.clone(), host, taken_at: exec::utc_now().1, version, clusters, findings })
}

// ---- Prometheus --------------------------------------------------------------------

#[derive(Debug, Clone, Serialize)]
pub struct PromTarget {
    pub job: String,
    pub instance: String,
    pub health: String,
    pub last_error: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct PromAlert {
    pub name: String,
    pub severity: String,
    pub state: String,
    pub service: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct PrometheusSnapshot {
    #[serde(rename = "type")]
    pub kind: &'static str,
    pub connection: String,
    pub environment: String,
    pub url: String,
    pub host: String,
    pub taken_at: String,
    pub version: String,
    pub targets: Vec<PromTarget>,
    pub rules_count: usize,
    pub firing_alerts: Vec<PromAlert>,
    pub findings: Vec<Lint>,
}

fn prometheus(root: &Path, conn: &Connection, token: &str) -> Result<PrometheusSnapshot, String> {
    let auth = if token.is_empty() { String::new() } else { format!("Bearer {token}") };
    let http = Http::new(root, conn, auth, "Prometheus")?;
    let version = http
        .json("api/v1/status/buildinfo")
        .ok()
        .and_then(|v| v["data"]["version"].as_str().map(String::from))
        .unwrap_or_default();
    let targets_v = http.json("api/v1/targets?state=active")?;
    let targets: Vec<PromTarget> = targets_v["data"]["activeTargets"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|t| {
            let labels = &t["labels"];
            let err: String = t["lastError"].as_str().unwrap_or_default().chars().take(160).collect();
            PromTarget {
                job: labels["job"].as_str().unwrap_or_default().into(),
                instance: labels["instance"].as_str().unwrap_or_default().into(),
                health: t["health"].as_str().unwrap_or("unknown").into(),
                last_error: err,
            }
        })
        .collect();
    let rules_v = http.json("api/v1/rules").unwrap_or_else(|_| json!({}));
    let mut rules_count = 0usize;
    let mut firing_alerts = vec![];
    for g in rules_v["data"]["groups"].as_array().into_iter().flatten() {
        for r in g["rules"].as_array().into_iter().flatten() {
            rules_count += 1;
            if r["type"].as_str() == Some("alerting") {
                for a in r["alerts"].as_array().into_iter().flatten() {
                    let state = a["state"].as_str().unwrap_or_default();
                    if state == "firing" {
                        let lbl = &a["labels"];
                        firing_alerts.push(PromAlert {
                            name: r["name"].as_str().or_else(|| lbl["alertname"].as_str()).unwrap_or_default().into(),
                            severity: lbl["severity"].as_str().unwrap_or("warning").into(),
                            state: state.into(),
                            service: lbl["service"].as_str().or_else(|| lbl["job"].as_str()).unwrap_or_default().into(),
                        });
                    }
                }
            }
        }
    }
    let host = conn.url.split_once("://").map(|(_, r)| r.split('/').next().unwrap_or_default().to_string()).unwrap_or_default();
    let mut findings = vec![];
    for t in targets.iter().filter(|t| t.health != "up") {
        findings.push(finding(&t.job, "error", "prom-target-down", format!("target {} ({}) in stato {}", t.instance, t.job, t.health)));
    }
    for a in &firing_alerts {
        let sev = if a.severity == "critical" { "critical" } else { "warning" };
        findings.push(finding(&a.name, sev, "prom-alert-firing", format!("alert attivo: {} ({})", a.name, a.service)));
    }
    if rules_count == 0 {
        findings.push(finding(&conn.id, "warning", "prom-no-rules", "nessuna regola di alerting o recording configurata su Prometheus"));
    }
    Ok(PrometheusSnapshot {
        kind: "prometheus",
        connection: conn.id.clone(),
        environment: conn.environment.clone(),
        url: conn.url.clone(),
        host,
        taken_at: exec::utc_now().1,
        version,
        targets,
        rules_count,
        firing_alerts,
        findings,
    })
}

// ---- Grafana -----------------------------------------------------------------------

#[derive(Debug, Clone, Serialize)]
pub struct GrafanaDatasource {
    pub name: String,
    pub ds_type: String,
    pub access: String,
    pub is_default: bool,
    pub url_host: String,
    pub plain_http_remote: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct GrafanaDashboard {
    pub uid: String,
    pub title: String,
    pub folder: String,
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct GrafanaSnapshot {
    #[serde(rename = "type")]
    pub kind: &'static str,
    pub connection: String,
    pub environment: String,
    pub url: String,
    pub host: String,
    pub taken_at: String,
    pub version: String,
    pub database: String,
    pub datasources: Vec<GrafanaDatasource>,
    pub dashboards: Vec<GrafanaDashboard>,
    pub alert_rules_count: Option<usize>,
    pub findings: Vec<Lint>,
}

fn host_only(url: &str) -> (String, bool) {
    let Some((scheme, rest)) = url.split_once("://") else {
        return (String::new(), false);
    };
    let authority = rest.split('/').next().unwrap_or_default();
    let authority = authority.rsplit_once('@').map_or(authority, |(_, h)| h);
    let host_no_port = authority.rsplit_once(':').map_or(authority, |(h, _)| h);
    let plain_remote = scheme.eq_ignore_ascii_case("http") && !loopback(host_no_port);
    (authority.to_string(), plain_remote)
}

fn grafana(root: &Path, conn: &Connection, token: &str) -> Result<GrafanaSnapshot, String> {
    let http = Http::new(root, conn, format!("Bearer {token}"), "Grafana")?;
    let health = http.json("api/health")?;
    let version = health["version"].as_str().unwrap_or_default().to_string();
    let database = health["database"].as_str().unwrap_or_default().to_string();
    let ds_v = http.json("api/datasources")?;
    let datasources: Vec<GrafanaDatasource> = ds_v
        .as_array()
        .into_iter()
        .flatten()
        .map(|d| {
            let (url_host, plain_http_remote) = host_only(d["url"].as_str().unwrap_or_default());
            GrafanaDatasource {
                name: d["name"].as_str().unwrap_or_default().into(),
                ds_type: d["type"].as_str().unwrap_or_default().into(),
                access: d["access"].as_str().unwrap_or_default().into(),
                is_default: d["isDefault"].as_bool().unwrap_or(false),
                url_host,
                plain_http_remote,
            }
        })
        .collect();
    let db_v = http.json("api/search?type=dash-db&limit=200")?;
    let dashboards: Vec<GrafanaDashboard> = db_v
        .as_array()
        .into_iter()
        .flatten()
        .map(|d| GrafanaDashboard {
            uid: d["uid"].as_str().unwrap_or_default().into(),
            title: d["title"].as_str().unwrap_or_default().into(),
            folder: d["folderTitle"].as_str().unwrap_or("General").into(),
            tags: d["tags"].as_array().into_iter().flatten().filter_map(|v| v.as_str().map(String::from)).collect(),
        })
        .collect();
    let alert_rules_count = http
        .json("api/v1/provisioning/alert-rules")
        .ok()
        .and_then(|v| v.as_array().map(Vec::len));
    let host = conn.url.split_once("://").map(|(_, r)| r.split('/').next().unwrap_or_default().to_string()).unwrap_or_default();
    let mut findings = vec![];
    if !database.is_empty() && database != "ok" {
        findings.push(finding(&conn.id, "error", "grafana-db-unhealthy", format!("database Grafana in stato {database}")));
    }
    if datasources.is_empty() {
        findings.push(finding(&conn.id, "warning", "grafana-no-datasources", "nessuna datasource configurata su Grafana"));
    }
    if dashboards.is_empty() {
        findings.push(finding(&conn.id, "info", "grafana-no-dashboards", "nessuna dashboard trovata su Grafana"));
    }
    for ds in datasources.iter().filter(|d| d.plain_http_remote) {
        findings.push(finding(&ds.name, "warning", "grafana-datasource-plain-http", format!("datasource {} verso {} senza TLS", ds.name, ds.url_host)));
    }
    Ok(GrafanaSnapshot {
        kind: "grafana",
        connection: conn.id.clone(),
        environment: conn.environment.clone(),
        url: conn.url.clone(),
        host,
        taken_at: exec::utc_now().1,
        version,
        database,
        datasources,
        dashboards,
        alert_rules_count,
        findings,
    })
}

// ---- AWS ---------------------------------------------------------------------------

/// The only AWS CLI operations Discovery runs.
const AWS_OPERATIONS: &[(&str, &str)] = &[
    ("sts", "get-caller-identity"),
    ("eks", "list-clusters"),
    ("eks", "describe-cluster"),
    ("eks", "list-nodegroups"),
    ("eks", "describe-nodegroup"),
    ("rds", "describe-db-instances"),
    ("ec2", "describe-vpcs"),
];

#[derive(Debug, Serialize)]
pub struct EksNodegroup {
    pub name: String,
    pub instance_types: Vec<String>,
    pub min: i64,
    pub max: i64,
    pub desired: i64,
    pub version: String,
}

#[derive(Debug, Serialize)]
pub struct EksCluster {
    pub region: String,
    pub name: String,
    pub version: String,
    pub status: String,
    pub public_endpoint: bool,
    pub public_cidrs: Vec<String>,
    pub private_endpoint: bool,
    pub logging: Vec<String>,
    pub nodegroups: Vec<EksNodegroup>,
}

#[derive(Debug, Serialize)]
pub struct RdsInstance {
    pub region: String,
    pub id: String,
    pub engine: String,
    pub engine_version: String,
    pub class: String,
    pub multi_az: bool,
    pub public: bool,
    pub encrypted: bool,
    pub backup_days: i64,
    pub deletion_protection: bool,
}

#[derive(Debug, Serialize)]
pub struct Vpc {
    pub region: String,
    pub id: String,
    pub cidr: String,
    pub default: bool,
    pub name: String,
}

#[derive(Debug, Serialize)]
pub struct AwsSnapshot {
    #[serde(rename = "type")]
    pub kind: &'static str,
    pub connection: String,
    pub environment: String,
    pub account: String,
    pub profile: String,
    pub regions: Vec<String>,
    pub taken_at: String,
    pub eks: Vec<EksCluster>,
    pub rds: Vec<RdsInstance>,
    pub vpcs: Vec<Vpc>,
    pub errors: Vec<String>,
    /// `region/service` (eks, rds, vpc) read in full: only there can an asset be "no longer detected".
    pub complete: Vec<String>,
    pub findings: Vec<Lint>,
}

pub fn aws_allowed(args: &[String]) -> bool {
    matches!(args, [service, op, ..] if AWS_OPERATIONS.iter().any(|(s, o)| s == service && o == op))
        && !args.iter().any(|a| matches!(a.as_str(), "--endpoint-url" | "--debug" | "--cli-input-json" | "--generate-cli-skeleton"))
}

fn aws_cli(root: &Path, conn: &Connection, region: &str, args: &[&str]) -> Result<Value, String> {
    let mut full: Vec<String> = args.iter().map(|s| s.to_string()).collect();
    if !aws_allowed(&full) {
        return Err("operazione AWS non ammessa in Discovery".into());
    }
    if !conn.profile.is_empty() {
        full.extend(["--profile".into(), conn.profile.clone()]);
    }
    full.extend(["--region".into(), region.into(), "--output".into(), "json".into(), "--no-cli-pager".into()]);
    let out = exec::run("aws", &full, None, &[], Duration::from_secs(60)).map_err(|e| format!("{e} (serve la AWS CLI v2)"))?;
    exec::audit(root, "discovery", json!({ "connection": conn.id, "command": exec::display("aws", &full), "exit": out.code, "ms": out.elapsed.as_millis() as u64 }))?;
    out.ok(&format!("aws {} {}", args[0], args[1]))?;
    serde_json::from_str(&out.stdout).map_err(|e| format!("risposta della AWS CLI non valida: {e}"))
}

fn aws(root: &Path, conn: &Connection) -> Result<AwsSnapshot, String> {
    let first = conn.regions.first().ok_or("nessuna regione")?;
    let account = aws_cli(root, conn, first, &["sts", "get-caller-identity"])?["Account"].as_str().unwrap_or_default().to_string();
    let mut snap = AwsSnapshot { kind: "aws", connection: conn.id.clone(), environment: conn.environment.clone(), account, profile: conn.profile.clone(), regions: conn.regions.clone(), taken_at: exec::utc_now().1, eks: vec![], rds: vec![], vpcs: vec![], errors: vec![], complete: vec![], findings: vec![] };
    for region in &conn.regions {
        // A missing permission on one service must not hide the others.
        let mut attempt = |what: &str, f: &mut dyn FnMut() -> Result<(), String>| match f() {
            Ok(()) => snap.complete.push(format!("{region}/{}", what.to_ascii_lowercase())),
            Err(e) => snap.errors.push(format!("{region} {what}: {}", aws_error(&e))),
        };
        let mut eks = vec![];
        attempt("EKS", &mut || {
            for name in aws_cli(root, conn, region, &["eks", "list-clusters"])?["clusters"].as_array().into_iter().flatten().filter_map(Value::as_str) {
                let c = &aws_cli(root, conn, region, &["eks", "describe-cluster", "--name", name])?["cluster"];
                let mut nodegroups = vec![];
                for ng in aws_cli(root, conn, region, &["eks", "list-nodegroups", "--cluster-name", name])?["nodegroups"].as_array().into_iter().flatten().filter_map(Value::as_str) {
                    let n = &aws_cli(root, conn, region, &["eks", "describe-nodegroup", "--cluster-name", name, "--nodegroup-name", ng])?["nodegroup"];
                    nodegroups.push(nodegroup(n));
                }
                eks.push(eks_cluster(region, c, nodegroups));
            }
            Ok(())
        });
        let mut rds = vec![];
        attempt("RDS", &mut || {
            rds.extend(aws_cli(root, conn, region, &["rds", "describe-db-instances"])?["DBInstances"].as_array().into_iter().flatten().map(|d| rds_instance(region, d)));
            Ok(())
        });
        let mut vpcs = vec![];
        attempt("VPC", &mut || {
            vpcs.extend(aws_cli(root, conn, region, &["ec2", "describe-vpcs"])?["Vpcs"].as_array().into_iter().flatten().map(|v| vpc(region, v)));
            Ok(())
        });
        snap.eks.extend(eks);
        snap.rds.extend(rds);
        snap.vpcs.extend(vpcs);
    }
    snap.findings = aws_findings(&snap);
    Ok(snap)
}

/// The AWS error code only: CLI output can carry ARNs, role names or request details.
pub fn aws_error(e: &str) -> String {
    if let Some(code) = e.split("error occurred (").nth(1).and_then(|r| r.split(')').next()).filter(|c| c.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '.')) {
        return code.to_string();
    }
    let lower = e.to_ascii_lowercase();
    if lower.contains("unable to locate credentials") || lower.contains("could not be found") {
        "credenziali o profilo non trovati".into()
    } else if lower.contains("expired") {
        "sessione scaduta: rinnova il login SSO".into()
    } else if lower.contains("non avviabile") {
        "AWS CLI non avviabile".into()
    } else {
        "errore della AWS CLI".into()
    }
}

fn strings(v: &Value) -> Vec<String> {
    v.as_array().into_iter().flatten().filter_map(|x| x.as_str().map(String::from)).collect()
}

pub fn nodegroup(n: &Value) -> EksNodegroup {
    EksNodegroup {
        name: n["nodegroupName"].as_str().unwrap_or_default().into(),
        instance_types: strings(&n["instanceTypes"]),
        min: n["scalingConfig"]["minSize"].as_i64().unwrap_or(0),
        max: n["scalingConfig"]["maxSize"].as_i64().unwrap_or(0),
        desired: n["scalingConfig"]["desiredSize"].as_i64().unwrap_or(0),
        version: n["version"].as_str().unwrap_or_default().into(),
    }
}

pub fn eks_cluster(region: &str, c: &Value, nodegroups: Vec<EksNodegroup>) -> EksCluster {
    let vpc = &c["resourcesVpcConfig"];
    EksCluster {
        region: region.into(),
        name: c["name"].as_str().unwrap_or_default().into(),
        version: c["version"].as_str().unwrap_or_default().into(),
        status: c["status"].as_str().unwrap_or_default().into(),
        public_endpoint: vpc["endpointPublicAccess"] == true,
        public_cidrs: strings(&vpc["publicAccessCidrs"]),
        private_endpoint: vpc["endpointPrivateAccess"] == true,
        logging: c["logging"]["clusterLogging"].as_array().into_iter().flatten().filter(|l| l["enabled"] == true).flat_map(|l| strings(&l["types"])).collect(),
        nodegroups,
    }
}

pub fn rds_instance(region: &str, d: &Value) -> RdsInstance {
    RdsInstance {
        region: region.into(),
        id: d["DBInstanceIdentifier"].as_str().unwrap_or_default().into(),
        engine: d["Engine"].as_str().unwrap_or_default().into(),
        engine_version: d["EngineVersion"].as_str().unwrap_or_default().into(),
        class: d["DBInstanceClass"].as_str().unwrap_or_default().into(),
        multi_az: d["MultiAZ"] == true,
        public: d["PubliclyAccessible"] == true,
        encrypted: d["StorageEncrypted"] == true,
        backup_days: d["BackupRetentionPeriod"].as_i64().unwrap_or(0),
        deletion_protection: d["DeletionProtection"] == true,
    }
}

pub fn vpc(region: &str, v: &Value) -> Vpc {
    let name = v["Tags"].as_array().into_iter().flatten().find(|t| t["Key"] == "Name").and_then(|t| t["Value"].as_str()).unwrap_or_default();
    Vpc { region: region.into(), id: v["VpcId"].as_str().unwrap_or_default().into(), cidr: v["CidrBlock"].as_str().unwrap_or_default().into(), default: v["IsDefault"] == true, name: name.into() }
}

pub fn aws_findings(s: &AwsSnapshot) -> Vec<Lint> {
    let prod = s.environment == "prod";
    let mut out = vec![];
    for c in &s.eks {
        let f = format!("{}/eks/{}", c.region, c.name);
        if c.public_endpoint && (c.public_cidrs.is_empty() || c.public_cidrs.iter().any(|x| x == "0.0.0.0/0")) {
            out.push(finding(&f, "warning", "eks-public-endpoint", "endpoint API pubblico aperto a 0.0.0.0/0: limita i CIDR o usa l'endpoint privato"));
        }
        if !["api", "audit"].iter().all(|t| c.logging.iter().any(|l| l == t)) {
            out.push(finding(&f, "info", "eks-logging", "log del control plane api/audit non attivi"));
        }
        for ng in c.nodegroups.iter().filter(|ng| !ng.version.is_empty() && ng.version != c.version) {
            out.push(finding(&f, "warning", "eks-nodegroup-skew", format!("node group {} su {} con control plane {}", ng.name, ng.version, c.version)));
        }
        if prod && c.nodegroups.iter().all(|ng| ng.max < 2) {
            out.push(finding(&f, "warning", "eks-capacity", "in produzione nessun node group può superare un nodo"));
        }
    }
    for d in &s.rds {
        let f = format!("{}/rds/{}", d.region, d.id);
        if d.public {
            out.push(finding(&f, "error", "rds-public", "istanza raggiungibile pubblicamente"));
        }
        if !d.encrypted {
            out.push(finding(&f, "error", "rds-encryption", "storage non cifrato"));
        }
        if d.backup_days == 0 {
            out.push(finding(&f, "error", "rds-backup", "backup automatici disattivati"));
        }
        if prod && !d.multi_az {
            out.push(finding(&f, "warning", "rds-multi-az", "produzione senza Multi-AZ: single point of failure"));
        }
        if !d.deletion_protection {
            out.push(finding(&f, "info", "rds-deletion-protection", "deletion protection disattivata"));
        }
    }
    for v in s.vpcs.iter().filter(|v| v.default) {
        out.push(finding(&format!("{}/vpc/{}", v.region, v.id), "info", "vpc-default", "VPC di default presente: verifica che non ospiti workload"));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn conn(kind: &str) -> Connection {
        Connection { id: "x".into(), kind: kind.into(), environment: "prod".into(), ..Connection::default() }
    }

    #[test]
    fn connection_rules_for_new_types() {
        let mut pg = conn("postgresql");
        pg.host = "db.example.com".into();
        pg.user = "auditor".into();
        assert!(discovery::validate(&pg).is_empty());
        pg.tls = "disable".into();
        assert!(discovery::validate(&pg)[0].contains("TLS"));
        pg.host = "127.0.0.1".into();
        assert!(discovery::validate(&pg).is_empty());
        assert!(discovery::mongo_uri_allowed("mongodb://127.0.0.1:27017").is_ok());
        assert!(discovery::mongo_uri_allowed("mongodb://a.example.com:27017,b.example.com/?replicaSet=rs0&tls=true").is_ok());
        assert!(discovery::mongo_uri_allowed("mongodb+srv://cluster0.example.net").is_ok());
        assert!(discovery::mongo_uri_allowed("mongodb://db.example.com:27017").unwrap_err().contains("tls"));
        assert!(discovery::mongo_uri_allowed("mongodb://admin:pw@127.0.0.1").unwrap_err().contains("credenziali"));
        let mut aws = conn("aws");
        aws.regions = vec!["eu-west-1".into()];
        aws.profile = "prod-readonly".into();
        assert!(discovery::validate(&aws).is_empty());
        aws.regions = vec!["eu west".into()];
        aws.profile = "x; rm".into();
        assert_eq!(discovery::validate(&aws).len(), 2);
        let mut r = conn("rabbitmq");
        r.url = "http://rabbit.example.com:15672".into();
        assert_eq!(discovery::validate(&r).len(), 2, "{:?}", discovery::validate(&r));
        assert_eq!(base64("guest:guest"), "Z3Vlc3Q6Z3Vlc3Q=");
        assert_eq!(base64("ab"), "YWI=");
        assert_eq!(base64("a"), "YQ==");
    }

    #[test]
    fn insecure_mongodb_options_are_refused() {
        for uri in [
            "mongodb+srv://cluster0.example.net/?tls=false",
            "mongodb+srv://cluster0.example.net/?ssl=false",
            "mongodb://db.example.com/?tls=true&tls=false",
            "mongodb://db.example.com/?tls=true&tlsAllowInvalidCertificates=true",
            "mongodb+srv://cluster0.example.net/?tlsAllowInvalidHostnames=true",
            "mongodb://db.example.com/?tls=true&tlsInsecure=true",
            "mongodb://127.0.0.1/?tlsInsecure=true",
            "mongodb+srv://c.example.net/?authMechanism=MONGODB-AWS&authMechanismProperties=AWS_SESSION_TOKEN:abc",
            "mongodb://db.example.invalid/?tls=true&authMechanism=MONGODB-AWS&authMechanismProperties=AWS_SESSION_%54%4f%4b%45%4e:demo-value",
            "mongodb://db.example.invalid/?tls=true&authMechanism%50roperties=SERVICE_NAME:mongodb",
            "mongodb://db.example.invalid/?tls=true&tls%49nsecure=true",
            "mongodb://db.example.invalid/?tls=%74rue&tlsAllowInvalidCertificates=%54RUE",
            "mongodb+srv://localhost/?tls=false",
        ] {
            assert!(discovery::mongo_uri_allowed(uri).is_err(), "{uri}");
        }
        for uri in ["mongodb://db.example.com/?tls=true&tlsAllowInvalidCertificates=false", "mongodb://127.0.0.1:27017/?directConnection=true", "mongodb+srv://c.example.net/?retryWrites=true"] {
            assert!(discovery::mongo_uri_allowed(uri).is_ok(), "{uri}");
        }
    }

    #[test]
    fn aws_errors_keep_only_the_code() {
        assert_eq!(aws_error("aws eks list-clusters: exit 254\nAn error occurred (AccessDeniedException) when calling the ListClusters operation: User: arn:aws:sts::123456789012:assumed-role/Dev/alice is not authorized"), "AccessDeniedException");
        assert_eq!(aws_error("The config profile (x) could not be found"), "credenziali o profilo non trovati");
        assert_eq!(aws_error("Error when retrieving token from sso: Token has expired and refresh failed"), "sessione scaduta: rinnova il login SSO");
        assert_eq!(aws_error("random output with arn:aws:iam::123456789012:role/x"), "errore della AWS CLI");
    }

    #[test]
    fn rancher_follows_pages_on_the_same_endpoint_only() {
        let serve = |next_base: Option<&str>| {
            let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            let url = format!("http://{}", listener.local_addr().unwrap());
            let next = format!("{}/v3/clusters?limit=1000&marker=m2", next_base.unwrap_or(&url));
            let page1: &'static str = Box::leak(format!(r#"{{"data":[{{"id":"c1","name":"one","state":"active"}}],"pagination":{{"next":"{next}"}}}}"#).into_boxed_str());
            let all = vec![
                ("/v3/settings/server-version", 200, r#"{"value":"v2.12.1"}"#),
                ("/v3/clusters?limit=1000&marker=m2", 200, r#"{"data":[{"id":"c2","name":"two","state":"active"}],"pagination":{"next":null}}"#),
                ("/v3/clusters", 200, page1),
                ("/v3/projects", 200, r#"{"data":[]}"#),
            ];
            (url, discovery::tests::stub_on(listener, all))
        };
        let dir = tempfile::tempdir().unwrap();
        let mut c = conn("rancher");
        let (url, handle) = serve(None);
        c.url = url;
        let snap = rancher(dir.path(), &c, "t").unwrap();
        handle.join().unwrap();
        assert_eq!(snap.clusters.iter().map(|c| c.name.as_str()).collect::<Vec<_>>(), ["one", "two"]);
        // A next link to another server is not followed: the whole read fails.
        let (url, handle) = serve(Some("http://127.0.0.2:9"));
        c.url = url;
        drop(handle); // left waiting for requests that never come
        let err = rancher(dir.path(), &c, "t").unwrap_err();
        assert!(err.contains("indirizzo diverso"), "{err}");
    }

    #[test]
    fn aws_operations_are_allowlisted() {
        let a = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert!(aws_allowed(&a(&["eks", "describe-cluster", "--name", "x"])));
        assert!(aws_allowed(&a(&["sts", "get-caller-identity"])));
        assert!(!aws_allowed(&a(&["eks", "update-cluster-config", "--name", "x"])));
        assert!(!aws_allowed(&a(&["rds", "delete-db-instance"])));
        assert!(!aws_allowed(&a(&["secretsmanager", "get-secret-value"])));
        assert!(!aws_allowed(&a(&["ssm", "get-parameter"])));
        assert!(!aws_allowed(&a(&["eks", "list-clusters", "--endpoint-url", "http://evil"])));
        assert!(!aws_allowed(&a(&["s3", "ls"])));
    }

    #[test]
    fn aws_results_are_rebuilt_and_reviewed() {
        let c: Value = serde_json::from_str(r#"{"name":"shop","version":"1.33","status":"ACTIVE","certificateAuthority":{"data":"LS0tLS1CRUdJTi"},
            "identity":{"oidc":{"issuer":"https://oidc"}},"resourcesVpcConfig":{"endpointPublicAccess":true,"publicAccessCidrs":["0.0.0.0/0"],"endpointPrivateAccess":false},
            "logging":{"clusterLogging":[{"types":["api"],"enabled":true},{"types":["audit"],"enabled":false}]}}"#).unwrap();
        let ng: Value = serde_json::from_str(r#"{"nodegroupName":"default","instanceTypes":["m6i.large"],"scalingConfig":{"minSize":1,"maxSize":1,"desiredSize":1},"version":"1.32"}"#).unwrap();
        let d: Value = serde_json::from_str(r#"{"DBInstanceIdentifier":"orders","Engine":"postgres","EngineVersion":"16.4","DBInstanceClass":"db.t4g.medium","MultiAZ":false,
            "PubliclyAccessible":true,"StorageEncrypted":false,"BackupRetentionPeriod":0,"DeletionProtection":false,"MasterUsername":"admin","Endpoint":{"Address":"orders.x.rds.amazonaws.com"}}"#).unwrap();
        let snap = AwsSnapshot {
            kind: "aws", connection: "aws".into(), environment: "prod".into(), account: "123456789012".into(), profile: String::new(), regions: vec!["eu-west-1".into()], taken_at: String::new(),
            eks: vec![eks_cluster("eu-west-1", &c, vec![nodegroup(&ng)])], rds: vec![rds_instance("eu-west-1", &d)],
            vpcs: vec![vpc("eu-west-1", &serde_json::json!({ "VpcId": "vpc-1", "CidrBlock": "172.31.0.0/16", "IsDefault": true }))], errors: vec![], complete: vec![], findings: vec![],
        };
        let text = serde_json::to_string(&snap).unwrap();
        for leaked in ["LS0tLS1CRUdJTi", "oidc", "MasterUsername", "admin"] {
            assert!(!text.contains(leaked), "{leaked}");
        }
        let rules: Vec<String> = aws_findings(&snap).into_iter().map(|f| f.rule).collect();
        for r in ["eks-public-endpoint", "eks-logging", "eks-nodegroup-skew", "eks-capacity", "rds-public", "rds-encryption", "rds-backup", "rds-multi-az", "rds-deletion-protection", "vpc-default"] {
            assert!(rules.iter().any(|x| x == r), "{r} in {rules:?}");
        }
    }

    #[test]
    fn database_and_broker_reviews() {
        let pg = PgSnapshot {
            kind: "postgresql", connection: "pg".into(), environment: "prod".into(), server: "db:5432".into(), taken_at: String::new(), version: String::new(),
            version_num: 130_014, in_recovery: false, databases: vec![], replicas: vec![], extensions: vec![], connections: 90,
            settings: vec![("ssl".into(), "off".into()), ("password_encryption".into(), "md5".into()), ("archive_mode".into(), "off".into()), ("max_connections".into(), "100".into())],
            findings: vec![],
        };
        let rules: Vec<String> = pg_findings(&pg, false, "2026-12-15").into_iter().map(|f| f.rule).collect();
        assert_eq!(rules, ["pg-eol", "pg-ssl", "pg-md5", "pg-archive", "pg-replica", "pg-connections"]);
        assert!(pg_findings(&pg, true, "2026-12-15").iter().all(|f| f.rule != "pg-ssl"));
        let eol = |num: i64, today: &str| {
            let s = PgSnapshot { version_num: num, settings: vec![], connections: 0, in_recovery: true, ..pg.clone() };
            pg_findings(&s, true, today).into_iter().find(|f| f.rule == "pg-eol").map(|f| f.severity)
        };
        assert_eq!(eol(140_020, "2026-11-11").as_deref(), Some("warning"));
        assert_eq!(eol(140_020, "2026-11-12").as_deref(), Some("error"), "14 is out of support from 2026-11-12");
        assert_eq!(eol(150_010, "2026-12-15").as_deref(), Some("warning"));
        assert_eq!(eol(170_002, "2026-12-15"), None);
        assert_eq!(eol(90_624, "2026-12-15").as_deref(), Some("error"), "9.6 numbering");

        let mut m = MongoSnapshot { kind: "mongodb", connection: "m".into(), environment: "prod".into(), hosts: "a:27017".into(), taken_at: String::new(), version: "6.0.14".into(), topology: "replica-set".into(), replica_set: Some("rs0".into()), shards: vec![], voters: Some(2), gaps: vec![], databases: vec![],
            members: vec![MongoMember { name: "a".into(), state: "PRIMARY".into(), health: true }, MongoMember { name: "b".into(), state: "(not reachable/healthy)".into(), health: false }], findings: vec![] };
        let rules: Vec<String> = mongo_findings(&m).into_iter().map(|f| f.rule).collect();
        assert_eq!(rules, ["mongo-eol", "mongo-voters", "mongo-member-health"]);
        // Unread voting configuration is reported as unknown, never as a healthy topology.
        m.voters = None;
        m.gaps = vec!["configurazione dei voti del replica set (replSetGetConfig)".into()];
        let rules: Vec<String> = mongo_findings(&m).into_iter().map(|f| f.rule).collect();
        assert_eq!(rules, ["mongo-eol", "mongo-unknown", "mongo-member-health"]);
        m.gaps.clear();
        m.topology = "standalone".into();
        m.version = "8.0.4".into();
        m.members.clear();
        assert_eq!(mongo_findings(&m).into_iter().map(|f| f.rule).collect::<Vec<_>>(), ["mongo-standalone"]);

        let q = |v: Value| rabbit_queue(&v);
        let queues = vec![
            q(json!({ "vhost": "/", "name": "orders", "type": "classic", "messages": 5000, "consumers": 0, "durable": true, "arguments": { "x-max-length": 10 } })),
            q(json!({ "vhost": "/", "name": "payments", "type": "quorum", "messages": 0, "consumers": 2, "durable": true, "arguments": {}, "effective_policy_definition": { "dead-letter-exchange": "dlx" } })),
        ];
        assert!(queues[1].dead_letter && !queues[0].dead_letter);
        let r = RabbitSnapshot { kind: "rabbitmq", connection: "r".into(), environment: "prod".into(), url: String::new(), taken_at: String::new(), version: "3.13.7".into(), cluster_name: "rabbit@a".into(),
            nodes: vec![("rabbit@a".into(), true), ("rabbit@b".into(), false)], alarms: vec!["rabbit@a: allarme memoria".into()], queues, findings: vec![] };
        let rules: Vec<String> = rabbit_findings(&r).into_iter().map(|f| f.rule).collect();
        assert_eq!(rules, ["rabbit-alarm", "rabbit-node-down", "rabbit-backlog", "rabbit-classic", "rabbit-dlx"]);
    }

    /// A server that accepts connections and never answers. Reports, per connection, when it was
    /// accepted and when the client closed it, until `stop` is set.
    /// When each connection was accepted and, if it was, closed by the client.
    type Seen = Vec<(Instant, Option<Instant>)>;

    fn silent_server() -> (u16, Arc<std::sync::atomic::AtomicBool>, std::thread::JoinHandle<Seen>) {
        use std::io::Read;
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let port = listener.local_addr().unwrap().port();
        let stop = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let flag = stop.clone();
        let handle = std::thread::spawn(move || {
            let mut conns: Vec<(std::net::TcpStream, Instant, Option<Instant>)> = vec![];
            while !flag.load(std::sync::atomic::Ordering::SeqCst) {
                if let Ok((stream, _)) = listener.accept() {
                    stream.set_nonblocking(true).unwrap();
                    conns.push((stream, Instant::now(), None));
                }
                let mut buf = [0u8; 4096];
                for (stream, _, closed) in conns.iter_mut().filter(|c| c.2.is_none()) {
                    match stream.read(&mut buf) {
                        Ok(0) => *closed = Some(Instant::now()),
                        Ok(_) => {}
                        Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {}
                        Err(_) => *closed = Some(Instant::now()),
                    }
                }
                std::thread::sleep(Duration::from_millis(10));
            }
            conns.into_iter().map(|(_, accepted, closed)| (accepted, closed)).collect()
        });
        (port, stop, handle)
    }

    /// After the deadline nothing of the read survives: every socket is closed, no new connection opens.
    fn assert_cancelled(service: &str, read: impl FnOnce(u16) -> Result<(), String>) {
        let (port, stop, handle) = silent_server();
        let started = Instant::now();
        let err = read(port).unwrap_err();
        let failed = Instant::now();
        assert!(err.contains("lettura interrotta"), "{service}: {err}");
        assert!(failed - started < Duration::from_secs(3), "{service}: deadline not honoured");
        std::thread::sleep(Duration::from_millis(1500));
        stop.store(true, std::sync::atomic::Ordering::SeqCst);
        let conns = handle.join().unwrap();
        assert!(!conns.is_empty(), "{service}: never connected");
        for (accepted, closed) in &conns {
            assert!(*accepted <= failed, "{service}: connection opened after the deadline");
            let closed = closed.unwrap_or_else(|| panic!("{service}: socket still open after the deadline"));
            assert!(closed <= failed + Duration::from_millis(500), "{service}: socket closed late");
        }
    }

    #[test]
    fn database_reads_are_cancelled_at_the_deadline() {
        let dir = tempfile::tempdir().unwrap();
        let short = Duration::from_millis(400);
        assert_cancelled("PostgreSQL", |port| {
            let mut c = conn("postgresql");
            (c.host, c.port, c.user, c.tls) = ("127.0.0.1".into(), port, "auditor".into(), "disable".into());
            postgres(dir.path(), &c, "pw", short).map(drop)
        });
        assert_cancelled("MongoDB", |port| {
            let mut c = conn("mongodb");
            c.uri = format!("mongodb://127.0.0.1:{port}/?directConnection=true");
            mongodb(dir.path(), &c, "", short).map(drop)
        });
    }

    /// Real servers, started by the caller: `cargo test --lib -- --ignored live_`
    /// with STRATUM_IT_PG (host:port, user postgres, password " stratum " with its spaces), STRATUM_IT_MONGO (uri)
    /// and STRATUM_IT_RABBIT (management URL, guest/guest).
    #[test]
    #[ignore]
    fn live_postgres() {
        let Ok(server) = std::env::var("STRATUM_IT_PG") else { return };
        let (host, port) = server.rsplit_once(':').unwrap();
        let dir = tempfile::tempdir().unwrap();
        let mut c = conn("postgresql");
        (c.host, c.port, c.user, c.tls) = (host.into(), port.parse().unwrap(), "postgres".into(), "disable".into());
        let snap = postgres(dir.path(), &c, " stratum ", READ_DEADLINE).unwrap();
        assert!(snap.version.starts_with("PostgreSQL"), "{}", snap.version);
        assert!(snap.databases.iter().any(|d| d.name == "postgres" && d.size_bytes.is_some()));
        assert!(snap.findings.iter().any(|f| f.rule == "pg-replica"));
        // The session is read-only: Stratum could not write even if it tried.
        let err = bounded("probe", Duration::from_secs(10), async {
            let mut config = tokio_postgres::Config::new();
            config.host(host).port(c.port).user("postgres").password(" stratum ").dbname("postgres").options("-c default_transaction_read_only=on");
            let (client, connection) = config.connect(tokio_postgres::NoTls).await.map_err(pg_error)?;
            tokio::spawn(connection);
            Ok(client.batch_execute("CREATE TABLE stratum_probe(x int)").await.map_err(pg_error))
        })
        .unwrap()
        .unwrap_err();
        assert!(err.contains("read-only"), "{err}");
        let audit = std::fs::read_to_string(std::fs::read_dir(dir.path().join("audit")).unwrap().next().unwrap().unwrap().path()).unwrap();
        assert!(audit.contains("SELECT pg_settings") && !audit.contains(" stratum "));
        // Spaces are part of the password: trimmed, it is a different one.
        assert_eq!(postgres(dir.path(), &c, "stratum", READ_DEADLINE).unwrap_err(), "PostgreSQL: autenticazione rifiutata (28P01)");
        assert_eq!(postgres(dir.path(), &c, "wrong", READ_DEADLINE).unwrap_err(), "PostgreSQL: autenticazione rifiutata (28P01)");
        let mut tls = c.clone();
        tls.tls = "verify".into();
        let err = postgres(dir.path(), &tls, " stratum ", READ_DEADLINE).unwrap_err();
        assert!(err.contains("TLS") || err.contains("SSL"), "{err}");
        c.port = 1;
        assert!(postgres(dir.path(), &c, " stratum ", READ_DEADLINE).unwrap_err().contains("error connecting"), "connection refused is explained");
    }

    #[test]
    #[ignore]
    fn live_mongodb() {
        let Ok(uri) = std::env::var("STRATUM_IT_MONGO") else { return };
        let dir = tempfile::tempdir().unwrap();
        let mut c = conn("mongodb");
        c.uri = uri;
        let snap = mongodb(dir.path(), &c, "", READ_DEADLINE).unwrap();
        assert!(snap.version.starts_with("8."), "{}", snap.version);
        assert!(snap.databases.iter().any(|(n, _)| n == "admin"));
        assert_eq!((snap.topology.as_str(), snap.voters, snap.gaps.len()), ("replica-set", Some(1), 0));
        eprintln!("{} {:?} {:?}", snap.topology, snap.members, snap.findings);
    }

    #[test]
    #[ignore]
    fn live_rabbitmq() {
        let Ok(url) = std::env::var("STRATUM_IT_RABBIT") else { return };
        let dir = tempfile::tempdir().unwrap();
        let mut c = conn("rabbitmq");
        (c.url, c.user) = (url, "guest".into());
        let snap = rabbitmq(dir.path(), &c, "guest").unwrap();
        assert!(snap.version.starts_with("3."), "{}", snap.version);
        assert_eq!(snap.nodes.len(), 1);
        assert!(snap.findings.iter().any(|f| f.rule == "rabbit-single-node"));
        assert!(snap.nodes.iter().all(|(_, running)| *running));
        eprintln!("{:?}", snap.queues);
        assert!(rabbitmq(dir.path(), &c, "wrong").unwrap_err().contains("401"));
    }

    #[test]
    fn rancher_reads_clusters_with_a_bearer_token() {
        let (url, handle) = discovery::tests::stub(vec![
            ("/v3/settings/server-version", 200, r#"{"value":"v2.12.1"}"#),
            ("/v3/clusters", 200, r#"{"data":[{"id":"local","name":"local","state":"active","provider":"k3s","version":{"gitVersion":"v1.33.4+k3s1"},"nodeCount":1,"caCert":"SECRET-CA"},{"id":"c-abc","name":"shop-prod","state":"unavailable","driver":"EKS","version":{"gitVersion":"v1.32.5-eks"}}]}"#),
            ("/v3/projects", 200, r#"{"data":[{"clusterId":"c-abc"},{"clusterId":"c-abc"},{"clusterId":"local"}]}"#),
        ]);
        let dir = tempfile::tempdir().unwrap();
        let mut c = conn("rancher");
        c.url = url;
        let snap = rancher(dir.path(), &c, "token-abc:xyz").unwrap();
        let heads = handle.join().unwrap();
        assert!(heads.iter().all(|h| h.to_ascii_lowercase().contains("authorization: bearer token-abc:xyz")));
        assert_eq!(snap.version, "v2.12.1");
        assert_eq!(snap.clusters.len(), 2);
        assert_eq!((snap.clusters[1].provider.as_str(), snap.clusters[1].projects, snap.clusters[0].nodes), ("EKS", 2, Some(1)));
        assert!(!serde_json::to_string(&snap).unwrap().contains("SECRET-CA"));
        assert_eq!(snap.findings.len(), 1);
        assert_eq!(snap.findings[0].rule, "rancher-cluster-state");
    }

    #[test]
    fn prometheus_reads_targets_rules_and_firing_alerts() {
        let (url, handle) = discovery::tests::stub(vec![
            ("/api/v1/status/buildinfo", 200, r#"{"status":"success","data":{"version":"2.55.0"}}"#),
            ("/api/v1/targets?state=active", 200, r#"{"status":"success","data":{"activeTargets":[{"labels":{"job":"orders-api","instance":"10.0.1.5:8080","__meta_secret":"DROP"},"health":"up","lastError":""},{"labels":{"job":"worker","instance":"10.0.1.9:8080"},"health":"down","lastError":"connection refused"}]}}"#),
            ("/api/v1/rules", 200, r#"{"status":"success","data":{"groups":[{"name":"slo","rules":[{"name":"HighErrorRate","type":"alerting","alerts":[{"state":"firing","labels":{"severity":"critical","service":"orders-api"}}]}]}]}}"#),
        ]);
        let dir = tempfile::tempdir().unwrap();
        let mut c = conn("prometheus");
        c.url = url;
        let snap = prometheus(dir.path(), &c, "").unwrap();
        let _ = handle.join().unwrap();
        assert_eq!(snap.version, "2.55.0");
        assert_eq!(snap.targets.len(), 2);
        assert_eq!(snap.rules_count, 1);
        assert_eq!(snap.firing_alerts.len(), 1);
        assert!(!serde_json::to_string(&snap).unwrap().contains("DROP"));
        assert!(snap.findings.iter().any(|f| f.rule == "prom-target-down"));
        assert!(snap.findings.iter().any(|f| f.rule == "prom-alert-firing"));
    }

    #[test]
    fn grafana_reads_datasources_and_dashboards_without_secrets() {
        let (url, handle) = discovery::tests::stub(vec![
            ("/api/health", 200, r#"{"database":"ok","version":"11.4.0"}"#),
            ("/api/datasources", 200, r#"[{"name":"Prometheus","type":"prometheus","access":"proxy","isDefault":true,"url":"http://prom.prod.internal:9090","basicAuthPassword":"LEAK","secureJsonData":{"httpHeaderValue1":"LEAK2"}}]"#),
            ("/api/search?type=dash-db&limit=200", 200, r#"[{"uid":"orders-1","title":"Orders Golden Signals","folderTitle":"SRE","tags":["slo"]}]"#),
            ("/api/v1/provisioning/alert-rules", 200, r#"[{"uid":"a1"},{"uid":"a2"}]"#),
        ]);
        let dir = tempfile::tempdir().unwrap();
        let mut c = conn("grafana");
        c.url = url;
        let snap = grafana(dir.path(), &c, "glsa_token_123").unwrap();
        let heads = handle.join().unwrap();
        assert!(heads.iter().all(|h| h.to_ascii_lowercase().contains("authorization: bearer glsa_token_123")));
        assert_eq!(snap.version, "11.4.0");
        assert_eq!(snap.datasources.len(), 1);
        assert_eq!(snap.dashboards.len(), 1);
        assert_eq!(snap.alert_rules_count, Some(2));
        let dumped = serde_json::to_string(&snap).unwrap();
        assert!(!dumped.contains("LEAK"));
        assert!(snap.findings.iter().any(|f| f.rule == "grafana-datasource-plain-http"));
    }
}
