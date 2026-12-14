//! File-backed C4 views, semantic comparison and contextual design review.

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
    nodes: Vec<Node>,
    relationships: Vec<Relationship>,
}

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
    if graph.nodes.len() > 500 || graph.relationships.len() > 2000 {
        errors.push("limite per vista: 500 nodi, 2000 relazioni".into());
    }
    let mut ids = HashSet::new();
    for node in &graph.nodes {
        let prefix = format!("nodes.{}", node.id);
        if !crate::edit::safe_id(&node.id) || !ids.insert(node.id.as_str()) {
            errors.push(format!("{prefix}: id non valido o duplicato"));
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

#[derive(Debug, Serialize)]
pub struct Finding {
    node_id: String,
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
        let value = |key: &str| facts.get(key).filter(|v| !v.is_null()).unwrap_or(&inventory[key]);
        let provenance = |key: &str| {
            if facts.get(key).is_some_and(|v| !v.is_null()) { "declared" }
            else if inventory.get(key).is_some_and(|v| !v.is_null()) { inventory["evidence"].as_str().unwrap_or("to-verify") }
            else { "missing" }
        };
        let mut add = |rule: &str, level: &str, title: &str, detail: &str, key: &str| {
            findings.push(Finding { node_id: node.id.clone(), rule: rule.into(), severity: level.into(),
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

pub fn compare(index: &Index, id: &str) -> Result<Vec<Change>, String> {
    let proposal = index.get(id)?.ok_or("architettura non trovata")?;
    if proposal.kind != "architecture" || proposal.meta["scenario"] != "to-be" {
        return Err("il confronto richiede un TO-BE salvato".into());
    }
    let base_id = proposal.meta["baseline"].as_str().ok_or("TO-BE senza baseline")?;
    let baseline = index.get(base_id)?.ok_or("baseline non trovata")?;
    if baseline.kind != "architecture" || baseline.meta["scenario"] != "as-is" || baseline.meta["level"] != proposal.meta["level"] {
        return Err("baseline deve essere AS-IS e dello stesso livello C4".into());
    }
    Ok(diff(&baseline, &proposal))
}

fn diff(before: &doc::Doc, after: &doc::Doc) -> Vec<Change> {
    let mut changes = Vec::new();
    for (field, scope) in [("nodes", "node"), ("relationships", "relationship")] {
        let collect = |meta: &Value| -> BTreeMap<String, Value> {
            meta[field].as_array().into_iter().flatten().map(|v| {
                let mut value = v.clone();
                if field == "nodes" { value.as_object_mut().unwrap().remove("position"); }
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
        for field in ["id", "kind", "title", "scenario", "baseline", "nodes", "relationships"] {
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
        assert!(compare(&ws.index, "arch-proposal").unwrap().is_empty(), "layout is not a semantic change");
        assert_eq!(ws.index.get("arch-demo").unwrap().unwrap().meta, base.meta);
        let p = ws.index.get("arch-proposal").unwrap().unwrap();
        let mut update = request(p.meta.clone()); update.original_id = Some(p.id.clone()); update.base_revision = Some(p.revision.clone());
        update.meta["nodes"][0]["facts"]["replicas"] = json!(3);
        save(dir.path(), &ws.index, update).unwrap();
        let mut stale = request(p.meta.clone()); stale.original_id = Some(p.id.clone()); stale.base_revision = Some(p.revision);
        assert!(save(dir.path(), &ws.index, stale).unwrap_err()[0].contains("fuori da Stratum"));
        drop(ws);
        let ws = workspace::open(dir.path()).unwrap();
        assert_eq!(compare(&ws.index, "arch-proposal").unwrap()[0].fields, vec!["facts"]);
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
}
