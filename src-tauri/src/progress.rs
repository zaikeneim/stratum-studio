//! Academy progress (Stratum 3.0 §8.6, WP-4.1): per-lesson status saved in the workspace,
//! never in the bundled content. `learning/progress.json` is a plain workspace file, so
//! it travels with backups (`.stratum/` is a cache and is not backed up).
//!
//! "Practically validated" needs evidence: an existing lab report (Validation Lab or
//! restore test). A status whose evidence has disappeared reads back as "needs_review".

use crate::edit::write_atomic;
use crate::index::Index;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

pub const FILE: &str = "learning/progress.json";
pub const STATUSES: &[&str] = &["not_started", "in_progress", "completed", "practically_validated", "needs_review"];
/// Document kinds that count as practical evidence.
pub const EVIDENCE_KINDS: &[&str] = &["validation_report", "backup_report"];

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Entry {
    pub status: String,
    /// Lab report id, required for "practically_validated".
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub evidence: Option<String>,
    /// RFC 3339 date-time of the last change.
    pub updated: String,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct File {
    version: u32,
    lessons: BTreeMap<String, Entry>,
}

fn read(root: &Path) -> Result<File, String> {
    match fs::read_to_string(root.join(FILE)) {
        Ok(text) => serde_json::from_str(&text).map_err(|e| format!("{FILE} non valido: {e}")),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(File { version: 1, ..File::default() }),
        Err(e) => Err(format!("{FILE}: {e}")),
    }
}

fn is_evidence(index: &Index, id: &str) -> Result<bool, String> {
    Ok(index.get(id)?.is_some_and(|d| EVIDENCE_KINDS.contains(&d.kind.as_str())))
}

/// Every lesson with a recorded status. Evidence that no longer exists turns the status into "needs_review".
pub fn get(root: &Path, index: &Index) -> Result<BTreeMap<String, Entry>, String> {
    let mut lessons = read(root)?.lessons;
    for entry in lessons.values_mut() {
        if entry.status == "practically_validated" && !entry.evidence.as_deref().map(|id| is_evidence(index, id)).transpose()?.unwrap_or(false) {
            entry.status = "needs_review".into();
        }
    }
    Ok(lessons)
}

/// Records a lesson status. "not_started" removes the entry, so the file only lists real progress.
pub fn set(root: &Path, index: &Index, lesson: &str, status: &str, evidence: Option<&str>, now: &str) -> Result<BTreeMap<String, Entry>, String> {
    if !STATUSES.contains(&status) {
        return Err(format!("stato non valido: {status}"));
    }
    if !index.get(lesson)?.is_some_and(|d| d.kind == "lesson") {
        return Err(format!("lezione non trovata: {lesson}"));
    }
    let evidence = evidence.map(str::trim).filter(|e| !e.is_empty());
    match (status, evidence) {
        ("practically_validated", None) => return Err("«Validata in pratica» richiede un report di laboratorio collegato".into()),
        ("practically_validated", Some(id)) if !is_evidence(index, id)? => {
            return Err(format!("{id} non è un report di laboratorio del workspace (Validation Lab o test di restore)"))
        }
        _ => {}
    }
    let mut file = read(root)?;
    file.version = 1;
    if status == "not_started" {
        file.lessons.remove(lesson);
    } else {
        let evidence = (status == "practically_validated").then(|| evidence.unwrap().to_string());
        file.lessons.insert(lesson.into(), Entry { status: status.into(), evidence, updated: now.into() });
    }
    let text = serde_json::to_string_pretty(&file).map_err(|e| e.to_string())? + "\n";
    write_atomic(&root.join(FILE), &text)?;
    get(root, index)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::doc::parse;

    fn setup() -> (tempfile::TempDir, Index) {
        let dir = tempfile::tempdir().unwrap();
        let docs = vec![
            parse("l.md", "---\nid: L-1\nkind: lesson\ntitle: Probe\ntrack: T-1\norder: 1\n---\nTesto.\n").unwrap(),
            parse("t.md", "---\nid: T-1\nkind: term\ntitle: Pod\n---\nTesto.\n").unwrap(),
        ];
        let index = Index::rebuild(&dir.path().join("i.db"), &docs).unwrap();
        (dir, index)
    }

    #[test]
    fn statuses_are_saved_in_the_workspace_and_not_started_clears_them() {
        let (dir, index) = setup();
        let root = dir.path();
        assert!(get(root, &index).unwrap().is_empty(), "no file yet: nothing started");
        let all = set(root, &index, "L-1", "in_progress", None, "2026-12-17T10:00:00Z").unwrap();
        assert_eq!(all["L-1"].status, "in_progress");
        let text = fs::read_to_string(root.join(FILE)).unwrap();
        assert!(text.contains("\"L-1\"") && text.contains("in_progress"));
        set(root, &index, "L-1", "completed", Some("ignored"), "2026-12-17T11:00:00Z").unwrap();
        assert_eq!(get(root, &index).unwrap()["L-1"].evidence, None, "evidence only for practical validation");
        assert!(set(root, &index, "L-1", "not_started", None, "x").unwrap().is_empty());
    }

    #[test]
    fn practical_validation_needs_an_existing_lab_report() {
        let (dir, index) = setup();
        let root = dir.path();
        assert!(set(root, &index, "L-1", "practically_validated", None, "x").unwrap_err().contains("report"));
        assert!(set(root, &index, "L-1", "practically_validated", Some("T-1"), "x").unwrap_err().contains("non è un report"));
        assert!(set(root, &index, "T-1", "completed", None, "x").unwrap_err().contains("lezione non trovata"));
        assert!(set(root, &index, "L-1", "done", None, "x").unwrap_err().contains("stato non valido"));

        // Only the kind matters here; report contents are validated by vlab.
        let report = crate::doc::Doc { id: "VR-1".into(), kind: "validation_report".into(), title: "Run".into(), path: "r.md".into(), tags: vec![], meta: serde_json::json!({}), body: String::new(), revision: String::new() };
        index.upsert(&report).unwrap();
        assert_eq!(set(root, &index, "L-1", "practically_validated", Some("VR-1"), "x").unwrap()["L-1"].status, "practically_validated");
        // The report is deleted: the claim can no longer be backed, so it asks for review.
        let index = Index::rebuild(&dir.path().join("i.db"), &[parse("l.md", "---\nid: L-1\nkind: lesson\ntitle: Probe\ntrack: T-1\norder: 1\n---\n").unwrap()]).unwrap();
        assert_eq!(get(root, &index).unwrap()["L-1"].status, "needs_review");
    }
}
