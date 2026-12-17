//! Disaster Recovery Plan & Recovery Dependency Graph (Stratum 3.0 M7, WP-7.2, SPEC §22.7–22.8).
//!
//! - DR plans live in `dr-plans/<id>.json` inside the workspace (included in workspace backups,
//!   excluded from raw Markdown scanning in `workspace::NOT_DOCUMENTS`).
//! - The Recovery Dependency Graph is derived deterministically from an Architecture view by
//!   inverting operational dependency edges (reusing the same propagation semantics as blast radius)
//!   and grouping nodes into canonical recovery tiers (§22.8).
//! - Users can reorder recovery steps manually; structural hazards (circular dependencies,
//!   bootstrap loops, backup repository depending on the system under recovery, unbacked stateful
//!   nodes, and missing emergency access) are detected explicitly.

use crate::{dr, edit, secrets};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::fs;
use std::path::Path;

/// Lightweight read-only view of an architecture document's frontmatter shared by M7 modules
/// (`recovery`, `drift`, `finops`) without expanding the visibility of `architecture::Graph`.
#[derive(Debug, Clone, Default, Deserialize)]
pub(crate) struct ArchFacts {
    #[serde(default)]
    pub(crate) asset_type: Option<String>,
    #[serde(default)]
    pub(crate) replicas: Option<u64>,
}

#[derive(Debug, Clone, Deserialize)]
pub(crate) struct ArchNode {
    pub(crate) id: String,
    pub(crate) name: String,
    pub(crate) element_type: String,
    #[serde(default)]
    pub(crate) technology: Option<String>,
    #[serde(default)]
    pub(crate) asset_id: Option<String>,
    #[serde(default)]
    pub(crate) component: Option<String>,
    #[serde(default)]
    pub(crate) facts: ArchFacts,
    #[serde(default)]
    pub(crate) properties: Option<Value>,
}

#[derive(Debug, Clone, Deserialize)]
pub(crate) struct ArchRel {
    pub(crate) source: String,
    pub(crate) target: String,
    #[serde(default)]
    pub(crate) kind: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub(crate) struct ArchGraph {
    #[serde(default)]
    pub(crate) nodes: Vec<ArchNode>,
    #[serde(default)]
    pub(crate) relationships: Vec<ArchRel>,
}

pub const DR_PLANS_DIR: &str = "dr-plans";

pub const RECOVERY_STRATEGIES: &[&str] = &[
    "backup-restore",
    "pilot-light",
    "warm-standby",
    "multi-site-active-active",
];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct RecoveryStep {
    pub id: String,
    pub phase: String,
    pub title: String,
    #[serde(default)]
    pub owner: String,
    #[serde(default)]
    pub verification: String,
    #[serde(default)]
    pub rollback: String,
    #[serde(default)]
    pub estimated_minutes: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub node_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DrPlan {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub scope: String,
    #[serde(default)]
    pub disaster_scenario: String,
    #[serde(default)]
    pub business_impact: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub architecture_id: Option<String>,
    #[serde(default)]
    pub services: Vec<String>,
    pub rto_target_minutes: f64,
    pub rpo_target_minutes: f64,
    pub recovery_strategy: String,
    #[serde(default)]
    pub trigger: String,
    #[serde(default)]
    pub decision_authority: String,
    #[serde(default)]
    pub owner: String,
    #[serde(default)]
    pub contacts: Vec<String>,
    #[serde(default)]
    pub backup_strategies: Vec<String>,
    #[serde(default)]
    pub recovery_environment: String,
    #[serde(default)]
    pub emergency_access_documented: bool,
    #[serde(default)]
    pub communication_plan: String,
    #[serde(default)]
    pub failback_plan: String,
    #[serde(default)]
    pub lessons_learned: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_reviewed: Option<String>,
    /// Optional manual ordering of architecture node IDs overriding the derived order (§22.8).
    #[serde(default)]
    pub custom_order: Vec<String>,
    #[serde(default)]
    pub steps: Vec<RecoveryStep>,
}

#[derive(Debug, Clone, Serialize)]
pub struct RecoveryNode {
    pub order: usize,
    pub node_id: String,
    pub name: String,
    pub component: String,
    pub tier: u8,
    pub tier_label: &'static str,
    pub asset_id: Option<String>,
    pub depends_on: Vec<String>,
    pub required_by: Vec<String>,
    pub stateful: bool,
    pub backup_strategy_ids: Vec<String>,
    pub backup_status: String,
    pub manual_override: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct RecoveryHazard {
    pub severity: &'static str,
    pub kind: &'static str,
    pub message: String,
    pub recommendation: String,
    pub nodes: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct RecoveryGraph {
    pub architecture_id: String,
    pub architecture_title: String,
    pub nodes: Vec<RecoveryNode>,
    pub cycles: Vec<Vec<String>>,
    pub hazards: Vec<RecoveryHazard>,
    pub manual_order_active: bool,
}

fn io_err(e: std::io::Error) -> String {
    e.to_string()
}

pub fn default_plan(id: &str, title: &str) -> DrPlan {
    DrPlan {
        id: id.into(),
        title: title.into(),
        scope: "Servizi core applicativi e database di produzione".into(),
        disaster_scenario: "Perdita completa della regione primaria o corruzione logica del database".into(),
        business_impact: "Interruzione dell'operatività dei servizi critici".into(),
        architecture_id: None,
        services: vec![],
        rto_target_minutes: 60.0,
        rpo_target_minutes: 15.0,
        recovery_strategy: "backup-restore".into(),
        trigger: "Indisponibilità confermata > 15 min senza mitigazione HA o perdita dati verificata".into(),
        decision_authority: "Incident Commander + Engineering Manager".into(),
        owner: "Platform / SRE Lead".into(),
        contacts: vec!["On-call SRE".into(), "DBA Lead".into(), "Stakeholder Business".into()],
        backup_strategies: vec![],
        recovery_environment: "Regione secondaria / cluster DR isolato".into(),
        emergency_access_documented: false,
        communication_plan: "Aggiornamenti ogni 30 minuti su canale incident e status page".into(),
        failback_plan: "Sincronizzazione dati verso ambiente primario, smoke test e switch DNS controllato".into(),
        lessons_learned: String::new(),
        last_reviewed: None,
        custom_order: vec![],
        steps: default_steps(),
    }
}

pub fn default_steps() -> Vec<RecoveryStep> {
    let rows = [
        ("step-01", "network", "Ripristino rete, VPC, DNS e connettività", "Network / Platform", "Risoluzione DNS e routing verso subnet DR attivi", 10),
        ("step-02", "identity-infra", "Accessi di emergenza (break-glass) e identità infrastrutturale", "Security / Platform", "Accesso amministrativo verificato senza dipendere dall'IdP primario", 5),
        ("step-03", "secrets", "Ripristino secret, chiavi KMS e certificati TLS", "Security / SRE", "Certificati validi e secret di avvio disponibili nel secret store", 10),
        ("step-04", "storage", "Provisioning storage persistente e verifica integrità repository backup", "Platform", "Checksum e disponibilità dei backup confermati", 10),
        ("step-05", "databases", "Restore database primari e verifica integrità/checksum", "DBA / SRE", "Conteggi, integrità referenziale e checkpoint confermati", 20),
        ("step-06", "identity-app", "Avvio servizi di identità (es. Keycloak / OIDC)", "IAM / Platform", "Endpoint OIDC discovery e JWKS raggiungibili", 10),
        ("step-07", "messaging", "Avvio broker messaggi e cache (definitions/topology)", "Platform", "Code, exchange e policy applicate", 5),
        ("step-08", "core-services", "Avvio servizi applicativi core e worker", "Application / SRE", "Readiness probe verdi su tutti i Pod", 10),
        ("step-09", "verification", "Smoke test tecnici e validazione funzionale di business", "SRE + Product", "Flussi critici verificati end-to-end", 10),
        ("step-10", "traffic", "Ripristino traffico esterno (DNS / Load Balancer) e monitoraggio", "SRE", "Error rate e latenza entro SLO", 5),
    ];
    rows.into_iter()
        .map(|(id, phase, title, owner, verification, estimated_minutes)| RecoveryStep {
            id: id.into(),
            phase: phase.into(),
            title: title.into(),
            owner: owner.into(),
            verification: verification.into(),
            rollback: "Sospendere il cutover traffico e mantenere pagina di manutenzione".into(),
            estimated_minutes,
            node_id: None,
        })
        .collect()
}

fn collect_strings<'a>(v: &'a Value, out: &mut Vec<&'a str>) {
    match v {
        Value::String(s) => out.push(s.as_str()),
        Value::Array(arr) => {
            for item in arr {
                collect_strings(item, out);
            }
        }
        Value::Object(map) => {
            for item in map.values() {
                collect_strings(item, out);
            }
        }
        _ => {}
    }
}

pub(crate) fn scan_value_secrets(path: &str, value: &Value) -> Vec<crate::infra::Lint> {
    let mut hits = Vec::new();
    if let Ok(serialized) = serde_json::to_string_pretty(value) {
        hits.extend(secrets::scan(path, &serialized));
    }
    let mut strings = Vec::new();
    collect_strings(value, &mut strings);
    if !strings.is_empty() {
        let joined = strings.join("\n");
        hits.extend(secrets::scan(path, &joined));
    }
    hits
}

pub fn validate_plan(plan: &DrPlan) -> Result<(), String> {
    if !edit::safe_id(&plan.id) || !plan.id.starts_with("DRP-") {
        return Err("l'id del piano DR deve avere formato DRP-<NNN> (es. DRP-001)".into());
    }
    if plan.title.trim().is_empty() || plan.title.len() > 200 {
        return Err("titolo del piano DR obbligatorio (max 200 caratteri)".into());
    }
    if !RECOVERY_STRATEGIES.contains(&plan.recovery_strategy.as_str()) {
        return Err(format!("recovery_strategy non valida: {}", plan.recovery_strategy));
    }
    if !plan.rto_target_minutes.is_finite() || plan.rto_target_minutes <= 0.0 {
        return Err("rto_target_minutes deve essere maggiore di zero".into());
    }
    if !plan.rpo_target_minutes.is_finite() || plan.rpo_target_minutes < 0.0 {
        return Err("rpo_target_minutes deve essere non negativo".into());
    }
    if let Some(d) = plan.last_reviewed.as_deref().filter(|s| !s.is_empty()) {
        if !edit::is_date(d) {
            return Err("last_reviewed deve avere formato YYYY-MM-DD".into());
        }
    }
    let value = serde_json::to_value(plan).map_err(|e| e.to_string())?;
    let secret_hits = scan_value_secrets(&format!("{DR_PLANS_DIR}/{}.json", plan.id), &value);
    if !secret_hits.is_empty() {
        return Err(format!(
            "salvataggio bloccato: possibile segreto nel piano DR (riga {}: {})",
            secret_hits[0].line, secret_hits[0].message
        ));
    }
    Ok(())
}

pub fn list_plans(root: &Path) -> Result<Vec<DrPlan>, String> {
    let dir = root.join(DR_PLANS_DIR);
    if !dir.is_dir() {
        return Ok(Vec::new());
    }
    let mut plans = Vec::new();
    let mut entries: Vec<_> = fs::read_dir(&dir).map_err(io_err)?.collect::<Result<_, _>>().map_err(io_err)?;
    entries.sort_by_key(|e| e.file_name());
    for entry in entries {
        let p = entry.path();
        if p.extension().and_then(|e| e.to_str()) != Some("json") {
            continue;
        }
        if let Ok(text) = fs::read_to_string(&p) {
            if let Ok(plan) = serde_json::from_str::<DrPlan>(&text) {
                plans.push(plan);
            }
        }
    }
    Ok(plans)
}

#[cfg(test)]
pub fn load_plan(root: &Path, id: &str) -> Result<DrPlan, String> {
    if !edit::safe_id(id) {
        return Err("id piano DR non valido".into());
    }
    let path = root.join(DR_PLANS_DIR).join(format!("{id}.json"));
    let text = fs::read_to_string(&path).map_err(|_| format!("piano DR '{id}' non trovato"))?;
    serde_json::from_str(&text).map_err(|e| format!("piano DR non valido: {e}"))
}

pub fn save_plan(root: &Path, plan: DrPlan) -> Result<DrPlan, String> {
    validate_plan(&plan)?;
    let dir = root.join(DR_PLANS_DIR);
    fs::create_dir_all(&dir).map_err(io_err)?;
    let json = serde_json::to_string_pretty(&plan).map_err(|e| e.to_string())?;
    edit::write_atomic(&dir.join(format!("{}.json", plan.id)), &json)?;
    Ok(plan)
}

pub fn delete_plan(root: &Path, id: &str) -> Result<(), String> {
    if !edit::safe_id(id) {
        return Err("id piano DR non valido".into());
    }
    let path = root.join(DR_PLANS_DIR).join(format!("{id}.json"));
    if path.is_file() {
        fs::remove_file(path).map_err(io_err)?;
    }
    Ok(())
}

// ------------------------------------------------------------------ Recovery Dependency Graph (§22.8)

/// Canonical infrastructure recovery tier (1 = restored first, 8 = restored last).
fn classify_tier(node: &ArchNode) -> (u8, &'static str, bool) {
    let comp = node.component.as_deref().unwrap_or("").to_ascii_lowercase();
    let tech = node.technology.as_deref().unwrap_or("").to_ascii_lowercase();
    let atype = node.facts.asset_type.as_deref().unwrap_or("").to_ascii_lowercase();
    let hay = format!("{comp} {tech} {atype} {}", node.name.to_ascii_lowercase());

    if matches!(atype.as_str(), "network")
        || ["vpc", "subnet", "dns", "coredns", "nat", "vpn", "route53", "networkpolicy"]
            .iter()
            .any(|k| hay.contains(k))
    {
        return (1, "Rete e DNS", false);
    }
    if ["keycloak", "oidc", "oauth", "saml", "idp"]
        .iter()
        .any(|k| hay.contains(k))
    {
        return (5, "Servizi di Identità", true);
    }
    if ["vault", "secret", "kms", "cert-manager", "external-secrets", "aws-iam", "ca "]
        .iter()
        .any(|k| hay.contains(k))
    {
        return (2, "Identità infrastrutturale e Secret", true);
    }
    if matches!(atype.as_str(), "storage" | "cluster")
        || ["k8s-cluster", "control-plane", "eks", "aks", "gke", "storageclass", "k8s-pv", "pvc", "ebs", "efs", "s3", "minio", "nas"]
            .iter()
            .any(|k| hay.contains(k))
    {
        return (3, "Storage e Cluster", true);
    }
    if matches!(atype.as_str(), "database")
        || ["postgres", "mongo", "mysql", "mariadb", "oracle", "rds", "aurora", "database", "cnpg"]
            .iter()
            .any(|k| hay.contains(k))
    {
        return (4, "Database", true);
    }
    if ["keycloak", "oidc", "oauth", "saml", "identity", "idp", "auth"]
        .iter()
        .any(|k| hay.contains(k))
    {
        return (5, "Servizi di Identità", true);
    }
    if matches!(atype.as_str(), "queue" | "cache")
        || ["rabbitmq", "kafka", "redis", "memcached", "nats", "sqs", "broker"]
            .iter()
            .any(|k| hay.contains(k))
    {
        return (6, "Messaging e Cache", true);
    }
    if matches!(atype.as_str(), "gateway")
        || ["ingress", "gateway", "cdn", "cloudfront", "alb", "nlb", "loadbalancer", "nginx", "frontend", "web", "spa"]
            .iter()
            .any(|k| hay.contains(k))
    {
        return (8, "Edge, Ingress e Applicazioni dipendenti", false);
    }
    (7, "Servizi Core e Workload", false)
}

/// Relationship kinds that do NOT create a restore-order dependency (telemetry/backup/control).
const NON_DEPENDENCY_RELATIONS: &[&str] = &["monitoring", "telemetry", "logs", "backup", "controls"];

/// Derives the Recovery Dependency Graph from an Architecture document and workspace backup strategies.
pub fn derive_recovery_graph(
    arch_id: &str,
    arch_title: &str,
    arch_meta: &Value,
    strategies: &[(String, Value)],
    assessments: &HashMap<String, dr::Assessment>,
    custom_order: &[String],
    emergency_access_documented: bool,
) -> Result<RecoveryGraph, String> {
    let graph: ArchGraph =
        serde_json::from_value(arch_meta.clone()).map_err(|e| format!("architettura non leggibile: {e}"))?;

    let node_by_id: HashMap<&str, &ArchNode> = graph.nodes.iter().map(|n| (n.id.as_str(), n)).collect();
    let mut deps: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
    let mut rev: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
    for n in &graph.nodes {
        deps.insert(n.id.clone(), BTreeSet::new());
        rev.insert(n.id.clone(), BTreeSet::new());
    }

    // Invert operational dependency edges: if `source` calls/reads/depends_on/authenticates `target`,
    // then `source` depends on `target`, so `target` MUST be restored before `source`.
    for edge in &graph.relationships {
        if !node_by_id.contains_key(edge.source.as_str()) || !node_by_id.contains_key(edge.target.as_str()) {
            continue;
        }
        let kind = edge.kind.as_deref().unwrap_or("dependency");
        if NON_DEPENDENCY_RELATIONS.contains(&kind) {
            continue;
        }
        match kind {
            // `containment` / `deployment` / `management`: source hosts/contains target -> source must exist before target!
            "containment" | "deployment" | "management" | "schedules" => {
                deps.entry(edge.target.clone()).or_default().insert(edge.source.clone());
                rev.entry(edge.source.clone()).or_default().insert(edge.target.clone());
            }
            // `routing` / `http` / `tcp` / `database` / `messaging` / `authentication` / `authorization` / `secret` / `storage` / `dependency` / `reads` / `writes` / `publishes` / `consumes` / `trusts` / `restores_from`:
            // source depends on target -> target must be restored before source.
            _ => {
                deps.entry(edge.source.clone()).or_default().insert(edge.target.clone());
                rev.entry(edge.target.clone()).or_default().insert(edge.source.clone());
            }
        }
    }

    let cycles = detect_cycles(&deps);

    // Tier classification
    let tiers: HashMap<&str, (u8, &'static str, bool)> = graph
        .nodes
        .iter()
        .map(|n| (n.id.as_str(), classify_tier(n)))
        .collect();

    // Kahn topological sort with tier + id deterministic priority
    let mut in_deg: HashMap<String, usize> = deps.iter().map(|(k, v)| (k.clone(), v.len())).collect();
    let mut ready: Vec<String> = in_deg.iter().filter(|(_, &deg)| deg == 0).map(|(k, _)| k.clone()).collect();
    let sort_ready = |list: &mut Vec<String>| {
        list.sort_by(|a, b| {
            let ta = tiers.get(a.as_str()).map(|x| x.0).unwrap_or(9);
            let tb = tiers.get(b.as_str()).map(|x| x.0).unwrap_or(9);
            ta.cmp(&tb).then_with(|| a.cmp(b))
        });
    };
    sort_ready(&mut ready);

    let mut ordered_ids: Vec<String> = Vec::with_capacity(graph.nodes.len());
    let mut visited: HashSet<String> = HashSet::new();
    while !ready.is_empty() {
        let cur = ready.remove(0);
        if !visited.insert(cur.clone()) {
            continue;
        }
        ordered_ids.push(cur.clone());
        if let Some(dependents) = rev.get(&cur) {
            for dep in dependents {
                if let Some(deg) = in_deg.get_mut(dep) {
                    *deg = deg.saturating_sub(1);
                    if *deg == 0 && !visited.contains(dep) {
                        ready.push(dep.clone());
                    }
                }
            }
            sort_ready(&mut ready);
        }
    }
    // Append any nodes stuck in cycles sorted by tier
    let mut remaining: Vec<String> = graph
        .nodes
        .iter()
        .map(|n| n.id.clone())
        .filter(|id| !visited.contains(id))
        .collect();
    sort_ready(&mut remaining);
    ordered_ids.extend(remaining);

    // Apply manual custom_order if non-empty
    let manual_order_active = !custom_order.is_empty();
    let mut final_order: Vec<String> = Vec::with_capacity(ordered_ids.len());
    let mut placed: HashSet<String> = HashSet::new();
    for id in custom_order {
        if node_by_id.contains_key(id.as_str()) && placed.insert(id.clone()) {
            final_order.push(id.clone());
        }
    }
    for id in ordered_ids {
        if placed.insert(id.clone()) {
            final_order.push(id);
        }
    }

    let pos_of: HashMap<&str, usize> = final_order.iter().enumerate().map(|(i, id)| (id.as_str(), i)).collect();

    // Match backup strategies per node (by asset_id or matching technology)
    let mut hazards: Vec<RecoveryHazard> = Vec::new();
    for cyc in &cycles {
        hazards.push(RecoveryHazard {
            severity: "critical",
            kind: "circular-dependency",
            message: format!("Dipendenza circolare nel grafo di ripristino: {}", cyc.join(" → ")),
            recommendation: "Rompere il ciclo introducendo avvio degradato, credenziali di bootstrap locali o un ordine manuale esplicito.".into(),
            nodes: cyc.clone(),
        });
    }

    let mut result_nodes = Vec::with_capacity(final_order.len());
    let mut has_secrets_or_idp = false;
    for (idx, nid) in final_order.iter().enumerate() {
        let node = node_by_id[nid.as_str()];
        let (tier, tier_label, stateful) = tiers[nid.as_str()];
        if tier == 2 || tier == 5 {
            has_secrets_or_idp = true;
        }
        let matched_strategies: Vec<&(String, Value)> = strategies
            .iter()
            .filter(|(_, m)| {
                let by_asset = node.asset_id.as_deref().is_some_and(|aid| m["asset"].as_str() == Some(aid));
                let by_tech = m["asset"].is_null()
                    && node
                        .technology
                        .as_deref()
                        .zip(m["technology"].as_str())
                        .is_some_and(|(nt, st)| nt.to_ascii_lowercase().contains(&st.to_ascii_lowercase()));
                by_asset || by_tech
            })
            .collect();

        let strategy_ids: Vec<String> = matched_strategies.iter().map(|(id, _)| id.clone()).collect();
        let backup_status = if strategy_ids.is_empty() {
            if stateful { "missing".into() } else { "not-required".into() }
        } else if strategy_ids.iter().any(|id| assessments.get(id).is_some_and(|a| a.status == "verified")) {
            "verified".into()
        } else if let Some(first) = strategy_ids.first().and_then(|id| assessments.get(id)) {
            first.status.clone()
        } else {
            "not-tested".into()
        };

        // Check backup repository self-dependency (§22.8): destination/dependencies mentions this node or a later-restored node
        for (sid, smeta) in &matched_strategies {
            let dest = smeta["destination"].as_str().unwrap_or("").to_ascii_lowercase();
            let dep_lines: Vec<String> = smeta["dependencies"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .map(|s| s.to_ascii_lowercase())
                .collect();
            let combined = format!("{dest} {}", dep_lines.join(" "));
            if !combined.trim().is_empty() {
                // Does the backup destination/dependency reference this node itself or any node restored AFTER this node?
                let self_ref = combined.contains(&node.id.to_ascii_lowercase())
                    || (node.name.len() >= 4 && combined.contains(&node.name.to_ascii_lowercase()))
                    || node.asset_id.as_deref().is_some_and(|aid| combined.contains(&aid.to_ascii_lowercase()));
                if self_ref {
                    hazards.push(RecoveryHazard {
                        severity: "critical",
                        kind: "backup-repo-self-dependency",
                        message: format!(
                            "La strategia {sid} per '{}' dichiara una destinazione/dipendenza che fa riferimento al sistema stesso da ripristinare (§22.8).",
                            node.name
                        ),
                        recommendation: "Spostare il repository di backup su storage/account indipendente dal sistema protetto.".into(),
                        nodes: vec![node.id.clone()],
                    });
                }
                for other in &graph.nodes {
                    if other.id == node.id {
                        continue;
                    }
                    let other_pos = pos_of.get(other.id.as_str()).copied().unwrap_or(0);
                    if other_pos > idx
                        && (combined.contains(&other.id.to_ascii_lowercase())
                            || other.asset_id.as_deref().is_some_and(|aid| combined.contains(&aid.to_ascii_lowercase())))
                    {
                        hazards.push(RecoveryHazard {
                            severity: "high",
                            kind: "bootstrap-dependency",
                            message: format!(
                                "Il ripristino di '{}' ({sid}) richiede '{}' che risulta pianificato in una fase successiva (step {} vs {}).",
                                node.name, other.name, other_pos + 1, idx + 1
                            ),
                            recommendation: format!("Ripristinare '{}' prima di '{}' o eliminare la dipendenza di bootstrap.", other.name, node.name),
                            nodes: vec![node.id.clone(), other.id.clone()],
                        });
                    }
                }
            }
        }

        // Check stateful nodes without backup or with unverified/failed backup
        if stateful && strategy_ids.is_empty() && (2..=6).contains(&tier) {
            hazards.push(RecoveryHazard {
                severity: "high",
                kind: "unbacked-stateful",
                message: format!("Componente stateful '{}' ({}) privo di strategia di backup collegata.", node.name, tier_label),
                recommendation: "Creare una strategia BKS-* in Backup & DR e collegarla all'asset corrispondente.".into(),
                nodes: vec![node.id.clone()],
            });
        } else if stateful && matches!(backup_status.as_str(), "not-tested" | "failed" | "outdated") {
            hazards.push(RecoveryHazard {
                severity: if backup_status == "failed" { "critical" } else { "medium" },
                kind: "unverified-backup",
                message: format!("Backup per '{}' in stato '{backup_status}': il ripristino non è dimostrato.", node.name),
                recommendation: "Eseguire e documentare un restore test prima di considerare il piano DR affidabile.".into(),
                nodes: vec![node.id.clone()],
            });
        }

        // Check if manual custom_order placed this node BEFORE one of its hard dependencies
        let my_deps: Vec<String> = deps.get(nid).into_iter().flatten().cloned().collect();
        for dep_id in &my_deps {
            if let Some(&dep_pos) = pos_of.get(dep_id.as_str()) {
                if dep_pos > idx && cycles.iter().all(|c| !(c.contains(nid) && c.contains(dep_id))) {
                    let dep_name = node_by_id.get(dep_id.as_str()).map(|n| n.name.as_str()).unwrap_or(dep_id);
                    hazards.push(RecoveryHazard {
                        severity: "high",
                        kind: "order-inversion",
                        message: format!(
                            "Ordine manuale invertito: '{}' (step {}) dipende da '{}' (step {}).",
                            node.name, idx + 1, dep_name, dep_pos + 1
                        ),
                        recommendation: format!("Anticipare '{}' prima di '{}' oppure documentare il fallback di avvio.", dep_name, node.name),
                        nodes: vec![nid.clone(), dep_id.clone()],
                    });
                }
            }
        }

        result_nodes.push(RecoveryNode {
            order: idx + 1,
            node_id: node.id.clone(),
            name: node.name.clone(),
            component: node.component.clone().unwrap_or_else(|| node.element_type.clone()),
            tier,
            tier_label,
            asset_id: node.asset_id.clone(),
            depends_on: my_deps,
            required_by: rev.get(nid).into_iter().flatten().cloned().collect(),
            stateful,
            backup_strategy_ids: strategy_ids,
            backup_status,
            manual_override: custom_order.contains(nid),
        });
    }

    if has_secrets_or_idp && !emergency_access_documented {
        hazards.push(RecoveryHazard {
            severity: "medium",
            kind: "missing-emergency-access",
            message: "L'architettura include gestione Secret/IdP ma nel piano DR non è confermato un accesso di emergenza (break-glass) indipendente (§22.8).".into(),
            recommendation: "Documentare le credenziali/procedure break-glass fuori banda (mai in chiaro nel workspace) e spuntare la conferma nel piano.".into(),
            nodes: vec![],
        });
    }

    Ok(RecoveryGraph {
        architecture_id: arch_id.into(),
        architecture_title: arch_title.into(),
        nodes: result_nodes,
        cycles,
        hazards,
        manual_order_active,
    })
}

fn detect_cycles(deps: &BTreeMap<String, BTreeSet<String>>) -> Vec<Vec<String>> {
    let mut state: HashMap<&str, u8> = HashMap::new(); // 0=unvisited, 1=visiting, 2=done
    let mut stack: Vec<String> = Vec::new();
    let mut cycles: Vec<Vec<String>> = Vec::new();
    let mut seen_sigs: HashSet<String> = HashSet::new();

    fn dfs<'a>(
        u: &'a str,
        deps: &'a BTreeMap<String, BTreeSet<String>>,
        state: &mut HashMap<&'a str, u8>,
        stack: &mut Vec<String>,
        cycles: &mut Vec<Vec<String>>,
        seen_sigs: &mut HashSet<String>,
    ) {
        state.insert(u, 1);
        stack.push(u.to_string());
        if let Some(neighbors) = deps.get(u) {
            for v in neighbors {
                match state.get(v.as_str()).copied().unwrap_or(0) {
                    0 => dfs(v.as_str(), deps, state, stack, cycles, seen_sigs),
                    1 => {
                        if let Some(pos) = stack.iter().position(|x| x == v) {
                            let mut cyc = stack[pos..].to_vec();
                            let mut norm = cyc.clone();
                            norm.sort();
                            let sig = norm.join("|");
                            if seen_sigs.insert(sig) {
                                cyc.push(v.clone());
                                cycles.push(cyc);
                            }
                        }
                    }
                    _ => {}
                }
            }
        }
        stack.pop();
        state.insert(u, 2);
    }

    for node in deps.keys() {
        if state.get(node.as_str()).copied().unwrap_or(0) == 0 {
            dfs(node.as_str(), deps, &mut state, &mut stack, &mut cycles, &mut seen_sigs);
        }
    }
    cycles
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn sample_arch() -> Value {
        json!({
            "scenario": "as-is", "level": "container", "environment": "prod", "criticality": "critical",
            "nodes": [
                {"id": "api", "name": "Orders API", "element_type": "container", "component": "nodejs-api", "technology": "Node.js", "position": {"x": 0, "y": 0}},
                {"id": "db", "name": "Orders DB", "element_type": "container", "component": "postgresql", "technology": "PostgreSQL", "asset_id": "asset-pg", "position": {"x": 0, "y": 100}},
                {"id": "net", "name": "Prod VPC", "element_type": "system", "component": "aws-vpc", "technology": "AWS VPC", "position": {"x": 0, "y": 200}},
                {"id": "kc", "name": "Keycloak IAM", "element_type": "container", "component": "keycloak-server", "technology": "Keycloak", "position": {"x": 100, "y": 100}}
            ],
            "relationships": [
                {"id": "r1", "source": "api", "target": "db", "kind": "database", "label": "SQL"},
                {"id": "r2", "source": "api", "target": "kc", "kind": "authentication", "label": "OIDC"},
                {"id": "r3", "source": "kc", "target": "db", "kind": "database", "label": "Realm DB"},
                {"id": "r4", "source": "net", "target": "db", "kind": "containment", "label": "hosts"}
            ]
        })
    }

    #[test]
    fn derives_dependency_ordered_recovery_graph_and_detects_hazards() {
        let strategies = vec![(
            "BKS-001".to_string(),
            json!({
                "id": "BKS-001", "technology": "postgresql", "method": "physical-pitr",
                "asset": "asset-pg", "destination": "local disk on asset-pg",
                "rpo_minutes": 15, "rto_minutes": 30, "frequency_hours": 24, "retention_days": 14, "log_interval_minutes": 5
            }),
        )];
        let g = derive_recovery_graph("ARCH-1", "E-Commerce", &sample_arch(), &strategies, &HashMap::new(), &[], false).unwrap();
        let order: Vec<&str> = g.nodes.iter().map(|n| n.node_id.as_str()).collect();
        // net -> db -> kc -> api
        assert_eq!(order, vec!["net", "db", "kc", "api"]);
        assert!(g.cycles.is_empty());
        assert!(g.hazards.iter().any(|h| h.kind == "backup-repo-self-dependency" && h.severity == "critical"));
        assert!(g.hazards.iter().any(|h| h.kind == "missing-emergency-access"));
        assert!(g.hazards.iter().any(|h| h.kind == "unbacked-stateful" && h.nodes.contains(&"kc".to_string())));

        // Manual inversion warns clearly
        let inv = derive_recovery_graph("ARCH-1", "E-Commerce", &sample_arch(), &strategies, &HashMap::new(), &["api".into(), "db".into()], true).unwrap();
        assert!(inv.manual_order_active);
        assert!(inv.hazards.iter().any(|h| h.kind == "order-inversion"));
    }

    #[test]
    fn detects_circular_dependencies_in_recovery_graph() {
        let cyc_arch = json!({
            "scenario": "as-is", "level": "container", "environment": "prod", "criticality": "high",
            "nodes": [
                {"id": "svc-a", "name": "Service A", "element_type": "container", "technology": "Node.js", "position": {"x": 0, "y": 0}},
                {"id": "svc-b", "name": "Service B", "element_type": "container", "technology": "Node.js", "position": {"x": 100, "y": 0}}
            ],
            "relationships": [
                {"id": "r1", "source": "svc-a", "target": "svc-b", "kind": "http", "label": "calls"},
                {"id": "r2", "source": "svc-b", "target": "svc-a", "kind": "http", "label": "calls back"}
            ]
        });
        let g = derive_recovery_graph("ARCH-CYC", "Cycle", &cyc_arch, &[], &HashMap::new(), &[], true).unwrap();
        assert_eq!(g.cycles.len(), 1);
        assert!(g.hazards.iter().any(|h| h.kind == "circular-dependency"));
    }

    #[test]
    fn plan_crud_persists_and_blocks_secrets() {
        let dir = tempfile::tempdir().unwrap();
        let p = default_plan("DRP-001", "Piano DR Core");
        save_plan(dir.path(), p.clone()).unwrap();
        assert_eq!(list_plans(dir.path()).unwrap().len(), 1);
        assert_eq!(load_plan(dir.path(), "DRP-001").unwrap().title, "Piano DR Core");

        let mut bad = p;
        bad.communication_plan = "api_key: SuperSecretToken12345".into();
        assert!(save_plan(dir.path(), bad).is_err());
    }
}
