//! Capacity Planning & FinOps (Stratum 3.0 M7, WP-7.5, SPEC §26.5–26.6).
//!
//! - Plans persist in `finops/<id>.json` inside the workspace (included in workspace backups).
//! - Epistemic honesty (§26.5, §26.6):
//!   * Every estimate is explicitly marked `estimate` vs `measured` — never presented as real billing.
//!   * Every price line item MUST carry `source`, `region`, `currency` (`EUR`/`USD`), and `price_date`
//!     (`YYYY-MM-DD`); missing provenance is rejected at save time.

use crate::recovery::ArchGraph;
use crate::edit;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::Path;

pub const FINOPS_DIR: &str = "finops";
pub const CURRENCIES: &[&str] = &["EUR", "USD"];
pub const BASIS_VALUES: &[&str] = &["estimate", "measured"];
pub const COST_CATEGORIES: &[&str] = &["compute", "storage", "database", "network", "backup", "observability", "other"];
pub const COST_SCENARIOS: &[&str] = &["as-is", "to-be"];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkloadCapacity {
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub asset_id: Option<String>,
    pub current_replicas: u32,
    pub baseline_rps: f64,
    pub peak_multiplier: f64,
    pub target_utilization_pct: f64,
    pub cpu_per_replica_mcpu: u32,
    pub memory_per_replica_mib: u32,
    pub storage_gb: f64,
    pub storage_growth_gb_month: f64,
    #[serde(default)]
    pub backup_retention_copies: u32,
    /// `estimate` | `measured`
    pub basis: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CostLineItem {
    pub id: String,
    pub category: String,
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub asset_id: Option<String>,
    pub unit: String,
    pub quantity: f64,
    pub unit_price: f64,
    pub currency: String,
    pub region: String,
    pub source: String,
    pub price_date: String,
    /// `estimate` | `measured`
    pub basis: String,
    /// `as-is` | `to-be`
    pub scenario: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CapacityFinopsPlan {
    pub id: String,
    pub title: String,
    pub environment: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub architecture_id: Option<String>,
    pub horizon_months: u32,
    pub currency: String,
    #[serde(default)]
    pub notes: String,
    #[serde(default)]
    pub workloads: Vec<WorkloadCapacity>,
    #[serde(default)]
    pub cost_items: Vec<CostLineItem>,
}

#[derive(Debug, Clone, Serialize)]
pub struct WorkloadEvaluation {
    pub id: String,
    pub name: String,
    pub basis: String,
    pub current_replicas: u32,
    pub recommended_min_replicas: u32,
    pub peak_replicas: u32,
    pub baseline_cpu_cores: f64,
    pub peak_cpu_cores: f64,
    pub baseline_memory_gib: f64,
    pub peak_memory_gib: f64,
    pub projected_storage_gb: f64,
    pub projected_backup_storage_gb: f64,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct PlanEvaluation {
    pub plan_id: String,
    pub horizon_months: u32,
    pub currency: String,
    pub mixed_currencies: Vec<String>,
    pub workloads: Vec<WorkloadEvaluation>,
    pub total_baseline_cpu_cores: f64,
    pub total_peak_cpu_cores: f64,
    pub total_baseline_memory_gib: f64,
    pub total_peak_memory_gib: f64,
    pub total_projected_storage_gb: f64,
    pub as_is_monthly: f64,
    pub to_be_monthly: f64,
    pub monthly_delta: f64,
    pub estimated_monthly: f64,
    pub measured_monthly: f64,
    pub annual_estimate: f64,
    pub by_category_as_is: BTreeMap<String, f64>,
    pub by_category_to_be: BTreeMap<String, f64>,
    pub warnings: Vec<String>,
}

fn io_err(e: std::io::Error) -> String {
    e.to_string()
}

fn round2(v: f64) -> f64 {
    (v * 100.0).round() / 100.0
}

pub fn default_plan(id: &str, title: &str) -> CapacityFinopsPlan {
    CapacityFinopsPlan {
        id: id.into(),
        title: title.into(),
        environment: "prod".into(),
        architecture_id: None,
        horizon_months: 12,
        currency: "EUR".into(),
        notes: "Stime di capacità e costi a scopo di pianificazione (verificare rispetto a metriche e fatturazione reale).".into(),
        workloads: vec![WorkloadCapacity {
            id: "wl-api".into(),
            name: "Core API".into(),
            asset_id: None,
            current_replicas: 2,
            baseline_rps: 120.0,
            peak_multiplier: 2.5,
            target_utilization_pct: 65.0,
            cpu_per_replica_mcpu: 500,
            memory_per_replica_mib: 512,
            storage_gb: 20.0,
            storage_growth_gb_month: 2.0,
            backup_retention_copies: 14,
            basis: "estimate".into(),
        }],
        cost_items: vec![],
    }
}

pub fn validate_plan(plan: &CapacityFinopsPlan) -> Result<(), String> {
    if !edit::safe_id(&plan.id) || !plan.id.starts_with("CAP-") {
        return Err("l'id del piano Capacity/FinOps deve avere formato CAP-<NNN> (es. CAP-001)".into());
    }
    if plan.title.trim().is_empty() || plan.title.len() > 200 {
        return Err("titolo obbligatorio (max 200 caratteri)".into());
    }
    if !crate::doc::ENVIRONMENTS.contains(&plan.environment.as_str()) {
        return Err(format!("ambiente non valido: {}", plan.environment));
    }
    if !(1..=60).contains(&plan.horizon_months) {
        return Err("horizon_months deve essere tra 1 e 60 mesi".into());
    }
    if !CURRENCIES.contains(&plan.currency.as_str()) {
        return Err(format!("valuta non supportata: {} (ammesse: EUR, USD)", plan.currency));
    }
    for w in &plan.workloads {
        if w.name.trim().is_empty() {
            return Err("ogni workload deve avere un nome".into());
        }
        if !BASIS_VALUES.contains(&w.basis.as_str()) {
            return Err(format!("basis workload non valido: {} (ammessi: estimate, measured)", w.basis));
        }
        if !w.peak_multiplier.is_finite() || w.peak_multiplier < 1.0 || w.peak_multiplier > 100.0 {
            return Err(format!("peak_multiplier non valido per '{}' (deve essere 1–100)", w.name));
        }
        if !w.target_utilization_pct.is_finite() || !(10.0..=95.0).contains(&w.target_utilization_pct) {
            return Err(format!("target_utilization_pct non valido per '{}' (deve essere 10–95%)", w.name));
        }
        if w.storage_gb < 0.0 || w.storage_growth_gb_month < 0.0 {
            return Err(format!("storage non può essere negativo per '{}'", w.name));
        }
    }
    for c in &plan.cost_items {
        if c.label.trim().is_empty() {
            return Err("ogni voce di costo deve avere una descrizione".into());
        }
        if !COST_CATEGORIES.contains(&c.category.as_str()) {
            return Err(format!("categoria costo non valida: {}", c.category));
        }
        if !CURRENCIES.contains(&c.currency.as_str()) {
            return Err(format!("valuta non valida per '{}': {}", c.label, c.currency));
        }
        if !BASIS_VALUES.contains(&c.basis.as_str()) {
            return Err(format!("basis costo non valido per '{}': {}", c.label, c.basis));
        }
        if !COST_SCENARIOS.contains(&c.scenario.as_str()) {
            return Err(format!("scenario costo non valido per '{}': {}", c.label, c.scenario));
        }
        if !c.quantity.is_finite() || c.quantity < 0.0 || !c.unit_price.is_finite() || c.unit_price < 0.0 {
            return Err(format!("quantità e prezzo unitario devono essere non negativi per '{}'", c.label));
        }
        if c.source.trim().is_empty() {
            return Err(format!("fonte listino obbligatoria per '{}' (SPEC §26.6)", c.label));
        }
        if c.region.trim().is_empty() {
            return Err(format!("regione obbligatoria per '{}' (SPEC §26.6)", c.label));
        }
        if !edit::is_date(&c.price_date) {
            return Err(format!("price_date deve avere formato YYYY-MM-DD per '{}' (SPEC §26.6)", c.label));
        }
    }
    let value = serde_json::to_value(plan).map_err(|e| e.to_string())?;
    let hits = crate::recovery::scan_value_secrets(&format!("{FINOPS_DIR}/{}.json", plan.id), &value);
    if !hits.is_empty() {
        return Err(format!("salvataggio bloccato: possibile segreto (riga {}: {})", hits[0].line, hits[0].message));
    }
    Ok(())
}

pub fn evaluate(plan: &CapacityFinopsPlan, today: &str) -> PlanEvaluation {
    let ha_floor: u32 = if matches!(plan.environment.as_str(), "prod" | "staging") { 2 } else { 1 };
    let mut wl_evals = Vec::with_capacity(plan.workloads.len());
    let mut warnings = Vec::new();

    let mut total_base_cpu = 0.0;
    let mut total_peak_cpu = 0.0;
    let mut total_base_mem = 0.0;
    let mut total_peak_mem = 0.0;
    let mut total_proj_storage = 0.0;

    for w in &plan.workloads {
        let mut w_warns = Vec::new();
        let base_rep = w.current_replicas.max(1);
        let rec_min = base_rep.max(ha_floor);
        let headroom_factor = 100.0 / w.target_utilization_pct.clamp(10.0, 95.0);
        let peak_rep = ((base_rep as f64) * w.peak_multiplier * headroom_factor).ceil().max(rec_min as f64) as u32;

        let base_cpu = round2((base_rep as f64) * (w.cpu_per_replica_mcpu as f64) / 1000.0);
        let peak_cpu = round2((peak_rep as f64) * (w.cpu_per_replica_mcpu as f64) / 1000.0);
        let base_mem = round2((base_rep as f64) * (w.memory_per_replica_mib as f64) / 1024.0);
        let peak_mem = round2((peak_rep as f64) * (w.memory_per_replica_mib as f64) / 1024.0);
        let proj_storage = round2(w.storage_gb + w.storage_growth_gb_month * (plan.horizon_months as f64));
        let proj_backup = round2(proj_storage * (w.backup_retention_copies as f64));

        if w.current_replicas < ha_floor {
            w_warns.push(format!("Replica singola ({}) in ambiente '{}': SPOF in caso di riavvio o drain nodo.", w.current_replicas, plan.environment));
        }
        if w.target_utilization_pct > 80.0 {
            w_warns.push(format!("Target di utilizzo {:.0}% elevato (> 80%): margine ridotto per picchi improvvisi e failover.", w.target_utilization_pct));
        }
        if w.basis == "estimate" {
            w_warns.push("Dimensionamento basato su stima (non su metriche reali di carico).".into());
        }

        total_base_cpu += base_cpu;
        total_peak_cpu += peak_cpu;
        total_base_mem += base_mem;
        total_peak_mem += peak_mem;
        total_proj_storage += proj_storage;

        wl_evals.push(WorkloadEvaluation {
            id: w.id.clone(),
            name: w.name.clone(),
            basis: w.basis.clone(),
            current_replicas: w.current_replicas,
            recommended_min_replicas: rec_min,
            peak_replicas: peak_rep,
            baseline_cpu_cores: base_cpu,
            peak_cpu_cores: peak_cpu,
            baseline_memory_gib: base_mem,
            peak_memory_gib: peak_mem,
            projected_storage_gb: proj_storage,
            projected_backup_storage_gb: proj_backup,
            warnings: w_warns,
        });
    }

    let mut currencies: BTreeSet<String> = BTreeSet::new();
    let mut as_is = 0.0;
    let mut to_be = 0.0;
    let mut est_m = 0.0;
    let mut meas_m = 0.0;
    let mut by_cat_as_is: BTreeMap<String, f64> = BTreeMap::new();
    let mut by_cat_to_be: BTreeMap<String, f64> = BTreeMap::new();

    for c in &plan.cost_items {
        currencies.insert(c.currency.clone());
        let line = round2(c.quantity * c.unit_price);
        if c.scenario == "to-be" {
            to_be += line;
            *by_cat_to_be.entry(c.category.clone()).or_insert(0.0) += line;
        } else {
            as_is += line;
            *by_cat_as_is.entry(c.category.clone()).or_insert(0.0) += line;
        }
        if c.basis == "measured" {
            meas_m += line;
        } else {
            est_m += line;
        }
        // Check stale price date (> 180 days from today)
        if edit::is_date(today) && edit::is_date(&c.price_date) && c.price_date < crate::dr::add_days(today, -180) {
            warnings.push(format!("Prezzo datato (> 180 giorni) per '{}': listino del {} ({}, {}).", c.label, c.price_date, c.region, c.source));
        }
    }

    let mixed: Vec<String> = if currencies.len() > 1 { currencies.into_iter().collect() } else { vec![] };
    if !mixed.is_empty() {
        warnings.push(format!("Valute miste nelle voci di costo ({}): i totali non applicano tassi di cambio automatici.", mixed.join(", ")));
    }
    if est_m > 0.0 {
        warnings.push("I totali includono stime dichiarate (basis=estimate): non equivalgono a una fattura cloud reale.".into());
    }

    let primary_monthly = if to_be > 0.0 { to_be } else { as_is };
    PlanEvaluation {
        plan_id: plan.id.clone(),
        horizon_months: plan.horizon_months,
        currency: plan.currency.clone(),
        mixed_currencies: mixed,
        workloads: wl_evals,
        total_baseline_cpu_cores: round2(total_base_cpu),
        total_peak_cpu_cores: round2(total_peak_cpu),
        total_baseline_memory_gib: round2(total_base_mem),
        total_peak_memory_gib: round2(total_peak_mem),
        total_projected_storage_gb: round2(total_proj_storage),
        as_is_monthly: round2(as_is),
        to_be_monthly: round2(to_be),
        monthly_delta: round2(to_be - as_is),
        estimated_monthly: round2(est_m),
        measured_monthly: round2(meas_m),
        annual_estimate: round2(primary_monthly * 12.0),
        by_category_as_is: by_cat_as_is.into_iter().map(|(k, v)| (k, round2(v))).collect(),
        by_category_to_be: by_cat_to_be.into_iter().map(|(k, v)| (k, round2(v))).collect(),
        warnings,
    }
}

/// Seeds baseline workload capacity rows from an Architecture view (tagged `estimate`).
pub fn workloads_from_architecture(arch_meta: &Value) -> Result<Vec<WorkloadCapacity>, String> {
    let graph: ArchGraph =
        serde_json::from_value(arch_meta.clone()).map_err(|e| format!("architettura non leggibile: {e}"))?;
    let mut out = Vec::new();
    for n in &graph.nodes {
        if matches!(n.element_type.as_str(), "person") {
            continue;
        }
        let props = n.properties.as_ref().and_then(Value::as_object);
        let replicas = n
            .facts
            .replicas
            .or_else(|| props.and_then(|p| p.get("replicas")).and_then(Value::as_u64))
            .unwrap_or(2) as u32;
        let is_db = n.facts.asset_type.as_deref() == Some("database")
            || n.component.as_deref().is_some_and(|c| c.contains("postgres") || c.contains("mongo") || c.contains("rds"));
        out.push(WorkloadCapacity {
            id: n.id.clone(),
            name: n.name.clone(),
            asset_id: n.asset_id.clone(),
            current_replicas: replicas.max(1),
            baseline_rps: if is_db { 200.0 } else { 100.0 },
            peak_multiplier: 2.0,
            target_utilization_pct: 65.0,
            cpu_per_replica_mcpu: if is_db { 1000 } else { 500 },
            memory_per_replica_mib: if is_db { 2048 } else { 512 },
            storage_gb: if is_db { 100.0 } else { 10.0 },
            storage_growth_gb_month: if is_db { 10.0 } else { 1.0 },
            backup_retention_copies: if is_db { 14 } else { 0 },
            basis: "estimate".into(),
        });
    }
    Ok(out)
}

pub fn list_plans(root: &Path) -> Result<Vec<CapacityFinopsPlan>, String> {
    let dir = root.join(FINOPS_DIR);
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
            if let Ok(plan) = serde_json::from_str::<CapacityFinopsPlan>(&text) {
                plans.push(plan);
            }
        }
    }
    Ok(plans)
}

pub fn save_plan(root: &Path, plan: CapacityFinopsPlan) -> Result<CapacityFinopsPlan, String> {
    validate_plan(&plan)?;
    let dir = root.join(FINOPS_DIR);
    fs::create_dir_all(&dir).map_err(io_err)?;
    let json = serde_json::to_string_pretty(&plan).map_err(|e| e.to_string())?;
    edit::write_atomic(&dir.join(format!("{}.json", plan.id)), &json)?;
    Ok(plan)
}

pub fn delete_plan(root: &Path, id: &str) -> Result<(), String> {
    if !edit::safe_id(id) {
        return Err("id piano Capacity/FinOps non valido".into());
    }
    let path = root.join(FINOPS_DIR).join(format!("{id}.json"));
    if path.is_file() {
        fs::remove_file(path).map_err(io_err)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_cost(label: &str, scenario: &str, price_date: &str) -> CostLineItem {
        CostLineItem {
            id: format!("c-{label}"),
            category: "compute".into(),
            label: label.into(),
            asset_id: None,
            unit: "nodo/mese".into(),
            quantity: 3.0,
            unit_price: 120.0,
            currency: "EUR".into(),
            region: "eu-south-1".into(),
            source: "AWS EC2 On-Demand listino pubblico".into(),
            price_date: price_date.into(),
            basis: "estimate".into(),
            scenario: scenario.into(),
        }
    }

    #[test]
    fn enforces_price_provenance_and_computes_capacity_and_finops_delta() {
        let dir = tempfile::tempdir().unwrap();
        let mut plan = default_plan("CAP-001", "Capacity E-Commerce 2027");
        plan.workloads[0].current_replicas = 1; // SPOF in prod
        plan.cost_items.push(sample_cost("Nodi AS-IS", "as-is", "2026-12-01"));
        let mut to_be = sample_cost("Nodi TO-BE", "to-be", "2025-01-01"); // stale > 180d
        to_be.quantity = 4.0;
        plan.cost_items.push(to_be);

        save_plan(dir.path(), plan.clone()).unwrap();
        assert_eq!(list_plans(dir.path()).unwrap().len(), 1);

        let ev = evaluate(&plan, "2026-12-17");
        assert_eq!(ev.workloads[0].recommended_min_replicas, 2);
        assert!(ev.workloads[0].peak_replicas >= 4);
        assert!(ev.workloads[0].warnings.iter().any(|w| w.contains("SPOF")));
        assert_eq!(ev.as_is_monthly, 360.0);
        assert_eq!(ev.to_be_monthly, 480.0);
        assert_eq!(ev.monthly_delta, 120.0);
        assert!(ev.warnings.iter().any(|w| w.contains("Prezzo datato")));
        assert!(ev.warnings.iter().any(|w| w.contains("estimate")));

        // Missing provenance rejected (§26.6)
        let mut bad = plan;
        bad.cost_items[0].source = String::new();
        assert!(validate_plan(&bad).unwrap_err().contains("fonte listino obbligatoria"));
    }
}
