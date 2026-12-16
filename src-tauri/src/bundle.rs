//! Export Builder, DOCX generator and Sanitized Document Bundle (SPEC §4.21).
//!
//! - Sanitization (`none`, `standard`, `strict`): redacts secrets, private/public IPs, internal
//!   hostnames, AWS account IDs in ARNs, emails, and (in strict mode) local paths, with exact
//!   redaction counts returned in `SanitizationReport`.
//! - DOCX: pure-Rust OOXML generator using the existing `zip` crate + `pulldown_cmark` (no
//!   external binaries, opens in Word and LibreOffice).
//! - Document Bundle (`.zip`): manifest with per-file hashes and sanitization summary, combined
//!   outputs (Markdown, HTML, DOCX, PDF), individual sanitized Markdown files and SVG diagrams.

use crate::doc::Doc;
use pulldown_cmark::{Event, HeadingLevel, Options, Parser, Tag, TagEnd};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value as J};
use std::collections::BTreeMap;
use std::fmt::Write as _;
use std::io::{Cursor, Write as IoWrite};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum SanitizeMode {
    None,
    Standard,
    Strict,
}

#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum BundleFormat {
    Docx,
    Pdf,
    Markdown,
    Html,
    Bundle,
}

impl BundleFormat {
    pub fn extension(self) -> &'static str {
        match self {
            BundleFormat::Docx => "docx",
            BundleFormat::Pdf => "pdf",
            BundleFormat::Markdown => "md",
            BundleFormat::Html => "html",
            BundleFormat::Bundle => "zip",
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, PartialEq, Eq)]
pub struct SanitizationReport {
    pub mode: String,
    pub total_redactions: usize,
    pub secrets: usize,
    pub ips: usize,
    pub internal_hosts: usize,
    pub emails: usize,
    pub aws_accounts: usize,
    pub local_paths: usize,
}

#[derive(Debug, Clone, Deserialize)]
pub struct BundleRequest {
    pub ids: Vec<String>,
    pub title: String,
    pub profile: String,
    pub format: BundleFormat,
    pub sanitize: SanitizeMode,
    pub today: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct BundleResult {
    pub path: String,
    pub format: BundleFormat,
    pub documents: usize,
    pub bytes: usize,
    pub files_in_bundle: usize,
    pub sanitization: SanitizationReport,
}

// ------------------------------------------------------------------ sanitization

fn is_ipv4_char(c: char) -> bool {
    c.is_ascii_digit() || c == '.' || c == '/'
}

fn looks_like_ipv4(tok: &str) -> bool {
    let ip = tok.split('/').next().unwrap_or(tok);
    if ip == "127.0.0.1" || ip == "0.0.0.0" {
        return false;
    }
    let parts: Vec<&str> = ip.split('.').collect();
    if parts.len() != 4 {
        return false;
    }
    if let Some(cidr) = tok.split('/').nth(1) {
        if cidr.parse::<u8>().ok().is_none_or(|c| c > 32) {
            return false;
        }
    }
    parts.iter().all(|p| !p.is_empty() && p.len() <= 3 && p.parse::<u8>().is_ok())
}

fn looks_like_email(tok: &str) -> bool {
    let Some((local, domain)) = tok.split_once('@') else { return false };
    !local.is_empty()
        && !domain.is_empty()
        && domain.contains('.')
        && !domain.starts_with('.')
        && !domain.ends_with('.')
        && local.chars().all(|c| c.is_ascii_alphanumeric() || "._+-".contains(c))
        && domain.chars().all(|c| c.is_ascii_alphanumeric() || ".-".contains(c))
}

fn looks_like_internal_host(tok: &str) -> bool {
    let lower = tok.to_ascii_lowercase();
    let host = lower.split(':').next().unwrap_or(&lower);
    [".internal", ".local", ".corp", ".lan", ".svc.cluster.local", ".home.arpa"]
        .iter()
        .any(|sfx| host.ends_with(sfx) && host.len() > sfx.len() + 1)
}

fn looks_like_secret_token(tok: &str) -> bool {
    if tok.starts_with("AKIA") && tok.len() == 20 && tok.chars().all(|c| c.is_ascii_alphanumeric()) {
        return true;
    }
    if tok.starts_with("ghp_") || tok.starts_with("gho_") || tok.starts_with("github_pat_") || tok.starts_with("sk-") && tok.len() >= 24 {
        return true;
    }
    if tok.starts_with("eyJ") && tok.matches('.').count() == 2 && tok.len() >= 30 {
        return true;
    }
    false
}

fn looks_like_local_path(tok: &str) -> bool {
    let bytes = tok.as_bytes();
    (bytes.len() >= 4 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' && (bytes[2] == b'\\' || bytes[2] == b'/'))
        || tok.starts_with("/Users/")
        || tok.starts_with("/home/")
}

fn redact_arn_accounts(line: &str, count: &mut usize) -> String {
    let mut out = String::with_capacity(line.len());
    let mut rest = line;
    while let Some(pos) = rest.find("arn:aws:") {
        out.push_str(&rest[..pos]);
        let tail = &rest[pos..];
        let end = tail.find(|c: char| c.is_whitespace() || "\"'`,)]}>".contains(c)).unwrap_or(tail.len());
        let arn = &tail[..end];
        let parts: Vec<&str> = arn.split(':').collect();
        if parts.len() >= 6 && parts[4].len() == 12 && parts[4].bytes().all(|b| b.is_ascii_digit()) {
            let mut masked = parts;
            masked[4] = "REDACTED_ACCT";
            out.push_str(&masked.join(":"));
            *count += 1;
        } else {
            out.push_str(arn);
        }
        rest = &tail[end..];
    }
    out.push_str(rest);
    out
}

/// Sanitizes arbitrary text according to `mode`, updating `report`.
pub fn sanitize_text(input: &str, mode: SanitizeMode, report: &mut SanitizationReport) -> String {
    if mode == SanitizeMode::None {
        return input.to_string();
    }
    let mut out = String::with_capacity(input.len());
    for (idx, raw_line) in input.split('\n').enumerate() {
        if idx > 0 {
            out.push('\n');
        }
        // Check whole-line secret scanner first (e.g. `password: xxx`, PEM headers).
        if !crate::secrets::scan("export.yaml", raw_line).is_empty() {
            if let Some((k, _)) = raw_line.split_once(':') {
                out.push_str(k);
                out.push_str(": [REDACTED-SECRET]");
            } else if let Some((k, _)) = raw_line.split_once('=') {
                out.push_str(k);
                out.push_str("=[REDACTED-SECRET]");
            } else {
                out.push_str("[REDACTED-SECRET]");
            }
            report.secrets += 1;
            report.total_redactions += 1;
            continue;
        }
        let line = redact_arn_accounts(raw_line, &mut report.aws_accounts);
        // Token-level pass preserving delimiters.
        let mut cur = String::new();
        let mut flush = |tok: &mut String, dest: &mut String| {
            if tok.is_empty() {
                return;
            }
            let trimmed = tok.trim_matches(|c: char| "\"'`,;()[]{}<>".contains(c)).trim_end_matches('.');
            let replacement = if looks_like_secret_token(trimmed) {
                report.secrets += 1;
                Some("[REDACTED-SECRET]")
            } else if looks_like_email(trimmed) {
                report.emails += 1;
                Some("[REDACTED-EMAIL]")
            } else if trimmed.chars().all(is_ipv4_char) && looks_like_ipv4(trimmed) {
                report.ips += 1;
                Some("[REDACTED-IP]")
            } else if looks_like_internal_host(trimmed) {
                report.internal_hosts += 1;
                Some("[REDACTED-HOST]")
            } else if mode == SanitizeMode::Strict && looks_like_local_path(trimmed) {
                report.local_paths += 1;
                Some("[REDACTED-PATH]")
            } else {
                None
            };
            if let Some(rep) = replacement {
                let replaced = tok.replacen(trimmed, rep, 1);
                dest.push_str(&replaced);
            } else {
                dest.push_str(tok);
            }
            tok.clear();
        };
        for ch in line.chars() {
            if ch.is_whitespace() {
                flush(&mut cur, &mut out);
                out.push(ch);
            } else {
                cur.push(ch);
            }
        }
        flush(&mut cur, &mut out);
    }
    report.total_redactions = report.secrets + report.ips + report.internal_hosts + report.emails + report.aws_accounts + report.local_paths;
    out
}

fn sanitize_doc(doc: &Doc, mode: SanitizeMode, report: &mut SanitizationReport) -> Doc {
    if mode == SanitizeMode::None {
        return doc.clone();
    }
    let body = sanitize_text(&doc.body, mode, report);
    let title = sanitize_text(&doc.title, mode, report);
    let meta = sanitize_json(&doc.meta, mode, report);
    Doc { title, body, meta, ..doc.clone() }
}

fn sanitize_json(v: &J, mode: SanitizeMode, report: &mut SanitizationReport) -> J {
    match v {
        J::String(s) => J::String(sanitize_text(s, mode, report)),
        J::Array(a) => J::Array(a.iter().map(|x| sanitize_json(x, mode, report)).collect()),
        J::Object(m) => J::Object(m.iter().map(|(k, x)| (k.clone(), sanitize_json(x, mode, report))).collect()),
        other => other.clone(),
    }
}

// ------------------------------------------------------------------ generic markdown / html

fn kind_label(k: &str) -> &'static str {
    match k {
        "architecture" => "Architettura",
        "procedure" => "Runbook",
        "adr" => "Decisione (ADR)",
        "asset" => "Asset",
        "risk" => "Rischio",
        "backup_strategy" => "Strategia di backup",
        "backup_report" => "Report Backup Lab",
        "validation_report" => "Report Validation Lab",
        "migration_plan" => "Piano di migrazione",
        "slo" => "SLO",
        "readiness_review" => "Readiness Review",
        "backlog_item" => "Backlog",
        "raci" => "Matrice RACI",
        "onboarding" => "Onboarding",
        "term" => "Glossario",
        _ => "Documento",
    }
}

fn meta_summary(d: &Doc) -> Vec<(String, String)> {
    let mut rows = vec![("ID".into(), d.id.clone()), ("Tipo".into(), kind_label(&d.kind).into())];
    for (k, label) in [
        ("status", "Stato"),
        ("scenario", "Scenario"),
        ("environment", "Ambiente"),
        ("criticality", "Criticità"),
        ("strategy", "Strategia"),
        ("owner", "Owner"),
        ("risk", "Rischio"),
        ("validation", "Validazione"),
        ("outcome", "Esito"),
        ("date", "Data"),
        ("version", "Versione"),
        ("indicator", "Indicatore"),
        ("target_pct", "Target (%)"),
        ("window_days", "Finestra (giorni)"),
    ] {
        if let Some(v) = d.meta.get(k) {
            let text = match v {
                J::String(s) if !s.trim().is_empty() => s.clone(),
                J::Number(n) => n.to_string(),
                J::Bool(b) => if *b { "sì".into() } else { "no".into() },
                _ => continue,
            };
            rows.push((label.into(), text));
        }
    }
    rows
}

pub fn render_markdown(docs: &[Doc], title: &str, profile: &str, today: &str, version: &str, san: &SanitizationReport) -> String {
    let mut out = String::new();
    let _ = writeln!(out, "# {title}\n");
    let _ = writeln!(
        out,
        "> Profilo: {profile} · {n} documenti · {today} · Stratum Studio {version} · Sanitizzazione: {} ({} redazioni)\n",
        san.mode,
        san.total_redactions,
        n = docs.len()
    );
    let _ = writeln!(out, "## Indice\n");
    for (i, d) in docs.iter().enumerate() {
        let _ = writeln!(out, "{}. **{}** — {} ({})", i + 1, d.id, d.title, kind_label(&d.kind));
    }
    for d in docs {
        let _ = writeln!(out, "\n---\n\n## {} — {}\n", d.id, d.title);
        let _ = writeln!(out, "| Campo | Valore |\n|---|---|");
        for (k, v) in meta_summary(d) {
            let _ = writeln!(out, "| {} | {} |", k, v.replace('|', "\\|"));
        }
        if !d.body.trim().is_empty() {
            let _ = writeln!(out, "\n{}", d.body.trim());
        }
        if d.kind == "procedure" {
            if let Some(tree) = d.meta.get("decision_tree") {
                let _ = writeln!(out, "\n{}", crate::runbook::tree_markdown(tree));
            }
        }
    }
    out
}

fn html_escape(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

pub fn render_html(docs: &[Doc], title: &str, profile: &str, today: &str, version: &str, san: &SanitizationReport) -> String {
    let md = render_markdown(docs, title, profile, today, version, san);
    let mut opts = Options::empty();
    opts.insert(Options::ENABLE_TABLES);
    opts.insert(Options::ENABLE_STRIKETHROUGH);
    let mut body_html = String::new();
    let parser = Parser::new_ext(&md, opts).map(|ev| match ev {
        Event::Html(h) | Event::InlineHtml(h) => Event::Text(h),
        other => other,
    });
    pulldown_cmark::html::push_html(&mut body_html, parser);
    format!(
        "<!doctype html>\n<html lang=\"it\">\n<head>\n<meta charset=\"utf-8\">\n<title>{}</title>\n<style>\nbody{{font-family:system-ui,-apple-system,sans-serif;max-width:920px;margin:2rem auto;padding:0 1.5rem;color:#1c1917;line-height:1.55}}\nh1,h2,h3{{color:#0f766e}}table{{border-collapse:collapse;width:100%;margin:1rem 0;font-size:.92rem}}th,td{{border:1px solid #d6d3d1;padding:.4rem .6rem;text-align:left}}th{{background:#f5f5f4}}pre{{background:#1c1917;color:#f5f5f4;padding:.8rem;border-radius:6px;overflow:auto}}code{{font-family:ui-monospace,Consolas,monospace;font-size:.88em}}blockquote{{border-left:3px solid #0f766e;margin:1rem 0;padding:.2rem 1rem;color:#44403c}}hr{{border:none;border-top:1px solid #e7e5e4;margin:2rem 0}}\n@media print{{body{{margin:0;max-width:none}}hr{{page-break-before:always;border:none}}}}\n</style>\n</head>\n<body>\n{body_html}\n</body>\n</html>\n",
        html_escape(title)
    )
}

// ------------------------------------------------------------------ DOCX (OOXML)

fn xml_escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

fn docx_para(text: &str, style: Option<&str>, bold: bool) -> String {
    let ppr = style
        .map(|s| format!("<w:pPr><w:pStyle w:val=\"{s}\"/></w:pPr>"))
        .unwrap_or_default();
    let rpr = if bold { "<w:rPr><w:b/></w:rPr>" } else { "" };
    format!(
        "<w:p>{ppr}<w:r>{rpr}<w:t xml:space=\"preserve\">{}</w:t></w:r></w:p>",
        xml_escape(text)
    )
}

fn docx_code_block(code: &str) -> String {
    let mut out = String::new();
    for line in code.lines() {
        out.push_str(&format!(
            "<w:p><w:pPr><w:pStyle w:val=\"Code\"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii=\"Consolas\" w:hAnsi=\"Consolas\"/><w:sz w:val=\"18\"/></w:rPr><w:t xml:space=\"preserve\">{}</w:t></w:r></w:p>",
            xml_escape(line)
        ));
    }
    out
}

fn docx_table(rows: &[(String, String)]) -> String {
    let mut out = String::from("<w:tbl><w:tblPr><w:tblW w:w=\"9000\" w:type=\"dxa\"/><w:tblBorders><w:top w:val=\"single\" w:sz=\"4\" w:color=\"D6D3D1\"/><w:bottom w:val=\"single\" w:sz=\"4\" w:color=\"D6D3D1\"/><w:insideH w:val=\"single\" w:sz=\"4\" w:color=\"E7E5E4\"/></w:tblBorders></w:tblPr>");
    for (k, v) in rows {
        out.push_str("<w:tr>");
        out.push_str(&format!("<w:tc><w:tcPr><w:tcW w:w=\"2800\" w:type=\"dxa\"/></w:tcPr>{}</w:tc>", docx_para(k, None, true)));
        out.push_str(&format!("<w:tc><w:tcPr><w:tcW w:w=\"6200\" w:type=\"dxa\"/></w:tcPr>{}</w:tc>", docx_para(v, None, false)));
        out.push_str("</w:tr>");
    }
    out.push_str("</w:tbl>");
    out
}

fn markdown_to_docx_xml(md: &str) -> String {
    let mut opts = Options::empty();
    opts.insert(Options::ENABLE_TABLES);
    let parser = Parser::new_ext(md, opts);
    let mut out = String::new();
    let mut buf = String::new();
    let mut heading: Option<HeadingLevel> = None;
    let mut in_code = false;
    let mut in_item = false;
    let mut in_table = false;
    let mut row_cells: Vec<String> = vec![];
    let mut table_rows: Vec<Vec<String>> = vec![];

    let flush_para = |buf: &mut String, out: &mut String, style: Option<&str>, prefix: &str| {
        let t = buf.trim();
        if !t.is_empty() {
            out.push_str(&docx_para(&format!("{prefix}{t}"), style, false));
        }
        buf.clear();
    };

    for ev in parser {
        match ev {
            Event::Start(Tag::Heading { level, .. }) => {
                flush_para(&mut buf, &mut out, None, "");
                heading = Some(level);
            }
            Event::End(TagEnd::Heading(_)) => {
                let style = match heading {
                    Some(HeadingLevel::H1) => Some("Heading1"),
                    Some(HeadingLevel::H2) => Some("Heading2"),
                    _ => Some("Heading3"),
                };
                flush_para(&mut buf, &mut out, style, "");
                heading = None;
            }
            Event::Start(Tag::CodeBlock(_)) => {
                flush_para(&mut buf, &mut out, None, "");
                in_code = true;
            }
            Event::End(TagEnd::CodeBlock) => {
                out.push_str(&docx_code_block(&buf));
                buf.clear();
                in_code = false;
            }
            Event::Start(Tag::Item) => {
                in_item = true;
            }
            Event::End(TagEnd::Item) => {
                flush_para(&mut buf, &mut out, None, "• ");
                in_item = false;
            }
            Event::Start(Tag::Table(_)) => {
                flush_para(&mut buf, &mut out, None, "");
                in_table = true;
                table_rows.clear();
            }
            Event::End(TagEnd::Table) => {
                if !table_rows.is_empty() {
                    out.push_str("<w:tbl><w:tblPr><w:tblW w:w=\"9000\" w:type=\"dxa\"/><w:tblBorders><w:top w:val=\"single\" w:sz=\"4\" w:color=\"D6D3D1\"/><w:bottom w:val=\"single\" w:sz=\"4\" w:color=\"D6D3D1\"/><w:insideH w:val=\"single\" w:sz=\"4\" w:color=\"E7E5E4\"/></w:tblBorders></w:tblPr>");
                    for (ri, r) in table_rows.iter().enumerate() {
                        out.push_str("<w:tr>");
                        for cell in r {
                            out.push_str(&format!("<w:tc>{}</w:tc>", docx_para(cell, None, ri == 0)));
                        }
                        out.push_str("</w:tr>");
                    }
                    out.push_str("</w:tbl>");
                }
                table_rows.clear();
                in_table = false;
            }
            Event::Start(Tag::TableHead | Tag::TableRow) => row_cells.clear(),
            Event::End(TagEnd::TableHead | TagEnd::TableRow) => {
                if !row_cells.is_empty() {
                    table_rows.push(std::mem::take(&mut row_cells));
                }
            }
            Event::End(TagEnd::TableCell) => {
                row_cells.push(buf.trim().to_string());
                buf.clear();
            }
            Event::End(TagEnd::Paragraph) if !in_item && !in_table => {
                flush_para(&mut buf, &mut out, None, "");
            }
            Event::Text(t) | Event::Code(t) => buf.push_str(&t),
            Event::SoftBreak | Event::HardBreak => buf.push(if in_code { '\n' } else { ' ' }),
            _ => {}
        }
    }
    flush_para(&mut buf, &mut out, None, "");
    out
}

/// Builds a valid `.docx` (OOXML) file from documents.
pub fn build_docx(docs: &[Doc], title: &str, subtitle: &str, today: &str, version: &str) -> Result<Vec<u8>, String> {
    let mut body = String::new();
    body.push_str(&docx_para(title, Some("Heading1"), true));
    body.push_str(&docx_para(subtitle, None, false));
    body.push_str(&docx_para(&format!("{} documenti · {today} · Stratum Studio {version}", docs.len()), None, false));
    body.push_str("<w:p><w:r><w:br w:type=\"page\"/></w:r></w:p>");

    for (i, d) in docs.iter().enumerate() {
        if i > 0 {
            body.push_str("<w:p><w:r><w:br w:type=\"page\"/></w:r></w:p>");
        }
        body.push_str(&docx_para(&format!("{} — {}", d.id, d.title), Some("Heading1"), false));
        body.push_str(&docx_table(&meta_summary(d)));
        if !d.body.trim().is_empty() {
            body.push_str(&markdown_to_docx_xml(&d.body));
        }
        if d.kind == "procedure" {
            if let Some(tree) = d.meta.get("decision_tree") {
                body.push_str(&markdown_to_docx_xml(&crate::runbook::tree_markdown(tree)));
            }
        }
    }

    let document_xml = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"><w:body>{body}<w:sectPr><w:pgSz w:w=\"11906\" w:h=\"16838\"/><w:pgMar w:top=\"1134\" w:right=\"1134\" w:bottom=\"1134\" w:left=\"1134\"/></w:sectPr></w:body></w:document>"
    );

    let content_types = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>"#;

    let rels = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>"#;

    let doc_rels = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>"#;

    let styles_xml = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="21"/></w:rPr><w:pPr><w:spacing w:after="120"/></w:pPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="240" w:after="120"/></w:pPr><w:rPr><w:b/><w:color w:val="0F766E"/><w:sz w:val="32"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="200" w:after="80"/></w:pPr><w:rPr><w:b/><w:color w:val="115E59"/><w:sz w:val="26"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="160" w:after="60"/></w:pPr><w:rPr><w:b/><w:sz w:val="22"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="40"/><w:shd w:val="clear" w:fill="F5F5F4"/></w:pPr><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:sz w:val="18"/></w:rPr></w:style>
</w:styles>"#;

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

// ------------------------------------------------------------------ Export Builder & Bundle

pub fn export_bundle(docs: &[Doc], req: &BundleRequest, version: &str) -> Result<(Vec<u8>, BundleResult), String> {
    if docs.is_empty() {
        return Err("seleziona almeno un documento da esportare".into());
    }
    let title = if req.title.trim().is_empty() { "Documentazione Stratum" } else { req.title.trim() };
    let mut san = SanitizationReport {
        mode: match req.sanitize {
            SanitizeMode::None => "none",
            SanitizeMode::Standard => "standard",
            SanitizeMode::Strict => "strict",
        }
        .into(),
        ..Default::default()
    };
    let clean: Vec<Doc> = docs.iter().map(|d| sanitize_doc(d, req.sanitize, &mut san)).collect();
    let subtitle = format!("Profilo: {} · Sanitizzazione: {} ({} redazioni)", req.profile, san.mode, san.total_redactions);

    let (bytes, files_in_bundle) = match req.format {
        BundleFormat::Markdown => (render_markdown(&clean, title, &req.profile, &req.today, version, &san).into_bytes(), 1),
        BundleFormat::Html => (render_html(&clean, title, &req.profile, &req.today, version, &san).into_bytes(), 1),
        BundleFormat::Docx => (build_docx(&clean, title, &subtitle, &req.today, version)?, 1),
        BundleFormat::Pdf => {
            let md = render_markdown(&clean, title, &req.profile, &req.today, version, &san);
            (crate::export::generic_pdf(title, &subtitle, &req.today, version, &md)?, 1)
        }
        BundleFormat::Bundle => {
            let md = render_markdown(&clean, title, &req.profile, &req.today, version, &san);
            let html = render_html(&clean, title, &req.profile, &req.today, version, &san);
            let docx = build_docx(&clean, title, &subtitle, &req.today, version)?;
            let pdf = crate::export::generic_pdf(title, &subtitle, &req.today, version, &md)?;

            let mut entries: BTreeMap<String, Vec<u8>> = BTreeMap::new();
            entries.insert("document.md".into(), md.into_bytes());
            entries.insert("document.html".into(), html.into_bytes());
            entries.insert("document.docx".into(), docx);
            entries.insert("document.pdf".into(), pdf);

            for d in &clean {
                let raw = crate::doc::render(&d.meta, &d.body);
                entries.insert(format!("docs/{}/{}.md", d.kind, d.id), raw.into_bytes());
                if d.kind == "architecture" {
                    let svg = crate::diagram::svg(&d.meta);
                    entries.insert(format!("diagrams/{}.svg", d.id), svg.into_bytes());
                }
            }

            let manifest_files: Vec<J> = entries
                .iter()
                .map(|(name, data)| {
                    json!({
                        "path": name,
                        "bytes": data.len(),
                        "hash": crate::doc::revision(&String::from_utf8_lossy(data)),
                    })
                })
                .collect();
            let manifest = serde_json::to_string_pretty(&json!({
                "title": title,
                "profile": req.profile,
                "date": req.today,
                "stratum_version": version,
                "documents": clean.iter().map(|d| json!({ "id": d.id, "kind": d.kind, "title": d.title })).collect::<Vec<_>>(),
                "sanitization": san,
                "files": manifest_files,
            }))
            .map_err(|e| e.to_string())?;
            entries.insert("manifest.json".into(), manifest.into_bytes());

            let readme = format!(
                "# {title}\n\nBundle generato da Stratum Studio {version} il {today}.\n\n- Profilo: {profile}\n- Documenti: {n}\n- Sanitizzazione: {mode} ({red} redazioni)\n\nContenuto: `document.md`, `document.html`, `document.docx`, `document.pdf`, `docs/`, `diagrams/` (se presenti viste architetturali) e `manifest.json`.\n",
                today = req.today,
                profile = req.profile,
                n = clean.len(),
                mode = san.mode,
                red = san.total_redactions
            );
            entries.insert("README.md".into(), readme.into_bytes());

            let count = entries.len();
            let mut cur = Cursor::new(Vec::new());
            {
                let mut zw = ZipWriter::new(&mut cur);
                let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
                for (name, data) in entries {
                    zw.start_file(name, opts).map_err(|e| e.to_string())?;
                    zw.write_all(&data).map_err(|e| e.to_string())?;
                }
                zw.finish().map_err(|e| e.to_string())?;
            }
            (cur.into_inner(), count)
        }
    };

    let result = BundleResult {
        path: req.path.clone(),
        format: req.format,
        documents: clean.len(),
        bytes: bytes.len(),
        files_in_bundle,
        sanitization: san,
    };
    Ok((bytes, result))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;

    #[test]
    fn sanitizes_ips_hosts_emails_arns_secrets_and_paths() {
        let text = "Host db.prod.internal (10.24.1.5/24) loopback 127.0.0.1\nOwner ops@acme.io\nARN arn:aws:eks:eu-west-1:123456789012:cluster/prod\nToken ghp_1234567890abcdefghij1234567890\nPath C:\\Users\\alice\\secret.yaml\npassword: supersecretvalue123";
        let mut rep = SanitizationReport { mode: "strict".into(), ..Default::default() };
        let clean = sanitize_text(text, SanitizeMode::Strict, &mut rep);
        assert!(clean.contains("[REDACTED-HOST]"), "{clean}");
        assert!(clean.contains("[REDACTED-IP]"), "{clean}");
        assert!(clean.contains("127.0.0.1"), "loopback preserved: {clean}");
        assert!(clean.contains("[REDACTED-EMAIL]"), "{clean}");
        assert!(clean.contains("arn:aws:eks:eu-west-1:REDACTED_ACCT:cluster/prod"), "{clean}");
        assert!(clean.contains("[REDACTED-SECRET]"), "{clean}");
        assert!(clean.contains("[REDACTED-PATH]"), "{clean}");
        assert!(!clean.contains("supersecretvalue123"));
        assert!(!clean.contains("123456789012"));
        assert!(rep.total_redactions >= 7, "{rep:?}");
    }

    #[test]
    fn builds_valid_docx_and_sanitized_zip_bundle() {
        let doc = Doc {
            id: "RUN-K8S-001".into(),
            kind: "procedure".into(),
            title: "Check pods".into(),
            path: "runbook/RUN-K8S-001.md".into(),
            tags: vec![],
            body: "## Verifica\n\nContatta admin@corp.example su 10.0.0.12.\n\n```bash\nkubectl get pods\n```\n".into(),
            revision: "r1".into(),
            meta: json!({ "id": "RUN-K8S-001", "kind": "procedure", "title": "Check pods", "risk": "read-only" }),
        };
        let docx = build_docx(std::slice::from_ref(&doc), "Manuale", "Test", "2026-12-16", "1.7.0").unwrap();
        let mut za = zip::ZipArchive::new(Cursor::new(docx)).unwrap();
        let mut xml = String::new();
        za.by_name("word/document.xml").unwrap().read_to_string(&mut xml).unwrap();
        assert!(xml.contains("RUN-K8S-001"));
        assert!(xml.contains("kubectl get pods"));

        let req = BundleRequest {
            ids: vec!["RUN-K8S-001".into()],
            title: "Audit Pack".into(),
            profile: "audit".into(),
            format: BundleFormat::Bundle,
            sanitize: SanitizeMode::Standard,
            today: "2026-12-16".into(),
            path: "out.zip".into(),
        };
        let (zip_bytes, res) = export_bundle(&[doc], &req, "1.7.0").unwrap();
        assert_eq!(res.documents, 1);
        assert!(res.sanitization.emails >= 1 && res.sanitization.ips >= 1);
        let mut zb = zip::ZipArchive::new(Cursor::new(zip_bytes)).unwrap();
        let mut md = String::new();
        zb.by_name("document.md").unwrap().read_to_string(&mut md).unwrap();
        assert!(!md.contains("admin@corp.example"));
        assert!(!md.contains("10.0.0.12"));
        assert!(zb.by_name("document.docx").is_ok());
        assert!(zb.by_name("document.pdf").is_ok());
        assert!(zb.by_name("manifest.json").is_ok());
    }
}
