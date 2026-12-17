//! Workspace backup and restore (SPEC §4.11).
//!
//! A backup is a zip of the workspace files plus `stratum-backup.json`, which lists every file with
//! size and FNV-1a 64 checksum (integrity against corruption, not authenticity). Left out: the local
//! index (rebuildable), `.git/` (its own history), and everything that must never travel: Terraform
//! state, plans and variables, `.env` files, temporary files. Credentials are in the OS keychain and
//! never in the workspace, so they are never in a backup.
//!
//! A restore goes only into an empty or new folder, accepts only the files the manifest lists with
//! the declared size and checksum, refuses paths outside the folder, links and the excluded files,
//! and bounds the total size, so a crafted archive cannot write elsewhere or fill the disk.

use crate::workspace::{Manifest, MANIFEST};
use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};

pub const BACKUP_MANIFEST: &str = "stratum-backup.json";
const FORMAT: u32 = 1;
const MAX_FILES: usize = 100_000;
const MAX_TOTAL: u64 = 4 << 30;
const MAX_MANIFEST: u64 = 64 << 20;

#[derive(Debug, Serialize, Deserialize)]
struct BackupManifest {
    format: u32,
    app_version: String,
    created_at: String,
    workspace: Manifest,
    files: Vec<Entry>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
struct Entry {
    path: String,
    size: u64,
    fnv: String,
}

#[derive(Debug, Serialize)]
pub struct BackupReport {
    pub path: String,
    pub files: usize,
    pub bytes: u64,
    /// Workspace-relative paths left out because they must not travel (never their content).
    pub excluded: Vec<String>,
}

#[derive(Debug, Serialize)]
pub struct RestoreReport {
    pub files: usize,
    pub bytes: u64,
    pub workspace: String,
    pub created_at: String,
    pub app_version: String,
}

/// Folders never copied: the rebuildable index and the Git repository.
const SKIPPED_DIRS: &[&str] = &[".stratum", ".git"];

/// Files that must never leave the workspace, as in its `.gitignore` (SPEC §7).
pub fn excluded(rel: &str) -> bool {
    let name = rel.rsplit('/').next().unwrap_or(rel).to_ascii_lowercase();
    let parts: Vec<&str> = rel.split('/').collect();
    parts[..parts.len().saturating_sub(1)].iter().any(|d| SKIPPED_DIRS.contains(d) || *d == ".terraform")
        || name.ends_with(".tfstate")
        || name.contains(".tfstate.")
        || name.ends_with(".tfplan")
        || name.ends_with(".tfvars")
        || name.ends_with(".tfvars.json")
        || name == ".env"
        || name.starts_with(".env.")
        || name.ends_with(".stratum-tmp")
        || rel == BACKUP_MANIFEST
}

fn fnv(bytes: &[u8]) -> String {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in bytes {
        h ^= u64::from(*b);
        h = h.wrapping_mul(0x0100_0000_01b3);
    }
    format!("{h:016x}")
}

fn io(e: impl std::fmt::Display) -> String {
    e.to_string()
}

/// Every regular file under `root`, workspace-relative with `/`, without following links.
fn walk(root: &Path, dir: &Path, files: &mut Vec<String>, excluded_out: &mut Vec<String>) -> Result<(), String> {
    let mut entries: Vec<_> = fs::read_dir(dir).map_err(io)?.collect::<Result<_, _>>().map_err(io)?;
    entries.sort_by_key(|e| e.file_name());
    for entry in entries {
        let path = entry.path();
        let rel = path.strip_prefix(root).map_err(io)?.components().map(|c| c.as_os_str().to_string_lossy()).collect::<Vec<_>>().join("/");
        let kind = entry.file_type().map_err(io)?;
        if kind.is_symlink() {
            excluded_out.push(rel);
        } else if kind.is_dir() {
            if SKIPPED_DIRS.contains(&rel.as_str()) {
                continue;
            }
            if entry.file_name() == ".terraform" {
                excluded_out.push(format!("{rel}/"));
                continue;
            }
            walk(root, &path, files, excluded_out)?;
        } else if excluded(&rel) {
            excluded_out.push(rel);
        } else {
            files.push(rel);
        }
    }
    Ok(())
}

/// Writes a backup of the workspace at `root` to `dest` (a new or replaced `.zip` outside the workspace).
pub fn create(root: &Path, dest: &Path, app_version: &str, created_at: &str) -> Result<BackupReport, String> {
    if dest.extension().and_then(|e| e.to_str()).map(str::to_ascii_lowercase).as_deref() != Some("zip") {
        return Err("il backup è un file .zip".into());
    }
    let root = root.canonicalize().map_err(io)?;
    let parent = dest.parent().filter(|p| !p.as_os_str().is_empty()).unwrap_or(Path::new("."));
    let parent = parent.canonicalize().map_err(|e| format!("cartella di destinazione non valida: {e}"))?;
    if parent.starts_with(&root) {
        return Err("il backup va salvato fuori dal workspace".into());
    }
    let manifest: Manifest = serde_norway::from_str(&fs::read_to_string(root.join(MANIFEST)).map_err(|_| "workspace senza manifest".to_string())?).map_err(io)?;
    let (mut files, mut excluded_out) = (vec![], vec![]);
    walk(&root, &root, &mut files, &mut excluded_out)?;

    let dest = parent.join(dest.file_name().ok_or("nome del file di backup mancante")?);
    let tmp = parent.join(format!(".{}.{}.stratum-tmp", dest.file_name().unwrap_or_default().to_string_lossy(), std::process::id()));
    let result = (|| {
        let mut zip = zip::ZipWriter::new(File::create(&tmp).map_err(io)?);
        let options = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated).large_file(true);
        let mut entries = vec![];
        let mut bytes = 0;
        for rel in &files {
            let data = fs::read(root.join(rel)).map_err(|e| format!("{rel}: {e}"))?;
            zip.start_file(rel.as_str(), options).map_err(io)?;
            zip.write_all(&data).map_err(io)?;
            bytes += data.len() as u64;
            entries.push(Entry { path: rel.clone(), size: data.len() as u64, fnv: fnv(&data) });
        }
        let backup = BackupManifest { format: FORMAT, app_version: app_version.into(), created_at: created_at.into(), workspace: manifest, files: entries };
        zip.start_file(BACKUP_MANIFEST, options).map_err(io)?;
        zip.write_all(serde_json::to_string_pretty(&backup).map_err(io)?.as_bytes()).map_err(io)?;
        zip.finish().map_err(io)?.sync_all().map_err(io)?;
        Ok::<u64, String>(bytes)
    })();
    let bytes = match result {
        Ok(b) => b,
        Err(e) => {
            let _ = fs::remove_file(&tmp);
            return Err(e);
        }
    };
    fs::rename(&tmp, &dest).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        io(e)
    })?;
    Ok(BackupReport { path: dest.display().to_string(), files: files.len(), bytes, excluded: excluded_out })
}

/// A relative path that stays inside the target: normal components only.
fn safe_relative(name: &str) -> Option<PathBuf> {
    if name.is_empty() || name.contains('\\') || name.contains(':') || name.starts_with('/') {
        return None;
    }
    let path = PathBuf::from(name);
    path.components().all(|c| matches!(c, Component::Normal(_))).then_some(path)
}

/// Restores the backup `archive` into `target`, which must be missing or empty.
pub fn restore(archive: &Path, target: &Path) -> Result<RestoreReport, String> {
    if target.exists() && fs::read_dir(target).map_err(io)?.next().is_some() {
        return Err(format!("la cartella {} non è vuota: il ripristino va in una cartella vuota o nuova", target.display()));
    }
    let mut zip = zip::ZipArchive::new(File::open(archive).map_err(|e| format!("backup non leggibile: {e}"))?).map_err(|e| format!("non è un backup Stratum valido: {e}"))?;
    if zip.len() > MAX_FILES + 1 {
        return Err("backup con troppi file".into());
    }
    let manifest: BackupManifest = {
        let entry = zip.by_name(BACKUP_MANIFEST).map_err(|_| format!("non è un backup Stratum: manca {BACKUP_MANIFEST}"))?;
        let mut text = String::new();
        entry.take(MAX_MANIFEST).read_to_string(&mut text).map_err(io)?;
        serde_json::from_str(&text).map_err(|e| format!("{BACKUP_MANIFEST} non valido: {e}"))?
    };
    if manifest.format != FORMAT {
        return Err(format!("formato di backup {} non supportato", manifest.format));
    }
    let total: u64 = manifest.files.iter().map(|f| f.size).sum();
    if total > MAX_TOTAL {
        return Err("backup troppo grande".into());
    }
    let mut listed = std::collections::HashMap::new();
    for f in &manifest.files {
        if safe_relative(&f.path).is_none() || excluded(&f.path) || listed.insert(f.path.as_str(), f).is_some() {
            return Err(format!("percorso non ammesso nel backup: {}", f.path));
        }
    }
    if !listed.contains_key(MANIFEST) {
        return Err(format!("il backup non contiene {MANIFEST}"));
    }

    let created = !target.exists();
    fs::create_dir_all(target).map_err(io)?;
    let result = (|| {
        let mut seen = 0;
        for i in 0..zip.len() {
            let mut file = zip.by_index(i).map_err(io)?;
            let name = file.name().map_err(io)?.to_string();
            if name == BACKUP_MANIFEST || (file.is_dir() && safe_relative(name.trim_end_matches('/')).is_some()) {
                continue;
            }
            let entry = *listed.get(name.as_str()).ok_or_else(|| format!("file non dichiarato nel backup: {name}"))?;
            if file.is_symlink() || file.enclosed_name().is_none() {
                return Err(format!("percorso non ammesso nel backup: {name}"));
            }
            let mut data = Vec::new();
            (&mut file).take(entry.size + 1).read_to_end(&mut data).map_err(io)?;
            if data.len() as u64 != entry.size || fnv(&data) != entry.fnv {
                return Err(format!("backup danneggiato: {name} non corrisponde al manifest"));
            }
            let dest = target.join(safe_relative(&name).expect("checked above"));
            fs::create_dir_all(dest.parent().expect("inside target")).map_err(io)?;
            fs::write(&dest, &data).map_err(io)?;
            seen += 1;
        }
        if seen != listed.len() {
            return Err(format!("backup incompleto: {} file su {}", seen, listed.len()));
        }
        Ok(seen)
    })();
    match result {
        Ok(files) => Ok(RestoreReport { files, bytes: total, workspace: manifest.workspace.name, created_at: manifest.created_at, app_version: manifest.app_version }),
        Err(e) => {
            // Leave nothing half-restored: the folder was empty or new.
            if created {
                let _ = fs::remove_dir_all(target);
            } else if let Ok(entries) = fs::read_dir(target) {
                for entry in entries.flatten() {
                    let _ = if entry.path().is_dir() { fs::remove_dir_all(entry.path()) } else { fs::remove_file(entry.path()) };
                }
            }
            Err(e)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::workspace::{self, WorkspaceKind};

    fn workspace() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("ws");
        workspace::create(&root, "Azienda", WorkspaceKind::Company, true).unwrap();
        fs::create_dir_all(root.join("infrastructure/tf/.terraform/providers")).unwrap();
        fs::write(root.join("infrastructure/tf/main.tf"), "resource \"x\" \"y\" {}\n").unwrap();
        fs::write(root.join("infrastructure/tf/terraform.tfstate"), "STATE-SECRET").unwrap();
        fs::write(root.join("infrastructure/tf/plan.tfplan"), "PLAN-SECRET").unwrap();
        fs::write(root.join("infrastructure/tf/prod.tfvars"), "VARS-SECRET").unwrap();
        fs::write(root.join("infrastructure/tf/.terraform/providers/p"), "PROVIDER").unwrap();
        fs::write(root.join(".env"), "ENV-SECRET").unwrap();
        fs::create_dir_all(root.join(".git")).unwrap();
        fs::write(root.join(".git/config"), "GIT").unwrap();
        fs::create_dir_all(root.join("audit")).unwrap();
        fs::write(root.join("audit/discovery-2026-12.jsonl"), "{}\n").unwrap();
        workspace::open(&root).unwrap();
        dir
    }

    fn names(archive: &Path) -> Vec<String> {
        let mut zip = zip::ZipArchive::new(File::open(archive).unwrap()).unwrap();
        (0..zip.len()).map(|i| zip.by_index(i).unwrap().name().unwrap().to_string()).collect()
    }

    #[test]
    fn backup_leaves_out_state_secrets_index_and_git_and_restores_whole() {
        let dir = workspace();
        let root = dir.path().join("ws");
        let archive = dir.path().join("out/backup.zip");
        fs::create_dir_all(archive.parent().unwrap()).unwrap();
        let report = create(&root, &archive, "1.0.0", "2026-12-15T10:00:00Z").unwrap();
        let inside = names(&archive);
        assert!(inside.contains(&"stratum.yaml".to_string()) && inside.contains(&"infrastructure/tf/main.tf".to_string()) && inside.contains(&"audit/discovery-2026-12.jsonl".to_string()));
        assert!(inside.iter().all(|n| !n.starts_with(".stratum/") && !n.starts_with(".git/") && !n.contains(".terraform")), "{inside:?}");
        let raw = fs::read(&archive).unwrap();
        for secret in ["STATE-SECRET", "PLAN-SECRET", "VARS-SECRET", "ENV-SECRET", "PROVIDER"] {
            assert!(!String::from_utf8_lossy(&raw).contains(secret), "{secret}");
        }
        for skipped in ["infrastructure/tf/terraform.tfstate", "infrastructure/tf/plan.tfplan", "infrastructure/tf/prod.tfvars", "infrastructure/tf/.terraform/", ".env"] {
            assert!(report.excluded.iter().any(|e| e == skipped), "{skipped} in {:?}", report.excluded);
        }
        assert_eq!(report.files + 1, inside.len());

        let target = dir.path().join("restored");
        let restored = restore(&archive, &target).unwrap();
        assert_eq!((restored.files, restored.workspace.as_str()), (report.files, "Azienda"));
        workspace::open(&target).unwrap();
        assert_eq!(fs::read_to_string(target.join("infrastructure/tf/main.tf")).unwrap(), fs::read_to_string(root.join("infrastructure/tf/main.tf")).unwrap());
        assert!(fs::read_to_string(target.join(MANIFEST)).unwrap().contains("kind: company"));
        assert!(!target.join("infrastructure/tf/terraform.tfstate").exists() && !target.join(".git").exists());

        // Not into a folder with content, and not inside the workspace itself.
        assert!(restore(&archive, &root).unwrap_err().contains("non è vuota"));
        assert!(create(&root, &root.join("audit/b.zip"), "1.0.0", "").unwrap_err().contains("fuori dal workspace"));
        assert!(create(&root, &dir.path().join("b.tar"), "1.0.0", "").is_err());
    }

    /// Builds an archive by hand, as an attacker or a corrupted disk would.
    fn crafted(dir: &Path, files: &[(&str, &[u8])], manifest_files: Vec<Entry>) -> PathBuf {
        let path = dir.join(format!("crafted-{}.zip", files.len() + manifest_files.len() + dir.read_dir().unwrap().count()));
        let mut zip = zip::ZipWriter::new(File::create(&path).unwrap());
        let options = zip::write::SimpleFileOptions::default();
        for (name, data) in files {
            zip.start_file(*name, options).unwrap();
            zip.write_all(data).unwrap();
        }
        let m = BackupManifest { format: FORMAT, app_version: "1.0.0".into(), created_at: String::new(), workspace: Manifest { name: "x".into(), kind: WorkspaceKind::Personal, schema_version: 1, packs: None }, files: manifest_files };
        zip.start_file(BACKUP_MANIFEST, options).unwrap();
        zip.write_all(serde_json::to_string(&m).unwrap().as_bytes()).unwrap();
        zip.finish().unwrap();
        path
    }

    fn entry(path: &str, data: &[u8]) -> Entry {
        Entry { path: path.into(), size: data.len() as u64, fnv: fnv(data) }
    }

    #[test]
    fn restore_refuses_crafted_or_damaged_archives_and_leaves_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let manifest = b"name: x\nkind: personal\nschema_version: 1\n".as_slice();
        // Files in the archive, files the manifest declares, expected refusal.
        type Case<'a> = (Vec<(&'a str, &'a [u8])>, Vec<Entry>, &'a str);
        let cases: Vec<Case> = vec![
            (vec![("stratum.yaml", manifest), ("../evil.txt", b"x")], vec![entry("stratum.yaml", manifest), entry("../evil.txt", b"x")], "non ammesso"),
            (vec![("stratum.yaml", manifest), ("C:/evil.txt", b"x")], vec![entry("stratum.yaml", manifest), entry("C:/evil.txt", b"x")], "non ammesso"),
            (vec![("stratum.yaml", manifest), ("infra/terraform.tfstate", b"x")], vec![entry("stratum.yaml", manifest), entry("infra/terraform.tfstate", b"x")], "non ammesso"),
            (vec![("stratum.yaml", manifest), ("extra.md", b"x")], vec![entry("stratum.yaml", manifest)], "non dichiarato"),
            (vec![("stratum.yaml", manifest), ("a.md", b"tampered")], vec![entry("stratum.yaml", manifest), entry("a.md", b"original")], "danneggiato"),
            (vec![("stratum.yaml", manifest)], vec![entry("stratum.yaml", manifest), entry("missing.md", b"x")], "incompleto"),
            (vec![("a.md", b"x")], vec![entry("a.md", b"x")], "stratum.yaml"),
            (vec![("stratum.yaml", manifest), ("huge.bin", b"x")], vec![entry("stratum.yaml", manifest), Entry { path: "huge.bin".into(), size: MAX_TOTAL, fnv: String::new() }], "troppo grande"),
        ];
        for (files, listed, expected) in cases {
            let archive = crafted(dir.path(), &files, listed);
            let target = dir.path().join("target");
            let err = restore(&archive, &target).unwrap_err();
            assert!(err.contains(expected), "{expected}: {err}");
            assert!(!target.exists(), "{expected}: partial restore left behind");
            assert!(!dir.path().join("evil.txt").exists());
        }
        let not_zip = dir.path().join("note.zip");
        fs::write(&not_zip, "hello").unwrap();
        assert!(restore(&not_zip, &dir.path().join("t2")).unwrap_err().contains("non è un backup"));
    }

    #[test]
    fn exclusion_rules_match_the_gitignore() {
        for path in ["a/terraform.tfstate", "a/terraform.tfstate.backup", "x.tfplan", "prod.tfvars", "prod.tfvars.json", ".env", "app/.env.local", "a/b.md.stratum-tmp", ".terraform/x", "a/.terraform/y", ".git/config", ".stratum/index.db", "stratum-backup.json"] {
            assert!(excluded(path), "{path}");
        }
        for path in ["runbook/RUN-1.md", "infrastructure/main.tf", "docs/environment.md", "a/tfstate-notes.md", "variables.tf"] {
            assert!(!excluded(path), "{path}");
        }
    }
}
