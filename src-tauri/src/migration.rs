//! Migration Studio (SPEC §4.18): structured migration plans linked to AS-IS/TO-BE architectures
//! and assets, with cutover phases, go/no-go checks, rollback triggers and deterministic readiness
//! assessment from workspace evidence.

use crate::doc::Doc;
use serde::Serialize;
use serde_json::{Map, Value as J};
use std::collections::HashMap;

pub const STRATEGIES: &[&str] = &[
    "big-bang",
    "strangler-fig",
    "blue-green",
    "canary",
    "parallel-run",
    "expand-contract",
];

pub const MIGRATION_STATUSES: &[&str] = &["draft", "planned", "in-progress", "completed", "rolled-back"];
pub const CHECK_CATEGORIES: &[&str] = &["architecture", "backup", "observability", "security", "operations", "data", "communication"];

#[derive(Debug, Clone, Serialize)]
pub struct Finding {
    pub severity: &'static str,
    pub rule: &'static str,
    pub message: String,
    pub recommendation: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct Assessment {
    pub total_duration_minutes: u64,
    pub phases_total: usize,
    pub phases_done: usize,
    pub phases_with_rollback: usize,
    pub required_checks_total: usize,
    pub required_checks_passed: usize,
    /// `ready`, `conditional`, or `not-ready`.
    pub readiness: &'static str,
    pub findings: Vec<Finding>,
}

fn str_of<'a>(m: &'a Map<String, J>, k: &str) -> Option<&'a str> {
    m.get(k).and_then(J::as_str).map(str::trim).filter(|s| !s.is_empty())
}

pub fn validate(map: &Map<String, J>, e: &mut Vec<String>) {
    if !str_of(map, "id").is_some_and(|id| {
        id.strip_prefix("MIG-")
            .is_some_and(|n| n.len() >= 3 && n.bytes().all(|c| c.is_ascii_digit()))
    }) {
        e.push("id piano di migrazione non valido (atteso MIG-<NNN>)".into());
    }
    if !str_of(map, "strategy").is_some_and(|s| STRATEGIES.contains(&s)) {
        e.push(format!("strategy deve essere uno di: {}", STRATEGIES.join(", ")));
    }
    if !str_of(map, "status").is_some_and(|s| MIGRATION_STATUSES.contains(&s)) {
        e.push(format!("status deve essere uno di: {}", MIGRATION_STATUSES.join(", ")));
    }
    if let Some(env) = str_of(map, "environment") {
        if !crate::doc::ENVIRONMENTS.contains(&env) {
            e.push(format!("environment deve essere uno di: {}", crate::doc::ENVIRONMENTS.join(", ")));
        }
    }
    if let Some(d) = map.get("target_date") {
        if !d.as_str().is_some_and(crate::edit::is_date) {
            e.push("target_date deve essere una data YYYY-MM-DD".into());
        }
    }
    if let Some(phases) = map.get("phases") {
        match phases.as_array() {
            None => e.push("phases deve essere una lista".into()),
            Some(list) => {
                for (i, p) in list.iter().enumerate() {
                    let Some(obj) = p.as_object() else {
                        e.push(format!("phases[{i}] deve essere un oggetto"));
                        continue;
                    };
                    if str_of(obj, "name").is_none() {
                        e.push(format!("phases[{i}].name mancante"));
                    }
                    if let Some(d) = obj.get("duration_minutes") {
                        if !d.as_u64().is_some_and(|v| v <= 10_080) {
                            e.push(format!("phases[{i}].duration_minutes deve essere un intero tra 0 e 10080"));
                        }
                    }
                }
            }
        }
    }
    if let Some(checks) = map.get("checks") {
        match checks.as_array() {
            None => e.push("checks deve essere una lista".into()),
            Some(list) => {
                for (i, c) in list.iter().enumerate() {
                    let Some(obj) = c.as_object() else {
                        e.push(format!("checks[{i}] deve essere un oggetto"));
                        continue;
                    };
                    if str_of(obj, "label").is_none() {
                        e.push(format!("checks[{i}].label mancante"));
                    }
                    if let Some(cat) = str_of(obj, "category") {
                        if !CHECK_CATEGORIES.contains(&cat) {
                            e.push(format!("checks[{i}].category non valida: {cat}"));
                        }
                    }
                }
            }
        }
    }
    if let (Some(src), Some(dst)) = (str_of(map, "source_architecture"), str_of(map, "target_architecture")) {
        if src == dst {
            e.push("source_architecture e target_architecture non possono coincidere".into());
        }
    }
}

/// Evaluates a migration plan against workspace evidence (validation reports, backup assessments, open risks).
pub fn assess(
    plan: &Doc,
    validation_reports: &[Doc],
    backup_assessments: &HashMap<String, crate::dr::Assessment>,
    backup_strategies: &[Doc],
    risks: &[Doc],
) -> Assessment {
    let m = &plan.meta;
    let mut findings = vec![];
    let phases = m["phases"].as_array().map(Vec::as_slice).unwrap_or(&[]);
    let checks = m["checks"].as_array().map(Vec::as_slice).unwrap_or(&[]);

    let mut total_duration = 0u64;
    let mut phases_done = 0usize;
    let mut phases_with_rollback = 0usize;
    let mut phases_missing_verify = 0usize;
    for p in phases {
        total_duration += p["duration_minutes"].as_u64().unwrap_or(0);
        if p["done"].as_bool().unwrap_or(false) {
            phases_done += 1;
        }
        if p["rollback_step"].as_str().is_some_and(|s| !s.trim().is_empty()) {
            phases_with_rollback += 1;
        }
        if !p["verification"].as_str().is_some_and(|s| !s.trim().is_empty()) {
            phases_missing_verify += 1;
        }
    }

    if phases.is_empty() {
        findings.push(Finding {
            severity: "high",
            rule: "mig-no-phases",
            message: "Nessuna fase di cutover definita.".into(),
            recommendation: "Suddividi la migrazione in passi ordinati con durata, verifica e rollback.".into(),
        });
    } else {
        if phases_with_rollback < phases.len() {
            findings.push(Finding {
                severity: "critical",
                rule: "mig-missing-rollback",
                message: format!("{} fase/i su {} senza passo di rollback.", phases.len() - phases_with_rollback, phases.len()),
                recommendation: "Indica come tornare indietro per ogni fase di cutover.".into(),
            });
        }
        if phases_missing_verify > 0 {
            findings.push(Finding {
                severity: "medium",
                rule: "mig-missing-verification",
                message: format!("{phases_missing_verify} fase/i senza criterio di verifica."),
                recommendation: "Definisci come verificare il successo prima di passare alla fase successiva.".into(),
            });
        }
    }

    if !m["rollback_trigger"].as_str().is_some_and(|s| !s.trim().is_empty()) {
        findings.push(Finding {
            severity: "high",
            rule: "mig-no-rollback-trigger",
            message: "Criterio di attivazione del rollback (abort trigger) non definito.".into(),
            recommendation: "Stabilisci soglie oggettive (error rate, latenza, durata) oltre le quali interrompere il cutover.".into(),
        });
    }

    if !m["owner"].as_str().is_some_and(|s| !s.trim().is_empty()) {
        findings.push(Finding {
            severity: "medium",
            rule: "mig-no-owner",
            message: "Responsabile della migrazione non dichiarato.".into(),
            recommendation: "Indica un responsabile unico per il coordinamento del cutover.".into(),
        });
    }

    if m["strategy"].as_str() == Some("big-bang") && m["environment"].as_str() == Some("prod") {
        findings.push(Finding {
            severity: "medium",
            rule: "mig-big-bang-prod",
            message: "Strategia big-bang in produzione: finestra di rischio concentrata.".into(),
            recommendation: "Valuta strangler-fig, blue-green o canary se il sistema richiede continuità.".into(),
        });
    }

    let mut req_total = 0usize;
    let mut req_passed = 0usize;
    for c in checks {
        if c["required"].as_bool().unwrap_or(true) {
            req_total += 1;
            if c["passed"].as_bool().unwrap_or(false) {
                req_passed += 1;
            }
        }
    }
    if req_total == 0 {
        findings.push(Finding {
            severity: "medium",
            rule: "mig-no-gonogo",
            message: "Nessun controllo Go/No-Go definito.".into(),
            recommendation: "Aggiungi i prerequisiti verificabili prima dell'avvio (backup, freeze, comunicazione, smoke test).".into(),
        });
    } else if req_passed < req_total {
        findings.push(Finding {
            severity: "high",
            rule: "mig-gonogo-pending",
            message: format!("{} controllo/i Go/No-Go obbligatori non ancora superati.", req_total - req_passed),
            recommendation: "Completa tutti i controlli obbligatori prima del cutover.".into(),
        });
    }

    // Check target architecture validation evidence if linked.
    if let Some(target_arch) = m["target_architecture"].as_str().filter(|s| !s.is_empty()) {
        let arch_reports: Vec<&Doc> = validation_reports
            .iter()
            .filter(|r| r.meta["architecture"].as_str() == Some(target_arch))
            .collect();
        if arch_reports.is_empty() {
            findings.push(Finding {
                severity: "medium",
                rule: "mig-target-unvalidated",
                message: format!("L'architettura target {target_arch} non ha report del Validation Lab."),
                recommendation: "Esegui almeno uno scenario di guasto su TO-BE prima del cutover.".into(),
            });
        } else if !arch_reports.iter().any(|r| r.meta["outcome"].as_str() == Some("passed")) {
            findings.push(Finding {
                severity: "high",
                rule: "mig-target-validation-not-passed",
                message: format!("Nessun report superato nel Validation Lab per {target_arch}."),
                recommendation: "Risolvi i rilievi della validazione architetturale prima del rilascio.".into(),
            });
        }
    }

    // Check backup verification for linked assets.
    let linked_assets: Vec<&str> = m["assets"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(J::as_str)
        .collect();
    for asset_id in &linked_assets {
        let strats: Vec<&Doc> = backup_strategies
            .iter()
            .filter(|s| s.meta["asset"].as_str() == Some(*asset_id))
            .collect();
        if !strats.is_empty()
            && !strats
                .iter()
                .any(|s| backup_assessments.get(&s.id).is_some_and(|a| a.status == "verified"))
        {
            findings.push(Finding {
                severity: "high",
                rule: "mig-backup-unverified",
                message: format!("L'asset {asset_id} ha strategie di backup ma nessuna verifica restore recente superata."),
                recommendation: "Verifica il ripristino nel Backup Validation Lab prima di migrare i dati.".into(),
            });
        }
        let critical_risks = risks
            .iter()
            .filter(|r| {
                matches!(r.meta["status"].as_str(), Some("open" | "mitigating"))
                    && r.meta["assets"]
                        .as_array()
                        .is_some_and(|a| a.iter().any(|v| v.as_str() == Some(*asset_id)))
                    && (r.meta["probability"].as_u64().unwrap_or(0) * r.meta["impact"].as_u64().unwrap_or(0) >= 15)
            })
            .count();
        if critical_risks > 0 {
            findings.push(Finding {
                severity: "high",
                rule: "mig-open-critical-risk",
                message: format!("{critical_risks} rischio/i critico/i aperto/i sull'asset {asset_id}."),
                recommendation: "Mitiga o accetta formalmente il rischio prima di procedere.".into(),
            });
        }
    }

    let has_blocking = findings.iter().any(|f| matches!(f.severity, "critical" | "high"));
    let readiness = if has_blocking {
        "not-ready"
    } else if !findings.is_empty() {
        "conditional"
    } else {
        "ready"
    };

    Assessment {
        total_duration_minutes: total_duration,
        phases_total: phases.len(),
        phases_done,
        phases_with_rollback,
        required_checks_total: req_total,
        required_checks_passed: req_passed,
        readiness,
        findings,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn validates_migration_plan_rules() {
        let mut e = vec![];
        let good = json!({
            "id": "MIG-001", "kind": "migration_plan", "title": "Ordini su EKS",
            "strategy": "blue-green", "status": "planned", "environment": "prod",
            "source_architecture": "arch-1", "target_architecture": "arch-2",
            "phases": [{ "name": "Sync DB", "duration_minutes": 30, "verification": "lag = 0", "rollback_step": "ferma replica" }],
            "checks": [{ "label": "Backup verificato", "category": "backup", "required": true, "passed": true }]
        });
        validate(good.as_object().unwrap(), &mut e);
        assert!(e.is_empty(), "{e:?}");

        let mut bad = good.as_object().unwrap().clone();
        bad.insert("id".into(), json!("M-1"));
        bad.insert("strategy".into(), json!("yolo"));
        bad.insert("target_architecture".into(), json!("arch-1"));
        let mut e = vec![];
        validate(&bad, &mut e);
        assert_eq!(e.len(), 3, "{e:?}");
    }

    #[test]
    fn assesses_readiness_and_missing_rollbacks() {
        let doc = Doc {
            id: "MIG-001".into(),
            kind: "migration_plan".into(),
            title: "Cutover".into(),
            path: "migrations/MIG-001.md".into(),
            tags: vec![],
            body: String::new(),
            revision: "r1".into(),
            meta: json!({
                "id": "MIG-001", "kind": "migration_plan", "title": "Cutover",
                "strategy": "canary", "status": "planned", "environment": "prod",
                "owner": "Team Platform", "rollback_trigger": "5xx > 1% per 5 min",
                "phases": [
                    { "name": "Canary 10%", "duration_minutes": 15, "verification": "error rate < 0.1%", "rollback_step": "peso 0%", "done": true },
                    { "name": "Cutover 100%", "duration_minutes": 20, "verification": "smoke test", "rollback_step": "", "done": false }
                ],
                "checks": [
                    { "label": "Freeze attivo", "category": "operations", "required": true, "passed": true },
                    { "label": "Alert verificati", "category": "observability", "required": true, "passed": false }
                ]
            }),
        };
        let a = assess(&doc, &[], &HashMap::new(), &[], &[]);
        assert_eq!(a.total_duration_minutes, 35);
        assert_eq!(a.phases_done, 1);
        assert_eq!(a.readiness, "not-ready");
        assert!(a.findings.iter().any(|f| f.rule == "mig-missing-rollback"));
        assert!(a.findings.iter().any(|f| f.rule == "mig-gonogo-pending"));
    }
}
