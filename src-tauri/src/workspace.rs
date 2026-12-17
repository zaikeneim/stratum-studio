//! Workspace folder: manifest, scan, validation, index (SPEC §4.1).

use crate::doc::{self, Doc};
use crate::index::Index;
use include_dir::{include_dir, Dir};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

static STARTER: Dir = include_dir!("$CARGO_MANIFEST_DIR/../content/starter");

pub const MANIFEST: &str = "stratum.yaml";
const LOCAL_DIR: &str = ".stratum";
const GITIGNORE: &str = ".stratum/\n*.tfstate\n*.tfstate.*\n*.tfplan\n.terraform/\n*.tfvars\n*.tfvars.json\n.env\n.env.*\n*.stratum-tmp\n";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Manifest {
    pub name: String,
    pub kind: WorkspaceKind,
    pub schema_version: u32,
    /// Active Technology Packs for this workspace (AD-025). `None` preserves the default core set
    /// for v1.x/v2.x compatibility.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub packs: Option<Vec<String>>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum WorkspaceKind {
    Personal,
    Company,
}

/// A file that could not be indexed, and why.
#[derive(Debug, Clone, Serialize)]
pub struct Issue {
    pub path: String,
    pub errors: Vec<String>,
}

pub struct Workspace {
    pub root: PathBuf,
    pub manifest: Manifest,
    pub index: Index,
    pub issues: Vec<Issue>,
}

/// Creates a workspace in an empty or missing folder.
pub fn create(root: &Path, name: &str, kind: WorkspaceKind, starter: bool) -> Result<(), String> {
    if root.exists() && fs::read_dir(root).map_err(io_err)?.next().is_some() {
        return Err(format!("la cartella {} non è vuota", root.display()));
    }
    if name.trim().is_empty() {
        return Err("il nome del workspace è obbligatorio".into());
    }
    fs::create_dir_all(root).map_err(io_err)?;
    let manifest = Manifest { name: name.trim().into(), kind, schema_version: 1, packs: None };
    fs::write(root.join(MANIFEST), serde_norway::to_string(&manifest).map_err(|e| e.to_string())?)
        .map_err(io_err)?;
    fs::write(root.join(".gitignore"), GITIGNORE).map_err(io_err)?;
    if starter {
        STARTER.extract(root).map_err(io_err)?;
    }
    Ok(())
}

/// Reads the manifest, scans every document and rebuilds the index.
pub fn open(root: &Path) -> Result<Workspace, String> {
    let text = fs::read_to_string(root.join(MANIFEST))
        .map_err(|_| format!("{} non è un workspace Stratum (manca {MANIFEST})", root.display()))?;
    let manifest: Manifest =
        serde_norway::from_str(&text).map_err(|e| format!("{MANIFEST} non valido: {e}"))?;
    if manifest.schema_version != 1 {
        return Err(format!("schema_version {} non supportata", manifest.schema_version));
    }
    let (docs, issues) = load_docs(root, &manifest)?;
    fs::create_dir_all(root.join(LOCAL_DIR)).map_err(io_err)?;
    let index = Index::rebuild(&root.join(LOCAL_DIR).join("index.db"), &docs)?;
    Ok(Workspace { root: root.to_path_buf(), manifest, index, issues })
}

fn load_docs(root: &Path, manifest: &Manifest) -> Result<(Vec<Doc>, Vec<Issue>), String> {
    // Sync active Technology Pack components before parsing workspace architectures so custom
    // workspace pack components validate cleanly.
    let pack_docs = crate::packs::active_docs(root, manifest)?;

    let mut files = Vec::new();
    collect_md(root, root, &mut files)?;
    files.sort();

    let mut docs: Vec<Doc> = Vec::new();
    let mut issues = Vec::new();
    let mut ids = HashSet::new();
    for rel in files {
        let text = match fs::read_to_string(root.join(&rel)) {
            Ok(t) => t,
            Err(e) => {
                issues.push(Issue { path: rel, errors: vec![e.to_string()] });
                continue;
            }
        };
        match doc::parse(&rel, &text) {
            Ok(d) if !ids.insert(d.id.clone()) => {
                issues.push(Issue { path: rel, errors: vec![format!("id duplicato: {}", d.id)] })
            }
            Ok(d) => docs.push(d),
            Err(errors) => issues.push(Issue { path: rel, errors }),
        }
    }

    // Active Technology Pack Academy and glossary: a workspace document with the same id replaces them.
    for d in pack_docs {
        if ids.insert(d.id.clone()) {
            docs.push(d);
        }
    }

    // Cross-document rules: lessons point to an existing track, typed
    // references point to existing documents of the right kind. Excluding a
    // document can break references to it, so repeat until nothing changes.
    loop {
        let kinds: HashMap<String, String> = docs.iter().map(|d| (d.id.clone(), d.kind.clone())).collect();
        let metadata: HashMap<String, serde_json::Value> = docs.iter().map(|d| (d.id.clone(), d.meta.clone())).collect();
        let before = docs.len();
        docs.retain(|d| {
            let mut errors = doc::check_references(&d.meta, |id| kinds.get(id).cloned());
            errors.extend(crate::architecture::check_baseline(&d.meta, |id| metadata.get(id).cloned()));
            let track = d.meta["track"].as_str().unwrap_or_default();
            if d.kind == "lesson" && kinds.get(track).map(String::as_str) != Some("track") {
                errors.push(format!("track inesistente: {track}"));
            }
            if errors.is_empty() {
                return true;
            }
            issues.push(Issue { path: d.path.clone(), errors });
            false
        });
        if docs.len() == before {
            break;
        }
    }
    Ok((docs, issues))
}

const NOT_DOCUMENTS: &[&str] = &["infrastructure", "reports", "audit", "discovery", "packs", "containers", "helm-releases"];

fn collect_md(root: &Path, dir: &Path, out: &mut Vec<String>) -> Result<(), String> {
    for entry in fs::read_dir(dir).map_err(io_err)? {
        let entry = entry.map_err(io_err)?;
        let path = entry.path();
        let name = entry.file_name();
        if name.to_string_lossy().starts_with('.') {
            continue; // .stratum, .git, dotfiles
        }
        if entry.file_type().map_err(io_err)?.is_dir() {
            // Plain files, not documents: infrastructure sources (v0.5) and saved reports (v0.6).
            if dir == root && NOT_DOCUMENTS.contains(&name.to_string_lossy().as_ref()) {
                continue;
            }
            collect_md(root, &path, out)?;
        } else if path.extension().is_some_and(|e| e == "md") {
            let rel = path.strip_prefix(root).expect("path under root");
            out.push(rel.to_string_lossy().replace('\\', "/"));
        }
    }
    Ok(())
}

pub fn io_err(e: std::io::Error) -> String {
    e.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn create_with_starter_then_open() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("ws");
        create(&root, "Test", WorkspaceKind::Personal, true).unwrap();
        assert!(fs::read_to_string(root.join(".gitignore")).unwrap().contains(".stratum/"));

        let ws = open(&root).unwrap();
        assert!(ws.issues.is_empty(), "starter content must be valid: {:?}", ws.issues);
        assert_eq!(ws.index.list("track").unwrap().len(), 13);
        assert!(!ws.index.list("lesson").unwrap().is_empty());
        assert!(!ws.index.list("procedure").unwrap().is_empty());
    }

    #[test]
    fn broken_references_exclude_in_cascade() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("ws");
        create(&root, "T", WorkspaceKind::Company, false).unwrap();
        fs::create_dir_all(root.join("inventory")).unwrap();
        let asset = |id: &str, deps: &str| format!("---\nid: {id}\nkind: asset\ntitle: {id}\nasset_type: service\ncriticality: low\nevidence: declared\ndepends_on: [{deps}]\n---\n");
        fs::write(root.join("inventory/a.md"), asset("asset-a", "asset-b")).unwrap();
        fs::write(root.join("inventory/b.md"), asset("asset-b", "asset-missing")).unwrap();
        fs::write(root.join("inventory/c.md"), asset("asset-c", "")).unwrap();
        let ws = open(&root).unwrap();
        let ids: Vec<String> = ws.index.list("asset").unwrap().into_iter().map(|s| s.id).collect();
        assert_eq!(ids, vec!["asset-c"]);
        assert_eq!(ws.issues.len(), 2, "{:?}", ws.issues);
    }

    #[test]
    fn refuses_non_empty_folder() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("x"), "").unwrap();
        assert!(create(dir.path(), "T", WorkspaceKind::Personal, false).is_err());
    }

    #[test]
    fn invalid_docs_reported_not_fatal_and_index_rebuilds() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("ws");
        create(&root, "T", WorkspaceKind::Company, false).unwrap();
        fs::create_dir_all(root.join("glossary")).unwrap();
        fs::write(root.join("glossary/ok.md"), "---\nid: ok\nkind: term\ntitle: Ok\n---\n").unwrap();
        fs::write(root.join("glossary/dup.md"), "---\nid: ok\nkind: term\ntitle: Dup\n---\n").unwrap();
        fs::write(root.join("glossary/bad.md"), "no frontmatter").unwrap();
        fs::write(root.join("orphan.md"), "---\nid: l\nkind: lesson\ntitle: L\ntrack: nope\norder: 1\n---\n").unwrap();
        // Plain Markdown that is not a document: chart READMEs, saved reports.
        for dir in ["infrastructure/helm/api", "reports"] {
            fs::create_dir_all(root.join(dir)).unwrap();
            fs::write(root.join(dir).join("README.md"), "# not a document").unwrap();
        }

        let bundled = crate::knowledge::docs().unwrap().iter().filter(|d| d.kind == "term").count();
        let ws = open(&root).unwrap();
        assert_eq!(ws.index.list("term").unwrap().len(), bundled + 1);
        assert_eq!(ws.issues.len(), 3, "{:?}", ws.issues);
        drop(ws);

        fs::remove_dir_all(root.join(".stratum")).unwrap();
        assert_eq!(open(&root).unwrap().index.list("term").unwrap().len(), bundled + 1);
    }

    #[test]
    fn bundled_knowledge_is_in_every_workspace_and_a_copy_replaces_it() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("ws");
        create(&root, "T", WorkspaceKind::Company, false).unwrap();
        let ws = open(&root).unwrap();
        assert!(ws.issues.is_empty(), "{:?}", ws.issues);
        assert_eq!(ws.index.list("track").unwrap().len(), 13);
        let term = ws.index.get("term-quorum").unwrap().unwrap();
        assert!(crate::knowledge::is_bundled(&term.path));
        assert!(!ws.index.search("quorum", 5).unwrap().is_empty());
        // Saving a bundled term writes a workspace copy, which replaces it at the next open.
        let mut meta = term.meta.clone();
        meta["title"] = serde_json::json!("Quorum (team)");
        let req = crate::edit::SaveRequest { original_id: Some("term-quorum".into()), base_revision: Some(term.revision.clone()), meta, body: term.body.clone(), bump: None, note: None, today: "2026-12-17".into() };
        let saved = crate::edit::save(&root, &ws.index, req).unwrap();
        assert_eq!(saved.path, "glossary/term-quorum.md");
        drop(ws);
        let ws = open(&root).unwrap();
        assert!(ws.issues.is_empty(), "{:?}", ws.issues);
        assert_eq!(ws.index.get("term-quorum").unwrap().unwrap().title, "Quorum (team)");
    }
}
