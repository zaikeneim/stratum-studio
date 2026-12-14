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

pub const KINDS: &[&str] = &["track", "lesson", "term", "procedure"];
pub const RISKS: &[&str] = &["read-only", "write", "destructive"];
pub const ENVIRONMENTS: &[&str] = &["lab", "dev", "staging", "prod"];
pub const VALIDATIONS: &[&str] = &["draft", "doc-verified", "lab-tested", "prod-verified"];
pub const CATEGORIES: &[&str] = &["triage", "diagnosis", "remediation", "backup", "dr", "checklist"];
pub const LEVELS: &[&str] = &["base", "intermedio", "avanzato"];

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

fn str_field<'a>(map: &'a Map<String, Value>, key: &str) -> Option<&'a str> {
    map.get(key).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty())
}

/// `None` if missing; `Some(vec)` only if every element is a string.
fn str_list(map: &Map<String, Value>, key: &str) -> Option<Vec<String>> {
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
    for key in ["tags", "tech", "links", "aliases", "prerequisites"] {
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
    if let Some(v) = map.get("verified_at") {
        if !v.as_str().is_some_and(crate::edit::is_date) {
            e.push("verified_at deve essere una data YYYY-MM-DD".into());
        }
    }
    if let Some(v) = map.get("version") {
        if !v.as_str().is_some_and(|v| crate::edit::parse_semver(v).is_some()) {
            e.push("version deve essere semver, es. 1.2.0".into());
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
        }
        "term" => {}
        "procedure" => validate_procedure(map, &mut e),
        other => e.push(format!("kind sconosciuto: {other} (ammessi: {})", KINDS.join(", "))),
    }
    e
}

fn validate_procedure(map: &Map<String, Value>, e: &mut Vec<String>) {
    if let Some(id) = str_field(map, "id") {
        if !is_procedure_id(id) {
            e.push(format!("id procedura non valido: {id} (atteso RUN-<DOMINIO>-<NNN>)"));
        }
    }
    if str_field(map, "domain").is_none() {
        e.push("campo obbligatorio mancante: domain".into());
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

/// `RUN-<A-Z0-9>+-<3 digits>`; also guarantees a safe file name.
pub fn is_procedure_id(id: &str) -> bool {
    let parts: Vec<&str> = id.split('-').collect();
    matches!(parts.as_slice(), ["RUN", domain, num]
        if !domain.is_empty()
            && domain.chars().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit())
            && num.len() == 3
            && num.chars().all(|c| c.is_ascii_digit()))
}

fn require_int(map: &Map<String, Value>, key: &str, e: &mut Vec<String>) {
    if map.get(key).and_then(Value::as_i64).is_none() {
        e.push(format!("{key} deve essere un intero"));
    }
}

fn enum_field(map: &Map<String, Value>, key: &str, allowed: &[&str], required: bool, e: &mut Vec<String>) {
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
