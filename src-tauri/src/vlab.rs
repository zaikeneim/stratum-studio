//! Architecture Validation Lab (SPEC §4.17): a view, or a TO-BE and its AS-IS baseline, started as
//! a Docker Compose project on this machine; a fault is injected and the service is measured from
//! outside, before, during and after the fault.
//!
//! What runs:
//! - applications are replaced by a stand-in (Node.js, `node:24-alpine`) that answers `GET /` with
//!   200 only when every dependency answers: TCP connect for databases and brokers, `GET /` for
//!   other applications. Replicas are real containers, resolved through the Compose DNS;
//! - databases and brokers are their official images, empty, with a password made for the run;
//! - an `edge` stand-in calls the entry applications and is the only published port (127.0.0.1).
//!
//! Safety:
//! - only `docker` and `docker compose`, with arguments built here; the topology comes from the
//!   saved model, never from free text;
//! - every service but `edge` sits on an `internal` network: no way out of the machine;
//! - project `stratum-vlab-<run>`, removed with its volumes at the end, also when a step fails;
//! - one audit line per command in `audit/vlab-YYYY-MM.jsonl`.
//!
//! Honest limits: the stand-in measures reachability and the propagation of failures along the
//! modelled relationships, not the behaviour of the real application; the latency fault is
//! injected inside the stand-in (simulated), the others act on real containers and networks.

use crate::config::{self, Model, Role};
use crate::drlab::Docker;
use crate::exec;
use crate::lab::Env;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value as J};
use serde_norway::{Mapping, Value as Y};
use std::fmt::Write as _;
use std::hash::BuildHasher;
use std::time::{Duration, Instant};

pub const STANDIN_IMAGE: &str = "node:24-alpine";
pub const OUTCOMES: &[&str] = &["passed", "failed", "partial", "not-applicable", "not-tested", "inconclusive", "blocked"];
const SHORT: Duration = Duration::from_secs(60);
const UP: Duration = Duration::from_secs(900);
const BASELINE_S: f64 = 10.0;
const RECOVERY_MAX_S: f64 = 60.0;
const TICK: Duration = Duration::from_millis(250);
const MAX_REPLICAS: u64 = 5;
const LATENCY_MS: u64 = 400;

/// Fault scenario template (SPEC §11.2).
#[derive(Debug, Clone, Serialize)]
pub struct Scenario {
    pub id: &'static str,
    pub title: &'static str,
    /// `app`, `data` or `any`: what the target element must be.
    pub target: &'static str,
    pub risk: &'static str,
    pub action: &'static str,
    pub expected: &'static str,
    pub success: &'static str,
    pub evidence: &'static str,
    pub cleanup: &'static str,
    /// Injected inside the stand-in, not on a real resource.
    pub simulated: bool,
}

pub const SCENARIOS: &[Scenario] = &[
    Scenario {
        id: "instance-crash", title: "Crash di un'istanza applicativa", target: "app", risk: "laboratorio locale, nessun impatto esterno",
        action: "Il processo di una replica termina con errore; Docker lo riavvia (restart on-failure), come un container in CrashLoop che si riprende.",
        expected: "Con più repliche il servizio resta disponibile; con una sola, errori fino al riavvio.",
        success: "Disponibilità durante il guasto, tempo di recupero e p95 entro le soglie.",
        evidence: "Richieste dall'esterno ogni 250 ms con esito e latenza; comandi con codice di uscita.",
        cleanup: "Progetto Compose rimosso con i volumi.", simulated: false,
    },
    Scenario {
        id: "instance-loss", title: "Perdita di un'istanza (container fermato)", target: "app", risk: "laboratorio locale, nessun impatto esterno",
        action: "Una replica viene fermata per la durata del guasto e poi riavviata, come la perdita di un pod o di un nodo senza rischedulazione.",
        expected: "Con più repliche il traffico va sulle altre; con una sola il servizio è giù per tutta la finestra.",
        success: "Disponibilità durante il guasto, tempo di recupero dopo il riavvio e p95 entro le soglie.",
        evidence: "Richieste dall'esterno ogni 250 ms con esito e latenza; comandi con codice di uscita.",
        cleanup: "Container riavviato, poi progetto Compose rimosso con i volumi.", simulated: false,
    },
    Scenario {
        id: "dependency-down", title: "Indisponibilità di una dipendenza", target: "any", risk: "laboratorio locale, nessun impatto esterno",
        action: "Tutte le istanze dell'elemento (database, broker o applicazione) vengono fermate per la durata del guasto e poi riavviate.",
        expected: "Errori su tutto ciò che dipende dall'elemento lungo le relazioni modellate; recupero dopo il riavvio.",
        success: "Disponibilità durante il guasto, tempo di recupero dopo il riavvio e p95 entro le soglie.",
        evidence: "Richieste dall'esterno ogni 250 ms con esito e latenza; comandi con codice di uscita.",
        cleanup: "Container riavviati, poi progetto Compose rimosso con i volumi.", simulated: false,
    },
    Scenario {
        id: "network-partition", title: "Perdita di connettività", target: "any", risk: "laboratorio locale, nessun impatto esterno",
        action: "Le istanze dell'elemento vengono scollegate dalla rete del laboratorio e ricollegate a fine guasto.",
        expected: "Errori o timeout verso l'elemento; recupero alla riconnessione.",
        success: "Disponibilità durante il guasto, tempo di recupero dopo la riconnessione e p95 entro le soglie.",
        evidence: "Richieste dall'esterno ogni 250 ms con esito e latenza; comandi con codice di uscita.",
        cleanup: "Rete ricollegata, poi progetto Compose rimosso con i volumi.", simulated: false,
    },
    Scenario {
        id: "latency", title: "Latenza aggiunta (simulata)", target: "app", risk: "laboratorio locale, nessun impatto esterno",
        action: "Ogni istanza dell'applicazione ritarda le risposte di 400 ms per la durata del guasto. Il ritardo è introdotto dal sostituto applicativo, non dalla rete.",
        expected: "Latenza più alta a valle; errori solo se si superano i timeout.",
        success: "p95 durante il guasto entro la soglia, disponibilità e recupero entro le soglie.",
        evidence: "Richieste dall'esterno ogni 250 ms con esito e latenza; comandi con codice di uscita.",
        cleanup: "Ritardo azzerato, poi progetto Compose rimosso con i volumi.", simulated: true,
    },
];

pub fn scenario(id: &str) -> Option<&'static Scenario> {
    SCENARIOS.iter().find(|s| s.id == id)
}

/// Element of a view that the lab can start, so a fault can target it.
#[derive(Debug, Clone, Serialize)]
pub struct Target {
    pub id: String,
    pub name: String,
    /// `app` or `data`.
    pub role: &'static str,
    /// Instances the lab starts.
    pub replicas: u64,
    /// Called by the edge: the entry point of the measured service.
    pub entry: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct Targets {
    pub targets: Vec<Target>,
    /// Elements left out of the lab, with the reason.
    pub skipped: Vec<String>,
}

/// Elements of a saved view the lab would start.
pub fn targets(id: &str, meta: &J) -> Result<Targets, String> {
    let m = config::model(id, meta)?;
    let entry = entries(&m);
    let targets = m.nodes.iter().enumerate().map(|(i, n)| Target {
        id: n.id.clone(),
        name: n.name.clone(),
        role: if matches!(n.role, Role::App) { "app" } else { "data" },
        replicas: replicas(n),
        entry: entry.contains(&i),
    }).collect();
    Ok(Targets { targets, skipped: m.skipped.iter().map(|(n, why)| format!("{n}: {why}")).collect() })
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct Request {
    pub architecture: String,
    /// Also run the AS-IS baseline of a TO-BE, with the same scenario and target.
    pub compare: bool,
    pub scenario: String,
    /// Node id of the element the fault acts on.
    pub target: String,
    pub fault_seconds: u64,
    pub availability_min_pct: f64,
    pub recovery_max_s: f64,
    pub p95_max_ms: f64,
}

impl Request {
    pub fn check(&self) -> Result<&'static Scenario, String> {
        let s = scenario(&self.scenario).ok_or_else(|| format!("scenario sconosciuto: {}", self.scenario))?;
        if !(5..=120).contains(&self.fault_seconds) {
            return Err("durata del guasto fra 5 e 120 secondi".into());
        }
        if !(0.0..=100.0).contains(&self.availability_min_pct) || !(1.0..=600.0).contains(&self.recovery_max_s) || !(1.0..=60_000.0).contains(&self.p95_max_ms) {
            return Err("soglie non valide: disponibilità 0–100 %, recupero 1–600 s, p95 1–60000 ms".into());
        }
        Ok(s)
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct Metrics {
    pub requests: u64,
    pub ok: u64,
    pub baseline_availability_pct: f64,
    pub fault_availability_pct: f64,
    pub recovery_availability_pct: f64,
    pub baseline_p95_ms: Option<f64>,
    pub fault_p50_ms: Option<f64>,
    pub fault_p95_ms: Option<f64>,
    /// Successful requests per second during the fault, from one sequential client.
    pub fault_throughput_rps: f64,
    pub longest_outage_s: f64,
    /// From the end of the fault (or the crash, which heals by itself) to 3 successes in a row.
    pub recovery_s: Option<f64>,
    /// `docker stats` of the whole project after the baseline.
    pub cpu_pct: Option<f64>,
    pub memory_mib: Option<f64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Criterion {
    pub name: String,
    pub required: String,
    pub observed: String,
    pub ok: bool,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct Run {
    pub architecture: String,
    pub title: String,
    /// `as-is` or `to-be`.
    pub scenario_kind: String,
    /// Fingerprint of the saved model at run time: a later change makes the result outdated.
    pub revision: String,
    pub outcome: String,
    pub target_name: String,
    pub target_replicas: u64,
    /// `service ×replicas (image)`.
    pub services: Vec<String>,
    pub metrics: Option<Metrics>,
    pub criteria: Vec<Criterion>,
    pub notes: Vec<String>,
    pub error: Option<String>,
    pub log: Vec<String>,
}

#[derive(Debug, Default, Serialize)]
pub struct Host {
    pub docker_version: String,
    pub compose_version: String,
    pub cpus: String,
    pub memory_gb: String,
}

#[derive(Debug, Serialize)]
pub struct Doctor {
    pub docker: Option<String>,
    pub compose: Option<String>,
    pub daemon: bool,
    pub images: Vec<(String, bool)>,
    pub problems: Vec<String>,
}

// ------------------------------------------------------------------ stand-in

/// Stand-in application, mounted read-only from the run folder.
const STANDIN: &str = r#"const http = require('http'), net = require('net'), dns = require('dns').promises;
const NAME = process.env.NAME, DEPS = JSON.parse(process.env.DEPS || '[]');
let delay = 0;
function tcp(host, port, ms) {
  return new Promise((done) => {
    const s = net.connect({ host, port });
    const t = setTimeout(() => { s.destroy(); done(false); }, ms);
    s.on('connect', () => { clearTimeout(t); s.destroy(); done(true); });
    s.on('error', () => { clearTimeout(t); done(false); });
  });
}
function get(host, port, ms) {
  return new Promise((done) => {
    const q = http.get({ host, port, path: '/', timeout: ms }, (res) => { res.resume(); done(res.statusCode === 200); });
    q.on('timeout', () => { q.destroy(); done(false); });
    q.on('error', () => done(false));
  });
}
async function reach(d) {
  let addrs;
  try { addrs = (await dns.lookup(d.host, { all: true, family: 4 })).map((a) => a.address); } catch { return false; }
  addrs.sort(() => Math.random() - 0.5);
  for (const a of addrs) if (d.http ? await get(a, d.port, 1500) : await tcp(a, d.port, 1000)) return true;
  return false;
}
http.createServer(async (req, res) => {
  if (req.url === '/crash') { res.end('crash'); setTimeout(() => process.exit(1), 20); return; }
  if (req.url.startsWith('/fault?latency=')) { delay = Math.min(5000, parseInt(req.url.split('=')[1], 10) || 0); res.end('ok'); return; }
  if (delay) await new Promise((r) => setTimeout(r, delay));
  const results = await Promise.all(DEPS.map(reach));
  const ok = results.every(Boolean);
  res.writeHead(ok ? 200 : 503, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ name: NAME, ok, deps: DEPS.map((d, i) => ({ name: d.host, ok: results[i] })) }));
}).listen(8080);
process.on('SIGTERM', () => process.exit(0));
"#;

fn s(v: impl Into<String>) -> Y {
    Y::String(v.into())
}

fn seq(v: Vec<Y>) -> Y {
    Y::Sequence(v)
}

fn map<const N: usize>(pairs: [(&str, Y); N]) -> Y {
    let mut m = Mapping::new();
    for (k, v) in pairs {
        m.insert(s(k), v);
    }
    Y::Mapping(m)
}

/// Applications that no other application calls: where the edge sends its requests.
pub(crate) fn entries(m: &Model) -> Vec<usize> {
    let apps: Vec<usize> = m.nodes.iter().enumerate().filter(|(_, n)| matches!(n.role, Role::App)).map(|(i, _)| i).collect();
    let called = |i: usize| m.links.iter().any(|(src, t, _)| *t == i && matches!(m.nodes[*src].role, Role::App));
    let free: Vec<usize> = apps.iter().copied().filter(|i| !called(*i)).collect();
    if free.is_empty() { apps.into_iter().take(1).collect() } else { free }
}

pub(crate) fn replicas(n: &config::Node) -> u64 {
    match n.role {
        Role::App => n.replicas.unwrap_or(1).clamp(1, MAX_REPLICAS),
        Role::Data(_) => 1,
    }
}

fn data_tag(n: &config::Node, default: &str) -> String {
    n.text("version").filter(|v| v.len() <= 30 && v.chars().all(|c| c.is_ascii_alphanumeric() || ".-".contains(c))).unwrap_or_else(|| default.to_string())
}

/// Compose file of the lab project; `password` is made for the run and dies with it.
pub(crate) fn compose(m: &Model, label: &str, password: &str) -> Result<(String, Vec<String>), String> {
    let entry = entries(m);
    if entry.is_empty() {
        return Err("il laboratorio richiede almeno un'applicazione nella vista".into());
    }
    let mut notes = vec![];
    let mut services = Mapping::new();
    let lab_net = || seq(vec![s("lab")]);
    let labels = || map([("stratum.vlab", s(label))]);
    let standin = |name: &str, deps: Vec<J>, nets: Y| {
        let mut svc = Mapping::new();
        svc.insert(s("image"), s(STANDIN_IMAGE));
        svc.insert(s("command"), seq(vec![s("node"), s("/app/standin.js")]));
        svc.insert(s("configs"), seq(vec![map([("source", s("standin")), ("target", s("/app/standin.js"))])]));
        svc.insert(s("environment"), map([("NAME", s(name)), ("DEPS", s(J::Array(deps).to_string()))]));
        svc.insert(s("restart"), s("on-failure"));
        svc.insert(s("networks"), nets);
        svc.insert(s("read_only"), Y::Bool(true));
        svc.insert(s("security_opt"), seq(vec![s("no-new-privileges:true")]));
        svc.insert(s("labels"), labels());
        svc
    };
    for (i, w) in m.nodes.iter().enumerate() {
        let svc = match w.role {
            Role::App => {
                let deps: Vec<J> = m.links.iter().filter(|(src, _, _)| *src == i).map(|(_, t, _)| {
                    let t = &m.nodes[*t];
                    match t.role {
                        Role::Data(d) => json!({ "host": t.slug, "port": d.port, "http": false }),
                        Role::App => json!({ "host": t.slug, "port": 8080, "http": true }),
                    }
                }).collect();
                let mut svc = standin(&w.slug, deps, lab_net());
                svc.insert(s("deploy"), map([("replicas", Y::Number(replicas(w).into()))]));
                if w.replicas.is_none() {
                    notes.push(format!("{}: repliche non dichiarate, avviata 1 istanza", w.name));
                } else if w.replicas.unwrap_or(0) > MAX_REPLICAS {
                    notes.push(format!("{}: {} repliche dichiarate, il laboratorio ne avvia {MAX_REPLICAS}", w.name, w.replicas.unwrap_or(0)));
                }
                svc
            }
            Role::Data(d) => {
                let mut svc = Mapping::new();
                svc.insert(s("image"), s(format!("{}:{}", d.image, data_tag(w, d.tag))));
                let mut env = Mapping::new();
                if let Some((k, v)) = d.user {
                    env.insert(s(k), s(v));
                }
                env.insert(s(d.password), s(password));
                if d.tech == "redis" {
                    env.insert(s("REDIS_PASSWORD"), s(password));
                    svc.insert(s("command"), seq(vec![s("sh"), s("-c"), s("exec redis-server --requirepass \"$$REDIS_PASSWORD\"")]));
                }
                svc.insert(s("environment"), Y::Mapping(env));
                svc.insert(s("healthcheck"), map([
                    ("test", seq(d.health.iter().map(|x| s(*x)).collect())),
                    ("interval", s("2s")),
                    ("timeout", s("5s")),
                    ("retries", Y::Number(60.into())),
                ]));
                svc.insert(s("restart"), s("no"));
                svc.insert(s("networks"), lab_net());
                svc.insert(s("labels"), labels());
                if w.replicas.is_some_and(|r| r > 1) || w.component == "mongodb-replica-set" || w.component == "rabbitmq-cluster" {
                    notes.push(format!("{}: avviato come istanza singola; replica e failover dei dati non sono riprodotti", w.name));
                }
                svc
            }
        };
        services.insert(s(&w.slug), Y::Mapping(svc));
    }
    let edge_deps = entry.iter().map(|i| json!({ "host": m.nodes[*i].slug, "port": 8080, "http": true })).collect();
    let mut edge = standin("edge", edge_deps, seq(vec![s("lab"), s("front")]));
    edge.insert(s("ports"), seq(vec![s("127.0.0.1::8080")]));
    edge.insert(s("restart"), s("unless-stopped"));
    services.insert(s("edge"), Y::Mapping(edge));
    for (name, _) in &m.skipped {
        notes.push(format!("{name}: non avviato nel laboratorio (componente non supportato)"));
    }
    let root = map([
        ("name", s(format!("stratum-vlab-{label}"))),
        ("services", Y::Mapping(services)),
        ("networks", map([("lab", map([("internal", Y::Bool(true))])), ("front", map([]))])),
        ("configs", map([("standin", map([("file", s("./standin.js"))]))])),
    ]);
    Ok((serde_norway::to_string(&root).map_err(|e| e.to_string())?, notes))
}

// ------------------------------------------------------------------ measurements

#[derive(Debug, Clone, Copy)]
pub(crate) struct Sample {
    pub t: f64,
    /// 0 baseline, 1 fault, 2 recovery.
    pub phase: u8,
    pub ok: bool,
    pub ms: f64,
}

fn percentile(mut v: Vec<f64>, p: f64) -> Option<f64> {
    if v.is_empty() {
        return None;
    }
    v.sort_by(|a, b| a.total_cmp(b));
    let rank = ((p / 100.0) * v.len() as f64).ceil() as usize;
    Some((v[rank.clamp(1, v.len()) - 1] * 10.0).round() / 10.0)
}

fn round1(x: f64) -> f64 {
    (x * 10.0).round() / 10.0
}

/// Metrics from the samples; `resolved` is when the fault ended (or was injected, for a crash).
pub(crate) fn metrics(samples: &[Sample], fault_s: f64, resolved: f64) -> Metrics {
    let phase = |p: u8| samples.iter().filter(move |x| x.phase == p);
    let avail = |p: u8| {
        let n = phase(p).count();
        if n == 0 { 0.0 } else { round1(phase(p).filter(|x| x.ok).count() as f64 * 100.0 / n as f64) }
    };
    let ok_ms = |p: u8| phase(p).filter(|x| x.ok).map(|x| x.ms).collect::<Vec<_>>();
    let mut longest = 0.0f64;
    let mut start: Option<f64> = None;
    for x in samples {
        match (x.ok, start) {
            (false, None) => start = Some(x.t),
            (true, Some(t0)) => {
                longest = longest.max(x.t - t0);
                start = None;
            }
            _ => {}
        }
    }
    if let (Some(t0), Some(last)) = (start, samples.last()) {
        longest = longest.max(last.t - t0 + TICK.as_secs_f64());
    }
    let after: Vec<&Sample> = samples.iter().filter(|x| x.t >= resolved).collect();
    let failed_since_fault = samples.iter().any(|x| x.phase > 0 && !x.ok);
    let recovery = if !failed_since_fault {
        Some(0.0)
    } else {
        after.windows(3).find(|w| w.iter().all(|x| x.ok)).map(|w| round1((w[0].t - resolved).max(0.0)))
    };
    Metrics {
        requests: samples.len() as u64,
        ok: samples.iter().filter(|x| x.ok).count() as u64,
        baseline_availability_pct: avail(0),
        fault_availability_pct: avail(1),
        recovery_availability_pct: avail(2),
        baseline_p95_ms: percentile(ok_ms(0), 95.0),
        fault_p50_ms: percentile(ok_ms(1), 50.0),
        fault_p95_ms: percentile(ok_ms(1), 95.0),
        fault_throughput_rps: round1(phase(1).filter(|x| x.ok).count() as f64 / fault_s.max(1.0)),
        longest_outage_s: round1(longest),
        recovery_s: recovery,
        cpu_pct: None,
        memory_mib: None,
    }
}

pub(crate) fn judge(m: &Metrics, r: &Request) -> (Vec<Criterion>, &'static str) {
    let ms = |v: Option<f64>| v.map(|x| format!("{x:.0} ms")).unwrap_or_else(|| "nessuna risposta".into());
    let c = vec![
        Criterion { name: "Disponibilità durante il guasto".into(), required: format!("≥ {} %", r.availability_min_pct), observed: format!("{} %", m.fault_availability_pct), ok: m.fault_availability_pct >= r.availability_min_pct },
        Criterion { name: "Tempo di recupero".into(), required: format!("≤ {} s", r.recovery_max_s), observed: m.recovery_s.map(|x| format!("{x} s")).unwrap_or_else(|| format!("non recuperato in {RECOVERY_MAX_S} s")), ok: m.recovery_s.is_some_and(|x| x <= r.recovery_max_s) },
        Criterion { name: "Latenza p95 durante il guasto".into(), required: format!("≤ {} ms", r.p95_max_ms), observed: ms(m.fault_p95_ms), ok: m.fault_p95_ms.is_some_and(|x| x <= r.p95_max_ms) },
    ];
    let passed = c.iter().filter(|x| x.ok).count();
    let outcome = if passed == c.len() { "passed" } else if passed == 0 { "failed" } else { "partial" };
    (c, outcome)
}

fn parse_mem(s: &str) -> Option<f64> {
    let v = s.split('/').next()?.trim();
    let (num, unit) = v.split_at(v.find(|c: char| c.is_ascii_alphabetic())?);
    let n: f64 = num.trim().parse().ok()?;
    Some(match unit {
        "B" => n / 1_048_576.0,
        "KiB" | "kB" => n / 1024.0,
        "MiB" | "MB" => n,
        "GiB" | "GB" => n * 1024.0,
        _ => return None,
    })
}

// ------------------------------------------------------------------ execution

struct Lab<'a, 'b> {
    d: &'b mut Docker<'a>,
    project: String,
    file: String,
    dir: String,
}

impl Lab<'_, '_> {
    fn compose(&mut self, args: &[&str], timeout: Duration) -> Result<exec::Output, String> {
        let mut full = vec!["compose", "-p", &self.project, "-f", &self.file, "--project-directory", &self.dir];
        full.extend_from_slice(args);
        let full: Vec<String> = full.iter().map(|x| x.to_string()).collect();
        let refs: Vec<&str> = full.iter().map(String::as_str).collect();
        self.d.run(&refs, timeout)
    }

    fn containers(&mut self, service: &str) -> Result<Vec<String>, String> {
        let out = self.compose(&["ps", "-q", service], SHORT)?;
        out.ok("docker compose ps")?;
        let ids: Vec<String> = out.stdout.lines().map(str::trim).filter(|l| !l.is_empty() && l.chars().all(|c| c.is_ascii_hexdigit())).map(String::from).collect();
        if ids.is_empty() { Err(format!("nessun container in esecuzione per {service}")) } else { Ok(ids) }
    }
}

/// Probe from the host: one request at a time, every tick.
fn sample(agent: &ureq::Agent, url: &str, t0: Instant, phase: u8, until: impl Fn(&[Sample]) -> bool, out: &mut Vec<Sample>) {
    loop {
        let start = Instant::now();
        let ok = agent.get(url).call().is_ok_and(|r| r.status().as_u16() == 200);
        let ms = start.elapsed().as_secs_f64() * 1000.0;
        out.push(Sample { t: start.duration_since(t0).as_secs_f64(), phase, ok, ms });
        if until(out) {
            return;
        }
        if let Some(rest) = TICK.checked_sub(start.elapsed()) {
            std::thread::sleep(rest);
        }
    }
}

pub fn host(env: &Env) -> Result<Host, String> {
    let mut d = Docker { env, mode: "vlab", label: "host".into(), log: vec![] };
    let info = d.ok(&["info", "--format", "{{.NCPU}} {{.MemTotal}} {{.ServerVersion}}"], SHORT, "docker info").map_err(|_| "Docker non disponibile: avvia Docker Desktop e riprova.".to_string())?;
    let parts: Vec<&str> = info.split_whitespace().collect();
    let compose = d.ok(&["compose", "version", "--short"], SHORT, "docker compose").map_err(|_| "Docker Compose v2 non disponibile.".to_string())?;
    Ok(Host {
        cpus: parts.first().unwrap_or(&"?").to_string(),
        memory_gb: parts.get(1).and_then(|m| m.parse::<f64>().ok()).map(|b| format!("{:.1}", b / 1_073_741_824.0)).unwrap_or_default(),
        docker_version: parts.get(2).unwrap_or(&"?").to_string(),
        compose_version: compose,
    })
}

pub fn doctor(env: &Env) -> Doctor {
    let mut d = Docker { env, mode: "vlab", label: "doctor".into(), log: vec![] };
    let docker = d.ok(&["version", "--format", "{{.Client.Version}}"], SHORT, "docker").ok();
    let compose = d.ok(&["compose", "version", "--short"], SHORT, "docker compose").ok();
    let daemon = d.ok(&["info", "--format", "{{.ServerVersion}}"], SHORT, "docker info").is_ok_and(|v| !v.is_empty());
    let images: Vec<(String, bool)> = [STANDIN_IMAGE]
        .iter()
        .map(|i| (i.to_string(), daemon && d.run(&["image", "inspect", "--format", "{{.Id}}", i], SHORT).is_ok_and(|o| o.code == Some(0))))
        .collect();
    let mut problems = vec![];
    if docker.is_none() {
        problems.push("Docker non trovato: serve Docker Desktop o Docker Engine.".into());
    } else if !daemon {
        problems.push("Il demone Docker non risponde: avvia Docker Desktop e riprova.".into());
    }
    if docker.is_some() && compose.is_none() {
        problems.push("Docker Compose v2 non trovato (comando docker compose).".into());
    }
    for (i, present) in &images {
        if daemon && !present {
            problems.push(format!("Immagine {i} non presente: sarà scaricata al primo avvio, come le immagini dei database della vista."));
        }
    }
    Doctor { docker, compose, daemon, images, problems }
}

impl Run {
    fn of(id: &str, meta: &J) -> Run {
        Run { architecture: id.into(), title: meta["title"].as_str().unwrap_or(id).into(), scenario_kind: meta["scenario"].as_str().unwrap_or("as-is").into(), revision: fingerprint(meta), ..Default::default() }
    }

    /// A run that could not start (Docker missing…).
    pub fn blocked(id: &str, meta: &J, error: &str) -> Run {
        Run { outcome: "blocked".into(), error: Some(error.into()), ..Run::of(id, meta) }
    }
}

/// Runs one view. Never panics; failures end up in `Run::error` and in the outcome.
pub fn run_view(env: &Env, id: &str, meta: &J, req: &Request, label: &str) -> Run {
    let mut r = Run::of(id, meta);
    let sc = match req.check() {
        Ok(s) => s,
        Err(e) => {
            r.outcome = "blocked".into();
            r.error = Some(e);
            return r;
        }
    };
    let m = match config::model(id, meta) {
        Ok(m) => m,
        Err(e) => {
            r.outcome = "blocked".into();
            r.error = Some(e);
            return r;
        }
    };
    let Some(ti) = m.nodes.iter().position(|n| n.id == req.target) else {
        r.outcome = "not-applicable".into();
        r.notes.push(format!("L'elemento {} non è avviabile in questa vista (assente o non supportato): scenario non applicabile.", req.target));
        return r;
    };
    let target = &m.nodes[ti];
    r.target_name = target.name.clone();
    r.target_replicas = replicas(target);
    if sc.target == "app" && !matches!(target.role, Role::App) {
        r.outcome = "not-applicable".into();
        r.notes.push(format!("Lo scenario «{}» richiede un'applicazione: {} non lo è.", sc.title, target.name));
        return r;
    }
    let password = format!("{:016x}{:016x}", std::collections::hash_map::RandomState::new().hash_one(label), std::collections::hash_map::RandomState::new().hash_one(id));
    let (yaml, notes) = match compose(&m, label, &password) {
        Ok(x) => x,
        Err(e) => {
            r.outcome = "blocked".into();
            r.error = Some(e);
            return r;
        }
    };
    r.notes = notes;
    r.services = m.nodes.iter().map(|n| match n.role {
        Role::App => format!("{} ×{} ({STANDIN_IMAGE}, sostituto applicativo)", n.slug, replicas(n)),
        Role::Data(d) => format!("{} ×1 ({}:{})", n.slug, d.image, data_tag(n, d.tag)),
    }).collect();
    let dir = env.data_dir.join("vlab").join(label);
    let file = dir.join("compose.yaml");
    if let Err(e) = std::fs::create_dir_all(&dir).and_then(|_| std::fs::write(&file, &yaml)).and_then(|_| std::fs::write(dir.join("standin.js"), STANDIN)) {
        r.outcome = "blocked".into();
        r.error = Some(format!("file del laboratorio: {e}"));
        return r;
    }
    let mut d = Docker { env, mode: "vlab", label: label.into(), log: vec![] };
    let mut lab = Lab { d: &mut d, project: format!("stratum-vlab-{label}"), file: file.to_string_lossy().into(), dir: dir.to_string_lossy().into() };
    let result = execute(&mut lab, &m, ti, sc, req, env);
    let _ = lab.compose(&["down", "-v", "--remove-orphans", "--timeout", "5"], Duration::from_secs(180));
    let _ = std::fs::remove_dir_all(&dir);
    r.log = std::mem::take(&mut d.log);
    match result {
        Ok((metrics, healthy)) => {
            if !healthy {
                r.outcome = "inconclusive".into();
                r.error = Some("il servizio non era stabile prima del guasto: misure non confrontabili".into());
            } else {
                let (criteria, outcome) = judge(&metrics, req);
                r.criteria = criteria;
                r.outcome = outcome.into();
            }
            r.metrics = Some(metrics);
        }
        Err(e) => {
            (env.log)(&format!("Errore: {e}"));
            r.outcome = "blocked".into();
            r.error = Some(e);
        }
    }
    r
}

fn execute(lab: &mut Lab, m: &Model, ti: usize, sc: &Scenario, req: &Request, env: &Env) -> Result<(Metrics, bool), String> {
    (env.log)(&format!("Avvio di {} ({} servizi più edge): al primo avvio scarica le immagini.", m.title, m.nodes.len()));
    lab.compose(&["up", "-d", "--wait", "--wait-timeout", "300"], UP)?.ok("docker compose up")?;
    let port = lab.compose(&["port", "edge", "8080"], SHORT)?;
    port.ok("docker compose port")?;
    let addr = port.stdout.trim().to_string();
    let p: u16 = addr.strip_prefix("127.0.0.1:").and_then(|p| p.parse().ok()).ok_or_else(|| format!("porta del laboratorio inattesa: {addr}"))?;
    let url = format!("http://127.0.0.1:{p}/");
    let agent: ureq::Agent = ureq::Agent::config_builder().timeout_global(Some(Duration::from_secs(2))).http_status_as_error(false).max_redirects(0).build().into();
    let t0 = Instant::now();
    // Warm-up: three successes in a row within 90 s.
    let mut warm = vec![];
    sample(&agent, &url, t0, 0, |v| v.len() >= 3 && v[v.len() - 3..].iter().all(|x| x.ok) || v.last().is_some_and(|x| x.t > 90.0), &mut warm);
    let healthy = warm.len() >= 3 && warm[warm.len() - 3..].iter().all(|x| x.ok);
    let mut samples = vec![];
    let start = t0.elapsed().as_secs_f64();
    (env.log)("Misura di riferimento (10 s)…");
    sample(&agent, &url, t0, 0, |v| v.last().is_some_and(|x| x.t - start >= BASELINE_S), &mut samples);
    let baseline_ok = samples.iter().all(|x| x.ok);
    let (cpu, mem) = stats(lab).unwrap_or((None, None));
    let target = m.nodes[ti].slug.clone();
    let ids = lab.containers(&target)?;
    let network = format!("{}_lab", lab.project);
    (env.log)(&format!("Guasto «{}» su {} per {} s…", sc.title, m.nodes[ti].name, req.fault_seconds));
    let injected = t0.elapsed().as_secs_f64();
    match sc.id {
        "instance-crash" => {
            let _ = lab.d.run(&["exec", &ids[0], "node", "-e", "fetch('http://127.0.0.1:8080/crash').catch(()=>{})"], SHORT)?;
        }
        "instance-loss" => lab.d.run(&["stop", "-t", "2", &ids[0]], SHORT)?.ok("docker stop")?,
        "dependency-down" => {
            for id in &ids {
                lab.d.run(&["stop", "-t", "2", id], SHORT)?.ok("docker stop")?;
            }
        }
        "network-partition" => {
            for id in &ids {
                lab.d.run(&["network", "disconnect", &network, id], SHORT)?.ok("docker network disconnect")?;
            }
        }
        "latency" => {
            for id in &ids {
                let js = format!("fetch('http://127.0.0.1:8080/fault?latency={LATENCY_MS}').catch(()=>{{}})");
                lab.d.run(&["exec", id, "node", "-e", &js], SHORT)?.ok("iniezione della latenza")?;
            }
        }
        other => return Err(format!("scenario sconosciuto: {other}")),
    }
    let fault_end = injected + req.fault_seconds as f64;
    sample(&agent, &url, t0, 1, |v| v.last().is_some_and(|x| x.t >= fault_end), &mut samples);
    // Recovery is counted from the end of the fault window, so the restart itself is part of it.
    let fault_over = t0.elapsed().as_secs_f64();
    let resolved = match sc.id {
        "instance-crash" => injected,
        "instance-loss" => {
            lab.d.run(&["start", &ids[0]], SHORT)?.ok("docker start")?;
            fault_over
        }
        "dependency-down" => {
            for id in &ids {
                lab.d.run(&["start", id], SHORT)?.ok("docker start")?;
            }
            fault_over
        }
        "network-partition" => {
            for id in &ids {
                lab.d.run(&["network", "connect", "--alias", &target, &network, id], SHORT)?.ok("docker network connect")?;
            }
            fault_over
        }
        _ => {
            for id in &ids {
                let _ = lab.d.run(&["exec", id, "node", "-e", "fetch('http://127.0.0.1:8080/fault?latency=0').catch(()=>{})"], SHORT);
            }
            fault_over
        }
    };
    (env.log)("Recupero…");
    let limit = resolved + RECOVERY_MAX_S;
    sample(&agent, &url, t0, 2, |v| {
        let after: Vec<&Sample> = v.iter().filter(|x| x.t >= resolved).collect();
        after.len() >= 3 && after[after.len() - 3..].iter().all(|x| x.ok) || v.last().is_some_and(|x| x.t >= limit)
    }, &mut samples);
    let mut out = metrics(&samples, req.fault_seconds as f64, resolved);
    out.cpu_pct = cpu;
    out.memory_mib = mem;
    (env.log)(&format!("Disponibilità durante il guasto {} %, recupero {}.", out.fault_availability_pct, out.recovery_s.map(|x| format!("{x} s")).unwrap_or_else(|| "non avvenuto".into())));
    Ok((out, healthy && baseline_ok))
}

fn stats(lab: &mut Lab) -> Result<(Option<f64>, Option<f64>), String> {
    let ids = lab.compose(&["ps", "-q"], SHORT)?.stdout;
    let ids: Vec<&str> = ids.lines().map(str::trim).filter(|l| !l.is_empty() && l.chars().all(|c| c.is_ascii_hexdigit())).collect();
    let mut args = vec!["stats", "--no-stream", "--format", "{{.CPUPerc}};{{.MemUsage}}"];
    args.extend(ids.iter().copied());
    let out = lab.d.run(&args, SHORT)?;
    out.ok("docker stats")?;
    let mut cpu = 0.0;
    let mut mem = 0.0;
    for line in out.stdout.lines() {
        let (c, m) = line.split_once(';').unwrap_or_default();
        cpu += c.trim().trim_end_matches('%').parse::<f64>().unwrap_or(0.0);
        mem += parse_mem(m).unwrap_or(0.0);
    }
    Ok((Some(round1(cpu)), Some(round1(mem))))
}

// ------------------------------------------------------------------ report

/// Fingerprint of a saved view: a result is outdated when the view changes afterwards.
pub fn fingerprint(meta: &J) -> String {
    crate::doc::revision(&meta.to_string())
}

pub fn validate_report(map: &serde_json::Map<String, J>, e: &mut Vec<String>) {
    let str_of = |k: &str| map.get(k).and_then(J::as_str);
    if str_of("architecture").is_none_or(str::is_empty) {
        e.push("un report di validazione richiede architecture".into());
    }
    if !str_of("scenario").is_some_and(|s| scenario(s).is_some()) {
        e.push("scenario di validazione non valido".into());
    }
    if !str_of("outcome").is_some_and(|o| OUTCOMES.contains(&o)) {
        e.push(format!("outcome deve essere uno di: {}", OUTCOMES.join(", ")));
    }
    if !map.get("runs").and_then(J::as_array).is_some_and(|r| !r.is_empty() && r.len() <= 2) {
        e.push("runs: una o due esecuzioni".into());
    }
}

pub fn outcome_label(o: &str) -> &'static str {
    match o {
        "passed" => "Superato",
        "failed" => "Fallito",
        "partial" => "Parziale",
        "not-applicable" => "Non applicabile",
        "not-tested" => "Non testato",
        "blocked" => "Bloccato",
        _ => "Non conclusivo",
    }
}

fn num(v: Option<f64>, unit: &str) -> String {
    v.map(|x| format!("{x} {unit}")).unwrap_or_else(|| "—".into())
}

/// Frontmatter and body of an Architecture Validation Report.
pub fn report(id: &str, req: &Request, runs: &[Run], host: &Host, executed_at: &str, today: &str) -> (J, String) {
    let sc = scenario(&req.scenario).expect("scenario checked");
    let main = runs.last().expect("at least one run");
    let baseline = (runs.len() == 2).then(|| &runs[0]);
    let mut limits = vec![
        "Livello 4, integrazione locale: Docker Compose su questa macchina. Non dimostra il comportamento in staging o in produzione (livelli 5 e 6).".to_string(),
        "Le applicazioni sono sostituite da un servizio di prova che verifica le proprie dipendenze: si misurano raggiungibilità e propagazione dei guasti lungo le relazioni modellate, non il codice reale, le sue risorse o i suoi timeout.".into(),
        "Database e broker sono istanze singole e vuote: replica, failover e prestazioni dei dati non sono riprodotti.".into(),
        "Il bilanciamento fra repliche avviene dal client via DNS di Compose, non con un load balancer o un Service Kubernetes.".into(),
        "Un solo client sequenziale: il throughput indica la capacità di risposta durante il guasto, non un test di carico.".into(),
    ];
    if sc.simulated {
        limits.push("Guasto simulato: la latenza è introdotta dal servizio di prova, non dalla rete.".into());
    }
    let meta = json!({
        "id": id, "kind": "validation_report",
        "title": format!("{} · {} · {today}", sc.title, main.title),
        "architecture": main.architecture,
        "baseline": baseline.map(|b| b.architecture.clone()),
        "scenario": sc.id, "target": req.target, "target_name": main.target_name,
        "outcome": main.outcome, "level": "4-local-integration", "simulated": sc.simulated,
        "date": today, "executed_at": executed_at, "environment": "lab-docker-compose",
        "docker_version": host.docker_version, "compose_version": host.compose_version, "cpus": host.cpus, "memory_gb": host.memory_gb,
        "fault_seconds": req.fault_seconds,
        "criteria": { "availability_min_pct": req.availability_min_pct, "recovery_max_s": req.recovery_max_s, "p95_max_ms": req.p95_max_ms },
        "runs": runs.iter().map(|r| json!({
            "architecture": r.architecture, "scenario_kind": r.scenario_kind, "revision": r.revision, "outcome": r.outcome,
            "target_replicas": r.target_replicas, "services": r.services, "metrics": r.metrics, "criteria": r.criteria, "error": r.error,
        })).collect::<Vec<_>>(),
        "limits": limits,
    });
    let meta = match meta {
        J::Object(m) => J::Object(m.into_iter().filter(|(_, v)| !v.is_null()).collect()),
        v => v,
    };

    let mut b = String::new();
    let _ = writeln!(b, "## Esito\n\n**{}** · scenario «{}» su **{}**, guasto di {} s, eseguito il {executed_at}. Livello di validazione 4 (integrazione locale){}.\n",
        outcome_label(&main.outcome), sc.title, main.target_name.replace('|', "/"), req.fault_seconds, if sc.simulated { ", guasto simulato" } else { "" });
    let _ = writeln!(b, "## Scenario\n\n- Azione: {}\n- Risultato atteso: {}\n- Criteri di successo: {}\n- Evidenze: {}\n- Pulizia: {}\n- Rischio: {}\n", sc.action, sc.expected, sc.success, sc.evidence, sc.cleanup, sc.risk);
    let cols: Vec<&Run> = runs.iter().collect();
    let head = cols.iter().map(|r| format!("{} ({})", r.title.replace('|', "/"), r.scenario_kind.to_uppercase())).collect::<Vec<_>>().join(" | ");
    let _ = writeln!(b, "## Misure\n\n| Misura | {head} |\n|---|{}", "---|".repeat(cols.len()));
    let row = |b: &mut String, name: &str, f: &dyn Fn(&Run) -> String| {
        let _ = writeln!(b, "| {name} | {} |", cols.iter().map(|r| f(r)).collect::<Vec<_>>().join(" | "));
    };
    let m = |r: &Run, f: &dyn Fn(&Metrics) -> String| r.metrics.as_ref().map(f).unwrap_or_else(|| "non misurato".into());
    row(&mut b, "Esito", &|r| outcome_label(&r.outcome).into());
    row(&mut b, "Repliche dell'elemento", &|r| if r.target_name.is_empty() { "—".into() } else { r.target_replicas.to_string() });
    row(&mut b, "Disponibilità di riferimento", &|r| m(r, &|x| format!("{} %", x.baseline_availability_pct)));
    row(&mut b, "Disponibilità durante il guasto", &|r| m(r, &|x| format!("{} %", x.fault_availability_pct)));
    row(&mut b, "Disponibilità nel recupero", &|r| m(r, &|x| format!("{} %", x.recovery_availability_pct)));
    row(&mut b, "Error rate durante il guasto", &|r| m(r, &|x| format!("{} %", round1(100.0 - x.fault_availability_pct))));
    row(&mut b, "Interruzione più lunga", &|r| m(r, &|x| format!("{} s", x.longest_outage_s)));
    row(&mut b, "Tempo di recupero", &|r| m(r, &|x| x.recovery_s.map(|v| format!("{v} s")).unwrap_or_else(|| "non recuperato".into())));
    row(&mut b, "Latenza p95 di riferimento", &|r| m(r, &|x| num(x.baseline_p95_ms, "ms")));
    row(&mut b, "Latenza p50 / p95 durante il guasto", &|r| m(r, &|x| format!("{} / {}", num(x.fault_p50_ms, "ms"), num(x.fault_p95_ms, "ms"))));
    row(&mut b, "Throughput durante il guasto", &|r| m(r, &|x| format!("{} rich./s", x.fault_throughput_rps)));
    row(&mut b, "CPU e memoria del progetto (riferimento)", &|r| m(r, &|x| format!("{} · {}", num(x.cpu_pct, "%"), num(x.memory_mib, "MiB"))));
    row(&mut b, "Richieste (riuscite / totali)", &|r| m(r, &|x| format!("{} / {}", x.ok, x.requests)));
    if let (Some(base), Some(bm), Some(mm)) = (baseline, baseline.and_then(|x| x.metrics.as_ref()), main.metrics.as_ref()) {
        let _ = writeln!(b, "\n## Confronto\n");
        let diff = mm.fault_availability_pct - bm.fault_availability_pct;
        let _ = writeln!(b, "- Disponibilità durante il guasto: {} rispetto a {} ({:+.1} punti).", main.title, base.title, diff);
        match (bm.recovery_s, mm.recovery_s) {
            (Some(x), Some(y)) => { let _ = writeln!(b, "- Recupero: {y} s contro {x} s."); }
            (None, Some(y)) => { let _ = writeln!(b, "- Recupero: {y} s; la baseline non ha recuperato entro {RECOVERY_MAX_S} s."); }
            (Some(x), None) => { let _ = writeln!(b, "- Recupero: la proposta non ha recuperato entro {RECOVERY_MAX_S} s, la baseline in {x} s."); }
            (None, None) => { let _ = writeln!(b, "- Recupero: nessuna delle due ha recuperato entro {RECOVERY_MAX_S} s."); }
        }
        let _ = writeln!(b, "- Stesso scenario, stesso elemento, stessa durata e stessa macchina, eseguiti uno dopo l'altro. Differenze di pochi punti possono dipendere dal carico della macchina: ripetere il test prima di decidere.");
    }
    for r in runs {
        let _ = writeln!(b, "\n## {} ({})\n", r.title.replace('|', "/"), r.scenario_kind.to_uppercase());
        if let Some(e) = &r.error {
            let _ = writeln!(b, "Errore: {e}\n");
        }
        if !r.criteria.is_empty() {
            let _ = writeln!(b, "| Criterio | Richiesto | Osservato | Esito |\n|---|---|---|---|");
            for c in &r.criteria {
                let _ = writeln!(b, "| {} | {} | {} | {} |", c.name, c.required, c.observed, if c.ok { "ok" } else { "**non rispettato**" });
            }
            b.push('\n');
        }
        if !r.services.is_empty() {
            let _ = writeln!(b, "Servizi avviati: {}.\n", r.services.join("; "));
        }
        for n in &r.notes {
            let _ = writeln!(b, "- {n}");
        }
        if !r.log.is_empty() {
            let _ = writeln!(b, "\nComandi eseguiti, codice di uscita e durata:\n\n```");
            for l in &r.log {
                let _ = writeln!(b, "{l}");
            }
            let _ = writeln!(b, "```");
        }
    }
    let _ = writeln!(b, "\n## Ambiente\n\nDocker {}, Compose {}, {} CPU e {} GB assegnati al motore Docker.\n", host.docker_version, host.compose_version, host.cpus, host.memory_gb);
    let _ = writeln!(b, "## Limiti del test\n");
    for l in meta["limits"].as_array().into_iter().flatten() {
        let _ = writeln!(b, "- {}", l.as_str().unwrap_or_default());
    }
    (meta, b)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn view(api_replicas: Option<u64>) -> J {
        let mut api = json!({ "id": "api", "name": "API", "element_type": "container", "component": "nodejs-api", "properties": { "port": 8080 } });
        if let Some(r) = api_replicas {
            api["facts"] = json!({ "replicas": r });
        }
        json!({
            "id": "arch-1", "kind": "architecture", "title": "Ordini", "scenario": "as-is", "level": "container",
            "nodes": [api,
                { "id": "worker", "name": "Worker", "element_type": "container", "component": "nodejs-worker" },
                { "id": "db", "name": "DB", "element_type": "container", "component": "postgresql", "properties": { "version": "17" } },
                { "id": "mq", "name": "Code", "element_type": "container", "component": "rabbitmq" },
                { "id": "grafana", "name": "Grafana", "element_type": "container", "component": "grafana" }],
            "relationships": [
                { "id": "r1", "source": "api", "target": "db", "kind": "database" },
                { "id": "r2", "source": "api", "target": "worker", "kind": "http" },
                { "id": "r3", "source": "worker", "target": "mq", "kind": "messaging" },
                { "id": "r4", "source": "grafana", "target": "api", "kind": "monitoring" }]
        })
    }

    #[test]
    fn lab_compose_is_confined_and_follows_the_model() {
        let m = config::model("arch-1", &view(Some(2))).unwrap();
        assert_eq!(entries(&m).iter().map(|i| m.nodes[*i].slug.as_str()).collect::<Vec<_>>(), ["api"]);
        let (text, notes) = compose(&m, "t1", "pw").unwrap();
        assert_eq!(compose(&m, "t1", "pw").unwrap().0, text, "deterministic");
        let y: J = serde_norway::from_str(&text).unwrap();
        let svc = &y["services"];
        assert_eq!(y["name"], "stratum-vlab-t1");
        assert_eq!(y["networks"]["lab"]["internal"], true);
        assert_eq!(svc["api"]["deploy"]["replicas"], 2);
        assert_eq!(svc["api"]["image"], STANDIN_IMAGE);
        let deps: J = serde_json::from_str(svc["api"]["environment"]["DEPS"].as_str().unwrap()).unwrap();
        assert_eq!(deps, json!([{ "host": "db", "port": 5432, "http": false }, { "host": "worker", "port": 8080, "http": true }]));
        let wdeps: J = serde_json::from_str(svc["worker"]["environment"]["DEPS"].as_str().unwrap()).unwrap();
        assert_eq!(wdeps, json!([{ "host": "mq", "port": 5672, "http": false }]));
        assert_eq!(svc["db"]["image"], "postgres:17");
        assert_eq!(svc["mq"]["image"], "rabbitmq:4.1");
        assert!(svc.get("grafana").is_none());
        // Only the edge is published, on the loopback interface.
        for (name, s) in svc.as_object().unwrap() {
            assert_eq!(s.get("ports").is_some(), name == "edge", "{name}");
            assert!(s["networks"].as_array().unwrap().contains(&json!("lab")));
        }
        assert_eq!(svc["edge"]["ports"], json!(["127.0.0.1::8080"]));
        assert!(notes.iter().any(|n| n.contains("Worker: repliche non dichiarate")), "{notes:?}");
        assert!(notes.iter().any(|n| n.contains("Grafana")), "{notes:?}");
        let t = targets("arch-1", &view(Some(2))).unwrap();
        let api = t.targets.iter().find(|x| x.id == "api").unwrap();
        assert!(api.entry && api.role == "app" && api.replicas == 2);
        assert_eq!(t.targets.iter().find(|x| x.id == "db").unwrap().role, "data");
        assert!(!t.targets.iter().any(|x| x.id == "grafana"));
        assert_eq!(t.skipped.len(), 1);
    }

    #[test]
    fn metrics_and_judgement() {
        let mut v = vec![];
        let mut t = 0.0;
        for (phase, ok, n) in [(0, true, 40), (1, false, 8), (1, true, 32), (2, true, 3)] {
            for _ in 0..n {
                v.push(Sample { t, phase, ok, ms: if ok { 10.0 } else { 3000.0 } });
                t += 0.25;
            }
        }
        let m = metrics(&v, 10.0, 10.0);
        assert_eq!(m.baseline_availability_pct, 100.0);
        assert_eq!(m.fault_availability_pct, 80.0);
        assert_eq!(m.longest_outage_s, 2.0);
        assert_eq!(m.recovery_s, Some(2.0));
        assert_eq!(m.fault_p95_ms, Some(10.0));
        assert_eq!(m.fault_throughput_rps, 3.2);
        let req = Request { architecture: "arch-1".into(), compare: false, scenario: "instance-crash".into(), target: "api".into(), fault_seconds: 10, availability_min_pct: 99.0, recovery_max_s: 30.0, p95_max_ms: 1000.0 };
        let (c, o) = judge(&m, &req);
        assert_eq!(o, "partial");
        assert!(!c[0].ok && c[1].ok && c[2].ok);
        let healthy: Vec<Sample> = v.iter().map(|s| Sample { ok: true, ms: 10.0, ..*s }).collect();
        let m2 = metrics(&healthy, 10.0, 10.0);
        assert_eq!(m2.recovery_s, Some(0.0));
        assert_eq!(judge(&m2, &req).1, "passed");
        let down: Vec<Sample> = v.iter().map(|s| Sample { ok: s.phase == 0, ..*s }).collect();
        let m3 = metrics(&down, 10.0, 10.0);
        assert_eq!(m3.recovery_s, None);
        assert_eq!(judge(&m3, &req).1, "failed");
        assert_eq!(parse_mem("12.5MiB / 7.6GiB"), Some(12.5));
        assert_eq!(parse_mem("1.5GiB / 8GiB"), Some(1536.0));
    }

    #[test]
    fn requests_and_reports_are_checked() {
        let mut req = Request { architecture: "arch-1".into(), compare: false, scenario: "latency".into(), target: "api".into(), fault_seconds: 10, availability_min_pct: 99.0, recovery_max_s: 30.0, p95_max_ms: 1000.0 };
        assert!(req.check().unwrap().simulated);
        req.fault_seconds = 1;
        assert!(req.check().is_err());
        req.fault_seconds = 10;
        req.scenario = "rm-rf".into();
        assert!(req.check().is_err());
        req.scenario = "dependency-down".into();
        let run = Run { architecture: "arch-1".into(), title: "Ordini".into(), scenario_kind: "as-is".into(), revision: "abc".into(), outcome: "passed".into(), target_name: "API".into(), target_replicas: 2, metrics: Some(Metrics::default()), ..Default::default() };
        let (meta, body) = report("VLR-001", &req, &[run.clone(), Run { scenario_kind: "to-be".into(), architecture: "arch-2".into(), ..run }], &Host::default(), "2026-12-16T10:00:00Z", "2026-12-16");
        let mut e = vec![];
        validate_report(meta.as_object().unwrap(), &mut e);
        assert!(e.is_empty(), "{e:?}");
        assert_eq!(meta["baseline"], "arch-1");
        assert_eq!(meta["architecture"], "arch-2");
        assert!(body.contains("## Confronto"));
        assert!(body.contains("Livello di validazione 4"));
        let mut bad = meta.as_object().unwrap().clone();
        bad.insert("outcome".into(), json!("great"));
        bad.insert("runs".into(), json!([]));
        let mut e = vec![];
        validate_report(&bad, &mut e);
        assert_eq!(e.len(), 2, "{e:?}");
    }

    /// Real run on Docker: `cargo test --lib vlab::tests::docker -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn docker_runs_measure_redundancy() {
        let dir = tempfile::tempdir().unwrap();
        let env = Env { data_dir: dir.path(), workspace: dir.path(), log: &|l| println!("{l}") };
        let meta = |r: u64| json!({ "id": "arch-1", "kind": "architecture", "title": "T", "scenario": "as-is", "level": "container",
            "nodes": [{ "id": "api", "name": "API", "element_type": "container", "component": "nodejs-api", "facts": { "replicas": r } },
                { "id": "db", "name": "DB", "element_type": "container", "component": "postgresql", "properties": { "version": "17" } }],
            "relationships": [{ "id": "r1", "source": "api", "target": "db", "kind": "database" }] });
        let req = Request { architecture: "arch-1".into(), compare: false, scenario: "instance-loss".into(), target: "api".into(), fault_seconds: 6, availability_min_pct: 99.0, recovery_max_s: 30.0, p95_max_ms: 1000.0 };
        let one = run_view(&env, "arch-1", &meta(1), &req, "t1");
        let two = run_view(&env, "arch-1", &meta(2), &req, "t2");
        println!("{:#?}\n{:#?}", one.metrics, two.metrics);
        assert!(one.error.is_none() && two.error.is_none(), "{:?} {:?}", one.error, two.error);
        assert!(one.metrics.as_ref().unwrap().fault_availability_pct < 50.0);
        assert!(two.metrics.as_ref().unwrap().fault_availability_pct > 90.0);
        let down = run_view(&env, "arch-1", &meta(2), &Request { scenario: "dependency-down".into(), target: "db".into(), ..req.clone() }, "t3");
        println!("{:#?}", down.metrics);
        assert_eq!(down.metrics.as_ref().unwrap().fault_availability_pct, 0.0);
        assert!(down.metrics.as_ref().unwrap().recovery_s.is_some());
        let crash = run_view(&env, "arch-1", &meta(2), &Request { scenario: "instance-crash".into(), ..req.clone() }, "t4");
        println!("{:#?}", crash.metrics);
        assert!(crash.error.is_none(), "{:?}", crash.error);
        assert!(crash.metrics.as_ref().unwrap().recovery_s.is_some());
        let cut = run_view(&env, "arch-1", &meta(2), &Request { scenario: "network-partition".into(), target: "db".into(), ..req.clone() }, "t5");
        println!("{:#?}", cut.metrics);
        assert!(cut.error.is_none(), "{:?}", cut.error);
        assert!(cut.metrics.as_ref().unwrap().fault_availability_pct < 50.0);
        assert!(cut.metrics.as_ref().unwrap().recovery_s.is_some(), "reconnected with its alias");
        let slow = run_view(&env, "arch-1", &meta(2), &Request { scenario: "latency".into(), p95_max_ms: 200.0, ..req }, "t6");
        println!("{:#?}", slow.metrics);
        let m = slow.metrics.as_ref().unwrap();
        assert!(m.fault_p95_ms.unwrap() >= LATENCY_MS as f64 && m.fault_availability_pct > 90.0);
        assert_eq!(slow.outcome, "partial", "only the p95 criterion fails");
    }

    #[test]
    fn not_applicable_without_docker() {
        let dir = tempfile::tempdir().unwrap();
        let env = Env { data_dir: dir.path(), workspace: dir.path(), log: &|_| {} };
        let req = Request { architecture: "arch-1".into(), compare: false, scenario: "instance-crash".into(), target: "missing".into(), fault_seconds: 10, availability_min_pct: 99.0, recovery_max_s: 30.0, p95_max_ms: 1000.0 };
        let r = run_view(&env, "arch-1", &view(None), &req, "t");
        assert_eq!(r.outcome, "not-applicable");
        let r = run_view(&env, "arch-1", &view(None), &Request { target: "db".into(), ..req }, "t");
        assert_eq!(r.outcome, "not-applicable");
        assert!(r.notes[0].contains("richiede un'applicazione"));
        assert!(r.log.is_empty(), "no command ran");
    }
}
