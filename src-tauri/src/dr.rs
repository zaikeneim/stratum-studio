//! Backup & DR Studio (SPEC §4.15): backup strategies, their deterministic assessment and the
//! Backup Validation Report built from a lab run. Lab execution lives in `drlab`.

use crate::doc::{enum_field, number_in, numbered_id, str_field};
use serde::Serialize;
use serde_json::{json, Map, Value};
use std::fmt::Write;

pub const TECHNOLOGIES: &[&str] = &["postgresql", "mongodb", "kubernetes", "rabbitmq", "redis", "keycloak", "terraform"];
/// (technology, method, label).
pub const METHODS: &[(&str, &str, &str)] = &[
    ("postgresql", "logical-dump", "Backup logico (pg_dump)"),
    ("postgresql", "physical-pitr", "Backup fisico + WAL archiving (PITR)"),
    ("postgresql", "managed-snapshot", "Snapshot gestito (es. RDS)"),
    ("postgresql", "pgbackrest-barman", "Backup continuo WAL (pgBackRest / Barman / CloudNativePG)"),
    ("mongodb", "logical-dump-oplog", "Backup logico con oplog (mongodump)"),
    ("mongodb", "filesystem-snapshot", "Snapshot coordinato del filesystem"),
    ("mongodb", "managed-backup", "Backup gestito continuo (es. Atlas)"),
    ("kubernetes", "gitops-manifests", "Ricostruzione dichiarativa GitOps + PV snapshot"),
    ("kubernetes", "etcd-snapshot", "Snapshot etcd (cluster autogestiti)"),
    ("kubernetes", "velero-crd", "Backup CRD/risorse + CSI VolumeSnapshot (Velero)"),
    ("rabbitmq", "definitions-export", "Export definitions, topology e policy"),
    ("redis", "redis-rdb", "Snapshot RDB (BGSAVE)"),
    ("redis", "redis-aof", "Append-Only File (AOF) + RDB continuo"),
    ("keycloak", "keycloak-db-realm", "Backup DB PostgreSQL + realm/provider/temi/certificati"),
    ("keycloak", "keycloak-realm-only", "Solo export realm (configurazione parziale)"),
    ("terraform", "terraform-state-versioned", "State remoto versionato con locking e cifratura"),
];
/// Methods with continuous log shipping: the RPO is the archive interval, not the backup frequency.
const CONTINUOUS: &[&str] = &["physical-pitr", "pgbackrest-barman", "managed-backup", "redis-aof"];
pub const OUTCOMES: &[&str] = &["passed", "failed", "partial", "inconclusive", "blocked"];
pub const SCENARIOS: &[&str] = &["pg-dump", "pg-pitr", "mongo-dump-oplog", "redis-rdb", "redis-aof", "k8s-reconstruct"];

/// (storage_class_id, label, min_retrieval_minutes, max_retrieval_minutes) — SPEC §22.6.
pub const STORAGE_CLASSES: &[(&str, &str, u64, u64)] = &[
    ("local", "Storage locale", 1, 5),
    ("nas", "NAS / Storage di rete", 2, 15),
    ("s3-standard", "S3 / Object Storage Standard", 1, 10),
    ("s3-ia", "S3 Infrequent Access", 2, 15),
    ("s3-glacier-instant", "S3 Glacier Instant Retrieval", 2, 15),
    ("s3-glacier-flexible", "S3 Glacier Flexible Retrieval (3–5 h)", 180, 300),
    ("s3-glacier-deep-archive", "S3 Glacier Deep Archive (12–48 h)", 720, 2880),
    ("ebs-snapshot", "EBS / Block Volume Snapshot", 5, 30),
    ("managed-repo", "Repository gestito (RDS / Atlas / Cloud)", 5, 30),
];

pub const GRANULARITIES: &[&str] = &["cluster", "database", "table-collection", "point-in-time", "config-only"];
pub const CONSISTENCIES: &[&str] = &["crash-consistent", "application-consistent", "coordinated-snapshot", "point-in-time"];

/// Lab scenario that exercises a method for real, if Stratum has one.
pub fn scenario_for(method: &str) -> Option<&'static str> {
    match method {
        "logical-dump" => Some("pg-dump"),
        "physical-pitr" | "pgbackrest-barman" => Some("pg-pitr"),
        "logical-dump-oplog" => Some("mongo-dump-oplog"),
        "redis-rdb" => Some("redis-rdb"),
        "redis-aof" => Some("redis-aof"),
        "gitops-manifests" | "velero-crd" => Some("k8s-reconstruct"),
        _ => None,
    }
}

pub fn storage_retrieval_window(class: &str) -> Option<(u64, u64)> {
    STORAGE_CLASSES.iter().find(|c| c.0 == class).map(|c| (c.2, c.3))
}

fn positive(map: &Map<String, Value>, key: &str, required: bool, e: &mut Vec<String>) {
    match map.get(key) {
        None if required => e.push(format!("campo obbligatorio mancante: {key}")),
        _ => number_in(map, key, e, "un numero maggiore di zero", |x| x > 0.0),
    }
}

pub fn validate_strategy(map: &Map<String, Value>, e: &mut Vec<String>) {
    numbered_id(map, "BKS", e);
    enum_field(map, "technology", TECHNOLOGIES, true, e);
    let methods: Vec<&str> = METHODS.iter().map(|m| m.1).collect();
    enum_field(map, "method", &methods, true, e);
    if let (Some(t), Some(m)) = (str_field(map, "technology"), str_field(map, "method")) {
        if METHODS.iter().any(|x| x.1 == m) && !METHODS.iter().any(|x| x.0 == t && x.1 == m) {
            e.push(format!("il metodo {m} non si applica a {t}"));
        }
    }
    for key in ["rpo_minutes", "rto_minutes", "frequency_hours", "retention_days"] {
        positive(map, key, true, e);
    }
    for key in ["data_gb", "growth_gb_month", "cost_month", "rto_estimate_minutes", "rpo_estimate_minutes"] {
        number_in(map, key, e, "un numero non negativo", |x| x >= 0.0);
    }
    for key in ["copies", "media_types", "restore_test_days"] {
        number_in(map, key, e, "un intero positivo", |x| x >= 1.0 && x.fract() == 0.0 && x <= 3650.0);
    }
    let continuous = str_field(map, "method").is_some_and(|m| CONTINUOUS.contains(&m));
    if continuous {
        positive(map, "log_interval_minutes", true, e);
    } else if map.contains_key("log_interval_minutes") {
        e.push("log_interval_minutes vale solo per i metodi con archiviazione continua del log".into());
    }
    for key in ["encrypted", "immutable", "offsite", "deletion_protection", "cross_region", "cross_account", "replica_only"] {
        if map.get(key).is_some_and(|v| !v.is_boolean()) {
            e.push(format!("{key} deve essere true o false"));
        }
    }
    enum_field(map, "complexity", &["low", "medium", "high"], false, e);
    let storage_ids: Vec<&str> = STORAGE_CLASSES.iter().map(|c| c.0).collect();
    enum_field(map, "storage_class", &storage_ids, false, e);
    enum_field(map, "granularity", GRANULARITIES, false, e);
    enum_field(map, "consistency", CONSISTENCIES, false, e);
    for key in ["destination", "backup_window", "owner", "version_compatibility", "access_control", "backup_verification"] {
        if map.get(key).is_some_and(|v| !v.as_str().is_some_and(|s| s.len() <= 300)) {
            e.push(format!("{key} deve essere un testo"));
        }
    }
}

pub fn validate_report(map: &Map<String, Value>, e: &mut Vec<String>) {
    numbered_id(map, "BVR", e);
    if str_field(map, "strategy").is_none() {
        e.push("campo obbligatorio mancante: strategy".into());
    }
    enum_field(map, "outcome", OUTCOMES, true, e);
    enum_field(map, "scenario", SCENARIOS, true, e);
    if !map.get("date").and_then(Value::as_str).is_some_and(crate::edit::is_date) {
        e.push("date deve essere una data YYYY-MM-DD".into());
    }
}

/// What a lab result depends on: a change here makes earlier reports obsolete.
pub fn fingerprint(strategy: &Value) -> String {
    let keys = ["technology", "method", "frequency_hours", "retention_days", "rpo_minutes", "rto_minutes", "log_interval_minutes", "storage_class", "version_compatibility"];
    let picked: Map<String, Value> = keys.iter().filter_map(|k| Some((k.to_string(), strategy.get(*k)?.clone()))).collect();
    crate::doc::revision(&Value::Object(picked).to_string())
}

// ------------------------------------------------------------------ assessment

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Finding {
    pub severity: &'static str,
    pub rule: &'static str,
    pub message: String,
    pub recommendation: String,
}

#[derive(Debug, Serialize)]
pub struct Rule321 {
    pub copies: Option<u64>,
    pub media_types: Option<u64>,
    pub offsite: Option<bool>,
    pub immutable: Option<bool>,
    /// 3 copies, 2 media, 1 off-site.
    pub ok: bool,
}

#[derive(Debug, Serialize)]
pub struct Assessment {
    /// Worst-case data loss implied by the design, in minutes.
    pub theoretical_rpo_minutes: f64,
    /// Optional designer RPO estimate, distinct from target (`rpo_minutes`) and measured (`observed_rpo_seconds`).
    pub rpo_estimate_minutes: Option<f64>,
    pub rto_estimate_minutes: Option<f64>,
    /// Full copies kept by retention, uncompressed and not deduplicated.
    pub copies_kept: u64,
    pub storage_gb: Option<f64>,
    pub storage_class: Option<String>,
    pub storage_retrieval_minutes: Option<(u64, u64)>,
    pub cross_region: Option<bool>,
    pub cross_account: Option<bool>,
    pub replica_only: bool,
    pub granularity: Option<String>,
    pub consistency: Option<String>,
    pub rule_321: Rule321,
    /// verified | stale | outdated | failed | partial | inconclusive | blocked | not-tested
    pub status: String,
    pub last_report: Option<String>,
    pub observed_rpo_seconds: Option<f64>,
    pub measured_rto_seconds: Option<f64>,
    pub lab_scenario: Option<&'static str>,
    pub findings: Vec<Finding>,
}

fn num(v: &Value, k: &str) -> Option<f64> {
    v.get(k).and_then(Value::as_f64)
}

/// Days since 1970-01-01 of a `YYYY-MM-DD` date (H. Hinnant's civil algorithms).
fn day_number(d: &str) -> Option<i64> {
    if !crate::edit::is_date(d) {
        return None;
    }
    let (y, m, d) = (d[0..4].parse::<i64>().ok()?, d[5..7].parse::<i64>().ok()?, d[8..10].parse::<i64>().ok()?);
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    Some(era * 146_097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719_468)
}

fn date_of(n: i64) -> String {
    let z = n + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    format!("{:04}-{m:02}-{d:02}", yoe + era * 400 + i64::from(m <= 2))
}

fn days_between(from: &str, to: &str) -> Option<i64> {
    Some(day_number(to)? - day_number(from)?)
}

pub fn add_days(date: &str, n: i64) -> String {
    day_number(date).map(|d| date_of(d + n)).unwrap_or_else(|| date.to_string())
}

/// Deterministic review of a strategy and of its validation reports (newest first or any order).
pub fn assess(s: &Value, reports: &[Value], today: &str) -> Assessment {
    let method = s["method"].as_str().unwrap_or_default();
    let tech = s["technology"].as_str().unwrap_or_default();
    let rpo_req = num(s, "rpo_minutes").unwrap_or(0.0);
    let rto_req = num(s, "rto_minutes").unwrap_or(0.0);
    let freq_h = num(s, "frequency_hours").unwrap_or(24.0);
    let retention = num(s, "retention_days").unwrap_or(0.0);
    let theoretical = if CONTINUOUS.contains(&method) { num(s, "log_interval_minutes").unwrap_or(0.0) } else { freq_h * 60.0 };
    let copies_kept = ((retention * 24.0) / freq_h).ceil().max(1.0) as u64;
    let storage_gb = num(s, "data_gb").map(|g| {
        let growth = num(s, "growth_gb_month").unwrap_or(0.0) * retention / 30.0;
        ((g + growth) * copies_kept as f64 * 10.0).round() / 10.0
    });
    let flag = |k: &str| s.get(k).and_then(Value::as_bool);
    let int = |k: &str| num(s, k).map(|x| x as u64);
    let rule_321 = Rule321 {
        copies: int("copies"),
        media_types: int("media_types"),
        offsite: flag("offsite"),
        immutable: flag("immutable"),
        ok: int("copies").unwrap_or(0) >= 3 && int("media_types").unwrap_or(0) >= 2 && flag("offsite") == Some(true),
    };
    let mut f = vec![];
    let mut add = |severity, rule, message: String, recommendation: &str| f.push(Finding { severity, rule, message, recommendation: recommendation.into() });

    if theoretical > rpo_req {
        add("high", "rpo-design", format!("RPO teorico {theoretical:.0} min superiore al richiesto {rpo_req:.0} min."),
            if CONTINUOUS.contains(&method) { "Ridurre l'intervallo di archiviazione del log (es. archive_timeout)." } else { "Aumentare la frequenza o passare a un metodo con archiviazione continua del log (PITR)." });
    }
    if let Some(est) = num(s, "rto_estimate_minutes").filter(|e| *e > rto_req) {
        add("high", "rto-design", format!("RTO stimato {est:.0} min superiore al richiesto {rto_req:.0} min."), "Ridurre i tempi di ripristino (restore parallelo, istanza di destinazione pronta, backup fisico) o rivedere il requisito.");
    }
    if !rule_321.ok {
        add("medium", "3-2-1", "Regola 3-2-1 non soddisfatta o non dichiarata (3 copie, 2 supporti, 1 fuori sede).".into(), "Aggiungere una copia su un supporto diverso e una fuori sede, ad esempio in un altro account o regione.");
    }
    if flag("immutable") != Some(true) && flag("deletion_protection") != Some(true) {
        add("medium", "immutability", "Nessuna copia immutabile o protetta dalla cancellazione.".into(), "Abilitare object lock o protezione dalla cancellazione su almeno una copia, contro errori e ransomware.");
    }
    if flag("encrypted") != Some(true) {
        add("medium", "encryption", "Cifratura dei backup non dichiarata.".into(), "Cifrare i backup a riposo e in transito; gestire le chiavi separatamente dai dati.");
    }
    if s.get("owner").and_then(Value::as_str).is_none_or(|o| o.trim().is_empty()) {
        add("low", "owner", "Nessun responsabile della strategia.".into(), "Indicare chi risponde di backup e restore test.");
    }
    let big = num(s, "data_gb").unwrap_or(0.0);
    let replica_only = flag("replica_only") == Some(true);
    if replica_only {
        add(
            "critical",
            "replica-not-backup",
            "Replica / High Availability dichiarata al posto di un backup: la replica NON è un backup (§22.1).".into(),
            "Una replica propaga cancellazioni accidentali, corruzione logica e ransomware: introdurre backup indipendenti e immutabili.",
        );
    }
    let storage_class = s.get("storage_class").and_then(Value::as_str).map(String::from);
    let storage_retrieval_minutes = storage_class.as_deref().and_then(storage_retrieval_window);
    if let (Some(cls), Some((min_ret, max_ret))) = (storage_class.as_deref(), storage_retrieval_minutes) {
        if rto_req > 0.0 && (min_ret as f64) > rto_req {
            add(
                "high",
                "storage-rto-mismatch",
                format!("Classe storage '{cls}' ha tempo di recupero stimato {min_ret}–{max_ret} min, incompatibile con RTO obiettivo {rto_req:.0} min (§22.6)."),
                "Mantenere almeno la finestra di recovery rapido su classe Standard/Instant Retrieval e usare archivio freddo solo per retention di lungo periodo.",
            );
        }
    }
    if method == "keycloak-realm-only" {
        add(
            "high",
            "keycloak-realm-incomplete",
            "Un export realm di Keycloak è solo configurazione parziale e NON costituisce un backup completo del servizio (§22.3).".into(),
            "Passare al metodo 'keycloak-db-realm' affiancando il backup del database PostgreSQL, provider custom, temi, certificati e secret.",
        );
    }
    if method == "definitions-export" {
        add(
            "info",
            "rabbitmq-topology-only",
            "L'export definitions di RabbitMQ salva topologia, code, exchange e policy, ma non i messaggi in transito.".into(),
            "Documentare il comportamento di replay applicativo e distinguere quorum queue da code transient.",
        );
    }
    if method == "terraform-state-versioned" && flag("encrypted") != Some(true) {
        add(
            "high",
            "terraform-state-sensitive",
            "Il Terraform state può contenere output e attributi sensibili: cifratura e controllo accessi restrittivo sono obbligatori (§22.3).".into(),
            "Abilitare cifratura a riposo (KMS/SSE), versioning, state locking e accesso least-privilege sul backend remoto.",
        );
    }
    if method == "logical-dump-oplog" && big > 100.0 {
        add("info", "logical-at-scale", format!("{big:.0} GB con mongodump: tempi di backup e restore elevati."), "Per grandi volumi la documentazione MongoDB indica snapshot coordinati o backup gestiti.");
    }
    if method == "logical-dump" && big > 500.0 {
        add("info", "logical-at-scale", format!("{big:.0} GB con pg_dump: restore lento, nessun recupero a un istante."), "Valutare backup fisico con WAL archiving (pgBackRest, Barman, pg_basebackup).");
    }
    let lab = scenario_for(method);
    if lab.is_none() {
        add("info", "no-lab", format!("Il laboratorio di Stratum non copre il metodo {method} ({tech})."), "Registrare le evidenze dei restore test eseguiti sull'ambiente reale.");
    }

    // Validation status from the newest report.
    let mut reports: Vec<&Value> = reports.iter().collect();
    reports.sort_by(|a, b| b["executed_at"].as_str().cmp(&a["executed_at"].as_str()));
    let latest = reports.first();
    let interval = num(s, "restore_test_days").unwrap_or(90.0) as i64;
    let status = match latest {
        None => "not-tested".to_string(),
        Some(r) if r["fingerprint"].as_str() != Some(fingerprint(s).as_str()) => "outdated".into(),
        Some(r) if r["outcome"] == "passed" => {
            let age = r["date"].as_str().and_then(|d| days_between(d, today)).unwrap_or(i64::MAX);
            if age > interval { "stale".into() } else { "verified".into() }
        }
        Some(r) => r["outcome"].as_str().unwrap_or("inconclusive").to_string(),
    };
    match status.as_str() {
        "not-tested" => add("high", "not-verified", "Strategia mai verificata con un restore: non è dimostrato che funzioni.".into(), if lab.is_some() { "Eseguire la validazione in laboratorio, poi un restore test sull'ambiente reale." } else { "Pianificare un restore test sull'ambiente reale." }),
        "outdated" => add("high", "outdated", "La strategia è cambiata dopo l'ultima validazione: il risultato non vale più.".into(), "Ripetere la validazione."),
        "stale" => add("medium", "stale", format!("Ultima validazione riuscita oltre {interval} giorni fa."), "Ripetere il restore test secondo la frequenza definita."),
        "failed" => add("critical", "failed", "L'ultima validazione è fallita: il restore non ha prodotto dati integri.".into(), "Analizzare il report, correggere la procedura e ripetere."),
        "partial" => add("high", "partial", "Ultima validazione parziale: dati integri ma RPO o RTO misurati oltre il requisito.".into(), "Rivedere il metodo o il requisito; vedere il report."),
        _ => {}
    }
    Assessment {
        theoretical_rpo_minutes: theoretical,
        rpo_estimate_minutes: num(s, "rpo_estimate_minutes"),
        rto_estimate_minutes: num(s, "rto_estimate_minutes"),
        copies_kept,
        storage_gb,
        storage_class,
        storage_retrieval_minutes,
        cross_region: flag("cross_region"),
        cross_account: flag("cross_account"),
        replica_only,
        granularity: s.get("granularity").and_then(Value::as_str).map(String::from),
        consistency: s.get("consistency").and_then(Value::as_str).map(String::from),
        rule_321,
        status,
        last_report: latest.and_then(|r| r["id"].as_str().map(String::from)),
        observed_rpo_seconds: latest.and_then(|r| num(r, "rpo_observed_seconds")),
        measured_rto_seconds: latest.and_then(|r| num(r, "rto_measured_seconds")),
        lab_scenario: lab,
        findings: f,
    }
}

// ------------------------------------------------------------------ report

/// One verification performed after the restore.
#[derive(Debug, Clone, Serialize)]
pub struct Check {
    pub name: String,
    pub expected: String,
    pub observed: String,
    pub ok: bool,
}

/// Facts measured by a lab run (see `drlab`).
#[derive(Debug, Default)]
pub struct Run {
    pub scenario: &'static str,
    pub executed_at: String,
    pub image: String,
    pub server_version: String,
    pub tool_version: String,
    pub docker_version: String,
    pub cpus: String,
    pub memory_gb: String,
    pub rows: u64,
    pub dataset_bytes: u64,
    pub backup_bytes: u64,
    pub backup_seconds: f64,
    pub restore_seconds: f64,
    /// Data loss measured from timestamps of committed writes.
    pub rpo_observed_seconds: Option<f64>,
    /// From the simulated event to the functional check passing.
    pub rto_measured_seconds: Option<f64>,
    pub writes_after_backup: u64,
    pub lost_writes: Option<u64>,
    pub checks: Vec<Check>,
    /// Checks intentionally not executed in this lab run (SPEC §22.10).
    pub not_executed: Vec<String>,
    pub problems: Vec<String>,
    pub limits: Vec<String>,
    /// Commands with exit code and duration; no data, no secrets.
    pub log: Vec<String>,
    /// Execution environment label (e.g. `lab-docker`, `lab-offline-reconstruction`).
    pub environment: Option<&'static str>,
    /// Set when the run could not complete (Docker missing, a step failed).
    pub error: Option<String>,
}

pub fn outcome(run: &Run, rpo_req_s: f64, rto_req_s: f64) -> &'static str {
    if run.error.is_some() && run.checks.is_empty() {
        return "blocked";
    }
    if run.error.is_some() || run.checks.iter().any(|c| !c.ok) {
        return "failed";
    }
    match (run.rpo_observed_seconds, run.rto_measured_seconds) {
        (Some(rpo), Some(rto)) if rpo <= rpo_req_s && rto <= rto_req_s => "passed",
        (Some(_), Some(_)) => "partial",
        _ => "inconclusive",
    }
}

fn secs(v: Option<f64>) -> String {
    v.map(|s| format!("{s:.1} s")).unwrap_or_else(|| "non misurato".into())
}

/// Frontmatter and Markdown body of a Backup Validation Report.
pub fn report(id: &str, strategy: &crate::doc::Doc, run: &Run, today: &str) -> (Value, String) {
    let s = &strategy.meta;
    let rpo_req = num(s, "rpo_minutes").unwrap_or(0.0) * 60.0;
    let rto_req = num(s, "rto_minutes").unwrap_or(0.0) * 60.0;
    // The lab loses only what was written after one fresh backup: the worst case is set by the design.
    let design_rpo = assess(s, &[], today).theoretical_rpo_minutes * 60.0;
    let measured = outcome(run, rpo_req, rto_req);
    let outcome = if measured == "passed" && design_rpo > rpo_req { "partial" } else { measured };
    let interval = num(s, "restore_test_days").unwrap_or(90.0) as i64;
    let mut recommendations = vec![];
    if design_rpo > rpo_req {
        recommendations.push(format!("Con la configurazione dichiarata la perdita peggiore è {:.0} min, oltre il requisito di {:.0} min: il restore funziona, ma l'RPO non è rispettato.", design_rpo / 60.0, rpo_req / 60.0));
    }
    if let Some(rpo) = run.rpo_observed_seconds.filter(|r| *r > rpo_req) {
        recommendations.push(format!("RPO osservato {rpo:.0} s oltre il requisito di {rpo_req:.0} s: aumentare la frequenza o usare un metodo con archiviazione continua del log."));
    }
    if let Some(rto) = run.rto_measured_seconds.filter(|r| *r > rto_req) {
        recommendations.push(format!("RTO misurato {rto:.0} s oltre il requisito di {rto_req:.0} s: valutare restore parallelo o backup fisico."));
    }
    if outcome == "passed" {
        recommendations.push("Ripetere il test su un dataset di dimensione realistica e poi sull'ambiente reale: il laboratorio non ne riproduce volumi, rete e storage.".into());
    }
    let mut limits = run.limits.clone();
    limits.push("L'RPO osservato misura le scritture perse dopo un backup appena eseguito; l'esito confronta col requisito anche l'RPO di progetto (frequenza o intervallo di archiviazione del log).".into());
    limits.push("Laboratorio locale su container con dati sintetici: tempi validi per questo dataset e queste risorse, non per la produzione.".into());
    let mut not_executed = run.not_executed.clone();
    if not_executed.is_empty() {
        not_executed.push("Restore su ambiente reale con volumi di produzione e latenza di rete/storage reali".into());
        not_executed.push("Failover cross-region / cross-account e rotazione DNS/ingress".into());
    }
    let mut deviations = run.problems.clone();
    if design_rpo > rpo_req {
        deviations.push(format!("RPO teorico di progetto ({:.0} min) superiore all'obiettivo ({:.0} min)", design_rpo / 60.0, rpo_req / 60.0));
    }
    if let Some(rpo) = run.rpo_observed_seconds.filter(|r| *r > rpo_req) {
        deviations.push(format!("RPO osservato ({rpo:.1} s) oltre obiettivo ({rpo_req:.0} s)"));
    }
    if let Some(rto) = run.rto_measured_seconds.filter(|r| *r > rto_req) {
        deviations.push(format!("RTO misurato ({rto:.1} s) oltre obiettivo ({rto_req:.0} s)"));
    }
    let passed_count = run.checks.iter().filter(|c| c.ok).count();
    let failed_count = run.checks.iter().filter(|c| !c.ok).count();
    let env_label = run.environment.unwrap_or("lab-docker");
    let tech = s["technology"].as_str().unwrap_or("unknown");
    let fp = fingerprint(s);
    let version_binding = format!("{tech} · {} · {} · fp:{fp}", run.server_version, run.tool_version);

    let meta = json!({
        "id": id, "kind": "backup_report", "title": format!("Validazione {} · {}", strategy.title, today),
        "strategy": strategy.id, "technology": tech, "scenario": run.scenario, "outcome": outcome, "date": today, "executed_at": run.executed_at,
        "fingerprint": fp, "version_binding": version_binding, "environment": env_label, "image": run.image,
        "server_version": run.server_version, "tool_version": run.tool_version, "docker_version": run.docker_version,
        "cpus": run.cpus, "memory_gb": run.memory_gb,
        "dataset_rows": run.rows, "dataset_bytes": run.dataset_bytes, "backup_bytes": run.backup_bytes,
        "backup_seconds": run.backup_seconds, "restore_seconds": run.restore_seconds,
        "rpo_required_seconds": rpo_req, "rpo_observed_seconds": run.rpo_observed_seconds,
        "rto_required_seconds": rto_req, "rto_measured_seconds": run.rto_measured_seconds,
        "writes_after_backup": run.writes_after_backup, "lost_writes": run.lost_writes,
        "passed_checks": passed_count, "failed_checks": failed_count, "not_executed_checks": not_executed.len(),
        "checks": run.checks, "not_executed": not_executed, "deviations": deviations,
        "problems": run.problems, "limits": limits, "recommendations": recommendations,
        "next_verification": add_days(today, interval),
    });
    let meta = strip_nulls(meta);

    let mut b = String::new();
    let label = |o: &str| match o { "passed" => "Superato", "failed" => "Fallito", "partial" => "Parziale", "blocked" => "Bloccato", _ => "Non conclusivo" };
    let _ = writeln!(b, "## Esito\n\n**{}**. Strategia [{}]({}), scenario `{}`, eseguito il {}.\n", label(outcome), strategy.title, strategy.id, run.scenario, run.executed_at);
    let _ = writeln!(b, "> **Avviso (§22.9–22.10):** questa validazione è una **simulazione di laboratorio** legata alla configurazione `{version_binding}` (`{env_label}`) e **non equivale** a una prova di restore eseguita sull'ambiente di produzione.\n");
    if let Some(e) = &run.error {
        let _ = writeln!(b, "Errore: {e}\n");
    }
    let _ = writeln!(b, "## Obiettivi\n\n| | Richiesto | Osservato |\n|---|---|---|");
    let _ = writeln!(b, "| RPO | {rpo_req:.0} s | {} |", secs(run.rpo_observed_seconds));
    let _ = writeln!(b, "| RTO | {rto_req:.0} s | {} |\n", secs(run.rto_measured_seconds));
    let _ = writeln!(b, "RPO misurato come distanza fra l'evento simulato e l'ultima scrittura confermata presente dopo il restore; {} scritture eseguite dopo il backup, {} perse. RTO misurato dall'evento al superamento del test funzionale.\n",
        run.writes_after_backup, run.lost_writes.map(|n| n.to_string()).unwrap_or_else(|| "non misurate".into()));
    let _ = writeln!(b, "## Ambiente e dataset\n\n| | |\n|---|---|");
    for (k, v) in [("Vincolo versione / configurazione", version_binding.clone()), ("Ambiente", env_label.to_string()), ("Immagine", run.image.clone()), ("Server", run.server_version.clone()), ("Strumenti", run.tool_version.clone()), ("Docker", run.docker_version.clone()),
        ("Risorse del motore Docker", format!("{} CPU, {} GB", run.cpus, run.memory_gb)), ("Righe/documenti sintetici", run.rows.to_string()),
        ("Dimensione dei dati", format!("{} byte", run.dataset_bytes)), ("Dimensione del backup", format!("{} byte", run.backup_bytes)),
        ("Durata del backup", format!("{:.1} s", run.backup_seconds)), ("Durata del restore", format!("{:.1} s", run.restore_seconds))] {
        let _ = writeln!(b, "| {k} | {} |", v.replace('|', "/"));
    }
    let _ = writeln!(b, "\n## Verifiche ({passed_count} superate, {failed_count} fallite, {} non eseguite)\n\n| Verifica | Atteso | Osservato | Esito |\n|---|---|---|---|", not_executed.len());
    for c in &run.checks {
        let _ = writeln!(b, "| {} | {} | {} | {} |", c.name, c.expected.replace('|', "/"), c.observed.replace('|', "/"), if c.ok { "ok" } else { "**fallita**" });
    }
    for (title, list) in [
        ("Verifiche non eseguite (limiti del laboratorio)", &not_executed),
        ("Deviazioni rispetto agli obiettivi", &deviations),
        ("Problemi riscontrati", &run.problems),
        ("Limiti del test", &limits),
        ("Azioni correttive e raccomandazioni", &recommendations),
    ] {
        if !list.is_empty() {
            let _ = writeln!(b, "\n## {title}\n");
            for x in list {
                let _ = writeln!(b, "- {x}");
            }
        }
    }
    let _ = writeln!(b, "\n## Log dei comandi\n\nComandi eseguiti, codice di uscita e durata. Nessun dato né credenziale.\n\n```");
    for l in &run.log {
        let _ = writeln!(b, "{l}");
    }
    let _ = writeln!(b, "```\n\nProssima verifica: {}.", add_days(today, interval));
    (meta, b)
}

fn strip_nulls(v: Value) -> Value {
    match v {
        Value::Object(m) => Value::Object(m.into_iter().filter(|(_, v)| !v.is_null()).collect()),
        v => v,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn strategy() -> Value {
        json!({"id": "BKS-001", "kind": "backup_strategy", "title": "Ordini PG", "technology": "postgresql", "method": "logical-dump",
            "rpo_minutes": 60, "rto_minutes": 30, "frequency_hours": 24, "retention_days": 14, "data_gb": 50, "growth_gb_month": 6})
    }

    fn errors(m: Value) -> String {
        let mut e = vec![];
        validate_strategy(m.as_object().unwrap(), &mut e);
        e.join("; ")
    }

    #[test]
    fn strategies_are_validated() {
        assert_eq!(errors(strategy()), "");
        let mut s = strategy();
        s["method"] = json!("logical-dump-oplog");
        assert!(errors(s).contains("non si applica a postgresql"));
        let mut s = strategy();
        s["method"] = json!("physical-pitr");
        assert!(errors(s.clone()).contains("log_interval_minutes"));
        s["log_interval_minutes"] = json!(5);
        assert_eq!(errors(s), "");
        let mut s = strategy();
        s["log_interval_minutes"] = json!(5);
        assert!(errors(s).contains("solo per i metodi"));
        let mut s = strategy();
        s["rpo_minutes"] = json!(0);
        s["encrypted"] = json!("yes");
        s["copies"] = json!(2.5);
        let e = errors(s);
        assert!(e.contains("rpo_minutes") && e.contains("encrypted") && e.contains("copies"), "{e}");
    }

    #[test]
    fn assessment_reports_design_gaps_and_validation_state() {
        let s = strategy();
        let a = assess(&s, &[], "2026-12-15");
        assert_eq!(a.theoretical_rpo_minutes, 1440.0);
        assert_eq!(a.copies_kept, 14);
        assert_eq!(a.storage_gb, Some(739.2), "(50 + 6*14/30) * 14");
        assert_eq!(a.status, "not-tested");
        let rules: Vec<_> = a.findings.iter().map(|f| f.rule).collect();
        assert!(rules.contains(&"rpo-design") && rules.contains(&"3-2-1") && rules.contains(&"not-verified") && rules.contains(&"encryption"), "{rules:?}");

        let mut pitr = s.clone();
        pitr["method"] = json!("physical-pitr");
        pitr["log_interval_minutes"] = json!(5);
        for (k, v) in [("copies", json!(3)), ("media_types", json!(2)), ("offsite", json!(true)), ("immutable", json!(true)), ("encrypted", json!(true)), ("owner", json!("DBA"))] {
            pitr[k] = v;
        }
        let report = |date: &str, outcome: &str, fp: String| json!({"id": "BVR-001", "date": date, "executed_at": format!("{date}T10:00:00Z"), "outcome": outcome, "fingerprint": fp, "rpo_observed_seconds": 1.2, "rto_measured_seconds": 20.0});
        let a = assess(&pitr, &[report("2026-12-01", "passed", fingerprint(&pitr))], "2026-12-15");
        assert_eq!(a.status, "verified");
        assert!(a.findings.is_empty(), "{:?}", a.findings);
        assert!(a.rule_321.ok);
        assert_eq!(assess(&pitr, &[report("2026-06-01", "passed", fingerprint(&pitr))], "2026-12-15").status, "stale");
        assert_eq!(assess(&pitr, &[report("2026-12-01", "passed", fingerprint(&s))], "2026-12-15").status, "outdated");
        let both = [report("2026-12-01", "passed", fingerprint(&pitr)), json!({"id": "BVR-002", "date": "2026-12-10", "executed_at": "2026-12-10T10:00:00Z", "outcome": "failed", "fingerprint": fingerprint(&pitr)})];
        let a = assess(&pitr, &both, "2026-12-15");
        assert_eq!((a.status.as_str(), a.last_report.as_deref()), ("failed", Some("BVR-002")));
        assert_eq!(a.findings[0].severity, "critical");
    }

    #[test]
    fn outcomes_follow_integrity_then_objectives() {
        let ok = Check { name: "n".into(), expected: "1".into(), observed: "1".into(), ok: true };
        let mut run = Run { checks: vec![ok.clone()], rpo_observed_seconds: Some(10.0), rto_measured_seconds: Some(20.0), ..Default::default() };
        assert_eq!(outcome(&run, 60.0, 60.0), "passed");
        assert_eq!(outcome(&run, 5.0, 60.0), "partial");
        run.checks.push(Check { ok: false, ..ok });
        assert_eq!(outcome(&run, 60.0, 60.0), "failed");
        assert_eq!(outcome(&Run { error: Some("docker".into()), ..Default::default() }, 60.0, 60.0), "blocked");
        assert_eq!(add_days("2026-12-15", 90), "2027-03-15");
        assert_eq!(add_days("2028-02-28", 1), "2028-02-29");
    }

    #[test]
    fn extended_technologies_storage_rto_replica_and_keycloak_rules_work() {
        // Replica != Backup (§22.1)
        let mut rep = strategy();
        rep["replica_only"] = json!(true);
        assert_eq!(errors(rep.clone()), "");
        let a = assess(&rep, &[], "2026-12-17");
        assert!(a.findings.iter().any(|f| f.rule == "replica-not-backup" && f.severity == "critical"));

        // Storage class retrieval vs RTO (§22.6)
        let mut cold = strategy();
        cold["storage_class"] = json!("s3-glacier-deep-archive");
        cold["rto_minutes"] = json!(60);
        assert_eq!(errors(cold.clone()), "");
        let a = assess(&cold, &[], "2026-12-17");
        assert!(a.findings.iter().any(|f| f.rule == "storage-rto-mismatch" && f.severity == "high"));
        assert_eq!(a.storage_retrieval_minutes, Some((720, 2880)));

        // Keycloak realm-only warning (§22.3)
        let kc = json!({
            "id": "BKS-010", "kind": "backup_strategy", "title": "Keycloak Realm Only",
            "technology": "keycloak", "method": "keycloak-realm-only",
            "rpo_minutes": 60, "rto_minutes": 60, "frequency_hours": 24, "retention_days": 14
        });
        assert_eq!(errors(kc.clone()), "");
        assert!(assess(&kc, &[], "2026-12-17").findings.iter().any(|f| f.rule == "keycloak-realm-incomplete"));

        // Redis AOF continuous + Kubernetes GitOps + RabbitMQ + Terraform state
        for (tech, method, extra) in [
            ("redis", "redis-aof", Some(("log_interval_minutes", json!(1)))),
            ("redis", "redis-rdb", None),
            ("kubernetes", "gitops-manifests", None),
            ("kubernetes", "etcd-snapshot", None),
            ("rabbitmq", "definitions-export", None),
            ("terraform", "terraform-state-versioned", None),
        ] {
            let mut s = json!({
                "id": "BKS-020", "kind": "backup_strategy", "title": format!("{tech} {method}"),
                "technology": tech, "method": method,
                "rpo_minutes": 60, "rto_minutes": 60, "frequency_hours": 12, "retention_days": 14
            });
            if let Some((k, v)) = extra {
                s[k] = v;
            }
            assert_eq!(errors(s), "", "{tech}/{method}");
        }

        // Report §22.10 fields: version_binding + passed/failed/not_executed counts + simulation notice
        let doc = crate::doc::Doc {
            id: "BKS-001".into(), kind: "backup_strategy".into(), title: "Ordini PG".into(),
            path: "backup/BKS-001.md".into(), tags: vec![], meta: strategy(), body: String::new(), revision: "r1".into(),
        };
        let run = Run {
            scenario: "pg-dump", executed_at: "2026-12-17T10:00:00Z".into(), server_version: "17.2".into(),
            tool_version: "pg_dump 17.2".into(), rows: 1000, rpo_observed_seconds: Some(2.0), rto_measured_seconds: Some(4.0),
            checks: vec![Check { name: "Conteggio".into(), expected: "1000".into(), observed: "1000".into(), ok: true }],
            ..Default::default()
        };
        let (meta, body) = report("BVR-001", &doc, &run, "2026-12-17");
        assert!(meta["version_binding"].as_str().unwrap().contains("17.2"));
        assert_eq!(meta["passed_checks"], json!(1));
        assert_eq!(meta["failed_checks"], json!(0));
        assert!(meta["not_executed_checks"].as_u64().unwrap() >= 2);
        assert!(body.contains("simulazione di laboratorio"));
    }
}
