//! Helm charts: structural lint and local rendering, in-process.
//!
//! Templates run on a Go `text/template` engine with Helm's function set and bounded
//! resources. No `helm` binary, no cluster: `lookup` returns an empty map, as in
//! `helm template`. The rendered manifests go through the Kubernetes lint.

use crate::infra::{Lint, Rendered};
use crate::k8s;
use gtmpl_ng::{helm_functions::HELM_FUNCTIONS, Context, Func, FuncError, Limits, Template, Value};
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::time::Duration;

/// Kubernetes version the render pretends to target (`.Capabilities.KubeVersion`).
const KUBE_VERSION: (u64, u64) = (1, 33);
const RELEASE_NAME: &str = "release-name";

thread_local! {
    /// Every template source of the chart being rendered, for `include` and `tpl`.
    static SOURCES: RefCell<Vec<String>> = const { RefCell::new(Vec::new()) };
    static DEPTH: Cell<usize> = const { Cell::new(0) };
}

fn text(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Nil | Value::NoValue => String::new(),
        other => other.to_string(),
    }
}

fn generic(msg: impl Into<String>) -> FuncError {
    FuncError::Generic(msg.into())
}

fn json_to_value(v: serde_json::Value) -> Value {
    match v {
        // Maps, not structs: a missing key yields no value instead of an error, as in Helm.
        serde_json::Value::Object(o) => Value::Map(o.into_iter().map(|(k, v)| (k, json_to_value(v))).collect()),
        serde_json::Value::Array(a) => Value::Array(a.into_iter().map(json_to_value).collect()),
        serde_json::Value::Null => Value::Nil,
        serde_json::Value::Bool(b) => Value::Bool(b),
        serde_json::Value::String(s) => Value::String(s),
        serde_json::Value::Number(n) => n.as_i64().map(|i| Value::Number(i.into())).or_else(|| n.as_f64().map(|f| Value::Number(f.into()))).unwrap_or(Value::Nil),
    }
}

fn engine() -> Template {
    let mut t = Template::with_limits(Limits::default().with_deadline(Duration::from_secs(3)).with_output_bytes(8 * 1024 * 1024));
    t.add_funcs(HELM_FUNCTIONS);
    t.add_funcs(&[
        ("include", include as Func),
        ("tpl", tpl as Func),
        ("nindent", nindent as Func),
        ("join", join as Func),
        ("splitList", split_list as Func),
        ("sortAlpha", sort_alpha as Func),
        ("lookup", lookup as Func),
        ("semverCompare", semver_compare as Func),
    ]);
    t
}

/// Renders `main` with every chart source loaded for its `define`s.
fn render_with_sources(main: &str, data: Value) -> Result<String, String> {
    let depth = DEPTH.get();
    if depth >= 30 {
        return Err("include/tpl annidati oltre 30 livelli".into());
    }
    DEPTH.set(depth + 1);
    let result = (|| {
        let mut t = engine();
        for src in SOURCES.with(|s| s.borrow().clone()) {
            t.parse(src).map_err(|e| e.to_string())?;
        }
        t.parse(main.to_string()).map_err(|e| e.to_string())?;
        t.render(&Context::from(data)).map_err(|e| e.to_string())
    })();
    DEPTH.set(depth);
    result
}

fn include(args: &[Value]) -> Result<Value, FuncError> {
    let [name, data] = args else { return Err(FuncError::ExactlyXArgs("include".into(), 2)) };
    let main = format!("{{{{- template {:?} . -}}}}", text(name));
    render_with_sources(&main, data.clone()).map(Value::String).map_err(|e| generic(format!("include {}: {e}", text(name))))
}

fn tpl(args: &[Value]) -> Result<Value, FuncError> {
    let [template, data] = args else { return Err(FuncError::ExactlyXArgs("tpl".into(), 2)) };
    render_with_sources(&text(template), data.clone()).map(Value::String).map_err(|e| generic(format!("tpl: {e}")))
}

fn nindent(args: &[Value]) -> Result<Value, FuncError> {
    let [n, s] = args else { return Err(FuncError::ExactlyXArgs("nindent".into(), 2)) };
    let n: usize = text(n).parse().map_err(|_| generic("nindent: il primo argomento deve essere un numero"))?;
    let pad = " ".repeat(n.min(1000));
    Ok(Value::String(format!("\n{}", text(s).split('\n').map(|l| format!("{pad}{l}")).collect::<Vec<_>>().join("\n"))))
}

fn join(args: &[Value]) -> Result<Value, FuncError> {
    let [sep, list] = args else { return Err(FuncError::ExactlyXArgs("join".into(), 2)) };
    let items = match list {
        Value::Array(a) => a.iter().map(text).collect::<Vec<_>>(),
        other => vec![text(other)],
    };
    Ok(Value::String(items.join(&text(sep))))
}

fn split_list(args: &[Value]) -> Result<Value, FuncError> {
    let [sep, s] = args else { return Err(FuncError::ExactlyXArgs("splitList".into(), 2)) };
    Ok(Value::Array(text(s).split(text(sep).as_str()).map(|p| Value::String(p.into())).collect()))
}

fn sort_alpha(args: &[Value]) -> Result<Value, FuncError> {
    let [Value::Array(list)] = args else { return Err(generic("sortAlpha richiede una lista")) };
    let mut items: Vec<String> = list.iter().map(text).collect();
    items.sort();
    Ok(Value::Array(items.into_iter().map(Value::String).collect()))
}

/// Offline: like `helm template`, no object is ever found.
fn lookup(args: &[Value]) -> Result<Value, FuncError> {
    if args.len() != 4 {
        return Err(FuncError::ExactlyXArgs("lookup".into(), 4));
    }
    Ok(Value::Map(HashMap::new()))
}

fn version(v: &str) -> Option<(u64, u64, u64)> {
    let core = v.trim().trim_start_matches('v').split(['-', '+']).next()?;
    let mut parts = core.split('.').map(|p| p.parse::<u64>().ok());
    let major = parts.next()??;
    Some((major, parts.next().flatten().unwrap_or(0), parts.next().flatten().unwrap_or(0)))
}

/// Subset of Masterminds/semver constraints: `>=`, `>`, `<=`, `<`, `=`, `!=`, `~`, `^`,
/// joined by `,` or spaces (and) and `||` (or).
pub fn semver_matches(constraint: &str, v: &str) -> Option<bool> {
    let v = version(v)?;
    let mut any = false;
    for alt in constraint.split("||") {
        let mut all = true;
        for term in alt.split([',', ' ']).filter(|t| !t.is_empty()) {
            let (op, rest) = ["<=", ">=", "!=", "<", ">", "=", "~", "^"].iter().find_map(|op| term.strip_prefix(op).map(|r| (*op, r))).unwrap_or(("=", term));
            let c = version(rest)?;
            all &= match op {
                ">=" => v >= c,
                ">" => v > c,
                "<=" => v <= c,
                "<" => v < c,
                "!=" => v != c,
                "~" => v >= c && v < (c.0, c.1 + 1, 0),
                "^" => v >= c && v < (c.0 + 1, 0, 0),
                _ => v == c,
            };
        }
        any |= all;
    }
    Some(any)
}

fn semver_compare(args: &[Value]) -> Result<Value, FuncError> {
    let [constraint, v] = args else { return Err(FuncError::ExactlyXArgs("semverCompare".into(), 2)) };
    semver_matches(&text(constraint), &text(v)).map(Value::Bool).ok_or_else(|| generic("semverCompare: versione o vincolo non validi"))
}

/// `.Chart` as Helm exposes it: `name` becomes `Name`, `apiVersion` becomes `APIVersion`.
fn chart_object(chart: &serde_json::Value) -> serde_json::Value {
    let mut out = serde_json::Map::new();
    for (k, v) in chart.as_object().into_iter().flatten() {
        let key = if k == "apiVersion" { "APIVersion".to_string() } else { k[..1].to_uppercase() + &k[1..] };
        out.insert(key, v.clone());
    }
    serde_json::Value::Object(out)
}

/// Line of a template error such as `template: :13:53:45:...`.
fn error_line(message: &str) -> usize {
    message
        .split("template: ")
        .nth(1)
        .and_then(|rest| rest.split(':').skip(1).find_map(|p| p.trim().parse::<usize>().ok()))
        .unwrap_or(1)
}

fn line_of(text: &str, needle: &str) -> usize {
    text.lines().position(|l| l.trim_start().starts_with(needle)).map_or(1, |i| i + 1)
}

/// Lint and render of the chart in `unit` (`files` holds every file of the chart).
pub fn analyze(unit: &str, files: &[(String, String)]) -> (Vec<Lint>, Vec<Rendered>) {
    let mut out = vec![];
    let get = |name: &str| files.iter().find(|(p, _)| p == &format!("{unit}/{name}")).map(|(_, t)| t.as_str());
    let chart_path = format!("{unit}/Chart.yaml");
    let Some(chart_text) = get("Chart.yaml") else {
        return (vec![Lint::new(&chart_path, 1, "error", "chart", "Chart.yaml mancante")], vec![]);
    };
    let chart: serde_json::Value = match serde_norway::from_str(chart_text) {
        Ok(v @ serde_json::Value::Object(_)) => v,
        Ok(_) => return (vec![Lint::new(&chart_path, 1, "error", "chart", "Chart.yaml deve essere una mappa")], vec![]),
        Err(e) => return (vec![Lint::new(&chart_path, e.location().map_or(1, |l| l.line()), "error", "yaml", format!("YAML non valido: {e}"))], vec![]),
    };
    let name = chart["name"].as_str().unwrap_or("");
    match chart["apiVersion"].as_str() {
        Some("v2") => {}
        Some("v1") => out.push(Lint::new(&chart_path, line_of(chart_text, "apiVersion"), "info", "chart-api", "apiVersion v1 (Helm 2): preferire v2")),
        _ => out.push(Lint::new(&chart_path, line_of(chart_text, "apiVersion"), "error", "chart-api", "apiVersion deve essere v2")),
    }
    if name.is_empty() {
        out.push(Lint::new(&chart_path, 1, "error", "chart-name", "name obbligatorio"));
    } else if unit.rsplit('/').next() != Some(name) {
        out.push(Lint::new(&chart_path, line_of(chart_text, "name"), "info", "chart-name", format!("il nome {name} differisce dalla cartella del chart")));
    }
    if !chart["version"].as_str().is_some_and(|v| v.split(['-', '+']).next().and_then(crate::edit::parse_semver).is_some()) {
        out.push(Lint::new(&chart_path, line_of(chart_text, "version"), "error", "chart-version", "version deve essere semver (es. 0.1.0)"));
    }
    if chart["appVersion"].is_null() {
        out.push(Lint::new(&chart_path, 1, "info", "chart-app-version", "appVersion non dichiarata"));
    }
    if let Some(range) = chart["kubeVersion"].as_str() {
        let target = format!("{}.{}.0", KUBE_VERSION.0, KUBE_VERSION.1);
        if semver_matches(range, &target) == Some(false) {
            out.push(Lint::new(&chart_path, line_of(chart_text, "kubeVersion"), "warning", "chart-kube-version", format!("kubeVersion {range} esclude Kubernetes {target} usato per il render")));
        }
    }
    let values_path = format!("{unit}/values.yaml");
    let values: serde_json::Value = match get("values.yaml").map(serde_norway::from_str::<serde_json::Value>) {
        None | Some(Ok(serde_json::Value::Null)) => serde_json::json!({}),
        Some(Ok(v @ serde_json::Value::Object(_))) => v,
        Some(Ok(_)) => {
            out.push(Lint::new(&values_path, 1, "error", "values", "values.yaml deve essere una mappa"));
            return (out, vec![]);
        }
        Some(Err(e)) => {
            out.push(Lint::new(&values_path, e.location().map_or(1, |l| l.line()), "error", "yaml", format!("YAML non valido: {e}")));
            return (out, vec![]);
        }
    };
    if chart["type"] == "library" {
        return (out, vec![]);
    }
    let templates_dir = format!("{unit}/templates/");
    let templates: Vec<&(String, String)> = files.iter().filter(|(p, _)| p.starts_with(&templates_dir)).collect();
    if templates.is_empty() {
        out.push(Lint::new(&chart_path, 1, "warning", "chart-templates", "nessun template in templates/"));
    }
    let (major, minor) = KUBE_VERSION;
    let chart_name = if name.is_empty() { "chart" } else { name };
    let base = serde_json::json!({
        "Values": values,
        "Release": {"Name": RELEASE_NAME, "Namespace": "default", "Service": "Helm", "IsInstall": true, "IsUpgrade": false, "Revision": 1},
        "Chart": chart_object(&chart),
        "Capabilities": {"KubeVersion": {"Version": format!("v{major}.{minor}.0"), "GitVersion": format!("v{major}.{minor}.0"), "Major": major.to_string(), "Minor": minor.to_string()}, "HelmVersion": {"Version": "v3"}},
        "Files": {},
    });
    SOURCES.with(|s| *s.borrow_mut() = templates.iter().map(|(_, t)| t.clone()).collect());
    let mut rendered = vec![];
    let mut manifests = vec![];
    for (path, source) in &templates {
        let file = path.rsplit('/').next().unwrap_or(path);
        let ext = file.rsplit_once('.').map(|(_, e)| e).unwrap_or("");
        if file.starts_with('_') || !["yaml", "yml", "txt"].contains(&ext) {
            continue;
        }
        let relative = path.strip_prefix(&format!("{unit}/")).unwrap_or(path);
        let mut data = base.clone();
        data["Template"] = serde_json::json!({"Name": format!("{chart_name}/{relative}"), "BasePath": format!("{chart_name}/templates")});
        match render_with_sources(source, json_to_value(data)) {
            Err(e) => out.push(Lint::new(path, error_line(&e), "error", "render", format!("render fallito: {e}"))),
            Ok(text) if text.trim().is_empty() => {}
            Ok(text) => {
                if ext != "txt" {
                    let (docs, errors) = k8s::parse_docs(path, &text);
                    out.extend(errors.into_iter().map(|mut l| {
                        l.rendered = true;
                        l
                    }));
                    manifests.extend(docs);
                }
                for (i, line) in source.lines().enumerate() {
                    let t = line.trim_start();
                    if t.starts_with("namespace:") && !t.contains("{{") {
                        out.push(Lint::new(path, i + 1, "info", "hardcoded-namespace", "namespace fisso nel template: di solito si usa .Release.Namespace"));
                    }
                }
                rendered.push(Rendered { template: path.clone(), text });
            }
        }
    }
    SOURCES.with(|s| s.borrow_mut().clear());
    out.extend(k8s::lint_manifests(&manifests).into_iter().map(|mut l| {
        l.rendered = true;
        l
    }));
    (out, rendered)
}

#[cfg(test)]
mod tests {
    use super::*;

    const HELPERS: &str = "{{- define \"api.fullname\" -}}{{ .Release.Name }}-{{ .Chart.Name | trunc 63 | trimSuffix \"-\" }}{{- end -}}\n{{- define \"api.labels\" -}}\napp.kubernetes.io/name: {{ .Chart.Name }}\napp.kubernetes.io/instance: {{ .Release.Name }}\n{{- end -}}\n";
    const DEPLOYMENT: &str = "apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ include \"api.fullname\" . }}
  labels:
    {{- include \"api.labels\" . | nindent 4 }}
spec:
  replicas: {{ .Values.replicaCount }}
  selector:
    matchLabels:
      {{- include \"api.labels\" . | nindent 6 }}
  template:
    metadata:
      labels:
        {{- include \"api.labels\" . | nindent 8 }}
    spec:
      securityContext: {runAsNonRoot: true}
      containers:
        - name: api
          image: \"{{ .Values.image.repository }}:{{ .Values.image.tag | default .Chart.AppVersion }}\"
          {{- with .Values.resources }}
          resources:
            {{- toYaml . | nindent 12 }}
          {{- end }}
          readinessProbe: {httpGet: {path: /ready, port: 8080}}
          livenessProbe: {httpGet: {path: /live, port: 8080}}
          securityContext: {allowPrivilegeEscalation: false}
          env:
            - name: HOSTS
              value: {{ join \",\" .Values.hosts | quote }}
            - name: MODERN
              value: {{ semverCompare \">=1.30-0\" .Capabilities.KubeVersion.Version | quote }}
";

    fn chart(values: &str) -> Vec<(String, String)> {
        vec![
            ("infrastructure/helm/api/Chart.yaml".into(), "apiVersion: v2\nname: api\nversion: 0.1.0\nappVersion: \"1.4.2\"\n".into()),
            ("infrastructure/helm/api/values.yaml".into(), values.into()),
            ("infrastructure/helm/api/templates/_helpers.tpl".into(), HELPERS.into()),
            ("infrastructure/helm/api/templates/deployment.yaml".into(), DEPLOYMENT.into()),
        ]
    }

    const VALUES: &str = "replicaCount: 2\nimage:\n  repository: ghcr.io/acme/api\nresources:\n  requests: {cpu: 100m, memory: 128Mi}\n  limits: {memory: 256Mi}\nhosts: [a, b]\n";

    #[test]
    fn renders_helm_templates_locally() {
        let (findings, rendered) = analyze("infrastructure/helm/api", &chart(VALUES));
        assert!(findings.is_empty(), "{findings:#?}");
        let out = &rendered[0].text;
        assert!(out.contains("name: release-name-api"), "{out}");
        assert!(out.contains("image: \"ghcr.io/acme/api:1.4.2\""), "{out}");
        assert!(out.contains("      app.kubernetes.io/name: api"), "{out}");
        assert!(out.contains("memory: 256Mi") && out.contains("value: \"a,b\"") && out.contains("value: \"true\""), "{out}");
    }

    #[test]
    fn lint_runs_on_rendered_output() {
        let (findings, _) = analyze("infrastructure/helm/api", &chart("replicaCount: 1\nimage:\n  repository: ghcr.io/acme/api\n  tag: latest\nhosts: []\n"));
        let rules: Vec<_> = findings.iter().map(|f| (f.rule.as_str(), f.rendered)).collect();
        assert!(rules.contains(&("image-tag", true)) && rules.contains(&("memory-limit", true)) && rules.contains(&("single-replica", true)), "{rules:?}");
    }

    #[test]
    fn errors_point_at_files_and_lines() {
        let mut files = chart(VALUES);
        files[3].1 = DEPLOYMENT.replace("{{ .Values.replicaCount }}", "{{ required \"replicaCount richiesto\" .Values.missing }}");
        let (findings, _) = analyze("infrastructure/helm/api", &files);
        let render = findings.iter().find(|f| f.rule == "render").expect("render error");
        assert_eq!((render.file.as_str(), render.line), ("infrastructure/helm/api/templates/deployment.yaml", 8));
        assert!(render.message.contains("replicaCount richiesto"), "{}", render.message);
        files[3].1 = "{{ .Values.x | unknownFunc }}".into();
        assert!(analyze("infrastructure/helm/api", &files).0.iter().any(|f| f.rule == "render"));
        files[0].1 = "apiVersion: v2\nname: api\nversion: one\n".into();
        assert!(analyze("infrastructure/helm/api", &files).0.iter().any(|f| f.rule == "chart-version"));
    }

    #[test]
    fn recursion_and_loops_are_bounded() {
        let mut files = chart(VALUES);
        files[3].1 = "{{ define \"r\" }}{{ include \"r\" . }}{{ end }}{{ include \"r\" . }}".into();
        assert!(analyze("infrastructure/helm/api", &files).0.iter().any(|f| f.rule == "render"));
        files[3].1 = "{{ range 100000000 }}x{{ end }}".into();
        assert!(analyze("infrastructure/helm/api", &files).0.iter().any(|f| f.rule == "render"));
    }

    #[test]
    fn semver_constraints() {
        assert_eq!(semver_matches(">=1.30-0", "v1.33.0"), Some(true));
        assert_eq!(semver_matches(">=1.20 <1.25 || ^2.0", "1.33.0"), Some(false));
        assert_eq!(semver_matches("~1.33", "1.33.7"), Some(true));
        assert_eq!(semver_matches("x", "1.0"), None);
    }
}
