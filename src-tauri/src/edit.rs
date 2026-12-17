//! Creating and editing documents (SPEC §4.6). Every save is validated,
//! refuses to overwrite a file changed on disk since it was loaded, and
//! is written atomically.

use crate::doc::{self, Doc};
use crate::index::Index;
use crate::workspace::io_err;
use serde::Deserialize;
use serde_json::{json, Value};
use std::fs;
use std::path::Path;

#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Bump {
    Patch,
    Minor,
    Major,
}

#[derive(Debug, Deserialize)]
pub struct SaveRequest {
    /// Id of the document being edited; `None` creates a new one.
    pub original_id: Option<String>,
    /// `revision` of the document as loaded; required when editing.
    pub base_revision: Option<String>,
    pub meta: Value,
    pub body: String,
    /// Procedures only: how to bump `version` when editing.
    pub bump: Option<Bump>,
    /// Procedures only: change note recorded in `history`.
    pub note: Option<String>,
    /// Local date, YYYY-MM-DD (the frontend knows the user's time zone).
    pub today: String,
}

/// Folder for newly created documents of a kind.
pub fn folder(kind: &str) -> Option<&'static str> {
    match kind {
        "procedure" => Some("runbook"),
        "term" => Some("glossary"),
        "asset" => Some("inventory"),
        "risk" => Some("risks"),
        "architecture" => Some("architecture"),
        "adr" => Some("decisions"),
        "backlog_item" => Some("backlog"),
        "raci" => Some("raci"),
        "onboarding" => Some("onboarding"),
        "backup_strategy" => Some("backup"),
        "backup_report" => Some("backup-reports"),
        "validation_report" => Some("validation-reports"),
        "migration_plan" => Some("migrations"),
        "slo" => Some("observability"),
        "readiness_review" => Some("readiness"),
        _ => None,
    }
}

/// Ids of new documents become file names: keep them portable.
pub fn safe_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 100 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

pub fn is_date(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 10
        && b[4] == b'-'
        && b[7] == b'-'
        && b.iter().enumerate().all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit())
}

pub fn parse_semver(v: &str) -> Option<(u64, u64, u64)> {
    let mut it = v.split('.').map(|p| p.parse::<u64>().ok());
    let r = (it.next()??, it.next()??, it.next()??);
    it.next().is_none().then_some(r)
}

pub fn bump_version(current: Option<&str>, bump: Bump) -> String {
    let (ma, mi, pa) = current.and_then(parse_semver).unwrap_or((0, 1, 0));
    match bump {
        Bump::Major => format!("{}.0.0", ma + 1),
        Bump::Minor => format!("{ma}.{}.0", mi + 1),
        Bump::Patch => format!("{ma}.{mi}.{}", pa + 1),
    }
}

/// Sets `version` and appends to `history` (procedures only).
fn apply_versioning(meta: &mut Value, previous: Option<&Value>, bump: Option<Bump>, note: Option<&str>, today: &str) {
    let note = note.map(str::trim).filter(|n| !n.is_empty());
    let (version, history, default_note) = match previous {
        None => ("0.1.0".to_string(), Vec::new(), "Prima stesura"),
        Some(prev) => (
            bump_version(prev["version"].as_str(), bump.unwrap_or(Bump::Patch)),
            prev["history"].as_array().cloned().unwrap_or_default(),
            "Modifica",
        ),
    };
    let mut history = history;
    history.push(json!({ "version": version, "date": today, "note": note.unwrap_or(default_note) }));
    meta["version"] = json!(version);
    meta["history"] = Value::Array(history);
}

/// Saves on behalf of the user: on top of [`store`], refuses changes to frozen history.
pub fn save(root: &Path, index: &Index, req: SaveRequest) -> Result<Doc, Vec<String>> {
    let previous = match req.original_id.as_deref() {
        Some(id) => index.get(id).map_err(|e| vec![e])?.map(|d| d.meta),
        None => None,
    };
    let generated = |k: &Value| k == "backup_report" || k == "validation_report";
    if generated(&req.meta["kind"]) || previous.as_ref().is_some_and(|p| generated(&p["kind"])) {
        return Err(vec!["i report di validazione sono generati dal laboratorio e non si modificano".into()]);
    }
    let errors = crate::architecture::guard_user_save(previous.as_ref(), &req.meta);
    if !errors.is_empty() {
        return Err(errors);
    }
    store(root, index, req)
}

/// Validates and writes a document. Used directly only by Stratum's own versioning operations.
pub fn store(root: &Path, index: &Index, mut req: SaveRequest) -> Result<Doc, Vec<String>> {
    let fail = |m: String| vec![m];
    if !is_date(&req.today) {
        return Err(fail(format!("data non valida: {}", req.today)));
    }
    let Value::Object(_) = req.meta else { return Err(fail("meta deve essere una mappa".into())) };
    let id = req.meta["id"].as_str().unwrap_or_default().trim().to_string();
    let kind = req.meta["kind"].as_str().unwrap_or_default().to_string();

    let (path, previous) = match req.original_id.as_deref() {
        Some(original) => {
            let existing = index.get(original).map_err(fail)?.ok_or_else(|| fail(format!("documento non trovato: {original}")))?;
            if id != original {
                return Err(fail("l'id di un documento esistente non si può cambiare".into()));
            }
            if existing.kind != kind {
                return Err(fail("il kind di un documento esistente non si può cambiare".into()));
            }
            if crate::knowledge::is_bundled(&existing.path) {
                // Adapting bundled content: the copy goes to the workspace and replaces it there.
                let dir = folder(&kind).ok_or_else(|| fail(format!("i contenuti integrati di tipo {kind} non si modificano")))?;
                if req.base_revision.as_deref() != Some(existing.revision.as_str()) {
                    return Err(fail("il contenuto è cambiato dopo l'apertura: riaprilo prima di salvare".into()));
                }
                let path = format!("{dir}/{id}.md");
                if root.join(&path).exists() {
                    return Err(fail(format!("esiste già il file {path}: riapri il workspace")));
                }
                (path, Some(existing.meta))
            } else {
                let current = fs::read_to_string(root.join(&existing.path)).map_err(|e| fail(io_err(e)))?;
                if req.base_revision.as_deref() != Some(doc::revision(&current).as_str()) {
                    return Err(fail("il file è stato modificato fuori da Stratum dopo l'apertura: riapri il workspace prima di salvare".into()));
                }
                (existing.path.clone(), Some(existing.meta))
            }
        }
        None => {
            let dir = folder(&kind).ok_or_else(|| fail(format!("creazione non supportata per kind {kind}")))?;
            if !safe_id(&id) {
                return Err(fail("l'id può contenere solo lettere, cifre e '-'".into()));
            }
            let path = format!("{dir}/{id}.md");
            if index.get(&id).map_err(fail)?.is_some() || root.join(&path).exists() {
                return Err(fail(format!("esiste già un documento con id {id}")));
            }
            (path, None)
        }
    };

    // Completion date for the period report, unless the user wrote one.
    if kind == "backlog_item" && req.meta["status"] == "done" && req.meta.get("closed_at").is_none() {
        req.meta["closed_at"] = json!(req.today);
    }
    if kind == "procedure" {
        apply_versioning(&mut req.meta, previous.as_ref(), req.bump, req.note.as_deref(), &req.today);
    }
    let mut d = doc::from_meta(&path, req.meta, req.body)?;
    let mut ref_errors = doc::check_references(&d.meta, |id| index.get(id).ok().flatten().map(|d| d.kind));
    ref_errors.extend(crate::architecture::check_baseline(&d.meta, |id| index.get(id).ok().flatten().map(|d| d.meta)));
    if !ref_errors.is_empty() {
        return Err(ref_errors);
    }
    let text = doc::render(&d.meta, &d.body);
    write_atomic(&root.join(&path), &text).map_err(fail)?;
    d.revision = doc::revision(&text);
    index.upsert(&d).map_err(fail)?;
    Ok(d)
}

/// Writes through a temporary sibling and a rename, so a crash never leaves half a file.
pub fn write_atomic(path: &Path, text: &str) -> Result<(), String> {
    let dir = path.parent().expect("document path has a parent");
    fs::create_dir_all(dir).map_err(io_err)?;
    // One temporary name per write: two writers of the same file never share it.
    static SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let mut tmp_name = path.file_name().expect("file path").to_os_string();
    tmp_name.push(format!(".{}-{}.stratum-tmp", std::process::id(), SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed)));
    let tmp = dir.join(tmp_name);
    fs::write(&tmp, text).map_err(io_err)?;
    fs::rename(&tmp, path).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        io_err(e)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::workspace::{self, WorkspaceKind};

    fn ws() -> (tempfile::TempDir, std::path::PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("ws");
        workspace::create(&root, "T", WorkspaceKind::Personal, false).unwrap();
        (dir, root)
    }

    fn proc_meta(id: &str) -> Value {
        json!({ "id": id, "kind": "procedure", "title": "T", "domain": "kubernetes", "category": "triage",
                "risk": "read-only", "environments": ["lab"], "validation": "draft", "custom": "kept" })
    }

    fn req(original: Option<&str>, rev: Option<String>, meta: Value) -> SaveRequest {
        SaveRequest { original_id: original.map(String::from), base_revision: rev, meta, body: "## Passi\n".into(),
                      bump: Some(Bump::Minor), note: Some("Aggiunto passo".into()), today: "2026-12-14".into() }
    }

    #[test]
    fn done_backlog_items_get_a_closing_date() {
        let (_d, root) = ws();
        let idx = workspace::open(&root).unwrap().index;
        let meta = json!({ "id": "BL-001", "kind": "backlog_item", "title": "B", "item_type": "ops", "status": "done" });
        let mut r = req(None, None, meta);
        r.bump = None;
        let d = save(&root, &idx, r).unwrap();
        assert_eq!(d.meta["closed_at"], "2026-12-14");
        assert!(root.join("backlog/BL-001.md").exists());
    }

    #[test]
    fn create_then_edit_bumps_version_and_keeps_history() {
        let (_d, root) = ws();
        let idx = workspace::open(&root).unwrap().index;
        let created = save(&root, &idx, req(None, None, proc_meta("RUN-K8S-001"))).unwrap();
        assert_eq!(created.meta["version"], "0.1.0");
        assert_eq!(created.meta["history"][0]["note"], "Aggiunto passo", "the user note wins over the default");

        let idx = workspace::open(&root).unwrap().index;
        let loaded = idx.get("RUN-K8S-001").unwrap().unwrap();
        let mut meta = loaded.meta.clone();
        meta["title"] = json!("Nuovo titolo");
        let edited = save(&root, &idx, req(Some("RUN-K8S-001"), Some(loaded.revision.clone()), meta)).unwrap();
        assert_eq!(edited.meta["version"], "0.2.0");
        assert_eq!(edited.meta["history"].as_array().unwrap().len(), 2);
        assert_eq!(edited.meta["custom"], "kept", "unknown fields survive editing");

        let reread = workspace::open(&root).unwrap();
        assert!(reread.issues.is_empty(), "{:?}", reread.issues);
        assert_eq!(reread.index.get("RUN-K8S-001").unwrap().unwrap().title, "Nuovo titolo");
    }

    #[test]
    fn refuses_stale_revision_duplicates_and_id_change() {
        let (_d, root) = ws();
        let idx = workspace::open(&root).unwrap().index;
        save(&root, &idx, req(None, None, proc_meta("RUN-K8S-001"))).unwrap();
        let idx = workspace::open(&root).unwrap().index;
        let loaded = idx.get("RUN-K8S-001").unwrap().unwrap();

        // Duplicate creation.
        assert!(save(&root, &idx, req(None, None, proc_meta("RUN-K8S-001"))).is_err());
        // Id change.
        assert!(save(&root, &idx, req(Some("RUN-K8S-001"), Some(loaded.revision.clone()), proc_meta("RUN-K8S-002"))).is_err());
        // External edit after load.
        fs::write(root.join("runbook/RUN-K8S-001.md"), doc::render(&loaded.meta, "edited elsewhere")).unwrap();
        let errs = save(&root, &idx, req(Some("RUN-K8S-001"), Some(loaded.revision), loaded.meta)).unwrap_err();
        assert!(errs[0].contains("modificato fuori"), "{errs:?}");
        assert!(fs::read_to_string(root.join("runbook/RUN-K8S-001.md")).unwrap().contains("edited elsewhere"));
    }

    #[test]
    fn invalid_meta_writes_nothing() {
        let (_d, root) = ws();
        let idx = workspace::open(&root).unwrap().index;
        let mut meta = proc_meta("RUN-K8S-001");
        meta["risk"] = json!("destructive");
        assert!(save(&root, &idx, req(None, None, meta)).is_err());
        assert!(!root.join("runbook/RUN-K8S-001.md").exists());
        assert!(save(&root, &idx, req(None, None, json!({"id": "../x", "kind": "term", "title": "X"}))).is_err());
    }

    #[test]
    fn creates_terms() {
        let (_d, root) = ws();
        let idx = workspace::open(&root).unwrap().index;
        let t = save(&root, &idx, req(None, None, json!({"id": "term-pvc", "kind": "term", "title": "PVC"}))).unwrap();
        assert_eq!(t.path, "glossary/term-pvc.md");
        assert!(t.meta.get("version").is_none(), "terms are not versioned");
    }

    #[test]
    fn asset_references_must_exist() {
        let (_d, root) = ws();
        let idx = workspace::open(&root).unwrap().index;
        let asset = |id: &str, deps: Value| json!({"id": id, "kind": "asset", "title": id, "asset_type": "database",
                                                    "criticality": "high", "evidence": "declared", "depends_on": deps});
        assert!(save(&root, &idx, req(None, None, asset("asset-api", json!(["asset-db"])))).unwrap_err()[0].contains("non esiste"));
        let db = save(&root, &idx, req(None, None, asset("asset-db", json!([])))).unwrap();
        assert_eq!(db.path, "inventory/asset-db.md");
        let idx = workspace::open(&root).unwrap().index;
        assert!(save(&root, &idx, req(None, None, asset("asset-api", json!(["asset-db"])))).is_ok());
    }

    #[test]
    fn semver_and_dates() {
        assert_eq!(bump_version(Some("1.2.3"), Bump::Patch), "1.2.4");
        assert_eq!(bump_version(Some("1.2.3"), Bump::Minor), "1.3.0");
        assert_eq!(bump_version(Some("1.2.3"), Bump::Major), "2.0.0");
        assert_eq!(bump_version(Some("garbage"), Bump::Patch), "0.1.1");
        assert!(is_date("2026-12-14"));
        assert!(!is_date("2026-1-14"));
    }
}
