//! Structured document import for Markdown (.md), Word (.docx) and PDF (.pdf), plus downloadable
//! compilation templates for procedures, assets, risks and glossary terms (SPEC §5.1).

use crate::export;
use serde::Serialize;
use serde_json::{Map, Value};
use std::io::{Cursor, Read, Write};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

const LIST_FIELDS: &[&str] = &[
    "tags", "tech", "links", "aliases", "prerequisites", "environments", "depends_on", "assets",
    "architectures", "permissions", "versions",
];
const INT_FIELDS: &[&str] = &["probability", "impact", "order"];

#[derive(Debug, Clone, Serialize)]
pub struct TemplateSpec {
    pub kind: &'static str,
    pub title: &'static str,
    pub id_hint: &'static str,
    pub required_fields: &'static [&'static str],
    pub summary: &'static str,
}

pub const TEMPLATE_SPECS: &[TemplateSpec] = &[
    TemplateSpec {
        kind: "procedure",
        title: "Runbook / Procedure",
        id_hint: "RUN-<DOMINIO>-<NNN> (es. RUN-K8S-101)",
        required_fields: &["id", "title", "domain", "category", "risk", "environments", "validation"],
        summary: "Campi risk (read-only, write, destructive — se destructive serve rollback), validation (draft, doc-verified, lab-tested, prod-verified), category (triage, diagnosis, remediation, backup, dr, checklist). Liste separate da `;`.",
    },
    TemplateSpec {
        kind: "asset",
        title: "Asset Inventory",
        id_hint: "identificativo alfanumerico con trattini (es. orders-api)",
        required_fields: &["id", "title", "asset_type", "criticality", "evidence"],
        summary: "asset_type (service, database, queue, cache, cluster, storage, network, gateway, pipeline, repository, cloud, external, other), criticality (low, medium, high, critical), evidence (declared, detected, to-verify). Liste separate da `;`.",
    },
    TemplateSpec {
        kind: "risk",
        title: "Registro rischi",
        id_hint: "RISK-<NNN> (es. RISK-010)",
        required_fields: &["id", "title", "probability", "impact", "status"],
        summary: "probability e impact: interi da 1 a 5; status (open, mitigating, accepted, closed — se mitigating serve mitigation). Asset collegati separati da `;`.",
    },
    TemplateSpec {
        kind: "term",
        title: "Glossario",
        id_hint: "identificativo alfanumerico con trattini (es. term-circuit-breaker)",
        required_fields: &["id", "title"],
        summary: "Campi facoltativi: aliases, tech, tags, links (separati da `;`). La definizione del termine va nel corpo dopo `--- BODY ---`.",
    },
];


// ------------------------------------------------------------------ structured text parser

fn normalize_text(raw: &str) -> String {
    let mut s = raw
        .replace("\r\n", "\n")
        .replace('\r', "\n")
        .replace('\u{00A0}', " ")
        .replace('\u{FEFF}', "");
    // Only split markers that start a line (ignoring prose sentences that merely mention a marker).
    let mut out = Vec::new();
    for line in s.lines() {
        let trimmed = line.trim();
        let mut matched = false;
        for marker in ["=== STRATUM ENTRY ===", "--- BODY ---", "=== END ==="] {
            if let Some(rest) = trimmed.strip_prefix(marker) {
                out.push(marker.to_string());
                if !rest.trim().is_empty() {
                    out.push(rest.trim().to_string());
                }
                matched = true;
                break;
            }
        }
        if !matched {
            out.push(line.to_string());
        }
    }
    s = out.join("\n");
    s
}

fn is_entry_marker(line: &str) -> bool {
    let compact: String = line.trim().to_ascii_uppercase().split_whitespace().collect::<Vec<_>>().join(" ");
    compact == "=== STRATUM ENTRY ===" || compact == "===STRATUM ENTRY===" || (compact.starts_with("===") && compact.contains("STRATUM ENTRY") && compact.ends_with("==="))
}

fn is_end_marker(line: &str) -> bool {
    let compact: String = line.trim().to_ascii_uppercase().split_whitespace().collect::<Vec<_>>().join(" ");
    compact == "=== END ===" || compact == "=== STRATUM END ==="
}

fn is_body_marker(line: &str) -> bool {
    let t = line.trim().replace(['—', '–', '−'], "---").to_ascii_uppercase();
    let compact = t.split_whitespace().collect::<Vec<_>>().join(" ");
    compact == "--- BODY ---" || compact == "---BODY---" || compact == "-- BODY --"
}

fn valid_key(k: &str) -> bool {
    !k.is_empty()
        && k.len() <= 40
        && k.as_bytes()[0].is_ascii_lowercase()
        && k.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_')
}

fn parse_field_value(key: &str, raw: &str) -> Value {
    let val = raw.trim();
    if LIST_FIELDS.contains(&key) {
        let stripped = val.strip_prefix('[').and_then(|s| s.strip_suffix(']')).unwrap_or(val);
        let sep = if stripped.contains(';') { ';' } else { ',' };
        let items: Vec<Value> = stripped
            .split(sep)
            .map(|s| s.trim().trim_matches(|c| c == '"' || c == '\''))
            .filter(|s| !s.is_empty())
            .map(|s| Value::String(s.into()))
            .collect();
        return Value::Array(items);
    }
    if INT_FIELDS.contains(&key) {
        if let Ok(n) = val.parse::<i64>() {
            return Value::from(n);
        }
    }
    Value::String(val.to_string())
}

fn parse_entry_block(lines: &[&str]) -> Option<Value> {
    let mut map = Map::new();
    let mut body_lines: Vec<String> = Vec::new();
    let mut in_body = false;
    let mut last_key: Option<String> = None;

    for &raw in lines {
        let line = raw.trim_end();
        let trimmed = line.trim();
        if is_end_marker(trimmed) {
            break;
        }
        if !in_body {
            if is_body_marker(trimmed) {
                in_body = true;
                continue;
            }
            if trimmed.starts_with("## ") && !map.is_empty() {
                in_body = true;
                body_lines.push(line.to_string());
                continue;
            }
            if trimmed.is_empty() || trimmed.starts_with('#') {
                continue;
            }
            if let Some((k, v)) = trimmed.split_once(':') {
                let key = k.trim().to_ascii_lowercase();
                if valid_key(&key) {
                    let v = v.trim();
                    if !v.is_empty() {
                        map.insert(key.clone(), parse_field_value(&key, v));
                        last_key = Some(key);
                    } else {
                        last_key = None;
                    }
                    continue;
                }
            }
            // Wrapped continuation line (common in PDF text extraction)
            if let Some(ref k) = last_key {
                if let Some(Value::String(existing)) = map.get_mut(k) {
                    existing.push(' ');
                    existing.push_str(trimmed);
                }
            }
        } else {
            body_lines.push(line.to_string());
        }
    }

    if map.is_empty() {
        return None;
    }
    let body = body_lines.join("\n").trim().to_string();
    if !body.is_empty() {
        map.insert("body".into(), Value::String(body));
    }
    Some(Value::Object(map))
}

/// Parses structured Stratum template text (`=== STRATUM ENTRY ===` blocks) or YAML frontmatter.
pub fn parse_structured_text(raw: &str) -> Result<Vec<Value>, String> {
    let norm = normalize_text(raw);
    let lines: Vec<&str> = norm.lines().collect();

    // 1. Multi-entry template format (`=== STRATUM ENTRY ===`).
    let starts: Vec<usize> = lines.iter().enumerate().filter_map(|(i, l)| is_entry_marker(l).then_some(i)).collect();
    if !starts.is_empty() {
        let mut out = Vec::new();
        for (idx, &start) in starts.iter().enumerate() {
            let end = starts.get(idx + 1).copied().unwrap_or(lines.len());
            let slice = &lines[start + 1..end];
            if let Some(entry) = parse_entry_block(slice) {
                out.push(entry);
            }
        }
        if out.is_empty() {
            return Err("trovati marcatori '=== STRATUM ENTRY ===' ma nessun campo compilato".into());
        }
        return Ok(out);
    }

    // 2. Standard Markdown document with YAML frontmatter (`---` ... `---`).
    let trimmed = norm.trim_start();
    if let Some(rest) = trimmed.strip_prefix("---\n") {
        if let Some(pos) = rest.find("\n---") {
            let fm = &rest[..pos];
            let body = rest[pos + 4..].trim_start_matches('\n').trim().to_string();
            let mut val: Value = serde_norway::from_str(fm).map_err(|e| format!("frontmatter YAML non valido: {e}"))?;
            if let Value::Object(ref mut m) = val {
                if !body.is_empty() && !m.contains_key("body") {
                    m.insert("body".into(), Value::String(body));
                }
                return Ok(vec![val]);
            }
        }
    }

    Err("nessun blocco '=== STRATUM ENTRY ===' né frontmatter YAML '---' trovato: scarica il template per questa tipologia".into())
}

// ------------------------------------------------------------------ DOCX reader

fn xml_unescape(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(pos) = rest.find('&') {
        out.push_str(&rest[..pos]);
        let after = &rest[pos + 1..];
        if let Some(semi) = after.find(';') {
            let ent = &after[..semi];
            match ent {
                "amp" => out.push('&'),
                "lt" => out.push('<'),
                "gt" => out.push('>'),
                "quot" => out.push('"'),
                "apos" => out.push('\''),
                _ if ent.starts_with('#') => {
                    let code = if let Some(hex) = ent.strip_prefix("#x").or_else(|| ent.strip_prefix("#X")) {
                        u32::from_str_radix(hex, 16).ok()
                    } else {
                        ent[1..].parse::<u32>().ok()
                    };
                    if let Some(ch) = code.and_then(char::from_u32) {
                        out.push(ch);
                    }
                }
                _ => {
                    out.push('&');
                    out.push_str(ent);
                    out.push(';');
                }
            }
            rest = &after[semi + 1..];
        } else {
            out.push('&');
            rest = after;
        }
    }
    out.push_str(rest);
    out
}

/// Extracts plain lines from OOXML `word/document.xml`, converting 2-column table rows to `k: v`.
fn extract_docx_text(xml: &str) -> String {
    let mut lines: Vec<String> = Vec::new();
    let mut pos = 0;
    let bytes = xml.as_bytes();
    let mut in_table = false;
    let mut in_row = false;
    let mut row_cells: Vec<String> = Vec::new();
    let mut cell_buf = String::new();
    let mut para_buf = String::new();
    let mut in_t = false;

    while pos < bytes.len() {
        if bytes[pos] == b'<' {
            let Some(end_rel) = xml[pos..].find('>') else { break };
            let tag = &xml[pos + 1..pos + end_rel];
            pos += end_rel + 1;
            let name = tag.split_whitespace().next().unwrap_or("");
            let self_closing = tag.ends_with('/');
            match name {
                "w:tbl" => in_table = true,
                "/w:tbl" => in_table = false,
                "w:tr" => {
                    in_row = true;
                    row_cells.clear();
                }
                "/w:tr" => {
                    if row_cells.len() == 2 {
                        let k = row_cells[0].trim();
                        let v = row_cells[1].trim();
                        if !k.is_empty() && !v.is_empty() {
                            lines.push(format!("{k}: {v}"));
                        }
                    } else if !row_cells.is_empty() {
                        lines.push(row_cells.join(" | "));
                    }
                    in_row = false;
                }
                "w:tc" => cell_buf.clear(),
                "/w:tc" => row_cells.push(cell_buf.trim().to_string()),
                "w:p" if !self_closing => para_buf.clear(),
                "/w:p" => {
                    if in_table && in_row {
                        if !cell_buf.is_empty() && !para_buf.trim().is_empty() {
                            cell_buf.push(' ');
                        }
                        cell_buf.push_str(para_buf.trim());
                    } else {
                        lines.push(para_buf.clone());
                    }
                    para_buf.clear();
                }
                "w:br" | "w:cr" => {
                    if in_table && in_row {
                        cell_buf.push(' ');
                    } else {
                        lines.push(para_buf.clone());
                        para_buf.clear();
                    }
                }
                "w:tab" => para_buf.push(' '),
                "w:t" if !self_closing => in_t = true,
                "/w:t" => in_t = false,
                _ => {}
            }
        } else {
            let next = xml[pos..].find('<').map(|r| pos + r).unwrap_or(xml.len());
            if in_t {
                para_buf.push_str(&xml_unescape(&xml[pos..next]));
            }
            pos = next;
        }
    }
    lines.join("\n")
}

pub fn parse_docx(bytes: &[u8]) -> Result<Vec<Value>, String> {
    let mut za = ZipArchive::new(Cursor::new(bytes)).map_err(|e| format!("DOCX non valido (archivio ZIP illeggibile): {e}"))?;
    let mut doc_xml = String::new();
    za.by_name("word/document.xml")
        .map_err(|_| "DOCX non valido: manca word/document.xml".to_string())?
        .read_to_string(&mut doc_xml)
        .map_err(|e| format!("DOCX illeggibile: {e}"))?;
    let text = extract_docx_text(&doc_xml);
    parse_structured_text(&text)
}

pub fn parse_pdf(bytes: &[u8]) -> Result<Vec<Value>, String> {
    let text = pdf_extract::extract_text_from_mem(bytes).map_err(|e| format!("PDF illeggibile: {e}"))?;
    if text.trim().is_empty() {
        return Err("il PDF non contiene testo estraibile (potrebbe essere una scansione immagine)".into());
    }
    parse_structured_text(&text)
}

// ------------------------------------------------------------------ downloadable templates

struct TemplateData {
    guide_title: &'static str,
    instructions: &'static [&'static str],
    fields: &'static [(&'static str, &'static str, &'static str)], // (key, rule, example)
    sample_body: &'static str,
    yaml_root: &'static str,
}

fn data_for(kind: &str) -> Result<TemplateData, String> {
    match kind {
        "procedure" => Ok(TemplateData {
            guide_title: "Template di importazione — Runbook / Procedure (Stratum Studio)",
            instructions: &[
                "Compila una o più procedure ripetendo il blocco `=== STRATUM ENTRY ===`.",
                "Tutto il testo prima del primo `=== STRATUM ENTRY ===` viene ignorato in fase di importazione.",
                "Per le liste (environments, tech, tags, prerequisites, assets) usa il punto e virgola `;`.",
                "Se `risk` è `destructive`, il campo `rollback` è obbligatorio. Se `validation` è `prod-verified`, `verified_at` (YYYY-MM-DD) è obbligatorio.",
                "Scrivi il testo Markdown della procedura sotto la riga `--- BODY ---`.",
                "Questo file può essere compilato in Markdown (.md), Word (.docx) o esportato in PDF (.pdf) e importato direttamente in Stratum Studio.",
            ],
            fields: &[
                ("id", "Obbligatorio. Formato RUN-<DOMINIO>-<NNN>", "RUN-K8S-101"),
                ("title", "Obbligatorio. Titolo chiaro della procedura", "Verifica Pod in CrashLoopBackOff"),
                ("domain", "Obbligatorio. Dominio tecnologico", "kubernetes"),
                ("category", "Obbligatorio: triage | diagnosis | remediation | backup | dr | checklist", "diagnosis"),
                ("risk", "Obbligatorio: read-only | write | destructive", "read-only"),
                ("environments", "Obbligatorio (lista `;`): lab | dev | staging | prod", "staging; prod"),
                ("validation", "Obbligatorio: draft | doc-verified | lab-tested | prod-verified", "draft"),
                ("version", "Facoltativo. SemVer", "1.0.0"),
                ("prerequisites", "Facoltativo (lista `;`)", "kubectl configurato in sola lettura"),
                ("rollback", "Obbligatorio se risk = destructive", "Nessuna modifica applicata (procedura read-only)"),
                ("tech", "Facoltativo (lista `;`)", "kubernetes"),
                ("tags", "Facoltativo (lista `;`)", "pods; crashloop; triage"),
            ],
            sample_body: "## Obiettivo\n\nIdentificare la causa del riavvio continuo di un container senza modificare lo stato del cluster.\n\n## Passi\n\n1. Controlla gli eventi del Pod con `kubectl describe pod <POD> -n <NS>`.\n2. Ispeziona i log del container precedente con `kubectl logs <POD> -n <NS> --previous`.\n\n## Verifica finale\n\nAnnota il codice di uscita (`137` = OOMKilled, `1` = errore applicativo) prima di applicare rimedi.",
            yaml_root: "procedures",
        }),
        "asset" => Ok(TemplateData {
            guide_title: "Template di importazione — Asset Inventory (Stratum Studio)",
            instructions: &[
                "Compila uno o più asset ripetendo il blocco `=== STRATUM ENTRY ===`.",
                "Tutto il testo prima del primo `=== STRATUM ENTRY ===` viene ignorato in fase di importazione.",
                "Gli ID devono contenere solo lettere, cifre e `-` (nessuno spazio). I campi con più valori usano `;`.",
                "I riferimenti in `depends_on` possono puntare ad asset già nel workspace o definiti nello stesso file.",
                "Non inserire mai password, token o chiavi segrete: i campi con nomi sensibili vengono scartati.",
            ],
            fields: &[
                ("id", "Obbligatorio. Lettere, cifre e `-`", "orders-api-template"),
                ("title", "Obbligatorio. Nome leggibile dell'asset", "Orders API"),
                ("asset_type", "Obbligatorio: service | database | queue | cache | cluster | storage | network | gateway | pipeline | repository | cloud | external | other", "service"),
                ("criticality", "Obbligatorio: low | medium | high | critical", "high"),
                ("lifecycle", "Facoltativo: planned | active | deprecated | retired", "active"),
                ("evidence", "Obbligatorio: declared | detected | to-verify", "declared"),
                ("owner_team", "Facoltativo. Team proprietario", "Platform Engineering"),
                ("environments", "Facoltativo (lista `;`): lab | dev | staging | prod", "staging; prod"),
                ("exposure", "Facoltativo: internal | partner | public", "public"),
                ("version", "Facoltativo. Versione software/runtime", "24.0"),
                ("rpo", "Facoltativo. Obiettivo RPO", "15m"),
                ("rto", "Facoltativo. Obiettivo RTO", "30m"),
                ("tech", "Facoltativo (lista `;`)", "nodejs; kubernetes"),
                ("tags", "Facoltativo (lista `;`)", "checkout; tier-1"),
            ],
            sample_body: "Servizio REST principale per la gestione degli ordini. Compila qui note operative, dipendenze e link a documentazione.",
            yaml_root: "assets",
        }),
        "risk" => Ok(TemplateData {
            guide_title: "Template di importazione — Registro rischi (Stratum Studio)",
            instructions: &[
                "Compila uno o più rischi ripetendo il blocco `=== STRATUM ENTRY ===`.",
                "Tutto il testo prima del primo `=== STRATUM ENTRY ===` viene ignorato in fase di importazione.",
                "L'ID deve seguire il formato `RISK-<NNN>` (almeno 3 cifre, es. `RISK-010`).",
                "`probability` e `impact` sono numeri interi da 1 a 5 (punteggio = probabilità × impatto).",
                "Se `status` è `mitigating`, il campo `mitigation` è obbligatorio. Gli ID in `assets` devono esistere nell'inventario.",
            ],
            fields: &[
                ("id", "Obbligatorio. Formato RISK-<NNN>", "RISK-101"),
                ("title", "Obbligatorio. Descrizione sintetica del rischio", "Assenza di restore test periodico sul database ordini"),
                ("probability", "Obbligatorio. Intero 1..5", "3"),
                ("impact", "Obbligatorio. Intero 1..5", "5"),
                ("status", "Obbligatorio: open | mitigating | accepted | closed", "mitigating"),
                ("owner", "Facoltativo. Responsabile della mitigazione", "Data Platform"),
                ("mitigation", "Obbligatorio se status = mitigating", "Schedulare validazione mensile nel Backup Validation Lab"),
                ("tags", "Facoltativo (lista `;`)", "backup; dr"),
            ],
            sample_body: "## Analisi\n\nDescrivi qui scenario di guasto, impatto sul business e piano di mitigazione concordato.",
            yaml_root: "risks",
        }),
        "term" => Ok(TemplateData {
            guide_title: "Template di importazione — Glossario (Stratum Studio)",
            instructions: &[
                "Compila uno o più termini ripetendo il blocco `=== STRATUM ENTRY ===`.",
                "Tutto il testo prima del primo `=== STRATUM ENTRY ===` viene ignorato in fase di importazione.",
                "Gli ID devono contenere solo lettere, cifre e `-` (es. `term-circuit-breaker`).",
                "Scrivi la definizione completa del termine sotto la riga `--- BODY ---`.",
            ],
            fields: &[
                ("id", "Obbligatorio. Lettere, cifre e `-`", "term-circuit-breaker"),
                ("title", "Obbligatorio. Nome del termine", "Circuit Breaker"),
                ("aliases", "Facoltativo (lista `;`). Sinonimi", "interruttore di circuito"),
                ("tech", "Facoltativo (lista `;`)", "architecture; sre"),
                ("tags", "Facoltativo (lista `;`)", "resilience; patterns"),
            ],
            sample_body: "Pattern di resilienza che interrompe temporaneamente le chiamate verso una dipendenza degradata per prevenire guasti a cascata e concedere tempo di recupero.",
            yaml_root: "terms",
        }),
        other => Err(format!("template non disponibile per kind: {other}")),
    }
}

fn entry_block_text(d: &TemplateData) -> String {
    let mut out = String::from("=== STRATUM ENTRY ===\n");
    for (k, _, example) in d.fields {
        out.push_str(&format!("{k}: {example}\n"));
    }
    out.push_str("--- BODY ---\n");
    out.push_str(d.sample_body);
    out.push_str("\n=== END ===\n");
    out
}

fn template_markdown(d: &TemplateData) -> String {
    let mut out = format!("# {}\n\n## Come compilare questo template\n\n", d.guide_title);
    for line in d.instructions {
        out.push_str(&format!("- {line}\n"));
    }
    out.push_str("\n## Campi supportati\n\n| Campo | Regole | Esempio |\n|---|---|---|\n");
    for (k, rule, ex) in d.fields {
        out.push_str(&format!("| `{k}` | {} | {} |\n", rule.replace('|', "/"), ex.replace('|', "/")));
    }
    out.push_str("\n## Voce di esempio (duplica il blocco per importare più voci)\n\n");
    out.push_str(&entry_block_text(d));
    out
}

fn template_yaml(d: &TemplateData) -> String {
    let mut out = format!("# {}\n", d.guide_title);
    for line in d.instructions {
        out.push_str(&format!("# - {line}\n"));
    }
    out.push_str(&format!("\n{}:\n", d.yaml_root));
    for (i, (k, rule, ex)) in d.fields.iter().enumerate() {
        let prefix = if i == 0 { "  - " } else { "    " };
        if LIST_FIELDS.contains(k) {
            let items: Vec<String> = ex.split(';').map(|s| format!("\"{}\"", s.trim())).collect();
            out.push_str(&format!("{prefix}{k}: [{}] # {rule}\n", items.join(", ")));
        } else if INT_FIELDS.contains(k) {
            out.push_str(&format!("{prefix}{k}: {ex} # {rule}\n"));
        } else {
            out.push_str(&format!("{prefix}{k}: \"{}\" # {rule}\n", ex.replace('"', "\\\"")));
        }
    }
    out.push_str("    body: |\n");
    for line in d.sample_body.lines() {
        out.push_str(&format!("      {line}\n"));
    }
    out
}

fn template_csv(d: &TemplateData) -> Result<String, String> {
    let mut w = csv::Writer::from_writer(Vec::new());
    let mut headers: Vec<&str> = d.fields.iter().map(|(k, _, _)| *k).collect();
    headers.push("body");
    w.write_record(&headers).map_err(|e| e.to_string())?;
    let mut row: Vec<&str> = d.fields.iter().map(|(_, _, ex)| *ex).collect();
    row.push(d.sample_body);
    w.write_record(&row).map_err(|e| e.to_string())?;
    String::from_utf8(w.into_inner().map_err(|e| e.to_string())?).map_err(|e| e.to_string())
}

fn xml_esc(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;").replace('\'', "&apos;")
}

fn template_docx(d: &TemplateData) -> Result<Vec<u8>, String> {
    let mut body = String::new();
    let para = |text: &str, style: Option<&str>| {
        let ppr = style.map(|s| format!("<w:pPr><w:pStyle w:val=\"{s}\"/></w:pPr>")).unwrap_or_default();
        format!("<w:p>{ppr}<w:r><w:t xml:space=\"preserve\">{}</w:t></w:r></w:p>", xml_esc(text))
    };
    body.push_str(&para(d.guide_title, Some("Heading1")));
    body.push_str(&para("Istruzioni di compilazione", Some("Heading2")));
    for line in d.instructions {
        body.push_str(&para(&format!("• {line}"), None));
    }
    body.push_str(&para("Guida ai campi", Some("Heading2")));
    for (k, rule, _) in d.fields {
        body.push_str(&para(&format!("• {k} — {rule}"), None));
    }
    body.push_str(&para("Blocco compilabile (duplica da === STRATUM ENTRY === a === END ===)", Some("Heading2")));
    for line in entry_block_text(d).lines() {
        body.push_str(&para(line, Some("Code")));
    }

    let document_xml = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"><w:body>{body}<w:sectPr><w:pgSz w:w=\"11906\" w:h=\"16838\"/><w:pgMar w:top=\"1134\" w:right=\"1134\" w:bottom=\"1134\" w:left=\"1134\"/></w:sectPr></w:body></w:document>"
    );
    let content_types = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>"#;
    let rels = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>"#;
    let doc_rels = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>"#;
    let styles_xml = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="21"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:rPr><w:b/><w:color w:val="0F766E"/><w:sz w:val="30"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:rPr><w:b/><w:color w:val="115E59"/><w:sz w:val="24"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:sz w:val="18"/></w:rPr></w:style></w:styles>"#;

    let mut cur = Cursor::new(Vec::new());
    {
        let mut zw = ZipWriter::new(&mut cur);
        let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        for (name, data) in [
            ("[Content_Types].xml", content_types.as_bytes()),
            ("_rels/.rels", rels.as_bytes()),
            ("word/_rels/document.xml.rels", doc_rels.as_bytes()),
            ("word/styles.xml", styles_xml.as_bytes()),
            ("word/document.xml", document_xml.as_bytes()),
        ] {
            zw.start_file(name, opts).map_err(|e| e.to_string())?;
            zw.write_all(data).map_err(|e| e.to_string())?;
        }
        zw.finish().map_err(|e| e.to_string())?;
    }
    Ok(cur.into_inner())
}

fn template_pdf(d: &TemplateData) -> Result<Vec<u8>, String> {
    // Emit each metadata line as its own spaced paragraph so PDF text extractors always keep
    // distinct line breaks, and wrap markers in inline code so Typst preserves `---` literally.
    let mut md = "## Come compilare questo template\n\n".to_string();
    for line in d.instructions {
        md.push_str(&format!("- {line}\n"));
    }
    md.push_str("\n## Campi supportati\n\n| Campo | Regole |\n|---|---|\n");
    for (k, rule, _) in d.fields {
        md.push_str(&format!("| `{k}` | {} |\n", rule.replace('|', "/")));
    }
    md.push_str("\n## Voce di esempio (importabile direttamente o compilabile in Word/MD ed esportabile in PDF)\n\n");
    md.push_str("`=== STRATUM ENTRY ===`\n\n");
    for (k, _, example) in d.fields {
        md.push_str(&format!("`{k}: {example}`\n\n"));
    }
    md.push_str("`--- BODY ---`\n\n");
    md.push_str(d.sample_body);
    md.push_str("\n\n`=== END ===`\n");
    export::generic_pdf(d.guide_title, "Template ufficiale di importazione", "2026-12-16", env!("CARGO_PKG_VERSION"), &md)
}

/// Renders a downloadable compilation template for `kind` (`procedure`, `asset`, `risk`, `term`)
/// in `format` (`md`, `docx`, `pdf`, `yaml`, `csv`).
pub fn render_template(kind: &str, format: &str) -> Result<Vec<u8>, String> {
    let d = data_for(kind)?;
    match format {
        "md" => Ok(template_markdown(&d).into_bytes()),
        "yaml" => Ok(template_yaml(&d).into_bytes()),
        "csv" => Ok(template_csv(&d)?.into_bytes()),
        "docx" => template_docx(&d),
        "pdf" => template_pdf(&d),
        other => Err(format!("formato template non supportato: {other} (usa md, docx, pdf, yaml o csv)")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::import::import_documents;
    use std::collections::HashMap;
    use std::fs;

    #[test]
    fn every_template_round_trips_through_import_for_all_kinds_and_formats() {
        for spec in TEMPLATE_SPECS {
            for fmt in ["md", "docx", "pdf", "yaml", "csv"] {
                let bytes = render_template(spec.kind, fmt).unwrap_or_else(|e| panic!("{} {fmt}: {e}", spec.kind));
                assert!(!bytes.is_empty());
                let dir = tempfile::tempdir().unwrap();
                let file = dir.path().join(format!("template.{fmt}"));
                fs::write(&file, &bytes).unwrap();
                let rep = import_documents(dir.path(), &file, spec.kind, &HashMap::new())
                    .unwrap_or_else(|e| {
                        let extra = if fmt == "pdf" { pdf_extract::extract_text_from_mem(&bytes).unwrap_or_default() } else { String::new() };
                        panic!("import {} {fmt} failed: {e}\n--- EXTRACTED ---\n{extra}", spec.kind)
                    });
                assert_eq!(rep.imported.len(), 1, "{} {fmt} invalid: {:?}", spec.kind, rep.invalid);
                assert!(rep.invalid.is_empty(), "{} {fmt} had invalid: {:?}", spec.kind, rep.invalid);
            }
        }
    }

    #[test]
    fn imports_standard_frontmatter_markdown_and_multi_entry_docx_tables() {
        let dir = tempfile::tempdir().unwrap();
        let md = dir.path().join("single.md");
        fs::write(&md, "---\nid: term-sli\ntitle: SLI\naliases: [Service Level Indicator]\ntags: [sre]\n---\nMisura quantitativa della qualità di un servizio.\n").unwrap();
        let r = import_documents(dir.path(), &md, "term", &HashMap::new()).unwrap();
        assert_eq!(r.imported, vec!["term-sli"]);

        // Multi-entry structured Markdown with a secret key that must be stripped.
        let multi = dir.path().join("multi.md");
        fs::write(&multi, "Istruzioni ignorate prima del blocco.\n\n=== STRATUM ENTRY ===\nid: asset-one\ntitle: Asset One\nasset_type: service\ncriticality: high\nevidence: declared\napi_password: secret123\n--- BODY ---\nPrima descrizione.\n=== STRATUM ENTRY ===\nid: asset-two\ntitle: Asset Two\nasset_type: database\ncriticality: critical\nevidence: declared\ndepends_on: asset-one\n--- BODY ---\nSeconda descrizione.\n").unwrap();
        let r2 = import_documents(dir.path(), &multi, "asset", &HashMap::new()).unwrap();
        assert_eq!(r2.imported, vec!["asset-one", "asset-two"], "{:?}", r2.invalid);
        let written = fs::read_to_string(dir.path().join("inventory/asset-one.md")).unwrap();
        assert!(!written.contains("secret123"));
    }
}
