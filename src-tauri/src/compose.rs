//! Docker Compose files (SPEC §4.16): offline lint, and the optional check with the user's own
//! `docker compose config`, which never starts a container.

use crate::infra::Lint;
use crate::{exec, infra};
use serde::Serialize;
use serde_json::{json, Value};
use std::path::Path;
use std::time::Duration;

/// File names treated as Compose files.
pub fn is_compose(name: &str) -> bool {
    matches!(name, "compose.yaml" | "compose.yml" | "docker-compose.yaml" | "docker-compose.yml") || name.ends_with(".compose.yaml") || name.ends_with(".compose.yml")
}

fn line_of(text: &str, needle: &str) -> usize {
    text.lines().position(|l| l.contains(needle)).map_or(1, |i| i + 1)
}

fn pinned(image: &str) -> bool {
    image.contains('@') || image.rsplit('/').next().and_then(|l| l.rsplit_once(':')).is_some_and(|(_, t)| !t.is_empty() && t != "latest" && !t.contains('$'))
}

/// Names a service depends on, in either of the two `depends_on` forms.
pub fn depends_on(svc: &Value) -> Vec<String> {
    match &svc["depends_on"] {
        Value::Array(a) => a.iter().filter_map(|v| v.as_str().map(String::from)).collect(),
        Value::Object(o) => o.keys().cloned().collect(),
        _ => vec![],
    }
}

pub fn lint(file: &str, text: &str) -> Vec<Lint> {
    let mut out = vec![];
    let doc: Value = match serde_norway::from_str(text) {
        Ok(v) => v,
        Err(e) => return vec![Lint::new(file, e.location().map_or(1, |l| l.line()), "error", "yaml", format!("YAML non valido: {e}"))],
    };
    let Some(services) = doc["services"].as_object().filter(|s| !s.is_empty()) else {
        return vec![Lint::new(file, 1, "error", "compose-services", "nessun servizio in services")];
    };
    for (name, svc) in services {
        let line = line_of(text, &format!("{name}:"));
        let l = |sev: &str, rule: &str, msg: String| Lint::new(file, line, sev, rule, format!("servizio {name}: {msg}"));
        match svc["image"].as_str() {
            Some(image) if !pinned(image) => out.push(l("warning", "image-tag", format!("immagine senza tag fisso ({image})"))),
            None if svc["build"].is_null() => out.push(l("error", "image", "né image né build".into())),
            _ => {}
        }
        for dep in depends_on(svc) {
            if !services.contains_key(&dep) {
                out.push(l("error", "depends-on", format!("dipende da {dep}, che non esiste")));
            }
        }
        if svc["privileged"] == true {
            out.push(l("error", "privileged", "container privilegiato".into()));
        }
        if svc["network_mode"] == "host" {
            out.push(l("warning", "host-network", "network_mode host: condivide la rete dell'host".into()));
        }
        for v in svc["volumes"].as_array().into_iter().flatten() {
            let src = v.as_str().map(|s| s.split(':').next().unwrap_or("").to_string()).or_else(|| v["source"].as_str().map(String::from)).unwrap_or_default();
            if src.contains("docker.sock") {
                out.push(l("critical", "docker-socket", "monta il socket di Docker: controllo completo dell'host".into()));
            } else if src == "/" {
                out.push(l("warning", "host-root", "monta la radice dell'host".into()));
            }
        }
        for p in svc["ports"].as_array().into_iter().flatten() {
            let p = p.as_str().map(String::from).unwrap_or_else(|| p.to_string());
            if p.split(':').count() == 2 || p.parse::<u32>().is_ok() {
                out.push(l("info", "port-all-interfaces", format!("porta {p} pubblicata su tutte le interfacce; indica 127.0.0.1: se basta l'accesso locale")));
            }
        }
        let stateful = svc["volumes"].as_array().is_some_and(|v| !v.is_empty());
        if stateful && svc["healthcheck"].is_null() {
            out.push(l("info", "healthcheck", "servizio con volumi senza healthcheck: depends_on non può attenderne la disponibilità".into()));
        }
    }
    out
}

#[derive(Debug, Serialize)]
pub struct Check {
    pub ok: bool,
    pub output: String,
    pub command: String,
}

/// Required `${VAR:?…}` / `${VAR}` names, which the check fills with a placeholder.
pub fn variables(text: &str) -> Vec<String> {
    let mut out = vec![];
    let mut rest = text;
    while let Some(i) = rest.find("${") {
        rest = &rest[i + 2..];
        let name: String = rest.chars().take_while(|c| c.is_ascii_alphanumeric() || *c == '_').collect();
        if !name.is_empty() && !out.contains(&name) {
            out.push(name);
        }
    }
    out
}

/// `docker compose config --quiet` on a workspace file: parses and interpolates, starts nothing.
/// Variables get the placeholder `stratum-check`: no real value is read or needed.
pub fn check(root: &Path, rel: &str) -> Result<Check, String> {
    let (rel, full) = infra::resolve(root, rel)?;
    if !is_compose(rel.rsplit('/').next().unwrap_or("")) {
        return Err(format!("{rel}: non è un file Compose"));
    }
    let text = std::fs::read_to_string(&full).map_err(|e| e.to_string())?;
    let vars = variables(&text);
    let envs: Vec<(String, String)> = vars.iter().map(|v| (v.clone(), "stratum-check".to_string())).collect();
    let args: Vec<String> = ["compose", "-f", &full.to_string_lossy(), "--project-directory", &full.parent().unwrap_or(root).to_string_lossy(), "config", "--quiet"].iter().map(|s| s.to_string()).collect();
    let command = format!("docker compose -f {rel} config --quiet");
    let env_refs: Vec<(&str, &Path)> = envs.iter().map(|(k, v)| (k.as_str(), Path::new(v.as_str()))).collect();
    let out = exec::run("docker", &args, None, &env_refs, Duration::from_secs(60))?;
    exec::audit(root, "config", json!({ "command": command, "exit": out.code, "variables": vars }))?;
    Ok(Check { ok: out.code == Some(0), output: exec::last_lines(&out.text(), 20), command })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lint_flags_operability_and_safety() {
        let text = "services:\n  web:\n    image: nginx\n    ports: [\"8080:80\"]\n    depends_on: [db, cache]\n    volumes: [\"/var/run/docker.sock:/var/run/docker.sock\"]\n  db:\n    image: postgres:17\n    volumes: [\"data:/var/lib/postgresql/data\"]\n";
        let rules: Vec<String> = lint("c.yaml", text).into_iter().map(|l| l.rule).collect();
        for r in ["image-tag", "depends-on", "docker-socket", "port-all-interfaces", "healthcheck"] {
            assert!(rules.contains(&r.to_string()), "{r}: {rules:?}");
        }
        assert_eq!(lint("c.yaml", "services: {}\n")[0].rule, "compose-services");
        assert_eq!(lint("c.yaml", "services: [\n")[0].rule, "yaml");
        assert_eq!(variables("a: ${A_PASSWORD:?x}\nb: ${B}\nc: $${C}\na2: ${A_PASSWORD}"), vec!["A_PASSWORD", "B", "C"]);
        assert!(is_compose("docker-compose.yml") && is_compose("app.compose.yaml") && !is_compose("values.yaml"));
    }
}
