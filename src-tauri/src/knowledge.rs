//! Bundled knowledge (SPEC §17, §22, AD-020, AD-025): Academy tracks and lessons and the glossary
//! are loaded from Technology Packs (`content/packs/<id>/` + workspace `packs/<id>/`) and indexed in
//! every workspace, read-only and available offline.
//!
//! A workspace document with the same id replaces the pack copy: that is how a team adapts a term or
//! a lesson. Saving a bundled or pack term writes that copy into the workspace; the pack never changes.

#[cfg(test)]
use crate::doc::Doc;

/// Path prefix of bundled pack documents: not a file of the workspace.
pub const PREFIX: &str = "bundled/";

#[cfg(test)]
pub fn docs() -> Result<&'static [Doc], String> {
    crate::packs::default_bundled_docs()
}

pub fn is_bundled(path: &str) -> bool {
    path.starts_with(PREFIX) || path.starts_with("packs/")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::{HashMap, HashSet};

    #[test]
    fn bundled_knowledge_is_valid_and_complete() {
        let docs = docs().unwrap();
        let ids: HashMap<&str, &str> = docs.iter().map(|d| (d.id.as_str(), d.kind.as_str())).collect();
        assert_eq!(ids.len(), docs.len(), "duplicate ids");
        let library: HashSet<String> = crate::runbook::library().unwrap().iter().map(|d| d.id.clone()).collect();
        for d in docs {
            if d.kind == "lesson" {
                let track = d.meta["track"].as_str().unwrap_or_default();
                assert_eq!(ids.get(track), Some(&"track"), "{}: track {track}", d.path);
            }
            for link in d.meta["links"].as_array().into_iter().flatten().filter_map(|l| l.as_str()) {
                assert!(ids.contains_key(link) || library.contains(link), "{}: link {link} senza destinazione", d.path);
            }
        }
        // SPEC 3.0 §7.1, §8.2, §8.4: every lesson declares its competence level and Diátaxis type;
        // prerequisites name existing lessons and never form a cycle.
        let lessons: HashMap<&str, &Doc> = docs.iter().filter(|d| d.kind == "lesson").map(|d| (d.id.as_str(), d)).collect();
        let prereqs = |d: &Doc| -> Vec<String> { d.meta["prerequisites"].as_array().into_iter().flatten().filter_map(|x| x.as_str().map(String::from)).collect() };
        for d in lessons.values() {
            assert!(d.meta["skill_level"].is_string(), "{}: manca skill_level", d.path);
            assert!(d.meta["diataxis"].is_string(), "{}: manca diataxis", d.path);
            for p in prereqs(d) {
                assert!(lessons.contains_key(p.as_str()), "{}: prerequisito {p} non è una lezione", d.path);
            }
            let mut stack = prereqs(d);
            let mut seen = HashSet::new();
            while let Some(p) = stack.pop() {
                assert_ne!(p, d.id, "{}: prerequisiti circolari", d.path);
                if seen.insert(p.clone()) {
                    stack.extend(lessons.get(p.as_str()).map(|l| prereqs(l)).unwrap_or_default());
                }
            }
        }
        assert!(lessons.values().any(|d| d.meta["quiz"].as_array().is_some_and(|q| !q.is_empty())), "nessuna lezione con quiz");

        // SPEC 3.0 §8.4: the paths rewritten in WP-4.2 follow the full lesson structure.
        let k8s: Vec<&Doc> = docs.iter().filter(|d| d.kind == "lesson" && d.meta["track"] == "track-02").collect();
        assert!(k8s.len() >= 17, "percorso Kubernetes: {} lezioni", k8s.len());
        let in_track = |t: &str| -> Vec<&Doc> { docs.iter().filter(|d| d.kind == "lesson" && d.meta["track"] == t).collect() };
        let docker = in_track("track-docker");
        assert!(docker.len() >= 5, "percorso Docker: {} lezioni", docker.len());
        let mongodb = in_track("track-mongodb");
        assert!(mongodb.len() >= 4, "percorso MongoDB: {} lezioni", mongodb.len());
        let redis = in_track("track-redis");
        assert!(redis.len() >= 4, "percorso Redis: {} lezioni", redis.len());
        for d in k8s.iter().chain(&docker).chain(&mongodb).chain(&redis) {
            for h in ["## Concetti", "## Come funziona", "## Diagramma", "## Esempio", "## Comandi", "## Errori comuni", "## Caso realistico", "## Esercitazione", "## Criteri di successo", "## Autovalutazione"] {
                assert!(d.body.lines().any(|l| l.trim_end() == h), "{}: manca {h}", d.path);
            }
            assert!(d.meta["quiz"].as_array().is_some_and(|q| q.len() >= 2), "{}: servono almeno 2 domande di quiz", d.path);
            assert!(d.meta["objectives"].as_array().is_some_and(|o| !o.is_empty()), "{}: obiettivi mancanti", d.path);
            assert!(d.meta["compatible_versions"].as_array().is_some_and(|o| !o.is_empty()), "{}: versioni compatibili mancanti", d.path);
            assert!(d.meta["last_reviewed"].is_string(), "{}: last_reviewed mancante", d.path);
            let official = d.meta["sources"].as_array().into_iter().flatten().filter_map(|s| s["url"].as_str()).any(|u| u.starts_with("https://"));
            assert!(official, "{}: nessuna fonte con URL", d.path);
        }
        // SPEC 3.0 §8.5: every listed Kubernetes topic is covered by a lesson tag.
        let k8s_tags: HashSet<&str> = k8s.iter().flat_map(|d| d.meta["tags"].as_array().into_iter().flatten().filter_map(|t| t.as_str())).collect();
        for topic in ["control-plane", "kube-apiserver", "etcd", "scheduler", "controller-manager", "worker-node", "kubelet", "container-runtime", "cni", "csi", "pod", "replicaset", "deployment", "statefulset", "daemonset", "job", "cronjob", "service", "endpointslice", "ingress", "gateway-api", "networkpolicy", "coredns", "configmap", "secret", "rbac", "serviceaccount", "persistentvolume", "persistentvolumeclaim", "storageclass", "requests", "limits", "qos", "hpa", "pdb", "liveness-probe", "readiness-probe", "startup-probe", "rolling-update", "rollback", "graceful-shutdown", "operator", "crd", "helm", "gitops", "observability", "disaster-recovery", "troubleshooting"] {
            assert!(k8s_tags.contains(topic), "§8.5: argomento {topic} senza lezione");
        }
        let docker_tags: HashSet<&str> = docker.iter().flat_map(|d| d.meta["tags"].as_array().into_iter().flatten().filter_map(|t| t.as_str())).collect();
        for topic in ["image", "layer", "dockerfile", "build-cache", "multi-stage", "security", "non-root", "secrets", "digest", "sbom", "pid-1", "signals", "network", "volume", "compose", "healthcheck", "troubleshooting"] {
            assert!(docker_tags.contains(topic), "percorso Docker: argomento {topic} senza lezione");
        }
        let tags_of = |ls: &[&Doc]| -> HashSet<String> { ls.iter().flat_map(|d| d.meta["tags"].as_array().into_iter().flatten().filter_map(|t| t.as_str().map(str::to_owned))).collect() };
        let (mongo_tags, redis_tags) = (tags_of(&mongodb), tags_of(&redis));
        for topic in ["replica-set", "election", "write-concern", "read-concern", "read-preference", "index", "explain", "backup", "restore", "pitr", "replication-lag", "troubleshooting"] {
            assert!(mongo_tags.contains(topic), "percorso MongoDB: argomento {topic} senza lezione");
        }
        for topic in ["data-structures", "cache-aside", "ttl", "eviction", "rdb", "aof", "replication", "sentinel", "cluster", "latency", "slowlog", "big-key", "troubleshooting"] {
            assert!(redis_tags.contains(topic), "percorso Redis: argomento {topic} senza lezione");
        }
        // No placeholders in any lesson or term (WP-4.2: a placeholder does not count as content).
        for d in docs.iter().filter(|d| d.kind == "lesson" || d.kind == "term") {
            for marker in ["TODO", "TBD", "Lorem ipsum", "[da completare]", "FIXME"] {
                assert!(!d.body.contains(marker), "{}: contiene il segnaposto {marker}", d.path);
            }
        }

        // SPEC §17: the 20-module path of the Production Engineer, each with the required sections.
        let path: Vec<&Doc> = docs.iter().filter(|d| d.meta["track"] == "track-00").collect();
        assert_eq!(path.len(), 20);
        for d in &path {
            for h in ["## Obiettivi", "## Concetti", "## Scenario", "## Esercitazione", "## Laboratorio", "## Errori comuni", "## Decisioni e trade-off", "## Checklist", "## Deliverable", "## Runbook e approfondimenti", "## Glossario", "## Autovalutazione"] {
                assert!(d.body.lines().any(|l| l.trim_end() == h), "{}: manca {h}", d.path);
            }
        }
        // SPEC §22: the minimum glossary, each term with explanation, example and operational relevance.
        let terms: Vec<&Doc> = docs.iter().filter(|d| d.kind == "term").collect();
        assert!(terms.len() >= 30, "{}", terms.len());
        for t in &terms {
            for h in ["## Esempio", "## Rilevanza operativa"] {
                assert!(t.body.contains(h), "{}: manca {h}", t.path);
            }
        }
        for id in ["term-rpo-rto", "term-sli", "term-slo", "term-sla", "term-wal", "term-oplog", "term-pitr", "term-replica-set", "term-sharding", "term-quorum", "term-split-brain", "term-failover", "term-failback", "term-blast-radius", "term-error-budget", "term-drift", "term-idempotenza", "term-transaction-outbox", "term-crashloopbackoff", "term-oomkilled", "term-eviction", "term-throttling", "term-readiness-probe", "term-liveness-probe", "term-startup-probe", "term-graceful-shutdown", "term-infrastructure-as-code"] {
            assert_eq!(ids.get(id), Some(&"term"), "{id}");
        }
    }
}
