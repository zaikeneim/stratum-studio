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
