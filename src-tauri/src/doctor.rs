//! Complete Environment Doctor (SPEC §4.22): inspects local CLI tools, Docker daemon,
//! cached lab images and host environment so the user knows upfront which labs and connectors
//! are ready on this machine. Read-only, audited when invoking tools.

use crate::exec;
use serde::Serialize;
use std::time::Duration;

const TIMEOUT: Duration = Duration::from_secs(10);

#[derive(Debug, Clone, Serialize)]
pub struct ToolCheck {
    pub id: &'static str,
    pub name: &'static str,
    pub installed: bool,
    pub version: Option<String>,
    pub used_by: &'static str,
    pub install_hint: &'static str,
}

#[derive(Debug, Clone, Serialize)]
pub struct ImageCheck {
    pub image: &'static str,
    pub present: bool,
    pub used_by: &'static str,
}

#[derive(Debug, Clone, Serialize)]
pub struct EnvironmentReport {
    pub os: &'static str,
    pub arch: &'static str,
    pub app_version: &'static str,
    pub docker_daemon: bool,
    pub docker_version: Option<String>,
    pub docker_cpus: Option<String>,
    pub docker_memory_gb: Option<String>,
    pub tools: Vec<ToolCheck>,
    pub images: Vec<ImageCheck>,
    pub summary: String,
}

fn probe(program: &str, args: &[&str]) -> Option<String> {
    let args: Vec<String> = args.iter().map(|s| (*s).to_string()).collect();
    let out = exec::run(program, &args, None, &[], TIMEOUT).ok()?;
    if out.code != Some(0) {
        return None;
    }
    let first = out.stdout.lines().chain(out.stderr.lines()).map(str::trim).find(|l| !l.is_empty())?;
    let trimmed: String = first.chars().take(80).collect();
    Some(trimmed)
}

struct ToolSpec {
    id: &'static str,
    name: &'static str,
    prog: &'static str,
    args: &'static [&'static str],
    used_by: &'static str,
    hint: &'static str,
}

const TOOL_SPECS: &[ToolSpec] = &[
    ToolSpec { id: "docker", name: "Docker CLI", prog: "docker", args: &["version", "--format", "{{.Client.Version}}"], used_by: "Backup Validation Lab, Architecture Validation Lab, Engineering Lab", hint: "Installa Docker Desktop o Docker Engine" },
    ToolSpec { id: "compose", name: "Docker Compose v2", prog: "docker", args: &["compose", "version", "--short"], used_by: "Architecture Validation Lab, Configuration Studio (compose config)", hint: "Incluso in Docker Desktop o pacchetto docker-compose-plugin" },
    ToolSpec { id: "kind", name: "kind", prog: "kind", args: &["version"], used_by: "Engineering Lab (cluster Kubernetes locale)", hint: "Installa kind: https://kind.sigs.k8s.io/" },
    ToolSpec { id: "kubectl", name: "kubectl", prog: "kubectl", args: &["version", "--client"], used_by: "Live Discovery (Kubernetes), Engineering Lab", hint: "Installa kubectl: https://kubernetes.io/docs/tasks/tools/" },
    ToolSpec { id: "helm", name: "Helm CLI", prog: "helm", args: &["version", "--short"], used_by: "Facoltativo: Stratum renderizza i chart Helm in-process", hint: "Facoltativo: https://helm.sh/" },
    ToolSpec { id: "terraform", name: "Terraform CLI", prog: "terraform", args: &["version"], used_by: "Facoltativo: utile per generare plan JSON (terraform show -json)", hint: "Facoltativo: https://developer.hashicorp.com/terraform" },
    ToolSpec { id: "aws", name: "AWS CLI v2", prog: "aws", args: &["--version"], used_by: "Live Discovery (connettore AWS read-only)", hint: "Installa AWS CLI v2 se usi il connettore AWS" },
    ToolSpec { id: "git", name: "Git", prog: "git", args: &["--version"], used_by: "Versioning del workspace", hint: "Installa Git: https://git-scm.com/" },
];

pub fn check() -> EnvironmentReport {
    let tools: Vec<ToolCheck> = TOOL_SPECS
        .iter()
        .map(|s| {
            let version = probe(s.prog, s.args);
            ToolCheck {
                id: s.id,
                name: s.name,
                installed: version.is_some(),
                version,
                used_by: s.used_by,
                install_hint: s.hint,
            }
        })
        .collect();

    let daemon_info = probe("docker", &["info", "--format", "{{.NCPU}} {{.MemTotal}} {{.ServerVersion}}"]);
    let docker_daemon = daemon_info.is_some();
    let (docker_cpus, docker_memory_gb, docker_version) = match daemon_info {
        Some(ref info) => {
            let parts: Vec<&str> = info.split_whitespace().collect();
            let cpus = parts.first().map(|s| (*s).to_string());
            let mem = parts
                .get(1)
                .and_then(|m| m.parse::<f64>().ok())
                .map(|b| format!("{:.1}", b / 1_073_741_824.0));
            let ver = parts.get(2).map(|s| (*s).to_string());
            (cpus, mem, ver)
        }
        None => (None, None, None),
    };

    let image_specs: &[(&str, &str)] = &[
        ("node:24-alpine", "Architecture Validation Lab (sostituto applicativo)"),
        ("postgres:17", "Backup Validation Lab, Architecture Validation Lab"),
        ("mongo:8.0", "Backup Validation Lab, Architecture Validation Lab"),
        ("haproxy:3.2-alpine", "Engineering Lab (HTTP 503)"),
        ("busybox:1.37", "Engineering Lab (HTTP 503 / OOMKilled)"),
    ];
    let images: Vec<ImageCheck> = image_specs
        .iter()
        .map(|(img, used_by)| ImageCheck {
            image: img,
            present: docker_daemon && probe("docker", &["image", "inspect", "--format", "{{.Id}}", img]).is_some(),
            used_by,
        })
        .collect();

    let installed = tools.iter().filter(|t| t.installed).count();
    let cached = images.iter().filter(|i| i.present).count();
    let summary = format!(
        "{installed}/{} strumenti presenti · Docker {} · {cached}/{} immagini lab in cache",
        tools.len(),
        if docker_daemon { "attivo" } else { "non attivo" },
        images.len()
    );

    EnvironmentReport {
        os: std::env::consts::OS,
        arch: std::env::consts::ARCH,
        app_version: env!("CARGO_PKG_VERSION"),
        docker_daemon,
        docker_version,
        docker_cpus,
        docker_memory_gb,
        tools,
        images,
        summary,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn environment_doctor_returns_structured_report() {
        let rep = check();
        assert_eq!(rep.tools.len(), 8);
        assert_eq!(rep.images.len(), 5);
        assert!(!rep.summary.is_empty());
    }
}
