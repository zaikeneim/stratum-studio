//! Five preinstalled demonstration workspaces (SPEC §4.23): ready-to-explore projects covering
//! Kubernetes/EKS, FinTech DR, Legacy Modernization, SRE Observability and Event-Driven pipelines.
//! Every document declares explicitly that its data are synthetic demonstration scenarios.

use crate::doc;
use crate::workspace::{self, WorkspaceKind};
use serde::Serialize;
use serde_json::{json, Value as J};
use std::fs;
use std::path::Path;

#[derive(Debug, Clone, Serialize)]
pub struct DemoInfo {
    pub id: &'static str,
    pub title: &'static str,
    pub subtitle: &'static str,
    pub highlights: &'static [&'static str],
}

pub const DEMOS: &[DemoInfo] = &[
    DemoInfo {
        id: "ecommerce-eks",
        title: "E-Commerce su Kubernetes / EKS",
        subtitle: "Piattaforma ordini con vista AS-IS, proposta TO-BE HA, backup PostgreSQL, migrazione canary, SLO e Readiness Review.",
        highlights: &["Architetture AS-IS + TO-BE", "Backup PostgreSQL PITR", "Piano migrazione Canary", "SLO & Readiness Review"],
    },
    DemoInfo {
        id: "fintech-dr",
        title: "Pagamenti Core & Disaster Recovery",
        subtitle: "Core pagamenti critico con requisiti RPO 5 min, strategie 3-2-1, rischi normativi, ADR e PRR.",
        highlights: &["Strategie DR a confronto", "Rischio regolatorio", "SLO 99.99%", "Production Readiness Review"],
    },
    DemoInfo {
        id: "legacy-modernization",
        title: "Modernizzazione Monolite → Microservizi",
        subtitle: "Decomposizione incrementale Strangler Fig con ADR, confronto AS-IS/TO-BE, backlog RICE/WSJF e debito tecnico.",
        highlights: &["Strategia Strangler Fig", "Confronto AS-IS vs TO-BE", "Backlog RICE & Debito tecnico", "ADR accettato"],
    },
    DemoInfo {
        id: "observability-sre",
        title: "Piattaforma SRE & Observability",
        subtitle: "Copertura Golden Signals su più servizi, 3 SLO con burn-rate, matrice RACI e piano onboarding 90 giorni.",
        highlights: &["3 SLO Golden Signals", "Regole Prometheus & OTel", "Matrice RACI", "Piano 90 giorni"],
    },
    DemoInfo {
        id: "event-driven-pipeline",
        title: "Pipeline Event-Driven (RabbitMQ, Redis, MongoDB)",
        subtitle: "Flusso asincrono ad alto throughput con analisi SPOF, backup MongoDB oplog e SLO di freschezza dati.",
        highlights: &["Topologia RabbitMQ/Mongo/Redis", "Backup MongoDB oplog", "SLO Freshness & Throughput", "Analisi rischi SPOF"],
    },
];

fn write_doc(root: &Path, rel: &str, meta: J, body: &str) -> Result<(), String> {
    let full = root.join(rel);
    if let Some(parent) = full.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let text = doc::render(&meta, body);
    fs::write(&full, text).map_err(|e| format!("{rel}: {e}"))
}

const DEMO_NOTE: &str = "> *Dati dimostrativi preinstallati da Stratum Studio: non rappresentano sistemi o organizzazioni reali.*\n\n";

/// Creates a new workspace populated with starter Academy/Glossary/Runbooks plus the chosen demo.
pub fn create_demo(root: &Path, demo_id: &str) -> Result<(), String> {
    let info = DEMOS.iter().find(|d| d.id == demo_id).ok_or_else(|| format!("demo sconosciuta: {demo_id}"))?;
    workspace::create(root, &format!("Demo — {}", info.title), WorkspaceKind::Company, true)?;
    match demo_id {
        "ecommerce-eks" => seed_ecommerce(root),
        "fintech-dr" => seed_fintech(root),
        "legacy-modernization" => seed_legacy(root),
        "observability-sre" => seed_observability(root),
        "event-driven-pipeline" => seed_event_driven(root),
        _ => unreachable!(),
    }
}

fn seed_ecommerce(root: &Path) -> Result<(), String> {
    write_doc(root, "inventory/AST-001.md", json!({
        "id": "AST-001", "kind": "asset", "title": "Orders API", "asset_type": "service",
        "environment": "prod", "criticality": "critical", "lifecycle": "active", "evidence": "declared",
        "owner_team": "Checkout Team", "exposure": "public", "tech": ["nodejs", "kubernetes"]
    }), &format!("{DEMO_NOTE}API pubblica per la gestione degli ordini e-commerce su EKS."))?;

    write_doc(root, "inventory/AST-002.md", json!({
        "id": "AST-002", "kind": "asset", "title": "Orders PostgreSQL", "asset_type": "database",
        "environment": "prod", "criticality": "critical", "lifecycle": "active", "evidence": "declared",
        "owner_team": "Data Platform", "exposure": "internal", "tech": ["postgresql"]
    }), &format!("{DEMO_NOTE}Database transazionale principale degli ordini (PostgreSQL 17)."))?;

    write_doc(root, "architecture/arch-1.md", json!({
        "id": "arch-1", "kind": "architecture", "title": "E-Commerce Ordini (AS-IS)", "scenario": "as-is",
        "level": "container", "environment": "prod", "criticality": "critical",
        "nodes": [
            { "id": "api", "name": "Orders API", "element_type": "container", "component": "nodejs-api", "technology": "Node.js", "asset_id": "AST-001", "properties": { "port": 8080, "health_endpoint": "/healthz" }, "facts": { "replicas": 1, "exposure": "public" }, "position": { "x": 40, "y": 40 } },
            { "id": "db", "name": "Orders DB", "element_type": "container", "component": "postgresql", "technology": "PostgreSQL", "asset_id": "AST-002", "properties": { "version": "17" }, "position": { "x": 40, "y": 240 } },
            { "id": "cache", "name": "Redis Cache", "element_type": "container", "component": "redis", "technology": "Redis", "position": { "x": 340, "y": 240 } }
        ],
        "relationships": [
            { "id": "r1", "source": "api", "target": "db", "label": "SQL", "kind": "database", "encrypted": true },
            { "id": "r2", "source": "api", "target": "cache", "label": "Sessioni", "kind": "tcp", "encrypted": true }
        ]
    }), &format!("{DEMO_NOTE}Topologia attuale con una sola replica di Orders API (SPOF applicativo)."))?;

    write_doc(root, "architecture/arch-2.md", json!({
        "id": "arch-2", "kind": "architecture", "title": "E-Commerce Ordini HA (TO-BE)", "scenario": "to-be",
        "baseline": "arch-1", "branch_status": "active", "level": "container", "environment": "prod", "criticality": "critical",
        "nodes": [
            { "id": "api", "name": "Orders API", "element_type": "container", "component": "nodejs-api", "technology": "Node.js", "asset_id": "AST-001", "properties": { "port": 8080, "health_endpoint": "/healthz" }, "facts": { "replicas": 3, "exposure": "public" }, "position": { "x": 40, "y": 40 } },
            { "id": "db", "name": "Orders DB", "element_type": "container", "component": "postgresql", "technology": "PostgreSQL", "asset_id": "AST-002", "properties": { "version": "17" }, "position": { "x": 40, "y": 240 } },
            { "id": "cache", "name": "Redis Cache", "element_type": "container", "component": "redis", "technology": "Redis", "position": { "x": 340, "y": 240 } }
        ],
        "relationships": [
            { "id": "r1", "source": "api", "target": "db", "label": "SQL", "kind": "database", "encrypted": true },
            { "id": "r2", "source": "api", "target": "cache", "label": "Sessioni", "kind": "tcp", "encrypted": true }
        ]
    }), &format!("{DEMO_NOTE}Proposta HA con 3 repliche di Orders API: confrontabile nel Validation Lab con `instance-loss`."))?;

    write_doc(root, "decisions/ADR-001.md", json!({
        "id": "ADR-001", "kind": "adr", "title": "Scalare Orders API a 3 repliche multi-AZ con PDB",
        "status": "accepted", "date": "2026-12-01", "decision": "Adottare 3 repliche minime e PodDisruptionBudget minAvailable=2.",
        "architectures": ["arch-1", "arch-2"], "assets": ["AST-001"]
    }), &format!("{DEMO_NOTE}## Contesto\n\nUn singolo pod rende ogni deploy o riavvio un disservizio visibile agli utenti."))?;

    write_doc(root, "risks/RISK-001.md", json!({
        "id": "RISK-001", "kind": "risk", "title": "SPOF su Orders API durante i rollout",
        "status": "mitigating", "probability": 4, "impact": 4, "assets": ["AST-001"], "owner": "Checkout Team",
        "mitigation": "Scalare a 3 repliche multi-AZ con PodDisruptionBudget (arch-2) e validare con instance-loss."
    }), &format!("{DEMO_NOTE}Mitigato dalla proposta arch-2 e validabile in Architecture Validation Lab."))?;

    write_doc(root, "backup/BKS-001.md", json!({
        "id": "BKS-001", "kind": "backup_strategy", "title": "Orders DB — Base backup + WAL PITR",
        "asset": "AST-002", "technology": "postgresql", "method": "physical-pitr",
        "rpo_minutes": 5, "rto_minutes": 30, "frequency_hours": 24, "retention_days": 30, "log_interval_minutes": 1,
        "copies": 3, "media_types": 2, "offsite": true, "encrypted": true, "immutable": true, "owner": "Data Platform"
    }), &format!("{DEMO_NOTE}Strategia 3-2-1 con archiviazione WAL continua per PITR."))?;

    write_doc(root, "migrations/MIG-001.md", json!({
        "id": "MIG-001", "kind": "migration_plan", "title": "Cutover Orders API verso topologia HA",
        "strategy": "canary", "status": "planned", "environment": "prod", "owner": "Checkout Team",
        "source_architecture": "arch-1", "target_architecture": "arch-2", "assets": ["AST-001", "AST-002"],
        "rollback_trigger": "5xx > 0.5% per 5 min oppure p95 > 400 ms",
        "phases": [
            { "name": "Attiva 3 repliche + PDB in canary 10%", "duration_minutes": 15, "verification": "Error rate < 0.1% e pod Ready 3/3", "rollback_step": "Riporta peso Ingress canary a 0%", "done": false },
            { "name": "Promuovi traffico al 100%", "duration_minutes": 20, "verification": "Smoke test checkout e metriche SLO verdi", "rollback_step": "Ripristina Deployment precedente con helm rollback", "done": false }
        ],
        "checks": [
            { "label": "Backup PITR verificato nel Backup Validation Lab", "category": "backup", "required": true, "passed": false },
            { "label": "Validation Lab superato su arch-2", "category": "architecture", "required": true, "passed": false }
        ]
    }), &format!("{DEMO_NOTE}Piano canary senza downtime previsto."))?;

    write_doc(root, "observability/SLO-001.md", json!({
        "id": "SLO-001", "kind": "slo", "title": "Disponibilità Orders API",
        "indicator": "availability", "target_pct": 99.9, "window_days": 30,
        "asset": "AST-001", "architecture": "arch-2", "runbook": "RUN-K8S-023", "owner": "Checkout Team"
    }), &format!("{DEMO_NOTE}Error budget 43,2 min/mese su richieste HTTP non-5xx."))?;

    write_doc(root, "readiness/PRR-001.md", json!({
        "id": "PRR-001", "kind": "readiness_review", "title": "Go-live Orders API HA",
        "status": "in-review", "reviewer": "Principal SRE", "review_date": "2026-12-16",
        "asset": "AST-001", "architecture": "arch-2", "migration": "MIG-001",
        "items": [
            { "pillar": "architecture", "label": "Eliminazione SPOF su Orders API", "required": true, "status": "passed" },
            { "pillar": "backup-dr", "label": "Restore PITR verificato su AST-002", "required": true, "status": "pending" },
            { "pillar": "observability", "label": "SLO e alert di burn-rate definiti", "required": true, "status": "passed" },
            { "pillar": "security", "label": "Nessun segreto in chiaro nei manifest", "required": true, "status": "passed" },
            { "pillar": "operations", "label": "Runbook 503 collegato agli alert", "required": true, "status": "passed" },
            { "pillar": "deployment", "label": "Rollback canary testato in staging", "required": true, "status": "pending" }
        ]
    }), &format!("{DEMO_NOTE}Revisione di prontezza prima del cutover HA."))?;
    Ok(())
}

fn seed_fintech(root: &Path) -> Result<(), String> {
    write_doc(root, "inventory/AST-001.md", json!({
        "id": "AST-001", "kind": "asset", "title": "Ledger PostgreSQL", "asset_type": "database",
        "environment": "prod", "criticality": "critical", "lifecycle": "active", "evidence": "declared",
        "owner_team": "Core Payments", "exposure": "internal", "tech": ["postgresql"]
    }), &format!("{DEMO_NOTE}Database contabile dei pagamenti soggetto a requisiti di continuità e audit."))?;

    write_doc(root, "inventory/AST-002.md", json!({
        "id": "AST-002", "kind": "asset", "title": "Payments Gateway API", "asset_type": "service",
        "environment": "prod", "criticality": "critical", "lifecycle": "active", "evidence": "declared",
        "owner_team": "Core Payments", "exposure": "public", "tech": ["java", "kubernetes"]
    }), &format!("{DEMO_NOTE}Gateway autorizzazione pagamenti ad alta criticità."))?;

    write_doc(root, "backup/BKS-001.md", json!({
        "id": "BKS-001", "kind": "backup_strategy", "title": "Ledger — Dump logico notturno (baseline inadeguata)",
        "asset": "AST-001", "technology": "postgresql", "method": "logical-dump",
        "rpo_minutes": 5, "rto_minutes": 15, "frequency_hours": 24, "retention_days": 30, "data_gb": 120,
        "encrypted": true, "owner": "Core Payments"
    }), &format!("{DEMO_NOTE}Strategia storica da confrontare in Backup & DR Studio con BKS-002."))?;

    write_doc(root, "backup/BKS-002.md", json!({
        "id": "BKS-002", "kind": "backup_strategy", "title": "Ledger — PITR continuo 3-2-1 immutabile",
        "asset": "AST-001", "technology": "postgresql", "method": "physical-pitr",
        "rpo_minutes": 5, "rto_minutes": 15, "frequency_hours": 24, "retention_days": 90, "log_interval_minutes": 1,
        "data_gb": 120, "copies": 3, "media_types": 2, "offsite": true, "encrypted": true, "immutable": true,
        "deletion_protection": true, "restore_test_days": 30, "owner": "Core Payments"
    }), &format!("{DEMO_NOTE}Strategia conforme a RPO 5 min e regola 3-2-1 con immutabilità."))?;

    write_doc(root, "risks/RISK-001.md", json!({
        "id": "RISK-001", "kind": "risk", "title": "Perdita transazioni > 5 min in caso di guasto storage",
        "status": "open", "probability": 3, "impact": 5, "assets": ["AST-001"], "owner": "Core Payments"
    }), &format!("{DEMO_NOTE}Rischio critico (punteggio 15) finché il PITR non è verificato con restore reale."))?;

    write_doc(root, "observability/SLO-001.md", json!({
        "id": "SLO-001", "kind": "slo", "title": "Disponibilità Payments Gateway",
        "indicator": "availability", "target_pct": 99.99, "window_days": 30,
        "asset": "AST-002", "runbook": "RUN-K8S-023", "owner": "Core Payments"
    }), &format!("{DEMO_NOTE}Target stringente (4,32 min/mese): richiede failover automatico e zero-downtime deploy."))?;

    write_doc(root, "readiness/PRR-001.md", json!({
        "id": "PRR-001", "kind": "readiness_review", "title": "Audit DR Core Payments Q4",
        "status": "in-review", "reviewer": "Risk & Compliance Lead", "review_date": "2026-12-16",
        "asset": "AST-001",
        "items": [
            { "pillar": "backup-dr", "label": "Restore PITR verificato < 15 min", "required": true, "status": "pending" },
            { "pillar": "security", "label": "Immutabilità e cifratura backup verificate", "required": true, "status": "passed" },
            { "pillar": "operations", "label": "Runbook DR provato dal team on-call", "required": true, "status": "pending" }
        ]
    }), &format!("{DEMO_NOTE}Review bloccata dal rischio aperto e dal restore test ancora da eseguire."))?;
    Ok(())
}

fn seed_legacy(root: &Path) -> Result<(), String> {
    write_doc(root, "inventory/AST-001.md", json!({
        "id": "AST-001", "kind": "asset", "title": "ERP Monolith", "asset_type": "service",
        "environment": "prod", "criticality": "high", "lifecycle": "deprecated", "evidence": "declared",
        "owner_team": "Legacy Core", "tech": ["php", "postgresql"]
    }), &format!("{DEMO_NOTE}Monolite storico in dismissione progressiva."))?;

    write_doc(root, "architecture/arch-1.md", json!({
        "id": "arch-1", "kind": "architecture", "title": "ERP Monolite (AS-IS)", "scenario": "as-is",
        "level": "container", "environment": "prod", "criticality": "high",
        "nodes": [
            { "id": "mono", "name": "ERP Monolith", "element_type": "container", "component": "legacy-application", "technology": "PHP", "asset_id": "AST-001", "facts": { "replicas": 1 }, "position": { "x": 40, "y": 40 } },
            { "id": "db", "name": "ERP DB", "element_type": "container", "component": "postgresql", "technology": "PostgreSQL", "properties": { "version": "16" }, "position": { "x": 40, "y": 240 } }
        ],
        "relationships": [
            { "id": "r1", "source": "mono", "target": "db", "label": "SQL condiviso", "kind": "database" }
        ]
    }), &format!("{DEMO_NOTE}Architettura monolitica iniziale."))?;

    write_doc(root, "architecture/arch-2.md", json!({
        "id": "arch-2", "kind": "architecture", "title": "ERP Strangler Fig (TO-BE)", "scenario": "to-be",
        "baseline": "arch-1", "branch_status": "active", "level": "container", "environment": "prod", "criticality": "high",
        "nodes": [
            { "id": "mono", "name": "ERP Monolith", "element_type": "container", "component": "legacy-application", "technology": "PHP", "asset_id": "AST-001", "facts": { "replicas": 1 }, "position": { "x": 40, "y": 40 } },
            { "id": "billing", "name": "Billing Service", "element_type": "container", "component": "nodejs-api", "technology": "Node.js", "properties": { "port": 8080 }, "facts": { "replicas": 2 }, "position": { "x": 340, "y": 40 } },
            { "id": "db", "name": "ERP DB", "element_type": "container", "component": "postgresql", "technology": "PostgreSQL", "properties": { "version": "17" }, "position": { "x": 40, "y": 240 } }
        ],
        "relationships": [
            { "id": "r1", "source": "mono", "target": "db", "label": "SQL", "kind": "database", "encrypted": true },
            { "id": "r2", "source": "billing", "target": "db", "label": "Schema billing", "kind": "database", "encrypted": true }
        ]
    }), &format!("{DEMO_NOTE}Estrazione del primo dominio (Billing) via Strangler Fig."))?;

    write_doc(root, "migrations/MIG-001.md", json!({
        "id": "MIG-001", "kind": "migration_plan", "title": "Estrazione dominio Billing (Strangler Fig)",
        "strategy": "strangler-fig", "status": "planned", "environment": "prod", "owner": "Architecture Guild",
        "source_architecture": "arch-1", "target_architecture": "arch-2", "assets": ["AST-001"],
        "rollback_trigger": "Discrepanza importi > 0 o errori fatturazione > 0.1%",
        "phases": [
            { "name": "Shadow traffic in lettura su Billing Service", "duration_minutes": 60, "verification": "Diff risposte 0%", "rollback_step": "Disattiva mirror sull'Ingress", "done": true },
            { "name": "Routing scritture /api/billing verso nuovo servizio", "duration_minutes": 30, "verification": "Fatture emesse coerenti", "rollback_step": "Ripristina regola Ingress verso monolite", "done": false }
        ],
        "checks": [
            { "label": "ADR approvato dal comitato tecnico", "category": "architecture", "required": true, "passed": true },
            { "label": "Test di riconciliazione contabile superati", "category": "data", "required": true, "passed": false }
        ]
    }), &format!("{DEMO_NOTE}Migrazione incrementale dominio per dominio."))?;

    write_doc(root, "backlog/BL-001.md", json!({
        "id": "BL-001", "kind": "backlog_item", "title": "Estrarre modulo fatturazione dal monolite",
        "item_type": "tech-debt", "status": "in-progress", "horizon": "now", "assets": ["AST-001"],
        "business_value": 8, "risk_reduction": 9, "effort": 5, "reach": 500, "impact": 3, "confidence": 80
    }), &format!("{DEMO_NOTE}Item di debito tecnico prioritario nel backlog di governance."))?;
    Ok(())
}

fn seed_observability(root: &Path) -> Result<(), String> {
    for (id, title, crit) in [
        ("AST-001", "Storefront API", "critical"),
        ("AST-002", "Search Engine", "high"),
        ("AST-003", "Notification Worker", "medium"),
    ] {
        write_doc(root, &format!("inventory/{id}.md"), json!({
            "id": id, "kind": "asset", "title": title, "asset_type": "service",
            "environment": "prod", "criticality": crit, "lifecycle": "active", "evidence": "declared",
            "owner_team": "SRE & Platform", "tech": ["kubernetes", "prometheus"]
        }), &format!("{DEMO_NOTE}Servizio monitorato con Golden Signals."))?;
    }

    write_doc(root, "observability/SLO-001.md", json!({
        "id": "SLO-001", "kind": "slo", "title": "Storefront API — Disponibilità",
        "indicator": "availability", "target_pct": 99.95, "window_days": 30,
        "asset": "AST-001", "runbook": "RUN-K8S-023", "owner": "SRE & Platform"
    }), &format!("{DEMO_NOTE}SLO principale di disponibilità sull'edge pubblico."))?;

    write_doc(root, "observability/SLO-002.md", json!({
        "id": "SLO-002", "kind": "slo", "title": "Storefront API — Latenza p95",
        "indicator": "latency", "target_pct": 99.0, "window_days": 30, "threshold": "p95 <= 250 ms",
        "asset": "AST-001", "runbook": "RUN-K8S-024", "owner": "SRE & Platform"
    }), &format!("{DEMO_NOTE}SLO di latenza per rilevare degrado prima dei timeout."))?;

    write_doc(root, "observability/SLO-003.md", json!({
        "id": "SLO-003", "kind": "slo", "title": "Search Engine — Saturazione CPU/RAM",
        "indicator": "saturation", "target_pct": 99.5, "window_days": 28, "threshold": "memory < 80% limit",
        "asset": "AST-002", "runbook": "RUN-K8S-024", "owner": "SRE & Platform"
    }), &format!("{DEMO_NOTE}Previene OOMKilled sotto picco di traffico."))?;

    write_doc(root, "raci/RACI-001.md", json!({
        "id": "RACI-001", "kind": "raci", "title": "Responsabilità Incident & Observability",
        "assets": ["AST-001", "AST-002"],
        "activities": [
            { "activity": "Definizione SLO ed Error Budget", "responsible": "SRE Lead", "accountable": "TPO", "consulted": "Backend Dev", "informed": "Engineering" },
            { "activity": "Risposta alert Fast Burn (page)", "responsible": "Backend Dev", "accountable": "SRE Lead", "consulted": "Platform", "informed": "TPO" }
        ]
    }), &format!("{DEMO_NOTE}Matrice RACI chiara per gestione SLO e incidenti."))?;

    write_doc(root, "onboarding/ONB-001.md", json!({
        "id": "ONB-001", "kind": "onboarding", "title": "Piano primi 90 giorni — SRE Platform",
        "start_date": "2026-12-01",
        "tasks": [
            { "phase": 1, "task": "Mappare Golden Signals sui servizi critici", "done": true },
            { "phase": 2, "task": "Collegare Prometheus e Grafana in Live Discovery", "done": false },
            { "phase": 3, "task": "Eseguire prima Production Readiness Review trimestrale", "done": false }
        ]
    }), &format!("{DEMO_NOTE}Piano di adozione SRE nei primi 90 giorni."))?;
    Ok(())
}

fn seed_event_driven(root: &Path) -> Result<(), String> {
    write_doc(root, "inventory/AST-001.md", json!({
        "id": "AST-001", "kind": "asset", "title": "Events Broker RabbitMQ", "asset_type": "queue",
        "environment": "prod", "criticality": "critical", "lifecycle": "active", "evidence": "declared",
        "owner_team": "Messaging Team", "tech": ["rabbitmq"]
    }), &format!("{DEMO_NOTE}Broker eventi centrale della pipeline."))?;

    write_doc(root, "inventory/AST-002.md", json!({
        "id": "AST-002", "kind": "asset", "title": "Catalog MongoDB", "asset_type": "database",
        "environment": "prod", "criticality": "high", "lifecycle": "active", "evidence": "declared",
        "owner_team": "Messaging Team", "tech": ["mongodb"]
    }), &format!("{DEMO_NOTE}Store documentale aggiornato dai consumer."))?;

    write_doc(root, "architecture/arch-1.md", json!({
        "id": "arch-1", "kind": "architecture", "title": "Pipeline Event-Driven (AS-IS)", "scenario": "as-is",
        "level": "container", "environment": "prod", "criticality": "high",
        "nodes": [
            { "id": "ingest", "name": "Ingest API", "element_type": "container", "component": "nodejs-api", "technology": "Node.js", "properties": { "port": 8080 }, "facts": { "replicas": 2 }, "position": { "x": 40, "y": 40 } },
            { "id": "worker", "name": "Event Consumer", "element_type": "container", "component": "nodejs-worker", "technology": "Node.js", "facts": { "replicas": 2 }, "position": { "x": 340, "y": 40 } },
            { "id": "mq", "name": "RabbitMQ", "element_type": "container", "component": "rabbitmq", "technology": "RabbitMQ", "asset_id": "AST-001", "position": { "x": 190, "y": 220 } },
            { "id": "mongo", "name": "Catalog MongoDB", "element_type": "container", "component": "mongodb", "technology": "MongoDB", "asset_id": "AST-002", "position": { "x": 460, "y": 220 } }
        ],
        "relationships": [
            { "id": "r1", "source": "ingest", "target": "mq", "label": "AMQP", "kind": "messaging", "encrypted": true },
            { "id": "r2", "source": "worker", "target": "mq", "label": "Consume", "kind": "messaging", "encrypted": true },
            { "id": "r3", "source": "worker", "target": "mongo", "label": "Upsert", "kind": "database", "encrypted": true }
        ]
    }), &format!("{DEMO_NOTE}Pipeline asincrona testabile in Configuration Studio e Validation Lab."))?;

    write_doc(root, "backup/BKS-001.md", json!({
        "id": "BKS-001", "kind": "backup_strategy", "title": "Catalog MongoDB — mongodump --oplog",
        "asset": "AST-002", "technology": "mongodb", "method": "logical-dump-oplog",
        "rpo_minutes": 60, "rto_minutes": 45, "frequency_hours": 1, "retention_days": 14,
        "copies": 3, "media_types": 2, "offsite": true, "encrypted": true, "owner": "Messaging Team"
    }), &format!("{DEMO_NOTE}Backup coerente con oplog verificabile nel Backup Validation Lab."))?;

    write_doc(root, "observability/SLO-001.md", json!({
        "id": "SLO-001", "kind": "slo", "title": "Freschezza catalogo eventi",
        "indicator": "freshness", "target_pct": 99.5, "window_days": 30, "threshold": "lag < 30 s",
        "asset": "AST-001", "architecture": "arch-1", "owner": "Messaging Team"
    }), &format!("{DEMO_NOTE}Misura il ritardo end-to-end tra ingest e persistenza su MongoDB."))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn all_five_demos_create_and_open_with_zero_issues() {
        assert_eq!(DEMOS.len(), 5);
        for d in DEMOS {
            let dir = tempfile::tempdir().unwrap();
            let ws_dir = dir.path().join(d.id);
            create_demo(&ws_dir, d.id).unwrap();
            let ws = workspace::open(&ws_dir).unwrap();
            assert!(ws.issues.is_empty(), "demo {} has issues: {:?}", d.id, ws.issues);
            let tracks = ws.index.list("track").unwrap();
            let lessons = ws.index.list("lesson").unwrap();
            let terms = ws.index.list("term").unwrap();
            assert_eq!(tracks.len(), 16, "bundled academy tracks present");
            assert!(lessons.len() >= 33, "bundled academy lessons present: {}", lessons.len());
            assert!(terms.len() >= 31, "bundled glossary terms present: {}", terms.len());
        }
    }
}
