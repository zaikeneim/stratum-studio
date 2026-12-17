//! Documents: YAML frontmatter + Markdown body (SPEC §4.2–4.4).

use serde::Serialize;
use serde_json::{Map, Value};

#[derive(Debug, Clone, Serialize)]
pub struct Doc {
    pub id: String,
    pub kind: String,
    pub title: String,
    /// Workspace-relative path, forward slashes.
    pub path: String,
    pub tags: Vec<String>,
    /// Full frontmatter, as written in the file.
    pub meta: Value,
    pub body: String,
    /// Hash of the file text when read; detects external edits before saving.
    pub revision: String,
}

pub const KINDS: &[&str] = &["track", "lesson", "term", "procedure", "asset", "risk", "architecture", "adr", "backlog_item", "raci", "onboarding", "backup_strategy", "backup_report", "validation_report", "migration_plan", "slo", "readiness_review"];
pub const RISKS: &[&str] = &["read-only", "write", "destructive"];
pub const ENVIRONMENTS: &[&str] = &["lab", "dev", "staging", "prod"];
pub const VALIDATIONS: &[&str] = &["draft", "doc-verified", "lab-tested", "prod-verified"];
pub const CATEGORIES: &[&str] = &["triage", "diagnosis", "remediation", "backup", "dr", "checklist"];
pub const LEVELS: &[&str] = &["base", "intermedio", "avanzato"];
/// Lesson competence level (SPEC 3.0 §8.2): Fundamentals, Practitioner, Production Engineer, Technical Owner.
/// `level` stays the difficulty inside a level.
pub const SKILL_LEVELS: &[&str] = &["L1", "L2", "L3", "L4"];
/// Kind of knowledge a lesson provides (SPEC 3.0 §7.1): the four Diátaxis types plus the operational ones.
pub const DIATAXIS: &[&str] = &["tutorial", "explanation", "how-to", "reference", "troubleshooting", "incident-response", "lab", "production-readiness", "disaster-recovery"];
pub const ASSET_TYPES: &[&str] = &[
    "service", "database", "queue", "cache", "cluster", "storage", "network", "gateway",
    "pipeline", "repository", "cloud", "external", "other",
];
pub const CRITICALITY: &[&str] = &["low", "medium", "high", "critical"];
pub const LIFECYCLE: &[&str] = &["planned", "active", "deprecated", "retired"];
/// Provenance of inventory data (SPEC §2.4).
pub const EVIDENCE: &[&str] = &["declared", "detected", "to-verify"];
pub const EXPOSURE: &[&str] = &["internal", "partner", "public"];
pub const RISK_STATUS: &[&str] = &["open", "mitigating", "accepted", "closed"];
const DATE_FIELDS: &[&str] = &["verified_at", "end_of_support", "last_restore_test", "evidence_date", "review_date", "closed_at", "start_date", "quality_checked_at", "last_reviewed", "last_tested"];
pub const BACKLOG_TYPES: &[&str] = &["feature", "tech-debt", "reliability", "security", "upgrade", "ops", "discovery"];
pub const BACKLOG_STATUS: &[&str] = &["idea", "ready", "in-progress", "done", "dropped"];
pub const HORIZONS: &[&str] = &["now", "next", "later"];
/// Reasons that put an item on top whatever its score (SPEC §4.3.3).
pub const ESCALATIONS: &[&str] = &["incident", "regulatory", "vulnerability"];

/// Fields that hold ids of other documents, with the kind they must point to.
const REFERENCES: &[(&str, &str, &str)] = &[
    // (document kind, field, target kind)
    ("asset", "depends_on", "asset"),
    ("risk", "assets", "asset"),
    ("adr", "architectures", "architecture"),
    ("adr", "assets", "asset"),
    ("backlog_item", "assets", "asset"),
    ("backlog_item", "risks", "risk"),
    ("backlog_item", "decisions", "adr"),
    ("raci", "assets", "asset"),
    ("procedure", "assets", "asset"),
    ("procedure", "architectures", "architecture"),
    ("migration_plan", "assets", "asset"),
    ("migration_plan", "runbooks", "procedure"),
];

/// `(field, target kind, id)` for every typed reference in a document.
pub fn references(meta: &Value) -> Vec<(&'static str, &'static str, String)> {
    let kind = meta["kind"].as_str().unwrap_or_default();
    let mut refs: Vec<_> = REFERENCES
        .iter()
        .filter(|(k, _, _)| *k == kind)
        .flat_map(|(_, field, target)| {
            meta[*field]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|v| v.as_str().map(|id| (*field, *target, id.to_string())))
        })
        .collect();
    for (field, target) in match kind {
        "architecture" => vec![("baseline", "architecture"), ("snapshot_of", "architecture"), ("promoted_from", "architecture")],
        "adr" => vec![("superseded_by", "adr")],
        "backup_strategy" => vec![("asset", "asset")],
        "backup_report" => vec![("strategy", "backup_strategy")],
        "validation_report" => vec![("architecture", "architecture"), ("baseline", "architecture")],
        "migration_plan" => vec![("source_architecture", "architecture"), ("target_architecture", "architecture")],
        "slo" => vec![("asset", "asset"), ("architecture", "architecture"), ("runbook", "procedure")],
        "readiness_review" => vec![("asset", "asset"), ("architecture", "architecture"), ("migration", "migration_plan")],
        _ => vec![],
    } {
        if let Some(id) = meta[field].as_str() {
            refs.push((field, target, id.to_string()));
        }
    }
    if kind == "architecture" {
        for node in meta["nodes"].as_array().into_iter().flatten() {
            if let Some(id) = node["asset_id"].as_str() {
                refs.push(("nodes.asset_id", "asset", id.to_string()));
            }
        }
    }
    refs
}

/// Checks references against existing documents; `kind_of(id)` returns the kind of a known id.
pub fn check_references(meta: &Value, kind_of: impl Fn(&str) -> Option<String>) -> Vec<String> {
    references(meta)
        .into_iter()
        .filter_map(|(field, target, id)| match kind_of(&id) {
            Some(k) if k == target => None,
            Some(k) => Some(format!("{field}: {id} è un {k}, non un {target}")),
            None => Some(format!("{field}: {id} non esiste")),
        })
        .collect()
}

/// Splits `---\n<yaml>\n---\n<body>` into frontmatter and body.
pub fn split_frontmatter(text: &str) -> Result<(&str, &str), String> {
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let rest = text
        .strip_prefix("---\n")
        .or_else(|| text.strip_prefix("---\r\n"))
        .ok_or("il file deve iniziare con un frontmatter '---'")?;
    let mut offset = 0;
    for line in rest.split_inclusive('\n') {
        if line.trim_end() == "---" {
            return Ok((&rest[..offset], &rest[offset + line.len()..]));
        }
        offset += line.len();
    }
    Err("frontmatter non chiuso da '---'".into())
}

/// Parses and validates a document file. `path` is workspace-relative.
pub fn parse(path: &str, text: &str) -> Result<Doc, Vec<String>> {
    let (fm, body) = split_frontmatter(text).map_err(|e| vec![e])?;
    let meta: Value = serde_norway::from_str(fm).map_err(|e| vec![format!("YAML non valido: {e}")])?;
    let mut d = from_meta(path, meta, body.trim_start_matches(['\r', '\n']).to_string())?;
    d.revision = revision(text);
    Ok(d)
}

/// FNV-1a 64 of the file text: stable across runs and platforms.
pub fn revision(text: &str) -> String {
    let h = text.bytes().fold(0xcbf2_9ce4_8422_2325_u64, |h, b| (h ^ b as u64).wrapping_mul(0x0100_0000_01b3));
    format!("{h:016x}")
}

/// Validates frontmatter and builds a document.
pub fn from_meta(path: &str, meta: Value, body: String) -> Result<Doc, Vec<String>> {
    let Value::Object(map) = &meta else {
        return Err(vec!["il frontmatter deve essere una mappa".into()]);
    };
    let errors = validate(map);
    if !errors.is_empty() {
        return Err(errors);
    }
    Ok(Doc {
        id: str_field(map, "id").unwrap().to_string(),
        kind: str_field(map, "kind").unwrap().to_string(),
        title: str_field(map, "title").unwrap().to_string(),
        path: path.to_string(),
        tags: str_list(map, "tags").unwrap_or_default(),
        meta,
        body,
        revision: String::new(),
    })
}

/// Serialises a document back to file text.
pub fn render(meta: &Value, body: &str) -> String {
    let yaml = serde_norway::to_string(meta).expect("JSON value always serialises to YAML");
    format!("---\n{yaml}---\n\n{}\n", body.trim())
}

pub(crate) fn str_field<'a>(map: &'a Map<String, Value>, key: &str) -> Option<&'a str> {
    map.get(key).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty())
}

/// `None` if missing; `Some(vec)` only if every element is a string.
pub(crate) fn str_list(map: &Map<String, Value>, key: &str) -> Option<Vec<String>> {
    map.get(key)?
        .as_array()?
        .iter()
        .map(|v| v.as_str().map(String::from))
        .collect()
}

fn validate(map: &Map<String, Value>) -> Vec<String> {
    let mut e = Vec::new();
    for key in ["id", "kind", "title"] {
        if str_field(map, key).is_none() {
            e.push(format!("campo obbligatorio mancante: {key}"));
        }
    }
    for key in ["tags", "tech", "links", "aliases", "prerequisites", "depends_on", "assets", "architectures", "risks", "decisions", "versions", "permissions", "dependencies"] {
        if map.contains_key(key) && str_list(map, key).is_none() {
            e.push(format!("{key} deve essere una lista di stringhe"));
        }
    }
    if let Some(sources) = map.get("sources") {
        let ok = sources
            .as_array()
            .is_some_and(|a| a.iter().all(|s| s.get("title").and_then(Value::as_str).is_some()));
        if !ok {
            e.push("sources deve essere una lista di oggetti con 'title'".into());
        }
    }
    for key in DATE_FIELDS {
        if let Some(v) = map.get(*key) {
            if !v.as_str().is_some_and(crate::edit::is_date) {
                e.push(format!("{key} deve essere una data YYYY-MM-DD"));
            }
        }
    }
    if let Some(h) = map.get("history") {
        let ok = h.as_array().is_some_and(|a| {
            a.iter().all(|x| x.get("version").and_then(Value::as_str).is_some() && x.get("date").and_then(Value::as_str).is_some())
        });
        if !ok {
            e.push("history deve essere una lista di { version, date, note }".into());
        }
    }
    let Some(kind) = str_field(map, "kind") else { return e };
    match kind {
        "track" => require_int(map, "order", &mut e),
        "lesson" => {
            require_int(map, "order", &mut e);
            if str_field(map, "track").is_none() {
                e.push("campo obbligatorio mancante: track".into());
            }
            enum_field(map, "level", LEVELS, false, &mut e);
            validate_lesson(map, &mut e);
        }
        "term" => {}
        "procedure" => validate_procedure(map, &mut e),
        "asset" => validate_asset(map, &mut e),
        "risk" => validate_risk(map, &mut e),
        "architecture" => e.extend(crate::architecture::validate(&Value::Object(map.clone()))),
        "adr" => {
            enum_field(map, "status", &["proposed", "accepted", "deprecated", "superseded"], true, &mut e);
            for field in ["decision", "superseded_by"] {
                if map.get(field).is_some_and(|v| !v.is_string()) {
                    e.push(format!("{field} deve essere una stringa"));
                }
            }
            if !str_field(map, "id").is_some_and(|id| id.strip_prefix("ADR-").is_some_and(|n| n.len() >= 3 && n.bytes().all(|c| c.is_ascii_digit()))) {
                e.push("id ADR non valido (atteso ADR-<NNN>)".into());
            }
            if let Some(date) = map.get("date") {
                if !date.as_str().is_some_and(crate::edit::is_date) {
                    e.push("date deve essere una data YYYY-MM-DD".into());
                }
            }
            if str_field(map, "status") == Some("accepted") {
                for field in ["date", "decision"] {
                    if str_field(map, field).is_none() {
                        e.push(format!("un ADR accepted richiede {field}"));
                    }
                }
            }
            if str_field(map, "status") == Some("superseded") && str_field(map, "superseded_by").is_none() {
                e.push("un ADR superseded richiede superseded_by".into());
            }
            if let Some(id) = str_field(map, "superseded_by") {
                if Some(id) == str_field(map, "id") {
                    e.push("un ADR non può sostituire sé stesso".into());
                }
            }
        }
        "backlog_item" => validate_backlog(map, &mut e),
        "raci" => validate_raci(map, &mut e),
        "backup_strategy" => crate::dr::validate_strategy(map, &mut e),
        "backup_report" => crate::dr::validate_report(map, &mut e),
        "validation_report" => crate::vlab::validate_report(map, &mut e),
        "migration_plan" => crate::migration::validate(map, &mut e),
        "slo" => crate::observability::validate(map, &mut e),
        "readiness_review" => crate::readiness::validate(map, &mut e),
        "onboarding" => validate_onboarding(map, &mut e),
        other => e.push(format!("kind sconosciuto: {other} (ammessi: {})", KINDS.join(", "))),
    }
    e
}

/// Extended lesson metadata (SPEC 3.0 §8.4). All optional, so lessons written before 2.5 stay valid.
/// Whether prerequisites name existing lessons is checked across documents, not here.
fn validate_lesson(map: &Map<String, Value>, e: &mut Vec<String>) {
    enum_field(map, "skill_level", SKILL_LEVELS, false, e);
    enum_field(map, "diataxis", DIATAXIS, false, e);
    for key in ["prerequisites", "objectives", "compatible_versions"] {
        if let Some(v) = map.get(key) {
            if !v.as_array().is_some_and(|a| a.iter().all(|x| x.as_str().is_some_and(|s| !s.trim().is_empty()))) {
                e.push(format!("{key} deve essere una lista di testi non vuoti"));
            }
        }
    }
    if let Some(id) = str_field(map, "id") {
        if map.get("prerequisites").and_then(Value::as_array).is_some_and(|a| a.iter().any(|x| x.as_str() == Some(id))) {
            e.push("una lezione non può essere prerequisito di sé stessa".into());
        }
    }
    let Some(quiz) = map.get("quiz") else { return };
    let Some(items) = quiz.as_array() else {
        e.push("quiz deve essere una lista di domande".into());
        return;
    };
    for (n, q) in items.iter().enumerate() {
        let n = n + 1;
        let text = |k: &str| q.get(k).and_then(Value::as_str).is_some_and(|s| !s.trim().is_empty());
        if !text("question") {
            e.push(format!("quiz #{n}: question mancante"));
        }
        if !text("explanation") {
            e.push(format!("quiz #{n}: explanation (soluzione commentata) mancante"));
        }
        let options = q.get("options").and_then(Value::as_array);
        let count = options.map_or(0, Vec::len);
        if !(2..=6).contains(&count) || !options.is_some_and(|o| o.iter().all(|x| x.as_str().is_some_and(|s| !s.trim().is_empty()))) {
            e.push(format!("quiz #{n}: options deve avere da 2 a 6 risposte non vuote"));
        }
        match q.get("answer").and_then(Value::as_u64) {
            Some(a) if (a as usize) < count => {}
            _ => e.push(format!("quiz #{n}: answer deve essere l'indice (da 0) di una delle options")),
        }
    }
}

fn validate_procedure(map: &Map<String, Value>, e: &mut Vec<String>) {
    let runbook_type = str_field(map, "runbook_type").unwrap_or("project");
    if let Some(id) = str_field(map, "id") {
        match runbook_type {
            "universal" if !is_library_id(id) => e.push(format!("id runbook universale non valido: {id} (atteso UNI-<DOMINIO>-<NNN>)")),
            "universal" => {}
            _ if !is_procedure_id(id) => e.push(format!("id procedura non valido: {id} (atteso RUN-<DOMINIO>-<NNN>)")),
            _ => {}
        }
    }
    enum_field(map, "runbook_type", crate::runbook::RUNBOOK_TYPES, false, e);
    enum_field(map, "approval", crate::runbook::APPROVALS, false, e);
    for key in ["owner", "reviewer", "derived_from"] {
        if map.get(key).is_some_and(|v| !v.as_str().is_some_and(|s| !s.trim().is_empty() && s.len() <= 200)) {
            e.push(format!("{key} deve essere un testo"));
        }
    }
    if runbook_type == "component" && str_list(map, "assets").is_none_or(|a| a.is_empty()) {
        e.push("un runbook di componente indica almeno un asset in assets".into());
    }
    match str_field(map, "approval") {
        Some("approved") if str_field(map, "reviewer").is_none() => e.push("approval approved richiede reviewer".into()),
        Some("validated") if !map.contains_key("last_tested") => e.push("approval validated richiede last_tested".into()),
        _ => {}
    }
    if let Some(tree) = map.get("decision_tree") {
        e.extend(crate::runbook::validate_tree(tree));
    }
    if str_field(map, "domain").is_none() {
        e.push("campo obbligatorio mancante: domain".into());
    }
    // Content version of the procedure (assets use `version` for software versions).
    if let Some(v) = map.get("version") {
        if !v.as_str().is_some_and(|v| crate::edit::parse_semver(v).is_some()) {
            e.push("version deve essere semver, es. 1.2.0".into());
        }
    }
    enum_field(map, "category", CATEGORIES, true, e);
    enum_field(map, "risk", RISKS, true, e);
    enum_field(map, "validation", VALIDATIONS, true, e);
    match str_list(map, "environments") {
        Some(envs) if !envs.is_empty() => {
            for env in envs.iter().filter(|v| !ENVIRONMENTS.contains(&v.as_str())) {
                e.push(format!("ambiente non valido: {env}"));
            }
        }
        _ => e.push("environments deve essere una lista non vuota".into()),
    }
    if str_field(map, "risk") == Some("destructive") && str_field(map, "rollback").is_none() {
        e.push("una procedura destructive richiede rollback".into());
    }
    if str_field(map, "validation") == Some("prod-verified") && !map.contains_key("verified_at") {
        e.push("validation prod-verified richiede verified_at".into());
    }
}

fn validate_asset(map: &Map<String, Value>, e: &mut Vec<String>) {
    enum_field(map, "asset_type", ASSET_TYPES, true, e);
    enum_field(map, "criticality", CRITICALITY, true, e);
    enum_field(map, "evidence", EVIDENCE, true, e);
    enum_field(map, "lifecycle", LIFECYCLE, false, e);
    enum_field(map, "exposure", EXPOSURE, false, e);
    if let Some(envs) = str_list(map, "environments") {
        for env in envs.iter().filter(|v| !ENVIRONMENTS.contains(&v.as_str())) {
            e.push(format!("ambiente non valido: {env}"));
        }
    }
    if str_field(map, "evidence") == Some("detected") && !map.contains_key("evidence_date") {
        e.push("evidence detected richiede evidence_date".into());
    }
    let id = str_field(map, "id").unwrap_or_default();
    if str_list(map, "depends_on").unwrap_or_default().iter().any(|d| d == id) {
        e.push("un asset non può dipendere da sé stesso".into());
    }
}

fn validate_risk(map: &Map<String, Value>, e: &mut Vec<String>) {
    if let Some(id) = str_field(map, "id") {
        if !is_risk_id(id) {
            e.push(format!("id rischio non valido: {id} (atteso RISK-<NNN>)"));
        }
    }
    for key in ["probability", "impact"] {
        if !map.get(key).and_then(Value::as_i64).is_some_and(|v| (1..=5).contains(&v)) {
            e.push(format!("{key} deve essere un intero da 1 a 5"));
        }
    }
    enum_field(map, "status", RISK_STATUS, true, e);
    if matches!(str_field(map, "status"), Some("mitigating")) && str_field(map, "mitigation").is_none() {
        e.push("un rischio in mitigazione richiede mitigation".into());
    }
}

fn validate_backlog(map: &Map<String, Value>, e: &mut Vec<String>) {
    numbered_id(map, "BL", e);
    enum_field(map, "item_type", BACKLOG_TYPES, true, e);
    enum_field(map, "status", BACKLOG_STATUS, true, e);
    enum_field(map, "horizon", HORIZONS, false, e);
    enum_field(map, "escalation", ESCALATIONS, false, e);
    for key in ["impact", "risk_reduction", "urgency", "effort"] {
        number_in(map, key, e, "un intero da 1 a 10", |v| v.fract() == 0.0 && (1.0..=10.0).contains(&v));
    }
    number_in(map, "rice_reach", e, "un numero ≥ 0", |v| v >= 0.0);
    number_in(map, "rice_impact", e, "0.25, 0.5, 1, 2 o 3", |v| [0.25, 0.5, 1.0, 2.0, 3.0].contains(&v));
    number_in(map, "rice_confidence", e, "50, 80 o 100", |v| [50.0, 80.0, 100.0].contains(&v));
    number_in(map, "rice_effort", e, "un numero > 0 (mesi persona)", |v| v > 0.0);
    for key in ["wsjf_value", "wsjf_time", "wsjf_risk", "wsjf_size"] {
        number_in(map, key, e, "un valore Fibonacci (1, 2, 3, 5, 8, 13, 20)", |v| [1.0, 2.0, 3.0, 5.0, 8.0, 13.0, 20.0].contains(&v));
    }
    if str_field(map, "status") == Some("done") && !map.contains_key("closed_at") {
        e.push("un item completato richiede closed_at".into());
    }
    if str_field(map, "escalation").is_some() && str_field(map, "escalation_note").is_none() {
        e.push("un'escalation richiede escalation_note (motivo e riferimento)".into());
    }
}

fn validate_raci(map: &Map<String, Value>, e: &mut Vec<String>) {
    numbered_id(map, "RACI", e);
    let Some(rows) = map.get("activities").and_then(Value::as_array).filter(|a| !a.is_empty()) else {
        e.push("activities deve essere una lista non vuota".into());
        return;
    };
    for (i, row) in rows.iter().enumerate() {
        let n = i + 1;
        let text = |k: &str| row.get(k).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty());
        if row.as_object().is_none_or(|o| o.values().any(|v| !v.is_string())) {
            e.push(format!("attività {n}: i campi devono essere testo"));
            continue;
        }
        if text("activity").is_none() {
            e.push(format!("attività {n}: manca la descrizione"));
        }
        if text("responsible").is_none() {
            e.push(format!("attività {n}: serve almeno un Responsible"));
        }
        match text("accountable") {
            None => e.push(format!("attività {n}: serve un Accountable")),
            Some(a) if a.contains([',', ';']) => e.push(format!("attività {n}: l'Accountable è uno solo")),
            _ => {}
        }
    }
}

fn validate_onboarding(map: &Map<String, Value>, e: &mut Vec<String>) {
    numbered_id(map, "ONB", e);
    if !map.contains_key("start_date") {
        e.push("campo obbligatorio mancante: start_date".into());
    }
    let Some(rows) = map.get("tasks").and_then(Value::as_array) else {
        e.push("tasks deve essere una lista".into());
        return;
    };
    for (i, row) in rows.iter().enumerate() {
        let n = i + 1;
        if !row.get("phase").and_then(Value::as_i64).is_some_and(|p| (1..=3).contains(&p)) {
            e.push(format!("attività {n}: phase deve essere 1, 2 o 3"));
        }
        if !row.get("task").and_then(Value::as_str).is_some_and(|t| !t.trim().is_empty()) {
            e.push(format!("attività {n}: manca la descrizione"));
        }
        if row.get("done").is_some_and(|d| !d.is_boolean()) {
            e.push(format!("attività {n}: done deve essere vero o falso"));
        }
        if row.get("deliverable").is_some_and(|d| !d.is_string()) {
            e.push(format!("attività {n}: deliverable deve essere testo"));
        }
    }
}

/// `<PREFIX>-<3+ digits>`, as for risks and ADRs.
pub(crate) fn numbered_id(map: &Map<String, Value>, prefix: &str, e: &mut Vec<String>) {
    if let Some(id) = str_field(map, "id") {
        let ok = id.strip_prefix(prefix).and_then(|r| r.strip_prefix('-')).is_some_and(|n| n.len() >= 3 && n.bytes().all(|c| c.is_ascii_digit()));
        if !ok {
            e.push(format!("id non valido: {id} (atteso {prefix}-<NNN>)"));
        }
    }
}

/// Optional numeric field checked by `ok`.
pub(crate) fn number_in(map: &Map<String, Value>, key: &str, e: &mut Vec<String>, expected: &str, ok: impl Fn(f64) -> bool) {
    if let Some(v) = map.get(key) {
        if !v.as_f64().is_some_and(|x| x.is_finite() && ok(x)) {
            e.push(format!("{key} deve essere {expected}"));
        }
    }
}

/// `RISK-<3+ digits>`.
pub fn is_risk_id(id: &str) -> bool {
    id.strip_prefix("RISK-").is_some_and(|n| n.len() >= 3 && n.chars().all(|c| c.is_ascii_digit()))
}

/// `RUN-<A-Z0-9>+-<3 digits>`; also guarantees a safe file name.
pub fn is_procedure_id(id: &str) -> bool {
    has_runbook_id("RUN", id)
}

/// Universal Runbook Library ids: `UNI-<DOMINIO>-<NNN>`.
pub fn is_library_id(id: &str) -> bool {
    has_runbook_id("UNI", id)
}

fn has_runbook_id(prefix: &str, id: &str) -> bool {
    let parts: Vec<&str> = id.split('-').collect();
    matches!(parts.as_slice(), [p, domain, num] if *p == prefix
        && !domain.is_empty()
            && domain.chars().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit())
            && num.len() == 3
            && num.chars().all(|c| c.is_ascii_digit()))
}

fn require_int(map: &Map<String, Value>, key: &str, e: &mut Vec<String>) {
    if map.get(key).and_then(Value::as_i64).is_none() {
        e.push(format!("{key} deve essere un intero"));
    }
}

pub(crate) fn enum_field(map: &Map<String, Value>, key: &str, allowed: &[&str], required: bool, e: &mut Vec<String>) {
    match str_field(map, key) {
        Some(v) if allowed.contains(&v) => {}
        Some(v) => e.push(format!("{key} non valido: {v} (ammessi: {})", allowed.join(", "))),
        None if required => e.push(format!("campo obbligatorio mancante: {key}")),
        None => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lesson_metadata_is_validated() {
        let lesson = |extra: &str| format!("---\nid: l-1\nkind: lesson\ntitle: T\ntrack: track-01\norder: 1\n{extra}---\n\nBody\n");
        assert!(parse("a.md", &lesson("")).is_ok(), "metadata is optional");
        let full = "skill_level: L3\ndiataxis: troubleshooting\nprerequisites: [l-0]\nobjectives: [Capire]\ncompatible_versions: [\"Kubernetes 1.21+\"]\nquiz:\n  - question: Q?\n    options: [A, B]\n    answer: 1\n    explanation: Perché B.\n";
        assert!(parse("a.md", &lesson(full)).is_ok());
        let err = |extra: &str| parse("a.md", &lesson(extra)).unwrap_err().join(" | ");
        assert!(err("skill_level: L5\n").contains("skill_level non valido"));
        assert!(err("diataxis: tutorials\n").contains("diataxis non valido"));
        assert!(err("prerequisites: [l-1]\n").contains("prerequisito di sé stessa"));
        assert!(err("objectives: [\"\"]\n").contains("objectives"));
        assert!(err("quiz:\n  - question: Q?\n    options: [A, B]\n    answer: 2\n    explanation: E\n").contains("answer"));
        assert!(err("quiz:\n  - question: Q?\n    options: [A]\n    answer: 0\n    explanation: E\n").contains("da 2 a 6"));
        assert!(err("quiz:\n  - question: Q?\n    options: [A, B]\n    answer: 0\n").contains("soluzione commentata"));
    }

    const PROC: &str = "---\nid: RUN-K8S-001\nkind: procedure\ntitle: T\ndomain: kubernetes\ncategory: triage\nrisk: read-only\nenvironments: [lab]\nvalidation: draft\n---\n\n## Body\n";

    #[test]
    fn parses_valid_procedure() {
        let d = parse("runbook/RUN-K8S-001.md", PROC).unwrap();
        assert_eq!(d.id, "RUN-K8S-001");
        assert_eq!(d.body, "## Body\n");
    }

    #[test]
    fn handles_crlf() {
        let d = parse("x.md", &PROC.replace('\n', "\r\n")).unwrap();
        assert_eq!(d.kind, "procedure");
    }

    #[test]
    fn destructive_needs_rollback() {
        let text = PROC.replace("risk: read-only", "risk: destructive");
        let errs = parse("x.md", &text).unwrap_err();
        assert!(errs.iter().any(|e| e.contains("rollback")), "{errs:?}");
    }

    #[test]
    fn prod_verified_needs_date() {
        let text = PROC.replace("validation: draft", "validation: prod-verified");
        assert!(parse("x.md", &text).unwrap_err().iter().any(|e| e.contains("verified_at")));
    }

    #[test]
    fn rejects_bad_ids_and_enums() {
        assert!(!is_procedure_id("RUN-k8s-001"));
        assert!(!is_procedure_id("RUN-K8S-01"));
        assert!(!is_procedure_id("RUN-../-001"));
        let text = PROC.replace("environments: [lab]", "environments: [moon]");
        assert!(parse("x.md", &text).is_err());
    }

    #[test]
    fn assets_and_risks() {
        let asset = "---\nid: asset-api\nkind: asset\ntitle: API\nasset_type: service\ncriticality: high\nevidence: declared\ndepends_on: [asset-db]\n---\n";
        let d = parse("a.md", asset).unwrap();
        assert_eq!(references(&d.meta), vec![("depends_on", "asset", "asset-db".to_string())]);
        assert!(parse("a.md", &asset.replace("[asset-db]", "[asset-api]")).is_err(), "self dependency");
        assert!(parse("a.md", &asset.replace("evidence: declared", "evidence: detected")).is_err(), "detected needs date");
        assert!(parse("a.md", &asset.replace("criticality: high", "criticality: huge")).is_err());

        let risk = "---\nid: RISK-001\nkind: risk\ntitle: R\nprobability: 4\nimpact: 5\nstatus: open\nassets: [asset-db]\n---\n";
        assert!(parse("r.md", risk).is_ok());
        assert!(parse("r.md", &risk.replace("impact: 5", "impact: 6")).is_err());
        assert!(parse("r.md", &risk.replace("RISK-001", "RISK-1")).is_err());
        assert!(parse("r.md", &risk.replace("status: open", "status: mitigating")).is_err());

        let kinds = |id: &str| (id == "asset-db").then(|| "asset".to_string());
        assert!(check_references(&d.meta, kinds).is_empty());
        let errs = check_references(&d.meta, |_| Some("term".into()));
        assert!(errs[0].contains("non un asset"), "{errs:?}");
        assert!(check_references(&d.meta, |_| None)[0].contains("non esiste"));
    }

    #[test]
    fn governance_kinds() {
        let item = "---\nid: BL-001\nkind: backlog_item\ntitle: B\nitem_type: tech-debt\nstatus: ready\nhorizon: now\nimpact: 8\nrisk_reduction: 9\nurgency: 7\neffort: 4\nrice_reach: 1200\nrice_impact: 0.5\nrice_confidence: 80\nrice_effort: 1.5\nwsjf_value: 8\nwsjf_time: 5\nwsjf_risk: 13\nwsjf_size: 3\nassets: [asset-db]\nrisks: [RISK-001]\ndecisions: [ADR-001]\n---\n";
        let d = parse("b.md", item).unwrap();
        assert_eq!(references(&d.meta).len(), 3);
        for (from, to) in [("impact: 8", "impact: 11"), ("urgency: 7", "urgency: 2.5"), ("rice_impact: 0.5", "rice_impact: 4"), ("rice_confidence: 80", "rice_confidence: 70"),
                           ("rice_effort: 1.5", "rice_effort: 0"), ("wsjf_size: 3", "wsjf_size: 4"), ("BL-001", "BL-1"), ("status: ready", "status: done"),
                           ("horizon: now", "horizon: someday"), ("horizon: now", "escalation: incident")] {
            assert!(parse("b.md", &item.replace(from, to)).is_err(), "{to}");
        }
        assert!(parse("b.md", &item.replace("status: ready", "status: done\nclosed_at: 2026-12-14")).is_ok());
        assert!(parse("b.md", &item.replace("horizon: now", "escalation: regulatory\nescalation_note: NIS2 art. 21")).is_ok());

        let raci = "---\nid: RACI-001\nkind: raci\ntitle: R\nactivities:\n  - { activity: Rilascio, responsible: Dev, accountable: PO, consulted: SRE, informed: Support }\n---\n";
        assert!(parse("r.md", raci).is_ok());
        assert!(parse("r.md", &raci.replace("accountable: PO", "accountable: PO, CTO")).is_err());
        assert!(parse("r.md", &raci.replace("responsible: Dev", "responsible: ''")).is_err());
        assert!(parse("r.md", &raci.replace("  - { activity: Rilascio, responsible: Dev, accountable: PO, consulted: SRE, informed: Support }\n", "")).is_err());

        let plan = "---\nid: ONB-001\nkind: onboarding\ntitle: P\nstart_date: 2027-01-11\ntasks:\n  - { phase: 1, task: Censimento, deliverable: Inventario, done: false }\n---\n";
        assert!(parse("o.md", plan).is_ok());
        assert!(parse("o.md", &plan.replace("phase: 1", "phase: 4")).is_err());
        assert!(parse("o.md", &plan.replace("done: false", "done: maybe")).is_err());
        assert!(parse("o.md", &plan.replace("start_date: 2027-01-11\n", "")).is_err());
    }

    #[test]
    fn missing_frontmatter() {
        assert!(parse("x.md", "# no frontmatter").is_err());
        assert!(parse("x.md", "---\nid: a\n").is_err());
    }

    #[test]
    fn render_roundtrip() {
        let d = parse("x.md", PROC).unwrap();
        let again = parse("x.md", &render(&d.meta, &d.body)).unwrap();
        assert_eq!(again.meta, d.meta);
        assert_eq!(again.body.trim(), d.body.trim());
    }
}
