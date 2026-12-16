//! Runbook export to PDF via embedded Typst (SPEC §5.2): A5 pocket, A4, A4 2-up (A5 pages side by
//! side in reading order, to print and cut) and A4 booklet (A5 pages imposed for saddle stitching).
//! Offline: fonts come from typst-assets, no package downloads.

use crate::doc::Doc;
use pulldown_cmark::{Event, Options, Parser, Tag, TagEnd};
use serde::Deserialize;
use serde_json::Value;
use std::collections::HashMap;
use std::sync::LazyLock;
use typst::diag::{FileError, FileResult};
use typst::foundations::{Bytes, Datetime, Duration};
use typst_layout::PagedDocument;
use typst::syntax::{FileId, RootedPath, Source, VirtualPath, VirtualRoot};
use typst::text::{Font, FontBook};
use typst::utils::LazyHash;
use typst::{Library, LibraryExt, World};

#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Format {
    A5,
    A4,
    Booklet,
    /// Two A5 pages per landscape A4 side in reading order (1|2, 3|4…): not a booklet.
    #[serde(rename = "a4-2up")]
    TwoUp,
    /// One Markdown file: chapters, index anchors, decision trees as numbered steps.
    Markdown,
    /// One self-contained HTML file, readable offline and printable from the browser.
    Html,
    /// One Word document (.docx, OOXML) generated in-process.
    Docx,
}

impl Format {
    pub fn extension(self) -> &'static str {
        match self {
            Format::Markdown => "md",
            Format::Html => "html",
            Format::Docx => "docx",
            _ => "pdf",
        }
    }
}

pub struct Cover<'a> {
    pub title: &'a str,
    /// Human description of the selection (filters), printed on the cover.
    pub selection: &'a str,
    pub today: &'a str,
    /// Stratum version that generated the document.
    pub version: &'a str,
}

// ---------------------------------------------------------------- Typst world

struct Fonts {
    book: LazyHash<FontBook>,
    fonts: Vec<Font>,
}

static FONTS: LazyLock<Fonts> = LazyLock::new(|| {
    let fonts: Vec<Font> = typst_assets::fonts().flat_map(|data| Font::iter(Bytes::new(data))).collect();
    Fonts { book: LazyHash::new(FontBook::from_fonts(&fonts)), fonts }
});

static LIBRARY: LazyLock<LazyHash<Library>> = LazyLock::new(|| LazyHash::new(Library::default()));

struct ExportWorld {
    main: Source,
    files: HashMap<String, Bytes>,
}

fn file_id(path: &str) -> FileId {
    RootedPath::new(VirtualRoot::Project, VirtualPath::new(path).expect("static path")).intern()
}

impl ExportWorld {
    fn new(source: String, files: HashMap<String, Bytes>) -> Self {
        Self { main: Source::new(file_id("/main.typ"), source), files }
    }
}

impl World for ExportWorld {
    fn library(&self) -> &LazyHash<Library> {
        &LIBRARY
    }
    fn book(&self) -> &LazyHash<FontBook> {
        &FONTS.book
    }
    fn main(&self) -> FileId {
        self.main.id()
    }
    fn source(&self, id: FileId) -> FileResult<Source> {
        if id == self.main.id() {
            Ok(self.main.clone())
        } else {
            Err(FileError::NotFound(id.vpath().get_without_slash().into()))
        }
    }
    fn file(&self, id: FileId) -> FileResult<Bytes> {
        self.files
            .get(id.vpath().get_without_slash())
            .cloned()
            .ok_or_else(|| FileError::NotFound(id.vpath().get_without_slash().into()))
    }
    fn font(&self, index: usize) -> Option<Font> {
        FONTS.fonts.get(index).cloned()
    }
    fn today(&self, _offset: Option<Duration>) -> Option<Datetime> {
        None // the date is passed into the source; output stays reproducible
    }
}

fn compile(source: String, files: HashMap<String, Bytes>) -> Result<(PagedDocument, Vec<u8>), String> {
    let world = ExportWorld::new(source, files);
    let doc: PagedDocument = typst::compile(&world).output.map_err(|errs| {
        let msgs: Vec<String> = errs.iter().map(|e| e.message.to_string()).collect();
        format!("composizione PDF fallita: {}", msgs.join("; "))
    })?;
    let pdf = typst_pdf::pdf(&doc, &typst_pdf::PdfOptions::default()).map_err(|errs| {
        let msgs: Vec<String> = errs.iter().map(|e| e.message.to_string()).collect();
        format!("scrittura PDF fallita: {}", msgs.join("; "))
    })?;
    Ok((doc, pdf))
}

// ------------------------------------------------------------- Typst markup

/// Escapes text for a Typst string literal.
fn lit(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 2);
    out.push('"');
    for c in s.chars() {
        match c {
            '\\' => out.push_str("\\\\"),
            '"' => out.push_str("\\\""),
            '\n' => out.push_str("\\n"),
            '\t' => out.push_str("\\t"),
            '\r' => {}
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

/// Text as Typst content: a string literal, so markup characters stay literal.
fn text(s: &str) -> String {
    format!("#{}", lit(s))
}

struct Frame {
    buf: String,
    /// List items or table cells collected by this frame.
    parts: Vec<String>,
    code: String,
    /// First number of an ordered list.
    start: Option<u64>,
}

impl Frame {
    fn new() -> Self {
        Self { buf: String::new(), parts: Vec::new(), code: String::new(), start: None }
    }
}

/// Converts the Markdown subset used by documents (CommonMark + GFM tables)
/// into Typst markup. Raw HTML and images degrade to plain text.
pub fn markdown_to_typst(md: &str) -> String {
    let mut stack = vec![Frame::new()];
    let mut table_columns = 0usize;
    let mut in_code = false;
    for event in Parser::new_ext(md, Options::ENABLE_TABLES | Options::ENABLE_STRIKETHROUGH) {
        match event {
            Event::Start(tag) => {
                let mut frame = Frame::new();
                match &tag {
                    Tag::Table(aligns) => table_columns = aligns.len(),
                    Tag::CodeBlock(_) => in_code = true,
                    Tag::List(start) => frame.start = *start,
                    _ => {}
                }
                stack.push(frame);
            }
            Event::End(end) => {
                let f = stack.pop().expect("balanced events");
                let parent = stack.last_mut().expect("root frame");
                let content = format!("[{}]", f.buf);
                match end {
                    TagEnd::Paragraph => parent.buf.push_str(&format!("{}\n\n", f.buf)),
                    TagEnd::Heading(level) => {
                        parent.buf.push_str(&format!("#heading(level: {}, outlined: false){content}\n", (level as u8).max(2)))
                    }
                    TagEnd::BlockQuote(_) => parent.buf.push_str(&format!("#quote(block: true){content}\n")),
                    TagEnd::CodeBlock => {
                        in_code = false;
                        parent.buf.push_str(&format!(
                        "#raw(block: true, {})\n",
                        lit(f.code.trim_end_matches('\n'))
                    ))
                    }
                    TagEnd::List(ordered) => {
                        let items = f.parts.join(", ");
                        if ordered {
                            let start = f.start.unwrap_or(1);
                            parent.buf.push_str(&format!("#enum(start: {start}, {items})\n"));
                        } else {
                            parent.buf.push_str(&format!("#list({items})\n"));
                        }
                    }
                    TagEnd::Item => parent.parts.push(format!("[{}]", f.buf.trim_end())),
                    TagEnd::TableCell => parent.parts.push(content),
                    TagEnd::TableHead => parent.parts.extend(f.parts.into_iter().map(|c| format!("[#strong{c}]"))),
                    TagEnd::TableRow => parent.parts.extend(f.parts),
                    TagEnd::Table => parent.buf.push_str(&format!(
                        "#table(columns: {table_columns}, stroke: 0.4pt + luma(180), inset: 4pt, {})\n",
                        f.parts.join(", ")
                    )),
                    TagEnd::Emphasis => parent.buf.push_str(&format!("#emph{content}")),
                    TagEnd::Strong => parent.buf.push_str(&format!("#strong{content}")),
                    TagEnd::Strikethrough => parent.buf.push_str(&format!("#strike{content}")),
                    TagEnd::Link => parent.buf.push_str(&f.buf), // URLs are printed in Fonti
                    _ => parent.buf.push_str(&f.buf),
                }
            }
            Event::Text(t) => {
                let top = stack.last_mut().expect("frame");
                if in_code {
                    top.code.push_str(&t);
                } else {
                    top.buf.push_str(&text(&t));
                }
            }
            Event::Code(c) => stack.last_mut().unwrap().buf.push_str(&format!("#raw({})", lit(&c))),
            Event::SoftBreak => stack.last_mut().unwrap().buf.push_str("#\" \""),
            Event::HardBreak => stack.last_mut().unwrap().buf.push_str("#linebreak()"),
            Event::Rule => stack.last_mut().unwrap().buf.push_str("#line(length: 100%)\n"),
            Event::Html(h) | Event::InlineHtml(h) => stack.last_mut().unwrap().buf.push_str(&text(&h)),
            _ => {}
        }
    }
    stack.pop().map(|f| f.buf).unwrap_or_default()
}

// ------------------------------------------------------------ the documents

const STYLE: &str = r##"
#set text(font: "Libertinus Serif", size: 9.5pt, lang: "it")
#set par(leading: 0.62em, spacing: 0.9em)
#show raw: set text(font: "DejaVu Sans Mono", size: 7.6pt)
#show raw.where(block: true): it => block(fill: luma(242), inset: (x: 6pt, y: 5pt), radius: 2pt, width: 100%, breakable: false, it)
#show heading: set text(weight: "semibold")
#show heading.where(level: 1): it => { pagebreak(weak: true); block(below: 0.8em, text(size: 13pt, it.body)) }
#show heading.where(level: 2): set text(size: 10.5pt)
#show heading.where(level: 3): set text(size: 9.5pt)
#let badge(label, fill) = box(fill: fill, inset: (x: 4pt, y: 2pt), radius: 2pt, text(size: 7pt, weight: "bold", fill: white, label))
#let meta(..rows) = table(columns: (auto, 1fr), stroke: none, inset: (x: 0pt, y: 2.5pt), column-gutter: 8pt, ..rows.pos().map(r => (text(size: 7.5pt, weight: "bold", upper(r.at(0))), r.at(1))).flatten())
"##;

fn risk_badge(risk: &str) -> String {
    let (label, color) = match risk {
        "read-only" => ("RO · sola lettura", "rgb(\"#047857\")"),
        "write" => ("RW · scrittura", "rgb(\"#b45309\")"),
        "destructive" => ("DISTRUTTIVA", "rgb(\"#b91c1c\")"),
        other => (other, "luma(90)"),
    };
    format!("#badge({}, {color})", lit(label))
}

fn validation_badge(v: &str) -> String {
    let label = match v {
        "draft" => "BOZZA",
        "doc-verified" => "VERIFICATA SU DOC",
        "lab-tested" => "TESTATA IN LAB",
        "prod-verified" => "VERIFICATA IN PROD",
        other => other,
    };
    format!("#badge({}, luma(90))", lit(label))
}

fn strings(v: &Value) -> Vec<String> {
    v.as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default()
}

fn procedure_typst(d: &Doc) -> String {
    let m = &d.meta;
    let s = |k: &str| m[k].as_str().unwrap_or_default().to_string();
    let mut out = format!("#heading(level: 1){}\n", format_args!("[{}]", text(&format!("{} · {}", d.id, d.title))));
    out.push_str(&format!(
        "#text(size: 7.5pt, fill: luma(90), {})\\\n{} #h(2pt) {} #h(2pt) #badge({}, luma(140))\n\n",
        lit(&s("domain")),
        risk_badge(&s("risk")),
        validation_badge(&s("validation")),
        lit(&s("category")),
    ));
    let mut rows = vec![("Ambienti".to_string(), text(&strings(&m["environments"]).join(", ")))];
    for (key, label) in [("runbook_type", "Tipologia"), ("approval", "Approvazione"), ("owner", "Owner"), ("last_reviewed", "Revisione"), ("last_tested", "Ultimo test")] {
        if !s(key).is_empty() {
            rows.push((label.into(), text(&s(key))));
        }
    }
    let versions = strings(&m["versions"]);
    if !versions.is_empty() {
        rows.push(("Versioni supportate".into(), text(&versions.join("; "))));
    }
    let permissions = strings(&m["permissions"]);
    if !permissions.is_empty() {
        let items: Vec<String> = permissions.iter().map(|p| format!("[{}]", text(p))).collect();
        rows.push(("Permessi".into(), format!("#list({})", items.join(", "))));
    }
    let prereq = strings(&m["prerequisites"]);
    if !prereq.is_empty() {
        let items: Vec<String> = prereq.iter().map(|p| format!("[{}]", text(p))).collect();
        rows.push(("Prerequisiti".into(), format!("#list({})", items.join(", "))));
    }
    if !s("rollback").is_empty() {
        rows.push(("Rollback".into(), text(&s("rollback"))));
    }
    let mut version = s("version");
    if !version.is_empty() {
        if let Some(date) = m["history"].as_array().and_then(|h| h.last()).and_then(|h| h["date"].as_str()) {
            version = format!("{version} · {date}");
        }
        rows.push(("Versione".into(), text(&version)));
    }
    if !s("verified_at").is_empty() {
        rows.push(("Verificata".into(), text(&s("verified_at"))));
    }
    let rows: Vec<String> = rows.iter().map(|(k, v)| format!("({}, [{v}])", lit(k))).collect();
    out.push_str(&format!("#meta({})\n#v(4pt)\n", rows.join(", ")));
    out.push_str(&markdown_to_typst(&d.body));
    if let Some(tree) = m.get("decision_tree") {
        out.push_str(&markdown_to_typst(&crate::runbook::tree_markdown(tree)));
    }

    if let Some(sources) = m["sources"].as_array().filter(|a| !a.is_empty()) {
        let items: Vec<String> = sources
            .iter()
            .map(|src| {
                let title = src["title"].as_str().unwrap_or_default();
                match src["url"].as_str() {
                    Some(url) => format!("[{} #text(fill: luma(90), {})]", text(&format!("{title} — ")), lit(url)),
                    None => format!("[{}]", text(title)),
                }
            })
            .collect();
        out.push_str(&format!(
            "#block(above: 1.2em, text(size: 7.5pt)[#strong[Fonti] #list({})])\n",
            items.join(", ")
        ));
    }
    out
}

pub fn pocket_source(procs: &[Doc], cover: &Cover, paper: &str) -> String {
    let mut out = String::new();
    out.push_str(&format!("#set document(title: {})\n", lit(cover.title)));
    out.push_str(&format!(
        "#set page(paper: \"{paper}\", margin: (x: 13mm, top: 14mm, bottom: 16mm), numbering: \"1\", number-align: center)\n"
    ));
    out.push_str(STYLE);
    out.push_str(&format!(
        "#page(numbering: none)[#v(30%)\n#text(size: 20pt, weight: \"semibold\")[{}]\n\n#text(size: 10pt)[{}]\n\n#v(1fr)\n#text(size: 8pt, fill: luma(90))[{} \\ {} \\ Generato da Stratum Studio {}]]\n",
        text(cover.title),
        text(&format!("{} procedure", procs.len())),
        text(cover.selection),
        text(cover.today),
        text(cover.version),
    ));
    out.push_str("#outline(title: [Indice], depth: 1)\n");
    for p in procs {
        out.push_str(&procedure_typst(p));
    }
    out
}

/// Saddle-stitch order: for each A4 side, the 1-based A5 pages on the left and
/// right, `None` for blank padding. Sides alternate front/back of each sheet.
pub fn booklet_slots(pages: usize) -> Vec<(Option<usize>, Option<usize>)> {
    let n = pages.div_ceil(4).max(1) * 4;
    let real = |p: usize| (p <= pages).then_some(p);
    (0..n / 4)
        .flat_map(|s| [(real(n - 2 * s), real(2 * s + 1)), (real(2 * s + 2), real(n - 2 * s - 1))])
        .collect()
}

/// Reading-order 2-up: pages 1|2, 3|4…; an odd last page leaves the right half blank.
pub fn two_up_slots(pages: usize) -> Vec<(Option<usize>, Option<usize>)> {
    (0..pages.div_ceil(2).max(1)).map(|s| (Some(2 * s + 1).filter(|p| *p <= pages), Some(2 * s + 2).filter(|p| *p <= pages))).collect()
}

fn imposed_source(slots: Vec<(Option<usize>, Option<usize>)>) -> String {
    let half = |p: Option<usize>| match p {
        Some(p) => format!("image(\"a5.pdf\", page: {p}, width: 148.5mm, height: 210mm)"),
        None => "[]".into(),
    };
    let sides: Vec<String> = slots
        .into_iter()
        .map(|(l, r)| format!("grid(columns: (148.5mm, 148.5mm), {}, {})", half(l), half(r)))
        .collect();
    format!(
        "#set page(paper: \"a4\", flipped: true, margin: 0pt)\n#{{\n{}\n}}\n",
        sides.join("\npagebreak()\n")
    )
}

pub fn export(procs: &[Doc], format: Format, cover: &Cover) -> Result<Vec<u8>, String> {
    if procs.is_empty() {
        return Err("nessuna procedura da esportare".into());
    }
    match format {
        Format::Markdown => return Ok(crate::runbook::markdown(procs, cover).into_bytes()),
        Format::Html => return Ok(crate::runbook::html(procs, cover).into_bytes()),
        Format::Docx => return crate::bundle::build_docx(procs, cover.title, cover.selection, cover.today, cover.version),
        _ => {}
    }
    let paper = if format == Format::A4 { "a4" } else { "a5" };
    let (doc, pdf) = compile(pocket_source(procs, cover, paper), HashMap::new())?;
    let pages = doc.pages().len();
    let slots = match format {
        Format::A5 | Format::A4 | Format::Markdown | Format::Html | Format::Docx => return Ok(pdf),
        Format::Booklet => booklet_slots(pages),
        Format::TwoUp => two_up_slots(pages),
    };
    let files = HashMap::from([("a5.pdf".to_string(), Bytes::new(pdf))]);
    compile(imposed_source(slots), files).map(|(_, pdf)| pdf)
}

/// Generic A4 PDF from Markdown content, used by the Export Builder and Document Bundle.
pub fn generic_pdf(title: &str, subtitle: &str, today: &str, version: &str, markdown: &str) -> Result<Vec<u8>, String> {
    let mut out = String::new();
    out.push_str(&format!("#set document(title: {})\n", lit(title)));
    out.push_str("#set page(paper: \"a4\", margin: (x: 18mm, top: 18mm, bottom: 18mm), numbering: \"1\", number-align: center)\n");
    out.push_str(STYLE);
    out.push_str(&format!(
        "#page(numbering: none)[#v(28%)\n#text(size: 22pt, weight: \"semibold\")[{}]\n\n#text(size: 11pt)[{}]\n\n#v(1fr)\n#text(size: 8.5pt, fill: luma(90))[{} \\ Generato da Stratum Studio {}]]\n",
        text(title),
        text(subtitle),
        text(today),
        text(version),
    ));
    out.push_str(&markdown_to_typst(markdown));
    let (_, pdf) = compile(out, HashMap::new())?;
    Ok(pdf)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::doc::parse;

    #[test]
    fn booklet_order_for_8_and_padding() {
        assert_eq!(
            booklet_slots(8),
            vec![(Some(8), Some(1)), (Some(2), Some(7)), (Some(6), Some(3)), (Some(4), Some(5))]
        );
        // 5 pages pad to 8: pages 6–8 blank.
        assert_eq!(booklet_slots(5)[0], (None, Some(1)));
        assert_eq!(booklet_slots(5).len(), 4);
        // Every real page appears exactly once.
        let mut seen: Vec<usize> = booklet_slots(13).into_iter().flat_map(|(l, r)| [l, r]).flatten().collect();
        seen.sort();
        assert_eq!(seen, (1..=13).collect::<Vec<_>>());
    }

    #[test]
    fn two_up_is_reading_order_not_booklet() {
        assert_eq!(two_up_slots(4), vec![(Some(1), Some(2)), (Some(3), Some(4))]);
        assert_eq!(two_up_slots(5), vec![(Some(1), Some(2)), (Some(3), Some(4)), (Some(5), None)]);
        assert_ne!(two_up_slots(8), booklet_slots(8));
    }

    #[test]
    fn imposed_pdfs_have_the_expected_sheets_and_size() {
        let ws = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../content/starter/runbook");
        let docs: Vec<Doc> = ["RUN-K8S-023.md", "RUN-K8S-024.md"].iter().map(|f| parse(f, &std::fs::read_to_string(ws.join(f)).unwrap()).unwrap()).collect();
        let cover = Cover { title: "T", selection: "S", today: "2026-12-15", version: "1.3.0" };
        let (a5, pdf) = compile(pocket_source(&docs, &cover, "a5"), HashMap::new()).unwrap();
        let pages = a5.pages().len();
        assert!(pages >= 3, "{pages}");
        let files = || HashMap::from([("a5.pdf".to_string(), Bytes::new(pdf.clone()))]);
        for (slots, sheets) in [(two_up_slots(pages), pages.div_ceil(2)), (booklet_slots(pages), pages.div_ceil(4) * 2)] {
            let (doc, _) = compile(imposed_source(slots), files()).unwrap();
            assert_eq!(doc.pages().len(), sheets);
            let size = doc.pages()[0].frame.size();
            // Landscape A4: 297 × 210 mm.
            assert!((size.x.to_mm() - 297.0).abs() < 0.5 && (size.y.to_mm() - 210.0).abs() < 0.5, "{size:?}");
        }
    }

    #[test]
    fn markdown_escapes_typst_syntax() {
        let t = markdown_to_typst("Costo $5 #tag *ok* `a\"b`\n\n- uno\n- due\n\n3. tre\n");
        assert!(t.contains("#enum(start: 3,"), "{t}");
        assert!(t.contains(r##"#"Costo $5 #tag ""##), "{t}");
        assert!(t.contains("#emph["));
        assert!(t.contains(r#"#raw("a\"b")"#));
        assert!(t.contains("#list("));
    }

    #[test]
    fn exports_all_formats() {
        let ws = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../content/starter/runbook/RUN-K8S-023.md");
        let d = parse("runbook/RUN-K8S-023.md", &std::fs::read_to_string(ws).unwrap()).unwrap();
        let tricky = parse(
            "x.md",
            "---\nid: RUN-X-001\nkind: procedure\ntitle: \"Caratteri #$*_[]<>@ \\\\ \\\"\"\ndomain: x\ncategory: triage\nrisk: destructive\nrollback: \"#nope\"\nenvironments: [lab]\nvalidation: draft\n---\n\n| a | b |\n|---|---|\n| `x` | **y** |\n\n> nota\n\n1. uno\n   - annidato\n2. due\n\n```bash\necho \"$HOME\" \\\n```\n",
        )
        .unwrap();
        let cover = Cover { title: "Pocket Runbook", selection: "Tutte le procedure", today: "2026-12-14", version: "1.3.0" };
        for format in [Format::A5, Format::A4, Format::Booklet, Format::TwoUp] {
            let pdf = export(&[d.clone(), tricky.clone()], format, &cover).unwrap_or_else(|e| panic!("{format:?}: {e}"));
            assert!(pdf.starts_with(b"%PDF"), "{format:?}");
        }
    }
}

/// Writes sample PDFs for visual inspection:
/// `STRATUM_EXPORT_DIR=<dir> cargo test --lib write_samples -- --ignored`
#[cfg(test)]
#[test]
#[ignore]
fn write_samples() {
    let dir = std::path::PathBuf::from(std::env::var("STRATUM_EXPORT_DIR").expect("STRATUM_EXPORT_DIR"));
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("..");
    let mut docs = vec![crate::doc::parse("r.md", &std::fs::read_to_string(root.join("content/starter/runbook/RUN-K8S-023.md")).unwrap()).unwrap()];
    let tmp = tempfile::tempdir().unwrap();
    crate::import::import_documents(tmp.path(), &root.join("examples/procedures.sample.yaml"), "procedure", &Default::default()).unwrap();
    for f in std::fs::read_dir(tmp.path().join("runbook")).unwrap() {
        let p = f.unwrap().path();
        docs.push(crate::doc::parse("r.md", &std::fs::read_to_string(p).unwrap()).unwrap());
    }
    let cover = Cover { title: "Production Engineering Pocket Runbook", selection: "Dominio: kubernetes", today: "2026-12-14", version: "1.3.0" };
    for (name, f) in [("a5", Format::A5), ("a4", Format::A4), ("booklet", Format::Booklet), ("a4-2up", Format::TwoUp)] {
        std::fs::write(dir.join(format!("{name}.pdf")), export(&docs, f, &cover).unwrap()).unwrap();
    }
}
