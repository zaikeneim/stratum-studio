//! Observability Studio (SPEC §4.19): SLI/SLO definitions, deterministic error-budget and
//! multi-window burn-rate calculations (Google SRE Workbook), Golden Signals coverage analysis,
//! and secret-free Prometheus alert rules + OpenTelemetry Collector snippet generation.

use crate::doc::Doc;
use serde::Serialize;
use serde_json::{Map, Value as J};
use std::fmt::Write as _;

pub const INDICATORS: &[&str] = &["availability", "latency", "error-rate", "saturation", "freshness", "throughput"];

#[derive(Debug, Clone, Serialize)]
pub struct BurnPolicy {
    pub name: &'static str,
    pub severity: &'static str,
    pub burn_rate: f64,
    pub long_window: &'static str,
    pub short_window: &'static str,
    pub budget_consumed_pct: f64,
    pub error_threshold_pct: f64,
}

#[derive(Debug, Clone, Serialize)]
pub struct Finding {
    pub severity: &'static str,
    pub rule: &'static str,
    pub message: String,
    pub recommendation: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct SloAssessment {
    pub error_budget_pct: f64,
    pub error_budget_minutes: f64,
    pub allowed_bad_per_100k: f64,
    pub burn_policies: Vec<BurnPolicy>,
    pub findings: Vec<Finding>,
    pub prometheus_rule_yaml: String,
    pub otel_snippet_yaml: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct CoverageRow {
    pub asset_id: String,
    pub asset_title: String,
    pub criticality: String,
    pub slo_count: usize,
    pub indicators: Vec<String>,
    pub missing_signals: Vec<&'static str>,
}

fn str_of<'a>(m: &'a Map<String, J>, k: &str) -> Option<&'a str> {
    m.get(k).and_then(J::as_str).map(str::trim).filter(|s| !s.is_empty())
}

pub fn validate(map: &Map<String, J>, e: &mut Vec<String>) {
    if !str_of(map, "id").is_some_and(|id| {
        id.strip_prefix("SLO-")
            .is_some_and(|n| n.len() >= 3 && n.bytes().all(|c| c.is_ascii_digit()))
    }) {
        e.push("id SLO non valido (atteso SLO-<NNN>)".into());
    }
    if !str_of(map, "indicator").is_some_and(|s| INDICATORS.contains(&s)) {
        e.push(format!("indicator deve essere uno di: {}", INDICATORS.join(", ")));
    }
    match map.get("target_pct").and_then(J::as_f64) {
        Some(v) if v > 0.0 && v < 100.0 => {}
        _ => e.push("target_pct deve essere un numero tra 0 e 100 (esclusi, es. 99.9)".into()),
    }
    match map.get("window_days").and_then(J::as_u64) {
        Some(w) if (1..=365).contains(&w) => {}
        _ => e.push("window_days deve essere un intero tra 1 e 365".into()),
    }
    if let Some(url) = str_of(map, "dashboard_url") {
        if !url.starts_with("https://") {
            e.push("dashboard_url deve iniziare con https://".into());
        }
    }
}

fn round3(x: f64) -> f64 {
    (x * 1000.0).round() / 1000.0
}

fn slug(s: &str) -> String {
    let out: String = s
        .to_ascii_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
        .collect();
    let trimmed = out.trim_matches('_');
    if trimmed.is_empty() { "service".into() } else { trimmed.into() }
}

/// Computes error budget, multi-window burn-rate alerts, findings and config snippets for one SLO.
pub fn assess(slo: &Doc) -> SloAssessment {
    let m = &slo.meta;
    let target = m["target_pct"].as_f64().unwrap_or(99.9).clamp(0.001, 99.9999);
    let window_days = m["window_days"].as_u64().unwrap_or(30).clamp(1, 365);
    let indicator = m["indicator"].as_str().unwrap_or("availability");
    let budget_pct = (100.0 - target).max(0.0);
    let budget_minutes = round3((window_days as f64) * 1440.0 * (budget_pct / 100.0));
    let allowed_bad = round3(100_000.0 * (budget_pct / 100.0));

    // Standard multi-window multi-burn-rate policies (Google SRE Workbook, Ch. 5).
    let burn_policies = vec![
        BurnPolicy {
            name: "Fast burn (page)",
            severity: "critical",
            burn_rate: 14.4,
            long_window: "1h",
            short_window: "5m",
            budget_consumed_pct: 2.0,
            error_threshold_pct: round3((budget_pct * 14.4).min(100.0)),
        },
        BurnPolicy {
            name: "Medium burn (page)",
            severity: "high",
            burn_rate: 6.0,
            long_window: "6h",
            short_window: "30m",
            budget_consumed_pct: 5.0,
            error_threshold_pct: round3((budget_pct * 6.0).min(100.0)),
        },
        BurnPolicy {
            name: "Slow burn (ticket)",
            severity: "medium",
            burn_rate: 1.0,
            long_window: "3d",
            short_window: "6h",
            budget_consumed_pct: 10.0,
            error_threshold_pct: round3(budget_pct),
        },
    ];

    let mut findings = vec![];
    if m["runbook"].as_str().is_none_or(|s| s.trim().is_empty()) {
        findings.push(Finding {
            severity: "high",
            rule: "slo-no-runbook",
            message: "Nessun runbook collegato a questo SLO.".into(),
            recommendation: "Collega una procedura operativa per gli alert di burn-rate (page).".into(),
        });
    }
    if m["owner"].as_str().is_none_or(|s| s.trim().is_empty()) {
        findings.push(Finding {
            severity: "medium",
            rule: "slo-no-owner",
            message: "Owner dell'SLO non dichiarato.".into(),
            recommendation: "Assegna un team responsabile della gestione dell'error budget.".into(),
        });
    }
    if m["asset"].as_str().is_none_or(|s| s.trim().is_empty())
        && m["architecture"].as_str().is_none_or(|s| s.trim().is_empty())
    {
        findings.push(Finding {
            severity: "medium",
            rule: "slo-unlinked",
            message: "SLO non collegato né a un asset né a una vista architetturale.".into(),
            recommendation: "Collega l'SLO a un asset dell'inventario o a una vista per la copertura.".into(),
        });
    }
    if target > 99.99 {
        findings.push(Finding {
            severity: "high",
            rule: "slo-extreme-target",
            message: format!("Target {target}% lascia solo {budget_minutes} minuti di error budget in {window_days} giorni."),
            recommendation: "Verifica che l'architettura supporti failover automatico multi-zona e zero-downtime deploy.".into(),
        });
    }
    if indicator == "latency" && m["threshold"].as_str().is_none_or(|s| s.trim().is_empty()) {
        findings.push(Finding {
            severity: "medium",
            rule: "slo-latency-no-threshold",
            message: "SLO di latenza senza soglia esplicita (es. p95 <= 300 ms).".into(),
            recommendation: "Specifica la soglia di latenza che definisce una richiesta buona.".into(),
        });
    }

    let svc = slug(m["asset"].as_str().or_else(|| m["architecture"].as_str()).unwrap_or(&slo.id));
    let metric = m["sli_query"]
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("http_requests_total");
    let runbook = m["runbook"].as_str().unwrap_or("da-collegare");

    let mut prom = String::new();
    let _ = writeln!(prom, "# Generato da Stratum Studio — {} ({})", slo.id, slo.title);
    let _ = writeln!(prom, "# Target: {}% su {} giorni (error budget: {:.3}% / {} min)", target, window_days, budget_pct, budget_minutes);
    let _ = writeln!(prom, "groups:");
    let _ = writeln!(prom, "  - name: stratum_{}_slo", slug(&slo.id));
    let _ = writeln!(prom, "    rules:");
    for p in &burn_policies {
        let ratio = round3((budget_pct / 100.0) * p.burn_rate);
        let alert_name = format!(
            "Slo{}Burn_{}",
            if p.burn_rate >= 10.0 {
                "Fast"
            } else if p.burn_rate >= 5.0 {
                "Medium"
            } else {
                "Slow"
            },
            slug(&slo.id).to_uppercase()
        );
        let _ = writeln!(prom, "      - alert: {alert_name}");
        let _ = writeln!(
            prom,
            "        expr: (sum(rate({metric}{{service=\"{svc}\",status=~\"5..\"}}[{lw}])) / sum(rate({metric}{{service=\"{svc}\"}}[{lw}]))) > {ratio} and (sum(rate({metric}{{service=\"{svc}\",status=~\"5..\"}}[{sw}])) / sum(rate({metric}{{service=\"{svc}\"}}[{sw}]))) > {ratio}",
            lw = p.long_window,
            sw = p.short_window
        );
        let _ = writeln!(prom, "        labels:");
        let _ = writeln!(prom, "          severity: {}", p.severity);
        let _ = writeln!(prom, "          slo_id: \"{}\"", slo.id);
        let _ = writeln!(prom, "          indicator: \"{indicator}\"");
        let _ = writeln!(prom, "        annotations:");
        let _ = writeln!(prom, "          summary: \"{} — {}\"", slo.title.replace('"', "'"), p.name);
        let _ = writeln!(prom, "          runbook: \"{runbook}\"");
    }

    let mut otel = String::new();
    let _ = writeln!(otel, "# OpenTelemetry Collector snippet — {} ({})", slo.id, svc);
    let _ = writeln!(otel, "receivers:\n  otlp:\n    protocols:\n      grpc:\n        endpoint: 0.0.0.0:4317\n      http:\n        endpoint: 0.0.0.0:4318");
    let _ = writeln!(otel, "processors:\n  batch:\n    timeout: 5s\n  resource:\n    attributes:\n      - key: service.name\n        value: \"{svc}\"\n        action: upsert");
    let _ = writeln!(otel, "exporters:\n  prometheus:\n    endpoint: \"0.0.0.0:8889\"\nservice:\n  pipelines:\n    metrics:\n      receivers: [otlp]\n      processors: [resource, batch]\n      exporters: [prometheus]");

    SloAssessment {
        error_budget_pct: round3(budget_pct),
        error_budget_minutes: budget_minutes,
        allowed_bad_per_100k: allowed_bad,
        burn_policies,
        findings,
        prometheus_rule_yaml: prom,
        otel_snippet_yaml: otel,
    }
}

/// Golden Signals coverage across inventory assets (latency, errors/availability, traffic, saturation).
pub fn coverage(assets: &[Doc], slos: &[Doc]) -> Vec<CoverageRow> {
    assets
        .iter()
        .map(|a| {
            let linked: Vec<&Doc> = slos
                .iter()
                .filter(|s| s.meta["asset"].as_str() == Some(a.id.as_str()))
                .collect();
            let mut indicators: Vec<String> = linked
                .iter()
                .filter_map(|s| s.meta["indicator"].as_str().map(String::from))
                .collect();
            indicators.sort();
            indicators.dedup();
            let mut missing = vec![];
            if !indicators.iter().any(|i| i == "availability" || i == "error-rate") {
                missing.push("errors/availability");
            }
            if !indicators.iter().any(|i| i == "latency") {
                missing.push("latency");
            }
            if !indicators.iter().any(|i| i == "saturation") {
                missing.push("saturation");
            }
            CoverageRow {
                asset_id: a.id.clone(),
                asset_title: a.title.clone(),
                criticality: a.meta["criticality"].as_str().unwrap_or("medium").into(),
                slo_count: linked.len(),
                indicators,
                missing_signals: missing,
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn error_budget_and_burn_rates_match_sre_math() {
        let doc = Doc {
            id: "SLO-001".into(),
            kind: "slo".into(),
            title: "Orders API Availability".into(),
            path: "observability/SLO-001.md".into(),
            tags: vec![],
            body: String::new(),
            revision: "r1".into(),
            meta: json!({
                "id": "SLO-001", "kind": "slo", "title": "Orders API Availability",
                "indicator": "availability", "target_pct": 99.9, "window_days": 30,
                "asset": "AST-001", "owner": "Platform", "runbook": "RUN-K8S-001"
            }),
        };
        let a = assess(&doc);
        assert_eq!(a.error_budget_pct, 0.1);
        assert_eq!(a.error_budget_minutes, 43.2);
        assert_eq!(a.allowed_bad_per_100k, 100.0);
        assert_eq!(a.burn_policies.len(), 3);
        assert!(a.findings.is_empty(), "{:?}", a.findings);
        assert!(a.prometheus_rule_yaml.contains("SloFastBurn_SLO_001"));
        assert!(a.prometheus_rule_yaml.contains("runbook: \"RUN-K8S-001\""));
        assert!(a.otel_snippet_yaml.contains("service.name"));
    }

    #[test]
    fn validates_slo_bounds_and_https_dashboard() {
        let mut e = vec![];
        let bad = json!({ "id": "S-1", "indicator": "vibes", "target_pct": 100.0, "window_days": 0, "dashboard_url": "http://grafana.local" });
        validate(bad.as_object().unwrap(), &mut e);
        assert_eq!(e.len(), 5, "{e:?}");
    }
}
