//! Production Readiness Review (SPEC §4.20): structured go-live review combining explicit
//! checklist items across the 6 engineering pillars with real workspace evidence (architecture
//! review, Validation Lab reports, Backup & DR verification, SLO coverage, approved runbooks,
//! and open risks). Never marks a check as passed without evidence.

use crate::doc::Doc;
use serde::Serialize;
use serde_json::{Map, Value as J};
use std::collections::HashMap;

pub const PILLARS: &[&str] = &[
    "architecture",
    "backup-dr",
    "observability",
    "security",
    "operations",
    "deployment",
];

pub const ITEM_STATUSES: &[&str] = &["pending", "passed", "failed", "waived"];
pub const REVIEW_STATUSES: &[&str] = &["draft", "in-review", "approved", "rejected"];

#[derive(Debug, Clone, Serialize)]
pub struct EvidenceSignal {
    pub pillar: &'static str,
    pub label: String,
    /// `ok`, `warning`, `blocking`, or `missing`.
    pub status: &'static str,
    pub detail: String,
    pub doc_id: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ReadinessEvaluation {
    /// `approved`, `conditional`, or `blocked`.
    pub verdict: &'static str,
    pub score_pct: u8,
    pub passed: usize,
    pub failed: usize,
    pub waived: usize,
    pub pending: usize,
    pub blocking_reasons: Vec<String>,
    pub signals: Vec<EvidenceSignal>,
}

fn str_of<'a>(m: &'a Map<String, J>, k: &str) -> Option<&'a str> {
    m.get(k).and_then(J::as_str).map(str::trim).filter(|s| !s.is_empty())
}

pub fn validate(map: &Map<String, J>, e: &mut Vec<String>) {
    if !str_of(map, "id").is_some_and(|id| {
        id.strip_prefix("PRR-")
            .is_some_and(|n| n.len() >= 3 && n.bytes().all(|c| c.is_ascii_digit()))
    }) {
        e.push("id readiness review non valido (atteso PRR-<NNN>)".into());
    }
    if !str_of(map, "status").is_some_and(|s| REVIEW_STATUSES.contains(&s)) {
        e.push(format!("status deve essere uno di: {}", REVIEW_STATUSES.join(", ")));
    }
    if let Some(d) = map.get("review_date") {
        if !d.as_str().is_some_and(crate::edit::is_date) {
            e.push("review_date deve essere una data YYYY-MM-DD".into());
        }
    }
    if str_of(map, "status") == Some("approved") {
        if str_of(map, "reviewer").is_none() {
            e.push("una readiness review approved richiede reviewer".into());
        }
        if str_of(map, "review_date").is_none() {
            e.push("una readiness review approved richiede review_date".into());
        }
    }
    if let Some(items) = map.get("items") {
        match items.as_array() {
            None => e.push("items deve essere una lista".into()),
            Some(list) => {
                for (i, item) in list.iter().enumerate() {
                    let Some(obj) = item.as_object() else {
                        e.push(format!("items[{i}] deve essere un oggetto"));
                        continue;
                    };
                    if !str_of(obj, "pillar").is_some_and(|p| PILLARS.contains(&p)) {
                        e.push(format!("items[{i}].pillar non valido"));
                    }
                    if str_of(obj, "label").is_none() {
                        e.push(format!("items[{i}].label mancante"));
                    }
                    let st = str_of(obj, "status").unwrap_or("pending");
                    if !ITEM_STATUSES.contains(&st) {
                        e.push(format!("items[{i}].status non valido: {st}"));
                    }
                    if st == "waived" && str_of(obj, "note").is_none() {
                        e.push(format!("items[{i}]: una deroga (waived) richiede una motivazione in note"));
                    }
                }
            }
        }
    }
}

pub struct WorkspaceEvidence<'a> {
    pub architectures: &'a [Doc],
    pub validation_reports: &'a [Doc],
    pub backup_strategies: &'a [Doc],
    pub backup_assessments: &'a HashMap<String, crate::dr::Assessment>,
    pub slos: &'a [Doc],
    pub procedures: &'a [Doc],
    pub risks: &'a [Doc],
    pub migrations: &'a [Doc],
}

/// Evaluates a Production Readiness Review against both manual items and real workspace evidence.
pub fn evaluate(review: &Doc, ev: &WorkspaceEvidence) -> ReadinessEvaluation {
    let m = &review.meta;
    let items = m["items"].as_array().map(Vec::as_slice).unwrap_or(&[]);
    let mut passed = 0usize;
    let mut failed = 0usize;
    let mut waived = 0usize;
    let mut pending = 0usize;
    let mut blocking = vec![];

    for item in items {
        let req = item["required"].as_bool().unwrap_or(true);
        let label = item["label"].as_str().unwrap_or("voce");
        match item["status"].as_str().unwrap_or("pending") {
            "passed" => passed += 1,
            "failed" => {
                failed += 1;
                if req {
                    blocking.push(format!("Controllo fallito: {label}"));
                }
            }
            "waived" => waived += 1,
            _ => {
                pending += 1;
                if req {
                    blocking.push(format!("Controllo obbligatorio non completato: {label}"));
                }
            }
        }
    }

    let mut signals = vec![];
    let arch_id = m["architecture"].as_str().filter(|s| !s.is_empty());
    let asset_id = m["asset"].as_str().filter(|s| !s.is_empty());

    // 1. Architecture & Validation Lab signal
    if let Some(aid) = arch_id {
        let vreports: Vec<&Doc> = ev
            .validation_reports
            .iter()
            .filter(|r| r.meta["architecture"].as_str() == Some(aid))
            .collect();
        if let Some(latest) = vreports.iter().max_by_key(|r| r.meta["executed_at"].as_str().unwrap_or_default()) {
            let outcome = latest.meta["outcome"].as_str().unwrap_or("inconclusive");
            let status = match outcome {
                "passed" => "ok",
                "partial" => "warning",
                _ => "blocking",
            };
            if status == "blocking" {
                blocking.push(format!("Ultimo Validation Lab ({}) con esito {outcome}", latest.id));
            }
            signals.push(EvidenceSignal {
                pillar: "architecture",
                label: "Architecture Validation Lab".into(),
                status,
                detail: format!("Report {} ({outcome})", latest.id),
                doc_id: Some(latest.id.clone()),
            });
        } else {
            let arch_exists = ev.architectures.iter().any(|a| a.id == aid);
            signals.push(EvidenceSignal {
                pillar: "architecture",
                label: "Architecture Validation Lab".into(),
                status: "missing",
                detail: if arch_exists {
                    format!("Nessun report di validazione per {aid}")
                } else {
                    format!("Vista {aid} non trovata")
                },
                doc_id: arch_exists.then(|| aid.to_string()),
            });
        }
    }

    // 2. Backup & DR signal (for linked asset)
    if let Some(asid) = asset_id {
        let strats: Vec<&Doc> = ev
            .backup_strategies
            .iter()
            .filter(|s| s.meta["asset"].as_str() == Some(asid))
            .collect();
        if strats.is_empty() {
            signals.push(EvidenceSignal {
                pillar: "backup-dr",
                label: "Strategia di backup".into(),
                status: "missing",
                detail: format!("Nessuna strategia di backup collegata a {asid}"),
                doc_id: None,
            });
        } else if let Some(verified) = strats.iter().find(|s| ev.backup_assessments.get(&s.id).is_some_and(|a| a.status == "verified")) {
            signals.push(EvidenceSignal {
                pillar: "backup-dr",
                label: "Backup verificato".into(),
                status: "ok",
                detail: format!("Strategia {} verificata con restore test", verified.id),
                doc_id: Some(verified.id.clone()),
            });
        } else {
            let first = strats[0];
            let st = ev.backup_assessments.get(&first.id).map(|a| a.status.as_str()).unwrap_or("not-tested");
            blocking.push(format!("Backup {} non verificato ({st})", first.id));
            signals.push(EvidenceSignal {
                pillar: "backup-dr",
                label: "Backup verificato".into(),
                status: "blocking",
                detail: format!("Strategia {} in stato {st}", first.id),
                doc_id: Some(first.id.clone()),
            });
        }

        // 3. Observability / SLO signal
        let slos: Vec<&Doc> = ev
            .slos
            .iter()
            .filter(|s| s.meta["asset"].as_str() == Some(asid) || arch_id.is_some_and(|aid| s.meta["architecture"].as_str() == Some(aid)))
            .collect();
        if slos.is_empty() {
            signals.push(EvidenceSignal {
                pillar: "observability",
                label: "SLO e alerting".into(),
                status: "warning",
                detail: format!("Nessuno SLO definito per {asid}"),
                doc_id: None,
            });
        } else {
            signals.push(EvidenceSignal {
                pillar: "observability",
                label: "SLO e alerting".into(),
                status: "ok",
                detail: format!("{} SLO collegati ({})", slos.len(), slos.iter().map(|s| s.id.as_str()).collect::<Vec<_>>().join(", ")),
                doc_id: Some(slos[0].id.clone()),
            });
        }

        // 4. Operations / Runbooks signal
        let procs: Vec<&Doc> = ev
            .procedures
            .iter()
            .filter(|p| {
                p.meta["assets"].as_array().is_some_and(|a| a.iter().any(|v| v.as_str() == Some(asid)))
                    || arch_id.is_some_and(|aid| p.meta["architectures"].as_array().is_some_and(|a| a.iter().any(|v| v.as_str() == Some(aid))))
            })
            .collect();
        if procs.is_empty() {
            signals.push(EvidenceSignal {
                pillar: "operations",
                label: "Runbook operativi".into(),
                status: "warning",
                detail: "Nessun runbook collegato a questo sistema".into(),
                doc_id: None,
            });
        } else {
            let approved = procs.iter().filter(|p| matches!(p.meta["approval"].as_str(), Some("approved" | "validated"))).count();
            signals.push(EvidenceSignal {
                pillar: "operations",
                label: "Runbook operativi".into(),
                status: if approved > 0 { "ok" } else { "warning" },
                detail: format!("{} runbook collegati ({approved} approvati/validati)", procs.len()),
                doc_id: Some(procs[0].id.clone()),
            });
        }

        // 5. Security & Open Risks signal
        let high_risks: Vec<&Doc> = ev
            .risks
            .iter()
            .filter(|r| {
                matches!(r.meta["status"].as_str(), Some("open" | "mitigating"))
                    && r.meta["assets"].as_array().is_some_and(|a| a.iter().any(|v| v.as_str() == Some(asid)))
                    && (r.meta["probability"].as_u64().unwrap_or(0) * r.meta["impact"].as_u64().unwrap_or(0) >= 15)
            })
            .collect();
        if !high_risks.is_empty() {
            blocking.push(format!("{} rischio/i critico/i aperto/i ({})", high_risks.len(), high_risks[0].id));
            signals.push(EvidenceSignal {
                pillar: "security",
                label: "Rischi critici aperti".into(),
                status: "blocking",
                detail: format!("{} rischi con punteggio ≥ 15", high_risks.len()),
                doc_id: Some(high_risks[0].id.clone()),
            });
        } else {
            signals.push(EvidenceSignal {
                pillar: "security",
                label: "Rischi critici aperti".into(),
                status: "ok",
                detail: "Nessun rischio critico aperto sull'asset".into(),
                doc_id: None,
            });
        }
    }

    // 6. Deployment / Migration Plan signal
    if let Some(mid) = m["migration"].as_str().filter(|s| !s.is_empty()) {
        if let Some(mig) = ev.migrations.iter().find(|x| x.id == mid) {
            let st = mig.meta["status"].as_str().unwrap_or("draft");
            signals.push(EvidenceSignal {
                pillar: "deployment",
                label: "Piano di migrazione".into(),
                status: if matches!(st, "planned" | "completed") { "ok" } else { "warning" },
                detail: format!("Piano {} in stato {st}", mig.id),
                doc_id: Some(mig.id.clone()),
            });
        }
    }

    let total = items.len();
    let score_pct = if total == 0 {
        0
    } else {
        (((passed + waived) as f64 / total as f64) * 100.0).round() as u8
    };
    let verdict = if !blocking.is_empty() || total == 0 {
        "blocked"
    } else if waived > 0 || signals.iter().any(|s| s.status == "warning" || s.status == "missing") {
        "conditional"
    } else {
        "approved"
    };

    ReadinessEvaluation {
        verdict,
        score_pct,
        passed,
        failed,
        waived,
        pending,
        blocking_reasons: blocking,
        signals,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn validates_waiver_note_and_approval_requirements() {
        let mut e = vec![];
        let bad = json!({
            "id": "PRR-001", "status": "approved",
            "items": [{ "pillar": "backup-dr", "label": "Restore test", "status": "waived" }]
        });
        validate(bad.as_object().unwrap(), &mut e);
        assert_eq!(e.len(), 3, "{e:?}");
    }

    #[test]
    fn evaluates_verdict_from_items_and_signals() {
        let prr = Doc {
            id: "PRR-001".into(),
            kind: "readiness_review".into(),
            title: "Go-live Ordini".into(),
            path: "readiness/PRR-001.md".into(),
            tags: vec![],
            body: String::new(),
            revision: "r1".into(),
            meta: json!({
                "id": "PRR-001", "kind": "readiness_review", "title": "Go-live Ordini",
                "status": "in-review", "asset": "AST-001",
                "items": [
                    { "pillar": "architecture", "label": "Diagramma aggiornato", "required": true, "status": "passed" },
                    { "pillar": "security", "label": "Nessun segreto in chiaro", "required": true, "status": "passed" }
                ]
            }),
        };
        let slo = Doc {
            id: "SLO-001".into(), kind: "slo".into(), title: "Avail".into(), path: "observability/SLO-001.md".into(),
            tags: vec![], body: String::new(), revision: "r".into(), meta: json!({ "asset": "AST-001" }),
        };
        let ev = WorkspaceEvidence {
            architectures: &[], validation_reports: &[], backup_strategies: &[],
            backup_assessments: &HashMap::new(), slos: &[slo], procedures: &[], risks: &[], migrations: &[],
        };
        let res = evaluate(&prr, &ev);
        assert_eq!(res.score_pct, 100);
        // Missing backup & runbook -> conditional, not approved blindly.
        assert_eq!(res.verdict, "conditional");
    }
}
