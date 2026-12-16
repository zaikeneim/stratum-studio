//! Document import from YAML, JSON or CSV (SPEC §5, §5.3) and inventory
//! export to CSV. Import never overwrites files, strips secret-looking keys,
//! and checks references against the workspace plus the imported batch.

use crate::doc::{self, Doc};
use crate::edit;
use crate::workspace::io_err;
use serde::Serialize;
use serde_json::{Map, Value};
use std::collections::{HashMap, HashSet};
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
    /// Document id, or `#<position>` when the entry has none.
    pub entry: String,
    pub errors: Vec<String>,
}

/// Keys dropped from imported metadata (SPEC §7).
use crate::secrets::MARKERS as SECRET_MARKERS;

/// CSV cells holding lists use `;` between items.
const LIST_FIELDS: &[&str] = &["tags", "tech", "links", "aliases", "prerequisites", "environments", "depends_on", "assets"];
const INT_FIELDS: &[&str] = &["probability", "impact", "order"];

/// Columns of the inventory CSV, in order. `body` holds the description.
pub const ASSET_COLUMNS: &[&str] = &[
    "id", "title", "asset_type", "criticality", "lifecycle", "evidence", "evidence_date", "owner_team",
    "technical_contact", "functional_contact", "environments", "depends_on", "version", "end_of_support",
    "cluster", "namespace", "aws_account", "region", "repository", "pipeline", "helm_chart", "exposure", "auth",
    "sla", "slo", "backup_frequency", "backup_retention", "rpo", "rto", "last_restore_test", "quality_gate",
    "coverage", "tags", "tech", "links", "body",
];

/// `existing` maps every id in the workspace to its kind.
pub fn import_documents(root: &Path, source: &Path, kind: &str, existing: &HashMap<String, String>) -> Result<Report, String> {
    if !["procedure", "term", "asset", "risk"].contains(&kind) {
        return Err(format!("import non supportato per kind {kind}"));
    }
    let dir = edit::folder(kind).ok_or_else(|| format!("import non supportato per kind {kind}"))?;
    let entries = read_entries(source)?;
    let mut report = Report::default();
    let mut seen: HashSet<String> = existing.keys().cloned().collect();
    let mut candidates: Vec<Doc> = Vec::new();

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
        meta.entry("kind").or_insert_with(|| kind.into());
        let id = meta.get("id").and_then(Value::as_str).unwrap_or_default().to_string();
        let path = format!("{dir}/{id}.md");
        match doc::from_meta(&path, sanitize(Value::Object(meta)), body) {
            Ok(d) if d.kind != kind => {
                report.invalid.push(InvalidEntry { entry: label, errors: vec![format!("kind deve essere {kind}, non {}", d.kind)] })
            }
            Ok(d) if !edit::safe_id(&d.id) => {
                report.invalid.push(InvalidEntry { entry: label, errors: vec!["l'id può contenere solo lettere, cifre e '-'".into()] })
            }
            Ok(d) if !seen.insert(d.id.clone()) || root.join(&d.path).exists() => report.skipped.push(d.id),
            Ok(d) => candidates.push(d),
            Err(errors) => report.invalid.push(InvalidEntry { entry: label, errors }),
        }
    }

    // References may point to the workspace or to other entries of this batch.
    // Dropping an entry can break others: repeat until stable, like the workspace.
    loop {
        let mut kinds = existing.clone();
        kinds.extend(candidates.iter().map(|d| (d.id.clone(), d.kind.clone())));
        let before = candidates.len();
        candidates.retain(|d| {
            let errors = doc::check_references(&d.meta, |id| kinds.get(id).cloned());
            if errors.is_empty() {
                return true;
            }
            report.invalid.push(InvalidEntry { entry: d.id.clone(), errors });
            false
        });
        if candidates.len() == before {
            break;
        }
    }

    fs::create_dir_all(root.join(dir)).map_err(io_err)?;
    for d in candidates {
        fs::write(root.join(&d.path), doc::render(&d.meta, &d.body)).map_err(io_err)?;
        report.imported.push(d.id);
    }
    Ok(report)
}

fn read_entries(source: &Path) -> Result<Vec<Value>, String> {
    let ext = source.extension().and_then(|e| e.to_str()).unwrap_or_default().to_ascii_lowercase();
    match ext.as_str() {
        "docx" => {
            let bytes = fs::read(source).map_err(io_err)?;
            return crate::import_docs::parse_docx(&bytes);
        }
        "pdf" => {
            let bytes = fs::read(source).map_err(io_err)?;
            return crate::import_docs::parse_pdf(&bytes);
        }
        "md" | "markdown" => {
            let text = fs::read_to_string(source).map_err(io_err)?;
            return crate::import_docs::parse_structured_text(&text);
        }
        _ => {}
    }
    let text = fs::read_to_string(source).map_err(io_err)?;
    let data: Value = match ext.as_str() {
        "yaml" | "yml" => serde_norway::from_str(&text).map_err(|e| format!("YAML non valido: {e}"))?,
        "json" => serde_json::from_str(&text).map_err(|e| format!("JSON non valido: {e}"))?,
        "csv" => return read_csv(&text),
        _ => return Err("formato non supportato: usa .md, .docx, .pdf, .yaml, .yml, .json o .csv".into()),
    };
    match data {
        Value::Array(a) => Ok(a),
        Value::Object(mut o) => ["procedures", "assets", "risks", "terms", "documents"]
            .iter()
            .find_map(|k| match o.remove(*k) {
                Some(Value::Array(a)) => Some(a),
                _ => None,
            })
            .ok_or_else(|| "atteso un elenco, es. 'procedures: [...]' o 'assets: [...]'".into()),
        _ => Err("atteso un elenco di documenti".into()),
    }
}

fn read_csv(text: &str) -> Result<Vec<Value>, String> {
    let mut reader = csv::ReaderBuilder::new().flexible(false).from_reader(text.as_bytes());
    let headers: Vec<String> = reader.headers().map_err(|e| format!("CSV non valido: {e}"))?.iter().map(|h| h.trim().to_string()).collect();
    let mut out = Vec::new();
    for (i, row) in reader.records().enumerate() {
        let row = row.map_err(|e| format!("CSV non valido alla riga {}: {e}", i + 2))?;
        let mut map = Map::new();
        for (key, cell) in headers.iter().zip(row.iter()) {
            let cell = cell.trim();
            if cell.is_empty() {
                continue;
            }
            let value = if LIST_FIELDS.contains(&key.as_str()) {
                Value::Array(cell.split(';').map(str::trim).filter(|s| !s.is_empty()).map(|s| Value::String(s.into())).collect())
            } else if INT_FIELDS.contains(&key.as_str()) {
                cell.parse::<i64>().map(Value::from).unwrap_or_else(|_| Value::String(cell.into()))
            } else {
                Value::String(cell.into())
            };
            map.insert(key.clone(), value);
        }
        out.push(Value::Object(map));
    }
    Ok(out)
}

/// Inventory as CSV with [`ASSET_COLUMNS`]; lists joined with `;`.
pub fn assets_csv(assets: &[Doc]) -> Result<String, String> {
    let mut w = csv::Writer::from_writer(Vec::new());
    w.write_record(ASSET_COLUMNS).map_err(|e| e.to_string())?;
    for a in assets {
        let row: Vec<String> = ASSET_COLUMNS
            .iter()
            .map(|col| match *col {
                "body" => a.body.trim().to_string(),
                _ => match &a.meta[*col] {
                    Value::String(s) => s.clone(),
                    Value::Array(items) => items.iter().filter_map(Value::as_str).collect::<Vec<_>>().join(";"),
                    Value::Null => String::new(),
                    other => other.to_string(),
                },
            })
            .collect();
        w.write_record(&row).map_err(|e| e.to_string())?;
    }
    String::from_utf8(w.into_inner().map_err(|e| e.to_string())?).map_err(|e| e.to_string())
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

    fn existing(ids: &[(&str, &str)]) -> HashMap<String, String> {
        ids.iter().map(|(i, k)| (i.to_string(), k.to_string())).collect()
    }

    #[test]
    fn imports_valid_skips_existing_reports_invalid() {
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("in.yaml");
        fs::write(&src, SRC).unwrap();
        let ex = existing(&[("RUN-K8S-001", "procedure")]);

        let r = import_documents(dir.path(), &src, "procedure", &ex).unwrap();
        assert_eq!(r.imported, vec!["RUN-K8S-100"]);
        assert_eq!(r.skipped, vec!["RUN-K8S-001"]);
        assert_eq!(r.invalid.len(), 2);
        assert_eq!(r.invalid[1].entry, "#4");

        let written = fs::read_to_string(dir.path().join("runbook/RUN-K8S-100.md")).unwrap();
        assert!(!written.contains("hunter2"));
        let d = doc::parse("x.md", &written).unwrap();
        assert!(d.body.contains("kubectl get pods"));

        // Second run: same file is not overwritten.
        let again = import_documents(dir.path(), &src, "procedure", &ex).unwrap();
        assert!(again.imported.is_empty());
        assert!(again.skipped.contains(&"RUN-K8S-100".to_string()));
    }

    #[test]
    fn shipped_sample_files_import_as_documented() {
        let dir = tempfile::tempdir().unwrap();
        let examples = Path::new(env!("CARGO_MANIFEST_DIR")).join("../examples");
        let r = import_documents(dir.path(), &examples.join("procedures.sample.yaml"), "procedure", &HashMap::new()).unwrap();
        assert_eq!(r.imported, vec!["RUN-K8S-031", "RUN-K8S-032"]);
        assert_eq!(r.invalid.len(), 1);
        assert_eq!(r.invalid[0].entry, "RUN-K8S-033");

        let r = import_documents(dir.path(), &examples.join("inventory.sample.csv"), "asset", &HashMap::new()).unwrap();
        assert!(r.invalid.is_empty(), "{:?}", r.invalid);
        assert!(r.imported.len() >= 10);
        let mut ex: HashMap<String, String> = r.imported.iter().map(|i| (i.clone(), "asset".to_string())).collect();
        ex.insert("x".into(), "asset".into());
        let r = import_documents(dir.path(), &examples.join("risks.sample.yaml"), "risk", &ex).unwrap();
        assert!(r.invalid.is_empty(), "{:?}", r.invalid);
        assert!(!r.imported.is_empty());
    }

    #[test]
    fn csv_lists_ints_and_batch_references() {
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("a.csv");
        fs::write(
            &src,
            "id,title,asset_type,criticality,evidence,depends_on,environments,db_password\n\
             asset-api,API,service,high,declared,asset-db; asset-mq,prod;staging,s3cret\n\
             asset-db,DB,database,critical,declared,,prod,\n\
             asset-mq,MQ,queue,high,declared,asset-ghost,prod,\n\
             asset-web,Web,service,medium,declared,asset-api,prod,\n",
        )
        .unwrap();
        let r = import_documents(dir.path(), &src, "asset", &HashMap::new()).unwrap();
        // asset-mq points to a missing asset; asset-api depends on it; asset-web on asset-api.
        assert_eq!(r.imported, vec!["asset-db"]);
        assert_eq!(r.invalid.len(), 3, "{:?}", r.invalid);
        let db = fs::read_to_string(dir.path().join("inventory/asset-db.md")).unwrap();
        assert!(!db.contains("password"));
        assert!(db.contains("environments:\n- prod"), "{db}");
    }

    #[test]
    fn assets_csv_round_trips() {
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("a.csv");
        fs::write(&src, "id,title,asset_type,criticality,evidence,depends_on,body\nasset-db,DB,database,critical,declared,,\"Primario, con \"\"virgolette\"\"\"\nasset-api,API,service,high,declared,asset-db,\n").unwrap();
        import_documents(dir.path(), &src, "asset", &HashMap::new()).unwrap();
        let docs: Vec<Doc> = ["asset-api", "asset-db"]
            .iter()
            .map(|id| doc::parse("x", &fs::read_to_string(dir.path().join(format!("inventory/{id}.md"))).unwrap()).unwrap())
            .collect();
        let csv = assets_csv(&docs).unwrap();
        let other = tempfile::tempdir().unwrap();
        let out = other.path().join("out.csv");
        fs::write(&out, &csv).unwrap();
        let r = import_documents(other.path(), &out, "asset", &HashMap::new()).unwrap();
        assert_eq!(r.imported.len(), 2, "{:?}", r.invalid);
        let again = doc::parse("x", &fs::read_to_string(other.path().join("inventory/asset-db.md")).unwrap()).unwrap();
        assert_eq!(again.meta, docs[1].meta);
        assert_eq!(again.body, docs[1].body);
    }

    #[test]
    fn rejects_other_formats() {
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("x.tfstate");
        fs::write(&src, "{}").unwrap();
        assert!(import_documents(dir.path(), &src, "procedure", &HashMap::new()).is_err());
        assert!(import_documents(dir.path(), &src, "lesson", &HashMap::new()).is_err());
    }
}
