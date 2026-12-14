//! Engineering Lab (SPEC §4.8): incidents reproduced on a local kind cluster.
//!
//! Lab mode is the only place where Stratum runs commands. The gate lives here:
//! - only `kind`, `kubectl` and `docker info`, with arguments built from bundled lab definitions, never from free text;
//! - one dedicated kind cluster (`stratum-lab`) and a kubeconfig of its own in the app data folder,
//!   so the user's kubeconfig and contexts are never read or used;
//! - every kubectl call is pinned to that file, that context and the lab namespace, and the cluster
//!   API must be on the loopback interface;
//! - manifests are namespaced, of an allowed kind, and applied only in the lab namespace;
//! - every command is appended to the workspace audit log (`audit/lab-YYYY-MM.jsonl`).

use include_dir::{include_dir, Dir};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

static LABS: Dir = include_dir!("$CARGO_MANIFEST_DIR/../content/labs");

pub const CLUSTER: &str = "stratum-lab";
pub const CONTEXT: &str = "kind-stratum-lab";

/// Kinds a lab may create: namespaced workload objects only.
const ALLOWED_KINDS: &[&str] = &["Deployment", "Service", "ConfigMap", "Pod", "Job", "StatefulSet", "PodDisruptionBudget"];
/// Read-only verbs offered to the user during diagnosis.
const DIAGNOSE_VERBS: &[&str] = &["get", "describe", "logs", "events"];
/// Flags a lab definition must not set: the runner owns cluster, identity and namespace.
const RESERVED_FLAGS: &[&str] = &["--kubeconfig", "--context", "--cluster", "--server", "-s", "--user", "--token", "--as", "--as-group", "--namespace", "-n", "-A", "--all-namespaces", "--insecure-skip-tls-verify"];

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Lab {
    pub id: String,
    pub title: String,
    pub summary: String,
    pub level: String,
    pub duration: String,
    #[serde(default)]
    pub tech: Vec<String>,
    /// Runbook procedures this lab exercises (SPEC §4.3: `lab-tested`).
    #[serde(default)]
    pub procedures: Vec<String>,
    pub images: Vec<String>,
    pub stages: Vec<Stage>,
    pub checks: Vec<Check>,
    #[serde(default)]
    pub diagnose: Vec<Diagnose>,
    /// Guide in Markdown, from `guide.md`.
    #[serde(default)]
    pub guide: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Stage {
    pub id: String,
    pub title: String,
    pub description: String,
    #[serde(default)]
    pub apply: Vec<String>,
    /// Rollouts to wait for, e.g. `deployment/web`.
    #[serde(default)]
    pub wait: Vec<String>,
    /// Check ids that must pass at the end of the stage.
    pub expect: Vec<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Check {
    pub id: String,
    pub title: String,
    /// `kubectl get …` arguments, or
    #[serde(default)]
    pub get: Vec<String>,
    /// `kubectl exec <target> -- <command>`.
    #[serde(default)]
    pub exec: Option<Exec>,
    /// All of these must appear in the output…
    #[serde(default)]
    pub contains: Vec<String>,
    /// …or the trimmed output must be exactly this.
    #[serde(default)]
    pub equals: Option<String>,
    /// Seconds to keep retrying before failing.
    #[serde(default = "default_within")]
    pub within: u64,
}

fn default_within() -> u64 {
    30
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Exec {
    pub target: String,
    pub command: Vec<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Diagnose {
    pub title: String,
    pub args: Vec<String>,
}

/// Outcome of a check, shown in the UI and written to the audit log.
#[derive(Debug, Clone, Serialize)]
pub struct CheckResult {
    pub id: String,
    pub title: String,
    pub passed: bool,
    /// Last output seen, trimmed to a readable size.
    pub output: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct StageResult {
    pub stage: String,
    pub passed: bool,
    pub checks: Vec<CheckResult>,
    /// Set when the stage could not run (cluster missing, apply failed…).
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Doctor {
    pub kind: Option<String>,
    pub kubectl: Option<String>,
    pub docker: Option<String>,
    /// Docker daemon reachable.
    pub daemon: bool,
    pub cluster: bool,
    pub problems: Vec<String>,
}

/// Where commands run and what they log.
pub struct Env<'a> {
    /// App-private folder: holds the lab kubeconfig.
    pub data_dir: &'a Path,
    /// Workspace root: holds the audit log.
    pub workspace: &'a Path,
    /// Progress lines for the UI.
    pub log: &'a (dyn Fn(&str) + Sync),
}

impl Env<'_> {
    fn kubeconfig(&self) -> PathBuf {
        self.data_dir.join("lab").join("kubeconfig")
    }
}

// ---- Definitions ---------------------------------------------------------------

pub fn labs() -> Vec<Lab> {
    let mut out: Vec<Lab> = LABS.dirs().filter_map(|d| load(d).ok()).collect();
    out.sort_by(|a, b| a.id.cmp(&b.id));
    out
}

pub fn get(id: &str) -> Result<Lab, String> {
    let dir = LABS.dirs().find(|d| d.path().file_name().is_some_and(|n| n == id)).ok_or_else(|| format!("laboratorio sconosciuto: {id}"))?;
    load(dir)
}

fn file<'a>(dir: &'a Dir, name: &str) -> Result<&'a str, String> {
    dir.get_file(dir.path().join(name)).and_then(|f| f.contents_utf8()).ok_or_else(|| format!("{}: manca {name}", dir.path().display()))
}

fn load(dir: &Dir) -> Result<Lab, String> {
    let mut lab: Lab = serde_norway::from_str(file(dir, "lab.yaml")?).map_err(|e| format!("{}: {e}", dir.path().display()))?;
    lab.guide = file(dir, "guide.md").unwrap_or_default().to_string();
    let errors = validate(&lab, |name| file(dir, name).ok().map(str::to_string));
    if errors.is_empty() { Ok(lab) } else { Err(errors.join("; ")) }
}

/// Checks a definition against the gate; `manifest(name)` returns a manifest file.
pub fn validate(lab: &Lab, manifest: impl Fn(&str) -> Option<String>) -> Vec<String> {
    let mut e = Vec::new();
    if !lab.id.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-') || lab.id.len() > 40 {
        e.push(format!("id non valido: {}", lab.id));
    }
    let checks: Vec<&str> = lab.checks.iter().map(|c| c.id.as_str()).collect();
    for s in &lab.stages {
        for name in &s.apply {
            match manifest(name) {
                None => e.push(format!("{}: manifest mancante {name}", s.id)),
                Some(text) => e.extend(check_manifest(&text).into_iter().map(|x| format!("{name}: {x}"))),
            }
        }
        for w in &s.wait {
            if !target_ok(w) {
                e.push(format!("{}: wait non valido {w}", s.id));
            }
        }
        for x in s.expect.iter().filter(|x| !checks.contains(&x.as_str())) {
            e.push(format!("{}: check sconosciuto {x}", s.id));
        }
    }
    for c in &lab.checks {
        match (&c.exec, c.get.is_empty()) {
            (Some(x), true) if target_ok(&x.target) && !x.command.is_empty() => {}
            (None, false) if reserved(&c.get).is_none() => {}
            _ => e.push(format!("check {}: serve get oppure exec con target deployment/<nome>, senza flag riservati", c.id)),
        }
        if c.contains.is_empty() && c.equals.is_none() {
            e.push(format!("check {}: serve contains o equals", c.id));
        }
        if c.within > 600 {
            e.push(format!("check {}: within oltre 600 s", c.id));
        }
    }
    for d in &lab.diagnose {
        if !d.args.first().is_some_and(|v| DIAGNOSE_VERBS.contains(&v.as_str())) || reserved(&d.args).is_some() {
            e.push(format!("diagnosi «{}»: solo {} senza flag riservati", d.title, DIAGNOSE_VERBS.join(", ")));
        }
    }
    e
}

fn reserved(args: &[String]) -> Option<&String> {
    args.iter().find(|a| RESERVED_FLAGS.iter().any(|f| a.as_str() == *f || a.starts_with(&format!("{f}="))))
}

fn target_ok(t: &str) -> bool {
    t.strip_prefix("deployment/").is_some_and(|n| !n.is_empty() && n.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-'))
}

/// Namespaced objects of an allowed kind, with no namespace of their own.
pub fn check_manifest(text: &str) -> Vec<String> {
    let mut e = Vec::new();
    for (i, doc) in text.split("\n---").enumerate() {
        if doc.trim().is_empty() {
            continue;
        }
        let v: Value = match serde_norway::from_str(doc) {
            Ok(v) => v,
            Err(err) => {
                e.push(format!("documento {}: YAML non valido: {err}", i + 1));
                continue;
            }
        };
        let kind = v["kind"].as_str().unwrap_or_default();
        if !ALLOWED_KINDS.contains(&kind) {
            e.push(format!("documento {}: kind {kind:?} non ammesso nei laboratori", i + 1));
        }
        if v["metadata"].get("namespace").is_some() {
            e.push(format!("documento {}: il namespace lo imposta il laboratorio", i + 1));
        }
        if kind == "Pod" || kind == "Deployment" {
            let spec = if kind == "Pod" { &v["spec"] } else { &v["spec"]["template"]["spec"] };
            for key in ["hostNetwork", "hostPID", "hostIPC"] {
                if spec[key] == true {
                    e.push(format!("documento {}: {key} non ammesso", i + 1));
                }
            }
            if spec["volumes"].as_array().is_some_and(|vs| vs.iter().any(|v| v.get("hostPath").is_some())) {
                e.push(format!("documento {}: hostPath non ammesso", i + 1));
            }
            if spec["containers"].as_array().is_some_and(|cs| cs.iter().any(|c| c["securityContext"]["privileged"] == true)) {
                e.push(format!("documento {}: container privilegiati non ammessi", i + 1));
            }
        }
    }
    e
}

fn manifest_text(lab: &Lab, name: &str) -> Result<String, String> {
    let dir = LABS.get_dir(&lab.id).ok_or("laboratorio senza file")?;
    file(dir, name).map(str::to_string)
}

pub fn namespace(lab: &Lab) -> String {
    format!("lab-{}", lab.id)
}

// ---- Processes and audit ------------------------------------------------------

struct Output {
    code: Option<i32>,
    text: String,
}

/// Runs a whitelisted program with a timeout; stdout and stderr together.
fn run(env: &Env, lab: &str, program: &str, args: &[String], stdin: Option<&str>, timeout: Duration) -> Result<Output, String> {
    debug_assert!(["kind", "kubectl", "docker"].contains(&program));
    let mut cmd = Command::new(program);
    cmd.args(args)
        .env("KUBECONFIG", env.kubeconfig())
        .stdin(if stdin.is_some() { Stdio::piped() } else { Stdio::null() })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW: no console flashes from a GUI app
    }
    let shown = display(program, args);
    (env.log)(&format!("$ {shown}"));
    let started = Instant::now();
    let mut child = cmd.spawn().map_err(|e| format!("{program} non avviabile: {e}. È installato e nel PATH?"))?;
    if let (Some(input), Some(mut pipe)) = (stdin, child.stdin.take()) {
        pipe.write_all(input.as_bytes()).map_err(|e| e.to_string())?;
    }
    let pipes = [child.stdout.take().map(|p| Box::new(p) as Box<dyn Read + Send>), child.stderr.take().map(|p| Box::new(p) as Box<dyn Read + Send>)];
    let readers: Vec<_> = pipes
        .into_iter()
        .flatten()
        .map(|mut p| {
            std::thread::spawn(move || {
                let mut s = String::new();
                let _ = p.read_to_string(&mut s);
                s
            })
        })
        .collect();
    let code = loop {
        if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
            break status.code();
        }
        if started.elapsed() > timeout {
            let _ = child.kill();
            let _ = child.wait();
            break None;
        }
        std::thread::sleep(Duration::from_millis(100));
    };
    let text: String = readers.into_iter().map(|r| r.join().unwrap_or_default()).collect::<Vec<_>>().join("");
    for line in text.lines().take(60) {
        (env.log)(line);
    }
    audit(env, lab, &shown, code, started.elapsed());
    Ok(Output { code, text })
}

/// Command line for log and audit, without the app-private kubeconfig path.
fn display(program: &str, args: &[String]) -> String {
    let mut out = vec![program.to_string()];
    let mut skip = false;
    for a in args {
        if skip {
            out.push("<lab-kubeconfig>".into());
            skip = false;
            continue;
        }
        skip = a == "--kubeconfig";
        out.push(if a.contains(' ') { format!("{a:?}") } else { a.clone() });
    }
    out.join(" ")
}

fn audit(env: &Env, lab: &str, command: &str, code: Option<i32>, elapsed: Duration) {
    let (date, time) = utc_now();
    let line = json!({ "time": time, "mode": "lab", "lab": lab, "command": command, "exit": code, "ms": elapsed.as_millis() as u64 });
    let dir = env.workspace.join("audit");
    let path = dir.join(format!("lab-{}.jsonl", &date[..7]));
    let result = std::fs::create_dir_all(&dir).and_then(|_| {
        let mut f = std::fs::OpenOptions::new().create(true).append(true).open(&path)?;
        writeln!(f, "{line}")
    });
    if let Err(e) = result {
        (env.log)(&format!("audit non scritto: {e}"));
    }
}

/// UTC date (`YYYY-MM-DD`) and RFC 3339 time, without a date library.
fn utc_now() -> (String, String) {
    let secs = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let (days, rem) = (secs / 86_400, secs % 86_400);
    // Civil from days (H. Hinnant).
    let z = days as i64 + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    let date = format!("{y:04}-{m:02}-{d:02}");
    let time = format!("{date}T{:02}:{:02}:{:02}Z", rem / 3600, rem % 3600 / 60, rem % 60);
    (date, time)
}

fn version(env: &Env, program: &str, args: &[&str]) -> Option<String> {
    let args: Vec<String> = args.iter().map(|s| s.to_string()).collect();
    run(env, "doctor", program, &args, None, Duration::from_secs(20)).ok().filter(|o| o.code == Some(0)).map(|o| o.text.lines().next().unwrap_or_default().trim().to_string())
}

/// Tools, daemon and cluster state, with what to do about each problem.
pub fn doctor(env: &Env) -> Doctor {
    let kind = version(env, "kind", &["version"]);
    let kubectl = version(env, "kubectl", &["version", "--client"]);
    let docker = version(env, "docker", &["version", "--format", "{{.Client.Version}}"]);
    let daemon = version(env, "docker", &["info", "--format", "{{.ServerVersion}}"]).is_some_and(|v| !v.is_empty());
    let mut problems = Vec::new();
    if kind.is_none() {
        problems.push("kind non trovato: installalo (https://kind.sigs.k8s.io) e riavvia Stratum".into());
    }
    if kubectl.is_none() {
        problems.push("kubectl non trovato: installalo e riavvia Stratum".into());
    }
    if docker.is_none() {
        problems.push("Docker non trovato: serve Docker Desktop o Docker Engine".into());
    } else if !daemon {
        problems.push("Il demone Docker non risponde: avvia Docker Desktop e riprova".into());
    }
    let cluster = daemon && kind.is_some() && cluster_exists(env).unwrap_or(false);
    Doctor { kind, kubectl, docker, daemon, cluster, problems }
}

fn cluster_exists(env: &Env) -> Result<bool, String> {
    let out = run(env, "cluster", "kind", &["get".into(), "clusters".into()], None, Duration::from_secs(30))?;
    if out.code != Some(0) {
        return Err(format!("kind get clusters: {}", out.text.trim()));
    }
    Ok(out.text.lines().any(|l| l.trim() == CLUSTER))
}

// ---- Cluster -------------------------------------------------------------------

/// Creates the lab cluster if missing and writes its private kubeconfig.
pub fn ensure_cluster(env: &Env) -> Result<(), String> {
    std::fs::create_dir_all(env.kubeconfig().parent().unwrap()).map_err(|e| e.to_string())?;
    let kc = env.kubeconfig().to_string_lossy().to_string();
    if cluster_exists(env)? {
        let out = run(env, "cluster", "kind", &["export".into(), "kubeconfig".into(), "--name".into(), CLUSTER.into(), "--kubeconfig".into(), kc], None, Duration::from_secs(60))?;
        ok(&out, "kind export kubeconfig")?;
    } else {
        (env.log)("Creazione del cluster kind stratum-lab: al primo avvio scarica l'immagine del nodo (alcuni minuti).");
        let args = ["create", "cluster", "--name", CLUSTER, "--kubeconfig", &kc, "--wait", "180s"].map(String::from);
        let out = run(env, "cluster", "kind", &args, None, Duration::from_secs(900))?;
        ok(&out, "kind create cluster")?;
    }
    loopback_only(&env.kubeconfig())
}

/// Deletes the lab cluster: the only cluster Stratum ever deletes.
pub fn delete_cluster(env: &Env) -> Result<(), String> {
    let kc = env.kubeconfig().to_string_lossy().to_string();
    let out = run(env, "cluster", "kind", &["delete".into(), "cluster".into(), "--name".into(), CLUSTER.into(), "--kubeconfig".into(), kc], None, Duration::from_secs(300))?;
    ok(&out, "kind delete cluster")
}

/// The lab context must point at a cluster on this machine.
pub fn loopback_only(kubeconfig: &Path) -> Result<(), String> {
    let text = std::fs::read_to_string(kubeconfig).map_err(|e| format!("kubeconfig del laboratorio: {e}"))?;
    let v: Value = serde_norway::from_str(&text).map_err(|e| format!("kubeconfig del laboratorio: {e}"))?;
    let server = v["clusters"]
        .as_array()
        .into_iter()
        .flatten()
        .find(|c| c["name"] == CONTEXT)
        .and_then(|c| c["cluster"]["server"].as_str())
        .ok_or("kubeconfig del laboratorio senza il cluster kind-stratum-lab")?;
    if ["https://127.0.0.1:", "https://localhost:", "https://[::1]:"].iter().any(|p| server.starts_with(p)) {
        Ok(())
    } else {
        Err(format!("il cluster del laboratorio non è locale ({server}): operazione rifiutata"))
    }
}

fn ok(out: &Output, what: &str) -> Result<(), String> {
    match out.code {
        Some(0) => Ok(()),
        None => Err(format!("{what}: tempo scaduto")),
        Some(c) => Err(format!("{what} (codice {c}): {}", last_lines(&out.text, 6))),
    }
}

fn last_lines(text: &str, n: usize) -> String {
    let lines: Vec<&str> = text.lines().filter(|l| !l.trim().is_empty()).collect();
    lines[lines.len().saturating_sub(n)..].join(" | ")
}

fn kubectl(env: &Env, lab: &Lab, args: &[String], stdin: Option<&str>, timeout: Duration) -> Result<Output, String> {
    if let Some(flag) = reserved(args) {
        return Err(format!("flag riservato al runner: {flag}"));
    }
    let mut full = vec!["--kubeconfig".to_string(), env.kubeconfig().to_string_lossy().to_string(), "--context".into(), CONTEXT.into(), "--namespace".into(), namespace(lab)];
    full.extend_from_slice(args);
    run(env, &lab.id, "kubectl", &full, stdin, timeout)
}

// ---- Stages and checks ---------------------------------------------------------------

/// Runs a stage: apply manifests, wait for rollouts, then its checks.
pub fn run_stage(env: &Env, lab: &Lab, stage_id: &str) -> StageResult {
    let fail = |e: String| StageResult { stage: stage_id.into(), passed: false, checks: vec![], error: Some(e) };
    let Some(stage) = lab.stages.iter().find(|s| s.id == stage_id) else { return fail(format!("fase sconosciuta: {stage_id}")) };
    if let Err(e) = prepare(env, lab, stage_id == lab.stages[0].id) {
        return fail(e);
    }
    for name in &stage.apply {
        let result = manifest_text(lab, name).and_then(|text| {
            let errors = check_manifest(&text);
            if !errors.is_empty() {
                return Err(errors.join("; "));
            }
            let out = kubectl(env, lab, &["apply".into(), "-f".into(), "-".into()], Some(&text), Duration::from_secs(90))?;
            ok(&out, &format!("apply {name}"))
        });
        if let Err(e) = result {
            return fail(e);
        }
    }
    for target in &stage.wait {
        let out = kubectl(env, lab, &["rollout".into(), "status".into(), target.clone(), "--timeout=240s".into()], None, Duration::from_secs(260));
        if let Err(e) = out.and_then(|o| ok(&o, &format!("rollout {target}"))) {
            return fail(e);
        }
    }
    verify(env, lab, stage_id)
}

/// Runs the checks of a stage without applying anything: "verify my fix".
pub fn verify(env: &Env, lab: &Lab, stage_id: &str) -> StageResult {
    let Some(stage) = lab.stages.iter().find(|s| s.id == stage_id) else {
        return StageResult { stage: stage_id.into(), passed: false, checks: vec![], error: Some(format!("fase sconosciuta: {stage_id}")) };
    };
    if let Err(e) = loopback_only(&env.kubeconfig()) {
        return StageResult { stage: stage_id.into(), passed: false, checks: vec![], error: Some(e) };
    }
    let checks: Vec<CheckResult> = stage.expect.iter().filter_map(|id| lab.checks.iter().find(|c| &c.id == id)).map(|c| check(env, lab, c)).collect();
    StageResult { stage: stage_id.into(), passed: checks.iter().all(|c| c.passed), checks, error: None }
}

fn check(env: &Env, lab: &Lab, c: &Check) -> CheckResult {
    let args: Vec<String> = match &c.exec {
        Some(x) => ["exec".to_string(), x.target.clone(), "--".into()].into_iter().chain(x.command.iter().cloned()).collect(),
        None => std::iter::once("get".to_string()).chain(c.get.iter().cloned()).collect(),
    };
    let deadline = Instant::now() + Duration::from_secs(c.within);
    loop {
        let output = kubectl(env, lab, &args, None, Duration::from_secs(30)).map(|o| o.text).unwrap_or_else(|e| e);
        let passed = matches(c, &output);
        if passed || Instant::now() >= deadline {
            (env.log)(&format!("{} {}", if passed { "✔" } else { "✘" }, c.title));
            return CheckResult { id: c.id.clone(), title: c.title.clone(), passed, output: last_lines(&output, 8) };
        }
        std::thread::sleep(Duration::from_secs(3));
    }
}

pub fn matches(c: &Check, output: &str) -> bool {
    match &c.equals {
        Some(want) => output.trim() == want.trim(),
        None => c.contains.iter().all(|s| output.contains(s.as_str())),
    }
}

/// Fresh namespace on the first stage, so a lab always restarts from a known state.
fn prepare(env: &Env, lab: &Lab, fresh: bool) -> Result<(), String> {
    if fresh {
        ensure_cluster(env)?;
        let kc = env.kubeconfig().to_string_lossy().to_string();
        let base = ["--kubeconfig".to_string(), kc, "--context".into(), CONTEXT.into()];
        let ns = namespace(lab);
        let del: Vec<String> = base.iter().cloned().chain(["delete".into(), "namespace".into(), ns.clone(), "--ignore-not-found".into(), "--wait=true".into(), "--timeout=120s".into()]).collect();
        ok(&run(env, &lab.id, "kubectl", &del, None, Duration::from_secs(150))?, "pulizia del namespace")?;
        let create: Vec<String> = base.iter().cloned().chain(["create".into(), "namespace".into(), ns]).collect();
        ok(&run(env, &lab.id, "kubectl", &create, None, Duration::from_secs(60))?, "creazione del namespace")?;
    } else {
        loopback_only(&env.kubeconfig())?;
    }
    Ok(())
}

/// Read-only diagnosis command chosen from the lab definition by index.
pub fn diagnose(env: &Env, lab: &Lab, index: usize) -> Result<String, String> {
    let d = lab.diagnose.get(index).ok_or("comando di diagnosi sconosciuto")?;
    loopback_only(&env.kubeconfig())?;
    let out = kubectl(env, lab, &d.args, None, Duration::from_secs(60))?;
    Ok(out.text)
}

/// Full automated run: every stage in order. The lab test of SPEC §9.6.
pub fn run_all(env: &Env, lab: &Lab) -> Vec<StageResult> {
    let mut results = Vec::new();
    for s in &lab.stages {
        let r = run_stage(env, lab, &s.id);
        let stop = !r.passed;
        results.push(r);
        if stop {
            break;
        }
    }
    results
}

/// Command shown to the user to reach the lab from their own terminal.
pub fn shell_hint(env: &Env, lab: &Lab) -> String {
    format!("kubectl --kubeconfig \"{}\" --context {CONTEXT} -n {} get pods", env.kubeconfig().display(), namespace(lab))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bundled_labs_pass_the_gate() {
        let all = labs();
        assert!(all.len() >= 2, "{:?}", all.iter().map(|l| &l.id).collect::<Vec<_>>());
        for dir in LABS.dirs() {
            load(dir).unwrap_or_else(|e| panic!("{e}"));
        }
        let l = get("http-503").unwrap();
        assert!(!l.guide.is_empty());
        assert_eq!(namespace(&l), "lab-http-503");
        assert!(l.procedures.contains(&"RUN-K8S-023".to_string()));
    }

    #[test]
    fn manifests_and_commands_are_confined() {
        let ok = "apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: a\n---\napiVersion: v1\nkind: Service\nmetadata:\n  name: b\n";
        assert!(check_manifest(ok).is_empty());
        let bad = [
            "kind: ClusterRoleBinding\nmetadata:\n  name: x\n",
            "kind: ConfigMap\nmetadata:\n  name: x\n  namespace: kube-system\n",
            "kind: Pod\nmetadata:\n  name: x\nspec:\n  hostNetwork: true\n  containers: []\n",
            "kind: Deployment\nmetadata:\n  name: x\nspec:\n  template:\n    spec:\n      volumes: [{name: h, hostPath: {path: /}}]\n      containers: []\n",
            "kind: Deployment\nmetadata:\n  name: x\nspec:\n  template:\n    spec:\n      containers: [{name: c, securityContext: {privileged: true}}]\n",
        ];
        for b in bad {
            assert!(!check_manifest(b).is_empty(), "{b}");
        }
        let args = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert!(reserved(&args(&["get", "pods", "--context=prod"])).is_some());
        assert!(reserved(&args(&["get", "pods", "-n", "kube-system"])).is_some());
        assert!(reserved(&args(&["get", "pods", "-A"])).is_some());
        assert!(reserved(&args(&["get", "pods", "-o", "wide"])).is_none());

        let mut lab = get("http-503").unwrap();
        lab.diagnose.push(Diagnose { title: "x".into(), args: args(&["delete", "pod", "web"]) });
        lab.checks[0].get = args(&["pods", "--kubeconfig=/home/me/.kube/config"]);
        lab.checks[0].exec = None;
        let errors = validate(&lab, |n| manifest_text(&lab, n).ok());
        assert!(errors.iter().any(|e| e.contains("diagnosi")), "{errors:?}");
        assert!(errors.iter().any(|e| e.contains("flag riservati")), "{errors:?}");
    }

    #[test]
    fn kubeconfig_must_be_local_and_display_hides_it() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("kc");
        let kc = |server: &str| format!("apiVersion: v1\nclusters:\n- name: kind-stratum-lab\n  cluster:\n    server: {server}\n");
        std::fs::write(&path, kc("https://127.0.0.1:52011")).unwrap();
        assert!(loopback_only(&path).is_ok());
        std::fs::write(&path, kc("https://eks.example.com:443")).unwrap();
        assert!(loopback_only(&path).unwrap_err().contains("non è locale"));
        std::fs::write(&path, "clusters: []\n").unwrap();
        assert!(loopback_only(&path).is_err());
        let shown = display("kubectl", &["--kubeconfig".into(), "C:/Users/me/AppData/kc".into(), "get".into(), "pods".into()]);
        assert_eq!(shown, "kubectl --kubeconfig <lab-kubeconfig> get pods");
    }

    #[test]
    fn matching_and_dates() {
        let c = |contains: &[&str], equals: Option<&str>| Check { id: "c".into(), title: "c".into(), get: vec!["pods".into()], exec: None, contains: contains.iter().map(|s| s.to_string()).collect(), equals: equals.map(String::from), within: 1 };
        assert!(matches(&c(&["503", "Service Unavailable"], None), "HTTP/1.1 503 Service Unavailable"));
        assert!(!matches(&c(&["200"], None), "HTTP/1.1 503"));
        assert!(matches(&c(&[], Some("")), "  \n"));
        assert!(!matches(&c(&[], Some("1")), "11"));
        let (date, time) = utc_now();
        assert_eq!(date.len(), 10);
        assert!(time.starts_with(&date) && time.ends_with('Z'));
    }
}
