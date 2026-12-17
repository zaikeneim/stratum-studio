//! Technology Packs (Stratum 3.0 M3, AD-025, SPEC §6, §7.2, §23, §32.5):
//!
//! Single unified content engine extending AD-020:
//! - Bundled packs live in `content/packs/<id>/` (one `include_dir!`), preserving every pre-M3 ID.
//! - Workspace packs in `<workspace>/packs/<id>/` add custom technologies or override bundled packs.
//! - Purely declarative: NEVER executes scripts during load, install, update, import, or indexing.
//! - Enforces path traversal, symlink/junction, archive size/count, executable extension, secret,
//!   URL, schema, dependency, duplicate ID, reference, and SHA-256 integrity checks.
//! - Workspace activation is stored in `stratum.yaml` (`packs: [...]`, optional for v1.x/v2.x
//!   compatibility); deactivating a pack NEVER deletes user customizations or invalidates existing
//!   architectures; local updates save rollback snapshots in `packs/.history/<id>/` (included in workspace backups).

use crate::commands::{self, Tech};
use crate::doc::{self, Doc};
use crate::edit;
use crate::infra::TemplateInfo;
use crate::lab::{self, Lab};
use crate::palette::{self, Category, Component};
use crate::runbook;
use crate::secrets;
use crate::workspace::{io_err, Manifest, Workspace, MANIFEST};
use include_dir::{include_dir, Dir};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Component as PathComponent, Path};
use std::sync::{Arc, LazyLock, Mutex, RwLock};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

static BUNDLED_DIR: Dir = include_dir!("$CARGO_MANIFEST_DIR/../content/packs");

pub const PACKS_DIR: &str = "packs";
/// Rollback snapshots live next to the packs, not in `.stratum/`: backups skip `.stratum/` (a rebuildable
/// cache), and a restored workspace must still be able to roll back. The loader ignores dot-folders in `packs/`.
const HISTORY_DIR: &str = "packs/.history";
const CHECKSUM_FILE: &str = "STRATUM-PACK-CHECKSUM.sha256";

pub const API_VERSION: &str = "stratum.io/v1";
pub const KIND: &str = "TechnologyPack";
pub const SCHEMA_VERSION: u32 = 1;
pub const CURRENT_STRATUM_VERSION: &str = env!("CARGO_PKG_VERSION");

const MAX_FILES_PER_PACK: usize = 500;
const MAX_FILE_BYTES: usize = 2 * 1024 * 1024;
const MAX_PACK_BYTES: usize = 16 * 1024 * 1024;

pub const PACK_CATEGORIES: &[&str] = &[
    "containers-and-orchestration",
    "infrastructure-as-code",
    "cloud",
    "databases",
    "messaging",
    "application-engineering",
    "identity-and-access",
    "observability",
    "software-quality",
    "operating-systems-and-networking",
    "platform-and-reliability",
    "custom",
];

pub const VALIDATION_STATUSES: &[&str] = &[
    "draft",
    "documentation-verified",
    "lab-validated",
    "review-required",
];

const FORBIDDEN_EXTS: &[&str] = &[
    "sh", "bash", "zsh", "fish", "ksh", "ps1", "psm1", "psd1", "bat", "cmd", "exe", "dll", "so",
    "dylib", "msi", "com", "vbs", "wsf", "js", "mjs", "cjs", "ts", "py", "pyc", "rb", "pl", "php",
    "jar", "class", "wasm", "bin", "elf", "pem", "key", "p12", "pfx", "jks", "keystore", "tfstate",
    "tfvars", "tfplan", "env",
];

const ALLOWED_EXTS: &[&str] = &["yaml", "yml", "md", "json", "tpl", "txt", "tf", "hcl"];

const CATEGORY_ORDER: &[(&str, &str)] = &[
    ("infrastructure", "Infrastructure"),
    ("kubernetes", "Kubernetes"),
    ("application", "Application"),
    ("data", "Data & Messaging"),
    ("platform", "Platform Engineering"),
    ("observability-security", "Observability & Security"),
    ("identity-and-access", "Identity & Access"),
];

// ------------------------------------------------------------------ SHA-256 (FIPS 180-4, zero deps)

const SHA256_K: [u32; 64] = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

pub fn sha256_hex(data: &[u8]) -> String {
    let mut h: [u32; 8] = [
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
        0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
    ];
    let bit_len = (data.len() as u64) * 8;
    let mut padded = Vec::with_capacity(data.len() + 72);
    padded.extend_from_slice(data);
    padded.push(0x80);
    while (padded.len() % 64) != 56 {
        padded.push(0);
    }
    padded.extend_from_slice(&bit_len.to_be_bytes());

    for chunk in padded.as_chunks::<64>().0 {
        let mut w = [0u32; 64];
        for i in 0..16 {
            w[i] = u32::from_be_bytes([chunk[i * 4], chunk[i * 4 + 1], chunk[i * 4 + 2], chunk[i * 4 + 3]]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16].wrapping_add(s0).wrapping_add(w[i - 7]).wrapping_add(s1);
        }
        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut hh] = h;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let t1 = hh.wrapping_add(s1).wrapping_add(ch).wrapping_add(SHA256_K[i]).wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let t2 = s0.wrapping_add(maj);
            hh = g;
            g = f;
            f = e;
            e = d.wrapping_add(t1);
            d = c;
            c = b;
            b = a;
            a = t1.wrapping_add(t2);
        }
        for (slot, delta) in h.iter_mut().zip([a, b, c, d, e, f, g, hh]) {
            *slot = slot.wrapping_add(delta);
        }
    }
    let mut out = String::with_capacity(64);
    for word in h {
        use std::fmt::Write as _;
        let _ = write!(out, "{word:08x}");
    }
    out
}

fn content_hash_of(files: &BTreeMap<String, Vec<u8>>) -> String {
    let mut buf = Vec::new();
    for (path, bytes) in files {
        buf.extend_from_slice(path.as_bytes());
        buf.push(0);
        buf.extend_from_slice(&(bytes.len() as u64).to_be_bytes());
        buf.extend_from_slice(bytes);
        buf.push(b'\n');
    }
    sha256_hex(&buf)
}

// ------------------------------------------------------------------ Schema types

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct PackManifest {
    #[serde(rename = "apiVersion")]
    pub api_version: String,
    pub kind: String,
    pub metadata: PackMetadata,
    pub spec: PackSpec,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct PackMetadata {
    pub id: String,
    pub name: String,
    pub description: String,
    pub category: String,
    #[serde(rename = "packVersion")]
    pub pack_version: String,
    #[serde(rename = "schemaVersion")]
    pub schema_version: u32,
    #[serde(rename = "minStratumVersion")]
    pub min_stratum_version: String,
    #[serde(rename = "contentVersion")]
    pub content_version: String,
    pub author: String,
    pub license: String,
    #[serde(rename = "validationStatus")]
    pub validation_status: String,
    #[serde(rename = "defaultActive", default)]
    pub default_active: bool,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct PackSpec {
    pub documentation: PackDocs,
    #[serde(rename = "supportedVersions", default)]
    pub supported_versions: Vec<SupportedVersion>,
    #[serde(default)]
    pub capabilities: PackCapabilities,
    #[serde(default)]
    pub integrations: Vec<String>,
    #[serde(default)]
    pub dependencies: Vec<String>,
    #[serde(default)]
    pub content: PackContentPaths,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct PackDocs {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub homepage: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub official: Option<String>,
    #[serde(default)]
    pub sections: Vec<DocSection>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct DocSection {
    pub title: String,
    pub url: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct SupportedVersion {
    pub version: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    #[serde(rename = "verifiedAt", default, skip_serializing_if = "Option::is_none")]
    pub verified_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct PackCapabilities {
    #[serde(default)]
    pub architecture: bool,
    #[serde(default)]
    pub academy: bool,
    #[serde(default)]
    pub glossary: bool,
    #[serde(default)]
    pub commands: bool,
    #[serde(default)]
    pub runbooks: bool,
    #[serde(default)]
    pub troubleshooting: bool,
    #[serde(default)]
    pub incidents: bool,
    #[serde(default)]
    pub docker: bool,
    #[serde(default)]
    pub kubernetes: bool,
    #[serde(default)]
    pub helm: bool,
    #[serde(default)]
    pub observability: bool,
    #[serde(default)]
    pub backup: bool,
    #[serde(rename = "disasterRecovery", default)]
    pub disaster_recovery: bool,
    #[serde(default)]
    pub labs: bool,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct PackContentPaths {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub components: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub commands: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub academy: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub glossary: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub runbooks: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub troubleshooting: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub incidents: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub templates: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub labs: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum PackSource {
    Bundled,
    Workspace,
    WorkspaceOverride,
}

pub type TemplateBundle = (TemplateInfo, Vec<(String, String)>);

#[derive(Debug, Clone)]
pub struct PackTemplate {
    pub info: TemplateInfo,
    pub files: Vec<(String, String)>,
}

#[derive(Debug, Clone)]
pub struct PackLab {
    pub lab: Lab,
    pub files: BTreeMap<String, String>,
}

#[derive(Debug, Clone)]
pub struct LoadedPack {
    pub manifest: PackManifest,
    pub source: PackSource,
    pub content_hash: String,
    /// True only when the pack carried a `STRATUM-PACK-CHECKSUM.sha256` that matched its content.
    /// A checksum detects corruption and tampering after export; it does not prove who authored the pack.
    pub checksum_verified: bool,
    pub file_count: usize,
    pub total_bytes: usize,
    pub raw_files: BTreeMap<String, Vec<u8>>,
    pub components: Vec<Category>,
    pub commands: Vec<Tech>,
    pub docs: Vec<Doc>,
    pub runbooks: Vec<Doc>,
    pub templates: Vec<PackTemplate>,
    pub labs: Vec<PackLab>,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct PackCounts {
    pub components: usize,
    pub commands: usize,
    pub tracks: usize,
    pub lessons: usize,
    pub terms: usize,
    pub runbooks: usize,
    pub templates: usize,
    pub labs: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct PackSnapshot {
    pub snapshot_id: String,
    pub pack_version: String,
    pub content_hash: String,
    pub saved_at: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct PackSummary {
    pub id: String,
    pub name: String,
    pub description: String,
    pub category: String,
    pub pack_version: String,
    pub schema_version: u32,
    pub min_stratum_version: String,
    pub content_version: String,
    pub author: String,
    pub license: String,
    pub validation_status: String,
    pub source: PackSource,
    pub active: bool,
    pub default_active: bool,
    pub compatible: bool,
    pub content_hash: String,
    pub checksum_verified: bool,
    pub file_count: usize,
    pub total_bytes: usize,
    pub capabilities: PackCapabilities,
    pub dependencies: Vec<String>,
    pub integrations: Vec<String>,
    pub counts: PackCounts,
    pub warnings: Vec<String>,
    pub history_count: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct PackIssue {
    pub pack_id: String,
    pub error: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct CatalogResponse {
    pub stratum_version: String,
    pub packs: Vec<PackSummary>,
    pub issues: Vec<PackIssue>,
    pub categories: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct NamedItem {
    pub id: String,
    pub title: String,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct PackDetail {
    pub summary: PackSummary,
    pub documentation: PackDocs,
    pub supported_versions: Vec<SupportedVersion>,
    pub components: Vec<NamedItem>,
    pub commands: Vec<NamedItem>,
    pub tracks: Vec<NamedItem>,
    pub lessons: Vec<NamedItem>,
    pub terms: Vec<NamedItem>,
    pub runbooks: Vec<NamedItem>,
    pub templates: Vec<NamedItem>,
    pub labs: Vec<NamedItem>,
    pub history: Vec<PackSnapshot>,
}

#[derive(Debug, Clone, Serialize)]
pub struct CoverageItem {
    pub key: String,
    pub label: String,
    pub present: bool,
    pub count: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct CoverageSummary {
    pub covered: usize,
    pub total: usize,
    pub items: Vec<CoverageItem>,
}

#[derive(Debug, Clone, Serialize)]
pub struct DependencyStatus {
    pub id: String,
    pub installed: bool,
    pub active: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct BackupStatusItem {
    pub id: String,
    pub title: String,
    pub asset: String,
    pub last_test: Option<String>,
    pub status: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct TechnologyDashboard {
    pub detail: PackDetail,
    pub dependencies: Vec<DependencyStatus>,
    pub coverage: CoverageSummary,
    pub workspace_versions: Vec<String>,
    pub linked_assets: Vec<NamedItem>,
    pub linked_architectures: Vec<NamedItem>,
    pub linked_runbooks: Vec<NamedItem>,
    pub linked_risks: Vec<NamedItem>,
    pub linked_backups: Vec<BackupStatusItem>,
    pub linked_slos: Vec<NamedItem>,
    pub customized_docs: Vec<NamedItem>,
    pub compatibility_warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ExportPackResult {
    pub path: String,
    pub files: usize,
    pub bytes: usize,
    pub content_hash: String,
}

// ------------------------------------------------------------------ Pack Builder types (WP-3.6)

#[derive(Debug, Clone, Deserialize)]
pub struct BuilderComponent {
    pub id: String,
    pub title: String,
    pub element_type: String,
    pub asset_type: Option<String>,
    pub technology: String,
    #[serde(default)]
    pub port: Option<u16>,
    #[serde(default)]
    pub protocol: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct BuilderConcept {
    pub id: String,
    pub title: String,
    pub summary: String,
    pub example: String,
    pub operational_relevance: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct BuilderCommand {
    pub id: String,
    pub title: String,
    pub operation: String,
    pub purpose: String,
    pub argv: Vec<String>,
    pub risk: String,
    #[serde(default)]
    pub rollback: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct BuilderRunbook {
    pub id: String,
    pub title: String,
    pub domain: String,
    pub category: String,
    pub risk: String,
    pub purpose: String,
    pub procedure: String,
    pub rollback: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct PackBuilderRequest {
    pub id: String,
    pub name: String,
    pub description: String,
    pub category: String,
    pub author: String,
    pub license: String,
    #[serde(default)]
    pub homepage: Option<String>,
    #[serde(default)]
    pub official_docs: Option<String>,
    #[serde(default)]
    pub supported_versions: Vec<SupportedVersion>,
    #[serde(default)]
    pub dependencies: Vec<String>,
    #[serde(default)]
    pub integrations: Vec<String>,
    #[serde(default)]
    pub components: Vec<BuilderComponent>,
    #[serde(default)]
    pub concepts: Vec<BuilderConcept>,
    #[serde(default)]
    pub commands: Vec<BuilderCommand>,
    #[serde(default)]
    pub runbooks: Vec<BuilderRunbook>,
    #[serde(default)]
    pub activate: bool,
}

// ------------------------------------------------------------------ Security & path validation

fn check_pack_id(id: &str) -> Result<(), String> {
    let ok = !id.is_empty()
        && id.len() <= 60
        && id.starts_with(|c: char| c.is_ascii_lowercase())
        && !id.ends_with('-')
        && id.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-');
    if !ok {
        return Err(format!("id pack non valido '{id}': ammesse minuscole, cifre e '-', inizia con lettera (max 60)"));
    }
    Ok(())
}

pub fn validate_pack_rel_path(rel: &str) -> Result<String, String> {
    let norm = rel.replace('\\', "/");
    if norm.is_empty() || norm.len() > 300 || norm.starts_with('/') || norm.ends_with('/') {
        return Err(format!("percorso pack non valido: '{rel}'"));
    }
    if norm.contains('\0') || norm.chars().any(char::is_control) || norm.contains(':') {
        return Err(format!("percorso pack contiene caratteri non ammessi: '{rel}'"));
    }
    let parts: Vec<&str> = norm.split('/').collect();
    for p in &parts {
        if p.is_empty() || *p == "." || *p == ".." {
            return Err(format!("path traversal bloccato nel pack: '{rel}'"));
        }
        let lower = p.to_ascii_lowercase();
        if matches!(lower.as_str(), ".git" | ".stratum" | ".terraform" | "kubeconfig") || lower.starts_with(".env") {
            return Err(format!("file o cartella sensibile bloccata nel pack: '{rel}'"));
        }
    }
    if !Path::new(&norm).components().all(|c| matches!(c, PathComponent::Normal(_))) {
        return Err(format!("percorso non relativo bloccato nel pack: '{rel}'"));
    }
    let file_name = parts.last().copied().unwrap_or("").to_ascii_lowercase();
    if file_name == CHECKSUM_FILE.to_ascii_lowercase() {
        return Ok(norm);
    }
    if file_name == "dockerfile" || file_name == ".dockerignore" || file_name == ".helmignore" || file_name == "license" || file_name == "notice" || file_name.ends_with(".tfvars.example") {
        return Ok(norm);
    }
    if file_name.ends_with(".kubeconfig") || file_name.contains(".tfstate.") {
        return Err(format!("file sensibile bloccato nel pack: '{rel}'"));
    }
    let ext = file_name.rsplit_once('.').map(|(_, e)| e).unwrap_or("");
    if FORBIDDEN_EXTS.contains(&ext) {
        return Err(format!("file eseguibile, script o credenziale non ammesso nei Technology Pack: '{rel}'"));
    }
    if !ALLOWED_EXTS.contains(&ext) {
        return Err(format!("estensione file non ammessa nei Technology Pack: '{rel}' (ammessi: yaml, yml, md, json, tpl, txt, tf, hcl, Dockerfile, .dockerignore, .helmignore, LICENSE)"));
    }
    Ok(norm)
}

fn check_https_url(label: &str, url: &str) -> Result<(), String> {
    let trimmed = url.trim();
    if !trimmed.starts_with("https://") || trimmed.len() <= 10 || trimmed.chars().any(char::is_whitespace) || trimmed.chars().any(char::is_control) {
        return Err(format!("{label}: richiesto un URL https:// valido (ricevuto '{url}')"));
    }
    Ok(())
}

fn check_content_dir_rel(label: &str, dir: &str) -> Result<String, String> {
    let norm = dir.trim().replace('\\', "/");
    let trimmed = norm.trim_end_matches('/');
    if trimmed.is_empty() || trimmed.starts_with('/') || trimmed.contains(':') || trimmed.contains("..") {
        return Err(format!("spec.content.{label}: percorso relativo non valido '{dir}'"));
    }
    if !Path::new(trimmed).components().all(|c| matches!(c, PathComponent::Normal(_))) {
        return Err(format!("spec.content.{label}: percorso relativo non valido '{dir}'"));
    }
    Ok(format!("{trimmed}/"))
}

fn is_compatible_stratum(min_version: &str) -> bool {
    match (edit::parse_semver(min_version), edit::parse_semver(CURRENT_STRATUM_VERSION)) {
        (Some(min), Some(cur)) => cur >= min,
        _ => false,
    }
}

fn validate_manifest(m: &PackManifest, expected_id: Option<&str>) -> Result<(), String> {
    if m.api_version != API_VERSION {
        return Err(format!("apiVersion '{}' non supportata (attesa '{API_VERSION}')", m.api_version));
    }
    if m.kind != KIND {
        return Err(format!("kind '{}' non valido (atteso '{KIND}')", m.kind));
    }
    check_pack_id(&m.metadata.id)?;
    if let Some(exp) = expected_id {
        if m.metadata.id != exp {
            return Err(format!("metadata.id '{}' non coincide con la cartella del pack '{exp}'", m.metadata.id));
        }
    }
    if m.metadata.name.trim().is_empty() || m.metadata.name.chars().count() > 80 {
        return Err("metadata.name obbligatorio (max 80 caratteri)".into());
    }
    if m.metadata.description.trim().is_empty() || m.metadata.description.chars().count() > 400 {
        return Err("metadata.description obbligatoria (max 400 caratteri)".into());
    }
    if !PACK_CATEGORIES.contains(&m.metadata.category.as_str()) {
        return Err(format!("metadata.category '{}' non valida (ammesse: {})", m.metadata.category, PACK_CATEGORIES.join(", ")));
    }
    if m.metadata.schema_version != SCHEMA_VERSION {
        return Err(format!("metadata.schemaVersion {} non supportata (attesa {SCHEMA_VERSION})", m.metadata.schema_version));
    }
    for (field, val) in [
        ("packVersion", &m.metadata.pack_version),
        ("minStratumVersion", &m.metadata.min_stratum_version),
        ("contentVersion", &m.metadata.content_version),
    ] {
        if edit::parse_semver(val).is_none() {
            return Err(format!("metadata.{field} '{val}' deve essere semver x.y.z"));
        }
    }
    if m.metadata.author.trim().is_empty() || m.metadata.license.trim().is_empty() {
        return Err("metadata.author e metadata.license sono obbligatori".into());
    }
    if !VALIDATION_STATUSES.contains(&m.metadata.validation_status.as_str()) {
        return Err(format!("metadata.validationStatus '{}' non valido", m.metadata.validation_status));
    }
    if let Some(u) = &m.spec.documentation.homepage {
        check_https_url("spec.documentation.homepage", u)?;
    }
    if let Some(u) = &m.spec.documentation.official {
        check_https_url("spec.documentation.official", u)?;
    }
    for s in &m.spec.documentation.sections {
        if s.title.trim().is_empty() {
            return Err("spec.documentation.sections: title obbligatorio".into());
        }
        check_https_url(&format!("spec.documentation.sections[{}]", s.title), &s.url)?;
    }
    for sv in &m.spec.supported_versions {
        if sv.version.trim().is_empty() || sv.version.len() > 60 {
            return Err("spec.supportedVersions: version non valida".into());
        }
        if let Some(d) = &sv.verified_at {
            if !edit::is_date(d) {
                return Err(format!("spec.supportedVersions[{}].verifiedAt deve essere YYYY-MM-DD", sv.version));
            }
        }
        if let Some(u) = &sv.source {
            check_https_url(&format!("spec.supportedVersions[{}].source", sv.version), u)?;
        }
    }
    for dep in &m.spec.dependencies {
        check_pack_id(dep)?;
        if dep == &m.metadata.id {
            return Err("un pack non può dipendere da sé stesso".into());
        }
    }
    for intg in &m.spec.integrations {
        check_pack_id(intg)?;
    }
    Ok(())
}

// ------------------------------------------------------------------ Core declarative parser

fn collect_embedded_files(dir: &Dir<'_>, base: &Path, out: &mut BTreeMap<String, Vec<u8>>) -> Result<(), String> {
    for f in dir.files() {
        let rel = f
            .path()
            .strip_prefix(base)
            .map_err(|e| e.to_string())?
            .to_string_lossy()
            .replace('\\', "/");
        let norm = validate_pack_rel_path(&rel)?;
        let bytes = f.contents();
        if bytes.len() > MAX_FILE_BYTES {
            return Err(format!("{norm}: supera il limite di 2 MiB"));
        }
        out.insert(norm, bytes.to_vec());
    }
    for sub in dir.dirs() {
        collect_embedded_files(sub, base, out)?;
    }
    Ok(())
}

fn collect_fs_files(pack_root: &Path, dir: &Path, out: &mut BTreeMap<String, Vec<u8>>, total_bytes: &mut usize) -> Result<(), String> {
    let canonical_root = pack_root.canonicalize().map_err(io_err)?;
    let mut entries: Vec<_> = fs::read_dir(dir).map_err(io_err)?.collect::<Result<_, _>>().map_err(io_err)?;
    entries.sort_by_key(|e| e.file_name());
    for entry in entries {
        let path = entry.path();
        let meta = fs::symlink_metadata(&path).map_err(io_err)?;
        if meta.file_type().is_symlink() {
            return Err(format!("collegamento simbolico bloccato nel pack: {}", path.display()));
        }
        if meta.is_dir() {
            let canonical_dir = path.canonicalize().map_err(io_err)?;
            if !canonical_dir.starts_with(&canonical_root) {
                return Err(format!("directory fuori dal perimetro del pack: {}", path.display()));
            }
            let dir_name = entry.file_name().to_string_lossy().to_ascii_lowercase();
            if matches!(dir_name.as_str(), ".git" | ".stratum" | ".terraform") {
                return Err(format!("cartella sensibile bloccata nel pack: {dir_name}"));
            }
            collect_fs_files(pack_root, &path, out, total_bytes)?;
        } else if meta.is_file() {
            if out.len() >= MAX_FILES_PER_PACK {
                return Err(format!("il pack supera il limite massimo di {MAX_FILES_PER_PACK} file"));
            }
            let len = meta.len() as usize;
            if len > MAX_FILE_BYTES {
                return Err(format!("{}: supera il limite di 2 MiB", path.display()));
            }
            *total_bytes += len;
            if *total_bytes > MAX_PACK_BYTES {
                return Err(format!("il pack supera il limite massimo di {} MiB", MAX_PACK_BYTES / (1024 * 1024)));
            }
            let rel = path
                .strip_prefix(pack_root)
                .map_err(|e| e.to_string())?
                .to_string_lossy()
                .replace('\\', "/");
            let norm = validate_pack_rel_path(&rel)?;
            let canonical_file = path.canonicalize().map_err(io_err)?;
            if !canonical_file.starts_with(&canonical_root) {
                return Err(format!("file fuori dal perimetro del pack: {rel}"));
            }
            let bytes = fs::read(&path).map_err(io_err)?;
            out.insert(norm, bytes);
        }
    }
    Ok(())
}

fn parse_pack_from_files(
    raw_files: BTreeMap<String, Vec<u8>>,
    source: PackSource,
    expected_id: Option<&str>,
    scan_secrets: bool,
) -> Result<LoadedPack, String> {
    if raw_files.len() > MAX_FILES_PER_PACK {
        return Err(format!("il pack supera il limite di {MAX_FILES_PER_PACK} file"));
    }
    let total_bytes: usize = raw_files.values().map(Vec::len).sum();
    if total_bytes > MAX_PACK_BYTES {
        return Err(format!("il pack supera il limite di {} MiB", MAX_PACK_BYTES / (1024 * 1024)));
    }
    for (rel, bytes) in &raw_files {
        validate_pack_rel_path(rel)?;
        if bytes.len() > MAX_FILE_BYTES {
            return Err(format!("{rel}: supera il limite di 2 MiB"));
        }
    }

    let manifest_bytes = raw_files
        .get("pack.yaml")
        .ok_or_else(|| "pack.yaml mancante nella radice del Technology Pack".to_string())?;
    let manifest_text = std::str::from_utf8(manifest_bytes).map_err(|_| "pack.yaml: non UTF-8".to_string())?;
    let manifest: PackManifest = serde_norway::from_str(manifest_text).map_err(|e| format!("pack.yaml non valido: {e}"))?;
    validate_manifest(&manifest, expected_id)?;

    // Verify optional checksum file if present in an imported bundle (excluding the checksum file itself from hash).
    let mut hashed_files = raw_files.clone();
    let declared_checksum = hashed_files.remove(CHECKSUM_FILE);
    let content_hash = content_hash_of(&hashed_files);
    let mut checksum_verified = false;
    if let Some(chk_bytes) = declared_checksum {
        let chk_text = std::str::from_utf8(&chk_bytes).map_err(|_| format!("{CHECKSUM_FILE}: non UTF-8"))?;
        let expected_hash = chk_text
            .lines()
            .find_map(|l| l.strip_prefix("sha256="))
            .map(str::trim)
            .ok_or_else(|| format!("{CHECKSUM_FILE}: riga sha256= mancante, impossibile verificare l'integrità"))?;
        if expected_hash != content_hash {
            return Err(format!(
                "integrità SHA-256 non valida per il pack '{}': atteso {expected_hash}, calcolato {content_hash}",
                manifest.metadata.id
            ));
        }
        checksum_verified = true;
    }

    if scan_secrets {
        for (rel, bytes) in &hashed_files {
            let text = std::str::from_utf8(bytes).map_err(|_| format!("{rel}: file binario o non UTF-8 non ammesso nei pack"))?;
            let found = secrets::scan(rel, text);
            if !found.is_empty() {
                return Err(format!(
                    "pack '{}' bloccato per possibile segreto in chiaro in {rel} (riga {}: {})",
                    manifest.metadata.id, found[0].line, found[0].message
                ));
            }
        }
    }

    let pack_id = &manifest.metadata.id;
    let mut warnings = Vec::new();
    if manifest.metadata.validation_status == "draft" {
        warnings.push("Contenuto in stato bozza (draft): richiede revisione prima della promozione.".into());
    }
    if !is_compatible_stratum(&manifest.metadata.min_stratum_version) {
        warnings.push(format!(
            "Richiede Stratum >= {} (versione corrente {}).",
            manifest.metadata.min_stratum_version, CURRENT_STRATUM_VERSION
        ));
    }

    // 1. Components
    let mut components = Vec::new();
    if let Some(dir) = &manifest.spec.content.components {
        let prefix = check_content_dir_rel("components", dir)?;
        for (rel, bytes) in hashed_files.iter().filter(|(p, _)| p.starts_with(&prefix) && p.ends_with(".yaml")) {
            let text = std::str::from_utf8(bytes).map_err(|_| format!("{pack_id}/{rel}: non UTF-8"))?;
            let cat: Category = serde_norway::from_str(text).map_err(|e| format!("{pack_id}/{rel}: {e}"))?;
            components.push(cat);
        }
    }

    // 2. Commands
    let mut commands = Vec::new();
    if let Some(dir) = &manifest.spec.content.commands {
        let prefix = check_content_dir_rel("commands", dir)?;
        for (rel, bytes) in hashed_files.iter().filter(|(p, _)| p.starts_with(&prefix) && p.ends_with(".yaml")) {
            let text = std::str::from_utf8(bytes).map_err(|_| format!("{pack_id}/{rel}: non UTF-8"))?;
            let mut tech: Tech = serde_norway::from_str(text).map_err(|e| format!("{pack_id}/{rel}: {e}"))?;
            for cmd in &mut tech.commands {
                cmd.tech = tech.tech.clone();
            }
            commands.push(tech);
        }
    }

    // 3. Knowledge docs (academy + glossary)
    let mut docs = Vec::new();
    let doc_prefix = match source {
        PackSource::Bundled => format!("bundled/packs/{pack_id}/"),
        PackSource::Workspace | PackSource::WorkspaceOverride => format!("packs/{pack_id}/"),
    };
    for (label, maybe_dir, allowed_kinds) in [
        ("academy", &manifest.spec.content.academy, &["track", "lesson"][..]),
        ("glossary", &manifest.spec.content.glossary, &["term"][..]),
    ] {
        if let Some(dir) = maybe_dir {
            let prefix = check_content_dir_rel(label, dir)?;
            for (rel, bytes) in hashed_files.iter().filter(|(p, _)| p.starts_with(&prefix) && p.ends_with(".md")) {
                let text = std::str::from_utf8(bytes).map_err(|_| format!("{pack_id}/{rel}: non UTF-8"))?;
                let vpath = format!("{doc_prefix}{rel}");
                let d = doc::parse(&vpath, text).map_err(|e| format!("{pack_id}/{rel}: {}", e.join("; ")))?;
                if !allowed_kinds.contains(&d.kind.as_str()) {
                    return Err(format!("{pack_id}/{rel}: kind '{}' non ammesso in {label}/", d.kind));
                }
                docs.push(d);
            }
        }
    }

    // 4. Universal runbooks / troubleshooting / incidents
    let mut runbooks = Vec::new();
    let rb_prefix = match source {
        PackSource::Bundled => format!("library/{pack_id}/"),
        PackSource::Workspace | PackSource::WorkspaceOverride => format!("packs/{pack_id}/"),
    };
    for (label, maybe_dir) in [
        ("runbooks", &manifest.spec.content.runbooks),
        ("troubleshooting", &manifest.spec.content.troubleshooting),
        ("incidents", &manifest.spec.content.incidents),
    ] {
        if let Some(dir) = maybe_dir {
            let prefix = check_content_dir_rel(label, dir)?;
            for (rel, bytes) in hashed_files.iter().filter(|(p, _)| p.starts_with(&prefix) && p.ends_with(".md")) {
                let text = std::str::from_utf8(bytes).map_err(|_| format!("{pack_id}/{rel}: non UTF-8"))?;
                let vpath = format!("{rb_prefix}{rel}");
                let mut d = doc::parse(&vpath, text).map_err(|e| format!("{pack_id}/{rel}: {}", e.join("; ")))?;
                d.revision = doc::revision(text);
                runbook::check_library_doc(&d).map_err(|e| format!("{pack_id}/{rel}: {e}"))?;
                runbooks.push(d);
            }
        }
    }

    // 5. Infrastructure templates
    let mut templates = Vec::new();
    if let Some(dir) = &manifest.spec.content.templates {
        let prefix = check_content_dir_rel("templates", dir)?;
        let mut tmpl_ids: BTreeSet<String> = BTreeSet::new();
        for rel in hashed_files.keys() {
            if let Some(rest) = rel.strip_prefix(&prefix) {
                if let Some((tid, _)) = rest.split_once('/') {
                    tmpl_ids.insert(tid.to_string());
                }
            }
        }
        for tid in tmpl_ids {
            let t_yaml_path = format!("{prefix}{tid}/template.yaml");
            let t_bytes = hashed_files
                .get(&t_yaml_path)
                .ok_or_else(|| format!("{pack_id}/{t_yaml_path}: template.yaml mancante"))?;
            let t_text = std::str::from_utf8(t_bytes).map_err(|_| format!("{pack_id}/{t_yaml_path}: non UTF-8"))?;
            let mut info: TemplateInfo = serde_norway::from_str(t_text).map_err(|e| format!("{pack_id}/{t_yaml_path}: {e}"))?;
            info.id = tid.clone();
            let files_prefix = format!("{prefix}{tid}/files/");
            let mut files = Vec::new();
            for (rel, bytes) in hashed_files.iter().filter(|(p, _)| p.starts_with(&files_prefix)) {
                let sub = rel.strip_prefix(&files_prefix).unwrap().to_string();
                let txt = std::str::from_utf8(bytes).map_err(|_| format!("{pack_id}/{rel}: non UTF-8"))?;
                files.push((sub, txt.to_string()));
            }
            if files.is_empty() {
                return Err(format!("{pack_id}/{prefix}{tid}: nessun file in files/"));
            }
            templates.push(PackTemplate { info, files });
        }
    }

    // 6. Labs
    let mut labs = Vec::new();
    if let Some(dir) = &manifest.spec.content.labs {
        let prefix = check_content_dir_rel("labs", dir)?;
        let mut lab_ids: BTreeSet<String> = BTreeSet::new();
        for rel in hashed_files.keys() {
            if let Some(rest) = rel.strip_prefix(&prefix) {
                if let Some((lid, _)) = rest.split_once('/') {
                    lab_ids.insert(lid.to_string());
                }
            }
        }
        for lid in lab_ids {
            let lab_prefix = format!("{prefix}{lid}/");
            let mut lab_files: BTreeMap<String, String> = BTreeMap::new();
            for (rel, bytes) in hashed_files.iter().filter(|(p, _)| p.starts_with(&lab_prefix)) {
                let name = rel.strip_prefix(&lab_prefix).unwrap().to_string();
                let txt = std::str::from_utf8(bytes).map_err(|_| format!("{pack_id}/{rel}: non UTF-8"))?;
                lab_files.insert(name, txt.to_string());
            }
            let lab_yaml = lab_files
                .get("lab.yaml")
                .ok_or_else(|| format!("{pack_id}/{lab_prefix}lab.yaml mancante"))?;
            let mut lab_def: Lab = serde_norway::from_str(lab_yaml).map_err(|e| format!("{pack_id}/{lab_prefix}lab.yaml: {e}"))?;
            lab_def.guide = lab_files.get("guide.md").cloned().unwrap_or_default();
            let errors = lab::validate(&lab_def, |name| lab_files.get(name).cloned());
            if !errors.is_empty() {
                return Err(format!("{pack_id}/{lab_prefix}: {}", errors.join("; ")));
            }
            labs.push(PackLab { lab: lab_def, files: lab_files });
        }
    }

    // Per-pack internal uniqueness checks
    let mut seen_docs = HashSet::new();
    for d in docs.iter().chain(runbooks.iter()) {
        if !seen_docs.insert(d.id.as_str()) {
            return Err(format!("pack '{pack_id}': id documento duplicato '{}'", d.id));
        }
    }
    let mut seen_comps = HashSet::new();
    for comp in components.iter().flat_map(|c| &c.components) {
        if !seen_comps.insert(comp.id.as_str()) {
            return Err(format!("pack '{pack_id}': id componente duplicato '{}'", comp.id));
        }
    }
    let mut seen_cmds = HashSet::new();
    for cmd in commands.iter().flat_map(|t| &t.commands) {
        if !seen_cmds.insert(cmd.id.as_str()) {
            return Err(format!("pack '{pack_id}': id comando duplicato '{}'", cmd.id));
        }
    }

    // Warn if a declared capability has zero content in the pack
    let caps = &manifest.spec.capabilities;
    if caps.architecture && components.iter().all(|c| c.components.is_empty()) {
        warnings.push("Capability 'architecture' dichiarata ma nessun componente presente.".into());
    }
    if caps.commands && commands.iter().all(|t| t.commands.is_empty()) {
        warnings.push("Capability 'commands' dichiarata ma nessun comando presente.".into());
    }
    if caps.academy && !docs.iter().any(|d| d.kind == "track" || d.kind == "lesson") {
        warnings.push("Capability 'academy' dichiarata ma nessuna lezione presente.".into());
    }
    if caps.glossary && !docs.iter().any(|d| d.kind == "term") {
        warnings.push("Capability 'glossary' dichiarata ma nessun termine presente.".into());
    }
    if caps.runbooks && runbooks.is_empty() {
        warnings.push("Capability 'runbooks' dichiarata ma nessun runbook presente.".into());
    }
    if caps.labs && labs.is_empty() {
        warnings.push("Capability 'labs' dichiarata ma nessun laboratorio presente.".into());
    }

    docs.sort_by(|a, b| a.path.cmp(&b.path));
    runbooks.sort_by(|a, b| a.id.cmp(&b.id));
    let file_count = hashed_files.len();

    Ok(LoadedPack {
        manifest,
        source,
        content_hash,
        checksum_verified,
        file_count,
        total_bytes,
        raw_files: hashed_files,
        components,
        commands,
        docs,
        runbooks,
        templates,
        labs,
        warnings,
    })
}

// ------------------------------------------------------------------ Bundled packs singleton

static BUNDLED_PACKS: LazyLock<Result<Vec<LoadedPack>, String>> = LazyLock::new(load_bundled_packs);
#[cfg(test)]
static DEFAULT_DOCS: LazyLock<Result<Vec<Doc>, String>> = LazyLock::new(|| {
    let packs = bundled_packs()?;
    let mut out: Vec<Doc> = packs
        .iter()
        .filter(|p| p.manifest.metadata.default_active)
        .flat_map(|p| p.docs.clone())
        .collect();
    out.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(out)
});
static DEFAULT_PALETTE: LazyLock<Result<Vec<Category>, String>> = LazyLock::new(|| {
    let packs = bundled_packs()?;
    let active: Vec<&LoadedPack> = packs.iter().filter(|p| p.manifest.metadata.default_active).collect();
    Ok(merge_categories(&active))
});
static ALL_BUNDLED_COMPONENTS: LazyLock<Result<Vec<Component>, String>> = LazyLock::new(|| {
    let packs = bundled_packs()?;
    Ok(packs.iter().flat_map(|p| p.components.iter().flat_map(|c| c.components.clone())).collect())
});
static DEFAULT_COMMANDS: LazyLock<Result<Vec<Tech>, String>> = LazyLock::new(|| {
    let packs = bundled_packs()?;
    let active: Vec<&LoadedPack> = packs.iter().filter(|p| p.manifest.metadata.default_active).collect();
    Ok(merge_commands(&active))
});
static ALL_BUNDLED_COMMANDS: LazyLock<Result<Vec<Tech>, String>> = LazyLock::new(load_all_bundled_commands);

/// Loads all bundled pack command catalogs directly from `BUNDLED_DIR` without touching `BUNDLED_PACKS`,
/// breaking the dependency cycle when bundled runbooks validate `decision_tree` command references.
fn load_all_bundled_commands() -> Result<Vec<Tech>, String> {
    let mut dirs: Vec<&Dir<'_>> = BUNDLED_DIR.dirs().collect();
    dirs.sort_by_key(|d| d.path());
    let mut by_tech: BTreeMap<String, Tech> = BTreeMap::new();
    for dir in dirs {
        let Some(cmd_dir) = dir.get_dir(dir.path().join("commands")) else { continue };
        let mut files: Vec<_> = cmd_dir
            .files()
            .filter(|f| f.path().extension().is_some_and(|e| e == "yaml"))
            .collect();
        files.sort_by_key(|f| f.path());
        for f in files {
            let path = f.path().display().to_string();
            let text = f.contents_utf8().ok_or_else(|| format!("{path}: non UTF-8"))?;
            let mut tech: Tech = serde_norway::from_str(text).map_err(|e| format!("{path}: {e}"))?;
            for c in &mut tech.commands {
                c.tech = tech.tech.clone();
            }
            let entry = by_tech.entry(tech.tech.clone()).or_insert_with(|| Tech {
                tech: tech.tech.clone(),
                title: tech.title.clone(),
                commands: Vec::new(),
            });
            entry.commands.extend(tech.commands);
        }
    }
    let out: Vec<Tech> = by_tech.into_values().collect();
    commands::validate_techs(&out)?;
    Ok(out)
}
static DEFAULT_RUNBOOKS: LazyLock<Result<Vec<Doc>, String>> = LazyLock::new(|| {
    let packs = bundled_packs()?;
    let mut out: Vec<Doc> = packs
        .iter()
        .filter(|p| p.manifest.metadata.default_active)
        .flat_map(|p| p.runbooks.clone())
        .collect();
    out.sort_by(|a, b| a.id.cmp(&b.id));
    Ok(out)
});
static ALL_BUNDLED_RUNBOOKS: LazyLock<Result<Vec<Doc>, String>> = LazyLock::new(|| {
    let packs = bundled_packs()?;
    let mut out: Vec<Doc> = packs.iter().flat_map(|p| p.runbooks.clone()).collect();
    out.sort_by(|a, b| a.id.cmp(&b.id));
    Ok(out)
});

/// Cache of custom workspace pack components so `palette::check_node` recognizes components from
/// custom workspace packs while a workspace is open (without changing `doc::parse` signatures).
static WORKSPACE_COMPONENTS: LazyLock<RwLock<Vec<Component>>> = LazyLock::new(|| RwLock::new(Vec::new()));

pub fn find_workspace_component(id: &str) -> Option<Component> {
    WORKSPACE_COMPONENTS.read().ok()?.iter().find(|c| c.id == id).cloned()
}

/// Only components of workspace packs that are active count: an architecture must not validate against a
/// pack the workspace has switched off.
fn sync_workspace_components(packs: &[LoadedPack], active_ids: &[String]) {
    if let Ok(mut guard) = WORKSPACE_COMPONENTS.write() {
        *guard = packs
            .iter()
            .filter(|p| p.source != PackSource::Bundled && active_ids.contains(&p.manifest.metadata.id))
            .flat_map(|p| p.components.iter().flat_map(|c| c.components.clone()))
            .collect();
    }
}

fn load_bundled_packs() -> Result<Vec<LoadedPack>, String> {
    let mut dirs: Vec<&Dir<'_>> = BUNDLED_DIR.dirs().collect();
    dirs.sort_by_key(|d| d.path());
    let mut packs = Vec::new();
    for dir in dirs {
        let id = dir
            .path()
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or_else(|| format!("cartella pack non valida: {}", dir.path().display()))?;
        let mut raw = BTreeMap::new();
        collect_embedded_files(dir, dir.path(), &mut raw)?;
        let pack = parse_pack_from_files(raw, PackSource::Bundled, Some(id), false)?;
        packs.push(pack);
    }
    validate_pack_set(&packs)?;
    Ok(packs)
}

fn validate_pack_set(packs: &[LoadedPack]) -> Result<(), String> {
    let mut pack_ids = HashSet::new();
    for p in packs {
        if !pack_ids.insert(p.manifest.metadata.id.as_str()) {
            return Err(format!("id Technology Pack duplicato: {}", p.manifest.metadata.id));
        }
    }
    // Validate commands collectively (so `next` references across packs resolve cleanly).
    let all_refs: Vec<&LoadedPack> = packs.iter().collect();
    let merged_cmds = merge_commands(&all_refs);
    commands::validate_techs(&merged_cmds)?;
    let known_techs: HashSet<&str> = merged_cmds.iter().map(|t| t.tech.as_str()).collect();

    // Validate components collectively (unique IDs, valid commands refs, valid property schemas).
    let merged_cats = merge_categories(&all_refs);
    palette::validate_categories(&merged_cats, &known_techs)?;

    // Validate unique IDs across docs, runbooks, templates, labs.
    let mut doc_ids: HashMap<&str, &str> = HashMap::new();
    for d in packs.iter().flat_map(|p| &p.docs) {
        if doc_ids.insert(d.id.as_str(), d.kind.as_str()).is_some() {
            return Err(format!("id documento duplicato tra i pack: {}", d.id));
        }
    }
    let mut rb_ids = HashSet::new();
    for rb in packs.iter().flat_map(|p| &p.runbooks) {
        if !rb_ids.insert(rb.id.as_str()) {
            return Err(format!("id runbook duplicato tra i pack: {}", rb.id));
        }
    }
    let mut tmpl_ids = HashSet::new();
    for t in packs.iter().flat_map(|p| &p.templates) {
        if !tmpl_ids.insert(t.info.id.as_str()) {
            return Err(format!("id template duplicato tra i pack: {}", t.info.id));
        }
    }
    let mut lab_ids = HashSet::new();
    for l in packs.iter().flat_map(|p| &p.labs) {
        if !lab_ids.insert(l.lab.id.as_str()) {
            return Err(format!("id laboratorio duplicato tra i pack: {}", l.lab.id));
        }
    }
    // Validate cross-doc references (tracks & links) within the combined pack set.
    for d in packs.iter().flat_map(|p| &p.docs) {
        if d.kind == "lesson" {
            let track = d.meta["track"].as_str().unwrap_or_default();
            if doc_ids.get(track) != Some(&"track") {
                return Err(format!("{}: track inesistente '{track}'", d.path));
            }
        }
        for link in d.meta["links"].as_array().into_iter().flatten().filter_map(|v| v.as_str()) {
            if !doc_ids.contains_key(link) && !rb_ids.contains(link) {
                return Err(format!("{}: link '{link}' senza destinazione nei pack", d.path));
            }
        }
    }
    Ok(())
}

pub fn merge_categories(packs: &[&LoadedPack]) -> Vec<Category> {
    let mut by_cat: BTreeMap<String, (String, u32, Vec<Component>)> = BTreeMap::new();
    for p in packs {
        for c in &p.components {
            let entry = by_cat
                .entry(c.category.clone())
                .or_insert_with(|| (c.title.clone(), c.version, Vec::new()));
            entry.1 = entry.1.max(c.version);
            entry.2.extend(c.components.clone());
        }
    }
    let mut out = Vec::new();
    for (cat_id, default_title) in CATEGORY_ORDER {
        if let Some((title, version, components)) = by_cat.remove(*cat_id) {
            out.push(Category {
                category: (*cat_id).to_string(),
                title: if title.is_empty() { (*default_title).to_string() } else { title },
                version,
                components,
            });
        }
    }
    for (cat_id, (title, version, components)) in by_cat {
        out.push(Category { category: cat_id, title, version, components });
    }
    out
}

pub fn merge_commands(packs: &[&LoadedPack]) -> Vec<Tech> {
    let mut by_tech: BTreeMap<String, Tech> = BTreeMap::new();
    for p in packs {
        for t in &p.commands {
            let entry = by_tech.entry(t.tech.clone()).or_insert_with(|| Tech {
                tech: t.tech.clone(),
                title: t.title.clone(),
                commands: Vec::new(),
            });
            entry.commands.extend(t.commands.clone());
        }
    }
    by_tech.into_values().collect()
}

pub fn bundled_packs() -> Result<&'static [LoadedPack], String> {
    BUNDLED_PACKS.as_deref().map_err(Clone::clone)
}

#[cfg(test)]
pub fn default_bundled_docs() -> Result<&'static [Doc], String> {
    DEFAULT_DOCS.as_deref().map_err(Clone::clone)
}

pub fn default_bundled_palette() -> Result<&'static [Category], String> {
    DEFAULT_PALETTE.as_deref().map_err(Clone::clone)
}

pub fn all_bundled_components() -> Result<&'static [Component], String> {
    ALL_BUNDLED_COMPONENTS.as_deref().map_err(Clone::clone)
}

pub fn default_bundled_commands() -> Result<&'static [Tech], String> {
    DEFAULT_COMMANDS.as_deref().map_err(Clone::clone)
}

pub fn all_bundled_commands() -> Result<&'static [Tech], String> {
    ALL_BUNDLED_COMMANDS.as_deref().map_err(Clone::clone)
}

pub fn default_bundled_runbooks() -> Result<&'static [Doc], String> {
    DEFAULT_RUNBOOKS.as_deref().map_err(Clone::clone)
}

pub fn all_bundled_runbooks() -> Result<&'static [Doc], String> {
    ALL_BUNDLED_RUNBOOKS.as_deref().map_err(Clone::clone)
}

pub fn default_bundled_templates() -> Vec<TemplateInfo> {
    let Ok(packs) = bundled_packs() else { return vec![] };
    let mut out: Vec<TemplateInfo> = packs
        .iter()
        .filter(|p| p.manifest.metadata.default_active)
        .flat_map(|p| p.templates.iter().map(|t| t.info.clone()))
        .collect();
    out.sort_by(|a, b| a.title.cmp(&b.title));
    out
}

#[cfg(test)]
pub fn find_bundled_template(id: &str) -> Option<TemplateBundle> {
    let packs = bundled_packs().ok()?;
    packs
        .iter()
        .flat_map(|p| &p.templates)
        .find(|t| t.info.id == id)
        .map(|t| (t.info.clone(), t.files.clone()))
}

pub fn default_bundled_labs() -> Vec<Lab> {
    let Ok(packs) = bundled_packs() else { return vec![] };
    let mut out: Vec<Lab> = packs
        .iter()
        .filter(|p| p.manifest.metadata.default_active)
        .flat_map(|p| p.labs.iter().map(|l| l.lab.clone()))
        .collect();
    out.sort_by(|a, b| a.id.cmp(&b.id));
    out
}

pub fn find_bundled_lab(id: &str) -> Option<(Lab, BTreeMap<String, String>)> {
    let packs = bundled_packs().ok()?;
    packs
        .iter()
        .flat_map(|p| &p.labs)
        .find(|l| l.lab.id == id)
        .map(|l| (l.lab.clone(), l.files.clone()))
}

// ------------------------------------------------------------------ Workspace pack registry

pub struct WorkspaceRegistry {
    pub packs: Vec<LoadedPack>,
    pub active_ids: Vec<String>,
    pub issues: Vec<PackIssue>,
}

impl WorkspaceRegistry {
    pub fn is_active(&self, id: &str) -> bool {
        self.active_ids.iter().any(|x| x == id)
    }

    pub fn active_packs(&self) -> Vec<&LoadedPack> {
        self.packs.iter().filter(|p| self.is_active(&p.manifest.metadata.id)).collect()
    }

    pub fn get(&self, id: &str) -> Option<&LoadedPack> {
        self.packs.iter().find(|p| p.manifest.metadata.id == id)
    }
}

/// The registry is rebuilt only when the workspace's `packs/` folder or its active list changes: palette,
/// command catalog, render, library, templates and labs all ask for it on every call, and rebuilding means
/// re-reading, re-hashing and re-parsing every local pack.
static REGISTRY_CACHE: Mutex<Option<(String, Arc<WorkspaceRegistry>)>> = Mutex::new(None);

fn invalidate_registry_cache() {
    if let Ok(mut guard) = REGISTRY_CACHE.lock() {
        *guard = None;
    }
}

/// Cheap fingerprint of the local packs (paths, sizes, modification times; dot-folders such as
/// `.history` are storage, not packs) plus the active list.
fn registry_key(root: &Path, manifest: &Manifest) -> String {
    fn walk(dir: &Path, base: &Path, out: &mut String) {
        let Ok(rd) = fs::read_dir(dir) else { return };
        let mut entries: Vec<_> = rd.flatten().collect();
        entries.sort_by_key(|e| e.file_name());
        for e in entries {
            let name = e.file_name().to_string_lossy().to_string();
            if name.starts_with('.') && dir == base {
                continue;
            }
            let Ok(meta) = fs::symlink_metadata(e.path()) else { continue };
            let mtime = meta.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_nanos());
            out.push_str(&format!("{}|{}|{}|{};", e.path().strip_prefix(base).unwrap_or(&e.path()).display(), meta.len(), mtime, meta.is_dir()));
            if meta.is_dir() && !meta.file_type().is_symlink() {
                walk(&e.path(), base, out);
            }
        }
    }
    let mut key = format!("{}#{:?}#", root.display(), manifest.packs);
    let packs_dir = root.join(PACKS_DIR);
    walk(&packs_dir, &packs_dir, &mut key);
    key
}

pub fn load_workspace_registry(root: &Path, manifest: &Manifest) -> Result<Arc<WorkspaceRegistry>, String> {
    let key = registry_key(root, manifest);
    if let Ok(guard) = REGISTRY_CACHE.lock() {
        if let Some((cached_key, reg)) = guard.as_ref() {
            if *cached_key == key {
                // The component cache is process-wide: another open workspace may have replaced it.
                sync_workspace_components(&reg.packs, &reg.active_ids);
                return Ok(Arc::clone(reg));
            }
        }
    }
    let reg = Arc::new(build_workspace_registry(root, manifest)?);
    if let Ok(mut guard) = REGISTRY_CACHE.lock() {
        *guard = Some((key, Arc::clone(&reg)));
    }
    Ok(reg)
}

fn build_workspace_registry(root: &Path, manifest: &Manifest) -> Result<WorkspaceRegistry, String> {
    let bundled = bundled_packs()?;
    let mut by_id: BTreeMap<String, LoadedPack> = bundled
        .iter()
        .map(|p| (p.manifest.metadata.id.clone(), p.clone()))
        .collect();
    let bundled_ids: HashSet<String> = by_id.keys().cloned().collect();
    let mut issues = Vec::new();
    let mut ws_only_ids = Vec::new();

    let ws_packs_dir = root.join(PACKS_DIR);
    if ws_packs_dir.exists() {
        let meta = fs::symlink_metadata(&ws_packs_dir).map_err(io_err)?;
        if meta.file_type().is_symlink() {
            issues.push(PackIssue {
                pack_id: PACKS_DIR.into(),
                error: "la cartella packs/ del workspace è un collegamento simbolico: ignorata per sicurezza".into(),
            });
        } else if meta.is_dir() {
            let mut entries: Vec<_> = fs::read_dir(&ws_packs_dir).map_err(io_err)?.collect::<Result<_, _>>().map_err(io_err)?;
            entries.sort_by_key(|e| e.file_name());
            for entry in entries {
                let path = entry.path();
                let id = entry.file_name().to_string_lossy().to_string();
                if id.starts_with('.') {
                    continue;
                }
                let emeta = match fs::symlink_metadata(&path) {
                    Ok(m) => m,
                    Err(e) => {
                        issues.push(PackIssue { pack_id: id, error: e.to_string() });
                        continue;
                    }
                };
                if emeta.file_type().is_symlink() {
                    issues.push(PackIssue {
                        pack_id: id,
                        error: "collegamento simbolico bloccato in packs/".into(),
                    });
                    continue;
                }
                if !emeta.is_dir() {
                    continue;
                }
                let source = if bundled_ids.contains(&id) {
                    PackSource::WorkspaceOverride
                } else {
                    PackSource::Workspace
                };
                let mut raw = BTreeMap::new();
                let mut total = 0usize;
                match collect_fs_files(&path, &path, &mut raw, &mut total)
                    .and_then(|()| parse_pack_from_files(raw, source, Some(&id), true))
                {
                    Ok(pack) => {
                        if source == PackSource::Workspace {
                            ws_only_ids.push(id.clone());
                        }
                        by_id.insert(id, pack);
                    }
                    Err(err) => issues.push(PackIssue { pack_id: id, error: err }),
                }
            }
        }
    }

    let packs: Vec<LoadedPack> = by_id.into_values().collect();

    let active_ids: Vec<String> = match &manifest.packs {
        Some(configured) => {
            let mut seen = HashSet::new();
            configured
                .iter()
                .filter(|id| packs.iter().any(|p| &p.manifest.metadata.id == *id) && seen.insert((*id).clone()))
                .cloned()
                .collect()
        }
        None => {
            let mut ids: Vec<String> = packs
                .iter()
                .filter(|p| p.manifest.metadata.default_active || ws_only_ids.contains(&p.manifest.metadata.id))
                .map(|p| p.manifest.metadata.id.clone())
                .collect();
            ids.sort();
            ids
        }
    };

    sync_workspace_components(&packs, &active_ids);
    Ok(WorkspaceRegistry { packs, active_ids, issues })
}

// ------------------------------------------------------------------ Active content projections

pub fn active_docs(root: &Path, manifest: &Manifest) -> Result<Vec<Doc>, String> {
    let reg = load_workspace_registry(root, manifest)?;
    let mut out: Vec<Doc> = reg.active_packs().into_iter().flat_map(|p| p.docs.clone()).collect();
    out.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(out)
}

pub fn active_palette(root: &Path, manifest: &Manifest) -> Result<Vec<Category>, String> {
    let reg = load_workspace_registry(root, manifest)?;
    Ok(merge_categories(&reg.active_packs()))
}

pub fn active_commands(root: &Path, manifest: &Manifest) -> Result<Vec<Tech>, String> {
    let reg = load_workspace_registry(root, manifest)?;
    Ok(merge_commands(&reg.active_packs()))
}

pub fn all_workspace_commands(root: &Path, manifest: &Manifest) -> Result<Vec<Tech>, String> {
    let reg = load_workspace_registry(root, manifest)?;
    let refs: Vec<&LoadedPack> = reg.packs.iter().collect();
    Ok(merge_commands(&refs))
}

pub fn active_runbooks(root: &Path, manifest: &Manifest) -> Result<Vec<Doc>, String> {
    let reg = load_workspace_registry(root, manifest)?;
    let mut out: Vec<Doc> = reg.active_packs().into_iter().flat_map(|p| p.runbooks.clone()).collect();
    out.sort_by(|a, b| a.id.cmp(&b.id));
    Ok(out)
}

pub fn find_runbook(root: &Path, manifest: &Manifest, id: &str) -> Result<Option<Doc>, String> {
    let reg = load_workspace_registry(root, manifest)?;
    Ok(reg.packs.iter().flat_map(|p| &p.runbooks).find(|d| d.id == id).cloned())
}

pub fn active_templates(root: &Path, manifest: &Manifest) -> Result<Vec<TemplateInfo>, String> {
    let reg = load_workspace_registry(root, manifest)?;
    let mut out: Vec<TemplateInfo> = reg
        .active_packs()
        .into_iter()
        .flat_map(|p| p.templates.iter().map(|t| t.info.clone()))
        .collect();
    out.sort_by(|a, b| a.title.cmp(&b.title));
    Ok(out)
}

pub fn find_template_files(root: &Path, manifest: &Manifest, id: &str) -> Result<Option<TemplateBundle>, String> {
    let reg = load_workspace_registry(root, manifest)?;
    Ok(reg
        .packs
        .iter()
        .flat_map(|p| &p.templates)
        .find(|t| t.info.id == id)
        .map(|t| (t.info.clone(), t.files.clone())))
}

pub fn active_labs(root: &Path, manifest: &Manifest) -> Result<Vec<Lab>, String> {
    let reg = load_workspace_registry(root, manifest)?;
    let mut out: Vec<Lab> = reg
        .active_packs()
        .into_iter()
        .flat_map(|p| p.labs.iter().map(|l| l.lab.clone()))
        .collect();
    out.sort_by(|a, b| a.id.cmp(&b.id));
    Ok(out)
}

// ------------------------------------------------------------------ History / Rollback snapshots

fn list_history(root: &Path, pack_id: &str) -> Vec<PackSnapshot> {
    let dir = root.join(HISTORY_DIR).join(pack_id);
    let Ok(entries) = fs::read_dir(&dir) else { return Vec::new() };
    let mut out = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let snapshot_id = entry.file_name().to_string_lossy().to_string();
        let meta_path = path.join("snapshot-meta.json");
        let meta: Value = fs::read_to_string(&meta_path)
            .ok()
            .and_then(|t| serde_json::from_str(&t).ok())
            .unwrap_or_default();
        out.push(PackSnapshot {
            snapshot_id,
            pack_version: meta["pack_version"].as_str().unwrap_or("0.0.0").to_string(),
            content_hash: meta["content_hash"].as_str().unwrap_or_default().to_string(),
            saved_at: meta["saved_at"].as_str().unwrap_or_default().to_string(),
        });
    }
    out.sort_by(|a, b| b.snapshot_id.cmp(&a.snapshot_id));
    out
}

fn archive_existing_workspace_pack(root: &Path, pack_id: &str) -> Result<Option<PackSnapshot>, String> {
    let current_dir = root.join(PACKS_DIR).join(pack_id);
    if !current_dir.exists() {
        return Ok(None);
    }
    let mut raw = BTreeMap::new();
    let mut total = 0usize;
    collect_fs_files(&current_dir, &current_dir, &mut raw, &mut total)?;
    let hash = content_hash_of(&raw);
    let version = raw
        .get("pack.yaml")
        .and_then(|b| std::str::from_utf8(b).ok())
        .and_then(|t| serde_norway::from_str::<PackManifest>(t).ok())
        .map(|m| m.metadata.pack_version)
        .unwrap_or_else(|| "0.0.0".into());
    let now = crate::exec::utc_now().1;
    let stamp = now.replace([':', '-'], "").replace('T', "-").replace('Z', "");
    let snapshot_id = format!("{stamp}-{version}-{}", &hash[..8]);
    let dest = root.join(HISTORY_DIR).join(pack_id).join(&snapshot_id);
    fs::create_dir_all(&dest).map_err(io_err)?;
    for (rel, bytes) in &raw {
        let target = dest.join(rel);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(io_err)?;
        }
        fs::write(&target, bytes).map_err(io_err)?;
    }
    let snap = PackSnapshot {
        snapshot_id: snapshot_id.clone(),
        pack_version: version,
        content_hash: hash,
        saved_at: now,
    };
    let meta = serde_json::to_string_pretty(&snap).map_err(|e| e.to_string())?;
    fs::write(dest.join("snapshot-meta.json"), meta).map_err(io_err)?;
    Ok(Some(snap))
}

fn write_pack_dir_atomic(dest: &Path, raw: &BTreeMap<String, Vec<u8>>) -> Result<(), String> {
    invalidate_registry_cache();
    let parent = dest.parent().ok_or("destinazione pack non valida")?;
    fs::create_dir_all(parent).map_err(io_err)?;
    let stage = parent.join(format!(".{}-stage-{}", dest.file_name().unwrap_or_default().to_string_lossy(), std::process::id()));
    if stage.exists() {
        fs::remove_dir_all(&stage).map_err(io_err)?;
    }
    fs::create_dir_all(&stage).map_err(io_err)?;
    for (rel, bytes) in raw {
        if rel == CHECKSUM_FILE {
            continue;
        }
        let target = stage.join(rel);
        if let Some(p) = target.parent() {
            fs::create_dir_all(p).map_err(io_err)?;
        }
        fs::write(&target, bytes).map_err(io_err)?;
    }
    if dest.exists() {
        fs::remove_dir_all(dest).map_err(io_err)?;
    }
    fs::rename(&stage, dest).map_err(io_err)?;
    Ok(())
}

// ------------------------------------------------------------------ Summaries, Catalog & Dashboard

fn counts_of(p: &LoadedPack) -> PackCounts {
    PackCounts {
        components: p.components.iter().map(|c| c.components.len()).sum(),
        commands: p.commands.iter().map(|t| t.commands.len()).sum(),
        tracks: p.docs.iter().filter(|d| d.kind == "track").count(),
        lessons: p.docs.iter().filter(|d| d.kind == "lesson").count(),
        terms: p.docs.iter().filter(|d| d.kind == "term").count(),
        runbooks: p.runbooks.len(),
        templates: p.templates.len(),
        labs: p.labs.len(),
    }
}

fn summary_of(root: &Path, p: &LoadedPack, active: bool) -> PackSummary {
    let m = &p.manifest.metadata;
    PackSummary {
        id: m.id.clone(),
        name: m.name.clone(),
        description: m.description.clone(),
        category: m.category.clone(),
        pack_version: m.pack_version.clone(),
        schema_version: m.schema_version,
        min_stratum_version: m.min_stratum_version.clone(),
        content_version: m.content_version.clone(),
        author: m.author.clone(),
        license: m.license.clone(),
        validation_status: m.validation_status.clone(),
        source: p.source,
        active,
        default_active: m.default_active,
        compatible: is_compatible_stratum(&m.min_stratum_version),
        content_hash: p.content_hash.clone(),
        checksum_verified: p.checksum_verified,
        file_count: p.file_count,
        total_bytes: p.total_bytes,
        capabilities: p.manifest.spec.capabilities.clone(),
        dependencies: p.manifest.spec.dependencies.clone(),
        integrations: p.manifest.spec.integrations.clone(),
        counts: counts_of(p),
        warnings: p.warnings.clone(),
        history_count: list_history(root, &m.id).len(),
    }
}

fn detail_of(root: &Path, p: &LoadedPack, active: bool) -> PackDetail {
    PackDetail {
        summary: summary_of(root, p, active),
        documentation: p.manifest.spec.documentation.clone(),
        supported_versions: p.manifest.spec.supported_versions.clone(),
        components: p
            .components
            .iter()
            .flat_map(|c| c.components.iter().map(move |comp| NamedItem {
                id: comp.id.clone(),
                title: comp.title.clone(),
                detail: format!("{} · {}", comp.technology, c.title),
            }))
            .collect(),
        commands: p
            .commands
            .iter()
            .flat_map(|t| t.commands.iter().map(|c| NamedItem {
                id: c.id.clone(),
                title: c.title.clone(),
                detail: format!("{} · {:?}", c.operation, c.risk),
            }))
            .collect(),
        tracks: p
            .docs
            .iter()
            .filter(|d| d.kind == "track")
            .map(|d| NamedItem { id: d.id.clone(), title: d.title.clone(), detail: "Percorso Academy".into() })
            .collect(),
        lessons: p
            .docs
            .iter()
            .filter(|d| d.kind == "lesson")
            .map(|d| NamedItem {
                id: d.id.clone(),
                title: d.title.clone(),
                detail: d.meta["level"].as_str().unwrap_or("base").to_string(),
            })
            .collect(),
        terms: p
            .docs
            .iter()
            .filter(|d| d.kind == "term")
            .map(|d| NamedItem { id: d.id.clone(), title: d.title.clone(), detail: "Glossario".into() })
            .collect(),
        runbooks: p
            .runbooks
            .iter()
            .map(|d| NamedItem {
                id: d.id.clone(),
                title: d.title.clone(),
                detail: format!("{} · {}", d.meta["domain"].as_str().unwrap_or(""), d.meta["category"].as_str().unwrap_or("")),
            })
            .collect(),
        templates: p
            .templates
            .iter()
            .map(|t| NamedItem { id: t.info.id.clone(), title: t.info.title.clone(), detail: t.info.target.clone() })
            .collect(),
        labs: p
            .labs
            .iter()
            .map(|l| NamedItem { id: l.lab.id.clone(), title: l.lab.title.clone(), detail: l.lab.level.clone() })
            .collect(),
        history: list_history(root, &p.manifest.metadata.id),
    }
}

pub fn catalog_list(root: &Path, manifest: &Manifest) -> Result<CatalogResponse, String> {
    let reg = load_workspace_registry(root, manifest)?;
    let packs: Vec<PackSummary> = reg
        .packs
        .iter()
        .map(|p| summary_of(root, p, reg.is_active(&p.manifest.metadata.id)))
        .collect();
    Ok(CatalogResponse {
        stratum_version: CURRENT_STRATUM_VERSION.to_string(),
        packs,
        issues: reg.issues.clone(),
        categories: PACK_CATEGORIES.iter().map(|s| (*s).to_string()).collect(),
    })
}

pub fn pack_preview(root: &Path, manifest: &Manifest, id: &str) -> Result<PackDetail, String> {
    let reg = load_workspace_registry(root, manifest)?;
    let p = reg.get(id).ok_or_else(|| format!("Technology Pack sconosciuto: {id}"))?;
    Ok(detail_of(root, p, reg.is_active(id)))
}

fn tech_matches(pack: &LoadedPack, value: &str) -> bool {
    let needle = value.trim().to_ascii_lowercase();
    if needle.is_empty() {
        return false;
    }
    let id = pack.manifest.metadata.id.to_ascii_lowercase();
    let name = pack.manifest.metadata.name.to_ascii_lowercase();
    needle == id || needle == name || needle.contains(&id) || name.contains(&needle) && needle.len() >= 3
}

/// Real computed Technology Dashboard (WP-3.4, SPEC §7.2): zero decorative numbers; explicit denominator.
pub fn pack_dashboard(ws: &Workspace, id: &str) -> Result<TechnologyDashboard, String> {
    let reg = load_workspace_registry(&ws.root, &ws.manifest)?;
    let pack = reg.get(id).ok_or_else(|| format!("Technology Pack sconosciuto: {id}"))?;
    let active = reg.is_active(id);
    let detail = detail_of(&ws.root, pack, active);

    let comp_ids: HashSet<&str> = pack
        .components
        .iter()
        .flat_map(|c| c.components.iter().map(|comp| comp.id.as_str()))
        .collect();
    let pack_doc_ids: HashSet<&str> = pack.docs.iter().map(|d| d.id.as_str()).collect();

    // 1. Linked Assets + real versions found in workspace
    let mut linked_assets = Vec::new();
    let mut linked_asset_ids: HashSet<String> = HashSet::new();
    let mut workspace_versions: BTreeSet<String> = BTreeSet::new();
    for asset in ws.index.list("asset")? {
        let techs = asset.meta["tech"].as_array().into_iter().flatten().filter_map(|v| v.as_str());
        let matched = techs.into_iter().any(|t| tech_matches(pack, t)) || tech_matches(pack, &asset.title);
        if matched {
            linked_asset_ids.insert(asset.id.clone());
            let ver = asset.meta["version"].as_str().map(str::trim).filter(|s| !s.is_empty());
            if let Some(v) = ver {
                workspace_versions.insert(v.to_string());
            }
            linked_assets.push(NamedItem {
                id: asset.id,
                title: asset.title,
                detail: ver.map(|v| format!("v{v}")).unwrap_or_else(|| asset.meta["asset_type"].as_str().unwrap_or("asset").to_string()),
            });
        }
    }

    // 2. Linked Architectures (nodes referencing pack components, linked assets, or matching technology)
    let mut linked_architectures = Vec::new();
    let mut linked_arch_ids: HashSet<String> = HashSet::new();
    for arch in ws.index.list("architecture")? {
        let nodes = arch.meta["nodes"].as_array();
        let matched_nodes = nodes
            .into_iter()
            .flatten()
            .filter(|n| {
                n["component"].as_str().is_some_and(|c| comp_ids.contains(c))
                    || n["asset_id"].as_str().is_some_and(|a| linked_asset_ids.contains(a))
                    || n["technology"].as_str().is_some_and(|t| tech_matches(pack, t))
            })
            .count();
        if matched_nodes > 0 {
            linked_arch_ids.insert(arch.id.clone());
            linked_architectures.push(NamedItem {
                id: arch.id,
                title: arch.title,
                detail: format!("{matched_nodes} nodi collegati"),
            });
        }
    }

    // 3. Linked workspace Runbooks
    let mut linked_runbooks = Vec::new();
    for proc_doc in ws.index.list("procedure")? {
        let techs = proc_doc.meta["tech"].as_array().into_iter().flatten().filter_map(|v| v.as_str());
        let assets_match = proc_doc.meta["assets"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|v| v.as_str())
            .any(|a| linked_asset_ids.contains(a));
        if techs.into_iter().any(|t| tech_matches(pack, t)) || assets_match {
            linked_runbooks.push(NamedItem {
                id: proc_doc.id,
                title: proc_doc.title,
                detail: proc_doc.meta["validation"].as_str().unwrap_or("draft").to_string(),
            });
        }
    }

    // 4. Linked Risks
    let mut linked_risks = Vec::new();
    for risk in ws.index.list("risk")? {
        let status = risk.meta["status"].as_str().unwrap_or("open");
        let touches = risk.meta["assets"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|v| v.as_str())
            .any(|a| linked_asset_ids.contains(a));
        if touches {
            linked_risks.push(NamedItem {
                id: risk.id,
                title: risk.title,
                detail: status.to_string(),
            });
        }
    }

    // 5. Linked Backup Strategies + latest restore reports
    let mut latest_report_by_strategy: HashMap<String, (String, String)> = HashMap::new();
    for rep in ws.index.list("backup_report")? {
        let strat = rep.meta["strategy"].as_str().unwrap_or_default().to_string();
        let date = rep.meta["verified_at"]
            .as_str()
            .or_else(|| rep.meta["date"].as_str())
            .unwrap_or("")
            .to_string();
        let outcome = rep.meta["outcome"].as_str().unwrap_or("sconosciuto").to_string();
        let replace = latest_report_by_strategy.get(&strat).is_none_or(|(d, _)| date > *d);
        if !strat.is_empty() && replace {
            latest_report_by_strategy.insert(strat, (date, outcome));
        }
    }
    let mut linked_backups = Vec::new();
    for b in ws.index.list("backup_strategy")? {
        let asset = b.meta["asset"].as_str().unwrap_or_default();
        if linked_asset_ids.contains(asset) {
            let (last_test, status) = match latest_report_by_strategy.get(&b.id) {
                Some((d, o)) => (Some(d.clone()), o.clone()),
                None => (b.meta["last_restore_test"].as_str().map(String::from), "nessun test registrato".into()),
            };
            linked_backups.push(BackupStatusItem {
                id: b.id,
                title: b.title,
                asset: asset.to_string(),
                last_test,
                status,
            });
        }
    }

    // 6. Linked SLOs
    let mut linked_slos = Vec::new();
    for slo in ws.index.list("slo")? {
        let a_hit = slo.meta["asset"].as_str().is_some_and(|a| linked_asset_ids.contains(a));
        let arch_hit = slo.meta["architecture"].as_str().is_some_and(|a| linked_arch_ids.contains(a));
        if a_hit || arch_hit {
            linked_slos.push(NamedItem {
                id: slo.id,
                title: slo.title,
                detail: slo.meta["target"].as_str().unwrap_or("SLO").to_string(),
            });
        }
    }

    // 7. Workspace customizations overriding pack docs (non-bundled path, same ID)
    let mut customized_docs = Vec::new();
    for kind in ["term", "lesson", "track"] {
        for s in ws.index.list(kind)? {
            if pack_doc_ids.contains(s.id.as_str()) && !crate::knowledge::is_bundled(&s.path) {
                customized_docs.push(NamedItem {
                    id: s.id,
                    title: s.title,
                    detail: s.path,
                });
            }
        }
    }

    // 8. Dependencies & compatibility warnings
    let dependencies: Vec<DependencyStatus> = pack
        .manifest
        .spec
        .dependencies
        .iter()
        .map(|dep| DependencyStatus {
            id: dep.clone(),
            installed: reg.get(dep).is_some(),
            active: reg.is_active(dep),
        })
        .collect();

    let mut compatibility_warnings = pack.warnings.clone();
    for dep in &dependencies {
        if !dep.installed {
            compatibility_warnings.push(format!("Dipendenza '{}' non installata.", dep.id));
        } else if !dep.active && active {
            compatibility_warnings.push(format!("Dipendenza '{}' non attiva nel workspace.", dep.id));
        }
    }

    // 9. Explicit coverage ratio (covered / 8 concrete dimensions — never opaque percentages)
    let counts = &detail.summary.counts;
    let docs_present = pack.manifest.spec.documentation.official.is_some()
        || !pack.manifest.spec.documentation.sections.is_empty();
    let coverage_items = vec![
        CoverageItem { key: "components".into(), label: "Componenti architetturali".into(), present: counts.components > 0, count: counts.components },
        CoverageItem { key: "academy".into(), label: "Lezioni Academy".into(), present: counts.lessons > 0, count: counts.lessons },
        CoverageItem { key: "glossary".into(), label: "Glossario tecnico".into(), present: counts.terms > 0, count: counts.terms },
        CoverageItem { key: "commands".into(), label: "Comandi Command Studio".into(), present: counts.commands > 0, count: counts.commands },
        CoverageItem { key: "runbooks".into(), label: "Runbook e incidenti".into(), present: counts.runbooks > 0, count: counts.runbooks },
        CoverageItem { key: "templates".into(), label: "Template infrastruttura".into(), present: counts.templates > 0, count: counts.templates },
        CoverageItem { key: "labs".into(), label: "Laboratori Engineering Lab".into(), present: counts.labs > 0, count: counts.labs },
        CoverageItem {
            key: "docs".into(),
            label: "Documentazione ufficiale".into(),
            present: docs_present,
            count: usize::from(pack.manifest.spec.documentation.official.is_some()) + pack.manifest.spec.documentation.sections.len(),
        },
    ];
    let covered = coverage_items.iter().filter(|i| i.present).count();
    let total = coverage_items.len();

    Ok(TechnologyDashboard {
        detail,
        dependencies,
        coverage: CoverageSummary { covered, total, items: coverage_items },
        workspace_versions: workspace_versions.into_iter().collect(),
        linked_assets,
        linked_architectures,
        linked_runbooks,
        linked_risks,
        linked_backups,
        linked_slos,
        customized_docs,
        compatibility_warnings,
    })
}

// ------------------------------------------------------------------ Activation / Deactivation

pub fn set_active(
    root: &Path,
    manifest: &Manifest,
    pack_id: &str,
    active: bool,
    with_dependencies: bool,
) -> Result<Vec<String>, String> {
    let reg = load_workspace_registry(root, manifest)?;
    let target = reg.get(pack_id).ok_or_else(|| format!("Technology Pack sconosciuto: {pack_id}"))?;
    let mut next = reg.active_ids.clone();

    if active {
        if !is_compatible_stratum(&target.manifest.metadata.min_stratum_version) {
            return Err(format!(
                "impossibile attivare '{}': richiede Stratum >= {} (versione corrente {})",
                pack_id, target.manifest.metadata.min_stratum_version, CURRENT_STRATUM_VERSION
            ));
        }
        // Resolve dependencies transitively
        let mut needed = Vec::new();
        let mut stack = target.manifest.spec.dependencies.clone();
        let mut visited = HashSet::new();
        while let Some(dep) = stack.pop() {
            if !visited.insert(dep.clone()) {
                continue;
            }
            let dep_pack = reg
                .get(&dep)
                .ok_or_else(|| format!("dipendenza mancante per '{pack_id}': il pack '{dep}' non è installato"))?;
            if !next.contains(&dep) {
                needed.push(dep.clone());
                stack.extend(dep_pack.manifest.spec.dependencies.clone());
            }
        }
        if !needed.is_empty() && !with_dependencies {
            needed.sort();
            return Err(format!(
                "il pack '{pack_id}' dipende da: {}. Attivali prima oppure usa l'attivazione con dipendenze.",
                needed.join(", ")
            ));
        }
        for dep in needed {
            if !next.contains(&dep) {
                next.push(dep);
            }
        }
        if !next.contains(&pack_id.to_string()) {
            next.push(pack_id.to_string());
        }
    } else {
        // Check reverse dependencies among currently active packs
        let dependents: Vec<String> = reg
            .active_packs()
            .into_iter()
            .filter(|p| p.manifest.metadata.id != pack_id && p.manifest.spec.dependencies.iter().any(|d| d == pack_id))
            .map(|p| p.manifest.metadata.id.clone())
            .collect();
        if !dependents.is_empty() {
            return Err(format!(
                "impossibile disattivare '{pack_id}': richiesto dai pack attivi {}",
                dependents.join(", ")
            ));
        }
        next.retain(|id| id != pack_id);
    }

    next.sort();
    next.dedup();
    let mut updated = manifest.clone();
    updated.packs = Some(next.clone());
    let yaml = serde_norway::to_string(&updated).map_err(|e| e.to_string())?;
    edit::write_atomic(&root.join(MANIFEST), &yaml)?;
    Ok(next)
}

// ------------------------------------------------------------------ Import / Export / Rollback

fn read_zip_pack(zip_path: &Path) -> Result<BTreeMap<String, Vec<u8>>, String> {
    let f = File::open(zip_path).map_err(io_err)?;
    let mut archive = ZipArchive::new(f).map_err(|e| format!("archivio zip non valido: {e}"))?;
    if archive.len() > MAX_FILES_PER_PACK + 16 {
        return Err(format!("archivio zip contiene troppi file (max {MAX_FILES_PER_PACK})"));
    }

    // Detect optional single top-level folder wrapping pack.yaml (e.g. `my-pack/pack.yaml`).
    let mut raw_entries: Vec<(String, Vec<u8>)> = Vec::new();
    let mut total_bytes: usize = 0;

    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| format!("voce zip non leggibile: {e}"))?;
        let name = entry.name().map_err(|e| format!("nome voce zip non valido: {e}"))?.replace('\\', "/");
        if let Some(mode) = entry.unix_mode() {
            if (mode & 0o170000) == 0o120000 {
                return Err(format!("collegamento simbolico bloccato nello zip: {name}"));
            }
        }
        if entry.is_dir() {
            continue;
        }
        if raw_entries.len() >= MAX_FILES_PER_PACK {
            return Err(format!("archivio zip supera il limite di {MAX_FILES_PER_PACK} file"));
        }
        if entry.size() as usize > MAX_FILE_BYTES {
            return Err(format!("{name}: supera il limite di 2 MiB"));
        }
        let mut buf = Vec::new();
        let mut limited = (&mut entry).take((MAX_FILE_BYTES as u64) + 1);
        limited.read_to_end(&mut buf).map_err(io_err)?;
        if buf.len() > MAX_FILE_BYTES {
            return Err(format!("{name}: supera il limite di 2 MiB"));
        }
        total_bytes += buf.len();
        if total_bytes > MAX_PACK_BYTES {
            return Err(format!("archivio zip supera il limite di {} MiB (protezione zip bomb)", MAX_PACK_BYTES / (1024 * 1024)));
        }
        raw_entries.push((name, buf));
    }

    // Strip common single top-level folder if `pack.yaml` lives inside `<prefix>/pack.yaml`
    let strip_prefix: Option<String> = if raw_entries.iter().any(|(n, _)| n == "pack.yaml") {
        None
    } else {
        let prefixes: BTreeSet<&str> = raw_entries
            .iter()
            .filter_map(|(n, _)| n.split_once('/').map(|(p, _)| p))
            .collect();
        if prefixes.len() == 1 {
            let p = format!("{}/", prefixes.into_iter().next().unwrap());
            raw_entries.iter().all(|(n, _)| n.starts_with(&p)).then_some(p)
        } else {
            None
        }
    };

    let mut files = BTreeMap::new();
    for (name, bytes) in raw_entries {
        let rel = match &strip_prefix {
            Some(p) => name.strip_prefix(p).unwrap_or(&name).to_string(),
            None => name,
        };
        let norm = validate_pack_rel_path(&rel)?;
        if files.insert(norm.clone(), bytes).is_some() {
            return Err(format!("file duplicato nell'archivio pack: {norm}"));
        }
    }
    Ok(files)
}

pub fn import_pack(root: &Path, manifest: &Manifest, source_path: &str) -> Result<PackSummary, String> {
    let src = Path::new(source_path);
    if !src.exists() {
        return Err(format!("percorso pack non trovato: {source_path}"));
    }
    let meta = fs::symlink_metadata(src).map_err(io_err)?;
    if meta.file_type().is_symlink() {
        return Err("impossibile importare un collegamento simbolico come Technology Pack".into());
    }
    let raw = if meta.is_dir() {
        let mut map = BTreeMap::new();
        let mut total = 0usize;
        collect_fs_files(src, src, &mut map, &mut total)?;
        map
    } else if source_path.to_ascii_lowercase().ends_with(".zip") {
        read_zip_pack(src)?
    } else {
        return Err("l'importazione richiede una cartella Technology Pack oppure un archivio .zip".into());
    };

    // Parse & fully validate declaratively (no script execution!)
    let mut loaded = parse_pack_from_files(raw.clone(), PackSource::Workspace, None, true)?;
    let id = loaded.manifest.metadata.id.clone();

    // Check cross-pack integrity against existing registry
    let mut reg = load_workspace_registry(root, manifest)?;
    let is_bundled_override = bundled_packs()?.iter().any(|p| p.manifest.metadata.id == id);
    loaded.source = if is_bundled_override { PackSource::WorkspaceOverride } else { PackSource::Workspace };

    let mut test_set: Vec<LoadedPack> = reg
        .packs
        .iter()
        .filter(|p| p.manifest.metadata.id != id)
        .cloned()
        .collect();
    test_set.push(loaded.clone());
    validate_pack_set(&test_set)?;

    // Snapshot previous workspace pack version (if any) before replacing
    let _ = archive_existing_workspace_pack(root, &id)?;
    let dest = root.join(PACKS_DIR).join(&id);
    write_pack_dir_atomic(&dest, &loaded.raw_files)?;

    // Refresh cache & summary
    reg = load_workspace_registry(root, manifest)?;
    let active = reg.is_active(&id);
    Ok(summary_of(root, &loaded, active))
}

pub fn export_pack(root: &Path, manifest: &Manifest, id: &str, dest_zip: &str) -> Result<ExportPackResult, String> {
    if !dest_zip.to_ascii_lowercase().ends_with(".zip") {
        return Err("il file di esportazione del pack deve avere estensione .zip".into());
    }
    let reg = load_workspace_registry(root, manifest)?;
    let pack = reg.get(id).ok_or_else(|| format!("Technology Pack sconosciuto: {id}"))?;
    let dest = Path::new(dest_zip);
    if let Some(parent) = dest.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(io_err)?;
        }
    }
    let tmp = dest.with_extension("zip.stratum-tmp");
    let build = || -> Result<usize, String> {
    let file = File::create(&tmp).map_err(io_err)?;
    let mut zip = ZipWriter::new(file);
    let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

    let mut bytes_written = 0usize;
    for (rel, bytes) in &pack.raw_files {
        let entry_name = format!("{id}/{rel}");
        zip.start_file(&entry_name, opts).map_err(|e| e.to_string())?;
        zip.write_all(bytes).map_err(io_err)?;
        bytes_written += bytes.len();
    }
    let checksum_body = format!(
        "id={}\npackVersion={}\nsha256={}\n",
        pack.manifest.metadata.id, pack.manifest.metadata.pack_version, pack.content_hash
    );
    zip.start_file(format!("{id}/{CHECKSUM_FILE}"), opts).map_err(|e| e.to_string())?;
    zip.write_all(checksum_body.as_bytes()).map_err(io_err)?;
    zip.finish().map_err(|e| e.to_string())?;
    fs::rename(&tmp, dest).map_err(io_err)?;
    Ok(bytes_written + checksum_body.len())
    };
    // A failure halfway must not leave a partial archive next to the destination.
    let total_bytes = build().inspect_err(|_| { let _ = fs::remove_file(&tmp); })?;

    Ok(ExportPackResult {
        path: dest_zip.to_string(),
        files: pack.raw_files.len() + 1,
        bytes: total_bytes,
        content_hash: pack.content_hash.clone(),
    })
}

pub fn rollback_pack(root: &Path, manifest: &Manifest, id: &str, snapshot_id: &str) -> Result<PackSummary, String> {
    check_pack_id(id)?;
    if snapshot_id.is_empty() || snapshot_id.contains('/') || snapshot_id.contains('\\') || snapshot_id.contains("..") {
        return Err("snapshot_id non valido".into());
    }
    let snap_dir = root.join(HISTORY_DIR).join(id).join(snapshot_id);
    if !snap_dir.is_dir() {
        return Err(format!("snapshot di rollback '{snapshot_id}' non trovato per '{id}'"));
    }
    let mut raw = BTreeMap::new();
    let mut total = 0usize;
    collect_fs_files(&snap_dir, &snap_dir, &mut raw, &mut total)?;
    raw.remove("snapshot-meta.json");
    let is_bundled = bundled_packs()?.iter().any(|p| p.manifest.metadata.id == id);
    let source = if is_bundled { PackSource::WorkspaceOverride } else { PackSource::Workspace };
    let loaded = parse_pack_from_files(raw, source, Some(id), true)?;

    // Archive current version before rollback so rollback is reversible
    let _ = archive_existing_workspace_pack(root, id)?;
    write_pack_dir_atomic(&root.join(PACKS_DIR).join(id), &loaded.raw_files)?;
    let reg = load_workspace_registry(root, manifest)?;
    Ok(summary_of(root, &loaded, reg.is_active(id)))
}

pub fn remove_workspace_pack(root: &Path, manifest: &Manifest, id: &str) -> Result<(), String> {
    check_pack_id(id)?;
    let dir = root.join(PACKS_DIR).join(id);
    if !dir.exists() {
        return Err(format!("il pack '{id}' non ha una copia locale nel workspace"));
    }
    let _ = archive_existing_workspace_pack(root, id)?;
    fs::remove_dir_all(&dir).map_err(io_err)?;
    invalidate_registry_cache();
    // If custom (non-bundled) pack was listed in manifest.packs, clean it from active list.
    let is_bundled = bundled_packs()?.iter().any(|p| p.manifest.metadata.id == id);
    if !is_bundled {
        if let Some(list) = &manifest.packs {
            if list.iter().any(|x| x == id) {
                let mut updated = manifest.clone();
                updated.packs = Some(list.iter().filter(|x| x.as_str() != id).cloned().collect());
                let yaml = serde_norway::to_string(&updated).map_err(|e| e.to_string())?;
                edit::write_atomic(&root.join(MANIFEST), &yaml)?;
            }
        }
    }
    Ok(())
}

// ------------------------------------------------------------------ Pack Builder (WP-3.6)

pub fn create_pack(root: &Path, manifest: &Manifest, req: PackBuilderRequest) -> Result<PackSummary, String> {
    check_pack_id(&req.id)?;
    let mut raw: BTreeMap<String, Vec<u8>> = BTreeMap::new();
    let has_components = !req.components.is_empty();
    let has_commands = !req.commands.is_empty();
    let has_glossary = !req.concepts.is_empty();
    let has_runbooks = !req.runbooks.is_empty();
    let doc_url = req
        .official_docs
        .as_deref()
        .or(req.homepage.as_deref())
        .filter(|s| !s.trim().is_empty());

    let pack_manifest = PackManifest {
        api_version: API_VERSION.into(),
        kind: KIND.into(),
        metadata: PackMetadata {
            id: req.id.clone(),
            name: req.name.trim().to_string(),
            description: req.description.trim().to_string(),
            category: req.category.clone(),
            pack_version: "0.1.0".into(),
            schema_version: SCHEMA_VERSION,
            min_stratum_version: CURRENT_STRATUM_VERSION.into(),
            content_version: "0.1.0".into(),
            author: req.author.trim().to_string(),
            license: req.license.trim().to_string(),
            // WP-3.6 / SPEC §6.7: builder-generated content is ALWAYS draft until reviewed.
            validation_status: "draft".into(),
            default_active: false,
        },
        spec: PackSpec {
            documentation: PackDocs {
                homepage: req.homepage.clone().filter(|s| !s.trim().is_empty()),
                official: req.official_docs.clone().filter(|s| !s.trim().is_empty()),
                sections: Vec::new(),
            },
            supported_versions: req.supported_versions.clone(),
            capabilities: PackCapabilities {
                architecture: has_components,
                academy: false,
                glossary: has_glossary,
                commands: has_commands,
                runbooks: has_runbooks,
                troubleshooting: has_runbooks,
                incidents: false,
                docker: false,
                kubernetes: false,
                helm: false,
                observability: false,
                backup: false,
                disaster_recovery: false,
                labs: false,
            },
            integrations: req.integrations.clone(),
            dependencies: req.dependencies.clone(),
            content: PackContentPaths {
                components: has_components.then(|| "components/".into()),
                commands: has_commands.then(|| "commands/".into()),
                academy: None,
                glossary: has_glossary.then(|| "glossary/".into()),
                runbooks: has_runbooks.then(|| "runbooks/".into()),
                troubleshooting: None,
                incidents: None,
                templates: None,
                labs: None,
            },
        },
    };
    let manifest_yaml = serde_norway::to_string(&pack_manifest).map_err(|e| e.to_string())?;
    raw.insert("pack.yaml".into(), manifest_yaml.into_bytes());

    if has_components {
        let comps: Vec<Component> = req
            .components
            .iter()
            .map(|c| {
                let mut props = Vec::new();
                if c.port.is_some() {
                    props.push(palette::Property {
                        key: "port".into(),
                        label: "Porta".into(),
                        kind: palette::PropertyType::Number,
                        options: Vec::new(),
                        min: Some(1.0),
                        max: Some(65535.0),
                    });
                }
                if c.protocol.as_deref().is_some_and(|s| !s.trim().is_empty()) {
                    props.push(palette::Property {
                        key: "protocol".into(),
                        label: "Protocollo".into(),
                        kind: palette::PropertyType::Text,
                        options: Vec::new(),
                        min: None,
                        max: None,
                    });
                }
                Component {
                    id: c.id.trim().to_string(),
                    title: c.title.trim().to_string(),
                    element_type: c.element_type.clone(),
                    asset_type: c.asset_type.clone(),
                    technology: c.technology.trim().to_string(),
                    description: c.description.clone().filter(|s| !s.trim().is_empty()),
                    commands: if has_commands { vec![req.id.clone()] } else { Vec::new() },
                    properties: props,
                }
            })
            .collect();
        let cat = Category {
            category: req.category.clone(),
            title: req.name.trim().to_string(),
            version: 1,
            components: comps,
        };
        let yaml = serde_norway::to_string(&cat).map_err(|e| e.to_string())?;
        raw.insert(format!("components/{}.yaml", req.id), yaml.into_bytes());
    }

    if has_commands {
        let ref_url = doc_url
            .ok_or_else(|| "per includere comandi nel pack serve un URL ufficiale https:// (non vengono inventate fonti)".to_string())?;
        let mut templates = Vec::new();
        for c in &req.commands {
            let risk = match c.risk.as_str() {
                "read-only" => commands::Risk::ReadOnly,
                "reversible" => commands::Risk::Reversible,
                "potentially-destructive" => commands::Risk::PotentiallyDestructive,
                "destructive" => commands::Risk::Destructive,
                other => return Err(format!("rischio comando non valido: {other}")),
            };
            templates.push(commands::Template {
                id: c.id.trim().to_string(),
                tech: req.id.clone(),
                operation: c.operation.clone(),
                title: c.title.trim().to_string(),
                purpose: c.purpose.trim().to_string(),
                explanation: format!("Bozza generata tramite Pack Builder per {}. Verificare sul campo prima dell'uso in produzione.", req.name.trim()),
                risk,
                privileges: "Da verificare in fase di revisione.".into(),
                impact: "Da verificare in fase di revisione.".into(),
                versions: "Da verificare rispetto alla versione target.".into(),
                prerequisites: Vec::new(),
                expected: "Output coerente con la documentazione ufficiale.".into(),
                interpretation: "Validare l'output in ambiente non di produzione (bozza).".into(),
                errors: Vec::new(),
                next: Vec::new(),
                rollback: c.rollback.clone().filter(|s| !s.trim().is_empty()),
                references: vec![commands::Reference {
                    title: format!("{} — Documentazione ufficiale", req.name.trim()),
                    url: ref_url.to_string(),
                }],
                steps: vec![commands::Step { argv: c.argv.clone(), stdout: None, note: None }],
            });
        }
        let tech = Tech {
            tech: req.id.clone(),
            title: req.name.trim().to_string(),
            commands: templates,
        };
        let yaml = serde_norway::to_string(&tech).map_err(|e| e.to_string())?;
        raw.insert(format!("commands/{}.yaml", req.id), yaml.into_bytes());
    }

    for concept in &req.concepts {
        if !edit::safe_id(&concept.id) {
            return Err(format!("id concetto glossario non valido: {}", concept.id));
        }
        let mut meta = json!({
            "id": concept.id.trim(),
            "kind": "term",
            "title": concept.title.trim(),
            "tech": [req.id],
            "tags": [req.id, "draft"],
        });
        if let Some(u) = doc_url {
            meta["sources"] = json!([{ "title": format!("{} — Documentazione", req.name.trim()), "url": u }]);
        }
        let body = format!(
            "{}\n\n## Esempio\n\n{}\n\n## Rilevanza operativa\n\n{}",
            concept.summary.trim(),
            concept.example.trim(),
            concept.operational_relevance.trim()
        );
        raw.insert(format!("glossary/{}.md", concept.id.trim()), doc::render(&meta, &body).into_bytes());
    }

    for rb in &req.runbooks {
        let ref_url = doc_url
            .ok_or_else(|| "per includere runbook nel pack serve un URL ufficiale https:// (non vengono inventate fonti)".to_string())?;
        let today = &crate::exec::utc_now().1[..10];
        let meta = json!({
            "id": rb.id.trim(),
            "kind": "procedure",
            "runbook_type": "universal",
            "approval": "draft",
            "validation": "draft",
            "version": "0.1.0",
            "last_reviewed": today,
            "title": rb.title.trim(),
            "domain": rb.domain.trim(),
            "category": rb.category.trim(),
            "risk": rb.risk.trim(),
            "environments": ["lab", "dev"],
            "versions": ["Da verificare"],
            "tech": [req.id],
            "tags": [req.id, "draft"],
            "permissions": ["Da definire in fase di revisione"],
            "prerequisites": ["Ambiente di laboratorio verificato"],
            "rollback": rb.rollback.trim(),
            "sources": [{ "title": format!("{} — Documentazione", req.name.trim()), "url": ref_url }],
        });
        let body = format!(
            "## Scopo\n\n{}\n\n## Quando usarla\n\nBozza da revisionare prima dell'adozione operativa.\n\n## Checklist preliminare\n\n- [ ] Contesto e ambiente verificati.\n\n## Procedura\n\n{}\n\n## Output atteso e interpretazione\n\nVerificare l'esito rispetto alla documentazione ufficiale.\n\n## Errori frequenti\n\n- Annotare gli errori osservati in laboratorio.\n\n## Verifiche finali e criteri di successo\n\n- Servizio stabile e controlli verdi.\n\n## Rollback\n\n{}\n\n## Escalation\n\nCoinvolgere l'owner del servizio in caso di esito imprevisto.",
            rb.purpose.trim(),
            rb.procedure.trim(),
            rb.rollback.trim()
        );
        raw.insert(format!("runbooks/{}.md", rb.id.trim()), doc::render(&meta, &body).into_bytes());
    }

    // Validate through the exact same declarative security & schema pipeline!
    let is_bundled = bundled_packs()?.iter().any(|p| p.manifest.metadata.id == req.id);
    let source = if is_bundled { PackSource::WorkspaceOverride } else { PackSource::Workspace };
    let loaded = parse_pack_from_files(raw, source, Some(&req.id), true)?;

    let reg = load_workspace_registry(root, manifest)?;
    let mut test_set: Vec<LoadedPack> = reg
        .packs
        .iter()
        .filter(|p| p.manifest.metadata.id != req.id)
        .cloned()
        .collect();
    test_set.push(loaded.clone());
    validate_pack_set(&test_set)?;

    let _ = archive_existing_workspace_pack(root, &req.id)?;
    write_pack_dir_atomic(&root.join(PACKS_DIR).join(&req.id), &loaded.raw_files)?;

    if req.activate {
        set_active(root, manifest, &req.id, true, true)?;
        return Ok(summary_of(root, &loaded, true));
    }
    let reg_after = load_workspace_registry(root, manifest)?;
    Ok(summary_of(root, &loaded, reg_after.is_active(&req.id)))
}

// ------------------------------------------------------------------ Tests (WP-3.1, WP-3.2, WP-3.5, §32.5)

#[cfg(test)]
mod tests {
    use super::*;
    use crate::workspace::{self, WorkspaceKind};

    #[test]
    fn sha256_matches_nist_test_vector() {
        assert_eq!(
            sha256_hex(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        assert_eq!(
            sha256_hex(b""),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
        // 56 bytes: the length field no longer fits in the first block, so padding spills into a second one.
        assert_eq!(
            sha256_hex(b"abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"),
            "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1"
        );
        assert_eq!(
            sha256_hex(&vec![b'a'; 1_000_000]),
            "cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0"
        );
    }

    /// WP-3.2 Acceptance Criterion: every single ID from the pre-M3 bundled content (259 total)
    /// must remain present and unchanged after migrating into Technology Packs.
    #[test]
    fn migrated_pack_ids_preserve_pre_migration_baseline() {
        let packs = bundled_packs().unwrap();
        assert!(packs.len() >= 13, "expected 12 core packs + keycloak, got {}", packs.len());

        let comp_ids: BTreeSet<&str> = default_bundled_palette()
            .unwrap()
            .iter()
            .flat_map(|c| c.components.iter().map(|x| x.id.as_str()))
            .collect();
        let expected_comps: BTreeSet<&str> = [
            "alertmanager", "argocd", "availability-zone", "aws-account", "aws-backup", "aws-ebs",
            "aws-ec2", "aws-eks", "aws-rds", "aws-region", "aws-s3", "aws-secrets-manager",
            "backup-repository", "batch-application", "cert-manager", "cloud-provider",
            "container-registry", "datacenter", "datadog", "dead-letter-queue", "dns", "dr-site",
            "elk", "exchange", "external-system", "firewall", "github-actions", "gitlab-ci",
            "grafana", "helm", "identity-provider", "internet-gateway", "java", "jenkins",
            "k8s-cluster", "k8s-clusterip", "k8s-configmap", "k8s-control-plane", "k8s-cronjob",
            "k8s-daemonset", "k8s-deployment", "k8s-gateway-api", "k8s-hpa", "k8s-ingress",
            "k8s-endpointslice", "k8s-job", "k8s-loadbalancer", "k8s-namespace", "k8s-networkpolicy", "k8s-node-pool",
            "k8s-nodeport", "k8s-operator", "k8s-pdb", "k8s-pod", "k8s-pv", "k8s-pvc", "k8s-replicaset",
            "k8s-secret", "k8s-service", "k8s-serviceaccount", "k8s-statefulset",
            "k8s-storageclass", "k8s-vpa", "k8s-worker-node", "kafka", "legacy-application",
            "load-balancer", "microservice", "mongodb", "mongodb-config-rs", "mongodb-replica-set",
            "mongodb-sharded", "mongos", "nat-gateway", "nodejs-api", "nodejs-worker",
            "object-storage", "opentelemetry", "php", "postgresql", "postgresql-primary",
            "postgresql-read-replica", "postgresql-standby", "prometheus", "queue", "rabbitmq",
            "rabbitmq-cluster", "rancher", "redis", "rest-api", "router", "sonarqube",
            "spring-boot", "storage", "subnet-private", "subnet-public", "terraform", "vault",
            "virtual-machine", "vpc", "vpn",
        ]
        .into_iter()
        .collect();
        assert_eq!(comp_ids, expected_comps, "99 pre-M3 component IDs + 2 added by M1.1 (ReplicaSet, EndpointSlice) must be preserved exactly");

        let cmd_ids: BTreeSet<&str> = default_bundled_commands()
            .unwrap()
            .iter()
            .flat_map(|t| t.commands.iter().map(|c| c.id.as_str()))
            .collect();
        let expected_cmds: BTreeSet<&str> = [
            "aws-eks-kubeconfig", "aws-eks-status", "aws-identity", "aws-rds-restore-pitr",
            "aws-rds-snapshot-create", "aws-rds-snapshots", "aws-rds-status", "docker-logs",
            "docker-stats", "docker-status", "helm-rollback", "helm-status", "helm-upgrade",
            "helm-upgrade-dry-run", "helm-values", "k8s-delete-pod", "k8s-export-manifests",
            "k8s-logs", "k8s-network-policies", "k8s-pods-diagnostics", "k8s-rbac-check",
            "k8s-resources", "k8s-rollback", "k8s-rollout-history", "k8s-rollout-restart",
            "k8s-service-endpoints", "k8s-workload-status", "mongo-current-op", "mongo-dump",
            "mongo-health", "mongo-oplog-window", "mongo-restore", "mongo-rs-status",
            "mongo-step-down", "pg-activity", "pg-archiving", "pg-basebackup", "pg-dump",
            "pg-globals", "pg-health", "pg-locks", "pg-replication", "pg-restore",
            "pg-restore-list", "pg-size", "rabbit-cluster-status", "rabbit-export-definitions",
            "rabbit-health", "rabbit-import-definitions", "rabbit-queues", "rabbit-quorum-critical",
            "redis-bgsave", "redis-health", "redis-persistence", "redis-slowlog", "tf-drift",
            "tf-plan", "tf-state-list", "tf-validate",
        ]
        .into_iter()
        .collect();
        assert!(expected_cmds.is_subset(&cmd_ids), "all 59 baseline command IDs must remain preserved; missing: {:?}", expected_cmds.difference(&cmd_ids).collect::<Vec<_>>());
        for m5_cmd in ["docker-build-check", "docker-image-inspect", "docker-image-history", "docker-port-events"] {
            assert!(cmd_ids.contains(m5_cmd), "missing M5 docker command {m5_cmd}");
        }

        let rb_ids: BTreeSet<&str> = default_bundled_runbooks().unwrap().iter().map(|d| d.id.as_str()).collect();
        let expected_rbs: BTreeSet<&str> = [
            "UNI-AWS-001", "UNI-AWS-002", "UNI-HELM-001", "UNI-HELM-002", "UNI-INC-001",
            "UNI-INC-002", "UNI-K8S-001", "UNI-K8S-002", "UNI-K8S-003", "UNI-LINUX-001",
            "UNI-LINUX-002", "UNI-MONGO-001", "UNI-MONGO-002", "UNI-PG-001", "UNI-PG-002",
            "UNI-PG-003", "UNI-RMQ-001", "UNI-RMQ-002",
        ]
        .into_iter()
        .collect();
        assert!(expected_rbs.is_subset(&rb_ids), "all 18 baseline runbook IDs must remain preserved; missing: {:?}", expected_rbs.difference(&rb_ids).collect::<Vec<_>>());
        for m5_rb in ["UNI-DOCKER-001", "UNI-DOCKER-002", "UNI-DOCKER-003", "UNI-DOCKER-004", "UNI-DOCKER-005"] {
            assert!(rb_ids.contains(m5_rb), "missing M5 docker troubleshooting runbook {m5_rb}");
        }

        let know_ids: BTreeSet<&str> = default_bundled_docs().unwrap().iter().map(|d| d.id.as_str()).collect();
        assert_eq!(know_ids.len(), 77, "77 baseline knowledge doc IDs must be preserved");
        for id in ["track-00", "track-12", "pe-01-mandato-responsabilita", "pe-20-simulazioni-aziendali", "term-wal", "term-endpointslice", "term-rpo-rto"] {
            assert!(know_ids.contains(id), "missing baseline knowledge id {id}");
        }

        let tmpl_ids: BTreeSet<String> = default_bundled_templates().into_iter().map(|t| t.id).collect();
        let expected_tmpls: BTreeSet<String> = ["helm-service-chart", "k8s-web-service", "rancher-fleet", "terraform-eks"]
            .into_iter()
            .map(String::from)
            .collect();
        assert_eq!(tmpl_ids, expected_tmpls);

        let lab_ids: BTreeSet<String> = default_bundled_labs().into_iter().map(|l| l.id).collect();
        let expected_labs: BTreeSet<String> = ["http-503", "oom-killed"].into_iter().map(String::from).collect();
        assert_eq!(lab_ids, expected_labs);
    }

    /// WP-3.5: Keycloak model pack end-to-end coverage, activation, deactivation without losing customizations,
    /// and real workspace Technology Dashboard.
    #[test]
    fn keycloak_pack_end_to_end_activation_dashboard_and_safe_deactivation() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("ws");
        workspace::create(&root, "IAM Lab", WorkspaceKind::Company, false).unwrap();
        let ws = workspace::open(&root).unwrap();

        // Keycloak is installed, inactive by default (preserves 13 baseline tracks).
        let cat = catalog_list(&root, &ws.manifest).unwrap();
        let kc = cat.packs.iter().find(|p| p.id == "keycloak").expect("keycloak pack present");
        assert!(!kc.active);
        assert_eq!(kc.counts.components, 12);
        assert_eq!(kc.counts.commands, 10);
        assert_eq!(kc.counts.tracks, 1);
        assert_eq!(kc.counts.lessons, 6);
        assert_eq!(kc.counts.terms, 28);
        assert_eq!(kc.counts.runbooks, 10);
        assert_eq!(kc.counts.templates, 2);
        assert_eq!(ws.index.list("track").unwrap().len(), 13);

        // Activate Keycloak (kubernetes + postgresql dependencies are already active).
        let active = set_active(&root, &ws.manifest, "keycloak", true, false).unwrap();
        assert!(active.contains(&"keycloak".to_string()));
        drop(ws);

        let ws = workspace::open(&root).unwrap();
        assert!(ws.issues.is_empty(), "{:?}", ws.issues);
        assert_eq!(ws.index.list("track").unwrap().len(), 14);
        assert!(ws.index.get("term-kc-token-exchange").unwrap().is_some());
        assert!(!ws.index.search("Token Exchange", 5).unwrap().is_empty());
        assert!(active_palette(&root, &ws.manifest).unwrap().iter().flat_map(|c| &c.components).any(|c| c.id == "keycloak-server"));
        assert!(active_commands(&root, &ws.manifest).unwrap().iter().any(|t| t.tech == "keycloak"));
        assert!(active_runbooks(&root, &ws.manifest).unwrap().iter().any(|r| r.id == "UNI-KC-009"));
        assert!(active_templates(&root, &ws.manifest).unwrap().iter().any(|t| t.id == "keycloak-docker"));

        // Customize a Keycloak glossary term + create an architecture using a keycloak-server node + asset.
        let term = ws.index.get("term-kc-pkce").unwrap().unwrap();
        let mut tmeta = term.meta.clone();
        tmeta["title"] = json!("PKCE (team override)");
        edit::save(&root, &ws.index, edit::SaveRequest {
            original_id: Some("term-kc-pkce".into()),
            base_revision: Some(term.revision),
            meta: tmeta,
            body: term.body,
            bump: None,
            note: None,
            today: "2026-12-17".into(),
        }).unwrap();
        edit::save(&root, &ws.index, edit::SaveRequest {
            original_id: None,
            base_revision: None,
            meta: json!({
                "id": "asset-kc-prod",
                "kind": "asset",
                "title": "Keycloak Production",
                "asset_type": "service",
                "criticality": "critical",
                "evidence": "declared",
                "tech": ["keycloak"],
                "version": "26.2.1"
            }),
            body: "IAM principale".into(),
            bump: None,
            note: None,
            today: "2026-12-17".into(),
        }).unwrap();
        // Also verify both Keycloak templates instantiate and lint cleanly!
        for tid in ["keycloak-docker", "keycloak-k8s"] {
            let (tinfo, tfiles) = find_template_files(&root, &ws.manifest, tid).unwrap().unwrap();
            let created = crate::infra::create_from_template_files(&root, &tinfo, &tfiles, "kc-demo").unwrap();
            assert!(!created.is_empty(), "{tid}");
            for rel in &created {
                let analysis = crate::infra::analyze(&root, rel, &HashMap::new()).unwrap();
                let bad: Vec<_> = analysis.findings.iter().filter(|f| f.severity != "info").collect();
                assert!(bad.is_empty(), "{tid} {rel}: {bad:#?}");
            }
        }

        edit::save(&root, &ws.index, edit::SaveRequest {
            original_id: None,
            base_revision: None,
            meta: json!({
                "id": "arch-iam",
                "kind": "architecture",
                "title": "IAM Architecture",
                "scenario": "as-is",
                "level": "container",
                "environment": "prod",
                "criticality": "critical",
                "nodes": [
                    { "id": "kc", "name": "auth-prod", "element_type": "container", "component": "keycloak-server", "technology": "Keycloak", "asset_id": "asset-kc-prod", "position": { "x": 0, "y": 0 } }
                ],
                "relationships": []
            }),
            body: "Vista IAM".into(),
            bump: None,
            note: None,
            today: "2026-12-17".into(),
        }).unwrap();
        drop(ws);

        let ws = workspace::open(&root).unwrap();
        let dash = pack_dashboard(&ws, "keycloak").unwrap();
        assert_eq!(dash.workspace_versions, vec!["26.2.1"]);
        assert_eq!(dash.linked_assets.len(), 1);
        assert_eq!(dash.linked_architectures.len(), 1);
        assert_eq!(dash.customized_docs.len(), 1);
        assert_eq!(dash.coverage.total, 8);
        assert_eq!(dash.coverage.covered, 7); // all except labs

        // Deactivating postgresql while keycloak is active must be blocked by dependency check.
        assert!(set_active(&root, &ws.manifest, "postgresql", false, false).is_err());

        // Deactivating keycloak MUST preserve user customization & NOT invalidate saved architecture!
        set_active(&root, &ws.manifest, "keycloak", false, false).unwrap();
        drop(ws);
        let ws = workspace::open(&root).unwrap();
        assert!(ws.issues.is_empty(), "deactivating pack must not invalidate existing architecture: {:?}", ws.issues);
        assert_eq!(ws.index.get("term-kc-pkce").unwrap().unwrap().title, "PKCE (team override)");
        assert!(ws.index.get("arch-iam").unwrap().is_some());
    }

    /// Review fixes: an import is reported as verified only when a checksum matched; a checksum file without
    /// a hash line is refused; rollback history sits where workspace backups include it.
    #[test]
    fn integrity_is_reported_honestly_and_rollback_history_is_backed_up() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("ws");
        workspace::create(&root, "SigTest", WorkspaceKind::Personal, false).unwrap();
        let ws = workspace::open(&root).unwrap();
        let manifest = "apiVersion: stratum.io/v1\nkind: TechnologyPack\nmetadata:\n  id: demo-sig\n  name: Demo Sig\n  description: Test\n  category: custom\n  packVersion: 1.0.0\n  schemaVersion: 1\n  minStratumVersion: 2.0.0\n  contentVersion: 1.0.0\n  author: Tester\n  license: MIT\n  validationStatus: draft\nspec:\n  documentation:\n    official: https://example.com/docs\n";

        // A plain folder has no checksum: imported, but not "verified".
        let src = dir.path().join("src/demo-sig");
        fs::create_dir_all(&src).unwrap();
        fs::write(src.join("pack.yaml"), manifest).unwrap();
        assert!(!import_pack(&root, &ws.manifest, src.to_str().unwrap()).unwrap().checksum_verified);

        // Exported with a checksum, removed, imported back: verified.
        let zip = dir.path().join("demo-sig.zip");
        export_pack(&root, &ws.manifest, "demo-sig", zip.to_str().unwrap()).unwrap();
        remove_workspace_pack(&root, &ws.manifest, "demo-sig").unwrap();
        assert!(import_pack(&root, &ws.manifest, zip.to_str().unwrap()).unwrap().checksum_verified);

        // A checksum file with no hash line cannot verify anything: refused, not silently accepted.
        let empty_sum = dir.path().join("empty-sum.zip");
        {
            let mut zw = ZipWriter::new(File::create(&empty_sum).unwrap());
            let opts = SimpleFileOptions::default();
            zw.start_file("pack.yaml", opts).unwrap();
            zw.write_all(manifest.as_bytes()).unwrap();
            zw.start_file(CHECKSUM_FILE, opts).unwrap();
            zw.write_all(b"id=demo-sig\n").unwrap();
            zw.finish().unwrap();
        }
        assert!(import_pack(&root, &ws.manifest, empty_sum.to_str().unwrap()).unwrap_err().contains("sha256="));

        // Replacing the pack snapshots the previous one under packs/.history, which backups include.
        import_pack(&root, &ws.manifest, src.to_str().unwrap()).unwrap();
        let history = root.join("packs/.history/demo-sig");
        assert!(fs::read_dir(&history).unwrap().count() >= 1, "snapshot saved");
        assert!(!crate::backup::excluded("packs/.history/demo-sig/20261217-000000-1.0.0-abcd1234/pack.yaml"));
        assert!(crate::backup::excluded(".stratum/index.db"));
        // The loader treats dot-folders in packs/ as storage, never as packs.
        let reg = load_workspace_registry(&root, &ws.manifest).unwrap();
        assert!(reg.issues.is_empty(), "{:?}", reg.issues);
        assert!(reg.get(".history").is_none());
    }

    /// §6.8 & §32.5 Security Tests: malicious manifests, executables/scripts, path traversal,
    /// zip bombs, plaintext secrets, tampered SHA-256 checksums, and non-https URLs must all fail.
    #[test]
    fn security_rejects_malicious_packs_scripts_traversal_secrets_and_tampered_checksums() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("ws");
        workspace::create(&root, "SecTest", WorkspaceKind::Personal, false).unwrap();
        let ws = workspace::open(&root).unwrap();

        let valid_manifest = "apiVersion: stratum.io/v1\nkind: TechnologyPack\nmetadata:\n  id: demo-sec\n  name: Demo Sec\n  description: Test\n  category: custom\n  packVersion: 1.0.0\n  schemaVersion: 1\n  minStratumVersion: 2.0.0\n  contentVersion: 1.0.0\n  author: Tester\n  license: MIT\n  validationStatus: draft\nspec:\n  documentation:\n    official: https://example.com/docs\n";

        // 1. Executable / shell script inside pack blocked
        let mut with_script = BTreeMap::new();
        with_script.insert("pack.yaml".into(), valid_manifest.as_bytes().to_vec());
        with_script.insert("install.sh".into(), b"#!/bin/sh\nrm -rf /\n".to_vec());
        assert!(parse_pack_from_files(with_script, PackSource::Workspace, Some("demo-sec"), true).is_err());

        // 2. Path traversal blocked
        let mut traversal = BTreeMap::new();
        traversal.insert("pack.yaml".into(), valid_manifest.as_bytes().to_vec());
        traversal.insert("../escape.md".into(), b"hi".to_vec());
        assert!(parse_pack_from_files(traversal, PackSource::Workspace, Some("demo-sec"), true).is_err());

        // 3. Plaintext secret blocked
        let mut secret = BTreeMap::new();
        secret.insert("pack.yaml".into(), valid_manifest.as_bytes().to_vec());
        secret.insert("notes.md".into(), b"db_password: SuperSecretPassword123!\n".to_vec());
        assert!(parse_pack_from_files(secret, PackSource::Workspace, Some("demo-sec"), true).is_err());

        // 4. Malicious javascript: URL blocked
        let bad_url = valid_manifest.replace("https://example.com/docs", "javascript:alert(1)");
        let mut js_url = BTreeMap::new();
        js_url.insert("pack.yaml".into(), bad_url.into_bytes());
        assert!(parse_pack_from_files(js_url, PackSource::Workspace, Some("demo-sec"), true).is_err());

        // 5. Zip with path traversal blocked on import
        let bad_zip = dir.path().join("evil.zip");
        {
            let mut zw = ZipWriter::new(File::create(&bad_zip).unwrap());
            let opts = SimpleFileOptions::default();
            zw.start_file("pack.yaml", opts).unwrap();
            zw.write_all(valid_manifest.as_bytes()).unwrap();
            zw.start_file("../../evil.txt", opts).unwrap();
            zw.write_all(b"pwn").unwrap();
            zw.finish().unwrap();
        }
        assert!(import_pack(&root, &ws.manifest, bad_zip.to_str().unwrap()).is_err());

        // 6. Export -> tamper checksum -> import fails; clean export -> import -> rollback succeeds!
        let exp_zip = dir.path().join("keycloak-export.zip");
        let exp = export_pack(&root, &ws.manifest, "keycloak", exp_zip.to_str().unwrap()).unwrap();
        assert_eq!(exp.content_hash.len(), 64);

        let tampered_zip = dir.path().join("tampered.zip");
        {
            let mut zw = ZipWriter::new(File::create(&tampered_zip).unwrap());
            let opts = SimpleFileOptions::default();
            zw.start_file("demo-sec/pack.yaml", opts).unwrap();
            zw.write_all(valid_manifest.as_bytes()).unwrap();
            zw.start_file(format!("demo-sec/{CHECKSUM_FILE}"), opts).unwrap();
            zw.write_all(b"sha256=0000000000000000000000000000000000000000000000000000000000000000\n").unwrap();
            zw.finish().unwrap();
        }
        assert!(import_pack(&root, &ws.manifest, tampered_zip.to_str().unwrap()).unwrap_err().contains("SHA-256"));

        // 7. Pack Builder (WP-3.6) creates draft pack, updates it, and rolls back cleanly!
        let req = PackBuilderRequest {
            id: "nats-custom".into(),
            name: "NATS JetStream".into(),
            description: "Messaging leggero per microservizi.".into(),
            category: "messaging".into(),
            author: "Platform Team".into(),
            license: "Apache-2.0".into(),
            homepage: Some("https://nats.io/".into()),
            official_docs: Some("https://docs.nats.io/".into()),
            supported_versions: vec![],
            dependencies: vec![],
            integrations: vec!["kubernetes".into()],
            components: vec![BuilderComponent {
                id: "nats-server".into(),
                title: "NATS Server".into(),
                element_type: "container".into(),
                asset_type: Some("queue".into()),
                technology: "NATS".into(),
                port: Some(4222),
                protocol: Some("NATS".into()),
                description: Some("Broker NATS".into()),
            }],
            concepts: vec![BuilderConcept {
                id: "term-nats-jetstream".into(),
                title: "JetStream".into(),
                summary: "Motore di persistenza integrato in NATS.".into(),
                example: "Stream replicated su 3 nodi per ordini.".into(),
                operational_relevance: "Richiede quorum e storage dedicato.".into(),
            }],
            commands: vec![BuilderCommand {
                id: "nats-server-check".into(),
                title: "Stato NATS".into(),
                operation: "health".into(),
                purpose: "Verificare salute del server NATS.".into(),
                argv: vec!["nats".into(), "server".into(), "check".into(), "--server".into(), "{host}:{port}".into()],
                risk: "read-only".into(),
                rollback: None,
            }],
            runbooks: vec![],
            activate: true,
        };
        let created = create_pack(&root, &ws.manifest, req).unwrap();
        assert_eq!(created.validation_status, "draft");
        assert!(created.active);
        assert_eq!(created.counts.components, 1);
        assert_eq!(created.counts.terms, 1);
        assert_eq!(created.counts.commands, 1);

        // Update pack via clean import and verify rollback history exists and restores v0.1.0!
        let v2_dir = dir.path().join("nats-v2");
        fs::create_dir_all(&v2_dir).unwrap();
        let v2_manifest = "apiVersion: stratum.io/v1\nkind: TechnologyPack\nmetadata:\n  id: nats-custom\n  name: NATS JetStream\n  description: Versione 2\n  category: messaging\n  packVersion: 0.2.0\n  schemaVersion: 1\n  minStratumVersion: 2.0.0\n  contentVersion: 0.2.0\n  author: Platform Team\n  license: Apache-2.0\n  validationStatus: draft\nspec:\n  documentation:\n    official: https://docs.nats.io/\n";
        fs::write(v2_dir.join("pack.yaml"), v2_manifest).unwrap();
        let updated = import_pack(&root, &ws.manifest, v2_dir.to_str().unwrap()).unwrap();
        assert_eq!(updated.pack_version, "0.2.0");
        let hist = list_history(&root, "nats-custom");
        assert_eq!(hist.len(), 1);
        assert_eq!(hist[0].pack_version, "0.1.0");
        let rolled = rollback_pack(&root, &ws.manifest, "nats-custom", &hist[0].snapshot_id).unwrap();
        assert_eq!(rolled.pack_version, "0.1.0");
    }
}
