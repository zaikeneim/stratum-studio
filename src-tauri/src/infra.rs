//! Infrastructure files: raw Kubernetes, Helm, Terraform and Fleet sources under
//! `infrastructure/` (SPEC §4.7). Analysis is static and in-process: no command runs,
//! nothing contacts a cluster or a cloud (Design mode, SPEC §3).

use crate::{doc, edit, helm, k8s, secrets, terraform, workspace::io_err};
use include_dir::{include_dir, Dir};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Component, Path, PathBuf};

pub const ROOT: &str = "infrastructure";
const MAX_BYTES: usize = 2 * 1024 * 1024;
const MAX_FILES: usize = 5000;

static TEMPLATES: Dir = include_dir!("$CARGO_MANIFEST_DIR/../content/templates");

/// One analysis result, tied to a file and a 1-based line (0 when it has none).
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct Lint {
    pub file: String,
    pub line: usize,
    /// `critical`, `error`, `warning` or `info`.
    pub severity: String,
    pub rule: String,
    pub message: String,
    /// The line refers to rendered Helm output, not to the source file.
    pub rendered: bool,
}

impl Lint {
    pub fn new(file: &str, line: usize, severity: &str, rule: &str, message: impl Into<String>) -> Lint {
        Lint { file: file.into(), line, severity: severity.into(), rule: rule.into(), message: message.into(), rendered: false }
    }
}

#[derive(Debug, Serialize)]
pub struct InfraFile {
    pub path: String,
    /// `kubernetes`, `helm`, `terraform`, `fleet`, `compose` or `other`.
    pub kind: &'static str,
    /// The unit analysed together: the chart or module folder, or the file itself.
    pub unit: String,
}

#[derive(Debug, Serialize)]
pub struct Listing {
    pub files: Vec<InfraFile>,
    /// Files that must not be in a workspace (state, plans, keys, env files).
    pub blocked: Vec<String>,
}

#[derive(Debug, Serialize)]
pub struct FileText {
    pub text: String,
    pub revision: String,
}

#[derive(Debug, Serialize)]
pub struct Rendered {
    pub template: String,
    pub text: String,
}

#[derive(Debug, Serialize)]
pub struct Analysis {
    pub kind: &'static str,
    pub unit: String,
    pub findings: Vec<Lint>,
    pub rendered: Vec<Rendered>,
    pub module: Option<terraform::Module>,
}

/// Why a path can never live in the workspace; `None` if nothing forbids it.
fn forbidden(rel: &str) -> Option<&'static str> {
    let lower = rel.to_ascii_lowercase();
    let name = lower.rsplit('/').next().unwrap_or(&lower);
    if lower.split('/').any(|c| c == ".terraform") {
        Some("la cartella .terraform contiene provider e state: non va nel workspace")
    } else if name.ends_with(".tfstate") || name.contains(".tfstate.") || name.ends_with(".tfplan") || name == "tfplan" {
        Some("state e plan Terraform possono contenere segreti in chiaro: mai nel workspace")
    } else if name.ends_with(".tfvars") || name.ends_with(".tfvars.json") {
        Some("i file .tfvars contengono spesso segreti: usa un *.tfvars.example con segnaposto")
    } else if name.starts_with(".env") || name == "kubeconfig" || name.ends_with(".kubeconfig") {
        Some("file di credenziali o di accesso: non va nel workspace")
    } else if [".pem", ".key", ".p12", ".pfx", ".jks", ".keystore"].iter().any(|e| name.ends_with(e)) {
        Some("chiavi e keystore non vanno nel workspace")
    } else {
        None
    }
}

fn allowed(rel: &str) -> Result<(), String> {
    if let Some(why) = forbidden(rel) {
        return Err(format!("{rel}: {why}"));
    }
    let name = rel.rsplit('/').next().unwrap_or(rel).to_ascii_lowercase();
    let ext = name.rsplit_once('.').map(|(_, e)| e).unwrap_or("");
    if name == ".helmignore" || name.ends_with(".tfvars.example") || ["yaml", "yml", "tf", "tpl", "txt", "md", "json", "hcl"].contains(&ext) {
        Ok(())
    } else {
        Err(format!("{rel}: tipo di file non gestito (ammessi .yaml, .yml, .tf, .hcl, .tpl, .json, .md, .txt, .helmignore)"))
    }
}

/// Normalises a workspace-relative path and checks it stays inside `infrastructure/`,
/// including through symbolic links.
pub fn resolve(root: &Path, rel: &str) -> Result<(String, PathBuf), String> {
    let rel = rel.trim().replace('\\', "/");
    let parts: Vec<&str> = rel.split('/').collect();
    let normal = Path::new(&rel).components().all(|c| matches!(c, Component::Normal(_)));
    if !normal || parts.len() < 2 || parts[0] != ROOT || parts.iter().any(|p| p.is_empty() || p.len() > 120) || rel.len() > 400 {
        return Err(format!("percorso non valido: {rel} (atteso {ROOT}/…)"));
    }
    allowed(&rel)?;
    let full = root.join(&rel);
    let base = root.canonicalize().map_err(io_err)?;
    let mut probe = full.as_path();
    while !probe.exists() {
        probe = probe.parent().ok_or("percorso non valido")?;
    }
    let real = probe.canonicalize().map_err(io_err)?;
    let inside = real == base || real.starts_with(base.join(ROOT));
    if !inside || fs::symlink_metadata(&full).is_ok_and(|m| m.file_type().is_symlink()) {
        return Err(format!("{rel}: il percorso esce da {ROOT}/ (collegamento simbolico?)"));
    }
    Ok((rel, full))
}

fn chart_dir(root: &Path, rel: &str, overrides: &HashMap<String, String>) -> Option<String> {
    let mut dir = rel.rsplit_once('/').map(|(d, _)| d)?;
    loop {
        let chart = format!("{dir}/Chart.yaml");
        if overrides.contains_key(&chart) || root.join(&chart).is_file() {
            return Some(dir.to_string());
        }
        if dir == ROOT {
            return None;
        }
        dir = dir.rsplit_once('/')?.0;
    }
}

/// Kind and analysis unit of a file.
pub fn classify(root: &Path, rel: &str, overrides: &HashMap<String, String>) -> (&'static str, String) {
    let name = rel.rsplit('/').next().unwrap_or(rel);
    let dir = rel.rsplit_once('/').map(|(d, _)| d.to_string()).unwrap_or_default();
    if name == "fleet.yaml" {
        ("fleet", rel.to_string())
    } else if let Some(chart) = chart_dir(root, rel, overrides) {
        ("helm", chart)
    } else if crate::compose::is_compose(name) {
        ("compose", rel.to_string())
    } else if name.ends_with(".tf") || name.ends_with(".hcl") || name.ends_with(".tfvars.example") {
        ("terraform", dir)
    } else if name.ends_with(".yaml") || name.ends_with(".yml") {
        ("kubernetes", rel.to_string())
    } else {
        ("other", rel.to_string())
    }
}

pub fn list(root: &Path) -> Result<Listing, String> {
    let mut listing = Listing { files: vec![], blocked: vec![] };
    let mut stack = vec![ROOT.to_string()];
    let none = HashMap::new();
    while let Some(dir) = stack.pop() {
        let Ok(entries) = fs::read_dir(root.join(&dir)) else { continue };
        for entry in entries.flatten() {
            let rel = format!("{dir}/{}", entry.file_name().to_string_lossy());
            let Ok(kind) = entry.file_type() else { continue };
            if kind.is_symlink() {
                listing.blocked.push(format!("{rel}: collegamento simbolico ignorato"));
            } else if kind.is_dir() {
                match forbidden(&format!("{rel}/x")) {
                    Some(why) => listing.blocked.push(format!("{rel}/: {why}")),
                    None if !rel.rsplit('/').next().unwrap_or("").starts_with('.') => stack.push(rel),
                    None => {}
                }
            } else if let Some(why) = forbidden(&rel) {
                listing.blocked.push(format!("{rel}: {why}"));
            } else if allowed(&rel).is_ok() {
                let (kind, unit) = classify(root, &rel, &none);
                listing.files.push(InfraFile { path: rel, kind, unit });
                if listing.files.len() >= MAX_FILES {
                    return Err(format!("più di {MAX_FILES} file in {ROOT}/"));
                }
            }
        }
    }
    listing.files.sort_by(|a, b| a.path.cmp(&b.path));
    listing.blocked.sort();
    Ok(listing)
}

pub fn read(root: &Path, rel: &str) -> Result<FileText, String> {
    let (_, full) = resolve(root, rel)?;
    if fs::metadata(&full).map_err(io_err)?.len() as usize > MAX_BYTES {
        return Err(format!("{rel}: file oltre 2 MiB"));
    }
    let text = fs::read_to_string(&full).map_err(|_| format!("{rel}: non è un file di testo UTF-8"))?;
    Ok(FileText { revision: doc::revision(&text), text })
}

/// Secrets that block a save: literal values anywhere, plus Terraform variable defaults.
pub fn secret_findings(rel: &str, text: &str) -> Vec<Lint> {
    let mut found = secrets::scan(rel, text);
    if rel.ends_with(".tf") {
        found.extend(terraform::secret_defaults(rel, text));
    }
    found.sort_by_key(|l| l.line);
    found.dedup_by(|a, b| a.line == b.line);
    found
}

#[derive(Debug, Deserialize)]
pub struct SaveRequest {
    pub path: String,
    pub text: String,
    /// Revision read before editing; `None` creates a new file.
    pub base_revision: Option<String>,
}

/// Creates or overwrites a file. Refuses external changes since `base_revision` and
/// any literal secret. Returns the new revision.
pub fn save(root: &Path, req: SaveRequest) -> Result<String, Vec<String>> {
    let fail = |e: String| vec![e];
    let (rel, full) = resolve(root, &req.path).map_err(fail)?;
    if req.text.len() > MAX_BYTES {
        return Err(fail(format!("{rel}: file oltre 2 MiB")));
    }
    match (full.exists(), &req.base_revision) {
        (true, None) => return Err(fail(format!("{rel} esiste già"))),
        (false, Some(_)) => return Err(fail(format!("{rel} è stato rimosso fuori da Stratum: ricarica l'elenco"))),
        (true, Some(base)) => {
            let current = fs::read_to_string(&full).map_err(|e| fail(io_err(e)))?;
            if &doc::revision(&current) != base {
                return Err(fail("il file è stato modificato fuori da Stratum dopo l'apertura: ricaricalo prima di salvare".into()));
            }
        }
        (false, None) => {}
    }
    let secrets = secret_findings(&rel, &req.text);
    if !secrets.is_empty() {
        let mut errors = vec!["salvataggio bloccato: possibile segreto in chiaro. Usa un riferimento (secretKeyRef, secret manager, variabile sensitive) o un segnaposto <…>.".to_string()];
        errors.extend(secrets.iter().map(|s| format!("riga {}: {}", s.line, s.message)));
        return Err(errors);
    }
    edit::write_atomic(&full, &req.text).map_err(fail)?;
    Ok(doc::revision(&req.text))
}

/// Text of a file: the editor's unsaved buffer if given, else the file on disk.
pub fn source(root: &Path, rel: &str, overrides: &HashMap<String, String>) -> Option<String> {
    overrides.get(rel).cloned().or_else(|| {
        let (_, full) = resolve(root, rel).ok()?;
        (fs::metadata(&full).ok()?.len() as usize <= MAX_BYTES).then(|| fs::read_to_string(full).ok()).flatten()
    })
}

/// Files directly inside or below `dir` with one of `exts`, merged with unsaved buffers.
pub fn unit_files(root: &Path, dir: &str, recursive: bool, keep: impl Fn(&str) -> bool, overrides: &HashMap<String, String>) -> Vec<(String, String)> {
    let mut paths: Vec<String> = list(root).map(|l| l.files.into_iter().map(|f| f.path).collect()).unwrap_or_default();
    paths.extend(overrides.keys().cloned());
    paths.sort();
    paths.dedup();
    paths
        .into_iter()
        .filter(|p| p.strip_prefix(dir).and_then(|r| r.strip_prefix('/')).is_some_and(|r| recursive || !r.contains('/')))
        .filter(|p| keep(p))
        .filter_map(|p| source(root, &p, overrides).map(|t| (p, t)))
        .collect()
}

/// Static analysis of the unit that contains `rel`, using unsaved buffers.
pub fn analyze(root: &Path, rel: &str, overrides: &HashMap<String, String>) -> Result<Analysis, String> {
    let (rel, _) = resolve(root, rel)?;
    for path in overrides.keys() {
        resolve(root, path)?;
    }
    let (kind, unit) = classify(root, &rel, overrides);
    let mut analysis = Analysis { kind, unit: unit.clone(), findings: vec![], rendered: vec![], module: None };
    match kind {
        "helm" => {
            let files = unit_files(root, &unit, true, |_| true, overrides);
            for (path, text) in &files {
                analysis.findings.extend(secrets::scan(path, text));
            }
            let (findings, rendered) = helm::analyze(&unit, &files);
            analysis.findings.extend(findings);
            analysis.rendered = rendered;
        }
        "terraform" => {
            let files = unit_files(root, &unit, false, |p| p.ends_with(".tf"), overrides);
            for (path, text) in &files {
                analysis.findings.extend(secret_findings(path, text));
            }
            let (module, findings) = terraform::analyze(&unit, &files);
            analysis.findings.extend(findings);
            analysis.module = Some(module);
        }
        _ => {
            let text = source(root, &rel, overrides).ok_or_else(|| format!("{rel}: file non trovato"))?;
            analysis.findings.extend(secrets::scan(&rel, &text));
            match kind {
                "kubernetes" => analysis.findings.extend(k8s::lint(&rel, &text)),
                "fleet" => analysis.findings.extend(k8s::lint_fleet(&rel, &text)),
                "compose" => analysis.findings.extend(crate::compose::lint(&rel, &text)),
                _ => {}
            }
        }
    }
    let order = |s: &str| ["critical", "error", "warning", "info"].iter().position(|x| *x == s).unwrap_or(4);
    analysis.findings.sort_by(|a, b| order(&a.severity).cmp(&order(&b.severity)).then(a.file.cmp(&b.file)).then(a.line.cmp(&b.line)));
    analysis.findings.dedup();
    Ok(analysis)
}

#[derive(Debug, Serialize, Deserialize)]
pub struct TemplateInfo {
    #[serde(default)]
    pub id: String,
    pub title: String,
    pub description: String,
    /// Folder under `infrastructure/` the copy goes to, e.g. `helm`.
    pub target: String,
    /// Sources the template was checked against.
    #[serde(default)]
    pub sources: Vec<String>,
}

pub fn templates() -> Vec<TemplateInfo> {
    let mut out: Vec<TemplateInfo> = TEMPLATES
        .dirs()
        .filter_map(|d| {
            let text = d.get_file(d.path().join("template.yaml"))?.contents_utf8()?;
            let mut info: TemplateInfo = serde_norway::from_str(text).ok()?;
            info.id = d.path().to_string_lossy().to_string();
            Some(info)
        })
        .collect();
    out.sort_by(|a, b| a.title.cmp(&b.title));
    out
}

fn template_files<'a>(dir: &'a Dir<'a>, out: &mut Vec<&'a include_dir::File<'a>>) {
    out.extend(dir.files());
    for d in dir.dirs() {
        template_files(d, out);
    }
}

/// Copies a template into `infrastructure/<target>/<name>/`, never overwriting.
pub fn create_from_template(root: &Path, id: &str, name: &str) -> Result<Vec<String>, String> {
    let info = templates().into_iter().find(|t| t.id == id).ok_or("template sconosciuto")?;
    let valid = name.len() <= 50 && name.starts_with(|c: char| c.is_ascii_lowercase()) && name.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-');
    if !valid || name.ends_with('-') {
        return Err("nome non valido: minuscole, cifre e '-', inizia con una lettera (max 50)".into());
    }
    let dest = format!("{ROOT}/{}/{name}", info.target);
    if root.join(&dest).exists() {
        return Err(format!("{dest} esiste già"));
    }
    let files_dir = TEMPLATES.get_dir(Path::new(id).join("files")).ok_or("template senza file")?;
    let mut files = vec![];
    template_files(files_dir, &mut files);
    let prefix = files_dir.path();
    let mut planned = vec![];
    for f in files {
        let rel = f.path().strip_prefix(prefix).map_err(|e| e.to_string())?.to_string_lossy().replace('\\', "/").replace("__NAME__", name);
        let text = f.contents_utf8().ok_or("template non UTF-8")?.replace("__NAME__", name);
        let (rel, full) = resolve(root, &format!("{dest}/{rel}"))?;
        planned.push((rel, full, text));
    }
    for (_, full, text) in &planned {
        edit::write_atomic(full, text)?;
    }
    let mut created: Vec<String> = planned.into_iter().map(|(rel, _, _)| rel).collect();
    created.sort();
    Ok(created)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ws() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        crate::workspace::create(dir.path(), "T", crate::workspace::WorkspaceKind::Personal, false).unwrap();
        dir
    }

    fn save_new(root: &Path, path: &str, text: &str) -> Result<String, Vec<String>> {
        save(root, SaveRequest { path: path.into(), text: text.into(), base_revision: None })
    }

    #[test]
    fn paths_stay_inside_infrastructure() {
        let dir = ws();
        let root = dir.path();
        for bad in ["../x.yaml", "infrastructure/../stratum.yaml", "/etc/x.yaml", "C:/x.yaml", "runbook/x.yaml", "infrastructure", "infrastructure//x.yaml"] {
            assert!(resolve(root, bad).is_err(), "{bad}");
        }
        for blocked in ["terraform.tfstate", "a.tfstate.backup", "plan.tfplan", "prod.tfvars", ".env", ".terraform/x.tf", "tls.key", "kubeconfig", "x.exe"] {
            assert!(resolve(root, &format!("infrastructure/tf/{blocked}")).is_err(), "{blocked}");
        }
        assert!(resolve(root, "infrastructure/tf/prod.tfvars.example").is_ok());
        assert_eq!(resolve(root, "infrastructure\\k8s\\a.yaml").unwrap().0, "infrastructure/k8s/a.yaml");
    }

    #[test]
    fn save_checks_revision_creation_and_secrets() {
        let dir = ws();
        let root = dir.path();
        let rev = save_new(root, "infrastructure/k8s/a.yaml", "kind: ConfigMap\n").unwrap();
        assert!(save_new(root, "infrastructure/k8s/a.yaml", "x: 1\n").is_err(), "no blind overwrite");
        let rev2 = save(root, SaveRequest { path: "infrastructure/k8s/a.yaml".into(), text: "kind: ConfigMap\ndata: {}\n".into(), base_revision: Some(rev.clone()) }).unwrap();
        let stale = save(root, SaveRequest { path: "infrastructure/k8s/a.yaml".into(), text: "y: 2\n".into(), base_revision: Some(rev) });
        assert!(stale.unwrap_err()[0].contains("modificato fuori"));
        assert_eq!(read(root, "infrastructure/k8s/a.yaml").unwrap().revision, rev2);
        let err = save_new(root, "infrastructure/k8s/b.yaml", "db:\n  password: hunter22\n").unwrap_err();
        assert!(err[0].contains("bloccato") && err[1].contains("riga 2"), "{err:?}");
        assert!(!root.join("infrastructure/k8s/b.yaml").exists());
        let err = save_new(root, "infrastructure/tf/main.tf", "variable \"db_password\" {\n  default = \"hunter22\"\n}\n").unwrap_err();
        assert!(err.iter().any(|e| e.contains("riga 2")), "{err:?}");
    }

    #[test]
    fn listing_reports_blocked_files_and_units() {
        let dir = ws();
        let root = dir.path();
        fs::create_dir_all(root.join("infrastructure/tf/.terraform")).unwrap();
        fs::write(root.join("infrastructure/tf/terraform.tfstate"), "{}").unwrap();
        fs::write(root.join("infrastructure/tf/main.tf"), "").unwrap();
        fs::create_dir_all(root.join("infrastructure/helm/api/templates")).unwrap();
        fs::write(root.join("infrastructure/helm/api/Chart.yaml"), "apiVersion: v2\nname: api\nversion: 0.1.0\n").unwrap();
        fs::write(root.join("infrastructure/helm/api/templates/svc.yaml"), "").unwrap();
        let l = list(root).unwrap();
        assert_eq!(l.blocked.len(), 2, "{:?}", l.blocked);
        let kinds: Vec<_> = l.files.iter().map(|f| (f.path.as_str(), f.kind, f.unit.as_str())).collect();
        assert!(kinds.contains(&("infrastructure/helm/api/templates/svc.yaml", "helm", "infrastructure/helm/api")));
        assert!(kinds.contains(&("infrastructure/tf/main.tf", "terraform", "infrastructure/tf")));
    }

    /// Every shipped template is created, analysed and found clean.
    #[test]
    fn templates_are_created_and_lint_clean() {
        let dir = ws();
        let root = dir.path();
        let all = templates();
        assert!(all.len() >= 4, "{all:?}");
        for t in &all {
            let created = create_from_template(root, &t.id, "demo").unwrap();
            assert!(!created.is_empty());
            assert!(create_from_template(root, &t.id, "demo").is_err(), "never overwrite");
            for path in &created {
                let a = analyze(root, path, &HashMap::new()).unwrap();
                let bad: Vec<_> = a.findings.iter().filter(|f| f.severity != "info").collect();
                assert!(bad.is_empty(), "{} {path}: {bad:#?}", t.id);
            }
        }
        assert!(create_from_template(root, &all[0].id, "../x").is_err());
    }
}
