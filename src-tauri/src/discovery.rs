//! Live Discovery (SPEC §4.9): read-only connectors to environments the user authorises.
//!
//! - Connections live in `discovery/connections.yaml`, inside the workspace they belong to, so a
//!   company connection never shows up in a personal workspace. They hold no secrets.
//! - Kubernetes: the user's own kubeconfig and a context they chose; only `kubectl get` on a fixed
//!   list of resource types (never Secrets or ConfigMaps) and `kubectl version`. What comes back is
//!   rebuilt field by field (no env, args, annotations, data) before it is stored or linted.
//! - SonarQube: HTTPS (plain HTTP only on loopback), token in the OS keychain, GET only, no redirects.
//! - Every command and request goes to `audit/discovery-YYYY-MM.jsonl`.
//! - The sanitised result of the last run is `discovery/<connection>.json`: the inventory import
//!   and the quality view work from it offline.

use crate::exec;
use crate::infra::Lint;
use crate::k8s;
use crate::secrets::secret_key;
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

const FILE: &str = "connections.yaml";
/// Resource types Discovery may read. Secrets and ConfigMaps are deliberately absent.
const RESOURCES: &[&str] = &["deployments.apps", "statefulsets.apps", "daemonsets.apps", "cronjobs.batch", "services", "ingresses.networking.k8s.io"];
const WORKLOADS: &[&str] = &["Deployment", "StatefulSet", "DaemonSet", "CronJob"];
const ENVIRONMENTS: &[&str] = crate::doc::ENVIRONMENTS;

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Connection {
    pub id: String,
    /// `kubernetes` or `sonarqube`.
    #[serde(rename = "type")]
    pub kind: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub label: String,
    /// Kubernetes: context name in the user's kubeconfig.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub context: String,
    /// Kubernetes: cluster name written in inventory assets.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub cluster: String,
    /// Kubernetes: `lab`, `dev`, `staging` or `prod`.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub environment: String,
    /// Kubernetes: namespaces to read; empty means all but `kube-*`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub namespaces: Vec<String>,
    /// SonarQube: server URL.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub url: String,
    /// SonarQube: project keys; empty means every project the token can browse.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub projects: Vec<String>,
    /// PostgreSQL: server host and port.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub host: String,
    #[serde(default, skip_serializing_if = "is_zero")]
    pub port: u16,
    /// PostgreSQL: database to connect to (default `postgres`); MongoDB: authentication database (default `admin`).
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub database: String,
    /// PostgreSQL, MongoDB, RabbitMQ: user name (the password is in the keychain).
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub user: String,
    /// PostgreSQL: `verify` (TLS, certificate checked against the system store) or `disable` (loopback only).
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub tls: String,
    /// MongoDB: connection string without credentials.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub uri: String,
    /// AWS: CLI profile (empty = default credential chain) and regions.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub profile: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub regions: Vec<String>,
}

fn is_zero(n: &u16) -> bool {
    *n == 0
}

/// Connection types whose credential Stratum keeps (in the OS keychain).
pub fn needs_secret(kind: &str) -> bool {
    matches!(kind, "sonarqube" | "rancher" | "postgresql" | "mongodb" | "rabbitmq" | "prometheus" | "grafana")
}

/// Loopback hosts: the only ones reachable without TLS.
pub fn loopback(host: &str) -> bool {
    matches!(host.trim_start_matches('[').trim_end_matches(']'), "127.0.0.1" | "localhost" | "::1")
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct ConnectionsFile {
    #[serde(default)]
    connections: Vec<Connection>,
}

fn dir(root: &Path) -> PathBuf {
    root.join("discovery")
}

pub fn connections(root: &Path) -> Result<Vec<Connection>, String> {
    let path = dir(root).join(FILE);
    if !path.exists() {
        return Ok(vec![]);
    }
    let text = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let file: ConnectionsFile = serde_norway::from_str(&text).map_err(|e| format!("discovery/{FILE} non valido: {e}"))?;
    Ok(file.connections)
}

fn write(root: &Path, list: Vec<Connection>) -> Result<(), String> {
    std::fs::create_dir_all(dir(root)).map_err(|e| e.to_string())?;
    let text = serde_norway::to_string(&ConnectionsFile { connections: list }).map_err(|e| e.to_string())?;
    let header = "# Connessioni Live Discovery: sola lettura, nessun segreto (token nel portachiavi del sistema).\n";
    crate::edit::write_atomic(&dir(root).join(FILE), &format!("{header}{text}"))
}

pub fn validate(c: &Connection) -> Vec<String> {
    let mut e = vec![];
    let slug = |s: &str| !s.is_empty() && s.len() <= 40 && s.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-');
    if !slug(&c.id) {
        e.push("id: lettere minuscole, cifre e -, al massimo 40 caratteri".into());
    }
    match c.kind.as_str() {
        "kubernetes" => {
            if c.context.trim().is_empty() || c.context.starts_with('-') {
                e.push("contesto kubectl obbligatorio".into());
            }
            if !slug(&c.cluster) {
                e.push("nome del cluster: lettere minuscole, cifre e -".into());
            }
            if !ENVIRONMENTS.contains(&c.environment.as_str()) {
                e.push(format!("ambiente: uno tra {}", ENVIRONMENTS.join(", ")));
            }
            for ns in c.namespaces.iter().filter(|n| !slug(n) && n.len() <= 63) {
                e.push(format!("namespace non valido: {ns}"));
            }
        }
        "sonarqube" => {
            if let Err(err) = url_allowed(&c.url) {
                e.push(err);
            }
            for p in c.projects.iter().filter(|p| p.is_empty() || p.len() > 400 || p.chars().any(char::is_whitespace)) {
                e.push(format!("chiave di progetto non valida: {p}"));
            }
        }
        "rancher" | "rabbitmq" | "prometheus" | "grafana" => {
            if let Err(err) = url_allowed(&c.url) {
                e.push(err);
            }
            environment(c, &mut e);
            if c.kind == "rabbitmq" && c.user.trim().is_empty() {
                e.push("utente obbligatorio".into());
            }
        }
        "postgresql" => {
            if !host_ok(&c.host) {
                e.push("host non valido".into());
            }
            if c.user.trim().is_empty() {
                e.push("utente obbligatorio".into());
            }
            match c.tls.as_str() {
                "verify" | "" => {}
                "disable" if loopback(&c.host) => {}
                "disable" => e.push("TLS disattivato solo verso questo computer: la password non può viaggiare in chiaro".into()),
                other => e.push(format!("tls: verify o disable, non {other}")),
            }
            environment(c, &mut e);
        }
        "mongodb" => {
            if let Err(err) = mongo_uri_allowed(&c.uri) {
                e.push(err);
            }
            environment(c, &mut e);
        }
        "aws" => {
            if !c.profile.is_empty() && !c.profile.chars().all(|ch| ch.is_ascii_alphanumeric() || "-_.".contains(ch)) {
                e.push("profilo AWS non valido".into());
            }
            if c.regions.is_empty() {
                e.push("almeno una regione (es. eu-west-1)".into());
            }
            for r in c.regions.iter().filter(|r| !r.split('-').count().eq(&3) || !r.chars().all(|ch| ch.is_ascii_lowercase() || ch.is_ascii_digit() || ch == '-')) {
                e.push(format!("regione non valida: {r}"));
            }
            environment(c, &mut e);
        }
        other => e.push(format!("tipo di connessione sconosciuto: {other}")),
    }
    e
}

fn environment(c: &Connection, e: &mut Vec<String>) {
    if !ENVIRONMENTS.contains(&c.environment.as_str()) {
        e.push(format!("ambiente: uno tra {}", ENVIRONMENTS.join(", ")));
    }
}

fn host_ok(h: &str) -> bool {
    !h.is_empty() && h.len() <= 253 && h.chars().all(|c| c.is_ascii_alphanumeric() || "-.:[]".contains(c))
}

/// `mongodb://` or `mongodb+srv://`, no credentials; plain connections only to this machine.
pub fn mongo_uri_allowed(uri: &str) -> Result<(), String> {
    let (scheme, rest) = uri.split_once("://").ok_or("connection string non valida: manca mongodb://")?;
    if !matches!(scheme, "mongodb" | "mongodb+srv") {
        return Err("connection string: schema mongodb:// o mongodb+srv://".into());
    }
    let hosts = rest.split(['/', '?']).next().unwrap_or_default();
    if hosts.is_empty() || hosts.contains('@') {
        return Err("connection string senza host o con credenziali: utente e password vanno nei campi della connessione".into());
    }
    // Checked as the driver reads it: percent-decoded, case-insensitive.
    let query = rest.split_once('?').map(|(_, q)| q).unwrap_or_default();
    let decoded: Vec<(String, String)> = query
        .split('&')
        .filter(|kv| !kv.is_empty())
        .map(|kv| kv.split_once('=').unwrap_or((kv, "")))
        .map(|(k, v)| (percent_decode(k).to_ascii_lowercase(), percent_decode(v).to_ascii_lowercase()))
        .collect();
    let options: Vec<(&str, &str)> = decoded.iter().map(|(k, v)| (k.as_str(), v.as_str())).collect();
    let option = |k: &str| options.iter().rev().find(|(key, _)| *key == k).map(|(_, v)| *v);
    // Certificate checks stay on: a TLS connection that accepts any certificate protects nothing.
    for insecure in ["tlsallowinvalidcertificates", "tlsallowinvalidhostnames", "tlsinsecure", "sslallowinvalidcertificates", "sslallowinvalidhostnames"] {
        if option(insecure).is_some_and(|v| v != "false") {
            return Err(format!("connection string: l'opzione {insecure} disattiva la verifica del certificato e non è ammessa"));
        }
    }
    // It can carry credentials (AWS_SESSION_TOKEN) and the supported form never needs it.
    if options.iter().any(|(k, _)| *k == "authmechanismproperties") {
        return Err("connection string: authMechanismProperties non è ammessa (può contenere credenziali)".into());
    }
    let explicit = option("tls").or(option("ssl"));
    let tls = match explicit {
        Some("true") => true,
        Some(_) => false,
        None => scheme == "mongodb+srv",
    };
    let all_local = scheme == "mongodb" && hosts.split(',').all(|h| loopback(h.rsplit_once(':').map_or(h, |(host, _)| host)));
    if tls || all_local { Ok(()) } else { Err("MongoDB remoto richiede TLS: tls=true nella connection string (o mongodb+srv senza tls=false)".into()) }
}

/// `%XX` decoding as in a URI query; malformed escapes are kept as they are.
fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Some(v) = s.get(i + 1..i + 3).and_then(|h| u8::from_str_radix(h, 16).ok()) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

pub fn save_connection(root: &Path, conn: Connection) -> Result<(), Vec<String>> {
    let errors = validate(&conn);
    if !errors.is_empty() {
        return Err(errors);
    }
    let mut list = connections(root).map_err(|e| vec![e])?;
    match list.iter_mut().find(|c| c.id == conn.id) {
        Some(existing) if existing.kind != conn.kind => return Err(vec![format!("l'id {} è già usato da una connessione {}", conn.id, existing.kind)]),
        Some(existing) => *existing = conn,
        None => list.push(conn),
    }
    write(root, list).map_err(|e| vec![e])
}

pub fn delete_connection(root: &Path, id: &str) -> Result<(), String> {
    let list = connections(root)?;
    let conn = list.iter().find(|c| c.id == id).ok_or_else(|| format!("connessione sconosciuta: {id}"))?.clone();
    // A hand-edited id must not name a file outside discovery/.
    if !id.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-') {
        return Err(format!("id di connessione non valido: {id}"));
    }
    if needs_secret(&conn.kind) {
        delete_token(root, &conn.kind, id)?;
    }
    let _ = std::fs::remove_file(dir(root).join(format!("{id}.json")));
    write(root, list.into_iter().filter(|c| c.id != id).collect())
}

/// A known connection, valid as `connections.yaml` holds it now: the file is editable by hand,
/// so nothing runs (or names a file) on what only the form checked when it was saved.
pub fn get(root: &Path, id: &str) -> Result<Connection, String> {
    let conn = connections(root)?.into_iter().find(|c| c.id == id).ok_or_else(|| format!("connessione sconosciuta: {id}"))?;
    match validate(&conn).as_slice() {
        [] => Ok(conn),
        errors => Err(format!("connessione {id} non valida in discovery/{FILE}: {}", errors.join("; "))),
    }
}

/// Serialises Discovery runs, saves and deletes: a snapshot is never written while its connection changes.
static BUSY: std::sync::Mutex<()> = std::sync::Mutex::new(());

pub fn exclusive() -> Result<std::sync::MutexGuard<'static, ()>, String> {
    BUSY.try_lock().map_err(|_| "un'altra operazione di Live Discovery è in corso: riprova al termine".to_string())
}

/// Last sanitised result of a connection, if it ran.
pub fn snapshot(root: &Path, id: &str) -> Result<Option<Value>, String> {
    get(root, id)?;
    let path = dir(root).join(format!("{id}.json"));
    if !path.exists() {
        return Ok(None);
    }
    let text = std::fs::read_to_string(path).map_err(|e| e.to_string())?;
    serde_json::from_str(&text).map(Some).map_err(|e| e.to_string())
}

pub(crate) fn store(root: &Path, id: &str, value: &impl Serialize) -> Result<(), String> {
    let text = serde_json::to_string_pretty(value).map_err(|e| e.to_string())?;
    crate::edit::write_atomic(&dir(root).join(format!("{id}.json")), &text)
}

// ---- Keychain --------------------------------------------------------------------

/// One entry per workspace and connection: the same id in two workspaces holds two tokens.
fn account(root: &Path, id: &str) -> String {
    format!("{}#{id}", root.display())
}

fn entry(root: &Path, kind: &str, id: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(&format!("stratum-studio-{kind}"), &account(root, id)).map_err(|e| format!("portachiavi del sistema non disponibile: {e}"))
}

pub fn set_token(root: &Path, kind: &str, id: &str, token: &str) -> Result<(), String> {
    if token.trim().is_empty() {
        return Err("credenziale vuota".into());
    }
    // API tokens are trimmed (pasted with a newline); passwords are kept byte for byte.
    let secret = if matches!(kind, "sonarqube" | "rancher") { token.trim() } else { token };
    entry(root, kind, id)?.set_password(secret).map_err(|e| format!("credenziale non salvata nel portachiavi: {e}"))
}

pub fn has_token(root: &Path, kind: &str, id: &str) -> bool {
    entry(root, kind, id).and_then(|e| e.get_password().map_err(|e| e.to_string())).is_ok()
}

pub(crate) fn token(root: &Path, kind: &str, id: &str) -> Result<String, String> {
    entry(root, kind, id)?.get_password().map_err(|_| "nessuna credenziale nel portachiavi per questa connessione: inseriscila nella connessione".to_string())
}

fn delete_token(root: &Path, kind: &str, id: &str) -> Result<(), String> {
    match entry(root, kind, id)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(format!("credenziale non rimossa dal portachiavi: {e}")),
    }
}

// ---- Kubernetes ------------------------------------------------------------------

/// Only `version` and `get` on the allowed resource types, never Secrets.
pub fn read_only(args: &[String]) -> bool {
    match args.first().map(String::as_str) {
        Some("version") => true,
        Some("get") => args.get(1).is_some_and(|r| r == "namespaces" || r.split(',').all(|t| RESOURCES.contains(&t))),
        Some("config") => args.get(1).is_some_and(|a| a == "get-contexts"),
        _ => false,
    }
}

fn kubectl(root: &Path, conn: &str, args: Vec<String>, timeout: Duration) -> Result<exec::Output, String> {
    if !read_only(&args) || args.iter().any(|a| a.contains("secret") || a == "--kubeconfig" || a.starts_with("--kubeconfig=")) {
        return Err("comando non ammesso in Discovery (solo lettura)".into());
    }
    let out = exec::run("kubectl", &args, None, &[], timeout)?;
    let fields = json!({ "connection": conn, "command": exec::display("kubectl", &args), "exit": out.code, "ms": out.elapsed.as_millis() as u64 });
    exec::audit(root, "discovery", fields)?;
    Ok(out)
}

/// Context names of the user's kubeconfig (names only: no server, no credentials).
pub fn contexts(root: &Path) -> Result<Vec<String>, String> {
    let out = kubectl(root, "contexts", vec!["config".into(), "get-contexts".into(), "-o".into(), "name".into()], Duration::from_secs(20))?;
    out.ok("kubectl config get-contexts")?;
    Ok(out.stdout.lines().map(str::trim).filter(|l| !l.is_empty()).map(String::from).collect())
}

#[derive(Debug, Serialize)]
pub struct Workload {
    pub kind: String,
    pub namespace: String,
    pub name: String,
    pub images: Vec<String>,
    pub replicas: Option<i64>,
    pub ready: Option<i64>,
    /// Services in the namespace whose selector matches the pod labels.
    pub services: Vec<String>,
    /// `ClusterIP`, `NodePort`, `LoadBalancer`… of those services.
    pub service_types: Vec<String>,
    /// Ingress hosts routed to those services.
    pub hosts: Vec<String>,
    pub labels: Map<String, Value>,
}

#[derive(Debug, Serialize)]
pub struct KubeSnapshot {
    #[serde(rename = "type")]
    pub kind: &'static str,
    pub connection: String,
    pub context: String,
    pub cluster: String,
    pub environment: String,
    pub taken_at: String,
    pub server_version: String,
    pub namespaces: Vec<String>,
    pub workloads: Vec<Workload>,
    pub services: usize,
    pub ingresses: usize,
    pub findings: Vec<Lint>,
}

pub fn run_kubernetes(root: &Path, conn: &Connection) -> Result<KubeSnapshot, String> {
    let base = |args: &[&str]| -> Vec<String> {
        let mut v: Vec<String> = args.iter().map(|s| s.to_string()).collect();
        v.extend(["--context".to_string(), conn.context.clone(), "--request-timeout=20s".into()]);
        v
    };
    let version = kubectl(root, &conn.id, base(&["version", "-o", "json"]), Duration::from_secs(40))?;
    version.ok(&format!("contesto {} non raggiungibile", conn.context))?;
    let server_version = serde_json::from_str::<Value>(&version.stdout).ok().and_then(|v| v["serverVersion"]["gitVersion"].as_str().map(String::from)).unwrap_or_default();

    let types = RESOURCES.join(",");
    let mut items = vec![];
    let namespaces: Vec<String> = if conn.namespaces.is_empty() {
        let out = kubectl(root, &conn.id, base(&["get", "namespaces", "-o", "json"]), Duration::from_secs(40))?;
        out.ok("lettura dei namespace")?;
        let all = list_items(&out.stdout)?;
        let names: Vec<String> = all.iter().filter_map(|n| n["metadata"]["name"].as_str()).filter(|n| !n.starts_with("kube-")).map(String::from).collect();
        let out = kubectl(root, &conn.id, base(&["get", &types, "-A", "-o", "json"]), Duration::from_secs(90))?;
        out.ok("lettura delle risorse")?;
        items.extend(list_items(&out.stdout)?.into_iter().filter(|i| i["metadata"]["namespace"].as_str().is_some_and(|n| names.iter().any(|x| x == n))));
        names
    } else {
        for ns in &conn.namespaces {
            let out = kubectl(root, &conn.id, base(&["get", &types, "-n", ns, "-o", "json"]), Duration::from_secs(60))?;
            out.ok(&format!("lettura del namespace {ns}"))?;
            items.extend(list_items(&out.stdout)?);
        }
        conn.namespaces.clone()
    };

    let clean: Vec<Value> = items.iter().filter_map(sanitize).collect();
    let snap = summarize(conn, server_version, namespaces, clean);
    store(root, &conn.id, &snap)?;
    Ok(snap)
}

fn list_items(json: &str) -> Result<Vec<Value>, String> {
    let v: Value = serde_json::from_str(json).map_err(|e| format!("risposta di kubectl non valida: {e}"))?;
    Ok(v["items"].as_array().cloned().unwrap_or_default())
}

fn summarize(conn: &Connection, server_version: String, namespaces: Vec<String>, clean: Vec<Value>) -> KubeSnapshot {
    let kind_of = |v: &Value| v["kind"].as_str().unwrap_or_default().to_string();
    let ns_of = |v: &Value| v["metadata"]["namespace"].as_str().unwrap_or_default().to_string();
    let name_of = |v: &Value| v["metadata"]["name"].as_str().unwrap_or_default().to_string();
    // Lint per namespace: cross checks (Service ↔ workload ↔ Ingress) never span namespaces.
    let mut findings = vec![];
    let spaces: BTreeSet<String> = clean.iter().map(ns_of).collect();
    for ns in &spaces {
        let docs: Vec<k8s::Manifest> = clean
            .iter()
            .filter(|v| &ns_of(v) == ns)
            .map(|v| k8s::Manifest { file: format!("{ns}/{}/{}", kind_of(v), name_of(v)), line: 0, text: String::new(), value: v.clone() })
            .collect();
        findings.extend(k8s::lint_manifests(&docs));
    }
    let services: Vec<&Value> = clean.iter().filter(|v| kind_of(v) == "Service").collect();
    let ingresses: Vec<&Value> = clean.iter().filter(|v| kind_of(v) == "Ingress").collect();
    let workloads = clean
        .iter()
        .filter(|v| WORKLOADS.contains(&kind_of(v).as_str()))
        .map(|v| {
            let template = if kind_of(v) == "CronJob" { &v["spec"]["jobTemplate"]["spec"]["template"] } else { &v["spec"]["template"] };
            let labels = template["metadata"]["labels"].as_object().cloned().unwrap_or_default();
            let ns = ns_of(v);
            let matched: Vec<&&Value> = services
                .iter()
                .filter(|s| ns_of(s) == ns)
                .filter(|s| s["spec"]["selector"].as_object().is_some_and(|sel| !sel.is_empty() && sel.iter().all(|(k, val)| labels.get(k) == Some(val))))
                .collect();
            let names: Vec<String> = matched.iter().map(|s| name_of(s)).collect();
            let hosts: BTreeSet<String> = ingresses
                .iter()
                .filter(|i| ns_of(i) == ns)
                .flat_map(|i| i["spec"]["rules"].as_array().cloned().unwrap_or_default())
                .filter(|rule| rule["http"]["paths"].as_array().is_some_and(|ps| ps.iter().any(|p| p["backend"]["service"]["name"].as_str().is_some_and(|n| names.iter().any(|x| x == n)))))
                .filter_map(|rule| rule["host"].as_str().map(String::from))
                .collect();
            let images = template["spec"]["containers"].as_array().into_iter().flatten().filter_map(|c| c["image"].as_str().map(String::from)).collect();
            Workload {
                kind: kind_of(v),
                namespace: ns,
                name: name_of(v),
                images,
                replicas: v["spec"]["replicas"].as_i64(),
                ready: v["status"]["readyReplicas"].as_i64().or_else(|| v["status"]["numberReady"].as_i64()),
                service_types: matched.iter().filter_map(|s| s["spec"]["type"].as_str().map(String::from)).collect::<BTreeSet<_>>().into_iter().collect(),
                services: names,
                hosts: hosts.into_iter().collect(),
                labels,
            }
        })
        .collect();
    KubeSnapshot {
        kind: "kubernetes",
        connection: conn.id.clone(),
        context: conn.context.clone(),
        cluster: conn.cluster.clone(),
        environment: conn.environment.clone(),
        taken_at: exec::utc_now().1,
        server_version,
        namespaces,
        workloads,
        services: services.len(),
        ingresses: ingresses.len(),
        findings,
    }
}

/// Copies only `keys` that are present.
fn pick(v: &Value, keys: &[&str]) -> Value {
    let mut out = Map::new();
    for k in keys {
        if let Some(x) = v.get(*k).filter(|x| !x.is_null()) {
            out.insert((*k).to_string(), x.clone());
        }
    }
    Value::Object(out)
}

fn labels(v: &Value) -> Value {
    let map: Map<String, Value> = v
        .as_object()
        .into_iter()
        .flatten()
        .filter(|(k, val)| !secret_key(k) && val.as_str().is_some_and(|s| s.len() <= 63))
        .map(|(k, val)| (k.clone(), val.clone()))
        .collect();
    Value::Object(map)
}

fn container(c: &Value) -> Value {
    let mut out = pick(c, &["name", "image", "resources"]);
    for probe in ["readinessProbe", "livenessProbe", "startupProbe"] {
        if c.get(probe).is_some_and(|p| !p.is_null()) {
            out[probe] = json!({});
        }
    }
    let sc = pick(&c["securityContext"], &["privileged", "allowPrivilegeEscalation", "runAsNonRoot", "readOnlyRootFilesystem"]);
    if sc.as_object().is_some_and(|m| !m.is_empty()) {
        out["securityContext"] = sc;
    }
    out
}

fn pod_spec(spec: &Value) -> Value {
    let mut out = pick(spec, &["hostNetwork", "hostPID", "hostIPC"]);
    let list = |key: &str| Value::Array(spec[key].as_array().into_iter().flatten().map(container).collect());
    out["containers"] = list("containers");
    if spec["initContainers"].is_array() {
        out["initContainers"] = list("initContainers");
    }
    let sc = pick(&spec["securityContext"], &["runAsNonRoot"]);
    if sc.as_object().is_some_and(|m| !m.is_empty()) {
        out["securityContext"] = sc;
    }
    let volumes: Vec<Value> = spec["volumes"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|vol| match vol.get("hostPath") {
            Some(hp) => json!({ "name": vol["name"], "hostPath": pick(hp, &["path"]) }),
            None => json!({ "name": vol["name"] }),
        })
        .collect();
    if !volumes.is_empty() {
        out["volumes"] = Value::Array(volumes);
    }
    out
}

fn template(t: &Value) -> Value {
    json!({ "metadata": { "labels": labels(&t["metadata"]["labels"]) }, "spec": pod_spec(&t["spec"]) })
}

/// Rebuilds an object from an allowlist of fields: what is not copied here is never stored.
pub fn sanitize(v: &Value) -> Option<Value> {
    let kind = v["kind"].as_str()?;
    let meta = &v["metadata"];
    let mut out = json!({
        "apiVersion": v["apiVersion"],
        "kind": kind,
        "metadata": { "name": meta["name"], "namespace": meta["namespace"], "labels": labels(&meta["labels"]) },
    });
    let spec = &v["spec"];
    out["spec"] = match kind {
        "Deployment" | "StatefulSet" | "DaemonSet" => {
            let mut s = pick(spec, &["replicas", "selector"]);
            s["template"] = template(&spec["template"]);
            s
        }
        "CronJob" => json!({ "schedule": spec["schedule"], "suspend": spec["suspend"], "jobTemplate": { "spec": { "template": template(&spec["jobTemplate"]["spec"]["template"]) } } }),
        "Service" => {
            let mut s = pick(spec, &["type", "selector"]);
            s["ports"] = Value::Array(spec["ports"].as_array().into_iter().flatten().map(|p| pick(p, &["name", "port", "targetPort", "protocol", "nodePort"])).collect());
            s
        }
        "Ingress" => {
            let rules: Vec<Value> = spec["rules"]
                .as_array()
                .into_iter()
                .flatten()
                .map(|r| {
                    let paths: Vec<Value> = r["http"]["paths"].as_array().into_iter().flatten().map(|p| json!({ "path": p["path"], "backend": { "service": pick(&p["backend"]["service"], &["name", "port"]) } })).collect();
                    json!({ "host": r["host"], "http": { "paths": paths } })
                })
                .collect();
            json!({ "ingressClassName": spec["ingressClassName"], "rules": rules })
        }
        _ => return None,
    };
    let status = pick(&v["status"], &["replicas", "readyReplicas", "availableReplicas", "numberReady"]);
    if status.as_object().is_some_and(|m| !m.is_empty()) {
        out["status"] = status;
    }
    Some(out)
}

// ---- SonarQube -------------------------------------------------------------------

/// HTTPS, or HTTP only towards this machine: a token never travels in clear on a network.
pub fn url_allowed(url: &str) -> Result<(), String> {
    let (scheme, rest) = url.split_once("://").ok_or("URL non valido: manca lo schema (https://)")?;
    let authority = rest.split(['/', '?', '#']).next().unwrap_or_default();
    if authority.is_empty() || authority.contains('@') {
        return Err("URL non valido: host mancante o credenziali nell'URL".into());
    }
    let host = if authority.starts_with('[') { authority.split(']').next().map(|h| format!("{h}]")).unwrap_or_default() } else { authority.split(':').next().unwrap_or_default().to_string() };
    match scheme {
        "https" => Ok(()),
        "http" if matches!(host.as_str(), "127.0.0.1" | "localhost" | "[::1]") => Ok(()),
        "http" => Err("SonarQube va raggiunto in HTTPS: il token non può viaggiare in chiaro (HTTP solo verso questo computer)".into()),
        _ => Err(format!("schema non ammesso: {scheme}")),
    }
}

fn encode(s: &str) -> String {
    s.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => (b as char).to_string(),
            _ => format!("%{b:02X}"),
        })
        .collect()
}

#[derive(Debug, Serialize)]
pub struct Project {
    pub key: String,
    pub name: String,
    /// `OK`, `ERROR`, `WARN` or `NONE` (never analysed / no gate).
    pub gate: String,
    pub coverage: Option<f64>,
    pub bugs: Option<f64>,
    pub vulnerabilities: Option<f64>,
    pub code_smells: Option<f64>,
    pub hotspots: Option<f64>,
    /// Technical debt in minutes (`sqale_index`).
    pub debt_minutes: Option<f64>,
    pub ncloc: Option<f64>,
}

#[derive(Debug, Serialize)]
pub struct SonarSnapshot {
    #[serde(rename = "type")]
    pub kind: &'static str,
    pub connection: String,
    pub url: String,
    pub taken_at: String,
    pub server_version: String,
    pub projects: Vec<Project>,
    pub errors: Vec<String>,
}

/// Read-only HTTP towards one service: GET only, no redirects, audited without query or credentials.
pub(crate) struct Http<'a> {
    pub root: &'a Path,
    pub conn: &'a Connection,
    pub agent: ureq::Agent,
    /// Full `Authorization` header value.
    pub auth: String,
    pub service: &'static str,
}

impl<'a> Http<'a> {
    pub fn new(root: &'a Path, conn: &'a Connection, auth: String, service: &'static str) -> Result<Self, String> {
        url_allowed(&conn.url)?;
        let config = ureq::Agent::config_builder().timeout_global(Some(Duration::from_secs(20))).http_status_as_error(false).max_redirects(0).build();
        Ok(Http { root, conn, agent: ureq::Agent::new_with_config(config), auth, service })
    }

    pub fn get(&self, path: &str) -> Result<String, String> {
        let url = format!("{}/{path}", self.conn.url.trim_end_matches('/'));
        let started = Instant::now();
        let req = self.agent.get(&url).header("Accept", "application/json");
        let req = if self.auth.is_empty() { req } else { req.header("Authorization", &self.auth) };
        let result = req.call();
        let (status, body) = match result {
            Ok(mut resp) => (Some(resp.status().as_u16()), resp.body_mut().read_to_string().map_err(|e| e.to_string())),
            Err(e) => (None, Err(e.to_string())),
        };
        let request = format!("GET /{}", path.split('?').next().unwrap_or(path));
        exec::audit(self.root, "discovery", json!({ "connection": self.conn.id, "request": request, "status": status, "ms": started.elapsed().as_millis() as u64 }))?;
        let service = self.service;
        let Some(status) = status else {
            return Err(format!("{service} non raggiungibile: {}", body.err().unwrap_or_default()));
        };
        match status {
            200 => body.map_err(|e| format!("{service}: risposta illeggibile: {e}")),
            401 => Err(format!("{service}: credenziali non valide o scadute (401)")),
            403 => Err(format!("{service}: permessi insufficienti per {request} (403)")),
            300..=399 => Err(format!("{service}: redirect non seguito ({status}); usa l'URL finale del server")),
            s => Err(format!("{service}: {request} ha risposto {s}")),
        }
    }

    pub fn json(&self, path: &str) -> Result<Value, String> {
        serde_json::from_str(&self.get(path)?).map_err(|e| format!("{}: risposta non valida: {e}", self.service))
    }
}

pub fn run_sonarqube(root: &Path, conn: &Connection) -> Result<SonarSnapshot, String> {
    let sonar = Http::new(root, conn, format!("Bearer {}", token(root, "sonarqube", &conn.id)?), "SonarQube")?;
    let server_version = sonar.get("api/server/version")?.trim().to_string();
    let keys: Vec<(String, String)> = if conn.projects.is_empty() {
        let v = sonar.json("api/components/search?qualifiers=TRK&ps=500")?;
        v["components"].as_array().into_iter().flatten().filter_map(|c| Some((c["key"].as_str()?.to_string(), c["name"].as_str().unwrap_or_default().to_string()))).collect()
    } else {
        conn.projects.iter().map(|k| (k.clone(), String::new())).collect()
    };
    let mut projects = vec![];
    let mut errors = vec![];
    for (key, name) in keys {
        match project(&sonar, &key, name) {
            Ok(p) => projects.push(p),
            Err(e) => errors.push(format!("{key}: {e}")),
        }
    }
    let snap = SonarSnapshot { kind: "sonarqube", connection: conn.id.clone(), url: conn.url.clone(), taken_at: exec::utc_now().1, server_version, projects, errors };
    store(root, &conn.id, &snap)?;
    Ok(snap)
}

fn project(sonar: &Http, key: &str, name: String) -> Result<Project, String> {
    let k = encode(key);
    let status = sonar.json(&format!("api/qualitygates/project_status?projectKey={k}"))?;
    let measures = sonar.json(&format!("api/measures/component?component={k}&metricKeys=coverage,bugs,vulnerabilities,code_smells,security_hotspots,sqale_index,ncloc"))?;
    let metric = |m: &str| measures["component"]["measures"].as_array().into_iter().flatten().find(|x| x["metric"] == m).and_then(|x| x["value"].as_str()).and_then(|s| s.parse().ok());
    Ok(Project {
        key: key.into(),
        name: measures["component"]["name"].as_str().map(String::from).filter(|n| !n.is_empty()).unwrap_or(if name.is_empty() { key.into() } else { name }),
        gate: status["projectStatus"]["status"].as_str().unwrap_or("NONE").into(),
        coverage: metric("coverage"),
        bugs: metric("bugs"),
        vulnerabilities: metric("vulnerabilities"),
        code_smells: metric("code_smells"),
        hotspots: metric("security_hotspots"),
        debt_minutes: metric("sqale_index"),
        ncloc: metric("ncloc"),
    })
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use std::io::{BufRead, BufReader, Write};
    use std::net::TcpListener;

    fn k8s(id: &str) -> Connection {
        Connection { id: id.into(), kind: "kubernetes".into(), context: "kind-dev".into(), cluster: "dev".into(), environment: "dev".into(), ..Connection::default() }
    }

    #[test]
    fn connections_are_validated_and_stored_without_secrets() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        save_connection(root, k8s("dev")).unwrap();
        let mut bad = k8s("Dev Cluster");
        bad.environment = "production".into();
        bad.context = "--kubeconfig=/x".into();
        let errors = save_connection(root, bad).unwrap_err();
        assert_eq!(errors.len(), 3, "{errors:?}");
        let mut s = k8s("dev");
        s.kind = "sonarqube".into();
        s.url = "https://sonar.example.com".into();
        assert!(save_connection(root, s).unwrap_err()[0].contains("già usato"));
        let text = std::fs::read_to_string(root.join("discovery/connections.yaml")).unwrap();
        assert!(text.contains("context: kind-dev") && !text.contains("token:"));
        assert_eq!(connections(root).unwrap().len(), 1);
        delete_connection(root, "dev").unwrap();
        assert!(connections(root).unwrap().is_empty());
    }

    #[test]
    fn urls_and_commands_are_confined() {
        assert!(url_allowed("https://sonar.example.com").is_ok());
        assert!(url_allowed("http://127.0.0.1:9000").is_ok());
        assert!(url_allowed("http://[::1]:9000/sonar").is_ok());
        assert!(url_allowed("http://sonar.example.com").unwrap_err().contains("HTTPS"));
        assert!(url_allowed("http://localhost.evil.com").is_err());
        assert!(url_allowed("https://user:pw@sonar.example.com").is_err());
        assert!(url_allowed("ftp://x").is_err());
        let args = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert!(read_only(&args(&["get", "deployments.apps,services", "-A", "-o", "json"])));
        assert!(read_only(&args(&["version", "-o", "json"])));
        assert!(!read_only(&args(&["get", "secrets", "-A"])));
        assert!(!read_only(&args(&["get", "services,secrets"])));
        assert!(!read_only(&args(&["get", "configmaps"])));
        assert!(!read_only(&args(&["delete", "pod", "x"])));
        assert!(!read_only(&args(&["apply", "-f", "-"])));
        assert!(!read_only(&args(&["exec", "deploy/x", "--", "sh"])));
        assert!(!read_only(&args(&["config", "view", "--raw"])));
        assert_eq!(encode("org:my project"), "org%3Amy%20project");
    }

    #[test]
    fn sanitize_keeps_shape_and_drops_secrets() {
        let raw: Value = serde_json::from_str(r#"{
          "apiVersion": "apps/v1", "kind": "Deployment",
          "metadata": { "name": "orders", "namespace": "shop", "labels": { "app": "orders", "db_password": "hunter2" },
                        "annotations": { "kubectl.kubernetes.io/last-applied-configuration": "{\"password\":\"hunter2\"}" },
                        "managedFields": [{}], "uid": "x" },
          "spec": { "replicas": 1, "selector": { "matchLabels": { "app": "orders" } },
            "template": { "metadata": { "labels": { "app": "orders" }, "annotations": { "x": "y" } },
              "spec": { "containers": [{ "name": "api", "image": "orders:1.4.2",
                "env": [{ "name": "DB_PASSWORD", "value": "hunter2" }], "envFrom": [{ "secretRef": { "name": "db" } }],
                "args": ["--password=hunter2"], "command": ["node"],
                "readinessProbe": { "exec": { "command": ["cat", "/secret"] } },
                "resources": { "limits": { "memory": "256Mi" } } }],
                "volumes": [{ "name": "creds", "secret": { "secretName": "db" } }, { "name": "logs", "hostPath": { "path": "/var/log" } }] } } },
          "status": { "replicas": 1, "readyReplicas": 1, "conditions": [{ "message": "x" }] }
        }"#).unwrap();
        let clean = sanitize(&raw).unwrap();
        let text = clean.to_string();
        for leaked in ["hunter2", "DB_PASSWORD", "secretRef", "last-applied", "managedFields", "\"uid\"", "/secret", "command", "conditions"] {
            assert!(!text.contains(leaked), "{leaked} in {text}");
        }
        assert_eq!(clean["spec"]["template"]["spec"]["containers"][0]["image"], "orders:1.4.2");
        assert_eq!(clean["spec"]["template"]["spec"]["containers"][0]["readinessProbe"], json!({}));
        assert_eq!(clean["spec"]["template"]["spec"]["volumes"][1]["hostPath"]["path"], "/var/log");
        assert!(sanitize(&json!({ "kind": "Secret", "data": { "a": "b" } })).is_none());
        assert!(sanitize(&json!({ "kind": "ConfigMap", "data": { "a": "b" } })).is_none());

        let service = json!({ "apiVersion": "v1", "kind": "Service", "metadata": { "name": "orders", "namespace": "shop" }, "spec": { "type": "ClusterIP", "selector": { "app": "orders" }, "ports": [{ "port": 80 }] } });
        let ingress = json!({ "apiVersion": "networking.k8s.io/v1", "kind": "Ingress", "metadata": { "name": "web", "namespace": "shop" }, "spec": { "rules": [{ "host": "shop.example.com", "http": { "paths": [{ "path": "/", "backend": { "service": { "name": "orders", "port": { "number": 80 } } } }] } }] } });
        let snap = summarize(&k8s("dev"), "v1.35.0".into(), vec!["shop".into()], vec![clean, sanitize(&service).unwrap(), sanitize(&ingress).unwrap()]);
        let w = &snap.workloads[0];
        assert_eq!((w.services.clone(), w.hosts.clone(), w.service_types.clone(), w.ready), (vec!["orders".to_string()], vec!["shop.example.com".to_string()], vec!["ClusterIP".to_string()], Some(1)));
        let rules: Vec<&str> = snap.findings.iter().map(|f| f.rule.as_str()).collect();
        assert!(rules.contains(&"single-replica") && rules.contains(&"host-path") && rules.contains(&"liveness-probe"), "{rules:?}");
        assert!(!rules.contains(&"readiness-probe") && !rules.contains(&"memory-limit"), "{rules:?}");
        assert_eq!(snap.findings[0].file, "shop/Deployment/orders");
    }

    /// A stand-in SonarQube on loopback: real HTTP, canned answers, records request heads.
    pub(crate) fn stub(answers: Vec<(&'static str, u16, &'static str)>) -> (String, std::thread::JoinHandle<Vec<String>>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        (url, stub_on(listener, answers))
    }

    /// Serves `answers` (first path prefix that matches) on a listener the test already knows the address of.
    pub(crate) fn stub_on(listener: TcpListener, answers: Vec<(&'static str, u16, &'static str)>) -> std::thread::JoinHandle<Vec<String>> {
        std::thread::spawn(move || {
            let mut seen = vec![];
            for _ in 0..answers.len() {
                let (mut stream, _) = listener.accept().unwrap();
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let mut head = String::new();
                loop {
                    let mut line = String::new();
                    reader.read_line(&mut line).unwrap();
                    if line == "\r\n" || line.is_empty() {
                        break;
                    }
                    head.push_str(&line);
                }
                let path = head.split_whitespace().nth(1).unwrap_or_default().to_string();
                let (_, status, body) = answers.iter().find(|(p, _, _)| path.starts_with(p)).copied().unwrap_or(("", 404, "{}"));
                write!(stream, "HTTP/1.1 {status} X\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).unwrap();
                seen.push(head);
            }
            seen
        })
    }

    #[test]
    fn sonarqube_reads_gate_and_measures_with_a_bearer_token() {
        let (url, handle) = stub(vec![
            ("/api/server/version", 200, "10.8.1"),
            ("/api/qualitygates/project_status?projectKey=shop%3Aorders", 200, r#"{"projectStatus":{"status":"ERROR"}}"#),
            ("/api/measures/component?component=shop%3Aorders", 200, r#"{"component":{"name":"Orders","measures":[{"metric":"coverage","value":"61.5"},{"metric":"vulnerabilities","value":"3"},{"metric":"sqale_index","value":"4800"}]}}"#),
        ]);
        let dir = tempfile::tempdir().unwrap();
        let conn = Connection { id: "sonar".into(), kind: "sonarqube".into(), url, projects: vec!["shop:orders".into()], ..Connection::default() };
        let sonar = Http::new(dir.path(), &conn, "Bearer squ_test".into(), "SonarQube").unwrap();
        assert_eq!(sonar.get("api/server/version").unwrap(), "10.8.1");
        let p = project(&sonar, "shop:orders", String::new()).unwrap();
        assert_eq!((p.name.as_str(), p.gate.as_str(), p.coverage, p.vulnerabilities, p.debt_minutes, p.bugs), ("Orders", "ERROR", Some(61.5), Some(3.0), Some(4800.0), None));
        let heads = handle.join().unwrap();
        assert!(heads.iter().all(|h| h.to_ascii_lowercase().contains("authorization: bearer squ_test")));
        let audit = std::fs::read_dir(dir.path().join("audit")).unwrap().next().unwrap().unwrap().path();
        let audit = std::fs::read_to_string(audit).unwrap();
        assert_eq!(audit.lines().count(), 3);
        assert!(!audit.contains("squ_test") && audit.contains("GET /api/measures/component"));
    }

    #[test]
    fn sonarqube_errors_are_explained() {
        let (url, handle) = stub(vec![("/api/server/version", 401, ""), ("/api/moved", 302, "")]);
        let dir = tempfile::tempdir().unwrap();
        let conn = Connection { id: "sonar".into(), kind: "sonarqube".into(), url, ..Connection::default() };
        let sonar = Http::new(dir.path(), &conn, "Bearer t".into(), "SonarQube").unwrap();
        assert!(sonar.get("api/server/version").unwrap_err().contains("401"));
        let e = sonar.get("api/moved").unwrap_err();
        assert!(e.contains("redirect"), "{e}");
        handle.join().unwrap();
    }
}
