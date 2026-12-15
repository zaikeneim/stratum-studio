//! Runbook library and publishing (SPEC §4.14): the bundled Universal Runbook Library,
//! decision trees, adoption into a workspace and offline Markdown/HTML export.

use crate::doc::{self, Doc};
use crate::export::Cover;
use include_dir::{include_dir, Dir};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::fmt::Write;
use std::sync::LazyLock;

static LIBRARY_FILES: Dir = include_dir!("$CARGO_MANIFEST_DIR/../content/library");

pub const RUNBOOK_TYPES: &[&str] = &["universal", "project", "component", "incident"];
pub const APPROVALS: &[&str] = &["draft", "under-review", "approved", "validated", "outdated", "archived"];
/// Body sections every universal runbook must have (SPEC §4.14, from the spec's list of 24 items:
/// the others are frontmatter fields).
pub const LIBRARY_SECTIONS: &[&str] = &[
    "## Scopo", "## Quando usarla", "## Checklist preliminare", "## Procedura", "## Output atteso e interpretazione",
    "## Errori frequenti", "## Verifiche finali e criteri di successo", "## Rollback", "## Escalation",
];

// ------------------------------------------------------------------ decision trees

fn text_ok(v: &Value, max: usize) -> bool {
    v.as_str().is_some_and(|s| !s.trim().is_empty() && s.chars().count() <= max && !s.chars().any(|c| c.is_control() && c != '\n'))
}

/// Structural checks for `decision_tree`: unique ids, valid links, no cycles, every step reachable,
/// commands that exist in the Command Studio catalog.
pub fn validate_tree(tree: &Value) -> Vec<String> {
    let mut e = vec![];
    let Some(obj) = tree.as_object() else { return vec!["decision_tree deve essere una mappa".into()] };
    if !text_ok(&tree["title"], 200) {
        e.push("decision_tree.title obbligatorio".into());
    }
    let Some(nodes) = tree["nodes"].as_array().filter(|n| !n.is_empty() && n.len() <= 100) else {
        return vec!["decision_tree.nodes: da 1 a 100 passi".into()];
    };
    if let Some(k) = obj.keys().find(|k| !["title", "start", "nodes"].contains(&k.as_str())) {
        e.push(format!("decision_tree.{k} non previsto"));
    }
    let mut ids = HashSet::new();
    for n in nodes {
        let id = n["id"].as_str().unwrap_or_default();
        if !crate::edit::safe_id(id) || !ids.insert(id) {
            e.push(format!("decision_tree: id di passo non valido o duplicato: {id}"));
        }
    }
    let commands: HashSet<&str> = crate::commands::catalog().map(|c| c.iter().flat_map(|t| &t.commands).map(|t| t.id.as_str()).collect()).unwrap_or_default();
    let mut edges: HashMap<&str, Vec<&str>> = HashMap::new();
    for n in nodes {
        let id = n["id"].as_str().unwrap_or_default();
        let at = format!("decision_tree.{id}");
        if let Some(k) = n.as_object().and_then(|o| o.keys().find(|k| !["id", "question", "hint", "command", "answers"].contains(&k.as_str()))) {
            e.push(format!("{at}.{k} non previsto"));
        }
        if !text_ok(&n["question"], 300) {
            e.push(format!("{at}.question obbligatoria"));
        }
        if n.get("hint").is_some() && !text_ok(&n["hint"], 1000) {
            e.push(format!("{at}.hint non valido"));
        }
        if let Some(c) = n.get("command") {
            if !c.as_str().is_some_and(|c| commands.contains(c)) {
                e.push(format!("{at}.command sconosciuto: {c}"));
            }
        }
        let Some(answers) = n["answers"].as_array().filter(|a| (1..=8).contains(&a.len())) else {
            e.push(format!("{at}.answers: da 1 a 8 risposte"));
            continue;
        };
        for a in answers {
            if !text_ok(&a["label"], 120) {
                e.push(format!("{at}: risposta senza label"));
            }
            match (a["next"].as_str(), a.get("outcome")) {
                (Some(next), None) if ids.contains(next) => edges.entry(id).or_default().push(next),
                (Some(next), None) => e.push(format!("{at}: passo successivo inesistente {next}")),
                (None, Some(o)) if text_ok(o, 1000) => {}
                _ => e.push(format!("{at}: ogni risposta ha next oppure outcome")),
            }
        }
    }
    let start = tree["start"].as_str().unwrap_or_default();
    if !ids.contains(start) {
        e.push(format!("decision_tree.start inesistente: {start}"));
        return e;
    }
    // Depth-first search: a back edge is a cycle; anything unvisited is unreachable.
    fn visit<'a>(n: &'a str, edges: &HashMap<&'a str, Vec<&'a str>>, state: &mut HashMap<&'a str, u8>, cycle: &mut bool) {
        state.insert(n, 1);
        for &m in edges.get(n).into_iter().flatten() {
            match state.get(m) {
                Some(1) => *cycle = true,
                Some(_) => {}
                None => visit(m, edges, state, cycle),
            }
        }
        state.insert(n, 2);
    }
    let (mut state, mut cycle) = (HashMap::new(), false);
    visit(start, &edges, &mut state, &mut cycle);
    if cycle {
        e.push("decision_tree: contiene un ciclo".into());
    }
    let mut unreachable: Vec<_> = ids.iter().filter(|i| !state.contains_key(*i)).collect();
    unreachable.sort();
    if !unreachable.is_empty() {
        e.push(format!("decision_tree: passi non raggiungibili: {}", unreachable.iter().map(|s| s.to_string()).collect::<Vec<_>>().join(", ")));
    }
    e
}

/// The tree as numbered steps, breadth-first from `start`: readable on paper, no repetition.
pub fn tree_markdown(tree: &Value) -> String {
    let nodes = tree["nodes"].as_array().cloned().unwrap_or_default();
    let by_id: HashMap<&str, &Value> = nodes.iter().filter_map(|n| Some((n["id"].as_str()?, n))).collect();
    let mut order = vec![];
    let mut queue = std::collections::VecDeque::from([tree["start"].as_str().unwrap_or_default()]);
    let mut seen = HashSet::new();
    while let Some(id) = queue.pop_front() {
        if !seen.insert(id) || !by_id.contains_key(id) {
            continue;
        }
        order.push(id);
        for a in by_id[id]["answers"].as_array().into_iter().flatten() {
            if let Some(n) = a["next"].as_str() {
                queue.push_back(n);
            }
        }
    }
    let step: HashMap<&str, usize> = order.iter().enumerate().map(|(i, id)| (*id, i + 1)).collect();
    let mut out = format!("## Albero decisionale: {}\n\n", tree["title"].as_str().unwrap_or_default());
    for id in &order {
        let n = by_id[id];
        let _ = writeln!(out, "**{}. {}**\n", step[id], n["question"].as_str().unwrap_or_default());
        if let Some(h) = n["hint"].as_str() {
            let _ = writeln!(out, "{h}\n");
        }
        if let Some(c) = n["command"].as_str() {
            let _ = writeln!(out, "Comando: `{c}` (Command Studio)\n");
        }
        for a in n["answers"].as_array().into_iter().flatten() {
            let label = a["label"].as_str().unwrap_or_default();
            match a["next"].as_str() {
                Some(next) => { let _ = writeln!(out, "- *{label}* → passo {}", step.get(next).copied().unwrap_or(0)); }
                None => { let _ = writeln!(out, "- *{label}* → {}", a["outcome"].as_str().unwrap_or_default()); }
            }
        }
        out.push('\n');
    }
    out
}

// ------------------------------------------------------------------ library

static LIBRARY: LazyLock<Result<Vec<Doc>, String>> = LazyLock::new(load_library);

fn load_library() -> Result<Vec<Doc>, String> {
    let mut docs = vec![];
    let mut stack = vec![&LIBRARY_FILES];
    while let Some(dir) = stack.pop() {
        stack.extend(dir.dirs());
        for f in dir.files().filter(|f| f.path().extension().is_some_and(|e| e == "md")) {
            let path = format!("library/{}", f.path().display()).replace('\\', "/");
            let text = f.contents_utf8().ok_or_else(|| format!("{path}: non UTF-8"))?;
            let mut d = doc::parse(&path, text).map_err(|e| format!("{path}: {}", e.join("; ")))?;
            d.revision = doc::revision(text);
            check_library_doc(&d).map_err(|e| format!("{path}: {e}"))?;
            docs.push(d);
        }
    }
    docs.sort_by(|a, b| a.id.cmp(&b.id));
    if let Some(w) = docs.windows(2).find(|w| w[0].id == w[1].id) {
        return Err(format!("id duplicato nella libreria: {}", w[0].id));
    }
    Ok(docs)
}

fn check_library_doc(d: &Doc) -> Result<(), String> {
    let m = &d.meta;
    if m["runbook_type"] != "universal" || !doc::is_library_id(&d.id) {
        return Err("la libreria contiene solo runbook universal con id UNI-<DOMINIO>-<NNN>".into());
    }
    for field in ["version", "versions", "last_reviewed", "rollback", "approval"] {
        if m.get(field).is_none() {
            return Err(format!("campo obbligatorio per la libreria: {field}"));
        }
    }
    if m["permissions"].as_array().is_none_or(|a| a.is_empty()) || m["sources"].as_array().is_none_or(|a| a.is_empty()) {
        return Err("permissions e sources obbligatori".into());
    }
    if let Some(s) = m["sources"].as_array().unwrap().iter().find(|s| !s["url"].as_str().is_some_and(|u| u.starts_with("https://"))) {
        return Err(format!("fonte senza URL https: {}", s["title"]));
    }
    if let Some(missing) = LIBRARY_SECTIONS.iter().find(|h| !d.body.lines().any(|l| l.trim_end() == **h)) {
        return Err(format!("sezione mancante: {missing}"));
    }
    Ok(())
}

pub fn library() -> Result<&'static [Doc], String> {
    LIBRARY.as_deref().map_err(Clone::clone)
}

pub fn library_get(id: &str) -> Result<&'static Doc, String> {
    library()?.iter().find(|d| d.id == id).ok_or_else(|| format!("runbook di libreria sconosciuto: {id}"))
}

/// Copies a universal runbook into the workspace as a project runbook the user owns.
/// The library copy is never touched; `derived_from` records the version adopted.
pub fn adopt(root: &std::path::Path, index: &crate::index::Index, id: &str, today: &str) -> Result<Doc, Vec<String>> {
    let lib = library_get(id).map_err(|e| vec![e])?;
    let domain = id.split('-').nth(1).unwrap_or("GEN");
    let taken = |n: u32| index.get(&format!("RUN-{domain}-{n:03}")).ok().flatten().is_some();
    let start: u32 = id.rsplit('-').next().and_then(|n| n.parse().ok()).unwrap_or(1);
    let n = (start..1000).chain(1..start).find(|n| !taken(*n)).ok_or_else(|| vec![format!("nessun id RUN-{domain}-NNN libero")])?;
    let mut meta = lib.meta.clone();
    let obj = meta.as_object_mut().unwrap();
    for field in ["reviewer", "owner", "history"] {
        obj.remove(field);
    }
    obj.insert("id".into(), json!(format!("RUN-{domain}-{n:03}")));
    obj.insert("runbook_type".into(), json!("project"));
    obj.insert("approval".into(), json!("draft"));
    obj.insert("derived_from".into(), json!(format!("{id}@{}", lib.meta["version"].as_str().unwrap_or("0.0.0"))));
    crate::edit::save(root, index, crate::edit::SaveRequest { original_id: None, base_revision: None, meta, body: lib.body.clone(), bump: None, note: None, today: today.into() })
}

// ------------------------------------------------------------------ publishing

fn strs(v: &Value) -> Vec<String> {
    v.as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default()
}

const LABELS: &[(&str, &str)] = &[
    ("runbook_type", "Tipologia"), ("approval", "Stato di approvazione"), ("validation", "Validazione"), ("risk", "Rischio"),
    ("category", "Categoria"), ("domain", "Dominio"), ("versions", "Versioni supportate"), ("environments", "Ambienti"),
    ("permissions", "Permessi necessari"), ("prerequisites", "Prerequisiti"), ("rollback", "Rollback"), ("owner", "Owner"),
    ("reviewer", "Revisore"), ("version", "Versione del runbook"), ("last_reviewed", "Ultima revisione"), ("last_tested", "Ultimo test"),
    ("verified_at", "Verificata il"), ("derived_from", "Derivata da"),
];

/// Body plus the decision tree, as one Markdown document: what every export prints.
pub fn printable(d: &Doc) -> String {
    let mut out = String::new();
    let _ = writeln!(out, "| Campo | Valore |\n|---|---|");
    for (key, label) in LABELS {
        let v = &d.meta[*key];
        let text = match v {
            Value::Array(_) => strs(v).join("; "),
            Value::String(s) => s.clone(),
            Value::Null => continue,
            other => other.to_string(),
        };
        if !text.is_empty() {
            let _ = writeln!(out, "| {label} | {} |", text.replace('|', "\\|").replace('\n', " "));
        }
    }
    out.push('\n');
    out.push_str(d.body.trim());
    out.push_str("\n\n");
    if let Some(tree) = d.meta.get("decision_tree") {
        out.push_str(&tree_markdown(tree));
    }
    if let Some(sources) = d.meta["sources"].as_array().filter(|s| !s.is_empty()) {
        out.push_str("## Riferimenti\n\n");
        for s in sources {
            let title = s["title"].as_str().unwrap_or_default();
            let _ = match s["url"].as_str() {
                Some(url) => writeln!(out, "- [{title}]({url})"),
                None => writeln!(out, "- {title}"),
            };
        }
        out.push('\n');
    }
    out
}

/// Headings inside a runbook move down one level, so each runbook is a chapter.
fn demote(md: &str) -> String {
    let mut fenced = false;
    md.lines().map(|l| {
        if l.trim_start().starts_with("```") { fenced = !fenced; }
        if !fenced && l.starts_with('#') { format!("#{l}") } else { l.to_string() }
    }).collect::<Vec<_>>().join("\n")
}

pub fn markdown(procs: &[Doc], cover: &Cover) -> String {
    let mut out = format!("# {}\n\n{} · {} runbook · generato il {} da Stratum Studio {}\n\n## Indice\n\n",
        cover.title, cover.selection, procs.len(), cover.today, cover.version);
    for d in procs {
        let _ = writeln!(out, "- [{} · {}](#{})", d.id, d.title, d.id.to_lowercase());
    }
    for d in procs {
        let _ = write!(out, "\n<a id=\"{}\"></a>\n\n## {} · {}\n\n{}\n", d.id.to_lowercase(), d.id, d.title, demote(&printable(d)));
    }
    out
}

fn esc(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

/// Markdown to HTML with raw HTML neutralised: a runbook cannot inject markup or scripts.
fn md_html(md: &str) -> String {
    use pulldown_cmark::{html, Event, Options, Parser, Tag};
    let parser = Parser::new_ext(md, Options::ENABLE_TABLES | Options::ENABLE_STRIKETHROUGH | Options::ENABLE_TASKLISTS).map(|e| match e {
        Event::Html(h) | Event::InlineHtml(h) => Event::Text(h),
        // Only web links stay clickable; anything else (javascript:, file:) becomes plain text.
        Event::Start(Tag::Link { link_type, dest_url, title, id }) if !(dest_url.starts_with("https://") || dest_url.starts_with("http://") || dest_url.starts_with('#')) => {
            Event::Start(Tag::Link { link_type, dest_url: "#".into(), title, id })
        }
        Event::Start(Tag::Image { dest_url, .. }) => Event::Text(format!("[immagine: {dest_url}]").into()),
        Event::End(pulldown_cmark::TagEnd::Image) => Event::Text("".into()),
        e => e,
    });
    let mut out = String::new();
    html::push_html(&mut out, parser);
    out
}

const CSS: &str = "body{font:15px/1.55 system-ui,'Segoe UI',Helvetica,Arial,sans-serif;max-width:52rem;margin:2rem auto;padding:0 1rem;color:#1c1917}
h1{font-size:1.7rem}h2{border-top:2px solid #0f766e;padding-top:1rem;margin-top:2.5rem}h3{margin-top:1.6rem}
table{border-collapse:collapse;width:100%;margin:1rem 0;font-size:.9rem}td,th{border:1px solid #d6d3d1;padding:.3rem .5rem;text-align:left;vertical-align:top}
pre{background:#f5f5f4;padding:.7rem;overflow-x:auto;white-space:pre-wrap;word-break:break-all}code{font-family:Consolas,'DejaVu Sans Mono',monospace;font-size:.88em}
nav ul{columns:2}a{color:#0f766e}.meta{color:#57534e;font-size:.9rem}
@media print{body{max-width:none;margin:0}h2{break-before:page}pre,table{break-inside:avoid}a{color:inherit;text-decoration:none}}";

/// One self-contained HTML file: no scripts, no external resources, readable offline and printable.
pub fn html(procs: &[Doc], cover: &Cover) -> String {
    let mut out = format!(r#"<!doctype html>
<html lang="it"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{}</title><style>{CSS}</style></head><body>
<header><h1>{}</h1><p class="meta">{} · {} runbook · generato il {} da Stratum Studio {}</p></header>
<nav aria-label="Indice"><h2 style="border:0;margin-top:1rem">Indice</h2><ul>
"#, esc(cover.title), esc(cover.title), esc(cover.selection), procs.len(), esc(cover.today), esc(cover.version));
    for d in procs {
        let _ = writeln!(out, "<li><a href=\"#{}\">{} · {}</a></li>", esc(&d.id.to_lowercase()), esc(&d.id), esc(&d.title));
    }
    out.push_str("</ul></nav>\n");
    for d in procs {
        let _ = write!(out, "<section id=\"{}\"><h2>{} · {}</h2>\n{}</section>\n", esc(&d.id.to_lowercase()), esc(&d.id), esc(&d.title), md_html(&demote(&printable(d))));
    }
    out.push_str("</body></html>\n");
    out
}

#[cfg(test)]
/// Library size per top-level domain.
pub fn library_by_domain() -> Result<std::collections::BTreeMap<String, usize>, String> {
    let mut m = std::collections::BTreeMap::new();
    for d in library()? {
        *m.entry(d.meta["domain"].as_str().unwrap_or_default().split('/').next().unwrap_or_default().to_string()).or_default() += 1;
    }
    Ok(m)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tree() -> Value {
        json!({"title": "503", "start": "a", "nodes": [
            {"id": "a", "question": "Pod pronti?", "command": "k8s-workload-status", "answers": [{"label": "No", "next": "b"}, {"label": "Sì", "next": "c"}]},
            {"id": "b", "question": "Probe fallita?", "answers": [{"label": "Sì", "outcome": "Correggere la readiness probe."}, {"label": "No", "next": "c"}]},
            {"id": "c", "question": "Endpoint presenti?", "answers": [{"label": "No", "outcome": "Selector errato."}, {"label": "Sì", "outcome": "Controllare targetPort."}]}]})
    }

    #[test]
    fn decision_trees_are_acyclic_connected_and_reference_known_commands() {
        assert!(validate_tree(&tree()).is_empty(), "{:?}", validate_tree(&tree()));
        let mut t = tree(); t["nodes"][2]["answers"][0] = json!({"label": "No", "next": "a"});
        assert!(validate_tree(&t).iter().any(|e| e.contains("ciclo")));
        let mut t = tree(); t["nodes"].as_array_mut().unwrap().push(json!({"id": "z", "question": "?", "answers": [{"label": "x", "outcome": "y"}]}));
        assert!(validate_tree(&t).iter().any(|e| e.contains("non raggiungibili: z")));
        let mut t = tree(); t["nodes"][0]["command"] = json!("rm-rf");
        assert!(validate_tree(&t).iter().any(|e| e.contains("command sconosciuto")));
        let mut t = tree(); t["nodes"][1]["answers"][0] = json!({"label": "Sì", "next": "c", "outcome": "x"});
        assert!(validate_tree(&t).iter().any(|e| e.contains("next oppure outcome")));
        let mut t = tree(); t["start"] = json!("q");
        assert!(!validate_tree(&t).is_empty());
        let md = tree_markdown(&tree());
        assert!(md.contains("**1. Pod pronti?**") && md.contains("*No* → passo 2") && md.contains("*Sì* → passo 3"));
        assert_eq!(md.matches("Endpoint presenti?").count(), 1, "shared steps printed once");
    }

    #[test]
    fn bundled_library_is_valid_and_covers_the_first_wave() {
        let lib = library().unwrap();
        let domains = library_by_domain().unwrap();
        for d in ["kubernetes", "postgresql", "mongodb", "rabbitmq", "helm", "aws", "linux", "incident"] {
            assert!(domains.get(d).copied().unwrap_or(0) >= 2, "{d}: {domains:?}");
        }
        assert!(lib.len() >= 16);
        assert!(lib.iter().filter(|d| d.meta.get("decision_tree").is_some()).count() >= 3);
        for d in lib {
            assert!(!d.body.contains("TODO"), "{}", d.id);
        }
    }

    #[test]
    fn adopting_copies_into_the_workspace_and_approval_rules_hold() {
        use crate::workspace::{self, WorkspaceKind};
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        workspace::create(root, "T", WorkspaceKind::Personal, false).unwrap();
        let ws = workspace::open(root).unwrap();
        let d = adopt(root, &ws.index, "UNI-K8S-001", "2026-12-15").unwrap();
        assert_eq!(d.id, "RUN-K8S-001");
        assert_eq!(d.meta["runbook_type"], "project");
        assert_eq!(d.meta["approval"], "draft");
        assert_eq!(d.meta["derived_from"], "UNI-K8S-001@0.1.0");
        assert!(d.meta.get("decision_tree").is_some() && d.body.contains("## Procedura"));
        assert_eq!(adopt(root, &ws.index, "UNI-K8S-001", "2026-12-15").unwrap().id, "RUN-K8S-002", "next free id");
        assert!(adopt(root, &ws.index, "UNI-NOPE-001", "2026-12-15").is_err());

        let mut m = d.meta.clone();
        let check = |m: &Value| doc::from_meta("runbook/x.md", m.clone(), "x".into()).err().unwrap_or_default().join("; ");
        m["approval"] = json!("approved");
        assert!(check(&m).contains("reviewer"));
        m["reviewer"] = json!("Team SRE");
        assert_eq!(check(&m), "");
        m["approval"] = json!("validated");
        assert!(check(&m).contains("last_tested"));
        m["approval"] = json!("published");
        assert!(check(&m).contains("approval non valido"));
        m["approval"] = json!("draft");
        m["runbook_type"] = json!("component");
        assert!(check(&m).contains("almeno un asset"));
        m["runbook_type"] = json!("universal");
        assert!(check(&m).contains("UNI-"), "universal needs a library id");
        m["runbook_type"] = json!("incident");
        m["decision_tree"]["start"] = json!("zzz");
        assert!(check(&m).contains("start inesistente"));
    }

    #[test]
    fn html_export_is_self_contained_and_neutralises_markup() {
        let mut d = library().unwrap()[0].clone();
        d.body = "## Scopo\n\n<script>alert(1)</script>\n\nTesto [x](javascript:alert(1)) e <b onclick=\"x()\">b</b> ![i](http://evil/x.png)\n\n```\nkubectl get pods\n```\n".into();
        let cover = Cover { title: "Manuale <K8s>", selection: "Tutte", today: "2026-12-15", version: "1.3.0" };
        let h = html(&[d.clone()], &cover);
        assert!(!h.contains("<script>") && h.contains("&lt;script&gt;"));
        assert!(!h.contains("href=\"javascript") && !h.contains("<img") && !h.contains("<b onclick"), "{h}");
        assert!(h.contains("Manuale &lt;K8s&gt;") && h.contains("default-src 'none'"));
        assert!(h.contains("<pre><code>kubectl get pods"));
        assert!(!h.contains("http://") || !h.contains("src=\"http"), "no remote resources");
        let m = markdown(&[d], &cover);
        assert!(m.contains("## ") && m.contains("### Scopo"), "runbook headings demoted under the chapter");
    }
}
