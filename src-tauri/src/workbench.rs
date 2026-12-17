//! Configuration Workbench backend (Stratum 3.0 M2, SPEC §12–13):
//! - Three-way merge (BASE / LOCAL / GENERATED) with persistent `.stratum/generated-base/` snapshots,
//!   safe for YAML, Docker Compose, Markdown and unrendered Helm Go templates.
//! - Five-level validation on edited drafts (syntax, schema, semantics, optional official tools via
//!   `exec::run`, security/policy) returning a deterministic `validated_hash` verified on save.
//! - Project layout profiles (`legacy`, `simple`, `helm`, `kustomize`, `gitops`, `terraform`,
//!   `monorepo`, `custom`) with variable expansion, saved workspace templates, strict path validation
//!   and optional authorized external output directories.
//! - Source-of-truth divergence analysis (model ↔ on-disk files) with supported-import pointers.
//! - Read-only Git inspection (`rev-parse`, `status`, `log`, `diff`) via `exec::run`.

use crate::infra::Lint;
use crate::{compose, config, doc, edit, exec, helm, k8s, secrets};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value as J};
use std::collections::{BTreeMap, BTreeSet, HashSet};
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

static TMP_SEQ: AtomicU64 = AtomicU64::new(1);

struct TempStage(PathBuf);
impl TempStage {
    fn new() -> Result<Self, String> {
        let seq = TMP_SEQ.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!("stratum-wb-{}-{seq}", std::process::id()));
        fs::create_dir_all(&dir).map_err(|e| format!("directory temporanea non creata: {e}"))?;
        Ok(Self(dir))
    }
    fn path(&self) -> &Path {
        &self.0
    }
}
impl Drop for TempStage {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

const BASE_DIR: &str = ".stratum/generated-base";
const LAYOUTS_FILE: &str = "stratum-layouts.json";
const MAX_DRAFT_FILES: usize = 200;
const MAX_FILE_BYTES: usize = 2 * 1024 * 1024;

// ------------------------------------------------------------------ Three-way merge (WP-2.2)

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum MergeStatus {
    NoChange,
    LocalOnly,
    GeneratedOnly,
    CleanMerge,
    Conflict,
}

#[derive(Debug, Clone, Serialize)]
pub struct MergeResult {
    pub status: MergeStatus,
    pub merged: String,
    pub conflicts: usize,
}

#[derive(Debug, Clone)]
struct EditOp {
    base_start: usize,
    base_end: usize,
    replacement: Vec<String>,
}

/// Computes longest-common-subsequence line edits transforming `base` into `target`.
fn diff_ops(base: &[&str], target: &[&str]) -> Vec<EditOp> {
    let n = base.len();
    let m = target.len();
    // Guard against quadratic blowup on huge generated blobs by falling back to whole-file op.
    if n * m > 2_000_000 {
        return if base == target {
            vec![]
        } else {
            vec![EditOp {
                base_start: 0,
                base_end: n,
                replacement: target.iter().map(|s| (*s).to_string()).collect(),
            }]
        };
    }
    let mut dp = vec![vec![0u32; m + 1]; n + 1];
    for i in (0..n).rev() {
        for j in (0..m).rev() {
            dp[i][j] = if base[i] == target[j] {
                dp[i + 1][j + 1] + 1
            } else {
                dp[i + 1][j].max(dp[i][j + 1])
            };
        }
    }
    let mut matches: Vec<(usize, usize)> = Vec::new();
    let (mut i, mut j) = (0, 0);
    while i < n && j < m {
        if base[i] == target[j] {
            matches.push((i, j));
            i += 1;
            j += 1;
        } else if dp[i + 1][j] >= dp[i][j + 1] {
            i += 1;
        } else {
            j += 1;
        }
    }
    matches.push((n, m));
    let mut ops = Vec::new();
    let (mut bi, mut ti) = (0, 0);
    for (mb, mt) in matches {
        if bi != mb || ti != mt {
            ops.push(EditOp {
                base_start: bi,
                base_end: mb,
                replacement: target[ti..mt].iter().map(|s| (*s).to_string()).collect(),
            });
        }
        bi = mb + 1;
        ti = mt + 1;
    }
    ops
}

fn split_lines(s: &str) -> Vec<&str> {
    if s.is_empty() {
        vec![]
    } else {
        s.split('\n').collect()
    }
}

/// Separates Stratum's generated header (`# Generato da Stratum...\n# stratum-hash: ...\n` or
/// `<!-- Generato da Stratum... -->\n`) from the file body so a regenerated hash never triggers
/// spurious conflicts with edits near the top of a file.
fn split_stratum_header(text: &str) -> (Option<&str>, &str) {
    if let Some(nl) = text.find('\n') {
        let first = &text[..nl];
        if first.starts_with("<!--") && first.contains("Generato da Stratum") && first.contains("stratum-hash:") {
            return (Some(&text[..=nl]), &text[nl + 1..]);
        }
        if first.starts_with("# Generato da Stratum") {
            let rest = &text[nl + 1..];
            if let Some(nl2) = rest.find('\n') {
                if rest[..nl2].starts_with("# stratum-hash:") {
                    let cut = nl + 1 + nl2 + 1;
                    return (Some(&text[..cut]), &text[cut..]);
                }
            }
        }
    }
    (None, text)
}

/// Deterministic line-level three-way merge (safe for YAML, Compose, Markdown and Helm Go templates).
pub fn merge3(base: &str, local: &str, generated: &str) -> MergeResult {
    if local == generated {
        return MergeResult { status: MergeStatus::NoChange, merged: generated.to_string(), conflicts: 0 };
    }
    let (gen_hdr, gen_body) = split_stratum_header(generated);
    let (_, base_body) = split_stratum_header(base);
    let (_, local_body) = split_stratum_header(local);
    let reattach = |body: String| match gen_hdr {
        Some(h) => format!("{h}{body}"),
        None => body,
    };
    if local_body == gen_body {
        return MergeResult { status: MergeStatus::NoChange, merged: reattach(gen_body.to_string()), conflicts: 0 };
    }
    if gen_body == base_body {
        return MergeResult { status: MergeStatus::LocalOnly, merged: reattach(local_body.to_string()), conflicts: 0 };
    }
    if local_body == base_body {
        return MergeResult { status: MergeStatus::GeneratedOnly, merged: reattach(gen_body.to_string()), conflicts: 0 };
    }

    let b = split_lines(base_body);
    let l = split_lines(local_body);
    let g = split_lines(gen_body);
    let l_ops = diff_ops(&b, &l);
    let g_ops = diff_ops(&b, &g);

    let mut out: Vec<String> = Vec::new();
    let mut conflicts = 0usize;
    let mut li = 0usize;
    let mut gi = 0usize;
    let mut pos = 0usize;

    while li < l_ops.len() || gi < g_ops.len() {
        let next_l = l_ops.get(li).map(|o| o.base_start).unwrap_or(usize::MAX);
        let next_g = g_ops.get(gi).map(|o| o.base_start).unwrap_or(usize::MAX);
        let start = next_l.min(next_g);
        if start > pos {
            out.extend(b[pos..start].iter().map(|s| (*s).to_string()));
            pos = start;
        }

        let l_from = li;
        let g_from = gi;
        let mut cluster_end;

        if next_l <= next_g {
            cluster_end = l_ops[li].base_end;
            li += 1;
        } else {
            cluster_end = g_ops[gi].base_end;
            gi += 1;
        }

        loop {
            let mut grew = false;
            while li < l_ops.len()
                && (l_ops[li].base_start < cluster_end
                    || (l_ops[li].base_start == cluster_end && l_ops[li].base_start == l_ops[li].base_end))
            {
                cluster_end = cluster_end.max(l_ops[li].base_end);
                li += 1;
                grew = true;
            }
            while gi < g_ops.len()
                && (g_ops[gi].base_start < cluster_end
                    || (g_ops[gi].base_start == cluster_end && g_ops[gi].base_start == g_ops[gi].base_end))
            {
                cluster_end = cluster_end.max(g_ops[gi].base_end);
                gi += 1;
                grew = true;
            }
            if !grew {
                break;
            }
        }

        let has_l = li > l_from;
        let has_g = gi > g_from;

        let apply_cluster = |ops: &[EditOp]| -> Vec<String> {
            let mut acc = Vec::new();
            let mut p = pos;
            for op in ops {
                if op.base_start > p {
                    acc.extend(b[p..op.base_start].iter().map(|s| (*s).to_string()));
                }
                acc.extend(op.replacement.clone());
                p = op.base_end;
            }
            if cluster_end > p {
                acc.extend(b[p..cluster_end].iter().map(|s| (*s).to_string()));
            }
            acc
        };

        match (has_l, has_g) {
            (true, false) => out.extend(apply_cluster(&l_ops[l_from..li])),
            (false, true) => out.extend(apply_cluster(&g_ops[g_from..gi])),
            (true, true) => {
                let left = apply_cluster(&l_ops[l_from..li]);
                let right = apply_cluster(&g_ops[g_from..gi]);
                if left == right {
                    out.extend(left);
                } else {
                    conflicts += 1;
                    out.push("<<<<<<< LOCAL".to_string());
                    out.extend(left);
                    out.push("=======".to_string());
                    out.extend(right);
                    out.push(">>>>>>> GENERATED".to_string());
                }
            }
            (false, false) => {}
        }
        pos = cluster_end;
    }

    if pos < b.len() {
        out.extend(b[pos..].iter().map(|s| (*s).to_string()));
    }

    let status = if conflicts > 0 { MergeStatus::Conflict } else { MergeStatus::CleanMerge };
    MergeResult { status, merged: reattach(out.join("\n")), conflicts }
}

fn base_file_path(root: &Path, rel: &str) -> PathBuf {
    let key = doc::revision(rel);
    root.join(BASE_DIR).join(format!("{key}.base"))
}

pub fn read_base(root: &Path, rel: &str) -> Option<String> {
    fs::read_to_string(base_file_path(root, rel)).ok()
}

pub fn write_base(root: &Path, rel: &str, text: &str) -> Result<(), String> {
    let path = base_file_path(root, rel);
    edit::write_atomic(&path, text)
}

// ------------------------------------------------------------------ Layout profiles & path safety (WP-2.4, WP-2.6)

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LayoutSpec {
    pub id: String,
    pub label: String,
    pub description: String,
    /// Directory pattern relative to output root; supports `${project}`, `${application}`,
    /// `${technology}`, `${environment}`, `${namespace}`, `${architecture}`, `${release}`.
    pub dir_pattern: String,
    #[serde(default)]
    pub builtin: bool,
    /// Optional per-filename or extension override directory pattern.
    #[serde(default)]
    pub mappings: BTreeMap<String, String>,
}

pub fn builtin_layouts() -> Vec<LayoutSpec> {
    vec![
        LayoutSpec {
            id: "legacy".into(),
            label: "Legacy (predefinito Stratum)".into(),
            description: "Compatibile con i workspace esistenti: infrastructure/generated/<arch>/<target>.".into(),
            dir_pattern: "infrastructure/generated/${architecture}/${technology}".into(),
            builtin: true,
            mappings: BTreeMap::new(),
        },
        LayoutSpec {
            id: "simple".into(),
            label: "Simple".into(),
            description: "Struttura essenziale per progetto singolo (k8s / compose / helm).".into(),
            dir_pattern: "infrastructure/${application}/${technology}".into(),
            builtin: true,
            mappings: BTreeMap::new(),
        },
        LayoutSpec {
            id: "helm".into(),
            label: "Helm".into(),
            description: "Chart organizzati per release sotto charts/<release>.".into(),
            dir_pattern: "infrastructure/charts/${release}".into(),
            builtin: true,
            mappings: BTreeMap::new(),
        },
        LayoutSpec {
            id: "kustomize".into(),
            label: "Kustomize".into(),
            description: "Manifest organizzati per ambiente in kustomize/overlays/<env>.".into(),
            dir_pattern: "infrastructure/kustomize/overlays/${environment}/${architecture}".into(),
            builtin: true,
            mappings: BTreeMap::new(),
        },
        LayoutSpec {
            id: "gitops".into(),
            label: "GitOps".into(),
            description: "Struttura pronta per Argo CD / Fleet per ambiente e applicazione.".into(),
            dir_pattern: "infrastructure/gitops/applications/${environment}/${release}".into(),
            builtin: true,
            mappings: BTreeMap::new(),
        },
        LayoutSpec {
            id: "terraform".into(),
            label: "Terraform".into(),
            description: "Organizzazione per ambienti sotto environments/<env>/<arch>.".into(),
            dir_pattern: "infrastructure/environments/${environment}/${architecture}".into(),
            builtin: true,
            mappings: BTreeMap::new(),
        },
        LayoutSpec {
            id: "monorepo".into(),
            label: "Monorepo".into(),
            description: "Servizi e infrastruttura separati per dominio applicativo.".into(),
            dir_pattern: "infrastructure/services/${project}/${application}/${technology}".into(),
            builtin: true,
            mappings: BTreeMap::new(),
        },
    ]
}

fn load_custom_layouts(root: &Path) -> Vec<LayoutSpec> {
    let path = root.join(LAYOUTS_FILE);
    let Ok(text) = fs::read_to_string(path) else { return vec![] };
    serde_json::from_str::<Vec<LayoutSpec>>(&text)
        .unwrap_or_default()
        .into_iter()
        .map(|mut l| {
            l.builtin = false;
            l
        })
        .collect()
}

pub fn list_layouts(root: &Path) -> Vec<LayoutSpec> {
    let mut out = builtin_layouts();
    out.extend(load_custom_layouts(root));
    out
}

pub fn save_custom_layout(root: &Path, mut layout: LayoutSpec) -> Result<Vec<LayoutSpec>, String> {
    if !edit::safe_id(&layout.id) || builtin_layouts().iter().any(|b| b.id == layout.id) {
        return Err(format!("id layout non valido o riservato: {}", layout.id));
    }
    if layout.label.trim().is_empty() || layout.label.len() > 80 {
        return Err("il nome del layout è obbligatorio (max 80 caratteri)".into());
    }
    validate_pattern(&layout.dir_pattern)?;
    for target in layout.mappings.values() {
        validate_pattern(target)?;
    }
    layout.builtin = false;
    let mut list = load_custom_layouts(root);
    if let Some(existing) = list.iter_mut().find(|l| l.id == layout.id) {
        *existing = layout;
    } else {
        list.push(layout);
    }
    let json = serde_json::to_string_pretty(&list).map_err(|e| e.to_string())?;
    edit::write_atomic(&root.join(LAYOUTS_FILE), &json)?;
    Ok(list_layouts(root))
}

pub fn delete_custom_layout(root: &Path, id: &str) -> Result<Vec<LayoutSpec>, String> {
    if builtin_layouts().iter().any(|b| b.id == id) {
        return Err("i layout predefiniti non si eliminano".into());
    }
    let mut list = load_custom_layouts(root);
    list.retain(|l| l.id != id);
    let json = serde_json::to_string_pretty(&list).map_err(|e| e.to_string())?;
    edit::write_atomic(&root.join(LAYOUTS_FILE), &json)?;
    Ok(list_layouts(root))
}

fn validate_pattern(pattern: &str) -> Result<(), String> {
    let p = pattern.trim().replace('\\', "/");
    if p.is_empty() || p.len() > 240 {
        return Err("percorso layout vuoto o troppo lungo".into());
    }
    if p.starts_with('/') || p.contains("..") || p.contains(':') || p.starts_with("//") {
        return Err(format!("percorso layout non sicuro: {pattern}"));
    }
    if p.chars().any(char::is_control) {
        return Err("caratteri di controllo non ammessi nel percorso".into());
    }
    let segs: Vec<&str> = p.split('/').collect();
    if segs.iter().any(|s| s.is_empty() || *s == "." || *s == ".git" || *s == ".stratum" || *s == ".terraform") {
        return Err(format!("segmento non ammesso nel layout: {pattern}"));
    }
    Ok(())
}

pub struct LayoutVars {
    pub project: String,
    pub application: String,
    pub technology: String,
    pub environment: String,
    pub namespace: String,
    pub architecture: String,
    pub release: String,
}

fn safe_seg(s: &str) -> String {
    let cleaned = config::slug(s);
    if cleaned.is_empty() { "default".into() } else { cleaned }
}

pub fn expand_pattern(pattern: &str, vars: &LayoutVars) -> Result<String, String> {
    validate_pattern(pattern)?;
    let replaced = pattern
        .trim()
        .replace('\\', "/")
        .replace("${project}", &safe_seg(&vars.project))
        .replace("${application}", &safe_seg(&vars.application))
        .replace("${technology}", &safe_seg(&vars.technology))
        .replace("${environment}", &safe_seg(&vars.environment))
        .replace("${namespace}", &safe_seg(&vars.namespace))
        .replace("${architecture}", &safe_seg(&vars.architecture))
        .replace("${release}", &safe_seg(&vars.release));
    if replaced.contains("${") {
        return Err(format!("variabile sconosciuta nel layout: {replaced}"));
    }
    validate_pattern(&replaced)?;
    Ok(replaced)
}

fn forbidden_output(rel: &str) -> Option<&'static str> {
    let lower = rel.to_ascii_lowercase();
    let name = lower.rsplit('/').next().unwrap_or(&lower);
    if lower.split('/').any(|c| matches!(c, ".git" | ".stratum" | ".terraform")) {
        Some("cartella riservata non scrivibile (.git / .stratum / .terraform)")
    } else if name.ends_with(".tfstate") || name.contains(".tfstate.") || name.ends_with(".tfplan") || name == "tfplan" {
        Some("state e plan Terraform possono contenere segreti: vietati")
    } else if name.ends_with(".tfvars") || name.ends_with(".tfvars.json") {
        Some("i file .tfvars possono contenere segreti: usa *.tfvars.example")
    } else if name.starts_with(".env") || name == "kubeconfig" || name.ends_with(".kubeconfig") {
        Some("file credenziali (.env / kubeconfig) vietato")
    } else if [".pem", ".key", ".p12", ".pfx", ".jks", ".keystore"].iter().any(|e| name.ends_with(e)) {
        Some("chiavi e keystore privati vietati")
    } else {
        None
    }
}

fn allowed_output_file(rel: &str) -> Result<(), String> {
    if let Some(why) = forbidden_output(rel) {
        return Err(format!("{rel}: {why}"));
    }
    let name = rel.rsplit('/').next().unwrap_or(rel);
    let lower = name.to_ascii_lowercase();
    let ext = lower.rsplit_once('.').map(|(_, e)| e).unwrap_or("");
    let ok_name = matches!(lower.as_str(), "dockerfile" | ".dockerignore" | ".helmignore" | "makefile")
        || lower.starts_with("dockerfile.")
        || lower.ends_with(".tfvars.example");
    let ok_ext = matches!(ext, "yaml" | "yml" | "json" | "tpl" | "tf" | "hcl" | "md" | "txt" | "toml" | "xml" | "properties" | "sh" | "ps1" | "sql");
    if ok_name || ok_ext {
        Ok(())
    } else {
        Err(format!("{rel}: estensione non consentita per file di configurazione"))
    }
}

/// Validates and resolves a relative output path inside an authorized root (workspace or external repo).
/// Blocks traversal, absolute/UNC paths, drive letters, symlinks/junctions and forbidden secret/state files.
pub fn resolve_output_path(base_root: &Path, rel: &str) -> Result<(String, PathBuf), String> {
    let norm = rel.trim().replace('\\', "/");
    if norm.is_empty() || norm.len() > 400 || norm.starts_with('/') || norm.starts_with("//") || norm.contains(':') || norm.chars().any(char::is_control) {
        return Err(format!("percorso non valido: {rel}"));
    }
    let parts: Vec<&str> = norm.split('/').collect();
    let normal = Path::new(&norm).components().all(|c| matches!(c, Component::Normal(_)));
    if !normal || parts.iter().any(|p| p.is_empty() || p.len() > 120) {
        return Err(format!("percorso non valido: {rel}"));
    }
    allowed_output_file(&norm)?;

    let canonical_root = base_root.canonicalize().map_err(|e| format!("cartella di destinazione non accessibile: {e}"))?;
    let full = canonical_root.join(&norm);
    // Reject symlinks/junctions anywhere along the existing prefix.
    let mut cur = canonical_root.clone();
    for part in &parts {
        cur.push(part);
        if let Ok(meta) = fs::symlink_metadata(&cur) {
            if meta.file_type().is_symlink() {
                return Err(format!("{norm}: collegamento simbolico non consentito"));
            }
        }
    }
    let mut probe = full.as_path();
    while !probe.exists() {
        probe = probe.parent().ok_or("percorso non valido")?;
    }
    let real = probe.canonicalize().map_err(|e| format!("percorso non risolvibile: {e}"))?;
    if !real.starts_with(&canonical_root) {
        return Err(format!("{norm}: il percorso esce dalla cartella autorizzata"));
    }
    Ok((norm, full))
}

/// Validates an explicitly chosen external directory outside the workspace (WP-2.6).
pub fn validate_external_dir(dir: &str) -> Result<PathBuf, String> {
    let trimmed = dir.trim();
    if trimmed.is_empty() || trimmed.starts_with("\\\\") {
        return Err("percorso cartella esterna non valido (percorsi UNC non ammessi)".into());
    }
    let p = PathBuf::from(trimmed);
    if !p.is_dir() {
        return Err(format!("la cartella esterna non esiste: {trimmed}"));
    }
    if fs::symlink_metadata(&p).is_ok_and(|m| m.file_type().is_symlink()) {
        return Err("la cartella esterna non può essere un collegamento simbolico".into());
    }
    let canon = p.canonicalize().map_err(|e| format!("cartella esterna non accessibile: {e}"))?;
    if canon.parent().is_none() {
        return Err("non è consentito scrivere nella radice del disco".into());
    }
    let lower = canon.to_string_lossy().to_ascii_lowercase();
    if lower.ends_with("\\.git") || lower.ends_with("/.git") || lower.contains("\\windows\\") || lower.ends_with("\\windows") {
        return Err("cartella di sistema o .git non autorizzata".into());
    }
    Ok(canon)
}

// ------------------------------------------------------------------ Draft types & validation (WP-2.1, WP-2.3)

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DraftFile {
    pub path: String,
    pub text: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct ToolCheck {
    pub level: u8,
    pub tool: String,
    pub command: String,
    /// `passed`, `warning`, `error`, or `not-executed`.
    pub status: &'static str,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct ValidationResult {
    pub validated_hash: String,
    pub findings: Vec<Lint>,
    pub checks: Vec<ToolCheck>,
    pub blocked: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct WorkbenchFile {
    pub path: String,
    pub text: String,
    /// `new`, `unchanged`, `update`, `conflict`, `local-only`, `clean-merge`.
    pub status: &'static str,
    pub merge_status: MergeStatus,
    pub conflicts: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub current: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub base: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub merged: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct WorkbenchPreview {
    pub target: String,
    pub layout_id: String,
    pub dir: String,
    pub files: Vec<WorkbenchFile>,
    pub orphans: Vec<String>,
    pub unknowns: Vec<String>,
    pub prerequisites: Vec<String>,
    pub skipped: Vec<(String, String)>,
    pub validation: ValidationResult,
}

#[derive(Debug, Clone, Serialize)]
pub struct WriteDraftResult {
    pub written: Vec<String>,
    pub skipped_conflicts: Vec<String>,
    pub dir: String,
    pub external: bool,
}

/// Deterministic SHA-256 over the exact file set (paths + contents) so save proves it matches validation.
pub fn draft_hash(files: &[DraftFile]) -> String {
    let mut sorted: Vec<(&str, &str)> = files.iter().map(|f| (f.path.as_str(), f.text.as_str())).collect();
    sorted.sort_by(|a, b| a.0.cmp(b.0));
    let mut buf = String::new();
    for (p, t) in sorted {
        buf.push_str(p);
        buf.push('\0');
        buf.push_str(t);
        buf.push('\x1e');
    }
    doc::revision(&buf)
}

/// Checks Kubernetes resource quantity syntax (`100m`, `128Mi`, `1Gi`, `0.5`, `500`, etc.).
pub fn valid_k8s_quantity(q: &str) -> bool {
    let q = q.trim();
    if q.is_empty() {
        return false;
    }
    let suffixes = ["Ki", "Mi", "Gi", "Ti", "Pi", "Ei", "m", "k", "M", "G", "T", "P", "E"];
    let num = suffixes.iter().find_map(|s| q.strip_suffix(s)).unwrap_or(q);
    !num.is_empty() && num.parse::<f64>().is_ok_and(|v| v.is_finite() && v >= 0.0)
}

fn check_helm_braces(file: &str, text: &str) -> Vec<Lint> {
    let mut out = vec![];
    for (idx, line) in text.lines().enumerate() {
        let opens = line.matches("{{").count();
        let closes = line.matches("}}").count();
        if opens != closes {
            out.push(Lint::new(file, idx + 1, "error", "helm-template-syntax", "parentesi Go template '{{' / '}}' non bilanciate sulla riga"));
        }
    }
    out
}

/// Level-3 enhanced Kubernetes semantic checks across a full multi-file manifest set.
fn k8s_deep_semantic(docs: &[k8s::Manifest]) -> Vec<Lint> {
    let mut out = vec![];
    let configmaps: HashSet<&str> = docs.iter().filter(|m| m.value["kind"] == "ConfigMap").filter_map(|m| m.value["metadata"]["name"].as_str()).collect();
    let secrets_defined: HashSet<&str> = docs.iter().filter(|m| m.value["kind"] == "Secret").filter_map(|m| m.value["metadata"]["name"].as_str()).collect();
    let pvcs: HashSet<&str> = docs.iter().filter(|m| m.value["kind"] == "PersistentVolumeClaim").filter_map(|m| m.value["metadata"]["name"].as_str()).collect();

    // Collect workload (labels, numeric ports, named ports) for Service targetPort verification.
    let mut workloads: Vec<(&J, HashSet<u64>, HashSet<String>)> = vec![];
    for m in docs {
        let kind = m.value["kind"].as_str().unwrap_or("");
        let (spec, labels) = match kind {
            "Pod" => (&m.value["spec"], &m.value["metadata"]["labels"]),
            "Deployment" | "StatefulSet" | "DaemonSet" | "ReplicaSet" | "Job" => (&m.value["spec"]["template"]["spec"], &m.value["spec"]["template"]["metadata"]["labels"]),
            "CronJob" => (&m.value["spec"]["jobTemplate"]["spec"]["template"]["spec"], &m.value["spec"]["jobTemplate"]["spec"]["template"]["metadata"]["labels"]),
            _ => continue,
        };
        let mut nums = HashSet::new();
        let mut names = HashSet::new();
        for c in spec["containers"].as_array().into_iter().flatten() {
            let cname = c["name"].as_str().unwrap_or("?");
            for p in c["ports"].as_array().into_iter().flatten() {
                if let Some(n) = p["containerPort"].as_u64() {
                    nums.insert(n);
                }
                if let Some(nm) = p["name"].as_str() {
                    names.insert(nm.to_string());
                }
            }
            // Resource quantity format validation.
            for section in ["requests", "limits"] {
                if let Some(map) = c["resources"][section].as_object() {
                    for (rk, rv) in map {
                        let raw = rv.as_str().map(String::from).or_else(|| rv.as_f64().map(|x| x.to_string())).unwrap_or_default();
                        if !valid_k8s_quantity(&raw) {
                            let line = m.text.lines().position(|l| l.contains(rk) && l.contains(&raw)).map_or(m.line, |i| m.line + i);
                            out.push(Lint::new(&m.file, line, "error", "resource-quantity", format!("container {cname}: quantità {section}.{rk} non valida ({raw})")));
                        }
                    }
                }
            }
            // ConfigMap / Secret references.
            for env in c["env"].as_array().into_iter().flatten() {
                if let Some(cm) = env["valueFrom"]["configMapKeyRef"]["name"].as_str() {
                    if !configmaps.contains(cm) {
                        let line = m.text.lines().position(|l| l.contains(cm)).map_or(m.line, |i| m.line + i);
                        out.push(Lint::new(&m.file, line, "warning", "configmap-ref", format!("ConfigMap '{cm}' referenziata ma non presente nell'insieme")));
                    }
                }
                if let Some(sec) = env["valueFrom"]["secretKeyRef"]["name"].as_str() {
                    if !secrets_defined.contains(sec) {
                        let line = m.text.lines().position(|l| l.contains(sec)).map_or(m.line, |i| m.line + i);
                        out.push(Lint::new(&m.file, line, "info", "secret-prerequisite", format!("Secret '{sec}' prerequisito esterno (non generato in chiaro da Stratum)")));
                    }
                }
            }
        }
        // PVC volume claim references.
        for vol in spec["volumes"].as_array().into_iter().flatten() {
            if let Some(claim) = vol["persistentVolumeClaim"]["claimName"].as_str() {
                if !pvcs.is_empty() && !pvcs.contains(claim) {
                    let line = m.text.lines().position(|l| l.contains(claim)).map_or(m.line, |i| m.line + i);
                    out.push(Lint::new(&m.file, line, "warning", "pvc-ref", format!("PVC '{claim}' non presente nell'insieme")));
                }
            }
        }
        workloads.push((labels, nums, names));
    }

    // Service targetPort consistency against matched workload containerPorts.
    for m in docs.iter().filter(|d| d.value["kind"] == "Service" && d.value["spec"]["type"] != "ExternalName") {
        let Some(selector) = m.value["spec"]["selector"].as_object().filter(|s| !s.is_empty()) else { continue };
        let matched: Vec<_> = workloads
            .iter()
            .filter(|(labels, _, _)| selector.iter().all(|(k, v)| labels.get(k) == Some(v)))
            .collect();
        if matched.is_empty() {
            continue;
        }
        for sp in m.value["spec"]["ports"].as_array().into_iter().flatten() {
            let target = &sp["targetPort"];
            if target.is_null() {
                continue;
            }
            let ok = if let Some(n) = target.as_u64() {
                matched.iter().any(|(_, nums, _)| nums.is_empty() || nums.contains(&n))
            } else if let Some(nm) = target.as_str() {
                matched.iter().any(|(_, _, names)| names.contains(nm))
            } else {
                false
            };
            if !ok {
                let svc = m.value["metadata"]["name"].as_str().unwrap_or("?");
                let line = m.text.lines().position(|l| l.contains("targetPort")).map_or(m.line, |i| m.line + i);
                out.push(Lint::new(&m.file, line, "warning", "service-target-port", format!("Service {svc}: targetPort {target} non esposto dai container selezionati")));
            }
        }
    }
    out
}

fn tool_available(program: &str) -> bool {
    let arg = match program {
        "helm" => "version",
        "kubectl" => "version",
        _ => "--version",
    };
    let args: Vec<String> = match program {
        "kubectl" => vec![arg.into(), "--client".into()],
        "helm" => vec![arg.into(), "--short".into()],
        _ => vec![arg.into()],
    };
    exec::run(program, &args, None, &[], Duration::from_secs(5)).is_ok_and(|o| o.code == Some(0))
}

fn run_level4_tools(root: &Path, target: &str, files: &[DraftFile], kube_context: Option<&str>) -> Vec<ToolCheck> {
    let mut checks = vec![];
    let tmp = match TempStage::new() {
        Ok(t) => t,
        Err(e) => {
            checks.push(ToolCheck { level: 4, tool: "staging".into(), command: "".into(), status: "error", message: e });
            return checks;
        }
    };
    for f in files {
        let rel = f.path.trim_start_matches('/');
        let dest = tmp.path().join(rel);
        if let Some(parent) = dest.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let _ = fs::write(&dest, &f.text);
    }

    match target {
        "helm" => {
            let chart_dir = files
                .iter()
                .find(|f| f.path.ends_with("/Chart.yaml") || f.path == "Chart.yaml")
                .map(|f| tmp.path().join(f.path.trim_end_matches("Chart.yaml")));
            if !tool_available("helm") {
                checks.push(ToolCheck { level: 4, tool: "helm".into(), command: "helm lint / helm template".into(), status: "not-executed", message: "helm non installato nel PATH".into() });
            } else if let Some(cdir) = chart_dir {
                let cpath = cdir.to_string_lossy().to_string();
                let args = vec!["lint".into(), cpath.clone()];
                match exec::run("helm", &args, None, &[], Duration::from_secs(30)) {
                    Ok(o) => {
                        let _ = exec::audit(root, "config", json!({ "command": "helm lint <draft>", "exit": o.code }));
                        checks.push(ToolCheck {
                            level: 4,
                            tool: "helm lint".into(),
                            command: "helm lint <chart>".into(),
                            status: if o.code == Some(0) { "passed" } else { "error" },
                            message: exec::last_lines(&o.text(), 6),
                        });
                    }
                    Err(e) => checks.push(ToolCheck { level: 4, tool: "helm lint".into(), command: "helm lint <chart>".into(), status: "not-executed", message: e }),
                }
                let targs = vec!["template".into(), "stratum-check".into(), cpath];
                match exec::run("helm", &targs, None, &[], Duration::from_secs(30)) {
                    Ok(o) => {
                        let _ = exec::audit(root, "config", json!({ "command": "helm template <draft>", "exit": o.code }));
                        checks.push(ToolCheck {
                            level: 4,
                            tool: "helm template".into(),
                            command: "helm template stratum-check <chart>".into(),
                            status: if o.code == Some(0) { "passed" } else { "error" },
                            message: if o.code == Some(0) { "render completato senza errori".into() } else { exec::last_lines(&o.text(), 6) },
                        });
                    }
                    Err(e) => checks.push(ToolCheck { level: 4, tool: "helm template".into(), command: "helm template".into(), status: "not-executed", message: e }),
                }
            } else {
                checks.push(ToolCheck { level: 4, tool: "helm".into(), command: "helm lint".into(), status: "not-executed", message: "nessun Chart.yaml nell'insieme".into() });
            }
        }
        "kubernetes" => {
            let yamls: Vec<PathBuf> = files.iter().filter(|f| f.path.ends_with(".yaml") || f.path.ends_with(".yml")).map(|f| tmp.path().join(&f.path)).collect();
            if !tool_available("kubectl") {
                checks.push(ToolCheck { level: 4, tool: "kubectl --dry-run=client".into(), command: "kubectl apply --dry-run=client -f <dir>".into(), status: "not-executed", message: "kubectl non installato nel PATH".into() });
                checks.push(ToolCheck { level: 4, tool: "kubectl --dry-run=server".into(), command: "kubectl --context <ctx> apply --dry-run=server -f <dir>".into(), status: "not-executed", message: "kubectl non installato nel PATH".into() });
            } else if let Some(first) = yamls.first().and_then(|p| p.parent()) {
                let dir_arg = first.to_string_lossy().to_string();
                let args = vec!["apply".into(), "--dry-run=client".into(), "-f".into(), dir_arg.clone()];
                match exec::run("kubectl", &args, None, &[], Duration::from_secs(30)) {
                    Ok(o) => {
                        let _ = exec::audit(root, "config", json!({ "command": "kubectl apply --dry-run=client -f <draft>", "exit": o.code }));
                        checks.push(ToolCheck {
                            level: 4,
                            tool: "kubectl --dry-run=client".into(),
                            command: "kubectl apply --dry-run=client -f <dir>".into(),
                            status: if o.code == Some(0) { "passed" } else { "error" },
                            message: exec::last_lines(&o.text(), 6),
                        });
                    }
                    Err(e) => checks.push(ToolCheck { level: 4, tool: "kubectl --dry-run=client".into(), command: "kubectl apply --dry-run=client".into(), status: "not-executed", message: e }),
                }
                if let Some(ctx) = kube_context.map(str::trim).filter(|c| !c.is_empty()) {
                    let sargs = vec!["--context".into(), ctx.into(), "apply".into(), "--dry-run=server".into(), "-f".into(), dir_arg];
                    match exec::run("kubectl", &sargs, None, &[], Duration::from_secs(30)) {
                        Ok(o) => {
                            let _ = exec::audit(root, "config", json!({ "command": format!("kubectl --context {ctx} apply --dry-run=server -f <draft>"), "exit": o.code }));
                            checks.push(ToolCheck {
                                level: 4,
                                tool: "kubectl --dry-run=server".into(),
                                command: format!("kubectl --context {ctx} apply --dry-run=server -f <dir>"),
                                status: if o.code == Some(0) { "passed" } else { "error" },
                                message: exec::last_lines(&o.text(), 6),
                            });
                        }
                        Err(e) => checks.push(ToolCheck { level: 4, tool: "kubectl --dry-run=server".into(), command: "kubectl --dry-run=server".into(), status: "not-executed", message: e }),
                    }
                } else {
                    checks.push(ToolCheck {
                        level: 4,
                        tool: "kubectl --dry-run=server".into(),
                        command: "kubectl --context <ctx> apply --dry-run=server -f <dir>".into(),
                        status: "not-executed",
                        message: "richiede selezione esplicita del contesto Kubernetes".into(),
                    });
                }
            }
        }
        _ => {
            if !tool_available("docker") {
                checks.push(ToolCheck { level: 4, tool: "docker compose config".into(), command: "docker compose config --quiet".into(), status: "not-executed", message: "docker non installato nel PATH".into() });
            } else if let Some(cf) = files.iter().find(|f| compose::is_compose(f.path.rsplit('/').next().unwrap_or(""))) {
                let full = tmp.path().join(&cf.path);
                let vars = compose::variables(&cf.text);
                let envs: Vec<(String, String)> = vars.iter().map(|v| (v.clone(), "stratum-check".to_string())).collect();
                let env_refs: Vec<(&str, &Path)> = envs.iter().map(|(k, v)| (k.as_str(), Path::new(v.as_str()))).collect();
                let args: Vec<String> = [
                    "compose",
                    "-f",
                    &full.to_string_lossy(),
                    "--project-directory",
                    &full.parent().unwrap_or(tmp.path()).to_string_lossy(),
                    "config",
                    "--quiet",
                ]
                .iter()
                .map(|s| s.to_string())
                .collect();
                match exec::run("docker", &args, None, &env_refs, Duration::from_secs(60)) {
                    Ok(o) => {
                        let _ = exec::audit(root, "config", json!({ "command": "docker compose config --quiet <draft>", "exit": o.code }));
                        checks.push(ToolCheck {
                            level: 4,
                            tool: "docker compose config".into(),
                            command: "docker compose config --quiet".into(),
                            status: if o.code == Some(0) { "passed" } else { "error" },
                            message: if o.code == Some(0) { "nessun errore".into() } else { exec::last_lines(&o.text(), 8) },
                        });
                    }
                    Err(e) => checks.push(ToolCheck { level: 4, tool: "docker compose config".into(), command: "docker compose config --quiet".into(), status: "not-executed", message: e }),
                }
            } else {
                checks.push(ToolCheck { level: 4, tool: "docker compose config".into(), command: "docker compose config --quiet".into(), status: "not-executed", message: "nessun file compose.yaml nell'insieme".into() });
            }
        }
    }
    checks
}

/// Five-level validation on an edited draft file set (WP-2.1, WP-2.3).
pub fn validate_draft(root: &Path, target: &str, files: &[DraftFile], run_tools: bool, kube_context: Option<&str>) -> Result<ValidationResult, String> {
    if files.len() > MAX_DRAFT_FILES {
        return Err(format!("troppi file nella bozza (massimo {MAX_DRAFT_FILES})"));
    }
    let mut findings: Vec<Lint> = vec![];
    let mut checks: Vec<ToolCheck> = vec![];

    // Path & Level-5 secret scanning on every file.
    for f in files {
        if f.text.len() > MAX_FILE_BYTES {
            return Err(format!("{}: file oltre 2 MiB", f.path));
        }
        allowed_output_file(&f.path)?;
        findings.extend(secrets::scan(&f.path, &f.text));
    }

    // Level 1 (Syntax) + Level 2 (Schema) + Level 3 (Semantics).
    let mut k8s_manifests: Vec<k8s::Manifest> = vec![];
    for f in files {
        let lower = f.path.to_ascii_lowercase();
        if lower.ends_with(".json") {
            if let Err(e) = serde_json::from_str::<J>(&f.text) {
                findings.push(Lint::new(&f.path, e.line().max(1), "error", "json-syntax", format!("JSON non valido: {e}")));
            }
        } else if (lower.ends_with("dockerfile") || lower.contains("/dockerfile."))
            && !f.text.lines().any(|l| l.trim_start().to_ascii_uppercase().starts_with("FROM "))
        {
            findings.push(Lint::new(&f.path, 1, "error", "dockerfile-from", "Dockerfile privo di istruzione FROM"));
        }
    }

    match target {
        "kubernetes" => {
            for f in files.iter().filter(|f| f.path.ends_with(".yaml") || f.path.ends_with(".yml")) {
                let (docs, errs) = k8s::parse_docs(&f.path, &f.text);
                findings.extend(errs);
                k8s_manifests.extend(docs);
            }
            findings.extend(k8s::lint_manifests(&k8s_manifests));
            findings.extend(k8s_deep_semantic(&k8s_manifests));
        }
        "helm" => {
            for f in files.iter().filter(|f| f.path.contains("/templates/") || f.path.ends_with(".tpl")) {
                findings.extend(check_helm_braces(&f.path, &f.text));
            }
            let chart_unit = files
                .iter()
                .find(|f| f.path.ends_with("/Chart.yaml"))
                .map(|f| f.path.trim_end_matches("/Chart.yaml").to_string())
                .unwrap_or_default();
            let sources: Vec<(String, String)> = files.iter().map(|f| (f.path.clone(), f.text.clone())).collect();
            let (helm_lints, rendered) = helm::analyze(&chart_unit, &sources);
            findings.extend(helm_lints);
            let mut rendered_docs = vec![];
            for r in &rendered {
                let (docs, _) = k8s::parse_docs(&r.template, &r.text);
                rendered_docs.extend(docs);
            }
            for mut d in k8s_deep_semantic(&rendered_docs) {
                d.rendered = true;
                findings.push(d);
            }
        }
        _ => {
            for f in files.iter().filter(|f| compose::is_compose(f.path.rsplit('/').next().unwrap_or(""))) {
                findings.extend(compose::lint(&f.path, &f.text));
            }
        }
    }

    let syntax_errs = findings.iter().filter(|f| matches!(f.rule.as_str(), "yaml" | "json-syntax" | "helm-template-syntax" | "dockerfile-from")).count();
    let schema_errs = findings.iter().filter(|f| matches!(f.rule.as_str(), "required-field" | "compose-services" | "chart-yaml")).count();
    let sem_warns = findings.iter().filter(|f| matches!(f.rule.as_str(), "service-selector" | "service-target-port" | "ingress-backend" | "configmap-ref" | "pvc-ref" | "resource-quantity" | "depends-on")).count();
    let sec_crit = findings.iter().filter(|f| f.severity == "critical").count();
    let sec_warn = findings.iter().filter(|f| matches!(f.rule.as_str(), "privileged" | "host-network" | "host-path" | "docker-socket" | "image-tag" | "secret-manifest")).count();

    checks.push(ToolCheck {
        level: 1,
        tool: "Sintassi (in-process)".into(),
        command: "parser YAML/JSON/Helm/Dockerfile".into(),
        status: if syntax_errs == 0 { "passed" } else { "error" },
        message: if syntax_errs == 0 { "nessun errore sintattico".into() } else { format!("{syntax_errs} errori di sintassi") },
    });
    checks.push(ToolCheck {
        level: 2,
        tool: "Schema (in-process)".into(),
        command: "campi obbligatori K8s/Helm/Compose".into(),
        status: if schema_errs == 0 { "passed" } else { "error" },
        message: if schema_errs == 0 { "campi obbligatori validi".into() } else { format!("{schema_errs} violazioni di schema") },
    });
    checks.push(ToolCheck {
        level: 3,
        tool: "Semantica (in-process)".into(),
        command: "selector, targetPort, riferimenti, quantità".into(),
        status: if sem_warns == 0 { "passed" } else { "warning" },
        message: if sem_warns == 0 { "nessuna incoerenza semantica rilevata".into() } else { format!("{sem_warns} rilievi semantici") },
    });
    if run_tools {
        checks.extend(run_level4_tools(root, target, files, kube_context));
    } else {
        checks.push(ToolCheck {
            level: 4,
            tool: "Tool ufficiali CLI".into(),
            command: match target {
                "helm" => "helm lint / helm template".into(),
                "kubernetes" => "kubectl --dry-run=client".into(),
                _ => "docker compose config".into(),
            },
            status: "not-executed",
            message: "esecuzione su richiesta esplicita dell'utente".into(),
        });
    }
    checks.push(ToolCheck {
        level: 5,
        tool: "Policy & Sicurezza".into(),
        command: "secrets::scan + sicurezza container/K8s".into(),
        status: if sec_crit > 0 { "error" } else if sec_warn > 0 { "warning" } else { "passed" },
        message: if sec_crit > 0 {
            format!("{sec_crit} segreti/violazioni critiche (scrittura bloccata)")
        } else if sec_warn > 0 {
            format!("{sec_warn} avvisi di sicurezza")
        } else {
            "nessun segreto rilevato".into()
        },
    });

    let blocked = findings.iter().any(|f| f.severity == "critical");
    Ok(ValidationResult { validated_hash: draft_hash(files), findings, checks, blocked })
}

// ------------------------------------------------------------------ Workbench preview & hash-verified write

fn resolve_dir_for_layout(root: &Path, id: &str, meta: &J, o: &config::Options, layout_id: Option<&str>, custom_pattern: Option<&str>, project_name: &str) -> Result<(String, String, Option<LayoutSpec>), String> {
    let lid = layout_id.unwrap_or("legacy").trim();
    let vars = LayoutVars {
        project: project_name.to_string(),
        application: meta["title"].as_str().unwrap_or(id).to_string(),
        technology: o.target.clone(),
        environment: meta["environment"].as_str().unwrap_or("dev").to_string(),
        namespace: o.namespace.clone(),
        architecture: id.to_string(),
        release: config::slug(id),
    };
    if lid == "custom" {
        let pat = custom_pattern.ok_or("specifica il percorso del layout personalizzato")?;
        let dir = expand_pattern(pat, &vars)?;
        return Ok(("custom".into(), dir, None));
    }
    let layouts = list_layouts(root);
    let spec = layouts.into_iter().find(|l| l.id == lid).ok_or_else(|| format!("layout non trovato: {lid}"))?;
    let dir = expand_pattern(&spec.dir_pattern, &vars)?;
    Ok((spec.id.clone(), dir, Some(spec)))
}

#[derive(Debug, Default, Clone)]
pub struct WorkbenchTarget<'a> {
    pub layout_id: Option<&'a str>,
    pub custom_pattern: Option<&'a str>,
    pub external_dir: Option<&'a str>,
}

pub fn preview_workbench(
    root: &Path,
    project_name: &str,
    id: &str,
    meta: &J,
    o: &config::Options,
    dest: WorkbenchTarget<'_>,
) -> Result<WorkbenchPreview, String> {
    let layout_id = dest.layout_id;
    let custom_pattern = dest.custom_pattern;
    let external_dir = dest.external_dir;
    let base_gen = config::preview(root, id, meta, o)?;
    let (resolved_layout, dir, spec) = resolve_dir_for_layout(root, id, meta, o, layout_id, custom_pattern, project_name)?;
    let target_root = match external_dir.map(str::trim).filter(|s| !s.is_empty()) {
        Some(ext) => validate_external_dir(ext)?,
        None => root.to_path_buf(),
    };

    let mut files = Vec::new();
    let old_prefix = format!("{}/", base_gen.dir);
    for f in base_gen.files {
        let rel_inside = f.path.strip_prefix(&old_prefix).unwrap_or(&f.path);
        let mapped_dir = spec
            .as_ref()
            .and_then(|s| s.mappings.get(rel_inside).or_else(|| rel_inside.rsplit_once('.').and_then(|(_, e)| s.mappings.get(&format!("*.{e}")))))
            .and_then(|pat| {
                expand_pattern(
                    pat,
                    &LayoutVars {
                        project: project_name.to_string(),
                        application: meta["title"].as_str().unwrap_or(id).to_string(),
                        technology: o.target.clone(),
                        environment: meta["environment"].as_str().unwrap_or("dev").to_string(),
                        namespace: o.namespace.clone(),
                        architecture: id.to_string(),
                        release: config::slug(id),
                    },
                )
                .ok()
            });
        let full_rel = match mapped_dir {
            Some(md) => format!("{md}/{rel_inside}"),
            None => format!("{dir}/{rel_inside}"),
        };
        let (norm_rel, disk_path) = resolve_output_path(&target_root, &full_rel)?;
        let current = fs::read_to_string(&disk_path).ok();
        let base_key = if external_dir.is_some() { format!("ext:{}:{norm_rel}", target_root.to_string_lossy()) } else { norm_rel.clone() };
        let base = read_base(root, &base_key);

        let (status, merge_status, conflicts, merged, keep_current, keep_base) = match (&current, &base) {
            (None, _) => ("new", MergeStatus::GeneratedOnly, 0, None, None, None),
            (Some(c), _) if *c == f.text => ("unchanged", MergeStatus::NoChange, 0, None, None, base),
            (Some(c), Some(b)) => {
                let mr = merge3(b, c, &f.text);
                let st = match mr.status {
                    MergeStatus::NoChange => "unchanged",
                    MergeStatus::GeneratedOnly => "update",
                    MergeStatus::LocalOnly => "conflict",
                    MergeStatus::CleanMerge => "conflict",
                    MergeStatus::Conflict => "conflict",
                };
                (st, mr.status, mr.conflicts, Some(mr.merged), Some(c.clone()), Some(b.clone()))
            }
            (Some(c), None) => {
                // Legacy file without BASE snapshot: preserve v1.5 untouched-hash rule.
                if config::is_untouched(c) == Some(true) {
                    ("update", MergeStatus::GeneratedOnly, 0, None, None, None)
                } else {
                    ("conflict", MergeStatus::Conflict, 1, None, Some(c.clone()), None)
                }
            }
        };

        files.push(WorkbenchFile {
            path: norm_rel,
            text: f.text,
            status,
            merge_status,
            conflicts,
            current: keep_current,
            base: keep_base,
            merged,
        });
    }

    let draft_files: Vec<DraftFile> = files.iter().map(|f| DraftFile { path: f.path.clone(), text: f.text.clone() }).collect();
    let validation = validate_draft(root, &o.target, &draft_files, false, None)?;

    Ok(WorkbenchPreview {
        target: o.target.clone(),
        layout_id: resolved_layout,
        dir,
        files,
        orphans: if external_dir.is_some() || layout_id.is_some_and(|l| l != "legacy") { vec![] } else { base_gen.orphans },
        unknowns: base_gen.unknowns,
        prerequisites: base_gen.prerequisites,
        skipped: base_gen.skipped,
        validation,
    })
}

/// Writes an edited, validated draft set to disk ONLY if its hash matches `validated_hash` (WP-2.1).
pub fn write_draft(
    root: &Path,
    target: &str,
    dir: &str,
    files: &[DraftFile],
    validated_hash: &str,
    overwrite: &[String],
    external_dir: Option<&str>,
) -> Result<WriteDraftResult, String> {
    let actual_hash = draft_hash(files);
    if actual_hash != validated_hash {
        return Err("il contenuto è stato modificato dopo la validazione: rivalida la bozza prima di salvare".into());
    }
    let val = validate_draft(root, target, files, false, None)?;
    if val.blocked {
        let msg = val.findings.iter().find(|f| f.severity == "critical").map(|f| format!("{} ({})", f.message, f.file)).unwrap_or_default();
        return Err(format!("scrittura bloccata per rilievo critico: {msg}"));
    }

    let (target_root, is_external) = match external_dir.map(str::trim).filter(|s| !s.is_empty()) {
        Some(ext) => (validate_external_dir(ext)?, true),
        None => (root.to_path_buf(), false),
    };

    let mut written = vec![];
    let mut skipped_conflicts = vec![];
    for f in files {
        let (norm_rel, full) = resolve_output_path(&target_root, &f.path)?;
        let base_key = if is_external { format!("ext:{}:{norm_rel}", target_root.to_string_lossy()) } else { norm_rel.clone() };
        if let Ok(existing) = fs::read_to_string(&full) {
            if existing == f.text {
                let _ = write_base(root, &base_key, &f.text);
                continue;
            }
            let base = read_base(root, &base_key);
            let locally_edited = match &base {
                Some(b) => existing != *b,
                None => config::is_untouched(&existing) != Some(true),
            };
            if locally_edited && !overwrite.contains(&norm_rel) {
                skipped_conflicts.push(norm_rel);
                continue;
            }
        }
        edit::write_atomic(&full, &f.text)?;
        // Record BASE only for untouched generated files (or first write) so user customizations stay protected.
        if config::is_untouched(&f.text) != Some(false) || read_base(root, &base_key).is_none() {
            write_base(root, &base_key, &f.text)?;
        }
        written.push(norm_rel);
    }

    let _ = exec::audit(
        root,
        "config",
        json!({ "action": "write_draft", "target": target, "dir": dir, "external": is_external, "written": written.len(), "validated_hash": validated_hash }),
    );

    Ok(WriteDraftResult { written, skipped_conflicts, dir: dir.to_string(), external: is_external })
}

// ------------------------------------------------------------------ Source of truth & divergences (WP-2.5)

#[derive(Debug, Clone, Serialize)]
pub struct DivergenceItem {
    pub path: String,
    /// `in-sync`, `model-ahead`, `local-customized`, `conflict`, `clean-merge`, `not-written`.
    pub state: &'static str,
    pub provenance: &'static str,
    pub summary: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct DivergenceReport {
    pub dir: String,
    pub items: Vec<DivergenceItem>,
    pub can_import: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub import_kind: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub import_path: Option<String>,
    pub roundtrip_note: String,
}

pub fn divergences(
    root: &Path,
    project_name: &str,
    id: &str,
    meta: &J,
    o: &config::Options,
    dest: WorkbenchTarget<'_>,
) -> Result<DivergenceReport, String> {
    let wb = preview_workbench(root, project_name, id, meta, o, dest.clone())?;
    let target_root = match dest.external_dir.map(str::trim).filter(|s| !s.is_empty()) {
        Some(ext) => validate_external_dir(ext)?,
        None => root.to_path_buf(),
    };
    let mut items = vec![];
    for f in &wb.files {
        let (state, provenance, summary) = match (f.status, f.merge_status) {
            ("new", _) => ("not-written", "model-generated", "Presente nel modello, non ancora scritto su disco."),
            ("unchanged", _) => ("in-sync", "model-generated", "Allineato fra modello architetturale e disco."),
            ("update", _) => ("model-ahead", "model-generated", "Il modello è cambiato; il file su disco non ha personalizzazioni manuali."),
            (_, MergeStatus::LocalOnly) => ("local-customized", "customized", "Personalizzato localmente su disco; il modello non è cambiato."),
            (_, MergeStatus::CleanMerge) => ("clean-merge", "customized", "Modifiche separate su modello e disco: unione automatica a 3 vie disponibile."),
            _ => ("conflict", "customized", "Divergenza su righe sovrapposte fra modello e disco: riconciliazione richiesta."),
        };
        items.push(DivergenceItem { path: f.path.clone(), state, provenance, summary: summary.into() });
    }

    // Check if on-disk files can be imported via existing supported `modelimport::import`.
    let (can_import, import_kind, import_path) = match o.target.as_str() {
        "compose" => {
            let p = wb.files.iter().find(|f| f.path.ends_with("compose.yaml")).map(|f| target_root.join(&f.path)).filter(|p| p.is_file());
            (p.is_some(), p.as_ref().map(|_| "compose".into()), p.map(|x| x.to_string_lossy().to_string()))
        }
        "helm" => {
            let p = wb.files.iter().find(|f| f.path.ends_with("/Chart.yaml")).and_then(|f| target_root.join(&f.path).parent().map(Path::to_path_buf)).filter(|p| p.is_dir());
            (p.is_some(), p.as_ref().map(|_| "helm".into()), p.map(|x| x.to_string_lossy().to_string()))
        }
        "kubernetes" => {
            let p = wb.files.iter().find(|f| f.path.ends_with(".yaml") && !f.path.ends_with("00-namespace.yaml")).map(|f| target_root.join(&f.path)).filter(|p| p.is_file());
            (p.is_some(), p.as_ref().map(|_| "kubernetes".into()), p.map(|x| x.to_string_lossy().to_string()))
        }
        _ => (false, None, None),
    };

    Ok(DivergenceReport {
        dir: wb.dir,
        items,
        can_import,
        import_kind,
        import_path,
        roundtrip_note: "L'import legge solo i costrutti supportati (servizi, workload, porte, riferimenti espliciti) in una nuova bozza AS-IS senza sovrascrivere automaticamente il modello architetturale.".into(),
    })
}

// ------------------------------------------------------------------ Read-only Git inspection (WP-2.6)

#[derive(Debug, Clone, Serialize)]
pub struct GitFileStatus {
    pub code: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct GitCommit {
    pub short_hash: String,
    pub date: String,
    pub subject: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct GitInfo {
    pub git_available: bool,
    pub is_repo: bool,
    pub root: String,
    pub branch: String,
    pub files: Vec<GitFileStatus>,
    pub commits: Vec<GitCommit>,
    pub suggested_commit_message: String,
}

fn run_git_readonly(dir: &Path, subargs: &[&str]) -> Result<exec::Output, String> {
    let mut args = vec!["-C".to_string(), dir.to_string_lossy().to_string()];
    args.extend(subargs.iter().map(|s| (*s).to_string()));
    exec::run("git", &args, None, &[], Duration::from_secs(10))
}

pub fn git_status(workspace: &Path, external_dir: Option<&str>) -> Result<GitInfo, String> {
    let dir = match external_dir.map(str::trim).filter(|s| !s.is_empty()) {
        Some(ext) => validate_external_dir(ext)?,
        None => workspace.to_path_buf(),
    };
    let check = match run_git_readonly(&dir, &["rev-parse", "--is-inside-work-tree"]) {
        Ok(o) => o,
        Err(_) => {
            return Ok(GitInfo {
                git_available: false,
                is_repo: false,
                root: dir.to_string_lossy().to_string(),
                branch: String::new(),
                files: vec![],
                commits: vec![],
                suggested_commit_message: String::new(),
            });
        }
    };
    if check.code != Some(0) || check.stdout.trim() != "true" {
        return Ok(GitInfo {
            git_available: true,
            is_repo: false,
            root: dir.to_string_lossy().to_string(),
            branch: String::new(),
            files: vec![],
            commits: vec![],
            suggested_commit_message: String::new(),
        });
    }

    let branch = run_git_readonly(&dir, &["rev-parse", "--abbrev-ref", "HEAD"])
        .ok()
        .filter(|o| o.code == Some(0))
        .map(|o| o.stdout.trim().to_string())
        .unwrap_or_else(|| "HEAD".into());

    let mut files = vec![];
    if let Ok(st) = run_git_readonly(&dir, &["status", "--porcelain=v1"]) {
        if st.code == Some(0) {
            for line in st.stdout.lines() {
                if line.len() >= 4 {
                    files.push(GitFileStatus { code: line[..2].trim().to_string(), path: line[3..].trim().to_string() });
                }
            }
        }
    }

    let mut commits = vec![];
    if let Ok(log) = run_git_readonly(&dir, &["log", "-n", "10", "--format=%h%x1f%ad%x1f%s", "--date=short"]) {
        if log.code == Some(0) {
            for line in log.stdout.lines() {
                let mut parts = line.split('\x1f');
                if let (Some(h), Some(d), Some(s)) = (parts.next(), parts.next(), parts.next()) {
                    commits.push(GitCommit { short_hash: h.into(), date: d.into(), subject: s.into() });
                }
            }
        }
    }

    let suggested = if files.is_empty() {
        String::new()
    } else {
        let areas: BTreeSet<&str> = files.iter().map(|f| f.path.split('/').next().unwrap_or("config")).collect();
        let scope = areas.into_iter().take(2).collect::<Vec<_>>().join(",");
        format!("chore({scope}): update {} configuration file(s)", files.len())
    };

    Ok(GitInfo {
        git_available: true,
        is_repo: true,
        root: dir.to_string_lossy().to_string(),
        branch,
        files,
        commits,
        suggested_commit_message: suggested,
    })
}

pub fn git_diff(workspace: &Path, external_dir: Option<&str>, file: &str) -> Result<String, String> {
    let dir = match external_dir.map(str::trim).filter(|s| !s.is_empty()) {
        Some(ext) => validate_external_dir(ext)?,
        None => workspace.to_path_buf(),
    };
    let clean = file.trim().replace('\\', "/");
    if clean.is_empty() || clean.starts_with('-') || clean.contains("..") || clean.chars().any(char::is_control) {
        return Err("percorso file Git non valido".into());
    }
    let out = run_git_readonly(&dir, &["diff", "--", &clean])?;
    if out.code != Some(0) {
        return Err(exec::last_lines(&out.text(), 6));
    }
    Ok(out.stdout)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    // Golden tests for 3-way merge (WP-2.2): no-change, local-only, generated-only, clean-merge, conflict.
    #[test]
    fn three_way_merge_golden_cases_including_helm_templates() {
        let base = "apiVersion: apps/v1\nkind: Deployment\nspec:\n  replicas: {{ .Values.workloads.api.replicas }}\n  template:\n    spec:\n      containers:\n        - name: api\n          image: {{ .Values.image.registry }}/api:1.0.0\n          ports:\n            - containerPort: 8080";

        // 1. No change
        let r = merge3(base, base, base);
        assert_eq!(r.status, MergeStatus::NoChange);
        assert_eq!(r.conflicts, 0);

        // 2. Local only (user added annotation/comment; model unchanged)
        let local_only = base.replace("kind: Deployment", "kind: Deployment\n# nota operativa locale");
        let r = merge3(base, &local_only, base);
        assert_eq!(r.status, MergeStatus::LocalOnly);
        assert_eq!(r.merged, local_only);

        // 3. Generated only (model updated port; user untouched)
        let gen_only = base.replace("containerPort: 8080", "containerPort: 9090");
        let r = merge3(base, base, &gen_only);
        assert_eq!(r.status, MergeStatus::GeneratedOnly);
        assert_eq!(r.merged, gen_only);

        // 4. Clean merge (disjoint edits on Helm Go template)
        let r = merge3(base, &local_only, &gen_only);
        assert_eq!(r.status, MergeStatus::CleanMerge);
        assert_eq!(r.conflicts, 0);
        assert!(r.merged.contains("# nota operativa locale"));
        assert!(r.merged.contains("containerPort: 9090"));
        assert!(r.merged.contains("{{ .Values.workloads.api.replicas }}"));

        // 5. Conflict (both modified containerPort differently)
        let local_port = base.replace("containerPort: 8080", "containerPort: 8443");
        let r = merge3(base, &local_port, &gen_only);
        assert_eq!(r.status, MergeStatus::Conflict);
        assert_eq!(r.conflicts, 1);
        assert!(r.merged.contains("<<<<<<< LOCAL\n            - containerPort: 8443\n=======\n            - containerPort: 9090\n>>>>>>> GENERATED"));

        // 6. Regenerated # stratum-hash header never conflicts with a top-of-file local comment.
        let h_base = "# Generato da Stratum dall'architettura arch-1: note\n# stratum-hash: 1111111111111111\nname: arch-1\nport: 8080\n";
        let h_local = "# Generato da Stratum dall'architettura arch-1: note\n# stratum-hash: 1111111111111111\n# local-ops-note\nname: arch-1\nport: 8080\n";
        let h_gen = "# Generato da Stratum dall'architettura arch-1: note\n# stratum-hash: 2222222222222222\nname: arch-1\nport: 9090\n";
        let rh = merge3(h_base, h_local, h_gen);
        assert_eq!(rh.status, MergeStatus::CleanMerge);
        assert_eq!(rh.conflicts, 0);
        assert!(rh.merged.contains("# stratum-hash: 2222222222222222"));
        assert!(rh.merged.contains("# local-ops-note"));
        assert!(rh.merged.contains("port: 9090"));
    }

    #[test]
    fn layout_expansion_and_path_validation_block_unsafe_targets() {
        let dir = tempfile::tempdir().unwrap();
        let vars = LayoutVars {
            project: "My App".into(),
            application: "Orders API".into(),
            technology: "helm".into(),
            environment: "prod".into(),
            namespace: "orders".into(),
            architecture: "arch-1".into(),
            release: "orders-rel".into(),
        };
        assert_eq!(expand_pattern("infrastructure/gitops/${environment}/${release}", &vars).unwrap(), "infrastructure/gitops/prod/orders-rel");
        assert!(expand_pattern("../outside/${environment}", &vars).is_err());
        assert!(expand_pattern("/etc/${environment}", &vars).is_err());
        assert!(expand_pattern("infrastructure/${unknown_var}", &vars).is_err());

        assert!(resolve_output_path(dir.path(), "infrastructure/k8s/api.yaml").is_ok());
        assert!(resolve_output_path(dir.path(), "../escape.yaml").is_err());
        assert!(resolve_output_path(dir.path(), ".git/config").is_err());
        assert!(resolve_output_path(dir.path(), "infrastructure/.env").is_err());
        assert!(resolve_output_path(dir.path(), "infrastructure/terraform.tfstate").is_err());
        assert!(resolve_output_path(dir.path(), "C:/Windows/win.ini").is_err());
    }

    #[test]
    fn draft_validation_checks_edited_content_and_hash_guards_write() {
        let dir = tempfile::tempdir().unwrap();
        let good = vec![DraftFile {
            path: "infrastructure/k8s/api.yaml".into(),
            text: "apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: api\nspec:\n  replicas: 2\n  selector:\n    matchLabels: {app: api}\n  template:\n    metadata:\n      labels: {app: api}\n    spec:\n      containers:\n        - name: api\n          image: ghcr.io/acme/api:1.2.0\n          ports:\n            - containerPort: 8080\n          resources:\n            requests: {cpu: 100m, memory: 128Mi}\n            limits: {memory: 256Mi}\n          readinessProbe: {httpGet: {path: /ready, port: 8080}}\n---\napiVersion: v1\nkind: Service\nmetadata:\n  name: api\nspec:\n  selector: {app: api}\n  ports:\n    - port: 80\n      targetPort: 9999\n".into(),
        }];
        let val = validate_draft(dir.path(), "kubernetes", &good, false, None).unwrap();
        assert!(!val.blocked);
        assert!(val.findings.iter().any(|f| f.rule == "service-target-port"), "mismatch targetPort must be caught: {:?}", val.findings);

        // Tampered hash refused at write time!
        let err = write_draft(dir.path(), "kubernetes", "infrastructure/k8s", &good, "wrong-hash", &[], None).unwrap_err();
        assert!(err.contains("modificato dopo la validazione"), "{err}");

        // Valid hash writes cleanly and records BASE snapshot for future 3-way merge.
        let res = write_draft(dir.path(), "kubernetes", "infrastructure/k8s", &good, &val.validated_hash, &[], None).unwrap();
        assert_eq!(res.written, vec!["infrastructure/k8s/api.yaml"]);
        assert!(read_base(dir.path(), "infrastructure/k8s/api.yaml").is_some());

        // Bad resource quantity & secret block save.
        let bad = vec![DraftFile {
            path: "infrastructure/k8s/bad.yaml".into(),
            text: "apiVersion: v1\nkind: Pod\nmetadata:\n  name: x\nspec:\n  containers:\n    - name: c\n      image: ghcr.io/acme/c:1.0\n      env:\n        - name: API_KEY\n          value: AKIA1234567890ABCDEF\n      resources:\n        limits: {memory: 256megabytes}\n".into(),
        }];
        let vbad = validate_draft(dir.path(), "kubernetes", &bad, false, None).unwrap();
        assert!(vbad.blocked);
        assert!(vbad.findings.iter().any(|f| f.rule == "resource-quantity"));
        assert!(write_draft(dir.path(), "kubernetes", "infrastructure/k8s", &bad, &vbad.validated_hash, &[], None).is_err());
    }

    #[test]
    fn custom_layouts_and_workbench_preview_work_with_external_dir_and_divergences() {
        let ws = tempfile::tempdir().unwrap();
        let ext = tempfile::tempdir().unwrap();
        let custom = LayoutSpec {
            id: "team-gitops".into(),
            label: "Team GitOps".into(),
            description: "Test".into(),
            dir_pattern: "deploy/${environment}/${architecture}".into(),
            builtin: false,
            mappings: BTreeMap::new(),
        };
        let list = save_custom_layout(ws.path(), custom).unwrap();
        assert!(list.iter().any(|l| l.id == "team-gitops"));

        let meta = json!({
            "id": "arch-1", "title": "Ordini", "environment": "staging",
            "nodes": [
                {"id": "api", "name": "Orders API", "element_type": "container", "component": "nodejs-api", "properties": {"port": 8080}, "facts": {"replicas": 2, "exposure": "public"}},
                {"id": "db", "name": "Orders DB", "element_type": "container", "component": "postgresql"}
            ],
            "relationships": [{"id": "r1", "source": "api", "target": "db", "label": "SQL", "kind": "database"}]
        });
        let opts = config::Options { target: "compose".into(), namespace: "orders".into(), registry: "registry.example.invalid".into(), tag: "1.0.0".into() };
        let target = WorkbenchTarget { layout_id: Some("team-gitops"), custom_pattern: None, external_dir: Some(ext.path().to_str().unwrap()) };
        let wb = preview_workbench(ws.path(), "Shop", "arch-1", &meta, &opts, target.clone()).unwrap();
        assert_eq!(wb.dir, "deploy/staging/arch-1");
        let drafts: Vec<DraftFile> = wb.files.iter().map(|f| DraftFile { path: f.path.clone(), text: f.text.clone() }).collect();
        let wr = write_draft(ws.path(), "compose", &wb.dir, &drafts, &wb.validation.validated_hash, &[], Some(ext.path().to_str().unwrap())).unwrap();
        assert!(wr.external);
        assert!(ext.path().join("deploy/staging/arch-1/compose.yaml").is_file());

        // Local customization triggers divergence report with supported compose import pointer.
        let cpath = ext.path().join("deploy/staging/arch-1/compose.yaml");
        let edited = fs::read_to_string(&cpath).unwrap().replace("unless-stopped", "always");
        fs::write(&cpath, edited).unwrap();
        let div = divergences(ws.path(), "Shop", "arch-1", &meta, &opts, target).unwrap();
        assert!(div.can_import && div.import_kind.as_deref() == Some("compose"));
        assert!(div.items.iter().any(|i| i.path.ends_with("compose.yaml") && i.state == "local-customized"));

        assert!(delete_custom_layout(ws.path(), "team-gitops").unwrap().iter().all(|l| l.id != "team-gitops"));
    }

    #[test]
    fn git_status_reads_real_repo_without_mutating() {
        let dir = tempfile::tempdir().unwrap();
        // Outside a git repo: cleanly reports is_repo = false.
        let info = git_status(dir.path(), None).unwrap();
        assert!(!info.is_repo);
        // Inside the Stratum repository itself: reads branch & recent commits read-only.
        let repo_root = Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap();
        let repo = git_status(repo_root, None).unwrap();
        if repo.git_available {
            assert!(repo.is_repo);
            assert!(!repo.branch.is_empty());
            assert!(!repo.commits.is_empty());
        }
    }
}
