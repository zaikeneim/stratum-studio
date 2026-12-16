//! Import into an AS-IS architecture view (SPEC §5): Docker Compose, Kubernetes YAML, a Helm chart
//! rendered in process, and a Terraform plan in JSON (`terraform show -json <plan>`).
//!
//! - The source is read where the user keeps it and never copied into the workspace (a plan can
//!   hold secrets: only resource types, names and a short list of non-sensitive attributes are read).
//! - Relationships come only from explicit references: `depends_on`/`links`, Service selectors,
//!   Ingress backends, environment values that name a Service, Terraform expression references.
//!   No dependency is guessed from similar names.
//! - Environment values and Secret data are never stored.
//! - The result is a draft opened in the editor, with its provenance in the body; nothing is saved
//!   until the user saves it.

use crate::{doc, exec, helm, k8s, palette};
use serde::Serialize;
use serde_json::{json, Map, Value};
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::fs;
use std::path::Path;

const MAX_BYTES: u64 = 5 * 1024 * 1024;
const MAX_FILES: usize = 300;

#[derive(Debug, Serialize)]
pub struct Draft {
    pub meta: Value,
    pub body: String,
    pub imported: usize,
    pub relationships: usize,
    pub skipped: Vec<String>,
    pub warnings: Vec<String>,
}

// ------------------------------------------------------------------ builder

struct Builder {
    nodes: Vec<Value>,
    rels: Vec<Value>,
    ids: BTreeSet<String>,
    rel_keys: BTreeSet<(String, String)>,
    rows: [usize; 4],
    skipped: Vec<String>,
    warnings: Vec<String>,
}

fn node_id(raw: &str) -> String {
    let mut out = String::new();
    for c in raw.chars() {
        if c.is_ascii_alphanumeric() {
            out.push(c.to_ascii_lowercase());
        } else if !out.ends_with('-') {
            out.push('-');
        }
    }
    let out: String = out.trim_matches('-').chars().take(80).collect();
    if out.is_empty() { "element".into() } else { out.trim_end_matches('-').to_string() }
}

/// Row of the grid layout: network, workloads, data, everything else.
fn row(component: &str) -> usize {
    let c = palette::component(component);
    match c.and_then(|c| c.asset_type.as_deref()) {
        Some("network" | "gateway") => 0,
        Some("service" | "cluster") => 1,
        Some("database" | "queue" | "cache" | "storage") => 2,
        _ => 3,
    }
}

/// Keeps only properties the palette component declares, with a value of the declared type.
fn typed(component: &str, props: Map<String, Value>) -> Map<String, Value> {
    let Some(c) = palette::component(component) else { return Map::new() };
    let mut out = Map::new();
    for p in &c.properties {
        let Some(v) = props.get(&p.key) else { continue };
        let ok = match p.kind {
            palette::PropertyType::Text => v.as_str().is_some_and(|s| !s.trim().is_empty() && s.chars().count() <= 100 && !s.chars().any(char::is_control)),
            palette::PropertyType::Bool => v.is_boolean(),
            palette::PropertyType::Number => v.as_f64().is_some_and(|n| p.min.is_none_or(|m| n >= m) && p.max.is_none_or(|m| n <= m)),
            palette::PropertyType::Enum => v.as_str().is_some_and(|s| p.options.iter().any(|o| o == s)),
        };
        if ok {
            out.insert(p.key.clone(), v.clone());
        }
    }
    out
}

impl Builder {
    fn new() -> Builder {
        Builder { nodes: vec![], rels: vec![], ids: BTreeSet::new(), rel_keys: BTreeSet::new(), rows: [0; 4], skipped: vec![], warnings: vec![] }
    }

    fn add(&mut self, raw_id: &str, name: &str, component: &str, props: Map<String, Value>, facts: Map<String, Value>, description: String) -> String {
        let mut id = node_id(raw_id);
        let base = id.clone();
        let mut i = 2;
        while !self.ids.insert(id.clone()) {
            id = format!("{base}-{i}");
            i += 1;
        }
        let c = palette::component(component);
        let element = c.map(|c| c.element_type.as_str()).filter(|e| ["person", "system", "container"].contains(e)).unwrap_or("container");
        let r = row(component);
        let x = self.rows[r] as f64 * 260.0;
        self.rows[r] += 1;
        let mut node = json!({
            "id": id, "name": name.chars().take(100).collect::<String>(), "element_type": element,
            "technology": c.map(|c| c.technology.clone()).unwrap_or_default(), "component": component,
            "description": description, "position": {"x": x, "y": r as f64 * 200.0},
        });
        let props = typed(component, props);
        if !props.is_empty() {
            node["properties"] = Value::Object(props);
        }
        if !facts.is_empty() {
            node["facts"] = Value::Object(facts);
        }
        self.nodes.push(node);
        id
    }

    fn link(&mut self, source: &str, target: &str, label: &str, kind: &str) {
        if source == target || !self.rel_keys.insert((source.into(), target.into())) {
            return;
        }
        let id = format!("r{}", self.rels.len() + 1);
        self.rels.push(json!({ "id": id, "source": source, "target": target, "label": label.chars().take(100).collect::<String>(), "kind": kind }));
    }

    fn finish(self, title: &str, environment: &str, provenance: &[(&str, String)]) -> Draft {
        let mut body = String::from("## Provenienza\n\n| Campo | Valore |\n|---|---|\n");
        for (k, v) in provenance {
            body.push_str(&format!("| {k} | {} |\n", v.replace('|', "\\|")));
        }
        body.push_str("\nStato: **dichiarato dalla fonte**, non verificato sull'infrastruttura reale. Le relazioni derivano solo da riferimenti espliciti nella fonte.\n");
        let list = |title: &str, items: &[String]| if items.is_empty() { String::new() } else { format!("\n## {title}\n\n{}", items.iter().map(|i| format!("- {i}\n")).collect::<String>()) };
        body.push_str(&list("Non importati", &self.skipped));
        body.push_str(&list("Avvertenze", &self.warnings));
        let meta = json!({
            "id": "arch-import", "kind": "architecture", "title": title.chars().take(120).collect::<String>(),
            "scenario": "as-is", "level": "container", "environment": environment, "criticality": "medium",
            "tags": ["imported"], "nodes": self.nodes, "relationships": self.rels,
        });
        Draft { imported: meta["nodes"].as_array().map_or(0, Vec::len), relationships: meta["relationships"].as_array().map_or(0, Vec::len), meta, body, skipped: self.skipped, warnings: self.warnings }
    }
}

/// Palette component for a container image, from its name only.
pub fn from_image(image: &str) -> &'static str {
    let name = image.rsplit('/').next().unwrap_or(image);
    let name = name.split(['@', ':']).next().unwrap_or(name).to_ascii_lowercase();
    match name.as_str() {
        "postgres" | "postgresql" | "postgis" => "postgresql",
        "mongo" | "mongodb" | "mongodb-community-server" => "mongodb",
        "rabbitmq" => "rabbitmq",
        "redis" | "valkey" | "redis-stack" => "redis",
        "kafka" | "cp-kafka" => "kafka",
        "prometheus" => "prometheus",
        "grafana" => "grafana",
        "alertmanager" => "alertmanager",
        "nginx" | "traefik" | "haproxy" | "envoy" | "caddy" => "load-balancer",
        "vault" => "vault",
        "elasticsearch" | "kibana" | "logstash" | "opensearch" => "elk",
        "sonarqube" => "sonarqube",
        "jenkins" => "jenkins",
        "node" => "nodejs-api",
        "openjdk" | "eclipse-temurin" | "amazoncorretto" => "java",
        "php" => "php",
        _ => "microservice",
    }
}

fn image_tag(image: &str) -> Option<String> {
    let last = image.split('@').next()?.rsplit('/').next()?;
    let (_, tag) = last.rsplit_once(':')?;
    (tag != "latest" && tag.chars().any(|c| c.is_ascii_digit()) && tag.len() <= 40).then(|| tag.to_string())
}

/// The image tag is the version of a database or tool, not of an application's runtime.
fn image_props(image: &str, port: Option<u64>) -> Map<String, Value> {
    let mut m = Map::new();
    let app = ["microservice", "nodejs-api", "java", "php"].contains(&from_image(image));
    if let Some(t) = image_tag(image).filter(|_| !app) {
        m.insert("version".into(), json!(t));
    }
    if let Some(p) = port {
        m.insert("port".into(), json!(p));
    }
    m
}

// ------------------------------------------------------------------ Compose

/// Container side of a Compose port: `80`, `8080:80`, `127.0.0.1:8080:80/tcp`, or the long syntax.
fn compose_port(p: &Value) -> Option<u64> {
    if let Some(t) = p["target"].as_u64() {
        return Some(t);
    }
    let s = p.as_str().map(String::from).unwrap_or_else(|| p.to_string());
    s.rsplit(':').next()?.split('/').next()?.split('-').next()?.parse().ok()
}

pub fn from_compose(file: &str, text: &str, environment: &str) -> Result<Draft, String> {
    let doc: Value = serde_norway::from_str(text).map_err(|e| format!("{file}: YAML non valido: {e}"))?;
    let services = doc["services"].as_object().filter(|s| !s.is_empty()).ok_or_else(|| format!("{file}: nessun servizio in services"))?;
    let mut b = Builder::new();
    let mut ids = HashMap::new();
    let mut env_seen = false;
    for (name, svc) in services {
        let image = svc["image"].as_str().unwrap_or("");
        let component = if image.is_empty() { "microservice" } else { from_image(image) };
        let port = svc["ports"].as_array().and_then(|a| a.first()).and_then(compose_port).or_else(|| svc["expose"].as_array().and_then(|a| a.first()).and_then(compose_port));
        let mut facts = Map::new();
        if let Some(r) = svc["deploy"]["replicas"].as_u64().filter(|r| (1..=100_000).contains(r)) {
            facts.insert("replicas".into(), json!(r));
        }
        let what = if image.is_empty() { "build locale".to_string() } else { format!("immagine {image}") };
        let id = b.add(name, name, component, image_props(image, port), facts, format!("Importato da {file}: servizio {name}, {what}"));
        ids.insert(name.clone(), id);
        env_seen |= !svc["environment"].is_null() || !svc["env_file"].is_null();
    }
    for (name, svc) in services {
        let mut targets = crate::compose::depends_on(svc);
        targets.extend(svc["links"].as_array().into_iter().flatten().filter_map(|l| l.as_str()).map(|l| l.split(':').next().unwrap_or(l).to_string()));
        for t in targets {
            match (ids.get(name), ids.get(&t)) {
                (Some(s), Some(d)) => b.link(&s.clone(), &d.clone(), &format!("depends_on {t}"), "dependency"),
                _ => b.warnings.push(format!("{name} dipende da {t}, che non è nel file")),
            }
        }
    }
    if env_seen {
        b.warnings.push("Variabili d'ambiente e env_file non importati: possono contenere segreti. Le dipendenze che non compaiono in depends_on vanno aggiunte a mano.".into());
    }
    if doc["networks"].is_object() || doc["volumes"].is_object() {
        b.warnings.push("Reti e volumi non rappresentati come elementi.".into());
    }
    Ok(b.finish(&format!("{file} (importato)"), environment, &provenance(file, text, "Docker Compose: servizi, depends_on, links")))
}

fn provenance(file: &str, text: &str, method: &str) -> Vec<(&'static str, String)> {
    vec![("Fonte", file.to_string()), ("Metodo", method.to_string()), ("Acquisito", exec::utc_now().1), ("Impronta della fonte", doc::revision(text))]
}

// ------------------------------------------------------------------ Kubernetes and Helm

const WORKLOADS: &[&str] = &["Deployment", "StatefulSet", "DaemonSet", "Job", "CronJob"];

fn pod_template(v: &Value) -> &Value {
    if v["kind"] == "CronJob" { &v["spec"]["jobTemplate"]["spec"]["template"] } else { &v["spec"]["template"] }
}

fn k8s_fallback(kind: &str) -> &'static str {
    match kind {
        "StatefulSet" => "k8s-statefulset",
        "DaemonSet" => "k8s-daemonset",
        "Job" => "k8s-job",
        "CronJob" => "k8s-cronjob",
        _ => "k8s-deployment",
    }
}

/// Host part of an environment value, if it is a URL, `host:port` or a bare host name.
fn host_of(value: &str) -> Option<String> {
    let v = value.trim();
    let rest = v.split_once("://").map(|(_, r)| r).unwrap_or(v);
    let rest = rest.rsplit_once('@').map(|(_, r)| r).unwrap_or(rest);
    let host = rest.split(['/', '?', ':']).next()?.to_ascii_lowercase();
    (!host.is_empty() && host.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '.')).then_some(host)
}

pub fn from_kubernetes(label: &str, files: &[(String, String)], environment: &str, method: &str, extra_warnings: Vec<String>) -> Result<Draft, String> {
    let mut manifests = vec![];
    let mut b = Builder::new();
    b.warnings.extend(extra_warnings);
    for (file, text) in files {
        let (docs, errors) = k8s::parse_docs(file, text);
        for e in errors {
            b.warnings.push(format!("{}: {}", e.file, e.message));
        }
        manifests.extend(docs.into_iter().map(|m| m.value));
    }
    if manifests.is_empty() {
        return Err(format!("{label}: nessuna risorsa Kubernetes"));
    }
    let ns = |v: &Value| v["metadata"]["namespace"].as_str().unwrap_or("default").to_string();
    // (namespace, labels of the pod template, node id)
    let mut workloads: Vec<(String, Map<String, Value>, String, &Value)> = vec![];
    let mut others: BTreeMap<String, usize> = BTreeMap::new();
    for v in &manifests {
        let kind = v["kind"].as_str().unwrap_or("?");
        let name = v["metadata"]["name"].as_str().unwrap_or("?");
        if !WORKLOADS.contains(&kind) {
            if kind != "Service" && kind != "Ingress" {
                *others.entry(kind.to_string()).or_default() += 1;
            }
            continue;
        }
        let tpl = pod_template(v);
        let containers = tpl["spec"]["containers"].as_array().cloned().unwrap_or_default();
        let image = containers.first().and_then(|c| c["image"].as_str()).unwrap_or("");
        let recognised = from_image(image);
        let component = if recognised == "microservice" && kind != "Deployment" { k8s_fallback(kind) } else { recognised };
        let port = containers.iter().flat_map(|c| c["ports"].as_array().cloned().unwrap_or_default()).find_map(|p| p["containerPort"].as_u64());
        let mut facts = Map::new();
        if let Some(r) = v["spec"]["replicas"].as_u64().filter(|r| (1..=100_000).contains(r)) {
            facts.insert("replicas".into(), json!(r));
        }
        let limits = !containers.is_empty() && containers.iter().all(|c| !c["resources"]["limits"]["memory"].is_null());
        facts.insert("resource_limits".into(), json!(limits));
        let id = b.add(&format!("{}-{name}", kind.to_ascii_lowercase()), name, component, image_props(image, port), facts, format!("Importato da {label}: {kind} {}/{name}, immagine {image}", ns(v)));
        workloads.push((ns(v), tpl["metadata"]["labels"].as_object().cloned().unwrap_or_default(), id, v));
    }
    // Service name → workload ids it selects (same namespace, selector ⊆ pod labels).
    let mut services: HashMap<(String, String), Vec<String>> = HashMap::new();
    for v in manifests.iter().filter(|v| v["kind"] == "Service") {
        let Some(sel) = v["spec"]["selector"].as_object().filter(|s| !s.is_empty()) else { continue };
        let name = v["metadata"]["name"].as_str().unwrap_or("").to_string();
        let targets: Vec<String> = workloads.iter().filter(|(n, labels, _, _)| *n == ns(v) && sel.iter().all(|(k, val)| labels.get(k) == Some(val))).map(|w| w.2.clone()).collect();
        if targets.is_empty() {
            b.warnings.push(format!("Service {name}: il selettore non corrisponde a nessun workload del file"));
        }
        services.insert((ns(v), name), targets);
    }
    for v in manifests.iter().filter(|v| v["kind"] == "Ingress") {
        let name = v["metadata"]["name"].as_str().unwrap_or("ingress");
        let id = b.add(&format!("ingress-{name}"), name, "k8s-ingress", Map::new(), Map::new(), format!("Importato da {label}: Ingress {}/{name}", ns(v)));
        for rule in v["spec"]["rules"].as_array().into_iter().flatten() {
            let host = rule["host"].as_str().unwrap_or("*");
            for path in rule["http"]["paths"].as_array().into_iter().flatten() {
                let svc = path["backend"]["service"]["name"].as_str().unwrap_or("");
                for t in services.get(&(ns(v), svc.to_string())).cloned().unwrap_or_default() {
                    b.link(&id, &t, &format!("instrada {host}{}", path["path"].as_str().unwrap_or("")), "http");
                }
            }
        }
    }
    // Environment values that name a Service: explicit references. Values are not stored.
    for (wns, _, id, v) in &workloads {
        for c in pod_template(v)["spec"]["containers"].as_array().into_iter().flatten() {
            for e in c["env"].as_array().into_iter().flatten() {
                let (Some(key), Some(value)) = (e["name"].as_str(), e["value"].as_str()) else { continue };
                let Some(host) = host_of(value) else { continue };
                for ((sns, sname), targets) in &services {
                    let names = [sname.clone(), format!("{sname}.{sns}"), format!("{sname}.{sns}.svc"), format!("{sname}.{sns}.svc.cluster.local")];
                    let same_ns = sns == wns && host == *sname;
                    if same_ns || names[1..].contains(&host) {
                        for t in targets {
                            b.link(id, t, &format!("variabile {key}"), "dependency");
                        }
                    }
                }
            }
        }
    }
    for (kind, count) in others {
        b.skipped.push(format!("{count} {kind}"));
    }
    if b.nodes.is_empty() {
        return Err(format!("{label}: nessun workload (Deployment, StatefulSet, DaemonSet, Job, CronJob)"));
    }
    let all: String = files.iter().map(|(_, t)| t.as_str()).collect();
    Ok(b.finish(&format!("{label} (importato)"), environment, &provenance(label, &all, method)))
}

/// Text files of a chart folder, outside the workspace; symbolic links and subcharts are skipped.
/// (chart name, files, warnings)
type Chart = (String, Vec<(String, String)>, Vec<String>);

pub fn chart_files(dir: &Path) -> Result<Chart, String> {
    if !dir.join("Chart.yaml").is_file() {
        return Err("la cartella non contiene Chart.yaml".into());
    }
    let unit = dir.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| "chart".into());
    let mut out = vec![];
    let mut warnings = vec![];
    let mut stack = vec![(dir.to_path_buf(), unit.clone(), 0)];
    while let Some((path, rel, depth)) = stack.pop() {
        for entry in fs::read_dir(&path).map_err(|e| e.to_string())?.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            let ty = entry.file_type().map_err(|e| e.to_string())?;
            let child = format!("{rel}/{name}");
            if ty.is_symlink() {
                warnings.push(format!("{child}: collegamento simbolico ignorato"));
            } else if ty.is_dir() {
                if name == "charts" && depth == 0 {
                    warnings.push("Subchart in charts/ non renderizzati".into());
                } else if depth < 6 && !name.starts_with('.') {
                    stack.push((entry.path(), child, depth + 1));
                }
            } else if [".yaml", ".yml", ".tpl", ".txt"].iter().any(|e| name.ends_with(e)) {
                if entry.metadata().map(|m| m.len()).unwrap_or(u64::MAX) > MAX_BYTES {
                    return Err(format!("{child}: file oltre 5 MiB"));
                }
                out.push((child, fs::read_to_string(entry.path()).map_err(|_| format!("{name}: non UTF-8"))?));
                if out.len() > MAX_FILES {
                    return Err(format!("più di {MAX_FILES} file nel chart"));
                }
            }
        }
    }
    out.sort();
    Ok((unit, out, warnings))
}

pub fn from_helm(dir: &Path, environment: &str) -> Result<Draft, String> {
    let (unit, files, mut warnings) = chart_files(dir)?;
    let (lints, rendered) = helm::analyze(&unit, &files);
    for l in lints.iter().filter(|l| l.severity == "error" || l.severity == "critical") {
        warnings.push(format!("{}: {}", l.file, l.message));
    }
    if rendered.is_empty() {
        return Err(format!("chart {unit}: nessun template renderizzato"));
    }
    warnings.push("Renderizzato con i values predefiniti del chart: i values di un ambiente possono cambiare repliche, risorse e risorse generate.".into());
    let docs: Vec<(String, String)> = rendered.into_iter().map(|r| (r.template, r.text)).collect();
    from_kubernetes(&format!("chart {unit}"), &docs, environment, "Helm: render locale dei template, poi lettura dei manifest", warnings)
}

// ------------------------------------------------------------------ Terraform plan

/// (resource type, component, [(plan attribute, component property)])
type Mapping = (&'static str, &'static str, &'static [(&'static str, &'static str)]);
const TF: &[Mapping] = &[
    ("aws_eks_cluster", "aws-eks", &[("name", "eks_cluster"), ("version", "version")]),
    ("aws_db_instance", "aws-rds", &[("identifier", "db_instance"), ("engine", "engine"), ("multi_az", "multi_az"), ("backup_retention_period", "backup_retention_days"), ("deletion_protection", "deletion_protection")]),
    ("aws_rds_cluster", "aws-rds", &[("cluster_identifier", "db_instance"), ("engine", "engine"), ("backup_retention_period", "backup_retention_days"), ("deletion_protection", "deletion_protection")]),
    ("aws_instance", "aws-ec2", &[("instance_type", "instance_type")]),
    ("aws_autoscaling_group", "aws-ec2", &[]),
    ("aws_s3_bucket", "aws-s3", &[]),
    ("aws_ebs_volume", "aws-ebs", &[("type", "volume_type")]),
    ("aws_vpc", "vpc", &[("cidr_block", "cidr")]),
    ("aws_subnet", "subnet-private", &[("cidr_block", "cidr"), ("availability_zone", "zone")]),
    ("aws_nat_gateway", "nat-gateway", &[]),
    ("aws_internet_gateway", "internet-gateway", &[]),
    ("aws_lb", "load-balancer", &[]),
    ("aws_alb", "load-balancer", &[]),
    ("aws_route53_zone", "dns", &[("name", "zone")]),
    ("aws_security_group", "firewall", &[]),
    ("aws_secretsmanager_secret", "aws-secrets-manager", &[]),
    ("aws_backup_vault", "aws-backup", &[]),
    ("aws_backup_plan", "aws-backup", &[]),
    ("aws_elasticache_cluster", "redis", &[]),
    ("aws_elasticache_replication_group", "redis", &[]),
    ("aws_mq_broker", "rabbitmq", &[]),
    ("aws_docdb_cluster", "mongodb", &[]),
    ("aws_msk_cluster", "kafka", &[]),
    ("aws_vpn_connection", "vpn", &[]),
    ("aws_ecr_repository", "container-registry", &[]),
];

/// Address without instance keys: `module.a["x"].aws_vpc.main[0]` → `module.a.aws_vpc.main`.
fn base_address(a: &str) -> String {
    let mut out = String::new();
    let mut depth = 0;
    for c in a.chars() {
        match c {
            '[' => depth += 1,
            ']' => depth -= 1,
            _ if depth == 0 => out.push(c),
            _ => {}
        }
    }
    out
}

fn tf_resources<'a>(module: &'a Value, out: &mut Vec<&'a Value>) {
    out.extend(module["resources"].as_array().into_iter().flatten());
    for child in module["child_modules"].as_array().into_iter().flatten() {
        tf_resources(child, out);
    }
}

fn collect_refs(v: &Value, out: &mut BTreeSet<String>) {
    match v {
        Value::Object(o) => {
            for (k, x) in o {
                if k == "references" {
                    out.extend(x.as_array().into_iter().flatten().filter_map(|r| r.as_str().map(String::from)));
                } else {
                    collect_refs(x, out);
                }
            }
        }
        Value::Array(a) => a.iter().for_each(|x| collect_refs(x, out)),
        _ => {}
    }
}

/// (configuration address, referenced addresses) for every resource of the configuration.
fn tf_config(module: &Value, prefix: &str, out: &mut Vec<(String, BTreeSet<String>)>) {
    for r in module["resources"].as_array().into_iter().flatten() {
        let mut refs = BTreeSet::new();
        collect_refs(&r["expressions"], &mut refs);
        collect_refs(&r["count_expression"], &mut refs);
        collect_refs(&r["for_each_expression"], &mut refs);
        let refs = refs.into_iter().map(|x| format!("{prefix}{x}")).collect();
        out.push((format!("{prefix}{}", r["address"].as_str().unwrap_or("")), refs));
    }
    for (name, call) in module["module_calls"].as_object().into_iter().flatten() {
        tf_config(&call["module"], &format!("{prefix}module.{name}."), out);
    }
}

pub fn from_terraform_plan(file: &str, text: &str, environment: &str) -> Result<Draft, String> {
    let plan: Value = serde_json::from_str(text).map_err(|e| format!("{file}: JSON non valido: {e}"))?;
    let root = &plan["planned_values"]["root_module"];
    if plan["format_version"].is_null() || !root.is_object() {
        return Err(format!("{file}: non è un plan JSON (atteso l'output di terraform show -json <plan>, con planned_values)"));
    }
    let mut resources = vec![];
    tf_resources(root, &mut resources);
    let mut b = Builder::new();
    let mut by_base: HashMap<String, Vec<String>> = HashMap::new();
    let mut unmapped: BTreeMap<String, usize> = BTreeMap::new();
    for r in resources {
        if r["mode"] != "managed" {
            continue;
        }
        let ty = r["type"].as_str().unwrap_or("");
        let address = r["address"].as_str().unwrap_or("");
        let Some((_, component, attrs)) = TF.iter().find(|(t, _, _)| *t == ty) else {
            *unmapped.entry(ty.to_string()).or_default() += 1;
            continue;
        };
        let values = &r["values"];
        let sensitive = &r["sensitive_values"];
        let mut component = *component;
        if ty == "aws_subnet" && values["map_public_ip_on_launch"] == true {
            component = "subnet-public";
        }
        let mut props = Map::new();
        for (attr, key) in *attrs {
            if sensitive[attr] == true || values[attr].is_null() {
                continue;
            }
            props.insert(key.to_string(), values[attr].clone());
        }
        if ty == "aws_autoscaling_group" {
            props.insert("auto_scaling".into(), json!(true));
        }
        let name = values["tags"]["Name"].as_str().filter(|_| sensitive["tags"] != true).or(values["name"].as_str().filter(|_| sensitive["name"] != true)).unwrap_or(address);
        let id = b.add(address, name, component, props, Map::new(), format!("Importato da {file}: {address} ({ty})"));
        by_base.entry(base_address(address)).or_default().push(id);
    }
    let mut config = vec![];
    tf_config(&plan["configuration"]["root_module"], "", &mut config);
    for (address, refs) in config {
        let Some(sources) = by_base.get(&address).cloned() else { continue };
        for reference in refs {
            // `aws_vpc.main.id` → the longest known address it starts with.
            let parts: Vec<&str> = reference.split('.').collect();
            let target = (2..=parts.len()).rev().map(|n| parts[..n].join(".")).find(|p| by_base.contains_key(p));
            let Some(target) = target else { continue };
            let attr = reference.strip_prefix(&target).unwrap_or("").trim_start_matches('.');
            for s in &sources {
                for t in by_base[&target].clone() {
                    let label = if attr.is_empty() { "riferimento".to_string() } else { format!("riferimento a {attr}") };
                    b.link(s, &t, &label, "dependency");
                }
            }
        }
    }
    for (ty, count) in unmapped {
        b.skipped.push(format!("{count} {ty}"));
    }
    b.warnings.push("Del plan si leggono solo tipi, nomi e attributi non sensibili elencati; il file non viene copiato nel workspace.".into());
    if b.nodes.is_empty() {
        return Err(format!("{file}: nessuna risorsa riconosciuta nel plan"));
    }
    let mut prov = provenance(file, text, "Terraform plan JSON: planned_values e riferimenti della configurazione");
    if let Some(v) = plan["terraform_version"].as_str() {
        prov.push(("Terraform", v.to_string()));
    }
    Ok(b.finish(&format!("{file} (importato)"), environment, &prov))
}

/// Reads the source at `path` (file, or chart folder for `helm`) and builds the draft.
pub fn import(kind: &str, path: &Path, environment: &str) -> Result<Draft, String> {
    if !doc::ENVIRONMENTS.contains(&environment) {
        return Err(format!("ambiente non valido: {environment}"));
    }
    let file = path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    let read = || -> Result<String, String> {
        let meta = fs::symlink_metadata(path).map_err(|e| format!("{file}: {e}"))?;
        if !meta.is_file() {
            return Err(format!("{file}: non è un file"));
        }
        if meta.len() > MAX_BYTES {
            return Err(format!("{file}: oltre 5 MiB"));
        }
        fs::read_to_string(path).map_err(|_| format!("{file}: non è testo UTF-8"))
    };
    match kind {
        "compose" => from_compose(&file, &read()?, environment),
        "kubernetes" => from_kubernetes(&file, &[(file.clone(), read()?)], environment, "Kubernetes YAML: workload, Service, Ingress, variabili che nominano un Service", vec![]),
        "helm" => from_helm(path, environment),
        "terraform-plan" => from_terraform_plan(&file, &read()?, environment),
        _ => Err(format!("tipo di import non valido: {kind}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn valid(d: &Draft) {
        let errors = crate::architecture::validate(&d.meta);
        assert!(errors.is_empty(), "{errors:?}");
    }

    #[test]
    fn compose_import_maps_images_and_explicit_dependencies() {
        let text = "services:\n  api:\n    image: registry.example.com/orders/api:2.3.1\n    ports: [\"127.0.0.1:8080:3000\"]\n    environment:\n      DB_PASSWORD: hunter2-secret\n    depends_on:\n      db: {condition: service_healthy}\n  db:\n    image: postgres:16.4\n    volumes: [\"data:/var/lib/postgresql/data\"]\n  cache:\n    image: redis:7\n  worker:\n    build: .\n    depends_on: [db, missing]\nvolumes:\n  data: {}\n";
        let d = from_compose("compose.yaml", text, "dev").unwrap();
        valid(&d);
        let nodes = d.meta["nodes"].as_array().unwrap();
        let get = |id: &str| nodes.iter().find(|n| n["id"] == id).unwrap();
        assert_eq!(get("api")["component"], "microservice");
        assert_eq!(get("api")["properties"]["port"], 3000);
        assert_eq!(get("db")["component"], "postgresql");
        assert_eq!(get("db")["properties"]["version"], "16.4");
        assert_eq!(get("cache")["component"], "redis");
        assert_eq!(d.relationships, 2, "api→db and worker→db; no edge to a missing service");
        assert!(d.relationships == 2 && d.meta["relationships"].as_array().unwrap().iter().all(|r| r["kind"] == "dependency"));
        let all = format!("{}{}", d.meta, d.body);
        assert!(!all.contains("hunter2"), "environment values are never stored");
        assert!(d.warnings.iter().any(|w| w.contains("missing")) && d.body.contains("## Provenienza") && d.body.contains("non verificato"));
        assert!(from_compose("x.yaml", "services: {}\n", "dev").is_err());
    }

    #[test]
    fn kubernetes_import_follows_selectors_ingress_and_service_env() {
        let text = r#"apiVersion: apps/v1
kind: Deployment
metadata: {name: api, namespace: shop}
spec:
  replicas: 3
  template:
    metadata: {labels: {app: api}}
    spec:
      containers:
        - name: api
          image: ghcr.io/acme/api:1.2.0
          ports: [{containerPort: 8080}]
          env:
            - {name: DATABASE_URL, value: "postgres://app@db.shop.svc.cluster.local:5432/orders"}
            - {name: CACHE_HOST, value: "cache-like-name"}
            - {name: TOKEN, valueFrom: {secretKeyRef: {name: t, key: v}}}
          resources: {limits: {memory: 256Mi}}
---
apiVersion: apps/v1
kind: StatefulSet
metadata: {name: db, namespace: shop}
spec:
  template:
    metadata: {labels: {app: db}}
    spec: {containers: [{name: pg, image: "postgres:17"}]}
---
apiVersion: v1
kind: Service
metadata: {name: db, namespace: shop}
spec: {selector: {app: db}, ports: [{port: 5432}]}
---
apiVersion: v1
kind: Service
metadata: {name: api, namespace: shop}
spec: {selector: {app: api}, ports: [{port: 80}]}
---
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata: {name: web, namespace: shop}
spec:
  rules: [{host: shop.example.com, http: {paths: [{path: /, pathType: Prefix, backend: {service: {name: api, port: {number: 80}}}}]}}]
---
apiVersion: v1
kind: Secret
metadata: {name: t, namespace: shop}
data: {v: c2VjcmV0}
"#;
        let d = from_kubernetes("app.yaml", &[("app.yaml".into(), text.into())], "prod", "test", vec![]).unwrap();
        valid(&d);
        let nodes = d.meta["nodes"].as_array().unwrap();
        let api = nodes.iter().find(|n| n["name"] == "api").unwrap();
        assert_eq!(api["facts"]["replicas"], 3);
        assert_eq!(api["facts"]["resource_limits"], true);
        assert_eq!(nodes.iter().find(|n| n["name"] == "db").unwrap()["component"], "postgresql");
        let rels: Vec<(String, String)> = d.meta["relationships"].as_array().unwrap().iter().map(|r| (r["source"].as_str().unwrap().into(), r["label"].as_str().unwrap().into())).collect();
        assert!(rels.contains(&("ingress-web".into(), "instrada shop.example.com/".into())), "{rels:?}");
        assert!(rels.iter().any(|(s, l)| s == "deployment-api" && l == "variabile DATABASE_URL"), "{rels:?}");
        assert_eq!(rels.len(), 2, "no edge from a name that merely resembles a service");
        assert!(d.skipped.contains(&"1 Secret".to_string()));
        assert!(!format!("{}{}", d.meta, d.body).contains("c2VjcmV0") && !d.meta.to_string().contains("postgres://"));
    }

    #[test]
    fn terraform_plan_reads_types_references_and_skips_sensitive_values() {
        let plan = json!({
            "format_version": "1.2", "terraform_version": "1.9.5",
            "planned_values": {"root_module": {"resources": [
                {"address": "aws_vpc.main", "mode": "managed", "type": "aws_vpc", "name": "main", "values": {"cidr_block": "10.0.0.0/16", "tags": {"Name": "main-vpc"}}, "sensitive_values": {}},
                {"address": "aws_subnet.private[0]", "mode": "managed", "type": "aws_subnet", "name": "private", "values": {"cidr_block": "10.0.1.0/24", "availability_zone": "eu-south-1a", "map_public_ip_on_launch": false}, "sensitive_values": {}},
                {"address": "data.aws_ami.x", "mode": "data", "type": "aws_ami", "name": "x", "values": {}},
                {"address": "random_password.db", "mode": "managed", "type": "random_password", "name": "db", "values": {"result": "S3cr3t-value"}, "sensitive_values": {"result": true}}
            ], "child_modules": [{"address": "module.db", "resources": [
                {"address": "module.db.aws_db_instance.this", "mode": "managed", "type": "aws_db_instance", "name": "this", "values": {"identifier": "orders", "engine": "postgres", "multi_az": true, "password": "S3cr3t-value", "deletion_protection": true}, "sensitive_values": {"password": true}}
            ]}]}},
            "configuration": {"root_module": {
                "resources": [
                    {"address": "aws_vpc.main", "expressions": {}},
                    {"address": "aws_subnet.private", "expressions": {"vpc_id": {"references": ["aws_vpc.main.id", "aws_vpc.main"]}}}
                ],
                "module_calls": {"db": {"module": {"resources": [
                    {"address": "aws_db_instance.this", "expressions": {"password": {"references": ["random_password.db.result"]}}}
                ]}}}
            }}
        });
        let d = from_terraform_plan("plan.json", &plan.to_string(), "prod").unwrap();
        valid(&d);
        let nodes = d.meta["nodes"].as_array().unwrap();
        let rds = nodes.iter().find(|n| n["component"] == "aws-rds").unwrap();
        assert_eq!(rds["properties"]["multi_az"], true);
        assert_eq!(rds["properties"]["engine"], "postgres");
        assert_eq!(nodes.iter().find(|n| n["component"] == "vpc").unwrap()["name"], "main-vpc");
        assert_eq!(d.relationships, 1, "subnet→vpc; the random_password is not imported");
        assert!(d.skipped.contains(&"1 random_password".to_string()));
        assert!(!format!("{}{}", d.meta, d.body).contains("S3cr3t"));
        assert!(from_terraform_plan("state.json", r#"{"format_version":"1.0","values":{}}"#, "prod").is_err());
        assert_eq!(base_address(r#"module.a["x"].aws_vpc.main[0]"#), "module.a.aws_vpc.main");
    }

    #[test]
    fn helm_import_renders_the_chart_outside_the_workspace() {
        let dir = tempfile::tempdir().unwrap();
        let chart = dir.path().join("shop");
        fs::create_dir_all(chart.join("templates")).unwrap();
        fs::write(chart.join("Chart.yaml"), "apiVersion: v2\nname: shop\nversion: 0.1.0\n").unwrap();
        fs::write(chart.join("values.yaml"), "replicas: 2\nimage: ghcr.io/acme/shop:1.0.0\n").unwrap();
        fs::write(chart.join("templates/deploy.yaml"), "apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: {{ .Release.Name }}-shop\nspec:\n  replicas: {{ .Values.replicas }}\n  template:\n    metadata:\n      labels: {app: shop}\n    spec:\n      containers:\n        - name: shop\n          image: {{ .Values.image }}\n").unwrap();
        let d = import("helm", &chart, "staging").unwrap();
        valid(&d);
        assert_eq!(d.imported, 1);
        assert_eq!(d.meta["nodes"][0]["facts"]["replicas"], 2);
        assert!(d.warnings.iter().any(|w| w.contains("values predefiniti")));
        assert!(import("helm", dir.path(), "dev").is_err(), "a folder without Chart.yaml");
        assert!(import("compose", &chart.join("values.yaml"), "moon").is_err());
    }
}
