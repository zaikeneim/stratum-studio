//! Architecture Drift & Impact Analysis (Stratum 3.0 M7, WP-7.4, SPEC §25.3, §25.4, §19.6).
//!
//! Compares up to five workspace sources without fabricating data:
//! 1. Designed (Architecture document)
//! 2. Generated / on-disk (`infrastructure/` Kubernetes YAML)
//! 3. Imported (Asset Inventory documents)
//! 4. Git working tree (read-only `git status --porcelain -- infrastructure/`, optional)
//! 5. Discovered (sanitized Live Discovery snapshots in `discovery/*.json`)
//!
//! Epistemic rule (§25.3): properties not collected by a source or unavailable sources are ALWAYS
//! classified as `not-detected` (never falsely reported as `drift` or `aligned`).
//! Impact rule (§19.6): impacted runbooks, SLOs, backup strategies, ADRs and DR plans are flagged
//! `review-required` with explicit justification and are NEVER automatically overwritten.

use crate::doc::Doc;
use crate::recovery::{ArchGraph, DrPlan};
use crate::{exec, k8s};
use serde::Serialize;
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;
use std::time::Duration;

#[derive(Debug, Clone, Serialize)]
pub struct SourceStatus {
    pub source: &'static str,
    pub label: &'static str,
    pub available: bool,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct DriftItem {
    pub subject: String,
    pub property: String,
    /// `aligned` | `drift` | `not-detected`
    pub status: &'static str,
    pub severity: &'static str,
    pub designed: Option<String>,
    pub generated: Option<String>,
    pub imported: Option<String>,
    pub discovered: Option<String>,
    pub explanation: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct ImpactedArtifact {
    pub id: String,
    /// `procedure` | `slo` | `backup_strategy` | `adr` | `dr_plan`
    pub kind: &'static str,
    pub title: String,
    /// Always `review-required` — custom procedures are never rewritten automatically (§19.6).
    pub state: &'static str,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct DriftSummary {
    pub aligned: usize,
    pub drift: usize,
    pub not_detected: usize,
    pub impacted_review_required: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct DriftReport {
    pub architecture_id: String,
    pub architecture_title: String,
    pub analyzed_at: String,
    pub sources: Vec<SourceStatus>,
    pub git_dirty_infra_files: Vec<String>,
    pub items: Vec<DriftItem>,
    pub impacted: Vec<ImpactedArtifact>,
    pub summary: DriftSummary,
}

#[derive(Debug, Clone)]
struct DiskWorkload {
    name: String,
    replicas: Option<i64>,
    images: Vec<String>,
    file: String,
}

#[derive(Debug, Clone)]
struct LiveWorkload {
    connection: String,
    name: String,
    kind: String,
    namespace: String,
    replicas: Option<i64>,
    ready: Option<i64>,
    images: Vec<String>,
}

fn norm(s: &str) -> String {
    s.to_ascii_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect::<String>()
        .trim_matches('-')
        .to_string()
}

fn scan_disk_workloads(root: &Path) -> Vec<DiskWorkload> {
    let infra = root.join("infrastructure");
    if !infra.is_dir() {
        return Vec::new();
    }
    let mut out = Vec::new();
    collect_disk(&infra, &infra, &mut out);
    out
}

fn collect_disk(base: &Path, dir: &Path, out: &mut Vec<DiskWorkload>) {
    let Ok(entries) = fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_dir() {
            let name = entry.file_name().to_string_lossy().to_string();
            if name != "templates" && !name.starts_with('.') {
                collect_disk(base, &p, out);
            }
        } else if p.extension().and_then(|e| e.to_str()).is_some_and(|e| e == "yaml" || e == "yml") {
            let Ok(text) = fs::read_to_string(&p) else { continue };
            if !text.contains("apiVersion:") || !text.contains("kind:") || text.contains("{{") {
                continue;
            }
            let rel = p.strip_prefix(base).unwrap_or(&p).to_string_lossy().replace('\\', "/");
            let (docs, _) = k8s::parse_docs(&rel, &text);
            for m in docs {
                let kind = m.value["kind"].as_str().unwrap_or_default();
                if !matches!(kind, "Deployment" | "StatefulSet" | "DaemonSet" | "CronJob") {
                    continue;
                }
                let name = m.value["metadata"]["name"].as_str().unwrap_or_default().to_string();
                if name.is_empty() {
                    continue;
                }
                let replicas = m.value["spec"]["replicas"].as_i64();
                let tpl = if kind == "CronJob" { &m.value["spec"]["jobTemplate"]["spec"]["template"] } else { &m.value["spec"]["template"] };
                let images = tpl["spec"]["containers"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(|c| c["image"].as_str().map(String::from))
                    .collect();
                out.push(DiskWorkload { name, replicas, images, file: rel.clone() });
            }
        }
    }
}

fn scan_discovery_workloads(root: &Path) -> (usize, Vec<LiveWorkload>) {
    let dir = root.join("discovery");
    if !dir.is_dir() {
        return (0, Vec::new());
    }
    let mut snapshots = 0usize;
    let mut out = Vec::new();
    let Ok(entries) = fs::read_dir(&dir) else { return (0, out) };
    for entry in entries.flatten() {
        let p = entry.path();
        if p.extension().and_then(|e| e.to_str()) != Some("json") {
            continue;
        }
        let Ok(text) = fs::read_to_string(&p) else { continue };
        let Ok(val) = serde_json::from_str::<Value>(&text) else { continue };
        if val["type"].as_str() != Some("kubernetes") {
            continue;
        }
        snapshots += 1;
        let conn = val["connection"].as_str().unwrap_or("discovery").to_string();
        for wl in val["workloads"].as_array().into_iter().flatten() {
            let Some(name) = wl["name"].as_str() else { continue };
            let images = wl["images"].as_array().into_iter().flatten().filter_map(|v| v.as_str().map(String::from)).collect();
            out.push(LiveWorkload {
                connection: conn.clone(),
                name: name.to_string(),
                kind: wl["kind"].as_str().unwrap_or("Deployment").to_string(),
                namespace: wl["namespace"].as_str().unwrap_or("default").to_string(),
                replicas: wl["replicas"].as_i64(),
                ready: wl["ready"].as_i64(),
                images,
            });
        }
    }
    (snapshots, out)
}

fn read_git_infra_changes(root: &Path) -> (bool, Vec<String>) {
    let dir = root.to_string_lossy().to_string();
    let check = exec::run("git", &["-C".into(), dir.clone(), "rev-parse".into(), "--is-inside-work-tree".into()], None, &[], Duration::from_secs(5));
    if !check.is_ok_and(|o| o.code == Some(0) && o.stdout.trim() == "true") {
        return (false, Vec::new());
    }
    let out = exec::run("git", &["-C".into(), dir, "status".into(), "--porcelain".into(), "--".into(), "infrastructure".into()], None, &[], Duration::from_secs(5));
    let dirty = out
        .ok()
        .filter(|o| o.code == Some(0))
        .map(|o| {
            o.stdout
                .lines()
                .map(str::trim)
                .filter(|l| !l.is_empty())
                .map(String::from)
                .collect()
        })
        .unwrap_or_default();
    (true, dirty)
}

#[allow(clippy::too_many_arguments)]
pub fn analyze_drift(
    root: &Path,
    arch: &Doc,
    assets: &[Doc],
    procedures: &[Doc],
    slos: &[Doc],
    strategies: &[Doc],
    adrs: &[Doc],
    dr_plans: &[DrPlan],
) -> Result<DriftReport, String> {
    let graph: ArchGraph =
        serde_json::from_value(arch.meta.clone()).map_err(|e| format!("architettura non valida: {e}"))?;

    let disk_wls = scan_disk_workloads(root);
    let (disc_count, live_wls) = scan_discovery_workloads(root);
    let (git_ok, git_dirty) = read_git_infra_changes(root);
    let asset_by_id: HashMap<&str, &Doc> = assets.iter().map(|d| (d.id.as_str(), d)).collect();

    let sources = vec![
        SourceStatus {
            source: "designed",
            label: "Architettura progettata",
            available: true,
            detail: format!("{} ({} nodi, {} relazioni)", arch.id, graph.nodes.len(), graph.relationships.len()),
        },
        SourceStatus {
            source: "generated",
            label: "Configurazioni su disco (infrastructure/)",
            available: !disk_wls.is_empty(),
            detail: if disk_wls.is_empty() {
                "Nessun manifest Kubernetes statico trovato in infrastructure/".into()
            } else {
                format!("{} workload Kubernetes letti da infrastructure/", disk_wls.len())
            },
        },
        SourceStatus {
            source: "imported",
            label: "Asset Inventory",
            available: !assets.is_empty(),
            detail: format!("{} asset presenti nel workspace", assets.len()),
        },
        SourceStatus {
            source: "git",
            label: "Git (sola lettura)",
            available: git_ok,
            detail: if !git_ok {
                "Workspace non versionato con Git (controllo non eseguito)".into()
            } else if git_dirty.is_empty() {
                "Working tree infrastructure/ pulito".into()
            } else {
                format!("{} file modificati in infrastructure/ non committati", git_dirty.len())
            },
        },
        SourceStatus {
            source: "discovered",
            label: "Live Discovery (discovery/*.json)",
            available: disc_count > 0,
            detail: if disc_count == 0 {
                "Nessuno snapshot Live Discovery Kubernetes presente: proprietà live marcate come non rilevate".into()
            } else {
                format!("{disc_count} snapshot ({} workload rilevati)", live_wls.len())
            },
        },
    ];

    let mut items: Vec<DriftItem> = Vec::new();
    let mut matched_live: HashSet<usize> = HashSet::new();
    let mut linked_asset_ids: HashSet<String> = HashSet::new();
    let mut arch_techs: HashSet<String> = HashSet::new();
    let mut drifted_subjects: HashSet<String> = HashSet::new();

    for node in &graph.nodes {
        if let Some(aid) = &node.asset_id {
            linked_asset_ids.insert(aid.clone());
        }
        if let Some(t) = &node.technology {
            arch_techs.insert(t.to_ascii_lowercase());
        }
        let n_slug = norm(&node.name);
        let id_slug = norm(&node.id);
        let asset = node.asset_id.as_deref().and_then(|aid| asset_by_id.get(aid).copied());
        let disk = disk_wls.iter().find(|w| {
            let ws = norm(&w.name);
            ws == n_slug || ws == id_slug
        });
        let live_idx = live_wls.iter().position(|w| {
            let ws = norm(&w.name);
            ws == n_slug || ws == id_slug
        });
        let live = live_idx.map(|i| {
            matched_live.insert(i);
            &live_wls[i]
        });

        let props = node.properties.as_ref().and_then(Value::as_object);
        let designed_replicas = node
            .facts
            .replicas
            .map(|r| r as i64)
            .or_else(|| props.and_then(|p| p.get("replicas")).and_then(Value::as_i64));
        let designed_image = props.and_then(|p| p.get("image")).and_then(Value::as_str).map(String::from);
        let designed_ver = props
            .and_then(|p| p.get("version"))
            .and_then(Value::as_str)
            .map(String::from);

        let imported_replicas = asset.and_then(|a| a.meta["replicas"].as_i64());
        let imported_ver = asset.and_then(|a| a.meta["version"].as_str()).map(String::from);

        // 1. Replicas comparison across Designed / Generated / Imported / Discovered
        if designed_replicas.is_some() || disk.and_then(|d| d.replicas).is_some() || live.and_then(|l| l.replicas).is_some() {
            let d_s = designed_replicas.map(|v| v.to_string());
            let g_s = disk.and_then(|d| d.replicas).map(|v| v.to_string());
            let i_s = imported_replicas.map(|v| v.to_string());
            let l_s = live.and_then(|l| l.replicas).map(|v| v.to_string());
            let distinct: HashSet<&String> = [d_s.as_ref(), g_s.as_ref(), i_s.as_ref(), l_s.as_ref()]
                .into_iter()
                .flatten()
                .collect();
            if distinct.len() > 1 {
                drifted_subjects.insert(node.name.clone());
                items.push(DriftItem {
                    subject: node.name.clone(),
                    property: "replicas".into(),
                    status: "drift",
                    severity: "high",
                    designed: d_s,
                    generated: g_s,
                    imported: i_s,
                    discovered: l_s,
                    explanation: "Numero di repliche divergente tra architettura, manifest su disco, inventario e stato scoperto.".into(),
                });
            } else if live.is_none() && disk.is_none() && imported_replicas.is_none() {
                items.push(DriftItem {
                    subject: node.name.clone(),
                    property: "replicas".into(),
                    status: "not-detected",
                    severity: "info",
                    designed: d_s,
                    generated: None,
                    imported: None,
                    discovered: None,
                    explanation: "Repliche dichiarate nel modello, ma nessun manifest o snapshot Live Discovery corrispondente rilevato (non è un drift confermato).".into(),
                });
            } else {
                items.push(DriftItem {
                    subject: node.name.clone(),
                    property: "replicas".into(),
                    status: "aligned",
                    severity: "info",
                    designed: d_s,
                    generated: g_s,
                    imported: i_s,
                    discovered: l_s,
                    explanation: "Numero di repliche coerente tra le fonti osservate.".into(),
                });
            }
        }

        // 2. Container image comparison (when declared or observed)
        let disk_img = disk.and_then(|d| d.images.first().cloned());
        let live_img = live.and_then(|l| l.images.first().cloned());
        if designed_image.is_some() || disk_img.is_some() || live_img.is_some() {
            let distinct: HashSet<&String> = [designed_image.as_ref(), disk_img.as_ref(), live_img.as_ref()]
                .into_iter()
                .flatten()
                .collect();
            if distinct.len() > 1 {
                drifted_subjects.insert(node.name.clone());
                items.push(DriftItem {
                    subject: node.name.clone(),
                    property: "container.image".into(),
                    status: "drift",
                    severity: "high",
                    designed: designed_image,
                    generated: disk_img,
                    imported: imported_ver.clone(),
                    discovered: live_img,
                    explanation: "Immagine container divergente tra architettura, manifest su disco e stato live scoperto.".into(),
                });
            } else if disk_img.is_none() && live_img.is_none() {
                items.push(DriftItem {
                    subject: node.name.clone(),
                    property: "container.image".into(),
                    status: "not-detected",
                    severity: "info",
                    designed: designed_image,
                    generated: None,
                    imported: imported_ver.clone(),
                    discovered: None,
                    explanation: "Immagine definita sul modello ma non rilevata su disco né in Live Discovery.".into(),
                });
            } else {
                items.push(DriftItem {
                    subject: node.name.clone(),
                    property: "container.image".into(),
                    status: "aligned",
                    severity: "info",
                    designed: designed_image,
                    generated: disk_img,
                    imported: imported_ver.clone(),
                    discovered: live_img,
                    explanation: "Immagine container allineata tra le fonti osservate.".into(),
                });
            }
        }

        // 3. Version comparison between Designed node and linked Asset Inventory
        if let (Some(dv), Some(iv)) = (designed_ver.as_ref(), imported_ver.as_ref()) {
            if dv != iv {
                drifted_subjects.insert(node.name.clone());
                items.push(DriftItem {
                    subject: node.name.clone(),
                    property: "version".into(),
                    status: "drift",
                    severity: "medium",
                    designed: Some(dv.clone()),
                    generated: None,
                    imported: Some(iv.clone()),
                    discovered: None,
                    explanation: "Versione dichiarata nel nodo architetturale diversa da quella nell'Asset Inventory.".into(),
                });
            } else {
                items.push(DriftItem {
                    subject: node.name.clone(),
                    property: "version".into(),
                    status: "aligned",
                    severity: "info",
                    designed: Some(dv.clone()),
                    generated: None,
                    imported: Some(iv.clone()),
                    discovered: None,
                    explanation: "Versione coerente tra architettura e Asset Inventory.".into(),
                });
            }
        }

        // 4. Live readiness degradation if discovered
        if let Some(lw) = live {
            if let (Some(rep), Some(rdy)) = (lw.replicas, lw.ready) {
                if rdy < rep {
                    drifted_subjects.insert(node.name.clone());
                    items.push(DriftItem {
                        subject: node.name.clone(),
                        property: "readyReplicas".into(),
                        status: "drift",
                        severity: "high",
                        designed: Some(format!("{rep}/{rep} pronte")),
                        generated: None,
                        imported: None,
                        discovered: Some(format!("{rdy}/{rep} pronte ({}/{})", lw.connection, lw.namespace)),
                        explanation: "Lo snapshot Live Discovery mostra repliche pronte inferiori a quelle desiderate.".into(),
                    });
                }
            }
        }
    }

    // 5. Shadow workloads present in Live Discovery snapshot but absent from Architecture model
    for (i, lw) in live_wls.iter().enumerate() {
        if !matched_live.contains(&i) {
            drifted_subjects.insert(lw.name.clone());
            items.push(DriftItem {
                subject: format!("{} ({}/{})", lw.name, lw.namespace, lw.kind),
                property: "presence".into(),
                status: "drift",
                severity: "medium",
                designed: Some("assente dal modello".into()),
                generated: disk_wls.iter().find(|w| norm(&w.name) == norm(&lw.name)).map(|w| w.file.clone()),
                imported: None,
                discovered: Some(format!("presente in {} (replicas={})", lw.connection, lw.replicas.map(|r| r.to_string()).unwrap_or_else(|| "?".into()))),
                explanation: "Workload rilevato in Live Discovery ma non modellato nell'architettura selezionata.".into(),
            });
        }
    }

    // 6. Explicit epistemic notice (§25.3): properties never collected by read-only KubeSnapshot
    items.push(DriftItem {
        subject: arch.title.clone(),
        property: "secrets / NetworkPolicy / TLS runtime".into(),
        status: "not-detected",
        severity: "info",
        designed: Some("modellato a livello dichiarativo".into()),
        generated: None,
        imported: None,
        discovered: None,
        explanation: "Live Discovery (sola lettura) esclude intenzionalmente Secret, ConfigMap e runtime TLS per sicurezza: proprietà non rilevate, mai trattate come drift né come conformi (§25.3).".into(),
    });

    // ------------------------------------------------------------------ Impact Analysis & `Review required` (§19.6, §25.4)
    let mut impacted: Vec<ImpactedArtifact> = Vec::new();
    let drift_note = if drifted_subjects.is_empty() {
        "verifica periodica coerente con il modello selezionato".to_string()
    } else {
        let mut s: Vec<&str> = drifted_subjects.iter().map(String::as_str).collect();
        s.sort();
        format!("drift rilevato su: {}", s.join(", "))
    };

    let list_matches = |meta: &Value, key: &str, set: &HashSet<String>| {
        meta[key]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .any(|id| set.contains(id))
    };

    for p in procedures {
        let refs_arch = p.meta["architectures"].as_array().into_iter().flatten().any(|v| v.as_str() == Some(arch.id.as_str()));
        let refs_asset = list_matches(&p.meta, "assets", &linked_asset_ids);
        let matches_tech = p.meta["tech"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .any(|t| arch_techs.contains(&t.to_ascii_lowercase()));
        if refs_arch || refs_asset || (!drifted_subjects.is_empty() && matches_tech) {
            impacted.push(ImpactedArtifact {
                id: p.id.clone(),
                kind: "procedure",
                title: p.title.clone(),
                state: "review-required",
                reason: format!("Runbook collegato ad architettura/asset ({drift_note}) — mai riscritto automaticamente (§19.6)."),
            });
        }
    }

    for s in slos {
        let refs_arch = s.meta["architecture"].as_str() == Some(arch.id.as_str());
        let refs_asset = s.meta["asset"].as_str().is_some_and(|a| linked_asset_ids.contains(a));
        if refs_arch || refs_asset {
            impacted.push(ImpactedArtifact {
                id: s.id.clone(),
                kind: "slo",
                title: s.title.clone(),
                state: "review-required",
                reason: format!("SLO collegato ad architettura/asset ({drift_note})."),
            });
        }
    }

    for b in strategies {
        let refs_asset = b.meta["asset"].as_str().is_some_and(|a| linked_asset_ids.contains(a));
        let matches_tech = b.meta["technology"]
            .as_str()
            .is_some_and(|t| arch_techs.iter().any(|at| at.contains(&t.to_ascii_lowercase())));
        if refs_asset || matches_tech {
            impacted.push(ImpactedArtifact {
                id: b.id.clone(),
                kind: "backup_strategy",
                title: b.title.clone(),
                state: "review-required",
                reason: format!("Strategia di backup potenzialmente impattata ({drift_note})."),
            });
        }
    }

    for a in adrs {
        let refs_arch = a.meta["architectures"].as_array().into_iter().flatten().any(|v| v.as_str() == Some(arch.id.as_str()));
        let refs_asset = list_matches(&a.meta, "assets", &linked_asset_ids);
        if refs_arch || refs_asset {
            impacted.push(ImpactedArtifact {
                id: a.id.clone(),
                kind: "adr",
                title: a.title.clone(),
                state: "review-required",
                reason: format!("ADR collegato ad architettura/asset ({drift_note})."),
            });
        }
    }

    for dp in dr_plans {
        if dp.architecture_id.as_deref() == Some(arch.id.as_str()) {
            impacted.push(ImpactedArtifact {
                id: dp.id.clone(),
                kind: "dr_plan",
                title: dp.title.clone(),
                state: "review-required",
                reason: format!("Piano DR basato su {} ({drift_note}).", arch.id),
            });
        }
    }

    let summary = DriftSummary {
        aligned: items.iter().filter(|i| i.status == "aligned").count(),
        drift: items.iter().filter(|i| i.status == "drift").count(),
        not_detected: items.iter().filter(|i| i.status == "not-detected").count(),
        impacted_review_required: impacted.len(),
    };

    Ok(DriftReport {
        architecture_id: arch.id.clone(),
        architecture_title: arch.title.clone(),
        analyzed_at: exec::utc_now().1,
        sources,
        git_dirty_infra_files: git_dirty,
        items,
        impacted,
        summary,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn distinguishes_drift_from_not_detected_and_flags_review_required_without_rewriting() {
        let dir = tempfile::tempdir().unwrap();
        // Write a sanitized Kubernetes Live Discovery snapshot with a replica mismatch + shadow workload
        fs::create_dir_all(dir.path().join("discovery")).unwrap();
        fs::write(
            dir.path().join("discovery/k8s-prod.json"),
            serde_json::to_string(&json!({
                "type": "kubernetes",
                "connection": "k8s-prod",
                "workloads": [
                    {"kind": "Deployment", "namespace": "app", "name": "orders-api", "replicas": 1, "ready": 1, "images": ["registry.example.com/orders:2.0.0"]},
                    {"kind": "Deployment", "namespace": "app", "name": "shadow-worker", "replicas": 1, "ready": 1, "images": ["registry.example.com/shadow:1.0.0"]}
                ]
            }))
            .unwrap(),
        )
        .unwrap();

        let arch = Doc {
            id: "ARCH-01".into(),
            kind: "architecture".into(),
            title: "Orders Prod".into(),
            path: "architecture/ARCH-01.md".into(),
            tags: vec![],
            body: String::new(),
            revision: "r1".into(),
            meta: json!({
                "scenario": "as-is", "level": "container", "environment": "prod", "criticality": "high",
                "nodes": [
                    {"id": "api", "name": "orders-api", "element_type": "container", "component": "nodejs-api", "technology": "Node.js", "asset_id": "asset-api", "facts": {"replicas": 3}, "properties": {"image": "registry.example.com/orders:1.0.0"}, "position": {"x": 0, "y": 0}}
                ],
                "relationships": []
            }),
        };
        let proc_doc = Doc {
            id: "RUN-API-001".into(),
            kind: "procedure".into(),
            title: "Triage Orders API".into(),
            path: "runbook/RUN-API-001.md".into(),
            tags: vec![],
            body: "Procedura personalizzata".into(),
            revision: "r1".into(),
            meta: json!({"id": "RUN-API-001", "kind": "procedure", "title": "Triage Orders API", "architectures": ["ARCH-01"], "assets": ["asset-api"]}),
        };
        let slo_doc = Doc {
            id: "SLO-001".into(),
            kind: "slo".into(),
            title: "Orders Availability".into(),
            path: "observability/SLO-001.md".into(),
            tags: vec![],
            body: String::new(),
            revision: "r1".into(),
            meta: json!({"id": "SLO-001", "kind": "slo", "title": "Orders Availability", "architecture": "ARCH-01"}),
        };
        let rep = analyze_drift(dir.path(), &arch, &[], &[proc_doc], &[slo_doc], &[], &[], &[]).unwrap();
        assert!(rep.items.iter().any(|i| i.subject == "orders-api" && i.property == "replicas" && i.status == "drift"));
        assert!(rep.items.iter().any(|i| i.subject == "orders-api" && i.property == "container.image" && i.status == "drift"));
        assert!(rep.items.iter().any(|i| i.subject.contains("shadow-worker") && i.status == "drift"));
        assert!(rep.items.iter().any(|i| i.status == "not-detected"), "uncollected properties must be marked not-detected");
        assert_eq!(rep.impacted.len(), 2);
        assert!(rep.impacted.iter().all(|x| x.state == "review-required"));
    }
}
