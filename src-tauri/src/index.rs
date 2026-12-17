//! Rebuildable SQLite + FTS5 index over workspace documents (SPEC §4.5).

use crate::doc::Doc;
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use std::path::Path;

pub struct Index {
    conn: Connection,
}

#[derive(Debug, Serialize)]
pub struct Summary {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub path: String,
    pub meta: serde_json::Value,
}

#[derive(Debug, Serialize)]
pub struct Hit {
    pub id: String,
    pub kind: String,
    pub title: String,
    /// Body excerpt; matches wrapped in U+0002 … U+0003.
    pub snippet: String,
}

const SCHEMA: &str = "
DROP TABLE IF EXISTS documents;
DROP TABLE IF EXISTS documents_fts;
CREATE TABLE documents (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    path TEXT NOT NULL,
    meta TEXT NOT NULL,
    body TEXT NOT NULL,
    revision TEXT NOT NULL
);
CREATE INDEX documents_kind ON documents(kind);
CREATE VIRTUAL TABLE documents_fts USING fts5(
    id UNINDEXED, title, tags, body,
    tokenize = 'unicode61 remove_diacritics 2'
);
";

fn sql_err(e: rusqlite::Error) -> String {
    format!("indice: {e}")
}

impl Index {
    /// Opens the index file and replaces its contents with `docs`.
    pub fn rebuild(db_path: &Path, docs: &[Doc]) -> Result<Self, String> {
        let mut conn = Connection::open(db_path).map_err(sql_err)?;
        let tx = conn.transaction().map_err(sql_err)?;
        tx.execute_batch(SCHEMA).map_err(sql_err)?;
        {
            let mut doc_stmt = tx
                .prepare("INSERT INTO documents (id, kind, title, path, meta, body, revision) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)")
                .map_err(sql_err)?;
            let mut fts_stmt = tx
                .prepare("INSERT INTO documents_fts (id, title, tags, body) VALUES (?1, ?2, ?3, ?4)")
                .map_err(sql_err)?;
            for d in docs {
                doc_stmt
                    .execute(params![d.id, d.kind, d.title, d.path, d.meta.to_string(), d.body, d.revision])
                    .map_err(sql_err)?;
                fts_stmt
                    .execute(params![d.id, d.title, d.tags.join(" "), d.body])
                    .map_err(sql_err)?;
            }
        }
        tx.commit().map_err(sql_err)?;
        Ok(Self { conn })
    }

    /// Inserts or replaces one document, so multi-step operations see their own writes before a reload.
    pub fn upsert(&self, d: &Doc) -> Result<(), String> {
        let tx = self.conn.unchecked_transaction().map_err(sql_err)?;
        tx.execute("DELETE FROM documents WHERE id = ?1", params![d.id]).map_err(sql_err)?;
        tx.execute("DELETE FROM documents_fts WHERE id = ?1", params![d.id]).map_err(sql_err)?;
        tx.execute("INSERT INTO documents (id, kind, title, path, meta, body, revision) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![d.id, d.kind, d.title, d.path, d.meta.to_string(), d.body, d.revision]).map_err(sql_err)?;
        tx.execute("INSERT INTO documents_fts (id, title, tags, body) VALUES (?1, ?2, ?3, ?4)", params![d.id, d.title, d.tags.join(" "), d.body]).map_err(sql_err)?;
        tx.commit().map_err(sql_err)
    }

    pub fn list(&self, kind: &str) -> Result<Vec<Summary>, String> {
        let mut stmt = self
            .conn
            .prepare("SELECT id, kind, title, path, meta FROM documents WHERE kind = ?1 ORDER BY id")
            .map_err(sql_err)?;
        let rows = stmt
            .query_map([kind], |r| {
                Ok(Summary {
                    id: r.get(0)?,
                    kind: r.get(1)?,
                    title: r.get(2)?,
                    path: r.get(3)?,
                    meta: serde_json::from_str(&r.get::<_, String>(4)?).unwrap_or_default(),
                })
            })
            .map_err(sql_err)?;
        rows.collect::<Result<_, _>>().map_err(sql_err)
    }

    /// Every indexed id with its kind.
    pub fn kinds(&self) -> Result<std::collections::HashMap<String, String>, String> {
        let mut stmt = self.conn.prepare("SELECT id, kind FROM documents").map_err(sql_err)?;
        let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).map_err(sql_err)?;
        rows.collect::<Result<_, _>>().map_err(sql_err)
    }

    pub fn get(&self, id: &str) -> Result<Option<Doc>, String> {
        self.conn
            .query_row(
                "SELECT id, kind, title, path, meta, body, revision FROM documents WHERE id = ?1",
                [id],
                |r| {
                    let meta: serde_json::Value =
                        serde_json::from_str(&r.get::<_, String>(4)?).unwrap_or_default();
                    let tags = meta["tags"]
                        .as_array()
                        .map(|a| a.iter().filter_map(|t| t.as_str().map(String::from)).collect())
                        .unwrap_or_default();
                    Ok(Doc {
                        id: r.get(0)?,
                        kind: r.get(1)?,
                        title: r.get(2)?,
                        path: r.get(3)?,
                        meta,
                        body: r.get(5)?,
                        tags,
                        revision: r.get(6)?,
                    })
                },
            )
            .optional()
            .map_err(sql_err)
    }

    pub fn search(&self, query: &str, limit: u32) -> Result<Vec<Hit>, String> {
        let Some(fts) = fts_query(query) else { return Ok(Vec::new()) };
        let mut stmt = self
            .conn
            .prepare(
                "SELECT d.id, d.kind, d.title,
                        snippet(documents_fts, 3, char(2), char(3), '…', 12)
                 FROM documents_fts JOIN documents d ON d.id = documents_fts.id
                 WHERE documents_fts MATCH ?1
                 ORDER BY bm25(documents_fts, 0.0, 10.0, 5.0, 1.0)
                 LIMIT ?2",
            )
            .map_err(sql_err)?;
        let rows = stmt
            .query_map(params![fts, limit], |r| {
                Ok(Hit { id: r.get(0)?, kind: r.get(1)?, title: r.get(2)?, snippet: r.get(3)? })
            })
            .map_err(sql_err)?;
        rows.collect::<Result<_, _>>().map_err(sql_err)
    }
}

/// Acronyms and synonyms searched together (Stratum 3.0 §5.5): a word in a group also finds the others.
/// Fixed, reviewed equivalences only; a group never links two different technologies.
const SYNONYMS: &[&[&str]] = &[
    &["k8s", "kubernetes"],
    &["pg", "postgres", "postgresql"],
    &["db", "database"],
    &["dr", "disaster recovery"],
    &["ha", "high availability", "alta affidabilità"],
    &["lb", "load balancer", "bilanciatore"],
    &["tls", "ssl"],
    &["cert", "certificato", "certificate"],
    &["secret", "segreto"],
    &["ns", "namespace"],
    &["pvc", "persistentvolumeclaim"],
    &["mq", "message queue", "coda"],
    &["vm", "virtual machine", "macchina virtuale"],
    &["iam", "identity"],
    &["rpo", "recovery point objective"],
    &["rto", "recovery time objective"],
];

/// Turns free text into an FTS5 query: every word quoted (no operator
/// injection), prefix-matched, all words required; a word with known
/// synonyms matches any of them.
fn fts_query(input: &str) -> Option<String> {
    let quote = |w: &str| format!("\"{}\"*", w.replace('"', "\"\""));
    let terms: Vec<String> = input
        .split_whitespace()
        .map(|w| {
            let lower = w.to_lowercase();
            match SYNONYMS.iter().find(|g| g.contains(&lower.as_str())) {
                Some(group) => format!("({})", group.iter().map(|s| quote(s)).collect::<Vec<_>>().join(" OR ")),
                None => quote(w),
            }
        })
        .collect();
    // Explicit AND: FTS5 accepts implicit AND only between plain phrases, not next to a group.
    (!terms.is_empty()).then(|| terms.join(" AND "))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::doc::parse;

    fn sample() -> Vec<Doc> {
        vec![
            parse("a.md", "---\nid: t1\nkind: term\ntitle: EndpointSlice\ntags: [networking]\n---\nElenco degli endpoint di un Service.\n").unwrap(),
            parse("b.md", "---\nid: t2\nkind: term\ntitle: Probe\n---\nLa readiness probe decide se il Pod riceve traffico. Sicurezza e affidabilità.\n").unwrap(),
        ]
    }

    #[test]
    fn search_prefix_diacritics_and_injection() {
        let dir = tempfile::tempdir().unwrap();
        let idx = Index::rebuild(&dir.path().join("i.db"), &sample()).unwrap();
        assert_eq!(idx.search("endpoint", 10).unwrap()[0].id, "t1");
        assert_eq!(idx.search("affidabilita", 10).unwrap()[0].id, "t2");
        assert_eq!(idx.search("networking", 10).unwrap()[0].id, "t1");
        assert!(idx.search("\" OR NEAR(", 10).unwrap().is_empty());
        assert!(idx.search("   ", 10).unwrap().is_empty());
    }

    #[test]
    fn acronyms_find_the_spelled_out_term_and_back() {
        let dir = tempfile::tempdir().unwrap();
        let mut docs = sample();
        docs.push(parse("c.md", "---\nid: t3\nkind: term\ntitle: Disaster recovery\n---\nRipartenza dopo un guasto del sito su Kubernetes.\n").unwrap());
        let idx = Index::rebuild(&dir.path().join("i.db"), &docs).unwrap();
        assert_eq!(idx.search("dr", 10).unwrap()[0].id, "t3");
        assert_eq!(idx.search("k8s", 10).unwrap()[0].id, "t3");
        assert_eq!(idx.search("DR k8s", 10).unwrap()[0].id, "t3");
        // Every word is still required, and an unknown word is searched as typed.
        assert!(idx.search("dr probe", 10).unwrap().is_empty());
        assert_eq!(fts_query("pg"), Some("(\"pg\"* OR \"postgres\"* OR \"postgresql\"*)".into()));
    }

    #[test]
    fn rebuild_replaces_and_get_roundtrips() {
        let dir = tempfile::tempdir().unwrap();
        let db = dir.path().join("i.db");
        Index::rebuild(&db, &sample()).unwrap();
        let idx = Index::rebuild(&db, &sample()[..1]).unwrap();
        assert_eq!(idx.list("term").unwrap().len(), 1);
        let d = idx.get("t1").unwrap().unwrap();
        assert_eq!(d.tags, vec!["networking"]);
        assert!(idx.get("t2").unwrap().is_none());
    }
}
