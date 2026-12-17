//! Configuration Studio (SPEC §4.16): deterministic Kubernetes manifests, a Helm chart and a
//! Docker Compose file generated from an architecture view.
//!
//! - The same view and options always give the same bytes: no dates, no random names, map keys
//!   in a fixed order.
//! - Nothing secret is written: credentials are `secretKeyRef`s (Kubernetes, Helm) or required
//!   `${VAR:?…}` variables (Compose). The Secrets themselves are listed as prerequisites.
//! - What the model does not say is never silently invented: every assumed value (image tag,
//!   resources, ingress host, …) is listed among the unknowns of the generation and in its README.
//! - Generated files carry a hash of their content. A file changed by hand after generation is a
//!   conflict: it is not overwritten unless the user asks for that file explicitly.

use crate::infra::Lint;
use crate::{doc, edit, helm, infra, k8s, secrets};
use serde::{Deserialize, Serialize};
use serde_json::Value as J;
use serde_norway::{Mapping, Value as Y};
use std::collections::{BTreeSet, HashMap, HashSet};
use std::fs;
use std::path::Path;

pub const TARGETS: &[&str] = &["kubernetes", "helm", "compose"];
const HASH_MARK: &str = "stratum-hash: ";
/// Links that are not calls: no environment variables, no network policy, no lab dependency.
const NOT_PROPAGATING: &[&str] = &["monitoring", "backup", "deployment", "management", "containment", "controls", "schedules", "restores_from", "fails_over_to", "trusts"];
const APPS: &[&str] = &["nodejs-api", "nodejs-worker", "java", "spring-boot", "php", "microservice", "batch-application", "legacy-application"];
const K8S_WORKLOADS: &[&str] = &["k8s-deployment", "k8s-statefulset", "k8s-job", "k8s-cronjob"];
const K8S_SERVICES: &[&str] = &["k8s-service", "k8s-clusterip", "k8s-nodeport", "k8s-loadbalancer"];

#[derive(Debug, Clone, Deserialize)]
pub struct Options {
    pub target: String,
    pub namespace: String,
    pub registry: String,
    pub tag: String,
}

#[derive(Debug, Serialize)]
pub struct File {
    pub path: String,
    pub text: String,
    /// `new`, `unchanged`, `update` (generated earlier, untouched) or `conflict` (changed by hand).
    pub status: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub current: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct Generation {
    pub target: String,
    pub dir: String,
    pub files: Vec<File>,
    /// Generated files still on disk that this generation no longer produces.
    pub orphans: Vec<String>,
    pub unknowns: Vec<String>,
    pub prerequisites: Vec<String>,
    /// (element, reason) for elements of the view that produce no configuration.
    pub skipped: Vec<(String, String)>,
    pub findings: Vec<Lint>,
}

// ------------------------------------------------------------------ model

pub(crate) struct Data {
    pub(crate) tech: &'static str,
    pub(crate) image: &'static str,
    pub(crate) tag: &'static str,
    pub(crate) port: u16,
    /// Environment variable of the image that sets the user, with its non-secret value.
    pub(crate) user: Option<(&'static str, &'static str)>,
    pub(crate) password: &'static str,
    pub(crate) path: &'static str,
    pub(crate) health: &'static [&'static str],
}

const DATA: &[Data] = &[
    Data { tech: "postgresql", image: "postgres", tag: "17", port: 5432, user: None, password: "POSTGRES_PASSWORD", path: "/var/lib/postgresql/data", health: &["CMD-SHELL", "pg_isready -U postgres"] },
    Data { tech: "mongodb", image: "mongo", tag: "8.0", port: 27017, user: Some(("MONGO_INITDB_ROOT_USERNAME", "admin")), password: "MONGO_INITDB_ROOT_PASSWORD", path: "/data/db", health: &["CMD", "mongosh", "--quiet", "--eval", "db.runCommand({ping:1}).ok"] },
    Data { tech: "rabbitmq", image: "rabbitmq", tag: "4.1", port: 5672, user: Some(("RABBITMQ_DEFAULT_USER", "app")), password: "RABBITMQ_DEFAULT_PASS", path: "/var/lib/rabbitmq", health: &["CMD", "rabbitmq-diagnostics", "-q", "ping"] },
    Data { tech: "redis", image: "redis", tag: "8", port: 6379, user: None, password: "REDIS_PASSWORD", path: "/data", health: &["CMD-SHELL", "redis-cli -a \"$$REDIS_PASSWORD\" --no-auth-warning ping | grep PONG"] },
];

fn data_of(component: &str) -> Option<&'static Data> {
    let tech = match component {
        "postgresql" | "postgresql-primary" => "postgresql",
        "mongodb" | "mongodb-replica-set" => "mongodb",
        "rabbitmq" | "rabbitmq-cluster" => "rabbitmq",
        "redis" => "redis",
        _ => return None,
    };
    DATA.iter().find(|d| d.tech == tech)
}

pub(crate) enum Role {
    App,
    Data(&'static Data),
}

pub(crate) struct Node {
    pub(crate) id: String,
    pub(crate) name: String,
    pub(crate) slug: String,
    pub(crate) role: Role,
    pub(crate) component: String,
    pub(crate) workload_kind: Option<String>,
    pub(crate) service_type: Option<String>,
    pub(crate) props: serde_json::Map<String, J>,
    pub(crate) replicas: Option<u64>,
    pub(crate) exposure: Option<String>,
}

impl Node {
    pub(crate) fn text(&self, key: &str) -> Option<String> {
        self.props.get(key).and_then(J::as_str).map(str::trim).filter(|s| !s.is_empty()).map(String::from)
    }
    fn explicit_image(&self) -> Option<String> {
        self.text("image")
    }
    fn resolved_workload_kind(&self) -> &str {
        if let Some(k) = self.workload_kind.as_deref() {
            return k;
        }
        if self.component == "batch-application" {
            if self.text("schedule").is_some() { "CronJob" } else { "Job" }
        } else {
            "Deployment"
        }
    }
    fn is_batch(&self) -> bool {
        matches!(self.resolved_workload_kind(), "Job" | "CronJob")
    }
    fn port(&self) -> Option<u16> {
        self.props.get("port").and_then(J::as_u64).and_then(|p| u16::try_from(p).ok()).filter(|p| *p > 0)
            .or(match self.role { Role::Data(d) => Some(d.port), Role::App => None })
    }
    fn env(&self) -> String {
        self.slug.to_ascii_uppercase().replace('-', "_")
    }
    fn exposed(&self) -> bool {
        matches!(self.exposure.as_deref(), Some("public" | "partner"))
    }
    /// camelCase key for Helm values.
    fn key(&self) -> String {
        let mut out = String::new();
        let mut upper = false;
        for c in self.slug.chars() {
            if c == '-' {
                upper = true;
            } else if upper {
                out.extend(c.to_uppercase());
                upper = false;
            } else {
                out.push(c);
            }
        }
        if out.starts_with(|c: char| c.is_ascii_digit()) { format!("w{out}") } else { out }
    }
}

/// DNS-1123 label, at most 50 characters.
pub fn slug(s: &str) -> String {
    let mut out = String::new();
    for c in s.to_ascii_lowercase().chars() {
        if c.is_ascii_alphanumeric() {
            out.push(c);
        } else if !out.ends_with('-') {
            out.push('-');
        }
    }
    let out: String = out.trim_matches('-').chars().take(50).collect();
    let out = out.trim_end_matches('-').to_string();
    if out.is_empty() || out.starts_with(|c: char| c.is_ascii_digit()) { format!("x-{out}").trim_end_matches('-').to_string() } else { out }
}

/// Palette component of a node; the technology stands in when the node has none.
fn component_of(node: &J) -> Option<(String, bool)> {
    if let Some(c) = node["component"].as_str() {
        return Some((c.to_string(), false));
    }
    let tech = node["technology"].as_str()?.to_ascii_lowercase();
    let c = if tech.contains("postgres") {
        "postgresql"
    } else if tech.contains("mongo") {
        "mongodb"
    } else if tech.contains("rabbitmq") {
        "rabbitmq"
    } else if tech.contains("redis") {
        "redis"
    } else if tech.contains("node") {
        "nodejs-api"
    } else if ["java", "spring", "php"].iter().any(|t| tech.contains(t)) {
        "microservice"
    } else {
        return None;
    };
    Some((c.to_string(), true))
}

pub(crate) struct Model {
    pub(crate) id: String,
    pub(crate) title: String,
    pub(crate) revision: String,
    pub(crate) part_of: String,
    pub(crate) nodes: Vec<Node>,
    /// (source index, target index, kind)
    pub(crate) links: Vec<(usize, usize, String)>,
    pub(crate) unknowns: Vec<String>,
    pub(crate) skipped: Vec<(String, String)>,
}

fn workload_kind_of(component: &str) -> Option<&'static str> {
    match component {
        "k8s-deployment" => Some("Deployment"),
        "k8s-statefulset" => Some("StatefulSet"),
        "k8s-job" => Some("Job"),
        "k8s-cronjob" => Some("CronJob"),
        _ => None,
    }
}

fn service_type_of(component: &str, props: &serde_json::Map<String, J>) -> Option<String> {
    if let Some(t) = props.get("type").and_then(J::as_str) {
        return Some(t.to_string());
    }
    match component {
        "k8s-clusterip" => Some("ClusterIP".into()),
        "k8s-nodeport" => Some("NodePort".into()),
        "k8s-loadbalancer" => Some("LoadBalancer".into()),
        "k8s-service" => Some("ClusterIP".into()),
        _ => None,
    }
}

pub(crate) fn model(id: &str, meta: &J) -> Result<Model, String> {
    let mut m = Model {
        id: id.into(),
        title: meta["title"].as_str().unwrap_or(id).into(),
        revision: doc::revision(&meta.to_string()),
        part_of: slug(id),
        nodes: vec![],
        links: vec![],
        unknowns: vec![],
        skipped: vec![],
    };
    let raw_nodes = meta["nodes"].as_array().ok_or("architettura senza nodi")?;
    let raw_rels = meta["relationships"].as_array();

    // Index raw nodes by id + component so SPEC §16.2 can bind Application <-> Kubernetes Workload <-> Service
    // into one logical workload without duplicating Deployments or dropping workload properties.
    let mut raw_by_id: HashMap<&str, (&J, Option<String>)> = HashMap::new();
    for n in raw_nodes {
        let nid = n["id"].as_str().unwrap_or_default();
        raw_by_id.insert(nid, (n, component_of(n).map(|(c, _)| c)));
    }
    let mut app_to_workload: HashMap<&str, &str> = HashMap::new();
    let mut workload_bound: HashSet<&str> = HashSet::new();
    let mut service_to_target: HashMap<&str, &str> = HashMap::new();
    for r in raw_rels.into_iter().flatten() {
        let src = r["source"].as_str().unwrap_or("");
        let dst = r["target"].as_str().unwrap_or("");
        let sc = raw_by_id.get(src).and_then(|(_, c)| c.as_deref());
        let dc = raw_by_id.get(dst).and_then(|(_, c)| c.as_deref());
        match (sc, dc) {
            (Some(a), Some(w)) if APPS.contains(&a) && K8S_WORKLOADS.contains(&w) && !workload_bound.contains(dst) && !app_to_workload.contains_key(src) => {
                app_to_workload.insert(src, dst);
                workload_bound.insert(dst);
            }
            (Some(w), Some(a)) if K8S_WORKLOADS.contains(&w) && APPS.contains(&a) && !workload_bound.contains(src) && !app_to_workload.contains_key(dst) => {
                app_to_workload.insert(dst, src);
                workload_bound.insert(src);
            }
            (Some(sv), Some(t)) if K8S_SERVICES.contains(&sv) && (APPS.contains(&t) || K8S_WORKLOADS.contains(&t)) => {
                service_to_target.entry(src).or_insert(dst);
            }
            (Some(t), Some(sv)) if (APPS.contains(&t) || K8S_WORKLOADS.contains(&t)) && K8S_SERVICES.contains(&sv) => {
                service_to_target.entry(dst).or_insert(src);
            }
            _ => {}
        }
    }

    let mut slugs = BTreeSet::new();
    let mut alias_to_idx: HashMap<String, usize> = HashMap::new();

    for n in raw_nodes {
        let id = n["id"].as_str().unwrap_or_default().to_string();
        let name = n["name"].as_str().unwrap_or(&id).to_string();
        if workload_bound.contains(id.as_str()) || service_to_target.contains_key(id.as_str()) {
            // Merged into its associated application/workload node below.
            continue;
        }
        let Some((component, guessed)) = component_of(n) else {
            m.skipped.push((name, "nessun componente della palette né tecnologia riconosciuta".into()));
            continue;
        };
        let (role, mut workload_kind) = if APPS.contains(&component.as_str()) {
            (Role::App, None)
        } else if let Some(wk) = workload_kind_of(&component) {
            (Role::App, Some(wk.to_string()))
        } else if let Some(d) = data_of(&component) {
            (Role::Data(d), None)
        } else {
            m.skipped.push((name, format!("componente {component}: nessuna configurazione generata in questa versione")));
            continue;
        };
        if guessed {
            m.unknowns.push(format!("{name}: componente non indicato, dedotto dalla tecnologia ({component})"));
        }

        let mut props = n["properties"].as_object().cloned().unwrap_or_default();
        let mut replicas = n["facts"]["replicas"]
            .as_u64()
            .or_else(|| props.get("replicas").and_then(J::as_u64));
        let exposure = n["facts"]["exposure"].as_str().map(String::from);

        // Merge associated Kubernetes Workload properties into this Application node (§16.2).
        let bound_wl_id = app_to_workload.get(id.as_str()).copied();
        if let Some(wl_id) = bound_wl_id {
            if let Some((wl_node, Some(wl_comp))) = raw_by_id.get(wl_id) {
                let wl_name = wl_node["name"].as_str().unwrap_or(wl_id);
                if let Some(wk) = workload_kind_of(wl_comp) {
                    workload_kind = Some(wk.to_string());
                }
                let wl_props = wl_node["properties"].as_object();
                let wl_replicas = wl_node["facts"]["replicas"]
                    .as_u64()
                    .or_else(|| wl_props.and_then(|p| p.get("replicas")).and_then(J::as_u64));
                if let Some(wr) = wl_replicas {
                    if let Some(ar) = replicas {
                        if ar != wr {
                            m.unknowns.push(format!(
                                "Conflitto proprietà tra applicazione '{name}' (replicas={ar}) e workload '{wl_name}' (replicas={wr}): usato il valore del workload ({wr})"
                            ));
                        }
                    }
                    replicas = Some(wr);
                }
                if let Some(w_img) = wl_props.and_then(|p| p.get("image")).and_then(J::as_str).map(str::trim).filter(|s| !s.is_empty()) {
                    if let Some(a_img) = props.get("image").and_then(J::as_str).map(str::trim).filter(|s| !s.is_empty()) {
                        if a_img != w_img {
                            m.unknowns.push(format!(
                                "Conflitto immagine tra applicazione '{name}' ({a_img}) e workload '{wl_name}' ({w_img}): usata l'immagine del workload ({w_img})"
                            ));
                        }
                    }
                    props.insert("image".into(), J::String(w_img.to_string()));
                }
                if let Some(wp) = wl_props {
                    for (k, v) in wp {
                        props.entry(k.clone()).or_insert_with(|| v.clone());
                    }
                }
            }
        }

        // Merge any bound Kubernetes Service node (port & service type).
        let mut service_type = None;
        for (&svc_id, &target_id) in &service_to_target {
            if target_id == id.as_str() || bound_wl_id == Some(target_id) {
                if let Some((svc_node, Some(svc_comp))) = raw_by_id.get(svc_id) {
                    let sp = svc_node["properties"].as_object().cloned().unwrap_or_default();
                    service_type = service_type_of(svc_comp, &sp);
                    if !props.contains_key("port") {
                        if let Some(p) = sp.get("port") {
                            props.insert("port".into(), p.clone());
                        }
                    }
                }
            }
        }

        let mut s = slug(&id);
        while !slugs.insert(s.clone()) {
            s = format!("{s}-x");
        }
        let idx = m.nodes.len();
        alias_to_idx.insert(id.clone(), idx);
        if let Some(wl_id) = bound_wl_id {
            alias_to_idx.insert(wl_id.to_string(), idx);
        }
        m.nodes.push(Node {
            id,
            name,
            slug: s,
            role,
            component,
            workload_kind,
            service_type,
            props,
            replicas,
            exposure,
        });
    }
    let mut seen_links = HashSet::new();
    for r in raw_rels.into_iter().flatten() {
        let kind = r["kind"].as_str().unwrap_or("dependency").to_string();
        if NOT_PROPAGATING.contains(&kind.as_str()) {
            continue;
        }
        let src = r["source"].as_str().unwrap_or("");
        let dst = r["target"].as_str().unwrap_or("");
        if let (Some(&s), Some(&t)) = (alias_to_idx.get(src), alias_to_idx.get(dst)) {
            if s != t && matches!(m.nodes[s].role, Role::App) && seen_links.insert((s, t, kind.clone())) {
                m.links.push((s, t, kind));
            }
        }
    }
    if m.nodes.iter().all(|n| !matches!(n.role, Role::App)) && m.nodes.iter().all(|n| !matches!(n.role, Role::Data(_))) {
        return Err("nessun elemento generabile: aggiungi applicazioni (Node.js, Java, …), workload Kubernetes o database (PostgreSQL, MongoDB, RabbitMQ, Redis) dalla palette".into());
    }
    Ok(m)
}

fn check_options(o: &Options) -> Result<(), String> {
    if !TARGETS.contains(&o.target.as_str()) {
        return Err(format!("destinazione non valida: {}", o.target));
    }
    if slug(&o.namespace) != o.namespace || o.namespace.len() > 50 {
        return Err("namespace non valido: lettere minuscole, cifre e trattini".into());
    }
    let ok = |s: &str, extra: &str| !s.is_empty() && s.len() <= 120 && s.chars().all(|c| c.is_ascii_alphanumeric() || extra.contains(c));
    if !ok(&o.registry, ".-/:_") || o.registry.starts_with(['/', '-', '.']) {
        return Err("registro non valido (es. registry.example.com/team)".into());
    }
    if !ok(&o.tag, ".-_") || o.tag.len() > 64 || o.tag == "latest" {
        return Err("tag dell'immagine non valido (una versione, non latest)".into());
    }
    Ok(())
}

// ------------------------------------------------------------------ YAML helpers

fn s(v: impl Into<String>) -> Y {
    Y::String(v.into())
}
fn n(v: u64) -> Y {
    Y::Number(v.into())
}
fn map<const N: usize>(pairs: [(&str, Y); N]) -> Y {
    let mut m = Mapping::new();
    for (k, v) in pairs {
        m.insert(s(k), v);
    }
    Y::Mapping(m)
}
fn seq(v: Vec<Y>) -> Y {
    Y::Sequence(v)
}
fn yaml(v: &Y) -> String {
    serde_norway::to_string(v).unwrap_or_default()
}
fn docs(values: &[Y]) -> String {
    values.iter().map(yaml).collect::<Vec<_>>().join("---\n")
}

fn with_header(path: &str, body: String, m: &Model) -> String {
    let hash = doc::revision(&body);
    if path.ends_with(".md") {
        format!("<!-- Generato da Stratum dall'architettura {}. {HASH_MARK}{hash} -->\n{body}", m.id)
    } else {
        format!("# Generato da Stratum dall'architettura {}: rigenerando, le modifiche manuali sono segnalate come conflitto.\n# {HASH_MARK}{hash}\n{body}", m.id)
    }
}

/// Whether a file on disk is a Stratum generation nobody edited since.
pub(crate) fn is_untouched(text: &str) -> Option<bool> {
    untouched(text)
}

fn untouched(text: &str) -> Option<bool> {
    let mut lines = text.splitn(3, '\n');
    let first = lines.next()?;
    let (hash, body) = if let Some(rest) = first.strip_prefix("<!--") {
        let hash = rest.split(HASH_MARK).nth(1)?.trim().trim_end_matches("-->").trim();
        (hash.to_string(), text.split_once('\n').map(|(_, b)| b).unwrap_or(""))
    } else {
        let second = lines.next()?;
        let hash = second.strip_prefix("# ")?.strip_prefix(HASH_MARK)?.trim();
        (hash.to_string(), lines.next().unwrap_or(""))
    };
    if !first.contains("Generato da Stratum") {
        return None;
    }
    Some(doc::revision(body) == hash)
}

// ------------------------------------------------------------------ Kubernetes

struct Out {
    files: Vec<(String, String)>,
    unknowns: Vec<String>,
    prerequisites: Vec<String>,
}

fn labels(m: &Model, w: &Node, helm: bool) -> Y {
    map([
        ("app.kubernetes.io/name", s(&w.slug)),
        ("app.kubernetes.io/part-of", s(&m.part_of)),
        ("app.kubernetes.io/managed-by", s(if helm { "__MANAGED__" } else { "stratum" })),
    ])
}
fn selector(m: &Model, w: &Node) -> Y {
    map([("app.kubernetes.io/name", s(&w.slug)), ("app.kubernetes.io/part-of", s(&m.part_of))])
}
fn metadata(m: &Model, w: &Node, name: &str, ns: Option<&str>, helm: bool) -> Y {
    let mut md = map([("name", s(name))]);
    if let (Some(ns), Y::Mapping(mm)) = (ns, &mut md) {
        mm.insert(s("namespace"), s(ns));
    }
    if let Y::Mapping(mm) = &mut md {
        mm.insert(s("labels"), labels(m, w, helm));
    }
    md
}

/// Environment of an application: one entry per dependency, sorted by name.
fn k8s_env(m: &Model, i: usize, out: &mut Out) -> Vec<Y> {
    let mut env: Vec<(String, Y)> = vec![];
    for (_, t, kind) in m.links.iter().filter(|(s, _, _)| *s == i) {
        let t = &m.nodes[*t];
        let p = t.env();
        match t.role {
            Role::Data(d) => {
                let host = t.text("host").unwrap_or_else(|| {
                    out.unknowns.push(format!("{}: host non dichiarato, usato il nome {} (il database non è generato su Kubernetes)", t.name, t.slug));
                    t.slug.clone()
                });
                let secret = format!("{}-credentials", t.slug);
                let key_ref = |key: &str| map([("secretKeyRef", map([("name", s(&secret)), ("key", s(key))]))]);
                env.push((format!("{p}_HOST"), s(host)));
                env.push((format!("{p}_PORT"), s(t.port().unwrap_or(d.port).to_string())));
                env.push((format!("{p}_PASSWORD"), key_ref("password")));
                let mut keys = "password";
                if d.user.is_some() {
                    env.push((format!("{p}_USERNAME"), key_ref("username")));
                    keys = "username e password";
                }
                let pre = format!("Secret {secret} con le chiavi {keys} nel namespace, creato fuori da Stratum (es. kubectl create secret generic {secret} --from-file=password=./password.txt, o External Secrets)");
                if !out.prerequisites.contains(&pre) {
                    out.prerequisites.push(pre);
                }
            }
            Role::App => match t.port() {
                Some(port) => env.push((format!("{p}_URL"), s(format!("http://{}:{port}", t.slug)))),
                None => out.unknowns.push(format!("{} → {}: relazione {kind} senza porta del destinatario, nessuna variabile generata", m.nodes[i].name, t.name)),
            },
        }
    }
    env.sort_by(|a, b| a.0.cmp(&b.0));
    env.dedup_by(|a, b| a.0 == b.0);
    env.into_iter()
        .map(|(k, v)| match v {
            Y::String(_) => map([("name", s(k)), ("value", v)]),
            other => map([("name", s(k)), ("valueFrom", other)]),
        })
        .collect()
}

fn resources(helm: bool, w: &Node) -> Y {
    if helm {
        return s(format!("__RES_{}__", w.key()));
    }
    default_resources()
}
fn default_resources() -> Y {
    map([("requests", map([("cpu", s("100m")), ("memory", s("128Mi"))])), ("limits", map([("memory", s("256Mi"))]))])
}

/// Manifests of one application. `helm` puts value tokens where the chart reads its values.
fn workload(m: &Model, i: usize, o: &Options, helm: bool, out: &mut Out) -> Vec<Y> {
    let w = &m.nodes[i];
    let ns = (!helm).then_some(o.namespace.as_str());
    let port = w.port();
    let health = w.text("health_endpoint");
    let image = if helm {
        if w.explicit_image().is_some() {
            s(format!("__FULLIMAGE_{}__", w.key()))
        } else {
            s(format!("__IMAGE_{}__", w.key()))
        }
    } else if let Some(explicit) = w.explicit_image() {
        s(explicit)
    } else {
        s(format!("{}/{}:{}", o.registry, w.slug, o.tag))
    };
    let mut container = Mapping::new();
    container.insert(s("name"), s(&w.slug));
    container.insert(s("image"), image);
    if let Some(p) = port {
        container.insert(s("ports"), seq(vec![map([("name", s("http")), ("containerPort", n(p.into()))])]));
    }
    let env = k8s_env(m, i, out);
    if !env.is_empty() {
        container.insert(s("env"), seq(env));
    }
    container.insert(s("resources"), resources(helm, w));
    let batch = w.is_batch();
    if !batch {
        match (port, &health) {
            (Some(_), Some(path)) => {
                let probe = || map([("httpGet", map([("path", s(path)), ("port", s("http"))])), ("periodSeconds", n(10))]);
                container.insert(s("readinessProbe"), probe());
                container.insert(s("livenessProbe"), probe());
            }
            (Some(_), None) => {
                out.unknowns.push(format!("{}: endpoint di health non dichiarato, probe TCP sulla porta", w.name));
                let probe = || map([("tcpSocket", map([("port", s("http"))])), ("periodSeconds", n(10))]);
                container.insert(s("readinessProbe"), probe());
                container.insert(s("livenessProbe"), probe());
            }
            (None, _) if w.component != "nodejs-worker" => out.unknowns.push(format!("{}: porta non dichiarata, nessun Service né probe", w.name)),
            _ => out.unknowns.push(format!("{}: worker senza porta, nessuna probe (aggiungi un endpoint di health se il processo ne espone uno)", w.name)),
        }
    }
    container.insert(s("securityContext"), map([
        ("allowPrivilegeEscalation", Y::Bool(false)),
        ("readOnlyRootFilesystem", Y::Bool(true)),
        ("runAsNonRoot", Y::Bool(true)),
        ("capabilities", map([("drop", seq(vec![s("ALL")]))])),
    ]));
    container.insert(s("volumeMounts"), seq(vec![map([("name", s("tmp")), ("mountPath", s("/tmp"))])]));
    let pod = map([
        ("securityContext", map([("runAsNonRoot", Y::Bool(true)), ("seccompProfile", map([("type", s("RuntimeDefault"))]))])),
        ("containers", seq(vec![Y::Mapping(container)])),
        ("volumes", seq(vec![map([("name", s("tmp")), ("emptyDir", map([]))])])),
    ]);
    let template = |pod: Y| map([("metadata", map([("labels", labels(m, w, helm))])), ("spec", pod)]);
    let mut out_docs = vec![];
    if batch {
        let mut pod = pod;
        if let Y::Mapping(pm) = &mut pod {
            pm.insert(s("restartPolicy"), s("OnFailure"));
        }
        match w.text("schedule") {
            Some(schedule) => out_docs.push(map([
                ("apiVersion", s("batch/v1")),
                ("kind", s("CronJob")),
                ("metadata", metadata(m, w, &w.slug, ns, helm)),
                ("spec", map([("schedule", s(schedule)), ("concurrencyPolicy", s("Forbid")), ("jobTemplate", map([("spec", map([("backoffLimit", n(2)), ("template", template(pod))]))]))])),
            ])),
            None => {
                out.unknowns.push(format!("{}: schedule non dichiarato, generato un Job da eseguire a mano", w.name));
                out_docs.push(map([
                    ("apiVersion", s("batch/v1")),
                    ("kind", s("Job")),
                    ("metadata", metadata(m, w, &w.slug, ns, helm)),
                    ("spec", map([("backoffLimit", n(2)), ("template", template(pod))])),
                ]));
            }
        }
        return out_docs;
    }
    let replicas = w.replicas.unwrap_or_else(|| {
        out.unknowns.push(format!("{}: repliche non dichiarate, usate 2", w.name));
        2
    });
    let wl_kind = w.resolved_workload_kind();
    if wl_kind == "StatefulSet" {
        out_docs.push(map([
            ("apiVersion", s("apps/v1")),
            ("kind", s("StatefulSet")),
            ("metadata", metadata(m, w, &w.slug, ns, helm)),
            ("spec", map([
                ("serviceName", s(&w.slug)),
                ("replicas", if helm { s(format!("__REPLICAS_{}__", w.key())) } else { n(replicas) }),
                ("selector", map([("matchLabels", selector(m, w))])),
                ("template", template(pod)),
            ])),
        ]));
    } else {
        out_docs.push(map([
            ("apiVersion", s("apps/v1")),
            ("kind", s("Deployment")),
            ("metadata", metadata(m, w, &w.slug, ns, helm)),
            ("spec", map([
                ("replicas", if helm { s(format!("__REPLICAS_{}__", w.key())) } else { n(replicas) }),
                ("selector", map([("matchLabels", selector(m, w))])),
                ("template", template(pod)),
            ])),
        ]));
    }
    let Some(port) = port else { return out_docs };
    let mut svc_spec = Mapping::new();
    if let Some(st) = w.service_type.as_deref() {
        if st != "ClusterIP" {
            svc_spec.insert(s("type"), s(st));
        }
    }
    svc_spec.insert(s("selector"), selector(m, w));
    svc_spec.insert(s("ports"), seq(vec![map([("name", s("http")), ("port", n(port.into())), ("targetPort", s("http"))])]));
    out_docs.push(map([
        ("apiVersion", s("v1")),
        ("kind", s("Service")),
        ("metadata", metadata(m, w, &w.slug, ns, helm)),
        ("spec", Y::Mapping(svc_spec)),
    ]));
    if replicas >= 2 {
        out_docs.push(map([
            ("apiVersion", s("policy/v1")),
            ("kind", s("PodDisruptionBudget")),
            ("metadata", metadata(m, w, &w.slug, ns, helm)),
            ("spec", map([("minAvailable", n(1)), ("selector", map([("matchLabels", selector(m, w))]))])),
        ]));
    }
    // Ingress allowed only from the applications that use this one, and from the ingress controller.
    let mut from: Vec<Y> = m
        .links
        .iter()
        .filter(|(src, t, _)| *t == i && *src != i)
        .map(|(src, _, _)| m.nodes[*src].slug.clone())
        .collect::<BTreeSet<_>>()
        .into_iter()
        .map(|c| map([("podSelector", map([("matchLabels", map([("app.kubernetes.io/name", s(c))]))]))]))
        .collect();
    if w.exposed() {
        from.push(map([("namespaceSelector", map([("matchLabels", map([("kubernetes.io/metadata.name", s("ingress-nginx"))]))]))]));
        out.unknowns.push(format!("{}: esposto, ipotizzati controller ingress-nginx (namespace ingress-nginx), host {}.example.invalid e Secret TLS {}-tls", w.name, w.slug, w.slug));
        out.prerequisites.push(format!("Secret TLS {}-tls per l'host dell'Ingress (es. da cert-manager)", w.slug));
        let host = if helm { s(format!("__HOST_{}__", w.key())) } else { s(format!("{}.example.invalid", w.slug)) };
        out_docs.push(map([
            ("apiVersion", s("networking.k8s.io/v1")),
            ("kind", s("Ingress")),
            ("metadata", metadata(m, w, &w.slug, ns, helm)),
            ("spec", map([
                ("ingressClassName", if helm { s("__CLASS__") } else { s("nginx") }),
                ("tls", seq(vec![map([("hosts", seq(vec![host.clone()])), ("secretName", s(format!("{}-tls", w.slug)))])])),
                ("rules", seq(vec![map([("host", host), ("http", map([("paths", seq(vec![map([
                    ("path", s("/")),
                    ("pathType", s("Prefix")),
                    ("backend", map([("service", map([("name", s(&w.slug)), ("port", map([("name", s("http"))]))]))])),
                ])]))]))])])),
            ])),
        ]));
    }
    let mut ingress = Mapping::new();
    if !from.is_empty() {
        ingress.insert(s("from"), seq(from));
    }
    ingress.insert(s("ports"), seq(vec![map([("port", s("http"))])]));
    let has_sources = ingress.contains_key(s("from"));
    out_docs.push(map([
        ("apiVersion", s("networking.k8s.io/v1")),
        ("kind", s("NetworkPolicy")),
        ("metadata", metadata(m, w, &format!("{}-ingress", w.slug), ns, helm)),
        ("spec", map([
            ("podSelector", map([("matchLabels", selector(m, w))])),
            ("policyTypes", seq(vec![s("Ingress")])),
            ("ingress", seq(if has_sources { vec![Y::Mapping(ingress)] } else { vec![] })),
        ])),
    ]));
    out_docs
}

fn default_deny(m: &Model, ns: Option<&str>) -> Y {
    let mut md = map([("name", s("default-deny-ingress"))]);
    if let (Some(ns), Y::Mapping(mm)) = (ns, &mut md) {
        mm.insert(s("namespace"), s(ns));
        mm.insert(s("labels"), map([("app.kubernetes.io/part-of", s(&m.part_of))]));
    }
    map([("apiVersion", s("networking.k8s.io/v1")), ("kind", s("NetworkPolicy")), ("metadata", md), ("spec", map([("podSelector", map([])), ("policyTypes", seq(vec![s("Ingress")]))]))])
}

fn kubernetes(m: &Model, o: &Options, out: &mut Out) {
    let ns = Y::Mapping({
        let mut mm = Mapping::new();
        mm.insert(s("apiVersion"), s("v1"));
        mm.insert(s("kind"), s("Namespace"));
        mm.insert(s("metadata"), map([("name", s(&o.namespace)), ("labels", map([("app.kubernetes.io/part-of", s(&m.part_of))]))]));
        mm
    });
    out.files.push(("00-namespace.yaml".into(), docs(&[ns, default_deny(m, Some(&o.namespace))])));
    for (i, w) in m.nodes.iter().enumerate() {
        if matches!(w.role, Role::App) {
            let d = workload(m, i, o, false, out);
            out.files.push((format!("{}.yaml", w.slug), docs(&d)));
        }
    }
    data_outside(m, out, "Kubernetes");
    out.unknowns.push("Risorse iniziali di ogni container: requests 100m CPU / 128Mi, limite 256Mi; da dimensionare con le metriche reali".into());
    out.unknowns.push(format!("Immagini: registro {} e tag {} indicati alla generazione", o.registry, o.tag));
}

fn data_outside(m: &Model, out: &mut Out, platform: &str) {
    for d in m.nodes.iter().filter(|n| matches!(n.role, Role::Data(_))) {
        out.unknowns.push(format!("{}: database non generato su {platform}; usa un servizio gestito o un operator (es. CloudNativePG, MongoDB Community Operator, RabbitMQ Cluster Operator)", d.name));
    }
}

// ------------------------------------------------------------------ Helm

/// Replaces value tokens with template expressions. Block tokens become `toYaml | nindent`.
fn helmify(text: &str, keys: &[String]) -> String {
    let mut out = String::new();
    for line in text.lines() {
        let indent = line.len() - line.trim_start().len();
        if let Some(key) = keys.iter().find(|k| line.trim_end().ends_with(&format!("__RES_{k}__"))) {
            let head = line.trim_end().trim_end_matches(&format!("__RES_{key}__")).trim_end();
            out.push_str(&format!("{head}\n{{{{- toYaml .Values.workloads.{key}.resources | nindent {} }}}}\n", indent + 2));
            continue;
        }
        let mut l = line.to_string();
        for k in keys {
            l = l
                .replace(&format!("__FULLIMAGE_{k}__"), &format!("\"{{{{ .Values.workloads.{k}.image.full }}}}\""))
                .replace(&format!("__IMAGE_{k}__"), &format!("\"{{{{ .Values.image.registry }}}}/{{{{ .Values.workloads.{k}.image.repository }}}}:{{{{ .Values.workloads.{k}.image.tag }}}}\""))
                .replace(&format!("__REPLICAS_{k}__"), &format!("{{{{ .Values.workloads.{k}.replicas }}}}"))
                .replace(&format!("__HOST_{k}__"), &format!("\"{{{{ .Values.ingress.hosts.{k} }}}}\""));
        }
        l = l.replace("__MANAGED__", "\"{{ .Release.Service }}\"").replace("__CLASS__", "\"{{ .Values.ingress.className }}\"");
        out.push_str(&l);
        out.push('\n');
    }
    out
}

fn helm_chart(m: &Model, o: &Options, out: &mut Out) {
    let chart = slug(&m.part_of);
    let apps: Vec<usize> = (0..m.nodes.len()).filter(|&i| matches!(m.nodes[i].role, Role::App)).collect();
    let keys: Vec<String> = apps.iter().map(|&i| m.nodes[i].key()).collect();
    out.files.push((format!("{chart}/Chart.yaml"), yaml(&map([
        ("apiVersion", s("v2")),
        ("name", s(&chart)),
        ("description", s(format!("Generato da Stratum dall'architettura {}", m.title))),
        ("type", s("application")),
        ("version", s("0.1.0")),
        ("appVersion", s(&o.tag)),
    ]))));
    let mut workloads = Mapping::new();
    let mut hosts = Mapping::new();
    for &i in &apps {
        let w = &m.nodes[i];
        let mut v = Mapping::new();
        if let Some(explicit) = w.explicit_image() {
            v.insert(s("image"), map([("full", s(explicit))]));
        } else {
            v.insert(s("image"), map([("repository", s(&w.slug)), ("tag", s(&o.tag))]));
        }
        if !w.is_batch() {
            v.insert(s("replicas"), n(w.replicas.unwrap_or(2)));
        }
        v.insert(s("resources"), default_resources());
        workloads.insert(s(w.key()), Y::Mapping(v));
        if w.exposed() && w.port().is_some() {
            hosts.insert(s(w.key()), s(format!("{}.example.invalid", w.slug)));
        }
    }
    let mut values = Mapping::new();
    values.insert(s("image"), map([("registry", s(&o.registry))]));
    values.insert(s("workloads"), Y::Mapping(workloads));
    if !hosts.is_empty() {
        values.insert(s("ingress"), map([("className", s("nginx")), ("hosts", Y::Mapping(hosts))]));
    }
    out.files.push((format!("{chart}/values.yaml"), yaml(&Y::Mapping(values))));
    out.files.push((format!("{chart}/templates/networkpolicy.yaml"), yaml(&default_deny(m, None))));
    for (&i, _) in apps.iter().zip(&keys) {
        let d = workload(m, i, o, true, out);
        out.files.push((format!("{chart}/templates/{}.yaml", m.nodes[i].slug), helmify(&docs(&d), &keys)));
    }
    data_outside(m, out, "Kubernetes");
    out.unknowns.push("Risorse iniziali in values.yaml: requests 100m CPU / 128Mi, limite 256Mi; da dimensionare".into());
    out.unknowns.push(format!("Immagini: registro {} e tag {} indicati alla generazione (values.yaml)", o.registry, o.tag));
}

// ------------------------------------------------------------------ Compose

fn var(name: &str) -> String {
    format!("${{{name}:?imposta {name} nel file .env accanto al compose}}")
}

fn compose(m: &Model, o: &Options, out: &mut Out) {
    let mut services = Mapping::new();
    let mut volumes = Mapping::new();
    for (i, w) in m.nodes.iter().enumerate() {
        let mut svc = Mapping::new();
        match w.role {
            Role::Data(d) => {
                let tag = w.text("version").filter(|v| v.len() <= 30 && v.chars().all(|c| c.is_ascii_alphanumeric() || ".-".contains(c))).unwrap_or_else(|| {
                    out.unknowns.push(format!("{}: versione non dichiarata, usata l'immagine {}:{}", w.name, d.image, d.tag));
                    d.tag.into()
                });
                let path = if d.tech == "postgresql" && tag.split('.').next().and_then(|v| v.parse::<u32>().ok()).is_some_and(|v| v >= 18) { "/var/lib/postgresql" } else { d.path };
                svc.insert(s("image"), s(format!("{}:{tag}", d.image)));
                svc.insert(s("restart"), s("unless-stopped"));
                let pass = format!("{}_PASSWORD", w.env());
                let mut env = Mapping::new();
                if let Some((k, v)) = d.user {
                    env.insert(s(k), s(v));
                }
                env.insert(s(d.password), s(var(&pass)));
                svc.insert(s("environment"), Y::Mapping(env));
                if d.tech == "redis" {
                    svc.insert(s("command"), seq(vec![s("sh"), s("-c"), s("exec redis-server --appendonly yes --requirepass \"$$REDIS_PASSWORD\"")]));
                }
                if w.component == "mongodb-replica-set" || w.component == "rabbitmq-cluster" {
                    out.unknowns.push(format!("{}: in Compose è un'istanza singola, non un cluster", w.name));
                }
                svc.insert(s("volumes"), seq(vec![s(format!("{}-data:{path}", w.slug))]));
                svc.insert(s("healthcheck"), map([
                    ("test", seq(d.health.iter().map(|x| s(*x)).collect())),
                    ("interval", s("10s")),
                    ("timeout", s("5s")),
                    ("retries", n(10)),
                ]));
                volumes.insert(s(format!("{}-data", w.slug)), map([]));
                let pre = format!("Variabile {pass} nel file .env (non versionato) accanto a compose.yaml");
                if !out.prerequisites.contains(&pre) {
                    out.prerequisites.push(pre);
                }
            }
            Role::App => {
                svc.insert(s("image"), s(w.explicit_image().unwrap_or_else(|| format!("{}/{}:{}", o.registry, w.slug, o.tag))));
                svc.insert(s("restart"), s(if w.is_batch() { "no" } else { "unless-stopped" }));
                let mut env: Vec<(String, String)> = vec![];
                let mut deps = Mapping::new();
                for (_, t, _) in m.links.iter().filter(|(src, _, _)| *src == i) {
                    let t = &m.nodes[*t];
                    let p = t.env();
                    match t.role {
                        Role::Data(d) => {
                            env.push((format!("{p}_HOST"), t.slug.clone()));
                            env.push((format!("{p}_PORT"), d.port.to_string()));
                            env.push((format!("{p}_PASSWORD"), var(&format!("{p}_PASSWORD"))));
                            if let Some((_, user)) = d.user {
                                env.push((format!("{p}_USERNAME"), user.to_string()));
                            }
                            deps.insert(s(&t.slug), map([("condition", s("service_healthy"))]));
                        }
                        Role::App => {
                            if let Some(port) = t.port() {
                                env.push((format!("{p}_URL"), format!("http://{}:{port}", t.slug)));
                            }
                            deps.insert(s(&t.slug), map([("condition", s("service_started"))]));
                        }
                    }
                }
                env.sort();
                env.dedup_by(|a, b| a.0 == b.0);
                if !env.is_empty() {
                    let mut e = Mapping::new();
                    for (k, v) in env {
                        e.insert(s(k), s(v));
                    }
                    svc.insert(s("environment"), Y::Mapping(e));
                }
                if !deps.is_empty() {
                    svc.insert(s("depends_on"), Y::Mapping(deps));
                }
                if let (true, Some(port)) = (w.exposed(), w.port()) {
                    svc.insert(s("ports"), seq(vec![s(format!("127.0.0.1:{port}:{port}"))]));
                    out.unknowns.push(format!("{}: porta {port} pubblicata solo su 127.0.0.1; cambia l'indirizzo per esporla in rete", w.name));
                }
                svc.insert(s("read_only"), Y::Bool(true));
                svc.insert(s("tmpfs"), seq(vec![s("/tmp")]));
                svc.insert(s("security_opt"), seq(vec![s("no-new-privileges:true")]));
            }
        }
        services.insert(s(&w.slug), Y::Mapping(svc));
    }
    let mut root = Mapping::new();
    root.insert(s("name"), s(&m.part_of));
    root.insert(s("services"), Y::Mapping(services));
    if !volumes.is_empty() {
        root.insert(s("volumes"), Y::Mapping(volumes));
    }
    out.files.push(("compose.yaml".into(), yaml(&Y::Mapping(root))));
    if m.nodes.iter().any(|w| matches!(w.role, Role::App)) {
        out.unknowns.push(format!("Immagini delle applicazioni: registro {} e tag {} indicati alla generazione; nessun healthcheck applicativo (dipende dall'immagine)", o.registry, o.tag));
    }
}

// ------------------------------------------------------------------ README and preview

fn readme(m: &Model, o: &Options, out: &Out, skipped: &[(String, String)]) -> String {
    let list = |items: &[String]| if items.is_empty() { "- nessuno\n".to_string() } else { items.iter().map(|x| format!("- {x}\n")).collect() };
    let check = match o.target.as_str() {
        "kubernetes" => "```bash\nkubectl apply --dry-run=server -f .   # richiede un cluster di prova\nkubeconform -strict -summary *.yaml\n```\n".to_string(),
        "helm" => format!("```bash\nhelm lint {0}\nhelm template {0} {0} -n {1}\n```\n", slug(&m.part_of), o.namespace),
        _ => "```bash\ndocker compose config --quiet   # con il file .env compilato\n```\n".to_string(),
    };
    let skipped: Vec<String> = skipped.iter().map(|(a, b)| format!("{a}: {b}")).collect();
    format!(
        "# {title}: configurazione {target}\n\nGenerata dall'architettura `{id}` (revisione {rev}). Stratum non applica questi file: rivedili, validali e applicali con la tua pipeline.\n\n## Valori ipotizzati o da completare\n\n{unknowns}\n## Prerequisiti\n\n{pre}\n## Elementi non generati\n\n{skipped}\n## Validazione\n\n{check}",
        title = m.title,
        target = o.target,
        id = m.id,
        rev = m.revision,
        unknowns = list(&out.unknowns),
        pre = list(&out.prerequisites),
        skipped = list(&skipped),
    )
}

/// Files the generation would write, without touching the disk.
fn render(id: &str, meta: &J, o: &Options) -> Result<(Model, Out), String> {
    check_options(o)?;
    if !edit::safe_id(id) {
        return Err(format!("id non valido: {id}"));
    }
    let m = model(id, meta)?;
    let mut out = Out { files: vec![], unknowns: m.unknowns.clone(), prerequisites: vec![] };
    match o.target.as_str() {
        "kubernetes" => kubernetes(&m, o, &mut out),
        "helm" => helm_chart(&m, o, &mut out),
        _ => compose(&m, o, &mut out),
    }
    let mut seen = BTreeSet::new();
    out.unknowns.retain(|u| seen.insert(u.clone()));
    let readme = readme(&m, o, &out, &m.skipped);
    out.files.push(("README.md".into(), readme));
    Ok((m, out))
}

pub fn dir_of(id: &str, target: &str) -> String {
    format!("{}/generated/{id}/{target}", infra::ROOT)
}

pub fn preview(root: &Path, id: &str, meta: &J, o: &Options) -> Result<Generation, String> {
    let (m, out) = render(id, meta, o)?;
    let dir = dir_of(id, &o.target);
    let mut files = vec![];
    for (rel, body) in out.files {
        let path = format!("{dir}/{rel}");
        let text = with_header(&path, body, &m);
        let current = infra::resolve(root, &path).ok().and_then(|(_, full)| fs::read_to_string(full).ok());
        let status = match &current {
            None => "new",
            Some(c) if *c == text => "unchanged",
            Some(c) if untouched(c) == Some(true) => "update",
            Some(_) => "conflict",
        };
        let current = if status == "conflict" { current } else { None };
        files.push(File { path, text, status, current });
    }
    let produced: BTreeSet<&str> = files.iter().map(|f| f.path.as_str()).collect();
    let mut orphans = vec![];
    if let Ok(listing) = infra::list(root) {
        for f in listing.files.iter().filter(|f| f.path.starts_with(&format!("{dir}/")) && !produced.contains(f.path.as_str())) {
            if infra::read(root, &f.path).is_ok_and(|t| untouched(&t.text).is_some()) {
                orphans.push(f.path.clone());
            }
        }
    }
    let findings = lint(&o.target, &dir, &m, &files);
    Ok(Generation { target: o.target.clone(), dir, files, orphans, unknowns: out.unknowns, prerequisites: out.prerequisites, skipped: m.skipped, findings })
}

fn lint(target: &str, dir: &str, m: &Model, files: &[File]) -> Vec<Lint> {
    let mut findings = vec![];
    for f in files {
        findings.extend(secrets::scan(&f.path, &f.text));
    }
    match target {
        "kubernetes" => {
            for f in files.iter().filter(|f| f.path.ends_with(".yaml")) {
                findings.extend(k8s::lint(&f.path, &f.text));
            }
        }
        "helm" => {
            let unit = format!("{dir}/{}", slug(&m.part_of));
            let sources: Vec<(String, String)> = files.iter().map(|f| (f.path.clone(), f.text.clone())).collect();
            findings.extend(helm::analyze(&unit, &sources).0);
        }
        _ => {
            for f in files.iter().filter(|f| f.path.ends_with("compose.yaml")) {
                findings.extend(crate::compose::lint(&f.path, &f.text));
            }
        }
    }
    findings
}

/// Writes new and updated files, and the conflicting ones the user named in `overwrite`.
/// Returns the paths written.
pub fn write(root: &Path, id: &str, meta: &J, o: &Options, overwrite: &[String]) -> Result<Vec<String>, String> {
    let g = preview(root, id, meta, o)?;
    if let Some(f) = g.findings.iter().find(|f| f.severity == "critical") {
        return Err(format!("generazione bloccata: {} ({})", f.message, f.file));
    }
    let mut written = vec![];
    for f in g.files {
        let go = match f.status {
            "new" | "update" => true,
            "conflict" => overwrite.contains(&f.path),
            _ => false,
        };
        if go {
            let (_, full) = infra::resolve(root, &f.path)?;
            edit::write_atomic(&full, &f.text)?;
            let _ = crate::workbench::write_base(root, &f.path, &f.text);
            written.push(f.path);
        }
    }
    Ok(written)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    pub fn sample() -> J {
        json!({
            "id": "arch-1", "title": "Ordini", "nodes": [
                {"id": "api", "name": "Orders API", "element_type": "container", "component": "nodejs-api", "properties": {"port": 8080, "health_endpoint": "/healthz"}, "facts": {"replicas": 3, "exposure": "public"}},
                {"id": "worker", "name": "Worker", "element_type": "container", "component": "nodejs-worker"},
                {"id": "db", "name": "Orders DB", "element_type": "container", "component": "postgresql", "properties": {"version": "16"}},
                {"id": "mq", "name": "Broker", "element_type": "container", "technology": "RabbitMQ"},
                {"id": "user", "name": "Cliente", "element_type": "person"}
            ],
            "relationships": [
                {"id": "r1", "source": "user", "target": "api", "label": "usa"},
                {"id": "r2", "source": "api", "target": "db", "label": "SQL", "kind": "database"},
                {"id": "r3", "source": "api", "target": "mq", "label": "pubblica", "kind": "messaging"},
                {"id": "r4", "source": "worker", "target": "mq", "label": "consuma", "kind": "messaging"},
                {"id": "r5", "source": "worker", "target": "api", "label": "callback", "kind": "http"},
                {"id": "r6", "source": "api", "target": "db", "label": "metriche", "kind": "monitoring"}
            ]
        })
    }
    fn opts(target: &str) -> Options {
        Options { target: target.into(), namespace: "orders".into(), registry: "registry.example.invalid/team".into(), tag: "1.4.0".into() }
    }

    #[test]
    fn slugs_are_dns_labels() {
        assert_eq!(slug("Orders API_v2"), "orders-api-v2");
        assert_eq!(slug("--x--"), "x");
        assert_eq!(slug("9lives"), "x-9lives");
        assert!(slug(&"a".repeat(80)).len() <= 50);
    }

    #[test]
    fn links_that_are_not_calls_create_no_connection_settings() {
        // Control, scheduling, recovery and trust links describe the platform, not traffic between the apps.
        for kind in ["controls", "schedules", "restores_from", "fails_over_to", "trusts", "containment", "management"] {
            let mut view = sample();
            view["relationships"][4]["kind"] = json!(kind);
            let (_, out) = render("arch-1", &view, &opts("kubernetes")).unwrap();
            let worker = &out.files.iter().find(|f| f.0 == "worker.yaml").unwrap().1;
            assert!(!worker.contains("API_URL"), "{kind}");
        }
        for kind in ["writes", "telemetry"] {
            let mut view = sample();
            view["relationships"][4]["kind"] = json!(kind);
            let (_, out) = render("arch-1", &view, &opts("kubernetes")).unwrap();
            assert!(out.files.iter().find(|f| f.0 == "worker.yaml").unwrap().1.contains("API_URL"), "{kind} is a call");
        }
    }

    #[test]
    fn kubernetes_is_deterministic_secret_free_and_lints_clean() {
        let (_, a) = render("arch-1", &sample(), &opts("kubernetes")).unwrap();
        let (_, b) = render("arch-1", &sample(), &opts("kubernetes")).unwrap();
        assert_eq!(a.files, b.files);
        let api = &a.files.iter().find(|f| f.0 == "api.yaml").unwrap().1;
        for needle in ["kind: Deployment", "replicas: 3", "image: registry.example.invalid/team/api:1.4.0", "path: /healthz", "kind: PodDisruptionBudget", "kind: Ingress", "secretKeyRef", "name: db-credentials", "DB_PORT", "MQ_USERNAME", "app.kubernetes.io/name: worker", "readOnlyRootFilesystem: true"] {
            assert!(api.contains(needle), "{needle} in\n{api}");
        }
        assert!(!api.contains("metriche"));
        let worker = &a.files.iter().find(|f| f.0 == "worker.yaml").unwrap().1;
        assert!(worker.contains("API_URL") && worker.contains("http://api:8080"));
        assert!(!worker.contains("kind: Service"), "a worker without port has no Service");
        assert!(a.unknowns.iter().any(|u| u.contains("Broker: componente non indicato")));
        assert!(a.unknowns.iter().any(|u| u.contains("Worker: repliche non dichiarate")));
        assert!(a.prerequisites.iter().any(|p| p.contains("db-credentials")));
        let mut findings = vec![];
        for (p, t) in &a.files {
            findings.extend(secrets::scan(p, t));
            if p.ends_with(".yaml") {
                findings.extend(k8s::lint(p, t));
            }
        }
        let serious: Vec<_> = findings.iter().filter(|f| f.severity != "info").collect();
        assert!(serious.iter().all(|f| f.rule == "readiness-probe"), "{serious:?}");
    }

    #[test]
    fn helm_chart_renders_with_the_in_process_engine() {
        let (m, out) = render("arch-1", &sample(), &opts("helm")).unwrap();
        let dir = dir_of("arch-1", "helm");
        let files: Vec<(String, String)> = out.files.iter().map(|(p, t)| (format!("{dir}/{p}"), t.clone())).collect();
        let (lints, rendered) = helm::analyze(&format!("{dir}/{}", slug(&m.part_of)), &files);
        assert!(lints.iter().all(|l| l.severity != "error" && l.severity != "critical"), "{lints:?}");
        let api = rendered.iter().find(|r| r.template.ends_with("api.yaml")).expect("rendered api");
        assert!(api.text.contains("registry.example.invalid/team/api:1.4.0"), "{}", api.text);
        assert!(api.text.contains("replicas: 3") && api.text.contains("memory: 256Mi") && api.text.contains("api.example.invalid"));
        assert!(api.text.contains("managed-by: \"Helm\"") || api.text.contains("managed-by: Helm"));
    }

    #[test]
    fn compose_uses_required_variables_and_healthchecks() {
        let (_, out) = render("arch-1", &sample(), &opts("compose")).unwrap();
        let c = &out.files.iter().find(|f| f.0 == "compose.yaml").unwrap().1;
        for needle in ["image: postgres:16", "POSTGRES_PASSWORD: ${DB_PASSWORD:?", "condition: service_healthy", "db-data:/var/lib/postgresql/data", "127.0.0.1:8080:8080", "image: rabbitmq:4.1", "pg_isready", "API_URL: http://api:8080"] {
            assert!(c.contains(needle), "{needle} in\n{c}");
        }
        assert!(crate::compose::lint("compose.yaml", c).iter().all(|l| l.severity == "info"), "{:?}", crate::compose::lint("compose.yaml", c));
        assert!(secrets::scan("compose.yaml", c).is_empty());
    }

    #[test]
    fn manual_edits_are_conflicts_and_options_are_checked() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join("infrastructure")).unwrap();
        let o = opts("compose");
        let g = preview(dir.path(), "arch-1", &sample(), &o).unwrap();
        assert!(g.files.iter().all(|f| f.status == "new"));
        assert_eq!(write(dir.path(), "arch-1", &sample(), &o, &[]).unwrap().len(), 2);
        assert!(preview(dir.path(), "arch-1", &sample(), &o).unwrap().files.iter().all(|f| f.status == "unchanged"));
        let path = dir.path().join("infrastructure/generated/arch-1/compose/compose.yaml");
        let edited = fs::read_to_string(&path).unwrap().replace("unless-stopped", "always");
        fs::write(&path, &edited).unwrap();
        let mut changed = sample();
        changed["nodes"][0]["properties"]["port"] = json!(9090);
        let g = preview(dir.path(), "arch-1", &changed, &o).unwrap();
        let c = g.files.iter().find(|f| f.path.ends_with("compose.yaml")).unwrap();
        assert_eq!(c.status, "conflict");
        assert_eq!(g.files.iter().find(|f| f.path.ends_with("README.md")).unwrap().status, "update");
        write(dir.path(), "arch-1", &changed, &o, &[]).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), edited, "a conflict is not overwritten silently");
        write(dir.path(), "arch-1", &changed, &o, std::slice::from_ref(&c.path)).unwrap();
        assert!(fs::read_to_string(&path).unwrap().contains("9090"));
        for bad in [Options { tag: "latest".into(), ..opts("compose") }, Options { namespace: "Bad NS".into(), ..opts("compose") }, Options { registry: "x;rm".into(), ..opts("compose") }, Options { target: "nomad".into(), ..opts("compose") }] {
            assert!(render("arch-1", &sample(), &bad).is_err());
        }
        assert!(render("arch-1", &json!({"nodes": [{"id": "u", "name": "U", "element_type": "person"}], "relationships": []}), &o).is_err());
    }

    #[test]
    fn app_bound_to_k8s_workload_produces_single_deployment_with_image_and_conflict_warning() {
        let arch = json!({
            "title": "Demo App + Deployment",
            "nodes": [
                {"id": "demo-api", "name": "Demo API", "element_type": "container", "component": "nodejs-api",
                 "properties": {"port": 3000, "health_endpoint": "/health/ready"}, "facts": {"replicas": 2}},
                {"id": "demo-deploy", "name": "demo-api-deploy", "element_type": "container", "component": "k8s-deployment",
                 "properties": {"replicas": 4, "image": "localhost:5000/demo-api:1.2.3"}},
                {"id": "demo-svc", "name": "demo-api-svc", "element_type": "component", "component": "k8s-service",
                 "properties": {"type": "ClusterIP", "port": 3000}}
            ],
            "relationships": [
                {"id": "r1", "source": "demo-deploy", "target": "demo-api", "label": "runs", "kind": "deployment"},
                {"id": "r2", "source": "demo-svc", "target": "demo-deploy", "label": "routes", "kind": "routing"}
            ]
        });
        let (_, k8s_out) = render("arch-bound", &arch, &opts("kubernetes")).unwrap();
        // Must generate ONE deployment file (not two!) using workload's replicas=4 and associated image!
        let yaml_files: Vec<_> = k8s_out.files.iter().filter(|(p, _)| p.ends_with(".yaml") && p != "00-namespace.yaml").collect();
        assert_eq!(yaml_files.len(), 1, "must not generate duplicate Deployments: {:?}", yaml_files.iter().map(|f| &f.0).collect::<Vec<_>>());
        assert!(yaml_files[0].1.contains("replicas: 4"));
        assert!(yaml_files[0].1.contains("image: localhost:5000/demo-api:1.2.3"));
        assert!(k8s_out.unknowns.iter().any(|u| u.contains("Conflitto proprietà")), "must report replicas conflict: {:?}", k8s_out.unknowns);

        // Helm chart must also carry the associated image and render cleanly in-process!
        let (m, helm_out) = render("arch-bound", &arch, &opts("helm")).unwrap();
        let dir = dir_of("arch-bound", "helm");
        let files: Vec<(String, String)> = helm_out.files.iter().map(|(p, t)| (format!("{dir}/{p}"), t.clone())).collect();
        let (lints, rendered) = helm::analyze(&format!("{dir}/{}", slug(&m.part_of)), &files);
        assert!(lints.iter().all(|l| l.severity != "error" && l.severity != "critical"), "{lints:?}");
        assert!(rendered.iter().any(|r| r.text.contains("localhost:5000/demo-api:1.2.3")));
    }
}
