//! Deterministic diagram export (SPEC §4.13): an architecture view rendered from its saved model
//! to SVG, and to PNG through resvg with the bundled fonts, so the output does not depend on the machine.

use serde_json::Value;
use std::fmt::Write;

const W: f64 = 220.0;
const H: f64 = 100.0;
const PAD: f64 = 40.0;
const HEADER: f64 = 48.0;
const FONT: &str = "Segoe UI, Helvetica, Arial, DejaVu Sans Mono, sans-serif";
/// Kinds drawn dashed: asynchronous or out-of-band links, not request paths.
const DASHED: &[&str] = &["messaging", "streaming", "replication", "backup", "monitoring", "management", "controls", "publishes", "consumes",
    "telemetry", "logs", "restores_from", "fails_over_to"];

fn esc(s: &str) -> String {
    s.chars().fold(String::new(), |mut o, c| {
        match c {
            '&' => o.push_str("&amp;"),
            '<' => o.push_str("&lt;"),
            '>' => o.push_str("&gt;"),
            '"' => o.push_str("&quot;"),
            '\'' => o.push_str("&apos;"),
            c if c.is_control() => o.push(' '),
            c => o.push(c),
        }
        o
    })
}

/// Cuts long text with an ellipsis; the full text stays in the element's `<title>`.
fn fit(s: &str, max: usize) -> String {
    if s.chars().count() <= max { s.to_string() } else { format!("{}…", s.chars().take(max - 1).collect::<String>()) }
}

fn element_label(node: &Value) -> String {
    if let Some(c) = node["component"].as_str().and_then(crate::palette::component) {
        return c.title.clone();
    }
    match node["element_type"].as_str() {
        Some("person") => "Persona",
        Some("system") => "Sistema",
        Some("container") => "Container C4",
        _ => "Componente",
    }
    .into()
}

fn str_of<'a>(v: &'a Value, key: &str) -> &'a str {
    v[key].as_str().unwrap_or_default()
}

/// Point on the border of the box at `(x, y)` that faces `(tx, ty)`.
fn anchor(x: f64, y: f64, tx: f64, ty: f64) -> (f64, f64) {
    let (cx, cy, ox, oy) = (x + W / 2.0, y + H / 2.0, tx + W / 2.0, ty + H / 2.0);
    let (dx, dy) = (ox - cx, oy - cy);
    if dx.abs() * H >= dy.abs() * W { (if dx >= 0.0 { x + W } else { x }, cy) } else { (cx, if dy >= 0.0 { y + H } else { y }) }
}

fn groups_parent(groups: &Value, id: &str) -> Option<String> {
    groups.as_array()?.iter().find(|g| g["id"] == id)?["parent"].as_str().map(str::to_owned)
}

fn group_label(kind: &str) -> String {
    match kind {
        "cloud" => "Cloud", "region" => "Region", "zone" => "Availability Zone", "vpc" => "VPC", "subnet" => "Subnet",
        "cluster" => "Cluster", "node_group" => "Node group", "worker_node" => "Worker node", "namespace" => "Namespace",
        _ => "Confine",
    }
    .into()
}

pub fn svg(meta: &Value) -> String {
    let nodes = meta["nodes"].as_array().cloned().unwrap_or_default();
    let edges = meta["relationships"].as_array().cloned().unwrap_or_default();
    // Groups are exported expanded, outermost first, so nested boxes are drawn on top of their parents.
    let mut groups = meta["groups"].as_array().cloned().unwrap_or_default();
    let depth = |g: &Value| {
        let mut d = 0;
        let mut parent = g["parent"].as_str().map(str::to_owned);
        while let Some(p) = parent.filter(|_| d < 8) {
            d += 1;
            parent = groups_parent(&meta["groups"], &p);
        }
        d
    };
    groups.sort_by_key(|g| depth(g));
    let pos = |n: &Value| (n["position"]["x"].as_f64().unwrap_or(0.0), n["position"]["y"].as_f64().unwrap_or(0.0));
    let (mut min_x, mut min_y, mut max_x, mut max_y) = (0.0f64, 0.0f64, 640.0f64, 160.0f64);
    let size = |g: &Value| (g["width"].as_f64().unwrap_or(W), g["height"].as_f64().unwrap_or(H));
    if !nodes.is_empty() || !groups.is_empty() {
        (min_x, min_y, max_x, max_y) = (f64::MAX, f64::MAX, f64::MIN, f64::MIN);
        for n in &nodes {
            let (x, y) = pos(n);
            (min_x, min_y, max_x, max_y) = (min_x.min(x), min_y.min(y), max_x.max(x + W), max_y.max(y + H));
        }
        for g in &groups {
            let ((x, y), (w, h)) = (pos(g), size(g));
            (min_x, min_y, max_x, max_y) = (min_x.min(x), min_y.min(y), max_x.max(x + w), max_y.max(y + h));
        }
    }
    let width = (max_x - min_x + 2.0 * PAD).max(480.0);
    let height = max_y - min_y + 2.0 * PAD + HEADER;
    // Model coordinates shifted so the diagram starts at the padding.
    let at = |n: &Value| { let (x, y) = pos(n); (x - min_x + PAD, y - min_y + PAD + HEADER) };
    let mut out = String::new();
    let scenario = if meta["scenario"] == "to-be" { "TO-BE" } else { "AS-IS" };
    let _ = write!(out, r##"<svg xmlns="http://www.w3.org/2000/svg" width="{width:.0}" height="{height:.0}" viewBox="0 0 {width:.0} {height:.0}" font-family="{FONT}">
<title>{}</title>
<defs><marker id="arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#44403c"/></marker></defs>
<rect width="100%" height="100%" fill="#ffffff"/>
<text x="{PAD}" y="30" font-size="16" font-weight="700" fill="#1c1917">{}</text>
<text x="{:.0}" y="30" font-size="12" fill="#57534e" text-anchor="end">{scenario} · {} · {}</text>
"##, esc(str_of(meta, "title")), esc(&fit(str_of(meta, "title"), 60)), width - PAD, esc(str_of(meta, "id")), esc(str_of(meta, "environment")));
    for g in &groups {
        let ((x, y), (w, h)) = (at(g), size(g));
        let kind = group_label(str_of(g, "kind"));
        let _ = write!(out, r##"<g><title>{}</title><rect x="{x:.1}" y="{y:.1}" width="{w:.1}" height="{h:.1}" rx="10" fill="#0f766e" fill-opacity="0.04" stroke="#5f8f8a" stroke-width="1.5" stroke-dasharray="7 4"/>
<text x="{:.1}" y="{:.1}" font-size="12" font-weight="600" fill="#134e4a">{}</text><text x="{:.1}" y="{:.1}" font-size="10" fill="#57534e" text-anchor="end">{}</text></g>
"##, esc(&format!("{kind}: {}", str_of(g, "name"))), x + 10.0, y + 20.0, esc(&fit(str_of(g, "name"), 40)), x + w - 10.0, y + 20.0, esc(&kind.to_uppercase()));
    }
    for e in &edges {
        let (Some(s), Some(t)) = (nodes.iter().find(|n| n["id"] == e["source"]), nodes.iter().find(|n| n["id"] == e["target"])) else { continue };
        let ((sx, sy), (tx, ty)) = (at(s), at(t));
        let (x1, y1) = anchor(sx, sy, tx, ty);
        let (x2, y2) = anchor(tx, ty, sx, sy);
        let kind = str_of(e, "kind");
        let dash = if DASHED.contains(&kind) { r#" stroke-dasharray="6 4""# } else { "" };
        let mut label = str_of(e, "label").to_string();
        let proto = [str_of(e, "protocol"), str_of(e, "technology")].into_iter().find(|s| !s.is_empty()).unwrap_or_default().to_string();
        let port = e["port"].as_u64().map(|p| format!(":{p}")).unwrap_or_default();
        if !proto.is_empty() || !port.is_empty() {
            label.push_str(&format!(" [{proto}{port}]"));
        }
        match e["encrypted"].as_bool() {
            Some(true) => label.push_str(" · TLS"),
            Some(false) => label.push_str(" · non cifrato"),
            None => {}
        }
        let label = fit(&label, 40);
        let (mx, my) = ((x1 + x2) / 2.0, (y1 + y2) / 2.0);
        let lw = label.chars().count() as f64 * 6.6 + 10.0;
        let _ = write!(out, r##"<g><title>{}</title><line x1="{x1:.1}" y1="{y1:.1}" x2="{x2:.1}" y2="{y2:.1}" stroke="#44403c" stroke-width="1.5"{dash} marker-end="url(#arrow)"/>
<rect x="{:.1}" y="{:.1}" width="{lw:.1}" height="18" rx="3" fill="#ffffff" fill-opacity="0.92"/><text x="{mx:.1}" y="{:.1}" font-size="11" fill="#292524" text-anchor="middle">{}</text></g>
"##, esc(&format!("{} → {}: {}", str_of(s, "name"), str_of(t, "name"), str_of(e, "label"))), mx - lw / 2.0, my - 12.0, my + 1.0, esc(&label));
    }
    for n in &nodes {
        let (x, y) = at(n);
        let et = str_of(n, "element_type");
        let (stroke, fill, rx) = match et {
            "person" => ("#475569", "#ffffff", 28.0),
            "system" => ("#0f766e", "#f0fdfa", 8.0),
            _ => ("#0f766e", "#ffffff", 8.0),
        };
        let tech = [str_of(n, "technology")].into_iter().find(|s| !s.is_empty()).map(String::from)
            .or_else(|| n["component"].as_str().and_then(crate::palette::component).map(|c| c.technology.clone()))
            .unwrap_or_else(|| "Tecnologia non specificata".into());
        let _ = write!(out, r##"<g><title>{}</title><rect x="{x:.1}" y="{y:.1}" width="{W}" height="{H}" rx="{rx}" fill="{fill}" stroke="{stroke}" stroke-width="2"/>
<text x="{:.1}" y="{:.1}" font-size="10" fill="#78716c">{}</text>
<text x="{:.1}" y="{:.1}" font-size="13" font-weight="700" fill="#1c1917">{}</text>
<text x="{:.1}" y="{:.1}" font-size="11" fill="#57534e">{}</text></g>
"##, esc(str_of(n, "name")), x + 12.0, y + 22.0, esc(&fit(&element_label(n), 30)), x + 12.0, y + 50.0, esc(&fit(str_of(n, "name"), 26)), x + 12.0, y + 74.0, esc(&fit(&tech, 32)));
    }
    out.push_str("</svg>\n");
    out
}

/// Raster copy at 2× for documents and slides; very large views are scaled down to stay under 8192 px.
pub fn png(svg: &str) -> Result<Vec<u8>, String> {
    use resvg::{tiny_skia, usvg};
    let mut opt = usvg::Options::default();
    let db = opt.fontdb_mut();
    for font in typst_assets::fonts() {
        db.load_font_data(font.to_vec());
    }
    db.set_sans_serif_family("DejaVu Sans Mono");
    let tree = usvg::Tree::from_str(svg, &opt).map_err(|e| format!("SVG non valido: {e}"))?;
    let size = tree.size();
    let scale = (2.0f32).min(8192.0 / size.width().max(size.height()));
    let (w, h) = ((size.width() * scale).ceil() as u32, (size.height() * scale).ceil() as u32);
    let mut pixmap = tiny_skia::Pixmap::new(w.max(1), h.max(1)).ok_or("dimensioni immagine non valide")?;
    resvg::render(&tree, tiny_skia::Transform::from_scale(scale, scale), &mut pixmap.as_mut());
    pixmap.encode_png().map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn view() -> Value {
        json!({"id": "arch-x", "title": "Ordini <prod> & co", "scenario": "as-is", "environment": "prod", "nodes": [
            {"id": "api", "name": "Orders API", "element_type": "container", "component": "nodejs-api", "position": {"x": 0, "y": 0}},
            {"id": "db", "name": "Orders DB", "element_type": "container", "technology": "PostgreSQL 16", "position": {"x": 400, "y": 0}}],
            "relationships": [{"id": "r", "source": "api", "target": "db", "label": "SQL", "kind": "database", "protocol": "postgres", "port": 5432, "encrypted": true}]})
    }

    #[test]
    fn svg_is_deterministic_escaped_and_complete() {
        let a = svg(&view());
        assert_eq!(a, svg(&view()));
        assert!(a.contains("Ordini &lt;prod&gt; &amp; co"));
        assert!(!a.contains("<prod>"));
        assert!(a.contains("Node.js API") && a.contains("PostgreSQL 16"));
        assert!(a.contains("SQL [postgres:5432] · TLS"));
        assert!(a.contains(r#"width="700""#), "two 220 px boxes 400 px apart plus padding");
        // Moving the whole diagram does not change the output.
        let mut moved = view();
        for n in moved["nodes"].as_array_mut().unwrap() { n["position"]["x"] = json!(n["position"]["x"].as_f64().unwrap() + 5000.0); }
        assert_eq!(svg(&moved), a);
    }

    #[test]
    fn groups_are_drawn_expanded_behind_their_elements() {
        let mut v = view();
        v["groups"] = json!([
            {"id": "ns", "name": "orders", "kind": "namespace", "parent": "eks", "position": {"x": -20, "y": -60}, "width": 300, "height": 180, "collapsed": true},
            {"id": "eks", "name": "EKS <prod>", "kind": "cluster", "position": {"x": -40, "y": -100}, "width": 700, "height": 260}]);
        v["nodes"][0]["group"] = json!("ns");
        let a = svg(&v);
        // Outer box first, then the nested one, then the elements on top.
        let (cluster, ns, api) = (a.find("Cluster: EKS &lt;prod&gt;").unwrap(), a.find("Namespace: orders").unwrap(), a.find("Orders API").unwrap());
        assert!(cluster < ns && ns < api);
        assert!(a.contains(r#"width="780""#), "the cluster box widens the canvas: 700 + 2 × 40");
    }

    #[test]
    fn png_renders_at_twice_the_size() {
        let bytes = png(&svg(&view())).unwrap();
        assert_eq!(&bytes[..8], b"\x89PNG\r\n\x1a\n");
        let w = u32::from_be_bytes(bytes[16..20].try_into().unwrap());
        let h = u32::from_be_bytes(bytes[20..24].try_into().unwrap());
        assert_eq!((w, h), (1400, 2 * (100 + 80 + 48)));
        let empty = json!({"id": "e", "title": "Vuota", "nodes": [], "relationships": []});
        assert!(png(&svg(&empty)).is_ok());
    }
}
