//! Offline lint of Kubernetes manifests and Rancher Fleet bundles.
//!
//! Rules are about operability (probes, limits, image pinning, selectors) and stay
//! advisory: nothing here talks to a cluster or validates against a live API.

use crate::infra::Lint;
use serde_json::Value;
use std::collections::HashSet;

/// One YAML document of a file, with its first line (1-based).
#[derive(Debug, Clone)]
pub struct Manifest {
    pub file: String,
    pub line: usize,
    pub text: String,
    pub value: Value,
}

impl Manifest {
    fn kind(&self) -> &str {
        self.value["kind"].as_str().unwrap_or("")
    }
    fn name(&self) -> &str {
        self.value["metadata"]["name"].as_str().unwrap_or("")
    }
    /// Line of the first line containing `needle`, else the document's first line.
    fn line_of(&self, needle: &str) -> usize {
        self.text.lines().position(|l| l.contains(needle)).map_or(self.line, |i| self.line + i)
    }
    fn lint(&self, severity: &str, rule: &str, line: usize, message: String) -> Lint {
        let label = format!("{} {}", self.kind(), self.name());
        Lint::new(&self.file, line, severity, rule, format!("{}: {message}", label.trim()))
    }
}

/// Splits on `---` lines and parses each document. Empty documents are skipped.
pub fn parse_docs(file: &str, text: &str) -> (Vec<Manifest>, Vec<Lint>) {
    let mut docs = vec![];
    let mut errors = vec![];
    let mut start = 1;
    let mut current = String::new();
    let flush = |start: usize, current: &str, docs: &mut Vec<Manifest>, errors: &mut Vec<Lint>| {
        if current.lines().all(|l| l.trim().is_empty() || l.trim_start().starts_with('#')) {
            return;
        }
        match serde_norway::from_str::<Value>(current) {
            Ok(Value::Null) => {}
            Ok(value @ Value::Object(_)) => docs.push(Manifest { file: file.into(), line: start, text: current.into(), value }),
            Ok(_) => errors.push(Lint::new(file, start, "error", "yaml", "il documento deve essere una mappa")),
            Err(e) => {
                let line = e.location().map_or(start, |l| start + l.line().saturating_sub(1));
                errors.push(Lint::new(file, line, "error", "yaml", format!("YAML non valido: {e}")));
            }
        }
    };
    for (i, line) in text.lines().enumerate() {
        if line.trim_end() == "---" || line.starts_with("--- ") {
            flush(start, &current, &mut docs, &mut errors);
            current.clear();
            start = i + 2;
        } else {
            current.push_str(line);
            current.push('\n');
        }
    }
    flush(start, &current, &mut docs, &mut errors);
    (docs, errors)
}

pub fn lint(file: &str, text: &str) -> Vec<Lint> {
    let (docs, mut out) = parse_docs(file, text);
    out.extend(lint_manifests(&docs));
    out
}

const LONG_RUNNING: &[&str] = &["Deployment", "StatefulSet", "DaemonSet"];

/// The pod spec of a workload, and its pod template labels.
fn pod(m: &Manifest) -> Option<(&Value, &Value)> {
    let v = &m.value;
    let template = match m.kind() {
        "Pod" => return Some((&v["spec"], &v["metadata"]["labels"])),
        "Deployment" | "StatefulSet" | "DaemonSet" | "ReplicaSet" | "Job" => &v["spec"]["template"],
        "CronJob" => &v["spec"]["jobTemplate"]["spec"]["template"],
        _ => return None,
    };
    Some((&template["spec"], &template["metadata"]["labels"]))
}

fn image_pinned(image: &str) -> bool {
    if image.contains('@') {
        return true;
    }
    let last = image.rsplit('/').next().unwrap_or(image);
    last.rsplit_once(':').is_some_and(|(_, tag)| !tag.is_empty() && tag != "latest")
}

/// Rules on each manifest, plus consistency between Services, workloads and Ingresses.
pub fn lint_manifests(docs: &[Manifest]) -> Vec<Lint> {
    let mut out = vec![];
    for m in docs {
        let v = &m.value;
        for (key, ok) in [("apiVersion", v["apiVersion"].is_string()), ("kind", v["kind"].is_string()), ("metadata.name", v["metadata"]["name"].is_string() || v["metadata"]["generateName"].is_string())] {
            if !ok {
                out.push(Lint::new(&m.file, m.line, "error", "required-field", format!("campo obbligatorio mancante: {key}")));
            }
        }
        if m.kind() == "Secret" && (v["data"].as_object().is_some_and(|d| !d.is_empty()) || v["stringData"].as_object().is_some_and(|d| !d.is_empty())) {
            out.push(m.lint("critical", "secret-manifest", m.line_of("ata:"), "Secret con dati nel workspace: usa un secret manager o un External Secret".into()));
        }
        if m.kind() == "Deployment" && v["spec"]["replicas"].as_i64().unwrap_or(1) < 2 && v["spec"]["replicas"].as_str().is_none() {
            out.push(m.lint("info", "single-replica", m.line_of("replicas:"), "una sola replica: indisponibile durante rollout e failure del nodo".into()));
        }
        let Some((spec, _)) = pod(m) else { continue };
        if spec["hostNetwork"] == true {
            out.push(m.lint("warning", "host-network", m.line_of("hostNetwork"), "hostNetwork attivo: il pod condivide la rete del nodo".into()));
        }
        for volume in spec["volumes"].as_array().into_iter().flatten().filter(|vol| vol.get("hostPath").is_some()) {
            let name = volume["name"].as_str().unwrap_or("?");
            out.push(m.lint("warning", "host-path", m.line_of("hostPath"), format!("volume {name} usa hostPath: accesso al filesystem del nodo")));
        }
        let pod_non_root = spec["securityContext"]["runAsNonRoot"] == true;
        let containers = spec["containers"].as_array().cloned().unwrap_or_default();
        if containers.is_empty() {
            out.push(m.lint("error", "containers", m.line_of("spec:"), "nessun container nel pod".into()));
        }
        for c in &containers {
            let name = c["name"].as_str().unwrap_or("?");
            let line = m.line_of(&format!("- name: {name}"));
            let image = c["image"].as_str().unwrap_or("");
            if image.is_empty() {
                out.push(m.lint("error", "image", line, format!("container {name} senza image")));
            } else if !image_pinned(image) {
                out.push(m.lint("warning", "image-tag", m.line_of(image), format!("container {name}: immagine senza tag fisso ({image}); usa una versione o un digest")));
            }
            if c["resources"]["limits"]["memory"].is_null() {
                out.push(m.lint("warning", "memory-limit", line, format!("container {name} senza limite di memoria: rischio di consumare il nodo, OOMKilled non prevedibili")));
            }
            if c["resources"]["requests"]["cpu"].is_null() || c["resources"]["requests"]["memory"].is_null() {
                out.push(m.lint("info", "resource-requests", line, format!("container {name}: requests CPU/memoria non dichiarate, scheduling non prevedibile")));
            }
            if LONG_RUNNING.contains(&m.kind()) {
                if c["readinessProbe"].is_null() {
                    out.push(m.lint("warning", "readiness-probe", line, format!("container {name} senza readinessProbe: riceve traffico prima di essere pronto (503 durante i rollout)")));
                }
                if c["livenessProbe"].is_null() {
                    out.push(m.lint("info", "liveness-probe", line, format!("container {name} senza livenessProbe")));
                }
            }
            let sc = &c["securityContext"];
            if sc["privileged"] == true {
                out.push(m.lint("error", "privileged", m.line_of("privileged"), format!("container {name} privilegiato")));
            }
            if sc["allowPrivilegeEscalation"] != false {
                out.push(m.lint("info", "privilege-escalation", line, format!("container {name}: allowPrivilegeEscalation non disattivato")));
            }
            if sc["runAsNonRoot"] != true && !pod_non_root {
                out.push(m.lint("info", "run-as-non-root", line, format!("container {name}: runAsNonRoot non dichiarato")));
            }
        }
    }
    out.extend(cross_checks(docs));
    out
}

fn cross_checks(docs: &[Manifest]) -> Vec<Lint> {
    let mut out = vec![];
    let workloads: Vec<&Value> = docs.iter().filter_map(pod).map(|(_, labels)| labels).collect();
    let services: HashSet<&str> = docs.iter().filter(|m| m.kind() == "Service").map(|m| m.name()).collect();
    for m in docs {
        match m.kind() {
            "Service" if m.value["spec"]["type"] != "ExternalName" => {
                let Some(selector) = m.value["spec"]["selector"].as_object().filter(|s| !s.is_empty()) else {
                    out.push(m.lint("warning", "service-selector", m.line_of("spec:"), "Service senza selector: gli endpoint vanno gestiti a mano".into()));
                    continue;
                };
                let matches = |labels: &&Value| selector.iter().all(|(k, v)| labels.get(k) == Some(v));
                if !workloads.is_empty() && !workloads.iter().any(matches) {
                    out.push(m.lint("warning", "service-selector", m.line_of("selector:"), "il selector non corrisponde ai pod dei workload di questo insieme: nessun endpoint, risposta 503".into()));
                }
            }
            "Ingress" if !services.is_empty() => {
                let mut backends = vec![];
                collect_backends(&m.value["spec"], &mut backends);
                for svc in backends.into_iter().filter(|s| !services.contains(s.as_str())) {
                    out.push(m.lint("warning", "ingress-backend", m.line_of(&svc), format!("backend {svc} non definito tra i Service di questo insieme")));
                }
            }
            _ => {}
        }
    }
    out
}

fn collect_backends(v: &Value, out: &mut Vec<String>) {
    match v {
        Value::Object(map) => {
            if let Some(name) = map.get("service").and_then(|s| s["name"].as_str()) {
                out.push(name.to_string());
            }
            map.values().for_each(|x| collect_backends(x, out));
        }
        Value::Array(items) => items.iter().for_each(|x| collect_backends(x, out)),
        _ => {}
    }
}

const FLEET_KEYS: &[&str] = &[
    "defaultNamespace", "namespace", "namespaceLabels", "namespaceAnnotations", "helm", "kustomize", "yaml",
    "targetCustomizations", "dependsOn", "diff", "labels", "overrideTargets", "rolloutStrategy", "paused",
    "keepResources", "deleteNamespace", "deleteCRDResources", "ignore", "correctDrift", "serviceAccount", "imageScans",
];

/// `fleet.yaml` of a Rancher Fleet bundle.
pub fn lint_fleet(file: &str, text: &str) -> Vec<Lint> {
    let value: Value = match serde_norway::from_str(text) {
        Ok(v) => v,
        Err(e) => return vec![Lint::new(file, e.location().map_or(1, |l| l.line()), "error", "yaml", format!("YAML non valido: {e}"))],
    };
    let Some(map) = value.as_object() else {
        return vec![Lint::new(file, 1, "error", "yaml", "fleet.yaml deve essere una mappa")];
    };
    let line_of = |needle: &str| text.lines().position(|l| l.trim_start().starts_with(needle)).map_or(1, |i| i + 1);
    let mut out = vec![];
    for key in map.keys().filter(|k| !FLEET_KEYS.contains(&k.as_str())) {
        out.push(Lint::new(file, line_of(&format!("{key}:")), "warning", "fleet-key", format!("chiave non riconosciuta da Fleet: {key}")));
    }
    if map.get("defaultNamespace").is_none() && map.get("namespace").is_none() {
        out.push(Lint::new(file, 1, "info", "fleet-namespace", "defaultNamespace non dichiarato: Fleet usa 'default'"));
    }
    if let Some(helm) = map.get("helm") {
        if helm["chart"].is_null() && helm["repo"].is_null() {
            out.push(Lint::new(file, line_of("helm:"), "warning", "fleet-helm", "helm senza chart né repo"));
        }
        if helm["releaseName"].is_null() {
            out.push(Lint::new(file, line_of("helm:"), "info", "fleet-release", "helm.releaseName non dichiarato: nome derivato dal percorso del bundle"));
        }
        if helm["repo"].is_string() && helm["version"].is_null() {
            out.push(Lint::new(file, line_of("repo:"), "warning", "fleet-version", "chart da repository senza version: rilasci non riproducibili"));
        }
    }
    for t in map.get("targetCustomizations").and_then(Value::as_array).into_iter().flatten() {
        let name = t["name"].as_str().unwrap_or("");
        if name.is_empty() {
            out.push(Lint::new(file, line_of("targetCustomizations:"), "warning", "fleet-target", "targetCustomization senza name"));
        }
        if ["clusterSelector", "clusterGroup", "clusterName", "clusterGroupSelector"].iter().all(|k| t[*k].is_null()) {
            out.push(Lint::new(file, line_of(&format!("- name: {name}")), "warning", "fleet-target", format!("target {name} senza selettore di cluster: non si applica a nessun cluster")));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    const GOOD: &str = "apiVersion: apps/v1
kind: Deployment
metadata:
  name: api
spec:
  replicas: 2
  selector:
    matchLabels: {app: api}
  template:
    metadata:
      labels: {app: api}
    spec:
      securityContext: {runAsNonRoot: true}
      containers:
        - name: api
          image: ghcr.io/acme/api:1.4.2
          resources:
            requests: {cpu: 100m, memory: 128Mi}
            limits: {memory: 256Mi}
          readinessProbe: {httpGet: {path: /ready, port: 8080}}
          livenessProbe: {httpGet: {path: /live, port: 8080}}
          securityContext: {allowPrivilegeEscalation: false}
---
apiVersion: v1
kind: Service
metadata:
  name: api
spec:
  selector: {app: api}
  ports: [{port: 80, targetPort: 8080}]
";

    fn rules(found: &[Lint]) -> Vec<(&str, usize)> {
        found.iter().map(|l| (l.rule.as_str(), l.line)).collect()
    }

    #[test]
    fn good_manifests_are_clean() {
        assert!(lint("a.yaml", GOOD).is_empty(), "{:#?}", lint("a.yaml", GOOD));
    }

    #[test]
    fn finds_operability_problems_with_lines() {
        let bad = GOOD
            .replace("ghcr.io/acme/api:1.4.2", "ghcr.io/acme/api")
            .replace("          readinessProbe: {httpGet: {path: /ready, port: 8080}}\n", "")
            .replace("            limits: {memory: 256Mi}\n", "")
            .replace("selector: {app: api}\n  ports", "selector: {app: web}\n  ports");
        let found = lint("a.yaml", &bad);
        let r = rules(&found);
        assert!(r.contains(&("image-tag", 16)), "{r:?}");
        assert!(r.contains(&("memory-limit", 15)), "{r:?}");
        assert!(r.contains(&("readiness-probe", 15)), "{r:?}");
        assert!(r.contains(&("service-selector", 27)), "{r:?}");
    }

    #[test]
    fn parse_errors_and_required_fields() {
        let found = lint("a.yaml", "kind: ConfigMap\n---\nmetadata: [\n");
        assert_eq!(found.iter().filter(|l| l.rule == "required-field").count(), 2);
        assert!(found.iter().any(|l| l.rule == "yaml" && l.line >= 3));
        assert!(lint("a.yaml", "# solo commento\n---\n").is_empty());
    }

    #[test]
    fn ingress_backends_and_pinning() {
        let text = format!("{GOOD}---\napiVersion: networking.k8s.io/v1\nkind: Ingress\nmetadata: {{name: web}}\nspec:\n  rules:\n    - http:\n        paths:\n          - path: /\n            pathType: Prefix\n            backend:\n              service: {{name: missing, port: {{number: 80}}}}\n");
        assert!(rules(&lint("a.yaml", &text)).iter().any(|(r, _)| *r == "ingress-backend"));
        assert!(image_pinned("repo/x@sha256:abc") && image_pinned("localhost:5000/x:1") && !image_pinned("localhost:5000/x") && !image_pinned("x:latest"));
    }

    #[test]
    fn fleet_bundles() {
        let ok = "defaultNamespace: orders\nhelm:\n  chart: ./chart\n  releaseName: orders\ntargetCustomizations:\n  - name: prod\n    clusterSelector:\n      matchLabels: {env: prod}\n";
        assert!(lint_fleet("fleet.yaml", ok).is_empty());
        let found = lint_fleet("fleet.yaml", "helm:\n  repo: https://charts.example.com\n  chart: api\nbogus: 1\ntargetCustomizations:\n  - name: prod\n");
        let r: Vec<_> = found.iter().map(|l| l.rule.as_str()).collect();
        for rule in ["fleet-key", "fleet-namespace", "fleet-version", "fleet-target", "fleet-release"] {
            assert!(r.contains(&rule), "{rule} {r:?}");
        }
    }
}
