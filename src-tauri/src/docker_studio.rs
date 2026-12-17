//! Docker Image Studio (Stratum 3.0 M5, WP-5.1..WP-5.4, AD-027, SPEC §14, Decision D-04):
//!
//! - Versioned Dockerfile templates across Node.js, Java/Spring, Python, PHP, Go, Rust, Frontend,
//!   Keycloak and Generic containers, applying official Docker best practices (multi-stage builds,
//!   non-root USER, exec-form ENTRYPOINT/CMD, `.dockerignore`, BuildKit cache/secret mounts, OCI
//!   labels, optional base digest pinning, and explicit distroless trade-offs).
//! - Visual Build Stage Designer model (`DockerBuildSpec` + `BuildStage`) persisted inside
//!   `<workspace>/containers/<id>/stratum-image.json` along with selected generated files.
//! - Controlled local `docker build` / `buildx` runner (Decision D-04): pre-flight checks, context
//!   inspection, explicit user launch, structured argv (never shell), sanitized streaming logs,
//!   cancellation, timeout, audit log (`audit/docker-YYYY-MM.jsonl`), and post-build inspection.
//! - Image inspection & layer history (`docker image inspect` / `history`) plus optional scanners
//!   (`trivy`, `docker scout`, `syft`, `cosign`): missing tools always report `"not-executed"`.
//! - Sandboxed smoke test (`docker run` with `--cap-drop=ALL`, `no-new-privileges`, loopback-only
//!   ports, memory/CPU caps, no privileged/host-net/docker-socket/host-mounts, non-root/HTTP/SIGTERM
//!   verification, guaranteed cleanup).
//! - Architecture workload association + `kind load` strictly pinned to lab cluster `stratum-lab`;
//!   registry push is generated as a command only, never executed automatically.

use crate::edit;
use crate::exec;
use crate::index::Index;
use crate::lab;
use crate::secrets;
use crate::workspace::io_err;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::io::{BufRead, BufReader};
use std::net::TcpListener;
use std::path::{Component, Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

pub const CONTAINERS_DIR: &str = "containers";
const DESIGN_FILE: &str = "stratum-image.json";
const MAX_BUILD_TIMEOUT_SECS: u64 = 600;
const MAX_CONTEXT_PREVIEW_FILES: usize = 200;
const MAX_CONTEXT_WALK_FILES: usize = 5000;

static DOCKER_BUSY: Mutex<()> = Mutex::new(());
static BUILD_CANCELLED: AtomicBool = AtomicBool::new(false);

// ------------------------------------------------------------------ Schema & Models

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EnvEntry {
    pub key: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CopyStep {
    pub src: String,
    pub dst: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub from_stage: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chown: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CacheMount {
    pub target: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SecretMount {
    pub id: String,
    pub target: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BuildStage {
    pub name: String,
    /// `dependencies` | `build` | `tests` | `runtime`
    pub role: String,
    pub base_image: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub base_digest: Option<String>,
    pub workdir: String,
    #[serde(default)]
    pub args: Vec<EnvEntry>,
    #[serde(default)]
    pub env: Vec<EnvEntry>,
    #[serde(default)]
    pub copies: Vec<CopyStep>,
    #[serde(default)]
    pub run_commands: Vec<String>,
    #[serde(default)]
    pub cache_mounts: Vec<CacheMount>,
    #[serde(default)]
    pub secret_mounts: Vec<SecretMount>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HealthcheckSpec {
    pub enabled: bool,
    pub command: Vec<String>,
    pub interval: String,
    pub timeout: String,
    pub start_period: String,
    pub retries: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DockerBuildSpec {
    pub id: String,
    pub name: String,
    pub template_id: String,
    pub ecosystem: String,
    pub runtime_version: String,
    /// Workspace-relative (e.g. `containers/demo-api` or `.`) or absolute external path (requires consent on build).
    pub build_context: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub platform: Option<String>,
    pub stages: Vec<BuildStage>,
    pub user: String,
    pub uid: u32,
    pub gid: u32,
    #[serde(default)]
    pub expose_ports: Vec<u16>,
    #[serde(default)]
    pub entrypoint: Vec<String>,
    #[serde(default)]
    pub cmd: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub healthcheck: Option<HealthcheckSpec>,
    #[serde(default)]
    pub oci_labels: BTreeMap<String, String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub build_target: Option<String>,
    pub registry: String,
    pub repository: String,
    pub tag: String,
    /// Selected generated files from: `Dockerfile`, `.dockerignore`, `compose.yaml`, `README.md`, `build.sh`, `build.ps1`.
    pub selected_files: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub linked_architecture: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub linked_node: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub distroless_tradeoff: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct DockerTemplate {
    pub id: String,
    pub version: String,
    pub ecosystem: String,
    pub title: String,
    pub description: String,
    pub doc_url: String,
    pub distroless_tradeoff: Option<String>,
    pub spec: DockerBuildSpec,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GeneratedFile {
    pub path: String,
    pub language: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct DockerLintFinding {
    pub severity: &'static str,
    pub rule: &'static str,
    pub line: usize,
    pub message: String,
    pub suggestion: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct SavedDesignSummary {
    pub id: String,
    pub name: String,
    pub template_id: String,
    pub ecosystem: String,
    pub image_ref: String,
    pub files: Vec<String>,
    pub linked_architecture: Option<String>,
    pub linked_node: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct SavedDesignDetail {
    pub spec: DockerBuildSpec,
    pub files: Vec<GeneratedFile>,
    pub findings: Vec<DockerLintFinding>,
}

#[derive(Debug, Clone, Serialize)]
pub struct BuildPreflight {
    pub docker_version: Option<String>,
    pub docker_context: Option<String>,
    pub buildx_version: Option<String>,
    pub daemon_reachable: bool,
    pub resolved_context: String,
    pub external_context: bool,
    pub included_files_count: usize,
    pub included_files_sample: Vec<String>,
    pub context_bytes: u64,
    pub command_argv: Vec<String>,
    pub command_preview: String,
    pub dockerfile_findings: Vec<DockerLintFinding>,
    pub risks: Vec<String>,
    pub can_build: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct ImageLayer {
    pub created_by: String,
    pub size: String,
    pub created_since: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct ImageInspection {
    pub image_ref: String,
    pub image_id: String,
    pub repo_tags: Vec<String>,
    pub repo_digests: Vec<String>,
    pub size_bytes: u64,
    pub created: String,
    pub os: String,
    pub architecture: String,
    pub user: String,
    pub runs_as_root: bool,
    pub entrypoint: Vec<String>,
    pub cmd: Vec<String>,
    pub exposed_ports: Vec<String>,
    pub labels: BTreeMap<String, String>,
    pub non_sensitive_env: Vec<String>,
    pub redacted_env_count: usize,
    pub layers: Vec<ImageLayer>,
    pub provenance_note: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct BuildResult {
    pub success: bool,
    pub cancelled: bool,
    pub timed_out: bool,
    pub exit_code: Option<i32>,
    pub duration_ms: u64,
    pub image_ref: String,
    pub command_preview: String,
    pub logs: Vec<String>,
    pub inspection: Option<ImageInspection>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ScannerOutcome {
    pub tool: String,
    /// `passed` | `findings` | `error` | `not-executed`
    pub status: String,
    pub version: Option<String>,
    pub summary: String,
    pub output_excerpt: String,
    pub note: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SmokeTestRequest {
    pub image_ref: String,
    #[serde(default)]
    pub container_port: Option<u16>,
    #[serde(default)]
    pub host_port: Option<u16>,
    #[serde(default)]
    pub health_path: Option<String>,
    #[serde(default)]
    pub env: Vec<EnvEntry>,
    #[serde(default = "default_smoke_timeout")]
    pub startup_timeout_secs: u64,
    #[serde(default = "default_smoke_mem")]
    pub memory_mb: u32,
    #[serde(default = "default_smoke_cpus")]
    pub cpus: f32,
    #[serde(default)]
    pub read_only_fs: bool,
}

fn default_smoke_timeout() -> u64 { 15 }
fn default_smoke_mem() -> u32 { 256 }
fn default_smoke_cpus() -> f32 { 0.5 }

#[derive(Debug, Clone, Serialize)]
pub struct SmokeCheck {
    pub name: String,
    pub status: &'static str, // passed | failed | skipped
    pub detail: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct SmokeTestResult {
    pub passed: bool,
    pub image_ref: String,
    pub duration_ms: u64,
    pub host_port: Option<u16>,
    pub checks: Vec<SmokeCheck>,
    pub container_logs: Vec<String>,
    pub cleanup_ok: bool,
    pub safety_guards: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct PushCommandPreview {
    pub image_ref: String,
    pub bash: String,
    pub powershell: String,
    pub warning: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct KindLoadResult {
    pub cluster: String,
    pub image_ref: String,
    pub success: bool,
    pub duration_ms: u64,
    pub output: String,
}

// ------------------------------------------------------------------ Helpers & Safety

pub fn safe_slug(raw: &str) -> String {
    let mut out = String::new();
    for c in raw.to_ascii_lowercase().chars() {
        if c.is_ascii_alphanumeric() {
            out.push(c);
        } else if !out.ends_with('-') {
            out.push('-');
        }
    }
    let trimmed = out.trim_matches('-').chars().take(48).collect::<String>();
    if trimmed.is_empty() { "app-image".into() } else { trimmed }
}

pub fn full_image_ref(spec: &DockerBuildSpec) -> String {
    let reg = spec.registry.trim().trim_end_matches('/');
    let repo = spec.repository.trim().trim_matches('/');
    let tag = spec.tag.trim();
    if reg.is_empty() {
        format!("{repo}:{tag}")
    } else {
        format!("{reg}/{repo}:{tag}")
    }
}

pub fn validate_image_ref(image_ref: &str) -> Result<(), String> {
    let s = image_ref.trim();
    if s.is_empty() || s.len() > 240 {
        return Err("riferimento immagine non valido (vuoto o troppo lungo)".into());
    }
    if s.starts_with('-') || s.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err(format!("riferimento immagine non sicuro: '{s}'"));
    }
    if !s.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_' | '/' | ':' | '@')) {
        return Err(format!("riferimento immagine contiene caratteri non ammessi: '{s}'"));
    }
    Ok(())
}

fn is_sensitive_env_key(key: &str) -> bool {
    let up = key.to_ascii_uppercase();
    ["PASSWORD", "PASSWD", "SECRET", "TOKEN", "API_KEY", "APIKEY", "PRIVATE_KEY", "CREDENTIAL", "AUTH_KEY", "ACCESS_KEY", "JWT_KEY"]
        .iter()
        .any(|needle| up.contains(needle))
}

pub fn sanitize_log_line(line: &str) -> String {
    let mut out = line.to_string();
    // Redact Bearer tokens and obvious inline credentials in URLs (user:pass@host)
    if let Some(idx) = out.to_ascii_lowercase().find("bearer ") {
        let end = out[idx + 7..].find(|c: char| c.is_whitespace() || c == '"' || c == '\'').map_or(out.len(), |n| idx + 7 + n);
        out.replace_range(idx + 7..end, "<redacted>");
    }
    for prefix in ["https://", "http://", "postgres://", "postgresql://", "mongodb://", "amqp://", "redis://"] {
        if let Some(start) = out.find(prefix) {
            let rest = &out[start + prefix.len()..];
            if let Some(at) = rest.find('@') {
                if !rest[..at].contains(' ') && rest[..at].contains(':') {
                    out.replace_range(start + prefix.len()..start + prefix.len() + at, "<redacted-creds>");
                }
            }
        }
    }
    if !secrets::scan("build.log", &out).is_empty() {
        return "[riga log redatta: rilevato possibile segreto]".into();
    }
    out
}

fn check_build_spec(spec: &DockerBuildSpec) -> Result<(), String> {
    if !edit::safe_id(&spec.id) {
        return Err("id immagine non valido: ammessi solo lettere, cifre e '-'".into());
    }
    if spec.name.trim().is_empty() || spec.name.chars().count() > 80 {
        return Err("nome dell'immagine obbligatorio (max 80 caratteri)".into());
    }
    if spec.stages.is_empty() || spec.stages.len() > 10 {
        return Err("sono richiesti da 1 a 10 build stage".into());
    }
    let mut stage_names = HashSet::new();
    for st in &spec.stages {
        if st.name.trim().is_empty() || !st.name.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_')) {
            return Err(format!("nome stage non valido: '{}'", st.name));
        }
        if !stage_names.insert(st.name.to_ascii_lowercase()) {
            return Err(format!("nome stage duplicato: '{}'", st.name));
        }
        if st.base_image.trim().is_empty() || st.base_image.chars().any(char::is_control) {
            return Err(format!("base image obbligatoria nello stage '{}'", st.name));
        }
        if let Some(dig) = &st.base_digest {
            let d = dig.trim();
            if !d.is_empty() {
                let hex = d.strip_prefix("sha256:").unwrap_or("");
                if hex.len() != 64 || !hex.bytes().all(|b| b.is_ascii_hexdigit()) {
                    return Err(format!("digest base non valido nello stage '{}': atteso sha256:<64 hex>", st.name));
                }
            }
        }
        for e in &st.env {
            if is_sensitive_env_key(&e.key) {
                return Err(format!("variabile ENV potenzialmente sensibile '{}' nello stage '{}': usa BuildKit secret mount o Secret a runtime", e.key, st.name));
            }
        }
    }
    validate_image_ref(&full_image_ref(spec))?;
    if spec.tag.trim().eq_ignore_ascii_case("latest") {
        return Err("evita il tag ':latest': usa una versione esplicita (es. 0.1.0 o git SHA)".into());
    }
    Ok(())
}

// ------------------------------------------------------------------ Versioned Templates (WP-5.1, §14.2)

fn default_selected_files() -> Vec<String> {
    vec![
        "Dockerfile".into(),
        ".dockerignore".into(),
        "compose.yaml".into(),
        "README.md".into(),
        "build.sh".into(),
        "build.ps1".into(),
    ]
}

fn default_oci_labels(name: &str, desc: &str) -> BTreeMap<String, String> {
    let mut m = BTreeMap::new();
    m.insert("org.opencontainers.image.title".into(), name.into());
    m.insert("org.opencontainers.image.description".into(), desc.into());
    m.insert("org.opencontainers.image.vendor".into(), "Stratum Studio".into());
    m
}

fn http_health(port: u16, path: &str) -> HealthcheckSpec {
    HealthcheckSpec {
        enabled: true,
        command: vec!["CMD-SHELL".into(), format!("wget -qO- http://127.0.0.1:{port}{path} >/dev/null || exit 1")],
        interval: "30s".into(),
        timeout: "3s".into(),
        start_period: "10s".into(),
        retries: 3,
    }
}

pub fn templates() -> Vec<DockerTemplate> {
    vec![
        DockerTemplate {
            id: "nodejs-express".into(),
            version: "1.0.0".into(),
            ecosystem: "Node.js".into(),
            title: "Node.js (Express / HTTP API)".into(),
            description: "Build multi-stage su node:22-alpine con cache BuildKit, solo dipendenze di produzione e utente non-root node (UID 1000).".into(),
            doc_url: "https://docs.docker.com/guides/nodejs/containerize/".into(),
            distroless_tradeoff: None,
            spec: DockerBuildSpec {
                id: "nodejs-api".into(),
                name: "Node.js API".into(),
                template_id: "nodejs-express".into(),
                ecosystem: "Node.js".into(),
                runtime_version: "22-alpine".into(),
                build_context: "containers/nodejs-api".into(),
                platform: Some("linux/amd64".into()),
                stages: vec![
                    BuildStage {
                        name: "deps".into(),
                        role: "dependencies".into(),
                        base_image: "node:22-alpine".into(),
                        base_digest: None,
                        workdir: "/app".into(),
                        args: vec![],
                        env: vec![],
                        copies: vec![CopyStep { src: "package*.json".into(), dst: "./".into(), from_stage: None, chown: None }],
                        run_commands: vec!["npm ci --omit=dev".into()],
                        cache_mounts: vec![CacheMount { target: "/root/.npm".into(), id: Some("npm-cache".into()) }],
                        secret_mounts: vec![],
                    },
                    BuildStage {
                        name: "runtime".into(),
                        role: "runtime".into(),
                        base_image: "node:22-alpine".into(),
                        base_digest: None,
                        workdir: "/app".into(),
                        args: vec![],
                        env: vec![EnvEntry { key: "NODE_ENV".into(), value: "production".into() }, EnvEntry { key: "PORT".into(), value: "3000".into() }],
                        copies: vec![
                            CopyStep { src: "/app/node_modules".into(), dst: "./node_modules".into(), from_stage: Some("deps".into()), chown: Some("1000:1000".into()) },
                            CopyStep { src: ".".into(), dst: ".".into(), from_stage: None, chown: Some("1000:1000".into()) },
                        ],
                        run_commands: vec![],
                        cache_mounts: vec![],
                        secret_mounts: vec![],
                    },
                ],
                user: "node".into(),
                uid: 1000,
                gid: 1000,
                expose_ports: vec![3000],
                entrypoint: vec!["node".into()],
                cmd: vec!["server.js".into()],
                healthcheck: Some(http_health(3000, "/health/ready")),
                oci_labels: default_oci_labels("nodejs-api", "Node.js production API container"),
                build_target: Some("runtime".into()),
                registry: "localhost:5000".into(),
                repository: "nodejs-api".into(),
                tag: "0.1.0".into(),
                selected_files: default_selected_files(),
                linked_architecture: None,
                linked_node: None,
                distroless_tradeoff: None,
            },
        },
        DockerTemplate {
            id: "nodejs-typescript".into(),
            version: "1.0.0".into(),
            ecosystem: "Node.js".into(),
            title: "Node.js TypeScript (NestJS / Fastify)".into(),
            description: "Pipeline a 3 stage (deps → build TypeScript → runtime minimale) senza devDependencies né sorgenti TS nell'immagine finale.".into(),
            doc_url: "https://docs.docker.com/build/building/multi-stage/".into(),
            distroless_tradeoff: None,
            spec: DockerBuildSpec {
                id: "ts-service".into(),
                name: "TypeScript Service".into(),
                template_id: "nodejs-typescript".into(),
                ecosystem: "Node.js".into(),
                runtime_version: "22-alpine".into(),
                build_context: "containers/ts-service".into(),
                platform: Some("linux/amd64".into()),
                stages: vec![
                    BuildStage {
                        name: "deps".into(),
                        role: "dependencies".into(),
                        base_image: "node:22-alpine".into(),
                        base_digest: None,
                        workdir: "/app".into(),
                        args: vec![],
                        env: vec![],
                        copies: vec![CopyStep { src: "package*.json".into(), dst: "./".into(), from_stage: None, chown: None }],
                        run_commands: vec!["npm ci".into()],
                        cache_mounts: vec![CacheMount { target: "/root/.npm".into(), id: Some("npm-cache".into()) }],
                        secret_mounts: vec![],
                    },
                    BuildStage {
                        name: "build".into(),
                        role: "build".into(),
                        base_image: "node:22-alpine".into(),
                        base_digest: None,
                        workdir: "/app".into(),
                        args: vec![],
                        env: vec![],
                        copies: vec![
                            CopyStep { src: "/app/node_modules".into(), dst: "./node_modules".into(), from_stage: Some("deps".into()), chown: None },
                            CopyStep { src: ".".into(), dst: ".".into(), from_stage: None, chown: None },
                        ],
                        run_commands: vec!["npm run build".into(), "npm prune --omit=dev".into()],
                        cache_mounts: vec![],
                        secret_mounts: vec![],
                    },
                    BuildStage {
                        name: "runtime".into(),
                        role: "runtime".into(),
                        base_image: "node:22-alpine".into(),
                        base_digest: None,
                        workdir: "/app".into(),
                        args: vec![],
                        env: vec![EnvEntry { key: "NODE_ENV".into(), value: "production".into() }, EnvEntry { key: "PORT".into(), value: "3000".into() }],
                        copies: vec![
                            CopyStep { src: "/app/package.json".into(), dst: "./package.json".into(), from_stage: Some("build".into()), chown: Some("1000:1000".into()) },
                            CopyStep { src: "/app/node_modules".into(), dst: "./node_modules".into(), from_stage: Some("build".into()), chown: Some("1000:1000".into()) },
                            CopyStep { src: "/app/dist".into(), dst: "./dist".into(), from_stage: Some("build".into()), chown: Some("1000:1000".into()) },
                        ],
                        run_commands: vec![],
                        cache_mounts: vec![],
                        secret_mounts: vec![],
                    },
                ],
                user: "node".into(),
                uid: 1000,
                gid: 1000,
                expose_ports: vec![3000],
                entrypoint: vec!["node".into()],
                cmd: vec!["dist/main.js".into()],
                healthcheck: Some(http_health(3000, "/health")),
                oci_labels: default_oci_labels("ts-service", "Node.js TypeScript production container"),
                build_target: Some("runtime".into()),
                registry: "localhost:5000".into(),
                repository: "ts-service".into(),
                tag: "0.1.0".into(),
                selected_files: default_selected_files(),
                linked_architecture: None,
                linked_node: None,
                distroless_tradeoff: None,
            },
        },
        DockerTemplate {
            id: "java-spring-maven".into(),
            version: "1.0.0".into(),
            ecosystem: "Java".into(),
            title: "Java Spring Boot (Maven → JRE 21)".into(),
            description: "Compilazione Maven con cache ~/.m2 e runtime Eclipse Temurin JRE 21 Alpine non-root con JVM container-aware.".into(),
            doc_url: "https://docs.docker.com/guides/java/containerize/".into(),
            distroless_tradeoff: None,
            spec: DockerBuildSpec {
                id: "spring-api".into(),
                name: "Spring Boot API".into(),
                template_id: "java-spring-maven".into(),
                ecosystem: "Java".into(),
                runtime_version: "21-jre-alpine".into(),
                build_context: "containers/spring-api".into(),
                platform: Some("linux/amd64".into()),
                stages: vec![
                    BuildStage {
                        name: "build".into(),
                        role: "build".into(),
                        base_image: "maven:3.9-eclipse-temurin-21-alpine".into(),
                        base_digest: None,
                        workdir: "/workspace".into(),
                        args: vec![],
                        env: vec![],
                        copies: vec![
                            CopyStep { src: "pom.xml".into(), dst: "./".into(), from_stage: None, chown: None },
                            CopyStep { src: "src".into(), dst: "./src".into(), from_stage: None, chown: None },
                        ],
                        run_commands: vec!["mvn -B -DskipTests package".into()],
                        cache_mounts: vec![CacheMount { target: "/root/.m2".into(), id: Some("maven-repo".into()) }],
                        secret_mounts: vec![],
                    },
                    BuildStage {
                        name: "runtime".into(),
                        role: "runtime".into(),
                        base_image: "eclipse-temurin:21-jre-alpine".into(),
                        base_digest: None,
                        workdir: "/app".into(),
                        args: vec![],
                        env: vec![EnvEntry { key: "JAVA_TOOL_OPTIONS".into(), value: "-XX:MaxRAMPercentage=75.0 -XX:+ExitOnOutOfMemoryError".into() }],
                        copies: vec![CopyStep { src: "/workspace/target/*.jar".into(), dst: "/app/app.jar".into(), from_stage: Some("build".into()), chown: Some("10001:10001".into()) }],
                        run_commands: vec!["addgroup -g 10001 app && adduser -D -u 10001 -G app app".into()],
                        cache_mounts: vec![],
                        secret_mounts: vec![],
                    },
                ],
                user: "10001".into(),
                uid: 10001,
                gid: 10001,
                expose_ports: vec![8080],
                entrypoint: vec!["java".into(), "-jar".into(), "/app/app.jar".into()],
                cmd: vec![],
                healthcheck: Some(http_health(8080, "/actuator/health/readiness")),
                oci_labels: default_oci_labels("spring-api", "Spring Boot JRE 21 container"),
                build_target: Some("runtime".into()),
                registry: "localhost:5000".into(),
                repository: "spring-api".into(),
                tag: "0.1.0".into(),
                selected_files: default_selected_files(),
                linked_architecture: None,
                linked_node: None,
                distroless_tradeoff: None,
            },
        },
        DockerTemplate {
            id: "java-spring-gradle".into(),
            version: "1.0.0".into(),
            ecosystem: "Java".into(),
            title: "Java Spring Boot (Gradle → JRE 21)".into(),
            description: "Build Gradle 8 con cache dipendenze e runtime Eclipse Temurin JRE 21 Alpine non-root.".into(),
            doc_url: "https://docs.docker.com/guides/java/containerize/".into(),
            distroless_tradeoff: None,
            spec: DockerBuildSpec {
                id: "spring-gradle".into(),
                name: "Spring Gradle API".into(),
                template_id: "java-spring-gradle".into(),
                ecosystem: "Java".into(),
                runtime_version: "21-jre-alpine".into(),
                build_context: "containers/spring-gradle".into(),
                platform: Some("linux/amd64".into()),
                stages: vec![
                    BuildStage {
                        name: "build".into(),
                        role: "build".into(),
                        base_image: "gradle:8-jdk21-alpine".into(),
                        base_digest: None,
                        workdir: "/workspace".into(),
                        args: vec![],
                        env: vec![],
                        copies: vec![CopyStep { src: ".".into(), dst: ".".into(), from_stage: None, chown: None }],
                        run_commands: vec!["gradle --no-daemon bootJar -x test".into()],
                        cache_mounts: vec![CacheMount { target: "/home/gradle/.gradle".into(), id: Some("gradle-cache".into()) }],
                        secret_mounts: vec![],
                    },
                    BuildStage {
                        name: "runtime".into(),
                        role: "runtime".into(),
                        base_image: "eclipse-temurin:21-jre-alpine".into(),
                        base_digest: None,
                        workdir: "/app".into(),
                        args: vec![],
                        env: vec![EnvEntry { key: "JAVA_TOOL_OPTIONS".into(), value: "-XX:MaxRAMPercentage=75.0 -XX:+ExitOnOutOfMemoryError".into() }],
                        copies: vec![CopyStep { src: "/workspace/build/libs/*.jar".into(), dst: "/app/app.jar".into(), from_stage: Some("build".into()), chown: Some("10001:10001".into()) }],
                        run_commands: vec!["addgroup -g 10001 app && adduser -D -u 10001 -G app app".into()],
                        cache_mounts: vec![],
                        secret_mounts: vec![],
                    },
                ],
                user: "10001".into(),
                uid: 10001,
                gid: 10001,
                expose_ports: vec![8080],
                entrypoint: vec!["java".into(), "-jar".into(), "/app/app.jar".into()],
                cmd: vec![],
                healthcheck: Some(http_health(8080, "/actuator/health/readiness")),
                oci_labels: default_oci_labels("spring-gradle", "Spring Boot Gradle JRE 21 container"),
                build_target: Some("runtime".into()),
                registry: "localhost:5000".into(),
                repository: "spring-gradle".into(),
                tag: "0.1.0".into(),
                selected_files: default_selected_files(),
                linked_architecture: None,
                linked_node: None,
                distroless_tradeoff: None,
            },
        },
        DockerTemplate {
            id: "python-fastapi".into(),
            version: "1.0.0".into(),
            ecosystem: "Python".into(),
            title: "Python (FastAPI / Flask / Django)".into(),
            description: "Multi-stage python:3.12-slim con virtualenv isolato, pip cache mount e runtime non-root senza toolchain di compilazione.".into(),
            doc_url: "https://docs.docker.com/guides/python/containerize/".into(),
            distroless_tradeoff: None,
            spec: DockerBuildSpec {
                id: "python-api".into(),
                name: "Python API".into(),
                template_id: "python-fastapi".into(),
                ecosystem: "Python".into(),
                runtime_version: "3.12-slim".into(),
                build_context: "containers/python-api".into(),
                platform: Some("linux/amd64".into()),
                stages: vec![
                    BuildStage {
                        name: "deps".into(),
                        role: "dependencies".into(),
                        base_image: "python:3.12-slim".into(),
                        base_digest: None,
                        workdir: "/app".into(),
                        args: vec![],
                        env: vec![EnvEntry { key: "PIP_DISABLE_PIP_VERSION_CHECK".into(), value: "1".into() }],
                        copies: vec![CopyStep { src: "requirements.txt".into(), dst: "./".into(), from_stage: None, chown: None }],
                        run_commands: vec!["python -m venv /opt/venv && /opt/venv/bin/pip install --no-cache-dir -r requirements.txt".into()],
                        cache_mounts: vec![CacheMount { target: "/root/.cache/pip".into(), id: Some("pip-cache".into()) }],
                        secret_mounts: vec![],
                    },
                    BuildStage {
                        name: "runtime".into(),
                        role: "runtime".into(),
                        base_image: "python:3.12-slim".into(),
                        base_digest: None,
                        workdir: "/app".into(),
                        args: vec![],
                        env: vec![
                            EnvEntry { key: "PATH".into(), value: "/opt/venv/bin:$PATH".into() },
                            EnvEntry { key: "PYTHONUNBUFFERED".into(), value: "1".into() },
                            EnvEntry { key: "PYTHONDONTWRITEBYTECODE".into(), value: "1".into() },
                        ],
                        copies: vec![
                            CopyStep { src: "/opt/venv".into(), dst: "/opt/venv".into(), from_stage: Some("deps".into()), chown: Some("10001:10001".into()) },
                            CopyStep { src: ".".into(), dst: ".".into(), from_stage: None, chown: Some("10001:10001".into()) },
                        ],
                        run_commands: vec!["groupadd -g 10001 app && useradd -r -u 10001 -g app app".into()],
                        cache_mounts: vec![],
                        secret_mounts: vec![],
                    },
                ],
                user: "10001".into(),
                uid: 10001,
                gid: 10001,
                expose_ports: vec![8000],
                entrypoint: vec!["uvicorn".into()],
                cmd: vec!["app.main:app".into(), "--host".into(), "0.0.0.0".into(), "--port".into(), "8000".into()],
                healthcheck: Some(HealthcheckSpec {
                    enabled: true,
                    command: vec!["CMD".into(), "python".into(), "-c".into(), "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health')".into()],
                    interval: "30s".into(),
                    timeout: "3s".into(),
                    start_period: "10s".into(),
                    retries: 3,
                }),
                oci_labels: default_oci_labels("python-api", "Python FastAPI production container"),
                build_target: Some("runtime".into()),
                registry: "localhost:5000".into(),
                repository: "python-api".into(),
                tag: "0.1.0".into(),
                selected_files: default_selected_files(),
                linked_architecture: None,
                linked_node: None,
                distroless_tradeoff: None,
            },
        },
        DockerTemplate {
            id: "php-fpm-laravel".into(),
            version: "1.0.0".into(),
            ecosystem: "PHP".into(),
            title: "PHP-FPM / Laravel".into(),
            description: "Stage dipendenze Composer separato + runtime php:8.3-fpm-alpine eseguito come www-data (non-root) per reverse proxy Nginx dedicato.".into(),
            doc_url: "https://docs.docker.com/guides/php/containerize/".into(),
            distroless_tradeoff: None,
            spec: DockerBuildSpec {
                id: "php-app".into(),
                name: "PHP-FPM Application".into(),
                template_id: "php-fpm-laravel".into(),
                ecosystem: "PHP".into(),
                runtime_version: "8.3-fpm-alpine".into(),
                build_context: "containers/php-app".into(),
                platform: Some("linux/amd64".into()),
                stages: vec![
                    BuildStage {
                        name: "deps".into(),
                        role: "dependencies".into(),
                        base_image: "composer:2".into(),
                        base_digest: None,
                        workdir: "/app".into(),
                        args: vec![],
                        env: vec![],
                        copies: vec![CopyStep { src: "composer.json composer.lock".into(), dst: "./".into(), from_stage: None, chown: None }],
                        run_commands: vec!["composer install --no-dev --no-interaction --prefer-dist --optimize-autoloader".into()],
                        cache_mounts: vec![CacheMount { target: "/tmp/cache".into(), id: Some("composer-cache".into()) }],
                        secret_mounts: vec![],
                    },
                    BuildStage {
                        name: "runtime".into(),
                        role: "runtime".into(),
                        base_image: "php:8.3-fpm-alpine".into(),
                        base_digest: None,
                        workdir: "/var/www/html".into(),
                        args: vec![],
                        env: vec![EnvEntry { key: "APP_ENV".into(), value: "production".into() }],
                        copies: vec![
                            CopyStep { src: "/app/vendor".into(), dst: "./vendor".into(), from_stage: Some("deps".into()), chown: Some("82:82".into()) },
                            CopyStep { src: ".".into(), dst: ".".into(), from_stage: None, chown: Some("82:82".into()) },
                        ],
                        run_commands: vec![],
                        cache_mounts: vec![],
                        secret_mounts: vec![],
                    },
                ],
                user: "www-data".into(),
                uid: 82,
                gid: 82,
                expose_ports: vec![9000],
                entrypoint: vec!["php-fpm".into()],
                cmd: vec!["-F".into()],
                healthcheck: None,
                oci_labels: default_oci_labels("php-app", "PHP-FPM 8.3 container"),
                build_target: Some("runtime".into()),
                registry: "localhost:5000".into(),
                repository: "php-app".into(),
                tag: "0.1.0".into(),
                selected_files: default_selected_files(),
                linked_architecture: None,
                linked_node: None,
                distroless_tradeoff: None,
            },
        },
        DockerTemplate {
            id: "go-distroless".into(),
            version: "1.0.0".into(),
            ecosystem: "Go".into(),
            title: "Go (Multi-stage → Distroless static)".into(),
            description: "Binario statico Go compilato con CGO_ENABLED=0 e copiato in gcr.io/distroless/static-debian12:nonroot.".into(),
            doc_url: "https://docs.docker.com/guides/golang/build-images/".into(),
            distroless_tradeoff: Some("Distroless riduce al minimo la superficie d'attacco e le CVE di OS, ma non include shell (/bin/sh), curl o wget: il debug richiede kubectl debug con container effimeri e gli health check richiedono probe Kubernetes o subcommand nel binario.".into()),
            spec: DockerBuildSpec {
                id: "go-service".into(),
                name: "Go Microservice".into(),
                template_id: "go-distroless".into(),
                ecosystem: "Go".into(),
                runtime_version: "1.23-distroless".into(),
                build_context: "containers/go-service".into(),
                platform: Some("linux/amd64".into()),
                stages: vec![
                    BuildStage {
                        name: "build".into(),
                        role: "build".into(),
                        base_image: "golang:1.23-alpine".into(),
                        base_digest: None,
                        workdir: "/src".into(),
                        args: vec![],
                        env: vec![EnvEntry { key: "CGO_ENABLED".into(), value: "0".into() }],
                        copies: vec![
                            CopyStep { src: "go.mod go.sum".into(), dst: "./".into(), from_stage: None, chown: None },
                            CopyStep { src: ".".into(), dst: ".".into(), from_stage: None, chown: None },
                        ],
                        run_commands: vec!["go mod download".into(), "go build -trimpath -ldflags=\"-s -w\" -o /out/server ./cmd/server".into()],
                        cache_mounts: vec![CacheMount { target: "/go/pkg/mod".into(), id: Some("go-mod-cache".into()) }],
                        secret_mounts: vec![],
                    },
                    BuildStage {
                        name: "runtime".into(),
                        role: "runtime".into(),
                        base_image: "gcr.io/distroless/static-debian12:nonroot".into(),
                        base_digest: None,
                        workdir: "/".into(),
                        args: vec![],
                        env: vec![],
                        copies: vec![CopyStep { src: "/out/server".into(), dst: "/server".into(), from_stage: Some("build".into()), chown: None }],
                        run_commands: vec![],
                        cache_mounts: vec![],
                        secret_mounts: vec![],
                    },
                ],
                user: "65532".into(),
                uid: 65532,
                gid: 65532,
                expose_ports: vec![8080],
                entrypoint: vec!["/server".into()],
                cmd: vec![],
                healthcheck: None,
                oci_labels: default_oci_labels("go-service", "Go static distroless container"),
                build_target: Some("runtime".into()),
                registry: "localhost:5000".into(),
                repository: "go-service".into(),
                tag: "0.1.0".into(),
                selected_files: default_selected_files(),
                linked_architecture: None,
                linked_node: None,
                distroless_tradeoff: Some("Distroless non include shell o utility di rete: usa Kubernetes HTTP readiness/liveness probe e container effimeri per il debug.".into()),
            },
        },
        DockerTemplate {
            id: "rust-minimal".into(),
            version: "1.0.0".into(),
            ecosystem: "Rust".into(),
            title: "Rust (Cargo multi-stage → Debian Slim)".into(),
            description: "Compilazione Cargo release con cache target/registry e runtime debian:bookworm-slim non-root con soli certificati CA.".into(),
            doc_url: "https://docs.docker.com/guides/rust/build-images/".into(),
            distroless_tradeoff: Some("Usando debian:bookworm-slim al posto di scratch/distroless restano disponibili glibc e diagnostica base; per immagini ancora più piccole usare musl + distroless:static.".into()),
            spec: DockerBuildSpec {
                id: "rust-service".into(),
                name: "Rust Service".into(),
                template_id: "rust-minimal".into(),
                ecosystem: "Rust".into(),
                runtime_version: "1.83-slim".into(),
                build_context: "containers/rust-service".into(),
                platform: Some("linux/amd64".into()),
                stages: vec![
                    BuildStage {
                        name: "build".into(),
                        role: "build".into(),
                        base_image: "rust:1.83-slim".into(),
                        base_digest: None,
                        workdir: "/src".into(),
                        args: vec![],
                        env: vec![],
                        copies: vec![CopyStep { src: ".".into(), dst: ".".into(), from_stage: None, chown: None }],
                        run_commands: vec!["cargo build --release --locked".into()],
                        cache_mounts: vec![CacheMount { target: "/usr/local/cargo/registry".into(), id: Some("cargo-registry".into()) }],
                        secret_mounts: vec![],
                    },
                    BuildStage {
                        name: "runtime".into(),
                        role: "runtime".into(),
                        base_image: "debian:bookworm-slim".into(),
                        base_digest: None,
                        workdir: "/app".into(),
                        args: vec![],
                        env: vec![],
                        copies: vec![CopyStep { src: "/src/target/release/app".into(), dst: "/app/app".into(), from_stage: Some("build".into()), chown: Some("10001:10001".into()) }],
                        run_commands: vec!["apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/* && groupadd -g 10001 app && useradd -r -u 10001 -g app app".into()],
                        cache_mounts: vec![],
                        secret_mounts: vec![],
                    },
                ],
                user: "10001".into(),
                uid: 10001,
                gid: 10001,
                expose_ports: vec![8080],
                entrypoint: vec!["/app/app".into()],
                cmd: vec![],
                healthcheck: None,
                oci_labels: default_oci_labels("rust-service", "Rust production container"),
                build_target: Some("runtime".into()),
                registry: "localhost:5000".into(),
                repository: "rust-service".into(),
                tag: "0.1.0".into(),
                selected_files: default_selected_files(),
                linked_architecture: None,
                linked_node: None,
                distroless_tradeoff: Some("debian:bookworm-slim garantisce compatibilità glibc; per superficie minima valutare target musl + distroless.".into()),
            },
        },
        DockerTemplate {
            id: "frontend-vite-nginx".into(),
            version: "1.0.0".into(),
            ecosystem: "Frontend".into(),
            title: "Frontend Statico (React / Vite → Nginx non-root)".into(),
            description: "Build Vite su Node 22 e serving statico su nginxinc/nginx-unprivileged:1.27-alpine in ascolto su porta 8080 (non-root).".into(),
            doc_url: "https://docs.docker.com/guides/reactjs/containerize/".into(),
            distroless_tradeoff: None,
            spec: DockerBuildSpec {
                id: "web-frontend".into(),
                name: "React Vite Frontend".into(),
                template_id: "frontend-vite-nginx".into(),
                ecosystem: "Frontend".into(),
                runtime_version: "nginx-1.27-alpine".into(),
                build_context: "containers/web-frontend".into(),
                platform: Some("linux/amd64".into()),
                stages: vec![
                    BuildStage {
                        name: "build".into(),
                        role: "build".into(),
                        base_image: "node:22-alpine".into(),
                        base_digest: None,
                        workdir: "/app".into(),
                        args: vec![],
                        env: vec![],
                        copies: vec![
                            CopyStep { src: "package*.json".into(), dst: "./".into(), from_stage: None, chown: None },
                            CopyStep { src: ".".into(), dst: ".".into(), from_stage: None, chown: None },
                        ],
                        run_commands: vec!["npm ci".into(), "npm run build".into()],
                        cache_mounts: vec![CacheMount { target: "/root/.npm".into(), id: Some("npm-cache".into()) }],
                        secret_mounts: vec![],
                    },
                    BuildStage {
                        name: "runtime".into(),
                        role: "runtime".into(),
                        base_image: "nginxinc/nginx-unprivileged:1.27-alpine".into(),
                        base_digest: None,
                        workdir: "/usr/share/nginx/html".into(),
                        args: vec![],
                        env: vec![],
                        copies: vec![CopyStep { src: "/app/dist".into(), dst: "/usr/share/nginx/html".into(), from_stage: Some("build".into()), chown: Some("101:101".into()) }],
                        run_commands: vec![],
                        cache_mounts: vec![],
                        secret_mounts: vec![],
                    },
                ],
                user: "101".into(),
                uid: 101,
                gid: 101,
                expose_ports: vec![8080],
                entrypoint: vec!["nginx".into()],
                cmd: vec!["-g".into(), "daemon off;".into()],
                healthcheck: Some(http_health(8080, "/")),
                oci_labels: default_oci_labels("web-frontend", "Static frontend served by unprivileged Nginx"),
                build_target: Some("runtime".into()),
                registry: "localhost:5000".into(),
                repository: "web-frontend".into(),
                tag: "0.1.0".into(),
                selected_files: default_selected_files(),
                linked_architecture: None,
                linked_node: None,
                distroless_tradeoff: None,
            },
        },
        DockerTemplate {
            id: "keycloak-optimized".into(),
            version: "1.0.0".into(),
            ecosystem: "Identity".into(),
            title: "Keycloak Custom (Build ottimizzata, provider e temi)".into(),
            description: "Separazione esplicita opzioni build-time (kc.sh build) e runtime (kc.sh start --optimized) con provider e temi custom, mai modalità start-dev.".into(),
            doc_url: "https://www.keycloak.org/server/containers".into(),
            distroless_tradeoff: Some("L'immagine ufficiale Keycloak 26 è basata su UBI micro (senza shell estesa né package manager): verificare sempre la compatibilità dei provider JAR e dei temi con la minor release target.".into()),
            spec: DockerBuildSpec {
                id: "keycloak-custom".into(),
                name: "Keycloak Optimized".into(),
                template_id: "keycloak-optimized".into(),
                ecosystem: "Identity".into(),
                runtime_version: "26.2".into(),
                build_context: "containers/keycloak-custom".into(),
                platform: Some("linux/amd64".into()),
                stages: vec![
                    BuildStage {
                        name: "builder".into(),
                        role: "build".into(),
                        base_image: "quay.io/keycloak/keycloak:26.2".into(),
                        base_digest: None,
                        workdir: "/opt/keycloak".into(),
                        args: vec![],
                        env: vec![
                            EnvEntry { key: "KC_HEALTH_ENABLED".into(), value: "true".into() },
                            EnvEntry { key: "KC_METRICS_ENABLED".into(), value: "true".into() },
                            EnvEntry { key: "KC_DB".into(), value: "postgres".into() },
                        ],
                        copies: vec![
                            CopyStep { src: "providers/".into(), dst: "/opt/keycloak/providers/".into(), from_stage: None, chown: None },
                            CopyStep { src: "themes/".into(), dst: "/opt/keycloak/themes/".into(), from_stage: None, chown: None },
                        ],
                        run_commands: vec!["/opt/keycloak/bin/kc.sh build".into()],
                        cache_mounts: vec![],
                        secret_mounts: vec![],
                    },
                    BuildStage {
                        name: "runtime".into(),
                        role: "runtime".into(),
                        base_image: "quay.io/keycloak/keycloak:26.2".into(),
                        base_digest: None,
                        workdir: "/opt/keycloak".into(),
                        args: vec![],
                        env: vec![],
                        copies: vec![CopyStep { src: "/opt/keycloak/".into(), dst: "/opt/keycloak/".into(), from_stage: Some("builder".into()), chown: None }],
                        run_commands: vec![],
                        cache_mounts: vec![],
                        secret_mounts: vec![],
                    },
                ],
                user: "1000".into(),
                uid: 1000,
                gid: 1000,
                expose_ports: vec![8080, 9000],
                entrypoint: vec!["/opt/keycloak/bin/kc.sh".into()],
                cmd: vec!["start".into(), "--optimized".into()],
                healthcheck: None,
                oci_labels: default_oci_labels("keycloak-custom", "Optimized Keycloak production image"),
                build_target: Some("runtime".into()),
                registry: "localhost:5000".into(),
                repository: "keycloak-custom".into(),
                tag: "26.2.0".into(),
                selected_files: default_selected_files(),
                linked_architecture: None,
                linked_node: None,
                distroless_tradeoff: Some("Keycloak UBI micro non include curl/wget: usare Kubernetes HTTP probe sulla porta management 9000 (/health/live, /health/ready).".into()),
            },
        },
        DockerTemplate {
            id: "generic-custom".into(),
            version: "1.0.0".into(),
            ecosystem: "Generic".into(),
            title: "Dockerfile personalizzato (multi-stage)".into(),
            description: "Struttura pulita multi-stage non-root personalizzabile con Visual Build Stage Designer.".into(),
            doc_url: "https://docs.docker.com/build/building/best-practices/".into(),
            distroless_tradeoff: None,
            spec: DockerBuildSpec {
                id: "custom-service".into(),
                name: "Custom Service".into(),
                template_id: "generic-custom".into(),
                ecosystem: "Generic".into(),
                runtime_version: "alpine-3.21".into(),
                build_context: "containers/custom-service".into(),
                platform: Some("linux/amd64".into()),
                stages: vec![
                    BuildStage {
                        name: "runtime".into(),
                        role: "runtime".into(),
                        base_image: "alpine:3.21".into(),
                        base_digest: None,
                        workdir: "/app".into(),
                        args: vec![],
                        env: vec![],
                        copies: vec![CopyStep { src: ".".into(), dst: ".".into(), from_stage: None, chown: Some("10001:10001".into()) }],
                        run_commands: vec!["addgroup -g 10001 app && adduser -D -u 10001 -G app app".into()],
                        cache_mounts: vec![],
                        secret_mounts: vec![],
                    },
                ],
                user: "10001".into(),
                uid: 10001,
                gid: 10001,
                expose_ports: vec![8080],
                entrypoint: vec!["/app/start".into()],
                cmd: vec![],
                healthcheck: None,
                oci_labels: default_oci_labels("custom-service", "Custom production container"),
                build_target: Some("runtime".into()),
                registry: "localhost:5000".into(),
                repository: "custom-service".into(),
                tag: "0.1.0".into(),
                selected_files: default_selected_files(),
                linked_architecture: None,
                linked_node: None,
                distroless_tradeoff: None,
            },
        },
    ]
}

// ------------------------------------------------------------------ Deterministic File Generation (§14.5)

fn json_exec_array(parts: &[String]) -> String {
    let encoded: Vec<String> = parts.iter().map(|p| serde_json::to_string(p).unwrap_or_else(|_| format!("\"{p}\""))).collect();
    format!("[{}]", encoded.join(", "))
}

pub fn render_dockerfile(spec: &DockerBuildSpec) -> String {
    let mut out = String::new();
    out.push_str("# syntax=docker/dockerfile:1\n");
    out.push_str(&format!("# Generated by Stratum Docker Image Studio — template {} ({})\n\n", spec.template_id, spec.ecosystem));

    let last_idx = spec.stages.len().saturating_sub(1);
    for (idx, st) in spec.stages.iter().enumerate() {
        let base = match st.base_digest.as_deref().map(str::trim).filter(|d| !d.is_empty()) {
            Some(digest) => format!("{}@{digest}", st.base_image.trim()),
            None => st.base_image.trim().to_string(),
        };
        let plat = spec.platform.as_deref().map(str::trim).filter(|p| !p.is_empty());
        if let Some(p) = plat {
            out.push_str(&format!("FROM --platform={p} {base} AS {}\n", st.name));
        } else {
            out.push_str(&format!("FROM {base} AS {}\n", st.name));
        }
        if !st.workdir.trim().is_empty() {
            out.push_str(&format!("WORKDIR {}\n", st.workdir.trim()));
        }
        for a in &st.args {
            if a.value.is_empty() {
                out.push_str(&format!("ARG {}\n", a.key.trim()));
            } else {
                out.push_str(&format!("ARG {}={}\n", a.key.trim(), a.value.trim()));
            }
        }
        for e in &st.env {
            out.push_str(&format!("ENV {}={}\n", e.key.trim(), serde_json::to_string(e.value.trim()).unwrap_or_else(|_| e.value.clone())));
        }
        for c in &st.copies {
            let mut line = String::from("COPY");
            if let Some(from) = c.from_stage.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                line.push_str(&format!(" --from={from}"));
            }
            if let Some(chown) = c.chown.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                line.push_str(&format!(" --chown={chown}"));
            }
            line.push_str(&format!(" {} {}\n", c.src.trim(), c.dst.trim()));
            out.push_str(&line);
        }
        for (r_idx, cmd) in st.run_commands.iter().enumerate() {
            let trimmed = cmd.trim();
            if trimmed.is_empty() {
                continue;
            }
            let mut mounts = String::new();
            if r_idx == 0 {
                for cm in &st.cache_mounts {
                    if let Some(id) = cm.id.as_deref().filter(|s| !s.trim().is_empty()) {
                        mounts.push_str(&format!(" --mount=type=cache,id={},target={}", id.trim(), cm.target.trim()));
                    } else {
                        mounts.push_str(&format!(" --mount=type=cache,target={}", cm.target.trim()));
                    }
                }
                for sm in &st.secret_mounts {
                    mounts.push_str(&format!(" --mount=type=secret,id={},target={}", sm.id.trim(), sm.target.trim()));
                }
            }
            out.push_str(&format!("RUN{mounts} {trimmed}\n"));
        }

        if idx == last_idx {
            for (k, v) in &spec.oci_labels {
                if !k.trim().is_empty() && !v.trim().is_empty() {
                    out.push_str(&format!(
                        "LABEL {}={}\n",
                        k.trim(),
                        serde_json::to_string(v.trim()).unwrap_or_else(|_| format!("\"{v}\""))
                    ));
                }
            }
            let user_val = if !spec.user.trim().is_empty() {
                spec.user.trim().to_string()
            } else {
                format!("{}:{}", spec.uid, spec.gid)
            };
            out.push_str(&format!("USER {user_val}\n"));
            for port in &spec.expose_ports {
                out.push_str(&format!("EXPOSE {port}\n"));
            }
            if let Some(hc) = &spec.healthcheck {
                if hc.enabled && !hc.command.is_empty() {
                    let hc_cmd = if hc.command[0] == "CMD-SHELL" && hc.command.len() >= 2 {
                        format!("CMD-SHELL {}", hc.command[1])
                    } else {
                        let body = if hc.command[0] == "CMD" { &hc.command[1..] } else { &hc.command[..] };
                        format!("CMD {}", json_exec_array(body))
                    };
                    out.push_str(&format!(
                        "HEALTHCHECK --interval={} --timeout={} --start-period={} --retries={} {}\n",
                        hc.interval, hc.timeout, hc.start_period, hc.retries, hc_cmd
                    ));
                }
            }
            if !spec.entrypoint.is_empty() {
                out.push_str(&format!("ENTRYPOINT {}\n", json_exec_array(&spec.entrypoint)));
            }
            if !spec.cmd.is_empty() {
                out.push_str(&format!("CMD {}\n", json_exec_array(&spec.cmd)));
            }
        }
        out.push('\n');
    }
    out
}

pub fn render_dockerignore(spec: &DockerBuildSpec) -> String {
    let mut lines = vec![
        "# Generated by Stratum Docker Image Studio",
        ".git",
        ".gitignore",
        ".stratum",
        ".env",
        ".env.*",
        "*.pem",
        "*.key",
        "*.p12",
        "*.tfstate",
        "*.tfstate.*",
        "*.tfvars",
        "Dockerfile*",
        "compose*.yaml",
        "docker-compose*.yml",
        "README.md",
        "build.sh",
        "build.ps1",
        "stratum-image.json",
    ];
    match spec.ecosystem.as_str() {
        "Node.js" | "Frontend" => lines.extend(["node_modules", "npm-debug.log*", "dist", "coverage", ".vite"]),
        "Java" => lines.extend(["target", "build", ".gradle", "*.iml"]),
        "Python" => lines.extend(["__pycache__", "*.pyc", ".venv", "venv", ".pytest_cache"]),
        "PHP" => lines.extend(["vendor", "storage/logs", "bootstrap/cache"]),
        "Rust" => lines.extend(["target"]),
        "Go" => lines.extend(["bin"]),
        _ => {}
    }
    format!("{}\n", lines.join("\n"))
}

pub fn render_compose(spec: &DockerBuildSpec) -> String {
    let svc = safe_slug(&spec.id);
    let image = full_image_ref(spec);
    let ports = if spec.expose_ports.is_empty() {
        String::new()
    } else {
        let mut p = String::from("    ports:\n");
        for port in &spec.expose_ports {
            p.push_str(&format!("      - \"127.0.0.1:{port}:{port}\"\n"));
        }
        p
    };
    format!(
        concat!(
            "# Generated by Stratum Docker Image Studio (local sandbox profile — no plaintext secrets)\n",
            "services:\n",
            "  {svc}:\n",
            "    image: {image}\n",
            "    build:\n",
            "      context: .\n",
            "      dockerfile: Dockerfile\n",
            "    security_opt:\n",
            "      - no-new-privileges:true\n",
            "    cap_drop:\n",
            "      - ALL\n",
            "    read_only: true\n",
            "    tmpfs:\n",
            "      - /tmp\n",
            "{ports}",
            "    restart: unless-stopped\n",
        ),
        svc = svc,
        image = image,
        ports = ports,
    )
}

pub fn render_readme(spec: &DockerBuildSpec) -> String {
    let image = full_image_ref(spec);
    let stages: Vec<String> = spec.stages.iter().map(|s| format!("- `{}` ({}) — base `{}`", s.name, s.role, s.base_image)).collect();
    let tradeoff = spec
        .distroless_tradeoff
        .as_deref()
        .map(|t| format!("\n## Trade-off immagine minimale / distroless\n\n{t}\n"))
        .unwrap_or_default();
    format!(
        "# {} (`{image}`)\n\n\
Generato da **Stratum Docker Image Studio** (template `{}` · {}).\n\n\
## Stage di build\n\n{}\n{}\n\
## Build locale\n\n\
```bash\n\
docker build -t {image} .\n\
```\n\n\
## Sicurezza\n\n\
- Utente runtime non-root (`{}` / UID `{}` GID `{}`).\n\
- Nessun segreto incorporato nell'immagine: usare BuildKit secret mounts in build e Kubernetes Secret / variabili `.env` a runtime.\n\
- Il push verso il registry è sempre un comando manuale esplicito (`docker push {image}`).\n",
        spec.name,
        spec.template_id,
        spec.ecosystem,
        stages.join("\n"),
        tradeoff,
        spec.user,
        spec.uid,
        spec.gid
    )
}

pub fn render_build_sh(spec: &DockerBuildSpec) -> String {
    let image = full_image_ref(spec);
    let target_flag = spec.build_target.as_deref().filter(|t| !t.trim().is_empty()).map(|t| format!(" --target {t}")).unwrap_or_default();
    let plat_flag = spec.platform.as_deref().filter(|p| !p.trim().is_empty()).map(|p| format!(" --platform {p}")).unwrap_or_default();
    format!(
        "#!/usr/bin/env bash\nset -euo pipefail\n\n# Generated by Stratum Docker Image Studio (never executed automatically)\nDOCKER_BUILDKIT=1 docker build{plat_flag}{target_flag} -t \"{image}\" .\n"
    )
}

pub fn render_build_ps1(spec: &DockerBuildSpec) -> String {
    let image = full_image_ref(spec);
    let target_flag = spec.build_target.as_deref().filter(|t| !t.trim().is_empty()).map(|t| format!(" --target {t}")).unwrap_or_default();
    let plat_flag = spec.platform.as_deref().filter(|p| !p.trim().is_empty()).map(|p| format!(" --platform {p}")).unwrap_or_default();
    format!(
        "$ErrorActionPreference = 'Stop'\n# Generated by Stratum Docker Image Studio (never executed automatically)\n$env:DOCKER_BUILDKIT = '1'\ndocker build{plat_flag}{target_flag} -t \"{image}\" .\n"
    )
}

pub fn generate_files(spec: &DockerBuildSpec) -> Result<Vec<GeneratedFile>, String> {
    check_build_spec(spec)?;
    let selected: HashSet<&str> = spec.selected_files.iter().map(String::as_str).collect();
    let mut out = Vec::new();
    type FileGen = (&'static str, &'static str, fn(&DockerBuildSpec) -> String);
    let candidates: [FileGen; 6] = [
        ("Dockerfile", "dockerfile", render_dockerfile),
        (".dockerignore", "plaintext", render_dockerignore),
        ("compose.yaml", "yaml", render_compose),
        ("README.md", "markdown", render_readme),
        ("build.sh", "shell", render_build_sh),
        ("build.ps1", "powershell", render_build_ps1),
    ];
    for (name, lang, gen) in candidates {
        if selected.is_empty() || selected.contains(name) {
            out.push(GeneratedFile {
                path: name.into(),
                language: lang.into(),
                content: gen(spec),
            });
        }
    }
    Ok(out)
}

// ------------------------------------------------------------------ Best-Practice Linter (§14.5)

fn scan_dockerfile_env_secrets(dockerfile: &str) -> Vec<(usize, String)> {
    let mut hits = Vec::new();
    for (i, raw_line) in dockerfile.lines().enumerate() {
        let trimmed = raw_line.trim();
        let upper = trimmed.to_ascii_uppercase();
        let rest = if upper.starts_with("ENV ") || upper.starts_with("ARG ") {
            trimmed[4..].trim()
        } else {
            continue;
        };
        if rest.contains('=') {
            for tok in rest.split_whitespace() {
                if let Some((k, v)) = tok.split_once('=') {
                    if secrets::secret_key(k) && secrets::literal_value(v) {
                        hits.push((i + 1, k.to_string()));
                    }
                }
            }
        } else if let Some((k, v)) = rest.split_once(char::is_whitespace) {
            if secrets::secret_key(k) && secrets::literal_value(v.trim()) {
                hits.push((i + 1, k.to_string()));
            }
        }
    }
    hits
}

pub fn lint_dockerfile(dockerfile: &str, has_dockerignore: bool, compose_text: Option<&str>) -> Vec<DockerLintFinding> {
    let mut findings = Vec::new();

    for hit in secrets::scan("Dockerfile", dockerfile) {
        findings.push(DockerLintFinding {
            severity: "error",
            rule: "secret-in-dockerfile",
            line: hit.line,
            message: format!("Possibile segreto in chiaro nel Dockerfile: {}", hit.message),
            suggestion: "Rimuovi il segreto dal Dockerfile; usa BuildKit --mount=type=secret in build o Kubernetes Secret a runtime.".into(),
        });
    }
    for (line, key) in scan_dockerfile_env_secrets(dockerfile) {
        findings.push(DockerLintFinding {
            severity: "error",
            rule: "secret-in-dockerfile",
            line,
            message: format!("Possibile segreto in chiaro in ENV/ARG ({key})."),
            suggestion: "Non inserire credenziali in ENV o ARG: usa BuildKit --mount=type=secret in build o Kubernetes Secret a runtime.".into(),
        });
    }

    let mut from_count = 0usize;
    let mut final_stage_user: Option<(usize, String)> = None;
    let mut has_healthcheck = false;
    let mut has_compiler_hint = false;

    for (i, raw_line) in dockerfile.lines().enumerate() {
        let line_no = i + 1;
        let trimmed = raw_line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let upper = trimmed.to_ascii_uppercase();

        if upper.starts_with("FROM ") {
            from_count += 1;
            final_stage_user = None; // reset for each new stage
            let tokens: Vec<&str> = trimmed.split_whitespace().collect();
            let image_tok = tokens.iter().skip(1).find(|t| !t.starts_with("--")).copied().unwrap_or("");
            if !image_tok.eq_ignore_ascii_case("scratch") && !image_tok.contains("@sha256:") {
                let tag = image_tok.rsplit_once(':').map(|(_, t)| t);
                if tag.is_none() || tag == Some("latest") {
                    findings.push(DockerLintFinding {
                        severity: "warning",
                        rule: "unpinned-base-image",
                        line: line_no,
                        message: format!("Immagine base '{image_tok}' priva di versione specifica o con ':latest'."),
                        suggestion: "Fissa una versione esplicita (es. node:22-alpine) e opzionalmente il digest @sha256:...".into(),
                    });
                }
            }
            if ["maven", "gradle", "golang", "rust", "gcc", "sdk"].iter().any(|k| image_tok.to_ascii_lowercase().contains(k)) {
                has_compiler_hint = true;
            }
        } else if upper.starts_with("USER ") {
            let u = trimmed[5..].trim().to_string();
            final_stage_user = Some((line_no, u));
        } else if upper.starts_with("ADD ") && !trimmed.contains(".tar") {
            findings.push(DockerLintFinding {
                severity: "warning",
                rule: "prefer-copy-over-add",
                line: line_no,
                message: "Usa COPY invece di ADD per file locali (ADD estrae archivi e scarica URL implicitamente).".into(),
                suggestion: "Sostituisci ADD con COPY.".into(),
            });
        } else if upper.starts_with("ENTRYPOINT ") {
            let arg = trimmed[11..].trim();
            if !arg.starts_with('[') {
                findings.push(DockerLintFinding {
                    severity: "warning",
                    rule: "shell-form-entrypoint",
                    line: line_no,
                    message: "ENTRYPOINT in forma shell impedisce la propagazione corretta di SIGTERM al processo applicativo.".into(),
                    suggestion: "Usa la forma exec JSON: ENTRYPOINT [\"/app/server\"].".into(),
                });
            }
        } else if upper.starts_with("CMD ") {
            let arg = trimmed[4..].trim();
            if !arg.starts_with('[') {
                findings.push(DockerLintFinding {
                    severity: "warning",
                    rule: "shell-form-cmd",
                    line: line_no,
                    message: "CMD in forma shell avvia /bin/sh -c come PID 1 e compromette il graceful shutdown (SIGTERM).".into(),
                    suggestion: "Usa la forma exec JSON: CMD [\"node\", \"server.js\"].".into(),
                });
            }
        } else if upper.starts_with("HEALTHCHECK ") && !upper.contains("HEALTHCHECK NONE") {
            has_healthcheck = true;
        } else if upper.starts_with("RUN ") {
            let low = trimmed.to_ascii_lowercase();
            if (low.contains("curl ") || low.contains("wget ")) && (low.contains("| sh") || low.contains("| bash") || low.contains("|sh")) {
                findings.push(DockerLintFinding {
                    severity: "error",
                    rule: "pipe-remote-script",
                    line: line_no,
                    message: "Esecuzione diretta di script remoto via pipe (curl/wget | sh) non riproducibile e insicura.".into(),
                    suggestion: "Scarica un artefatto versionato e verifica il checksum SHA-256 prima dell'installazione.".into(),
                });
            }
        }
    }

    if from_count == 0 {
        findings.push(DockerLintFinding {
            severity: "error",
            rule: "missing-from",
            line: 1,
            message: "Il Dockerfile non contiene alcuna istruzione FROM.".into(),
            suggestion: "Aggiungi almeno uno stage FROM <immagine-base>.".into(),
        });
    } else {
        match final_stage_user {
            None => findings.push(DockerLintFinding {
                severity: "warning",
                rule: "missing-non-root-user",
                line: dockerfile.lines().count().max(1),
                message: "Nessuna istruzione USER nello stage finale: il container rischia di girare come root.".into(),
                suggestion: "Aggiungi un utente non-root (es. USER 10001:10001 o USER node).".into(),
            }),
            Some((line_no, u)) if matches!(u.split(':').next().unwrap_or(""), "root" | "0") => findings.push(DockerLintFinding {
                severity: "warning",
                rule: "root-user",
                line: line_no,
                message: format!("Lo stage finale imposta USER {u} (privilegi root)."),
                suggestion: "Passa a un utente non privilegiato prima di ENTRYPOINT/CMD.".into(),
            }),
            _ => {}
        }
        if from_count == 1 && has_compiler_hint {
            findings.push(DockerLintFinding {
                severity: "info",
                rule: "prefer-multistage",
                line: 1,
                message: "Build single-stage con immagine SDK/compilatore: aumenta dimensione e superficie CVE.".into(),
                suggestion: "Separa lo stage di build dallo stage runtime con COPY --from=build.".into(),
            });
        }
    }

    if !has_dockerignore {
        findings.push(DockerLintFinding {
            severity: "warning",
            rule: "missing-dockerignore",
            line: 1,
            message: "File .dockerignore assente: il build context rischia di inviare .git, node_modules o file .env.".into(),
            suggestion: "Genera e includi .dockerignore nel build context.".into(),
        });
    }
    if !has_healthcheck && from_count > 0 {
        findings.push(DockerLintFinding {
            severity: "info",
            rule: "missing-healthcheck",
            line: 1,
            message: "Nessuna direttiva HEALTHCHECK definita (accettabile su Kubernetes se sono configurate readiness/liveness probe).".into(),
            suggestion: "Valuta HEALTHCHECK per ambienti Docker/Compose o verifica le probe Kubernetes.".into(),
        });
    }

    if let Some(comp) = compose_text {
        for hit in secrets::scan("compose.yaml", comp) {
            findings.push(DockerLintFinding {
                severity: "error",
                rule: "secret-in-compose",
                line: hit.line,
                message: format!("Possibile segreto in compose.yaml: {}", hit.message),
                suggestion: "Usa variabili d'ambiente in .env locale non versionato o Docker/Kubernetes Secret.".into(),
            });
        }
        for (i, l) in comp.lines().enumerate() {
            let low = l.trim().to_ascii_lowercase();
            if low.contains("privileged: true") || low.contains("network_mode: host") || low.contains("/var/run/docker.sock") {
                findings.push(DockerLintFinding {
                    severity: "error",
                    rule: "unsafe-compose-option",
                    line: i + 1,
                    message: format!("Opzione Compose non sicura: {}", l.trim()),
                    suggestion: "Evita privileged, host network e mount del socket Docker.".into(),
                });
            }
        }
    }

    findings
}

// ------------------------------------------------------------------ Workspace Persistence

fn safe_generated_filename(name: &str) -> Result<&str, String> {
    if matches!(name, "Dockerfile" | ".dockerignore" | "compose.yaml" | "README.md" | "build.sh" | "build.ps1") {
        Ok(name)
    } else {
        Err(format!("nome file Docker Studio non ammesso: '{name}'"))
    }
}

pub fn list_designs(root: &Path) -> Result<Vec<SavedDesignSummary>, String> {
    let dir = root.join(CONTAINERS_DIR);
    if !dir.is_dir() {
        return Ok(Vec::new());
    }
    let mut out = Vec::new();
    let mut entries: Vec<_> = fs::read_dir(&dir).map_err(io_err)?.collect::<Result<_, _>>().map_err(io_err)?;
    entries.sort_by_key(|e| e.file_name());
    for entry in entries {
        let p = entry.path();
        if !p.is_dir() {
            continue;
        }
        let meta_path = p.join(DESIGN_FILE);
        let Ok(text) = fs::read_to_string(&meta_path) else { continue };
        let Ok(spec) = serde_json::from_str::<DockerBuildSpec>(&text) else { continue };
        let mut files = Vec::new();
        for f in ["Dockerfile", ".dockerignore", "compose.yaml", "README.md", "build.sh", "build.ps1"] {
            if p.join(f).is_file() {
                files.push(f.into());
            }
        }
        out.push(SavedDesignSummary {
            image_ref: full_image_ref(&spec),
            id: spec.id,
            name: spec.name,
            template_id: spec.template_id,
            ecosystem: spec.ecosystem,
            files,
            linked_architecture: spec.linked_architecture,
            linked_node: spec.linked_node,
        });
    }
    Ok(out)
}

pub fn load_design(root: &Path, id: &str) -> Result<SavedDesignDetail, String> {
    if !edit::safe_id(id) {
        return Err("id immagine non valido".into());
    }
    let dir = root.join(CONTAINERS_DIR).join(id);
    let text = fs::read_to_string(dir.join(DESIGN_FILE)).map_err(|_| format!("design immagine '{id}' non trovato"))?;
    let spec: DockerBuildSpec = serde_json::from_str(&text).map_err(|e| format!("stratum-image.json non valido: {e}"))?;
    let mut files = Vec::new();
    for (name, lang) in [
        ("Dockerfile", "dockerfile"),
        (".dockerignore", "plaintext"),
        ("compose.yaml", "yaml"),
        ("README.md", "markdown"),
        ("build.sh", "shell"),
        ("build.ps1", "powershell"),
    ] {
        let fp = dir.join(name);
        if fp.is_file() {
            let content = fs::read_to_string(&fp).map_err(io_err)?;
            files.push(GeneratedFile { path: name.into(), language: lang.into(), content });
        }
    }
    let df = files.iter().find(|f| f.path == "Dockerfile").map(|f| f.content.as_str()).unwrap_or("");
    let has_ignore = files.iter().any(|f| f.path == ".dockerignore");
    let comp = files.iter().find(|f| f.path == "compose.yaml").map(|f| f.content.as_str());
    let findings = lint_dockerfile(df, has_ignore, comp);
    Ok(SavedDesignDetail { spec, files, findings })
}

pub fn save_design(root: &Path, spec: DockerBuildSpec, files: Vec<GeneratedFile>) -> Result<SavedDesignDetail, String> {
    check_build_spec(&spec)?;
    for f in &files {
        safe_generated_filename(&f.path)?;
        let hits = secrets::scan(&f.path, &f.content);
        if !hits.is_empty() {
            return Err(format!("salvataggio bloccato: possibile segreto in {} (riga {}: {})", f.path, hits[0].line, hits[0].message));
        }
        if f.path == "Dockerfile" {
            if let Some((line, key)) = scan_dockerfile_env_secrets(&f.content).into_iter().next() {
                return Err(format!("salvataggio bloccato: possibile segreto in Dockerfile (riga {line}: ENV/ARG {key})"));
            }
        }
    }
    let dir = root.join(CONTAINERS_DIR).join(&spec.id);
    fs::create_dir_all(&dir).map_err(io_err)?;
    let spec_json = serde_json::to_string_pretty(&spec).map_err(|e| e.to_string())?;
    edit::write_atomic(&dir.join(DESIGN_FILE), &spec_json)?;

    let kept: HashSet<&str> = files.iter().map(|f| f.path.as_str()).collect();
    for name in ["Dockerfile", ".dockerignore", "compose.yaml", "README.md", "build.sh", "build.ps1"] {
        let fp = dir.join(name);
        if !kept.contains(name) && fp.is_file() {
            let _ = fs::remove_file(fp);
        }
    }
    for f in &files {
        edit::write_atomic(&dir.join(&f.path), &f.content)?;
    }
    load_design(root, &spec.id)
}

// ------------------------------------------------------------------ Context Resolution & Pre-flight (WP-5.2)

fn resolve_build_context(workspace: &Path, raw_context: &str) -> Result<(PathBuf, bool), String> {
    let trimmed = raw_context.trim();
    if trimmed.is_empty() || trimmed.contains('\0') || trimmed.chars().any(char::is_control) {
        return Err("build context non valido".into());
    }
    if trimmed.starts_with(r"\\") {
        return Err("percorsi UNC di rete non ammessi come build context".into());
    }
    let ws_canon = workspace.canonicalize().map_err(io_err)?;
    let candidate = PathBuf::from(trimmed);
    let resolved = if candidate.is_absolute() {
        candidate
    } else {
        if candidate.components().any(|c| matches!(c, Component::ParentDir)) {
            return Err("path traversal ('..') non ammesso nel build context relativo".into());
        }
        workspace.join(candidate)
    };
    if !resolved.exists() {
        return Err(format!("directory build context non trovata: {}", resolved.display()));
    }
    let meta = fs::symlink_metadata(&resolved).map_err(io_err)?;
    if meta.file_type().is_symlink() || !meta.is_dir() {
        return Err("il build context deve essere una directory reale (nessun symlink)".into());
    }
    let canon = resolved.canonicalize().map_err(io_err)?;
    let external = !canon.starts_with(&ws_canon);
    // Docker CLI on Windows rejects verbatim `\\?\C:\...` prefixes produced by `fs::canonicalize`.
    #[cfg(windows)]
    let clean_path = {
        let s = canon.to_string_lossy();
        if let Some(stripped) = s.strip_prefix(r"\\?\") {
            PathBuf::from(stripped)
        } else {
            canon
        }
    };
    #[cfg(not(windows))]
    let clean_path = canon;
    Ok((clean_path, external))
}

fn parse_ignore_rules(text: Option<&str>) -> Vec<String> {
    text.unwrap_or("")
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty() && !l.starts_with('#') && !l.starts_with('!'))
        .map(|l| l.trim_start_matches("./").trim_end_matches('/').to_string())
        .collect()
}

fn is_ignored_path(rel: &str, rules: &[String]) -> bool {
    let parts: Vec<&str> = rel.split('/').collect();
    let file_name = parts.last().copied().unwrap_or("");
    for rule in rules {
        if rule == rel || parts.iter().any(|p| p == rule) {
            return true;
        }
        if let Some(ext) = rule.strip_prefix("*.") {
            if file_name.ends_with(&format!(".{ext}")) {
                return true;
            }
        } else if let Some(prefix) = rule.strip_suffix('*') {
            if file_name.starts_with(prefix) || rel.starts_with(prefix) {
                return true;
            }
        }
    }
    false
}

fn walk_context_files(
    base: &Path,
    dir: &Path,
    rules: &[String],
    total_count: &mut usize,
    total_bytes: &mut u64,
    sample: &mut Vec<String>,
    sensitive: &mut Vec<String>,
) -> Result<(), String> {
    if *total_count >= MAX_CONTEXT_WALK_FILES {
        return Ok(());
    }
    let Ok(rd) = fs::read_dir(dir) else { return Ok(()) };
    let mut entries: Vec<_> = rd.flatten().collect();
    entries.sort_by_key(|e| e.file_name());
    for entry in entries {
        if *total_count >= MAX_CONTEXT_WALK_FILES {
            break;
        }
        let path = entry.path();
        let Ok(meta) = fs::symlink_metadata(&path) else { continue };
        if meta.file_type().is_symlink() {
            continue;
        }
        let rel = path.strip_prefix(base).unwrap_or(&path).to_string_lossy().replace('\\', "/");
        if is_ignored_path(&rel, rules) {
            continue;
        }
        if meta.is_dir() {
            walk_context_files(base, &path, rules, total_count, total_bytes, sample, sensitive)?;
        } else if meta.is_file() {
            *total_count += 1;
            *total_bytes += meta.len();
            if sample.len() < MAX_CONTEXT_PREVIEW_FILES {
                sample.push(rel.clone());
            }
            let low = rel.to_ascii_lowercase();
            let name = low.rsplit('/').next().unwrap_or(&low);
            if name == ".env" || name.starts_with(".env.") || name.ends_with(".pem") || name.ends_with(".key") || name.ends_with(".tfstate") {
                sensitive.push(rel);
            }
        }
    }
    Ok(())
}

fn build_docker_argv(spec: &DockerBuildSpec, dockerfile_path: &Path, context_dir: &Path, use_buildx: bool) -> Vec<String> {
    let mut argv = Vec::new();
    if use_buildx {
        argv.push("buildx".into());
        argv.push("build".into());
        argv.push("--load".into());
    } else {
        argv.push("build".into());
    }
    argv.push("--progress=plain".into());
    argv.push("-f".into());
    argv.push(dockerfile_path.to_string_lossy().to_string());
    if let Some(p) = spec.platform.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        argv.push("--platform".into());
        argv.push(p.into());
    }
    if let Some(t) = spec.build_target.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        argv.push("--target".into());
        argv.push(t.into());
    }
    argv.push("-t".into());
    argv.push(full_image_ref(spec));
    argv.push(context_dir.to_string_lossy().to_string());
    argv
}

pub fn preflight_build(
    workspace: &Path,
    spec: &DockerBuildSpec,
    dockerfile: &str,
    dockerignore: Option<&str>,
) -> Result<BuildPreflight, String> {
    check_build_spec(spec)?;
    let (context_dir, external_context) = resolve_build_context(workspace, &spec.build_context)?;

    let docker_version = exec::run("docker", &["version".into(), "--format".into(), "{{.Client.Version}}".into()], None, &[], Duration::from_secs(5))
        .ok()
        .filter(|o| o.code == Some(0))
        .map(|o| o.stdout.trim().to_string())
        .filter(|s| !s.is_empty());
    let docker_context = exec::run("docker", &["context".into(), "show".into()], None, &[], Duration::from_secs(5))
        .ok()
        .filter(|o| o.code == Some(0))
        .map(|o| o.stdout.trim().to_string())
        .filter(|s| !s.is_empty());
    let buildx_version = exec::run("docker", &["buildx".into(), "version".into()], None, &[], Duration::from_secs(5))
        .ok()
        .filter(|o| o.code == Some(0))
        .map(|o| o.stdout.trim().to_string())
        .filter(|s| !s.is_empty());
    let daemon_reachable = exec::run("docker", &["info".into(), "--format".into(), "{{.ServerVersion}}".into()], None, &[], Duration::from_secs(6))
        .is_ok_and(|o| o.code == Some(0));

    let ignore_disk = fs::read_to_string(context_dir.join(".dockerignore")).ok();
    let effective_ignore = dockerignore.or(ignore_disk.as_deref());
    let rules = parse_ignore_rules(effective_ignore);
    let mut included_files_count = 0usize;
    let mut context_bytes = 0u64;
    let mut included_files_sample = Vec::new();
    let mut sensitive_files = Vec::new();
    walk_context_files(&context_dir, &context_dir, &rules, &mut included_files_count, &mut context_bytes, &mut included_files_sample, &mut sensitive_files)?;

    let findings = lint_dockerfile(dockerfile, effective_ignore.is_some(), None);
    let mut risks = Vec::new();
    if !daemon_reachable {
        risks.push("Demone Docker non raggiungibile: avvia Docker Desktop / Docker Engine prima di eseguire la build.".into());
    }
    if external_context {
        risks.push("Il build context è esterno al workspace: verifica che il Dockerfile e i file sorgenti siano attendibili prima di avviare la build.".into());
    }
    if !sensitive_files.is_empty() {
        risks.push(format!("File potenzialmente sensibili nel build context (escludili in .dockerignore): {}", sensitive_files.join(", ")));
    }
    if context_bytes > 100 * 1024 * 1024 {
        risks.push(format!("Build context molto grande ({:.1} MiB): verifica .dockerignore.", context_bytes as f64 / (1024.0 * 1024.0)));
    }
    if findings.iter().any(|f| f.severity == "error") {
        risks.push("Il Dockerfile presenta errori bloccanti di sicurezza/sintassi (vedi risultati lint).".into());
    }

    let preview_df = context_dir.join("Dockerfile");
    let use_buildx = buildx_version.is_some();
    let argv = build_docker_argv(spec, &preview_df, &context_dir, use_buildx);
    let command_preview = exec::display("docker", &argv);
    let can_build = daemon_reachable && !findings.iter().any(|f| f.severity == "error");

    Ok(BuildPreflight {
        docker_version,
        docker_context,
        buildx_version,
        daemon_reachable,
        resolved_context: context_dir.to_string_lossy().to_string(),
        external_context,
        included_files_count,
        included_files_sample,
        context_bytes,
        command_argv: argv,
        command_preview,
        dockerfile_findings: findings,
        risks,
        can_build,
    })
}

pub fn cancel_build() {
    BUILD_CANCELLED.store(true, Ordering::SeqCst);
}

#[allow(clippy::too_many_arguments)]
pub fn run_build(
    workspace: &Path,
    spec: &DockerBuildSpec,
    dockerfile: &str,
    dockerignore: Option<&str>,
    allow_external_context: bool,
    timeout_secs: u64,
    emit_log: &(dyn Fn(&str) + Sync),
) -> Result<BuildResult, String> {
    let _busy = DOCKER_BUSY.try_lock().map_err(|_| "un'altra operazione Docker Studio è già in corso".to_string())?;
    BUILD_CANCELLED.store(false, Ordering::SeqCst);

    check_build_spec(spec)?;
    let (context_dir, external_context) = resolve_build_context(workspace, &spec.build_context)?;
    if external_context && !allow_external_context {
        return Err("build context esterno al workspace: conferma esplicitamente che i sorgenti e il Dockerfile sono attendibili prima di avviare la build".into());
    }
    let findings = lint_dockerfile(dockerfile, dockerignore.is_some() || context_dir.join(".dockerignore").is_file(), None);
    if let Some(err_f) = findings.iter().find(|f| f.severity == "error") {
        return Err(format!("build bloccata dal lint di sicurezza (riga {}): {}", err_f.line, err_f.message));
    }

    // Write staged Dockerfile inside `.stratum/tmp-docker/` so the edited Monaco buffer is what actually builds.
    let tmp_dir = workspace.join(".stratum").join("tmp-docker");
    fs::create_dir_all(&tmp_dir).map_err(io_err)?;
    let staged_df = tmp_dir.join(format!("{}-{}.Dockerfile", spec.id, std::process::id()));
    fs::write(&staged_df, dockerfile).map_err(io_err)?;

    let use_buildx = exec::run("docker", &["buildx".into(), "version".into()], None, &[], Duration::from_secs(4))
        .is_ok_and(|o| o.code == Some(0));
    let argv = build_docker_argv(spec, &staged_df, &context_dir, use_buildx);
    let command_preview = exec::display("docker", &argv);
    let timeout = Duration::from_secs(timeout_secs.clamp(15, MAX_BUILD_TIMEOUT_SECS));

    emit_log(&format!("$ {command_preview}"));
    let started = Instant::now();

    let mut cmd = Command::new("docker");
    cmd.args(&argv)
        .env("DOCKER_BUILDKIT", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }

    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(e) => {
            let _ = fs::remove_file(&staged_df);
            return Err(format!("docker non avviabile: {e}"));
        }
    };

    let logs = Arc::new(Mutex::new(Vec::<String>::new()));
    let spawn_reader = |pipe: Option<Box<dyn std::io::Read + Send>>, logs: Arc<Mutex<Vec<String>>>| {
        std::thread::spawn(move || {
            let Some(p) = pipe else { return };
            for line in BufReader::new(p).lines().map_while(Result::ok) {
                let clean = sanitize_log_line(&line);
                if let Ok(mut g) = logs.lock() {
                    if g.len() < 4000 {
                        g.push(clean);
                    }
                }
            }
        })
    };

    let t_out = spawn_reader(child.stdout.take().map(|p| Box::new(p) as Box<dyn std::io::Read + Send>), Arc::clone(&logs));
    let t_err = spawn_reader(child.stderr.take().map(|p| Box::new(p) as Box<dyn std::io::Read + Send>), Arc::clone(&logs));

    let mut cancelled = false;
    let mut timed_out = false;
    let mut emitted_idx = 0usize;
    let exit_code = loop {
        if let Ok(g) = logs.lock() {
            while emitted_idx < g.len() {
                emit_log(&g[emitted_idx]);
                emitted_idx += 1;
            }
        }
        if let Some(status) = child.try_wait().map_err(io_err)? {
            break status.code();
        }
        if BUILD_CANCELLED.load(Ordering::SeqCst) {
            cancelled = true;
            let _ = child.kill();
            let _ = child.wait();
            break None;
        }
        if started.elapsed() > timeout {
            timed_out = true;
            let _ = child.kill();
            let _ = child.wait();
            break None;
        }
        std::thread::sleep(Duration::from_millis(80));
    };

    let _ = t_out.join();
    let _ = t_err.join();
    let _ = fs::remove_file(&staged_df);

    let captured_logs = logs.lock().map(|g| g.clone()).unwrap_or_default();
    for line in captured_logs.iter().skip(emitted_idx) {
        emit_log(line);
    }

    let duration_ms = started.elapsed().as_millis() as u64;
    let image_ref = full_image_ref(spec);
    let success = exit_code == Some(0) && !cancelled && !timed_out;

    let inspection = if success { inspect_image(workspace, &image_ref).ok() } else { None };
    let error = if cancelled {
        Some("Build annullata dall'utente.".into())
    } else if timed_out {
        Some(format!("Build interrotta per timeout ({}s).", timeout.as_secs()))
    } else if !success {
        Some(format!("Build fallita (exit code {:?}).", exit_code))
    } else {
        None
    };

    let _ = exec::audit(
        workspace,
        "docker",
        json!({
            "action": "build",
            "image": image_ref,
            "command": command_preview,
            "external_context": external_context,
            "success": success,
            "cancelled": cancelled,
            "timed_out": timed_out,
            "exit_code": exit_code,
            "duration_ms": duration_ms,
        }),
    );

    Ok(BuildResult {
        success,
        cancelled,
        timed_out,
        exit_code,
        duration_ms,
        image_ref,
        command_preview,
        logs: captured_logs,
        inspection,
        error,
    })
}

// ------------------------------------------------------------------ Image Analysis & Optional Scanners (WP-5.3, §14.7)

pub fn inspect_image(workspace: &Path, image_ref: &str) -> Result<ImageInspection, String> {
    validate_image_ref(image_ref)?;
    let out = exec::run("docker", &["image".into(), "inspect".into(), image_ref.into()], None, &[], Duration::from_secs(15))?;
    out.ok("docker image inspect")?;
    let parsed: Vec<Value> = serde_json::from_str(&out.stdout).map_err(|e| format!("output docker inspect non valido: {e}"))?;
    let obj = parsed.first().ok_or_else(|| format!("immagine non trovata: {image_ref}"))?;

    let image_id = obj["Id"].as_str().unwrap_or("").to_string();
    let repo_tags = obj["RepoTags"].as_array().into_iter().flatten().filter_map(|v| v.as_str().map(String::from)).collect();
    let repo_digests: Vec<String> = obj["RepoDigests"].as_array().into_iter().flatten().filter_map(|v| v.as_str().map(String::from)).collect();
    let size_bytes = obj["Size"].as_u64().unwrap_or(0);
    let created = obj["Created"].as_str().unwrap_or("").to_string();
    let os = obj["Os"].as_str().unwrap_or("").to_string();
    let architecture = obj["Architecture"].as_str().unwrap_or("").to_string();

    let cfg = &obj["Config"];
    let user = cfg["User"].as_str().unwrap_or("").trim().to_string();
    let runs_as_root = user.is_empty() || matches!(user.split(':').next().unwrap_or(""), "root" | "0");
    let entrypoint = cfg["Entrypoint"].as_array().into_iter().flatten().filter_map(|v| v.as_str().map(String::from)).collect();
    let cmd = cfg["Cmd"].as_array().into_iter().flatten().filter_map(|v| v.as_str().map(String::from)).collect();
    let exposed_ports = cfg["ExposedPorts"]
        .as_object()
        .into_iter()
        .flatten()
        .map(|(k, _)| k.clone())
        .collect();
    let labels: BTreeMap<String, String> = cfg["Labels"]
        .as_object()
        .into_iter()
        .flatten()
        .filter_map(|(k, v)| v.as_str().map(|s| (k.clone(), s.to_string())))
        .collect();

    let mut non_sensitive_env = Vec::new();
    let mut redacted_env_count = 0usize;
    for entry in cfg["Env"].as_array().into_iter().flatten().filter_map(Value::as_str) {
        let key = entry.split_once('=').map_or(entry, |(k, _)| k);
        if is_sensitive_env_key(key) || !secrets::scan("env", entry).is_empty() {
            redacted_env_count += 1;
        } else {
            non_sensitive_env.push(entry.to_string());
        }
    }

    let hist_out = exec::run(
        "docker",
        &["image".into(), "history".into(), "--no-trunc".into(), "--format".into(), "{{json .}}".into(), image_ref.into()],
        None,
        &[],
        Duration::from_secs(15),
    );
    let mut layers = Vec::new();
    if let Ok(ho) = hist_out {
        if ho.code == Some(0) {
            for line in ho.stdout.lines().filter(|l| !l.trim().is_empty()) {
                if let Ok(v) = serde_json::from_str::<Value>(line) {
                    layers.push(ImageLayer {
                        created_by: sanitize_log_line(v["CreatedBy"].as_str().unwrap_or("")),
                        size: v["Size"].as_str().unwrap_or("0B").to_string(),
                        created_since: v["CreatedSince"].as_str().unwrap_or("").to_string(),
                    });
                }
            }
        }
    }

    let provenance_note = if let Some(base) = labels.get("org.opencontainers.image.base.name") {
        format!("Base OCI dichiarata: {base}")
    } else if !repo_digests.is_empty() {
        format!("Digest registry disponibile: {}", repo_digests[0])
    } else {
        "Immagine locale priva di digest registry o attestazione OCI build provenance.".into()
    };

    let _ = exec::audit(workspace, "docker", json!({ "action": "inspect", "image": image_ref, "size_bytes": size_bytes, "runs_as_root": runs_as_root }));

    Ok(ImageInspection {
        image_ref: image_ref.to_string(),
        image_id,
        repo_tags,
        repo_digests,
        size_bytes,
        created,
        os,
        architecture,
        user: if user.is_empty() { "root (default)".into() } else { user },
        runs_as_root,
        entrypoint,
        cmd,
        exposed_ports,
        labels,
        non_sensitive_env,
        redacted_env_count,
        layers,
        provenance_note,
    })
}

pub fn scan_image(workspace: &Path, image_ref: &str, sbom_format: Option<&str>) -> Result<Vec<ScannerOutcome>, String> {
    validate_image_ref(image_ref)?;
    let mut results = Vec::new();

    // 1. Trivy (CVE scan — strictly reports "not-executed" if missing or DB unavailable)
    match exec::run("trivy", &["--version".into()], None, &[], Duration::from_secs(5)) {
        Ok(ver) if ver.code == Some(0) => {
            let vline = ver.stdout.lines().next().unwrap_or("").trim().to_string();
            let scan = exec::run(
                "trivy",
                &["image".into(), "--severity".into(), "HIGH,CRITICAL".into(), "--quiet".into(), image_ref.into()],
                None,
                &[],
                Duration::from_secs(120),
            );
            match scan {
                Ok(o) if o.code == Some(0) => {
                    let text = sanitize_log_line(&o.text());
                    let has_vuln = text.contains("HIGH") || text.contains("CRITICAL");
                    results.push(ScannerOutcome {
                        tool: "Trivy".into(),
                        status: if has_vuln { "findings".into() } else { "passed".into() },
                        version: Some(vline),
                        summary: if has_vuln { "Rilevate vulnerabilità HIGH/CRITICAL.".into() } else { "Nessuna vulnerabilità HIGH/CRITICAL rilevata da Trivy.".into() },
                        output_excerpt: exec::last_lines(&text, 12),
                        note: "Verificare sempre la freschezza del database vulnerabilità Trivy.".into(),
                    });
                }
                Ok(o) => results.push(ScannerOutcome {
                    tool: "Trivy".into(),
                    status: "error".into(),
                    version: Some(vline),
                    summary: format!("Scansione Trivy non completata (codice {:?}): database vulnerabilità assente o offline.", o.code),
                    output_excerpt: exec::last_lines(&sanitize_log_line(&o.text()), 8),
                    note: "Una scansione in errore non equivale a immagine priva di vulnerabilità.".into(),
                }),
                Err(e) => results.push(ScannerOutcome {
                    tool: "Trivy".into(),
                    status: "error".into(),
                    version: Some(vline),
                    summary: e,
                    output_excerpt: String::new(),
                    note: "Scansione non completata.".into(),
                }),
            }
        }
        _ => results.push(ScannerOutcome {
            tool: "Trivy".into(),
            status: "not-executed".into(),
            version: None,
            summary: "Non eseguito: CLI 'trivy' non installata nel PATH.".into(),
            output_excerpt: String::new(),
            note: "Nessuna scansione CVE dichiarata superata senza strumento installato e database aggiornato.".into(),
        }),
    }

    // 2. Docker Scout (optional plugin)
    match exec::run("docker", &["scout".into(), "version".into()], None, &[], Duration::from_secs(5)) {
        Ok(ver) if ver.code == Some(0) => {
            let vline = ver.stdout.lines().next().unwrap_or("").trim().to_string();
            let scan = exec::run("docker", &["scout".into(), "quickview".into(), image_ref.into()], None, &[], Duration::from_secs(60));
            match scan {
                Ok(o) if o.code == Some(0) => results.push(ScannerOutcome {
                    tool: "Docker Scout".into(),
                    status: "findings".into(),
                    version: Some(vline),
                    summary: "Riepilogo Docker Scout acquisito (ispeziona i dettagli).".into(),
                    output_excerpt: exec::last_lines(&sanitize_log_line(&o.text()), 10),
                    note: "Richiede connettività e autenticazione Docker per database CVE aggiornato.".into(),
                }),
                Ok(o) => results.push(ScannerOutcome {
                    tool: "Docker Scout".into(),
                    status: "not-executed".into(),
                    version: Some(vline),
                    summary: format!("Docker Scout non disponibile o non autenticato (codice {:?}).", o.code),
                    output_excerpt: exec::last_lines(&sanitize_log_line(&o.text()), 6),
                    note: "Scansione non eseguita.".into(),
                }),
                Err(e) => results.push(ScannerOutcome {
                    tool: "Docker Scout".into(),
                    status: "not-executed".into(),
                    version: Some(vline),
                    summary: e,
                    output_excerpt: String::new(),
                    note: "Scansione non eseguita.".into(),
                }),
            }
        }
        _ => results.push(ScannerOutcome {
            tool: "Docker Scout".into(),
            status: "not-executed".into(),
            version: None,
            summary: "Non eseguito: plugin 'docker scout' non installato.".into(),
            output_excerpt: String::new(),
            note: "Nessuna scansione effettuata.".into(),
        }),
    }

    // 3. Syft (SBOM CycloneDX / SPDX)
    let fmt = match sbom_format.unwrap_or("cyclonedx-json") {
        "spdx-json" => "spdx-json",
        _ => "cyclonedx-json",
    };
    match exec::run("syft", &["version".into()], None, &[], Duration::from_secs(5)) {
        Ok(ver) if ver.code == Some(0) => {
            let vline = ver.stdout.lines().find(|l| l.contains("Version")).unwrap_or("").trim().to_string();
            let sbom_path = workspace.join("reports").join(format!("sbom-{}-{fmt}.json", safe_slug(image_ref)));
            if let Some(p) = sbom_path.parent() {
                let _ = fs::create_dir_all(p);
            }
            let scan = exec::run(
                "syft",
                &[image_ref.into(), "-o".into(), format!("{fmt}={}", sbom_path.display())],
                None,
                &[],
                Duration::from_secs(90),
            );
            match scan {
                Ok(o) if o.code == Some(0) => results.push(ScannerOutcome {
                    tool: format!("Syft SBOM ({fmt})"),
                    status: "passed".into(),
                    version: Some(vline),
                    summary: format!("SBOM salvato in {}", sbom_path.display()),
                    output_excerpt: String::new(),
                    note: "Inventario pacchetti generato localmente.".into(),
                }),
                Ok(o) => results.push(ScannerOutcome {
                    tool: format!("Syft SBOM ({fmt})"),
                    status: "error".into(),
                    version: Some(vline),
                    summary: format!("Generazione SBOM fallita (codice {:?}).", o.code),
                    output_excerpt: exec::last_lines(&sanitize_log_line(&o.text()), 6),
                    note: "SBOM non generato.".into(),
                }),
                Err(e) => results.push(ScannerOutcome {
                    tool: format!("Syft SBOM ({fmt})"),
                    status: "error".into(),
                    version: Some(vline),
                    summary: e,
                    output_excerpt: String::new(),
                    note: "SBOM non generato.".into(),
                }),
            }
        }
        _ => results.push(ScannerOutcome {
            tool: format!("Syft SBOM ({fmt})"),
            status: "not-executed".into(),
            version: None,
            summary: "Non eseguito: CLI 'syft' non installata nel PATH.".into(),
            output_excerpt: String::new(),
            note: "Installa syft per generare SBOM CycloneDX o SPDX locali.".into(),
        }),
    }

    // 4. Cosign (Signature / Attestation verification check)
    match exec::run("cosign", &["version".into()], None, &[], Duration::from_secs(5)) {
        Ok(ver) if ver.code == Some(0) => results.push(ScannerOutcome {
            tool: "Cosign (Image Signing)".into(),
            status: "not-executed".into(),
            version: ver.stdout.lines().find(|l| l.contains("GitVersion")).map(|l| l.trim().to_string()),
            summary: "Cosign rilevato: la verifica firma richiede un'immagine pubblicata su registry con digest e chiave/issuer espliciti.".into(),
            output_excerpt: String::new(),
            note: "Nessuna firma verificata automaticamente sulle immagini locali.".into(),
        }),
        _ => results.push(ScannerOutcome {
            tool: "Cosign (Image Signing)".into(),
            status: "not-executed".into(),
            version: None,
            summary: "Non eseguito: CLI 'cosign' non installata nel PATH.".into(),
            output_excerpt: String::new(),
            note: "Firma immagine e attestazioni provenance non verificate.".into(),
        }),
    }

    let _ = exec::audit(workspace, "docker", json!({ "action": "scan", "image": image_ref, "tools": results.iter().map(|r| (&r.tool, &r.status)).collect::<Vec<_>>() }));
    Ok(results)
}

// ------------------------------------------------------------------ Sandboxed Image Smoke Test (WP-5.4, §14.8)

fn pick_loopback_port(requested: Option<u16>) -> Result<u16, String> {
    if let Some(p) = requested.filter(|p| *p >= 1024) {
        return Ok(p);
    }
    let listener = TcpListener::bind("127.0.0.1:0").map_err(io_err)?;
    Ok(listener.local_addr().map_err(io_err)?.port())
}

pub fn run_smoke_test(workspace: &Path, req: &SmokeTestRequest) -> Result<SmokeTestResult, String> {
    let _busy = DOCKER_BUSY.try_lock().map_err(|_| "un'altra operazione Docker Studio è già in corso".to_string())?;
    validate_image_ref(&req.image_ref)?;

    for e in &req.env {
        if e.key.trim().is_empty() || e.key.contains('=') || e.key.chars().any(char::is_whitespace) {
            return Err(format!("chiave variabile ambiente non valida: '{}'", e.key));
        }
        if is_sensitive_env_key(&e.key) || !secrets::scan("smoke-env", &format!("{}={}", e.key, e.value)).is_empty() {
            return Err(format!("credenziali o segreti non ammessi nello smoke test ('{}')", e.key));
        }
    }

    let mem_mb = req.memory_mb.clamp(32, 512);
    let cpus = req.cpus.clamp(0.1, 2.0);
    let timeout_secs = req.startup_timeout_secs.clamp(2, 60);

    let host_port = match req.container_port {
        Some(_) => Some(pick_loopback_port(req.host_port)?),
        None => None,
    };

    let safety_guards = vec![
        "Nessun container privileged".into(),
        "Nessun host network (porta legata solo a 127.0.0.1)".into(),
        "Nessun mount di Docker socket o filesystem host".into(),
        "--cap-drop=ALL e --security-opt=no-new-privileges:true".into(),
        format!("Limiti forzati: --memory={mem_mb}m --cpus={cpus:.2}"),
    ];

    let mut checks = Vec::new();
    let started = Instant::now();

    // 1. Static non-root check from image config
    let insp = inspect_image(workspace, &req.image_ref)?;
    checks.push(SmokeCheck {
        name: "Utente non-root (configurazione immagine)".into(),
        status: if insp.runs_as_root { "failed" } else { "passed" },
        detail: if insp.runs_as_root {
            format!("L'immagine gira come root ({}). Imposta USER non-root nel Dockerfile.", insp.user)
        } else {
            format!("Utente configurato: {}", insp.user)
        },
    });

    // 2. Start sandboxed container
    let container_name = format!("stratum-smoke-{}", std::process::id());
    let mut run_args: Vec<String> = vec![
        "run".into(),
        "-d".into(),
        "--name".into(),
        container_name.clone(),
        "--cap-drop=ALL".into(),
        "--security-opt=no-new-privileges:true".into(),
        format!("--memory={mem_mb}m"),
        format!("--cpus={cpus:.2}"),
        "--label".into(),
        "stratum.smoke=true".into(),
    ];
    if req.read_only_fs {
        run_args.push("--read-only".into());
        run_args.push("--tmpfs".into());
        run_args.push("/tmp:rw,noexec,nosuid,size=64m".into());
    }
    if let (Some(hp), Some(cp)) = (host_port, req.container_port) {
        run_args.push("-p".into());
        run_args.push(format!("127.0.0.1:{hp}:{cp}"));
    }
    for e in &req.env {
        run_args.push("-e".into());
        run_args.push(format!("{}={}", e.key.trim(), e.value));
    }
    run_args.push(req.image_ref.clone());

    let _ = exec::run("docker", &["rm".into(), "-f".into(), container_name.clone()], None, &[], Duration::from_secs(10));
    let started_run = exec::run("docker", &run_args, None, &[], Duration::from_secs(20))?;
    if started_run.code != Some(0) {
        return Err(format!("avvio container smoke test fallito: {}", sanitize_log_line(&started_run.text())));
    }

    // 3. Wait for running state + optional HTTP health check
    let mut http_passed = false;
    let health_path = req.health_path.as_deref().map(str::trim).filter(|s| !s.is_empty());
    let deadline = Instant::now() + Duration::from_secs(timeout_secs);
    let mut running = false;
    let mut last_http_err = String::new();

    while Instant::now() < deadline {
        if let Ok(st) = exec::run("docker", &["inspect".into(), "--format".into(), "{{.State.Running}}".into(), container_name.clone()], None, &[], Duration::from_secs(5)) {
            running = st.stdout.trim() == "true";
            if !running {
                break;
            }
        }
        if let (Some(hp), Some(hp_path)) = (host_port, health_path) {
            let path_norm = if hp_path.starts_with('/') { hp_path.to_string() } else { format!("/{hp_path}") };
            let url = format!("http://127.0.0.1:{hp}{path_norm}");
            let cfg = ureq::Agent::config_builder().timeout_global(Some(Duration::from_secs(2))).http_status_as_error(false).build();
            let agent: ureq::Agent = cfg.into();
            match agent.get(&url).call() {
                Ok(resp) if (200..400).contains(&resp.status().as_u16()) => {
                    http_passed = true;
                    checks.push(SmokeCheck {
                        name: format!("Test HTTP ({path_norm})"),
                        status: "passed",
                        detail: format!("HTTP {} su http://127.0.0.1:{hp}{path_norm}", resp.status().as_u16()),
                    });
                    break;
                }
                Ok(resp) => last_http_err = format!("HTTP {}", resp.status().as_u16()),
                Err(e) => last_http_err = e.to_string(),
            }
        } else if running {
            std::thread::sleep(Duration::from_millis(600));
            break;
        }
        std::thread::sleep(Duration::from_millis(350));
    }

    checks.push(SmokeCheck {
        name: "Avvio container in sandbox".into(),
        status: if running { "passed" } else { "failed" },
        detail: if running { "Container avviato e attivo entro il timeout.".into() } else { "Container terminato prematuramente (controlla i log).".into() },
    });

    if let (Some(hp), Some(hp_path)) = (host_port, health_path) {
        if !http_passed {
            checks.push(SmokeCheck {
                name: format!("Test HTTP ({hp_path})"),
                status: "failed",
                detail: format!("Nessuna risposta HTTP 2xx/3xx su 127.0.0.1:{hp} entro {timeout_secs}s ({last_http_err})."),
            });
        }
    }

    // 4. Capture sanitized logs before SIGTERM
    let log_out = exec::run("docker", &["logs".into(), "--tail".into(), "80".into(), container_name.clone()], None, &[], Duration::from_secs(8));
    let container_logs: Vec<String> = log_out
        .map(|o| o.text().lines().map(sanitize_log_line).collect())
        .unwrap_or_default();

    // 5. SIGTERM graceful shutdown verification
    if running {
        let stop_start = Instant::now();
        let stop_out = exec::run("docker", &["stop".into(), "-t".into(), "8".into(), container_name.clone()], None, &[], Duration::from_secs(15));
        let stop_ms = stop_start.elapsed().as_millis();
        let exit_out = exec::run("docker", &["inspect".into(), "--format".into(), "{{.State.ExitCode}}".into(), container_name.clone()], None, &[], Duration::from_secs(5));
        let code_str = exit_out.map(|o| o.stdout.trim().to_string()).unwrap_or_default();
        let graceful = stop_out.is_ok_and(|o| o.code == Some(0)) && matches!(code_str.as_str(), "0" | "143") && stop_ms < 7500;
        checks.push(SmokeCheck {
            name: "Gestione SIGTERM (graceful shutdown)".into(),
            status: if graceful { "passed" } else { "failed" },
            detail: format!("Arresto in {stop_ms} ms, exit code {code_str} (atteso 0 o 143 senza attendere SIGKILL)."),
        });
    } else {
        checks.push(SmokeCheck {
            name: "Gestione SIGTERM (graceful shutdown)".into(),
            status: "skipped",
            detail: "Non eseguito: container non attivo.".into(),
        });
    }

    // 6. Guaranteed cleanup
    let cleanup_ok = exec::run("docker", &["rm".into(), "-f".into(), container_name], None, &[], Duration::from_secs(10))
        .is_ok_and(|o| o.code == Some(0));

    let passed = checks.iter().all(|c| c.status != "failed");
    let duration_ms = started.elapsed().as_millis() as u64;

    let _ = exec::audit(
        workspace,
        "docker",
        json!({
            "action": "smoke-test",
            "image": req.image_ref,
            "passed": passed,
            "duration_ms": duration_ms,
            "cleanup_ok": cleanup_ok,
        }),
    );

    Ok(SmokeTestResult {
        passed,
        image_ref: req.image_ref.clone(),
        duration_ms,
        host_port,
        checks,
        container_logs,
        cleanup_ok,
        safety_guards,
    })
}

// ------------------------------------------------------------------ Kubernetes Integration & Kind Load (WP-5.4, D-04)

pub fn associate_with_architecture(
    root: &Path,
    index: &Index,
    arch_id: &str,
    node_id: &str,
    image_ref: &str,
    design_id: Option<&str>,
    today: &str,
) -> Result<String, Vec<String>> {
    validate_image_ref(image_ref).map_err(|e| vec![e])?;
    let existing = index
        .get(arch_id)
        .map_err(|e| vec![e])?
        .filter(|d| d.kind == "architecture")
        .ok_or_else(|| vec![format!("architettura non trovata: {arch_id}")])?;

    let mut meta = existing.meta.clone();
    let nodes = meta["nodes"].as_array_mut().ok_or_else(|| vec!["architettura senza nodi".to_string()])?;
    let node = nodes
        .iter_mut()
        .find(|n| n["id"].as_str() == Some(node_id))
        .ok_or_else(|| vec![format!("nodo '{node_id}' non trovato in '{arch_id}'")])?;

    if node["component"].as_str().is_none() {
        return Err(vec![format!("il nodo '{node_id}' non ha un componente della palette: associa prima un componente (es. Deployment o Node.js API)")]);
    }
    let props = node
        .as_object_mut()
        .ok_or_else(|| vec!["nodo non valido".to_string()])?
        .entry("properties")
        .or_insert_with(|| json!({}));
    if !props.is_object() {
        *props = json!({});
    }
    props.as_object_mut().unwrap().insert("image".into(), json!(image_ref.trim()));

    let saved = edit::save(
        root,
        index,
        edit::SaveRequest {
            original_id: Some(existing.id),
            base_revision: Some(existing.revision),
            meta,
            body: existing.body,
            bump: None,
            note: None,
            today: today.into(),
        },
    )?;

    if let Some(did) = design_id {
        if let Ok(mut detail) = load_design(root, did) {
            detail.spec.linked_architecture = Some(arch_id.to_string());
            detail.spec.linked_node = Some(node_id.to_string());
            let _ = save_design(root, detail.spec, detail.files);
        }
    }
    Ok(saved.id)
}

/// Decision D-04: `kind load` is strictly confined to the dedicated lab cluster `stratum-lab`.
pub fn kind_load_image(workspace: &Path, image_ref: &str) -> Result<KindLoadResult, String> {
    let _busy = DOCKER_BUSY.try_lock().map_err(|_| "un'altra operazione Docker Studio è già in corso".to_string())?;
    validate_image_ref(image_ref)?;

    let clusters = exec::run("kind", &["get".into(), "clusters".into()], None, &[], Duration::from_secs(10))?;
    if clusters.code != Some(0) || !clusters.stdout.lines().any(|l| l.trim() == lab::CLUSTER) {
        return Err(format!(
            "cluster kind di laboratorio '{}' non attivo: crealo prima da Engineering Lab (Decisione D-04: kind load è consentito solo verso '{}')",
            lab::CLUSTER,
            lab::CLUSTER
        ));
    }

    let started = Instant::now();
    let argv = vec!["load".into(), "docker-image".into(), image_ref.trim().to_string(), "--name".into(), lab::CLUSTER.into()];
    let out = exec::run("kind", &argv, None, &[], Duration::from_secs(120))?;
    let duration_ms = started.elapsed().as_millis() as u64;
    let success = out.code == Some(0);
    let output = sanitize_log_line(&out.text());

    let _ = exec::audit(
        workspace,
        "docker",
        json!({
            "action": "kind-load",
            "cluster": lab::CLUSTER,
            "image": image_ref,
            "success": success,
            "duration_ms": duration_ms,
        }),
    );

    if !success {
        return Err(format!("kind load fallito verso '{}': {}", lab::CLUSTER, exec::last_lines(&output, 6)));
    }
    Ok(KindLoadResult {
        cluster: lab::CLUSTER.into(),
        image_ref: image_ref.trim().into(),
        success,
        duration_ms,
        output,
    })
}

pub fn push_command_preview(image_ref: &str) -> Result<PushCommandPreview, String> {
    validate_image_ref(image_ref)?;
    let r = image_ref.trim();
    Ok(PushCommandPreview {
        image_ref: r.into(),
        bash: format!("# Verifica il registry e l'autenticazione prima di pubblicare\ndocker push \"{r}\""),
        powershell: format!("# Verifica il registry e l'autenticazione prima di pubblicare\ndocker push \"{r}\""),
        warning: "Decisione D-04 / SPEC §29.5: Stratum non esegue automaticamente docker push verso registry remoti. Verifica tag, digest e autorizzazioni prima di eseguire il comando nel tuo terminale.".into(),
    })
}

// ------------------------------------------------------------------ Tests

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn all_bundled_templates_generate_clean_files_without_lint_errors() {
        let list = templates();
        assert!(list.len() >= 10, "expected >= 10 templates across ecosystems");
        for tmpl in list {
            let files = generate_files(&tmpl.spec).unwrap_or_else(|e| panic!("template {}: {e}", tmpl.id));
            assert!(files.iter().any(|f| f.path == "Dockerfile"), "{}", tmpl.id);
            assert!(files.iter().any(|f| f.path == ".dockerignore"), "{}", tmpl.id);
            let df = &files.iter().find(|f| f.path == "Dockerfile").unwrap().content;
            let comp = files.iter().find(|f| f.path == "compose.yaml").map(|f| f.content.as_str());
            let findings = lint_dockerfile(df, true, comp);
            let bad: Vec<_> = findings.iter().filter(|f| f.severity == "error" || f.severity == "warning").collect();
            assert!(bad.is_empty(), "template {} has lint issues: {bad:#?}", tmpl.id);
        }
    }

    #[test]
    fn linter_catches_root_latest_shell_form_secrets_and_unsafe_compose() {
        let bad_df = "FROM node:latest\nRUN curl -fsSL https://example.com/x.sh | sh\nENV DB_PASSWORD=SuperSecret123!\nADD . /app\nCMD node server.js\n";
        let bad_compose = "services:\n  app:\n    privileged: true\n    volumes:\n      - /var/run/docker.sock:/var/run/docker.sock\n";
        let findings = lint_dockerfile(bad_df, false, Some(bad_compose));
        let rules: HashSet<&str> = findings.iter().map(|f| f.rule).collect();
        for expected in [
            "secret-in-dockerfile",
            "unpinned-base-image",
            "pipe-remote-script",
            "prefer-copy-over-add",
            "shell-form-cmd",
            "missing-non-root-user",
            "missing-dockerignore",
            "unsafe-compose-option",
        ] {
            assert!(rules.contains(expected), "missing rule {expected} in {rules:?}");
        }
    }

    #[test]
    fn save_design_persists_selected_files_and_blocks_secrets() {
        let dir = tempfile::tempdir().unwrap();
        let mut spec = templates().into_iter().next().unwrap().spec;
        spec.selected_files = vec!["Dockerfile".into(), ".dockerignore".into()];
        let files = generate_files(&spec).unwrap();
        assert_eq!(files.len(), 2);

        let saved = save_design(dir.path(), spec.clone(), files).unwrap();
        assert_eq!(saved.files.len(), 2);
        assert_eq!(list_designs(dir.path()).unwrap().len(), 1);

        let poisoned = vec![GeneratedFile {
            path: "Dockerfile".into(),
            language: "dockerfile".into(),
            content: "FROM node:22-alpine\nENV API_TOKEN=ghp_123456789012345678901234567890123456\n".into(),
        }];
        assert!(save_design(dir.path(), spec, poisoned).is_err());
    }

    #[test]
    fn smoke_test_rejects_secret_env_and_image_ref_injection() {
        let dir = tempfile::tempdir().unwrap();
        assert!(validate_image_ref("demo:1.0; rm -rf /").is_err());
        assert!(validate_image_ref("-bad:1.0").is_err());
        assert!(validate_image_ref("localhost:5000/demo-api:0.1.0").is_ok());

        let req = SmokeTestRequest {
            image_ref: "localhost:5000/demo:0.1.0".into(),
            container_port: Some(3000),
            host_port: None,
            health_path: Some("/health".into()),
            env: vec![EnvEntry { key: "DB_PASSWORD".into(), value: "nope".into() }],
            startup_timeout_secs: 5,
            memory_mb: 128,
            cpus: 0.5,
            read_only_fs: true,
        };
        assert!(run_smoke_test(dir.path(), &req).unwrap_err().contains("segreti"));
    }

    #[test]
    fn log_sanitizer_redacts_tokens_and_url_credentials() {
        assert_eq!(sanitize_log_line("Authorization: Bearer eyJhbGciOiJIUzI1NiJ9"), "Authorization: Bearer <redacted>");
        assert_eq!(sanitize_log_line("connecting postgres://admin:s3cr3t@db.local:5432/app"), "connecting postgres://<redacted-creds>@db.local:5432/app");
    }
}
