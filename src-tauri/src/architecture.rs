//! File-backed C4 views, semantic comparison and contextual design review, plus the
//! versioning model (SPEC §4.13): immutable AS-IS snapshots, TO-BE branches and controlled promotion.

use crate::{doc, index::Index};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashSet};

#[derive(Debug, Deserialize)]
struct Graph {
    scenario: String,
    level: String,
    environment: String,
    criticality: String,
    #[serde(default)]
    baseline: Option<String>,
    #[serde(default)]
    snapshot_of: Option<String>,
    #[serde(default)]
    snapshot_date: Option<String>,
    #[serde(default)]
    branch_status: Option<String>,
    #[serde(default)]
    implemented_on: Option<String>,
    #[serde(default)]
    verified_on: Option<String>,
    #[serde(default)]
    promoted_from: Option<String>,
    #[serde(default)]
    promoted_on: Option<String>,
    nodes: Vec<Node>,
    relationships: Vec<Relationship>,
    /// Boundaries that contain elements (cloud, region, cluster, namespace…). Optional: older views have none.
    #[serde(default)]
    groups: Vec<Group>,
}

/// A boundary on the diagram. Membership is logical placement (a Pod's namespace), stored on the
/// node as `group`; scheduling and control stay relationships. Positions are absolute, like nodes.
#[derive(Debug, Deserialize, Serialize)]
struct Group {
    id: String,
    name: String,
    kind: String,
    #[serde(default)]
    parent: Option<String>,
    position: Position,
    width: f64,
    height: f64,
    #[serde(default)]
    collapsed: Option<bool>,
}

/// Group kinds and the kinds each may sit in. A group without a parent is always allowed;
/// `boundary` (security or generic boundary) fits anywhere and holds anything.
pub const GROUP_KINDS: &[(&str, &[&str])] = &[
    ("cloud", &[]),
    ("region", &["cloud"]),
    ("zone", &["region"]),
    ("vpc", &["cloud", "region"]),
    ("subnet", &["vpc", "zone"]),
    ("cluster", &["cloud", "region", "zone", "vpc", "subnet"]),
    ("node_group", &["cluster"]),
    ("worker_node", &["node_group", "cluster", "subnet", "zone"]),
    ("namespace", &["cluster"]),
    ("boundary", &["cloud", "region", "zone", "vpc", "subnet", "cluster", "node_group", "worker_node", "namespace", "boundary"]),
];
const MAX_GROUP_DEPTH: usize = 8;

#[derive(Debug, Deserialize, Serialize)]
struct Node {
    id: String,
    name: String,
    element_type: String,
    position: Position,
    #[serde(default)]
    technology: Option<String>,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    asset_id: Option<String>,
    #[serde(default)]
    facts: Facts,
    /// Palette component id (`palette.rs`); typed `properties` follow it.
    #[serde(default)]
    component: Option<String>,
    #[serde(default)]
    properties: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    width: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    height: Option<f64>,
    /// Innermost group holding the element.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    group: Option<String>,
}

#[derive(Debug, Deserialize, Serialize)]
struct Position {
    x: f64,
    y: f64,
}

/// Optional design facts. Omission inherits inventory evidence; no invented defaults.
#[derive(Debug, Default, Deserialize, Serialize)]
struct Facts {
    asset_type: Option<String>,
    replicas: Option<u32>,
    resource_limits: Option<bool>,
    exposure: Option<String>,
    auth: Option<String>,
    last_restore_test: Option<String>,
    owner_team: Option<String>,
    quality_gate: Option<String>,
}

#[derive(Debug, Deserialize, Serialize)]
struct Relationship {
    id: String,
    source: String,
    target: String,
    label: String,
    #[serde(default)]
    technology: Option<String>,
    #[serde(default)]
    kind: Option<String>,
    #[serde(default)]
    protocol: Option<String>,
    #[serde(default)]
    port: Option<u32>,
    #[serde(default)]
    auth: Option<String>,
    #[serde(default)]
    encrypted: Option<bool>,
    #[serde(default)]
    criticality: Option<String>,
    #[serde(default)]
    environment: Option<String>,
    #[serde(default)]
    evidence: Option<String>,
    #[serde(default)]
    note: Option<String>,
}

/// Typed relationships (SPEC §4.13). Direction: the source uses or depends on the target.
pub const RELATION_KINDS: &[&str] = &[
    "http", "tcp", "database", "messaging", "streaming", "replication", "backup", "monitoring",
    "authentication", "secret", "deployment", "storage", "routing", "dependency", "containment", "management",
    "controls", "schedules", "reads", "writes", "publishes", "consumes", "authorization", "telemetry", "logs",
    "restores_from", "fails_over_to", "trusts",
];
/// Where a relationship comes from (TS `RelationEvidence`).
pub const RELATION_EVIDENCE: &[&str] = &["declared", "imported", "discovered", "verified"];
pub const BRANCH_STATUS: &[&str] = &["active", "archived", "rejected", "promoted"];
/// Kinds whose traffic carries data or credentials: an explicitly unencrypted link is a finding.
const SENSITIVE_KINDS: &[&str] = &["http", "tcp", "database", "messaging", "streaming", "replication", "authentication", "secret", "storage",
    "reads", "writes", "publishes", "consumes", "authorization", "logs"];

fn short_text(s: &Option<String>) -> bool {
    s.as_ref().is_none_or(|s| s.chars().count() <= 100 && !s.chars().any(char::is_control))
}

pub fn validate(meta: &Value) -> Vec<String> {
    let graph: Graph = match serde_json::from_value(meta.clone()) {
        Ok(graph) => graph,
        Err(e) => return vec![format!("architecture: {e}")],
    };
    let mut errors = Vec::new();
    for (field, value, allowed) in [
        ("scenario", graph.scenario.as_str(), &["as-is", "to-be"][..]),
        ("level", graph.level.as_str(), &["context", "container", "component"][..]),
        ("environment", graph.environment.as_str(), doc::ENVIRONMENTS),
        ("criticality", graph.criticality.as_str(), doc::CRITICALITY),
    ] {
        if !allowed.contains(&value) {
            errors.push(format!("{field} non valido: {value}"));
        }
    }
    if let Some(baseline) = &graph.baseline {
        if baseline.trim().is_empty() || meta["id"].as_str() == Some(baseline) || graph.scenario != "to-be" {
            errors.push("baseline richiede un TO-BE e un id diverso dal documento".into());
        }
    }
    let is_date = |v: &Option<String>| v.as_ref().is_none_or(|s| crate::edit::is_date(s));
    for (field, value) in [("snapshot_date", &graph.snapshot_date), ("implemented_on", &graph.implemented_on), ("verified_on", &graph.verified_on), ("promoted_on", &graph.promoted_on)] {
        if !is_date(value) {
            errors.push(format!("{field} deve essere una data YYYY-MM-DD"));
        }
    }
    if graph.snapshot_of.is_some() != graph.snapshot_date.is_some() || graph.snapshot_of.is_some() && graph.scenario != "as-is" {
        errors.push("uno snapshot è un AS-IS con snapshot_of e snapshot_date".into());
    }
    if graph.scenario == "as-is" && (graph.branch_status.is_some() || graph.implemented_on.is_some() || graph.verified_on.is_some()) {
        errors.push("branch_status, implemented_on e verified_on valgono solo per un TO-BE".into());
    }
    if graph.branch_status.as_ref().is_some_and(|s| !BRANCH_STATUS.contains(&s.as_str())) {
        errors.push("branch_status non valido".into());
    }
    if graph.implemented_on.is_some() && graph.verified_on.as_ref().is_some_and(|v| v < graph.implemented_on.as_ref().unwrap()) {
        errors.push("verified_on non può precedere implemented_on".into());
    }
    if graph.promoted_from.is_some() != graph.promoted_on.is_some() || graph.promoted_from.is_some() && graph.scenario != "as-is" {
        errors.push("promoted_from e promoted_on vanno insieme, su un AS-IS".into());
    }
    if graph.nodes.len() > 500 || graph.relationships.len() > 2000 {
        errors.push("limite per vista: 500 nodi, 2000 relazioni".into());
    }
    errors.extend(validate_groups(&graph.groups));
    let group_ids: HashSet<&str> = graph.groups.iter().map(|g| g.id.as_str()).collect();
    let mut ids = HashSet::new();
    for node in &graph.nodes {
        let prefix = format!("nodes.{}", node.id);
        if !crate::edit::safe_id(&node.id) || !ids.insert(node.id.as_str()) || group_ids.contains(node.id.as_str()) {
            errors.push(format!("{prefix}: id non valido o duplicato"));
        }
        if node.group.as_ref().is_some_and(|g| !group_ids.contains(g.as_str())) {
            errors.push(format!("{prefix}.group inesistente"));
        }
        if node.name.trim().is_empty() {
            errors.push(format!("{prefix}.name obbligatorio"));
        }
        let allowed = match graph.level.as_str() {
            "context" => &["person", "system"][..],
            "container" => &["person", "system", "container"][..],
            _ => &["person", "system", "container", "component"][..],
        };
        if !allowed.contains(&node.element_type.as_str()) {
            errors.push(format!("{prefix}.element_type non ammesso nel livello {}", graph.level));
        }
        if ![node.position.x, node.position.y].iter().all(|v| v.is_finite() && v.abs() <= 100_000.0) {
            errors.push(format!("{prefix}.position fuori limite"));
        }
        if node.width.is_some_and(|w| !w.is_finite() || !(160.0..=640.0).contains(&w)) {
            errors.push(format!("{prefix}.width deve essere 160–640"));
        }
        if node.height.is_some_and(|h| !h.is_finite() || !(64.0..=480.0).contains(&h)) {
            errors.push(format!("{prefix}.height deve essere 64–480"));
        }
        if node.asset_id.as_ref().is_some_and(|s| s.trim().is_empty()) {
            errors.push(format!("{prefix}.asset_id vuoto"));
        }
        if node.facts.asset_type.as_ref().is_some_and(|s| !doc::ASSET_TYPES.contains(&s.as_str())) {
            errors.push(format!("{prefix}.facts.asset_type non valido"));
        }
        if node.facts.exposure.as_ref().is_some_and(|s| !doc::EXPOSURE.contains(&s.as_str())) {
            errors.push(format!("{prefix}.facts.exposure non valido"));
        }
        if node.facts.replicas.is_some_and(|n| n == 0 || n > 100_000) {
            errors.push(format!("{prefix}.facts.replicas deve essere 1–100000"));
        }
        if node.facts.last_restore_test.as_ref().is_some_and(|s| !crate::edit::is_date(s)) {
            errors.push(format!("{prefix}.facts.last_restore_test deve essere YYYY-MM-DD"));
        }
        errors.extend(crate::palette::check_node(&prefix, node.component.as_deref(), node.properties.as_ref()));
    }
    let mut edge_ids = HashSet::new();
    for edge in &graph.relationships {
        if !crate::edit::safe_id(&edge.id) || !edge_ids.insert(edge.id.as_str()) {
            errors.push(format!("relationships.{}: id non valido o duplicato", edge.id));
        }
        if !ids.contains(edge.source.as_str()) || !ids.contains(edge.target.as_str()) {
            errors.push(format!("relationships.{}: estremo inesistente", edge.id));
        }
        if edge.source == edge.target || edge.label.trim().is_empty() {
            errors.push(format!("relationships.{}: richiede nodi diversi e label non vuota", edge.id));
        }
        if edge.kind.as_ref().is_some_and(|k| !RELATION_KINDS.contains(&k.as_str())) {
            errors.push(format!("relationships.{}.kind non valido", edge.id));
        }
        if edge.port.is_some_and(|p| p == 0 || p > 65535) {
            errors.push(format!("relationships.{}.port deve essere 1–65535", edge.id));
        }
        if !short_text(&edge.protocol) || !short_text(&edge.auth) {
            errors.push(format!("relationships.{}: protocollo e autenticazione al massimo 100 caratteri", edge.id));
        }
        if edge.criticality.as_ref().is_some_and(|c| !doc::CRITICALITY.contains(&c.as_str())) {
            errors.push(format!("relationships.{}.criticality non valida", edge.id));
        }
        if edge.environment.as_ref().is_some_and(|e| !doc::ENVIRONMENTS.contains(&e.as_str())) {
            errors.push(format!("relationships.{}.environment non valido", edge.id));
        }
        if edge.evidence.as_ref().is_some_and(|e| !RELATION_EVIDENCE.contains(&e.as_str())) {
            errors.push(format!("relationships.{}.evidence non valida", edge.id));
        }
        if edge.note.as_ref().is_some_and(|n| n.chars().count() > 500) {
            errors.push(format!("relationships.{}.note al massimo 500 caratteri", edge.id));
        }
    }
    errors
}

fn validate_groups(groups: &[Group]) -> Vec<String> {
    let mut errors = Vec::new();
    if groups.len() > 100 {
        errors.push("limite per vista: 100 gruppi".into());
    }
    let mut seen = HashSet::new();
    let by_id: std::collections::HashMap<&str, &Group> = groups.iter().map(|g| (g.id.as_str(), g)).collect();
    for g in groups {
        let prefix = format!("groups.{}", g.id);
        if !crate::edit::safe_id(&g.id) || !seen.insert(g.id.as_str()) {
            errors.push(format!("{prefix}: id non valido o duplicato"));
        }
        if g.name.trim().is_empty() || g.name.chars().count() > 100 {
            errors.push(format!("{prefix}.name obbligatorio, al massimo 100 caratteri"));
        }
        let Some((_, parents)) = GROUP_KINDS.iter().find(|(k, _)| *k == g.kind) else {
            errors.push(format!("{prefix}.kind non valido"));
            continue;
        };
        if ![g.position.x, g.position.y].iter().all(|v| v.is_finite() && v.abs() <= 100_000.0)
            || !(200.0..=6000.0).contains(&g.width) || !(120.0..=6000.0).contains(&g.height) {
            errors.push(format!("{prefix}: posizione o dimensioni fuori limite (200–6000 × 120–6000)"));
        }
        let Some(parent) = &g.parent else { continue };
        match by_id.get(parent.as_str()) {
            None => errors.push(format!("{prefix}.parent inesistente")),
            Some(p) if !parents.contains(&p.kind.as_str()) => {
                errors.push(format!("{prefix}: un gruppo {} non può stare in un gruppo {}", g.kind, p.kind));
            }
            Some(_) => {
                // Walk up: a cycle or an over-deep chain both stop the walk.
                let mut current = g;
                for depth in 0.. {
                    let Some(up) = current.parent.as_deref().and_then(|id| by_id.get(id)) else { break };
                    if up.id == g.id || depth >= MAX_GROUP_DEPTH {
                        errors.push(format!("{prefix}: ciclo o annidamento oltre {MAX_GROUP_DEPTH} livelli"));
                        break;
                    }
                    current = up;
                }
            }
        }
    }
    errors
}

/// Cross-document constraints, shared by load, validation and save.
pub fn check_baseline(meta: &Value, lookup: impl Fn(&str) -> Option<Value>) -> Vec<String> {
    if meta["kind"] != "architecture" {
        return vec![];
    }
    if let Some(id) = meta["baseline"].as_str() {
        if let Some(base) = lookup(id) {
            if base["scenario"] != "as-is" || base["level"] != meta["level"] {
                return vec!["baseline deve essere AS-IS e dello stesso livello C4".into()];
            }
        }
    }
    vec![]
}

#[derive(Debug, Clone, Serialize)]
pub struct Finding {
    node_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    relationship_id: Option<String>,
    rule: String,
    severity: String,
    title: String,
    detail: String,
    evidence: String,
}

pub fn review(meta: &Value, index: &Index) -> Result<Vec<Finding>, String> {
    doc::from_meta("", meta.clone(), String::new()).map_err(|e| e.join("; "))?;
    if meta["kind"] != "architecture" {
        return Err("la review richiede un'architettura".into());
    }
    let mut errors = doc::check_references(meta, |id| index.get(id).ok().flatten().map(|d| d.kind));
    errors.extend(check_baseline(meta, |id| index.get(id).ok().flatten().map(|d| d.meta)));
    if !errors.is_empty() {
        return Err(errors.join("; "));
    }
    let graph: Graph = serde_json::from_value(meta.clone()).map_err(|e| e.to_string())?;
    let severity = if graph.environment == "prod" {
        if ["high", "critical"].contains(&graph.criticality.as_str()) { "critical" } else { "high" }
    } else if graph.environment == "staging" { "medium" } else { "low" };
    let mut findings = Vec::new();
    for node in &graph.nodes {
        if node.element_type == "person" {
            continue;
        }
        let asset = node.asset_id.as_ref().map(|id| index.get(id)).transpose()?.flatten();
        let inventory = asset.as_ref().map(|d| &d.meta).unwrap_or(&Value::Null);
        let local = meta["nodes"].as_array().unwrap().iter().find(|n| n["id"] == node.id).unwrap();
        let facts = &local["facts"];
        // Precedence: declared facts, then inventory evidence, then the palette component's typed properties and type.
        let component = node.component.as_deref().and_then(crate::palette::component);
        let palette_type = component.and_then(|c| c.asset_type.clone()).map(Value::String).unwrap_or(Value::Null);
        let props = &local["properties"];
        let from_palette = |key: &str| props.get(key).filter(|v| !v.is_null()).or((key == "asset_type" && !palette_type.is_null()).then_some(&palette_type));
        let value = |key: &str| facts.get(key).filter(|v| !v.is_null())
            .or(inventory.get(key).filter(|v| !v.is_null()))
            .or(from_palette(key))
            .unwrap_or(&Value::Null);
        let provenance = |key: &str| {
            if facts.get(key).is_some_and(|v| !v.is_null()) { "declared" }
            else if inventory.get(key).is_some_and(|v| !v.is_null()) { inventory["evidence"].as_str().unwrap_or("to-verify") }
            else if from_palette(key).is_some() { "declared" }
            else { "missing" }
        };
        let mut add = |rule: &str, level: &str, title: &str, detail: &str, key: &str| {
            findings.push(Finding { node_id: node.id.clone(), relationship_id: None, rule: rule.into(), severity: level.into(),
                title: title.into(), detail: detail.into(), evidence: provenance(key).into() });
        };
        if asset.is_none() {
            add("inventory-link", "info", "Nodo non censito", "Collegare un asset o dichiarare i fatti di progetto; nessuna verifica automatica dell'infrastruttura.", "asset_id");
        } else if inventory["evidence"] == "to-verify" {
            add("inventory-evidence", "info", "Censimento da verificare", "Le evidenze dell'asset collegato richiedono conferma umana.", "evidence");
        }
        if value("owner_team").as_str().is_none_or(|s| s.trim().is_empty()) {
            add("ownership", "medium", "Ownership assente", "Assegnare un team responsabile.", "owner_team");
        }
        match value("asset_type").as_str() {
            Some("database" | "storage") => {
                match value("replicas").as_u64() {
                    Some(n) if n < 2 => add("redundancy", severity, "Singola istanza dati", "Valutare il single point of failure rispetto a ambiente, criticità e obiettivi di ripristino. La replica non sostituisce il backup.", "replicas"),
                    None => add("redundancy-evidence", "info", "Ridondanza da verificare", "Numero di istanze non dichiarato.", "replicas"),
                    _ => {}
                }
                if value("last_restore_test").as_str().is_none_or(|s| s.trim().is_empty()) {
                    add("restore", severity, "Restore senza evidenza", "Registrare un test di ripristino riuscito: un backup configurato non prova la recuperabilità.", "last_restore_test");
                }
            }
            Some("service") => match value("resource_limits").as_bool() {
                Some(false) => add("resource-limits", severity, "Resource limits assenti", "Definire limiti di memoria e CPU coerenti con il carico e verificarli in laboratorio.", "resource_limits"),
                None => add("resource-limits-evidence", "info", "Resource limits da verificare", "Il progetto non dichiara limiti di memoria e CPU.", "resource_limits"),
                _ => {}
            },
            None => add("asset-type", "info", "Tipo operativo da verificare", "Dichiarare il tipo operativo per applicare controlli su dati e workload.", "asset_type"),
            _ => {}
        }
        if value("exposure") == "public" && value("auth").as_str().is_none_or(|s| s.trim().is_empty() || ["none", "no", "assente"].contains(&s.to_lowercase().as_str())) {
            add("public-auth", if graph.environment == "prod" { "critical" } else { "high" }, "Esposizione pubblica senza autenticazione documentata", "Documentare autenticazione o motivare l'accesso anonimo in un ADR e verificarne i confini.", "auth");
        }
        if value("quality_gate").as_str().is_some_and(|s| ["failed", "error"].contains(&s.to_lowercase().as_str())) {
            add("quality-gate", severity, "Quality Gate fallito", "Valutare gli esiti dell'analisi e il rischio prima di adottare il progetto.", "quality_gate");
        }
    }
    // Typed links: explicit facts only; an undeclared encryption is not reported as missing.
    for edge in &graph.relationships {
        if edge.encrypted == Some(false) && edge.kind.as_deref().is_some_and(|k| SENSITIVE_KINDS.contains(&k)) && graph.environment != "lab" {
            findings.push(Finding { node_id: edge.source.clone(), relationship_id: Some(edge.id.clone()), rule: "unencrypted-link".into(),
                severity: if edge.criticality.as_deref() == Some("critical") || graph.environment == "prod" { severity.into() } else { "medium".into() },
                title: format!("Collegamento non cifrato: {}", edge.label), detail: "Il traffico dichiarato non cifrato trasporta dati o credenziali: valutare TLS o motivare l'eccezione in un ADR.".into(),
                evidence: "declared".into() });
        }
    }
    // Monitoring is checked only once the view models it, to avoid reporting every diagram.
    let monitored: HashSet<&str> = graph.relationships.iter().filter(|r| r.kind.as_deref() == Some("monitoring")).flat_map(|r| [r.source.as_str(), r.target.as_str()]).collect();
    if !monitored.is_empty() {
        for node in &graph.nodes {
            let typed = node.facts.asset_type.as_deref().or(node.component.as_deref().and_then(crate::palette::component).and_then(|c| c.asset_type.as_deref()));
            if matches!(typed, Some("service" | "database" | "queue" | "cache")) && !monitored.contains(node.id.as_str()) {
                findings.push(Finding { node_id: node.id.clone(), relationship_id: None, rule: "unmonitored".into(), severity: "medium".into(),
                    title: "Monitoraggio non modellato".into(), detail: "Nessuna relazione di monitoring verso questo elemento: verificare metriche e alert. La presenza di metriche non prova la rilevazione dell'impatto sul servizio.".into(),
                    evidence: "missing".into() });
            }
        }
    }
    findings.sort_by_key(|f| match f.severity.as_str() { "critical" => 0, "high" => 1, "medium" => 2, "low" => 3, _ => 4 });
    Ok(findings)
}

#[derive(Debug, Serialize)]
pub struct Change {
    pub scope: String,
    pub id: String,
    pub change: String,
    pub fields: Vec<String>,
    pub before: Option<Value>,
    pub after: Option<Value>,
}

#[derive(Debug, Serialize)]
pub struct Comparison {
    pub changes: Vec<Change>,
    /// Review findings present in the TO-BE and not in the baseline, and the reverse.
    pub introduced: Vec<Finding>,
    pub resolved: Vec<Finding>,
}

pub fn compare(index: &Index, id: &str) -> Result<Comparison, String> {
    let proposal = index.get(id)?.ok_or("architettura non trovata")?;
    if proposal.kind != "architecture" || proposal.meta["scenario"] != "to-be" {
        return Err("il confronto richiede un TO-BE salvato".into());
    }
    let base_id = proposal.meta["baseline"].as_str().ok_or("TO-BE senza baseline")?;
    let baseline = index.get(base_id)?.ok_or("baseline non trovata")?;
    if baseline.kind != "architecture" || baseline.meta["scenario"] != "as-is" || baseline.meta["level"] != proposal.meta["level"] {
        return Err("baseline deve essere AS-IS e dello stesso livello C4".into());
    }
    let changes = diff(&baseline, &proposal);
    let key = |f: &Finding| (f.node_id.clone(), f.relationship_id.clone(), f.rule.clone(), f.severity.clone());
    let before = review(&baseline.meta, index)?;
    let after = review(&proposal.meta, index)?;
    let old: HashSet<_> = before.iter().map(key).collect();
    let new: HashSet<_> = after.iter().map(key).collect();
    Ok(Comparison {
        changes,
        introduced: after.iter().filter(|f| !old.contains(&key(f))).cloned().collect(),
        resolved: before.iter().filter(|f| !new.contains(&key(f))).cloned().collect(),
    })
}

fn diff(before: &doc::Doc, after: &doc::Doc) -> Vec<Change> {
    let mut changes = Vec::new();
    for (field, scope) in [("groups", "group"), ("nodes", "node"), ("relationships", "relationship")] {
        let collect = |meta: &Value| -> BTreeMap<String, Value> {
            meta[field].as_array().into_iter().flatten().map(|v| {
                let mut value = v.clone();
                // Placement, size and folding are layout, not design.
                if field != "relationships" {
                    let obj = value.as_object_mut().unwrap();
                    for layout in ["position", "width", "height", "collapsed"] {
                        obj.remove(layout);
                    }
                }
                (v["id"].as_str().unwrap().to_string(), value)
            }).collect()
        };
        let old = collect(&before.meta);
        let new = collect(&after.meta);
        let ids: std::collections::BTreeSet<_> = old.keys().chain(new.keys()).collect();
        for id in ids {
            let (change, fields) = match (old.get(id), new.get(id)) {
                (None, Some(_)) => ("added", vec![]),
                (Some(_), None) => ("removed", vec![]),
                (Some(a), Some(b)) if a != b => ("changed", changed_fields(a, b)),
                _ => continue,
            };
            changes.push(Change { scope: scope.into(), id: id.clone(), change: change.into(), fields, before: old.get(id).cloned(), after: new.get(id).cloned() });
        }
    }
    let context = |d: &doc::Doc| {
        let mut meta = d.meta.clone();
        for field in ["id", "kind", "title", "scenario", "baseline", "nodes", "relationships", "groups", "snapshot_of", "snapshot_date",
            "branch_status", "implemented_on", "verified_on", "promoted_from", "promoted_on", "revision"] {
            meta.as_object_mut().unwrap().remove(field);
        }
        meta["body"] = json!(d.body);
        meta
    };
    let fields = changed_fields(&context(before), &context(after));
    if !fields.is_empty() {
        changes.push(Change { scope: "architecture".into(), id: after.id.clone(), change: "changed".into(), fields, before: Some(context(before)), after: Some(context(after)) });
    }
    changes
}

/// Refuses user saves that would rewrite history: snapshots and promoted branches are immutable,
/// and both are created only by [`snapshot`] and [`promote`].
pub fn guard_user_save(previous: Option<&Value>, next: &Value) -> Vec<String> {
    if next["kind"] != "architecture" {
        return vec![];
    }
    let mut errors = vec![];
    if let Some(prev) = previous {
        if prev.get("snapshot_of").is_some() {
            errors.push("snapshot immutabile: crea una proposta TO-BE o un nuovo snapshot".into());
        }
        if prev["branch_status"] == "promoted" {
            errors.push("proposta già promossa: è parte della storia, non si modifica".into());
        }
        if prev.get("promoted_from") != next.get("promoted_from") || prev.get("promoted_on") != next.get("promoted_on") {
            errors.push("promoted_from e promoted_on li scrive solo la promozione".into());
        }
    } else if next.get("snapshot_of").is_some() || next.get("promoted_from").is_some() {
        errors.push("snapshot e promozioni si creano con le azioni dedicate".into());
    }
    if next["branch_status"] == "promoted" && previous.is_none_or(|p| p["branch_status"] != "promoted") {
        errors.push("lo stato promoted lo assegna solo la promozione".into());
    }
    errors
}

fn fail(e: impl Into<String>) -> Vec<String> {
    vec![e.into()]
}

fn live_as_is(index: &Index, id: &str) -> Result<doc::Doc, Vec<String>> {
    let d = index.get(id).map_err(fail)?.ok_or_else(|| fail(format!("architettura non trovata: {id}")))?;
    if d.kind != "architecture" || d.meta["scenario"] != "as-is" || d.meta.get("snapshot_of").is_some() {
        return Err(fail("serve un AS-IS di lavoro, non uno snapshot o un TO-BE"));
    }
    Ok(d)
}

/// Freezes the current state of an AS-IS as `<id>-snap-<n>`: a new immutable document.
pub fn snapshot(root: &std::path::Path, index: &Index, id: &str, today: &str) -> Result<doc::Doc, Vec<String>> {
    let live = live_as_is(index, id)?;
    let snap_id = (1..).map(|n| format!("{id}-snap-{n}")).find(|s| index.get(s).ok().flatten().is_none()).unwrap();
    let mut meta = live.meta.clone();
    for field in ["promoted_from", "promoted_on"] {
        meta.as_object_mut().unwrap().remove(field);
    }
    meta["id"] = json!(snap_id);
    meta["title"] = json!(format!("{} · snapshot {today}", live.title));
    meta["snapshot_of"] = json!(id);
    meta["snapshot_date"] = json!(today);
    let req = crate::edit::SaveRequest { original_id: None, base_revision: None, meta, body: live.body.clone(), bump: None, note: None, today: today.into() };
    crate::edit::store(root, index, req)
}

#[derive(Debug, Serialize)]
pub struct Promotion {
    pub baseline: String,
    pub snapshot: String,
    pub rebased: Vec<String>,
}

/// Promotes an implemented, verified and approved TO-BE to the new AS-IS (SPEC §4.13).
/// The previous AS-IS is frozen first; sibling branches move onto that snapshot so their
/// comparisons keep meaning; the promoted branch becomes read-only history.
pub fn promote(root: &std::path::Path, index: &Index, id: &str, today: &str) -> Result<Promotion, Vec<String>> {
    let proposal = index.get(id).map_err(fail)?.ok_or_else(|| fail(format!("architettura non trovata: {id}")))?;
    let m = &proposal.meta;
    if proposal.kind != "architecture" || m["scenario"] != "to-be" {
        return Err(fail("si promuove solo un TO-BE"));
    }
    if !matches!(m["branch_status"].as_str(), None | Some("active")) {
        return Err(fail("si promuove solo una proposta attiva"));
    }
    let mut missing = vec![];
    if m.get("implemented_on").is_none() {
        missing.push("data di implementazione (implemented_on)");
    }
    if m.get("verified_on").is_none() {
        missing.push("data di verifica sull'infrastruttura reale (verified_on)");
    }
    let approved = index.list("adr").map_err(fail)?.into_iter().any(|a| {
        a.meta["status"] == "accepted" && a.meta["architectures"].as_array().is_some_and(|l| l.iter().any(|v| v == id))
    });
    if !approved {
        missing.push("un ADR accettato che la cita");
    }
    if !missing.is_empty() {
        return Err(fail(format!("promozione non consentita, manca: {}", missing.join(", "))));
    }
    let base_id = m["baseline"].as_str().ok_or_else(|| fail("TO-BE senza baseline"))?;
    let base = index.get(base_id).map_err(fail)?.ok_or_else(|| fail("baseline non trovata"))?;
    let live_id = base.meta["snapshot_of"].as_str().unwrap_or(base_id).to_string();
    let live = live_as_is(index, &live_id)?;
    if live.meta["level"] != m["level"] {
        return Err(fail("baseline di livello C4 diverso"));
    }
    let snap = snapshot(root, index, &live_id, today)?;
    let update = |d: &doc::Doc, meta: Value, body: String| crate::edit::store(root, index, crate::edit::SaveRequest {
        original_id: Some(d.id.clone()), base_revision: Some(d.revision.clone()), meta, body, bump: None, note: None, today: today.into() });
    let mut rebased = vec![];
    for s in index.list("architecture").map_err(fail)? {
        if s.id != id && s.meta["baseline"].as_str() == Some(live_id.as_str()) {
            let d = index.get(&s.id).map_err(fail)?.ok_or_else(|| fail("architettura sparita durante la promozione"))?;
            let mut meta = d.meta.clone();
            meta["baseline"] = json!(snap.id);
            update(&d, meta, d.body.clone())?;
            rebased.push(d.id);
        }
    }
    let mut branch = m.clone();
    branch["branch_status"] = json!("promoted");
    branch["baseline"] = json!(snap.id);
    update(&proposal, branch, proposal.body.clone())?;
    let mut next = live.meta.clone();
    for field in ["nodes", "relationships", "environment", "criticality"] {
        next[field] = m[field].clone();
    }
    next["promoted_from"] = json!(id);
    next["promoted_on"] = json!(today);
    update(&live, next, proposal.body.clone())?;
    Ok(Promotion { baseline: live_id, snapshot: snap.id, rebased })
}

fn changed_fields(a: &Value, b: &Value) -> Vec<String> {
    let keys: std::collections::BTreeSet<_> = a.as_object().unwrap().keys().chain(b.as_object().unwrap().keys()).collect();
    keys.into_iter().filter(|k| a[*k] != b[*k]).cloned().collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{edit::{save, SaveRequest}, workspace::{self, WorkspaceKind}};

    fn graph() -> Value {
        json!({"id":"arch-demo", "kind":"architecture", "title":"Demo", "scenario":"as-is", "level":"container",
            "environment":"dev", "criticality":"critical", "nodes":[
                {"id":"db", "name":"Database", "element_type":"container", "position":{"x":0,"y":0},
                 "facts":{"asset_type":"database", "replicas":1}}], "relationships":[]})
    }

    #[test]
    fn rejects_invalid_graphs_at_document_boundary() {
        for (field, value) in [("level", json!("code")), ("scenario", json!("live")), ("nodes", json!({}))] {
            let mut m = graph(); m[field] = value;
            assert!(doc::from_meta("", m, String::new()).is_err());
        }
        let mut m = graph();
        m["relationships"] = json!([{"id":"r", "source":"db", "target":"missing", "label":"SQL"}]);
        assert!(validate(&m).iter().any(|e| e.contains("estremo")));
        m = graph(); m["nodes"][0]["facts"]["replicas"] = json!(-1);
        assert!(!validate(&m).is_empty());
        m = graph(); m["level"] = json!("context");
        assert!(!validate(&m).is_empty());
        m = graph(); let duplicate = m["nodes"][0].clone(); m["nodes"].as_array_mut().unwrap().push(duplicate);
        assert!(validate(&m).iter().any(|e| e.contains("duplicato")));
        for field in ["technology", "description"] {
            m = graph(); m["nodes"][0][field] = json!({"invalid":"object"});
            assert!(!validate(&m).is_empty(), "malformed display fields must not reach React");
        }
    }

    #[test]
    fn review_is_contextual_and_never_treats_unknown_as_passed() {
        let index = Index::rebuild(std::path::Path::new(":memory:"), &[]).unwrap();
        let mut m = graph();
        let dev = review(&m, &index).unwrap();
        assert_eq!(dev.iter().find(|f| f.rule == "redundancy").unwrap().severity, "low");
        m["environment"] = json!("prod");
        let prod = review(&m, &index).unwrap();
        assert_eq!(prod.iter().find(|f| f.rule == "redundancy").unwrap().severity, "critical");
        assert!(prod.iter().any(|f| f.rule == "restore" && f.evidence == "missing"));
        m["nodes"][0]["facts"].as_object_mut().unwrap().remove("replicas");
        assert!(review(&m, &index).unwrap().iter().any(|f| f.rule == "redundancy-evidence"));
    }

    #[test]
    fn linked_inventory_and_local_overrides_keep_their_provenance() {
        let asset = doc::from_meta("inventory/db.md", json!({"id":"asset-db", "kind":"asset", "title":"DB",
            "asset_type":"database", "criticality":"critical", "evidence":"to-verify", "replicas":1}), String::new()).unwrap();
        let index = Index::rebuild(std::path::Path::new(":memory:"), &[asset]).unwrap();
        let mut m = graph(); m["nodes"][0]["asset_id"] = json!("asset-db"); m["nodes"][0]["facts"] = json!({});
        assert_eq!(review(&m, &index).unwrap().iter().find(|f| f.rule == "redundancy").unwrap().evidence, "to-verify");
        m["nodes"][0]["facts"] = json!({"replicas":3, "last_restore_test":"2026-12-14"});
        let findings = review(&m, &index).unwrap();
        assert!(!findings.iter().any(|f| ["redundancy", "restore"].contains(&f.rule.as_str())));
        assert_eq!(index.get("asset-db").unwrap().unwrap().meta["replicas"], 1);
    }

    fn request(meta: Value) -> SaveRequest {
        SaveRequest { original_id: None, base_revision: None, meta, body: "## Contesto\nDemo".into(), bump: None, note: None, today: "2026-12-14".into() }
    }

    #[test]
    fn diagrams_proposals_adrs_rebuild_and_conflicts_are_protected() {
        let dir = tempfile::tempdir().unwrap();
        workspace::create(dir.path(), "T", WorkspaceKind::Personal, false).unwrap();
        let ws = workspace::open(dir.path()).unwrap();
        save(dir.path(), &ws.index, request(graph())).unwrap(); drop(ws);
        let ws = workspace::open(dir.path()).unwrap();
        let base = ws.index.get("arch-demo").unwrap().unwrap();
        let mut proposal = base.meta.clone(); proposal["id"] = json!("arch-proposal"); proposal["scenario"] = json!("to-be"); proposal["baseline"] = json!(base.id);
        proposal["nodes"][0]["position"]["x"] = json!(900);
        save(dir.path(), &ws.index, request(proposal.clone())).unwrap(); drop(ws);
        let ws = workspace::open(dir.path()).unwrap();
        assert!(compare(&ws.index, "arch-proposal").unwrap().changes.is_empty(), "layout is not a semantic change");
        assert_eq!(ws.index.get("arch-demo").unwrap().unwrap().meta, base.meta);
        let p = ws.index.get("arch-proposal").unwrap().unwrap();
        let mut update = request(p.meta.clone()); update.original_id = Some(p.id.clone()); update.base_revision = Some(p.revision.clone());
        update.meta["nodes"][0]["facts"]["replicas"] = json!(3);
        save(dir.path(), &ws.index, update).unwrap();
        let mut stale = request(p.meta.clone()); stale.original_id = Some(p.id.clone()); stale.base_revision = Some(p.revision);
        assert!(save(dir.path(), &ws.index, stale).unwrap_err()[0].contains("fuori da Stratum"));
        drop(ws);
        let ws = workspace::open(dir.path()).unwrap();
        assert_eq!(compare(&ws.index, "arch-proposal").unwrap().changes[0].fields, vec!["facts"]);
        let adr = json!({"id":"ADR-001", "kind":"adr", "title":"Replica", "status":"accepted", "date":"2026-12-14", "decision":"Tre repliche", "architectures":["arch-proposal"]});
        save(dir.path(), &ws.index, request(adr)).unwrap(); drop(ws);
        std::fs::remove_dir_all(dir.path().join(".stratum")).unwrap();
        let ws = workspace::open(dir.path()).unwrap();
        assert!(ws.issues.is_empty()); assert_eq!(ws.index.list("architecture").unwrap().len(), 2);
        assert_eq!(ws.index.list("adr").unwrap().len(), 1);
        let mut broken = graph(); broken["id"] = json!("broken"); broken["nodes"][0]["asset_id"] = json!("ADR-001");
        assert!(save(dir.path(), &ws.index, request(broken)).is_err());
        assert!(!dir.path().join("architecture/broken.md").exists());
    }

    #[test]
    fn adr_states_and_baseline_constraints_are_enforced() {
        let adr = json!({"id":"ADR-001", "kind":"adr", "title":"T", "status":"accepted"});
        let errors = doc::from_meta("", adr, String::new()).unwrap_err();
        assert!(errors.iter().any(|e| e.contains("date")));
        assert!(errors.iter().any(|e| e.contains("decision")));
        let adr = json!({"id":"ADR-001", "kind":"adr", "title":"T", "status":"superseded", "superseded_by":"ADR-001"});
        assert!(doc::from_meta("", adr, String::new()).is_err());
        let mut m = graph(); m["id"] = json!("proposal"); m["scenario"] = json!("to-be"); m["baseline"] = json!("base");
        assert!(!check_baseline(&m, |_| Some(json!({"scenario":"to-be", "level":"container"}))).is_empty());
        assert!(!check_baseline(&m, |_| Some(json!({"scenario":"as-is", "level":"context"}))).is_empty());
        assert!(check_baseline(&m, |_| Some(graph())).is_empty());
    }

    #[test]
    fn semantic_diff_tracks_additions_removals_fields_and_ignores_array_order() {
        let mut a = graph();
        let mut second = a["nodes"][0].clone(); second["id"] = json!("api");
        a["nodes"].as_array_mut().unwrap().push(second);
        a["relationships"] = json!([{"id":"sql", "source":"api", "target":"db", "label":"SQL"}]);
        let before = doc::from_meta("", a.clone(), String::new()).unwrap();
        a["nodes"].as_array_mut().unwrap().reverse();
        assert!(diff(&before, &doc::from_meta("", a.clone(), String::new()).unwrap()).is_empty());
        a["nodes"].as_array_mut().unwrap().retain(|n| n["id"] != "db");
        a["relationships"] = json!([]); a["environment"] = json!("prod");
        let after = doc::from_meta("", a, String::new()).unwrap();
        let delta = diff(&before, &after);
        assert!(delta.iter().any(|c| c.scope == "node" && c.id == "db" && c.change == "removed"));
        assert!(delta.iter().any(|c| c.scope == "relationship" && c.id == "sql" && c.change == "removed"));
        assert!(delta.iter().any(|c| c.fields == vec!["environment"]));
        assert!(diff(&after, &before).iter().any(|c| c.id == "db" && c.change == "added"));
    }

    #[test]
    fn typed_relationships_and_palette_components_are_validated_and_reviewed() {
        let mut m = graph();
        m["nodes"][0]["component"] = json!("postgresql-primary");
        m["nodes"][0]["properties"] = json!({"port": 5432, "wal_archiving": true});
        m["nodes"][0]["facts"] = json!({});
        let mut api = json!({"id":"api", "name":"API", "element_type":"container", "position":{"x":300,"y":0}, "component":"nodejs-api"});
        api["facts"] = json!({"owner_team":"T"});
        m["nodes"].as_array_mut().unwrap().push(api);
        m["relationships"] = json!([{"id":"sql", "source":"api", "target":"db", "label":"SQL", "kind":"database", "port":5432, "encrypted":false, "criticality":"critical"}]);
        assert!(validate(&m).is_empty(), "{:?}", validate(&m));
        // Extended semantics (Stratum 3.0 §11.8): kind, environment, provenance and note are validated.
        let mut rich = m.clone();
        for (field, value) in [("kind", json!("writes")), ("environment", json!("prod")), ("evidence", json!("discovered")), ("note", json!("Solo in scrittura"))] {
            rich["relationships"][0][field] = value;
        }
        assert!(validate(&rich).is_empty(), "{:?}", validate(&rich));
        for (field, value) in [("kind", json!("telepathy")), ("port", json!(70000)), ("criticality", json!("huge")), ("protocol", json!("x".repeat(101))),
            ("environment", json!("moon")), ("evidence", json!("rumour")), ("note", json!("x".repeat(501)))] {
            let mut bad = m.clone(); bad["relationships"][0][field] = value;
            assert!(!validate(&bad).is_empty(), "{field}");
        }
        let mut bad = m.clone(); bad["nodes"][0]["properties"]["port"] = json!("5432");
        assert!(!validate(&bad).is_empty());
        let index = Index::rebuild(std::path::Path::new(":memory:"), &[]).unwrap();
        m["environment"] = json!("prod");
        let findings = review(&m, &index).unwrap();
        // The palette type makes the database rules apply even without declared facts.
        assert!(findings.iter().any(|f| f.rule == "restore" && f.node_id == "db" && f.evidence == "missing"));
        assert!(findings.iter().any(|f| f.rule == "unencrypted-link" && f.relationship_id.as_deref() == Some("sql") && f.severity == "critical"));
        assert!(!findings.iter().any(|f| f.rule == "unmonitored"), "monitoring not modelled: no noise");
        m["nodes"].as_array_mut().unwrap().push(json!({"id":"prom", "name":"Prometheus", "element_type":"container", "position":{"x":0,"y":300}, "component":"prometheus"}));
        m["relationships"].as_array_mut().unwrap().push(json!({"id":"scrape", "source":"prom", "target":"api", "label":"scrape", "kind":"monitoring"}));
        let findings = review(&m, &index).unwrap();
        assert!(findings.iter().any(|f| f.rule == "unmonitored" && f.node_id == "db"));
        assert!(!findings.iter().any(|f| f.rule == "unmonitored" && f.node_id == "api"));
    }

    #[test]
    fn snapshots_are_immutable_and_promotion_needs_implementation_verification_and_an_adr() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        workspace::create(root, "T", WorkspaceKind::Personal, false).unwrap();
        let open = || workspace::open(root).unwrap();
        let ws = open();
        save(root, &ws.index, request(graph())).unwrap(); drop(ws);
        let ws = open();
        let snap = snapshot(root, &ws.index, "arch-demo", "2026-12-15").unwrap();
        assert_eq!(snap.id, "arch-demo-snap-1"); drop(ws);
        let ws = open();
        assert_eq!(snapshot(root, &ws.index, "arch-demo", "2026-12-15").unwrap().id, "arch-demo-snap-2");
        assert!(snapshot(root, &ws.index, "arch-demo-snap-1", "2026-12-15").is_err(), "no snapshot of a snapshot"); drop(ws);
        let ws = open();
        let s = ws.index.get("arch-demo-snap-1").unwrap().unwrap();
        let mut edit = request(s.meta.clone()); edit.original_id = Some(s.id.clone()); edit.base_revision = Some(s.revision.clone());
        edit.meta["environment"] = json!("prod");
        assert!(save(root, &ws.index, edit).unwrap_err()[0].contains("immutabile"));
        let mut forged = graph(); forged["id"] = json!("forged"); forged["snapshot_of"] = json!("arch-demo"); forged["snapshot_date"] = json!("2026-12-15");
        assert!(save(root, &ws.index, request(forged)).is_err());

        // Two alternatives on the live AS-IS; one on the snapshot.
        let branch = |id: &str, base: &str| { let mut b = graph(); b["id"] = json!(id); b["scenario"] = json!("to-be"); b["baseline"] = json!(base); b };
        let mut a = branch("tobe-a", "arch-demo"); a["nodes"][0]["facts"]["replicas"] = json!(3); a["nodes"][0]["name"] = json!("Database HA");
        save(root, &ws.index, request(a)).unwrap();
        save(root, &ws.index, request(branch("tobe-b", "arch-demo"))).unwrap();
        save(root, &ws.index, request(branch("tobe-c", "arch-demo-snap-1"))).unwrap();
        let mut forged = branch("tobe-d", "arch-demo"); forged["branch_status"] = json!("promoted");
        assert!(save(root, &ws.index, request(forged)).is_err()); drop(ws);

        let ws = open();
        let err = promote(root, &ws.index, "tobe-a", "2026-12-20").unwrap_err().join(" ");
        assert!(err.contains("implemented_on") && err.contains("verified_on") && err.contains("ADR"), "{err}");
        let a = ws.index.get("tobe-a").unwrap().unwrap();
        let mut done = request(a.meta.clone()); done.original_id = Some(a.id.clone()); done.base_revision = Some(a.revision.clone());
        done.meta["implemented_on"] = json!("2026-12-18"); done.meta["verified_on"] = json!("2026-12-19");
        save(root, &ws.index, done).unwrap();
        let adr = json!({"id":"ADR-001", "kind":"adr", "title":"HA", "status":"proposed", "architectures":["tobe-a"]});
        save(root, &ws.index, request(adr)).unwrap(); drop(ws);
        let ws = open();
        assert!(promote(root, &ws.index, "tobe-a", "2026-12-20").unwrap_err()[0].contains("ADR"), "a proposed ADR is not an approval");
        let d = ws.index.get("ADR-001").unwrap().unwrap();
        let mut accept = request(d.meta.clone()); accept.original_id = Some(d.id.clone()); accept.base_revision = Some(d.revision.clone());
        accept.meta["status"] = json!("accepted"); accept.meta["date"] = json!("2026-12-19"); accept.meta["decision"] = json!("Tre repliche");
        save(root, &ws.index, accept).unwrap(); drop(ws);

        let ws = open();
        let before = ws.index.get("arch-demo").unwrap().unwrap();
        let p = promote(root, &ws.index, "tobe-a", "2026-12-20").unwrap();
        assert_eq!((p.baseline.as_str(), p.snapshot.as_str(), p.rebased.clone()), ("arch-demo", "arch-demo-snap-3", vec!["tobe-b".to_string()]));
        drop(ws);
        let ws = open();
        assert!(ws.issues.is_empty(), "{:?}", ws.issues);
        let live = ws.index.get("arch-demo").unwrap().unwrap();
        assert_eq!(live.meta["nodes"][0]["name"], "Database HA");
        assert_eq!(live.meta["promoted_from"], "tobe-a");
        assert_eq!(ws.index.get("arch-demo-snap-3").unwrap().unwrap().meta["nodes"], before.meta["nodes"], "old AS-IS frozen");
        assert_eq!(ws.index.get("tobe-b").unwrap().unwrap().meta["baseline"], "arch-demo-snap-3");
        assert_eq!(ws.index.get("tobe-c").unwrap().unwrap().meta["baseline"], "arch-demo-snap-1", "branches on older snapshots keep them");
        let promoted = ws.index.get("tobe-a").unwrap().unwrap();
        assert_eq!(promoted.meta["branch_status"], "promoted");
        // The promoted branch still compares against the AS-IS it replaced.
        assert!(compare(&ws.index, "tobe-a").unwrap().changes.iter().any(|c| c.id == "db"));
        let mut again = request(promoted.meta.clone()); again.original_id = Some(promoted.id.clone()); again.base_revision = Some(promoted.revision);
        again.meta["title"] = json!("x");
        assert!(save(root, &ws.index, again).is_err());
        assert!(promote(root, &ws.index, "tobe-a", "2026-12-21").is_err());
    }

    #[test]
    fn comparison_reports_risks_introduced_and_resolved() {
        let dir = tempfile::tempdir().unwrap();
        workspace::create(dir.path(), "T", WorkspaceKind::Personal, false).unwrap();
        let ws = workspace::open(dir.path()).unwrap();
        let mut base = graph(); base["environment"] = json!("prod");
        save(dir.path(), &ws.index, request(base.clone())).unwrap();
        let mut tobe = base; tobe["id"] = json!("tobe"); tobe["scenario"] = json!("to-be"); tobe["baseline"] = json!("arch-demo");
        tobe["nodes"][0]["facts"]["replicas"] = json!(2);
        tobe["nodes"].as_array_mut().unwrap().push(json!({"id":"api", "name":"API", "element_type":"container", "position":{"x":300,"y":0}, "facts":{"asset_type":"service", "resource_limits":false, "owner_team":"T"}}));
        save(dir.path(), &ws.index, request(tobe)).unwrap(); drop(ws);
        let ws = workspace::open(dir.path()).unwrap();
        let c = compare(&ws.index, "tobe").unwrap();
        assert!(c.resolved.iter().any(|f| f.rule == "redundancy"));
        assert!(c.introduced.iter().any(|f| f.rule == "resource-limits" && f.node_id == "api"));
        assert!(!c.introduced.iter().any(|f| f.rule == "restore"), "unchanged findings are neither introduced nor resolved");
    }

    #[test]
    fn invalid_architecture_references_propagate_to_proposals_and_adrs() {
        let dir = tempfile::tempdir().unwrap();
        workspace::create(dir.path(), "T", WorkspaceKind::Personal, false).unwrap();
        let mut m = graph(); m["nodes"][0]["asset_id"] = json!("missing");
        std::fs::write(dir.path().join("base.md"), doc::render(&m, "")).unwrap();
        m["id"] = json!("proposal"); m["nodes"][0].as_object_mut().unwrap().remove("asset_id");
        m["scenario"] = json!("to-be"); m["baseline"] = json!("arch-demo");
        std::fs::write(dir.path().join("proposal.md"), doc::render(&m, "")).unwrap();
        let adr = json!({"id":"ADR-001", "kind":"adr", "title":"T", "status":"proposed", "architectures":["proposal"]});
        std::fs::write(dir.path().join("decision.md"), doc::render(&adr, "")).unwrap();
        let ws = workspace::open(dir.path()).unwrap();
        assert_eq!(ws.issues.len(), 3); assert!(ws.index.list("architecture").unwrap().is_empty());
        assert!(ws.index.list("adr").unwrap().is_empty());
    }

    #[test]
    fn optional_node_dimensions_are_validated_and_ignored_by_semantic_diff() {
        let mut a = graph();
        a["nodes"][0]["width"] = json!(300);
        a["nodes"][0]["height"] = json!(150);
        assert!(validate(&a).is_empty(), "{:?}", validate(&a));
        let before = doc::from_meta("", graph(), String::new()).unwrap();
        let after = doc::from_meta("", a.clone(), String::new()).unwrap();
        assert!(diff(&before, &after).is_empty(), "resizing a box is visual layout, not a semantic change");
        a["nodes"][0]["width"] = json!(40);
        assert!(validate(&a).iter().any(|e| e.contains("width")));
        a["nodes"][0]["width"] = json!(260);
        a["nodes"][0]["height"] = json!(900);
        assert!(validate(&a).iter().any(|e| e.contains("height")));
    }

    fn grouped() -> Value {
        let mut a = graph();
        a["groups"] = json!([
            {"id":"aws", "name":"AWS", "kind":"cloud", "position":{"x":-40,"y":-80}, "width":900, "height":600},
            {"id":"eks", "name":"EKS prod", "kind":"cluster", "parent":"aws", "position":{"x":-20,"y":-50}, "width":700, "height":400},
            {"id":"ns", "name":"orders", "kind":"namespace", "parent":"eks", "position":{"x":0,"y":-20}, "width":400, "height":200}]);
        a["nodes"][0]["group"] = json!("ns");
        a
    }

    #[test]
    fn groups_nest_by_kind_without_cycles() {
        let a = grouped();
        assert!(validate(&a).is_empty(), "{:?}", validate(&a));
        // A namespace lives in a cluster, never directly in a cloud.
        let mut wrong = grouped(); wrong["groups"][2]["parent"] = json!("aws");
        assert!(validate(&wrong).iter().any(|e| e.contains("namespace non può stare in un gruppo cloud")));
        let mut cycle = grouped(); cycle["groups"][0]["kind"] = json!("boundary"); cycle["groups"][0]["parent"] = json!("ns");
        cycle["groups"][2]["kind"] = json!("boundary"); cycle["groups"][1]["kind"] = json!("boundary");
        assert!(validate(&cycle).iter().any(|e| e.contains("ciclo")));
        let mut missing = grouped(); missing["nodes"][0]["group"] = json!("nowhere");
        assert!(validate(&missing).iter().any(|e| e.contains("group inesistente")));
        let mut clash = grouped(); clash["groups"][2]["id"] = json!("db"); clash["nodes"][0]["group"] = json!("db");
        assert!(validate(&clash).iter().any(|e| e.contains("id non valido o duplicato")));
        let mut tiny = grouped(); tiny["groups"][0]["width"] = json!(10);
        assert!(validate(&tiny).iter().any(|e| e.contains("dimensioni")));
        let mut kind = grouped(); kind["groups"][0]["kind"] = json!("galaxy");
        assert!(validate(&kind).iter().any(|e| e.contains("kind non valido")));
    }

    #[test]
    fn moving_or_folding_a_group_is_layout_but_regrouping_is_a_change() {
        let before = doc::from_meta("", grouped(), String::new()).unwrap();
        let mut moved = grouped();
        moved["groups"][1]["position"] = json!({"x": 300, "y": 300});
        moved["groups"][1]["collapsed"] = json!(true);
        moved["groups"][1]["width"] = json!(800);
        assert!(diff(&before, &doc::from_meta("", moved, String::new()).unwrap()).is_empty());
        let mut regrouped = grouped();
        regrouped["nodes"][0]["group"] = json!("eks");
        regrouped["groups"][2]["name"] = json!("payments");
        let changes = diff(&before, &doc::from_meta("", regrouped, String::new()).unwrap());
        assert!(changes.iter().any(|c| c.scope == "node" && c.fields == ["group"]), "{changes:?}");
        assert!(changes.iter().any(|c| c.scope == "group" && c.id == "ns" && c.fields == ["name"]), "{changes:?}");
        assert!(!changes.iter().any(|c| c.scope == "architecture"));
    }
}
