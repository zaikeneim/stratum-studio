//! Procedure import from YAML/JSON (SPEC §5). Never overwrites files.

use crate::doc;
use crate::workspace::io_err;
use serde::Serialize;
use serde_json::Value;
use std::collections::HashSet;
use std::fs;
use std::path::Path;

#[derive(Debug, Default, Serialize)]
pub struct Report {
    pub imported: Vec<String>,
    /// Already present in the workspace or earlier in the same file.
    pub skipped: Vec<String>,
    pub invalid: Vec<InvalidEntry>,
}

#[derive(Debug, Serialize)]
pub struct InvalidEntry {
    /// Procedure id, or `#<position>` when the entry has none.
    pub entry: String,
    pub errors: Vec<String>,
}

/// Keys dropped from imported metadata (SPEC §7).
const SECRET_MARKERS: &[&str] = &["password", "passwd", "token", "secret", "apikey", "api_key", "private_key", "credential"];

pub fn import_procedures(root: &Path, source: &Path, existing_ids: &HashSet<String>) -> Result<Report, String> {
    let ext = source.extension().and_then(|e| e.to_str()).unwrap_or_default().to_ascii_lowercase();
    let text = fs::read_to_string(source).map_err(io_err)?;
    let data: Value = match ext.as_str() {
        "yaml" | "yml" => serde_norway::from_str(&text).map_err(|e| format!("YAML non valido: {e}"))?,
        "json" => serde_json::from_str(&text).map_err(|e| format!("JSON non valido: {e}"))?,
        _ => return Err("formato non supportato: usa .yaml, .yml o .json".into()),
    };
    let entries = match data {
        Value::Array(a) => a,
        Value::Object(mut o) => match o.remove("procedures") {
            Some(Value::Array(a)) => a,
            _ => return Err("atteso un elenco 'procedures: [...]'".into()),
        },
        _ => return Err("atteso un elenco di procedure".into()),
    };

    let dir = root.join("runbook");
    fs::create_dir_all(&dir).map_err(io_err)?;
    let mut report = Report::default();
    let mut seen = existing_ids.clone();

    for (i, entry) in entries.into_iter().enumerate() {
        let label = entry["id"].as_str().map(String::from).unwrap_or_else(|| format!("#{}", i + 1));
        let Value::Object(mut meta) = entry else {
            report.invalid.push(InvalidEntry { entry: label, errors: vec!["la voce deve essere una mappa".into()] });
            continue;
        };
        let body = match meta.remove("body") {
            Some(Value::String(s)) => s,
            None => String::new(),
            Some(_) => {
                report.invalid.push(InvalidEntry { entry: label, errors: vec!["body deve essere testo Markdown".into()] });
                continue;
            }
        };
        meta.entry("kind").or_insert_with(|| "procedure".into());
        let meta = sanitize(Value::Object(meta));

        let d = match doc::from_meta("", meta, body) {
            Ok(d) if d.kind != "procedure" => {
                report.invalid.push(InvalidEntry { entry: label, errors: vec![format!("kind deve essere procedure, non {}", d.kind)] });
                continue;
            }
            Ok(d) => d,
            Err(errors) => {
                report.invalid.push(InvalidEntry { entry: label, errors });
                continue;
            }
        };
        let path = dir.join(format!("{}.md", d.id)); // id format already checked: safe file name
        if !seen.insert(d.id.clone()) || path.exists() {
            report.skipped.push(d.id);
            continue;
        }
        fs::write(&path, doc::render(&d.meta, &d.body)).map_err(io_err)?;
        report.imported.push(d.id);
    }
    Ok(report)
}

fn sanitize(v: Value) -> Value {
    match v {
        Value::Object(map) => Value::Object(
            map.into_iter()
                .filter(|(k, _)| {
                    let k = k.to_ascii_lowercase();
                    !SECRET_MARKERS.iter().any(|m| k.contains(m))
                })
                .map(|(k, v)| (k, sanitize(v)))
                .collect(),
        ),
        Value::Array(a) => Value::Array(a.into_iter().map(sanitize).collect()),
        other => other,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SRC: &str = r#"
procedures:
  - id: RUN-K8S-100
    title: Nuova
    domain: kubernetes
    category: triage
    risk: read-only
    environments: [lab]
    validation: draft
    api_token: hunter2
    body: |
      ## Passi
      kubectl get pods
  - id: RUN-K8S-001
    title: Già presente
    domain: kubernetes
    category: triage
    risk: read-only
    environments: [lab]
    validation: draft
  - id: RUN-K8S-101
    title: Distruttiva senza rollback
    domain: kubernetes
    category: remediation
    risk: destructive
    environments: [prod]
    validation: draft
  - title: Senza id
"#;

    #[test]
    fn imports_valid_skips_existing_reports_invalid() {
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("in.yaml");
        fs::write(&src, SRC).unwrap();
        let existing: HashSet<String> = ["RUN-K8S-001".to_string()].into();

        let r = import_procedures(dir.path(), &src, &existing).unwrap();
        assert_eq!(r.imported, vec!["RUN-K8S-100"]);
        assert_eq!(r.skipped, vec!["RUN-K8S-001"]);
        assert_eq!(r.invalid.len(), 2);
        assert_eq!(r.invalid[1].entry, "#4");

        let written = fs::read_to_string(dir.path().join("runbook/RUN-K8S-100.md")).unwrap();
        assert!(!written.contains("hunter2"));
        let d = doc::parse("x.md", &written).unwrap();
        assert!(d.body.contains("kubectl get pods"));

        // Second run: same file is not overwritten.
        let again = import_procedures(dir.path(), &src, &existing).unwrap();
        assert!(again.imported.is_empty());
        assert!(again.skipped.contains(&"RUN-K8S-100".to_string()));
    }

    #[test]
    fn shipped_sample_file_imports_as_documented() {
        let dir = tempfile::tempdir().unwrap();
        let sample = Path::new(env!("CARGO_MANIFEST_DIR")).join("../examples/procedures.sample.yaml");
        let r = import_procedures(dir.path(), &sample, &HashSet::new()).unwrap();
        assert_eq!(r.imported, vec!["RUN-K8S-031", "RUN-K8S-032"]);
        assert_eq!(r.invalid.len(), 1);
        assert_eq!(r.invalid[0].entry, "RUN-K8S-033");
    }

    #[test]
    fn rejects_other_formats() {
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("x.tfstate");
        fs::write(&src, "{}").unwrap();
        assert!(import_procedures(dir.path(), &src, &HashSet::new()).is_err());
    }
}
