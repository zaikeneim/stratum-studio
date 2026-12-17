//! Command Studio (SPEC §4.12): operational commands generated from a declarative catalog and the
//! inventory, never executed by Stratum.
//!
//! Commands are argument vectors with `{param}` placeholders, rendered for Bash and PowerShell with
//! per-shell quoting, so a value from the workspace cannot become shell syntax. Templates never take
//! credentials: tools prompt for them or read the user's own environment. A missing parameter stays a
//! visible `<param>` placeholder, and an exported script stops before its first command until it is
//! filled. Commands that change something ask for confirmation in the exported script.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;

/// Parameters a template may use: name and label. Fixed, so templates cannot invent inputs.
pub const PARAMS: &[(&str, &str)] = &[
    ("context", "Contesto kubectl"),
    ("namespace", "Namespace"),
    ("kind", "Tipo di workload (deployment, statefulset, daemonset)"),
    ("workload", "Nome del workload"),
    ("service", "Service Kubernetes"),
    ("pod", "Pod"),
    ("release", "Release Helm"),
    ("chart", "Chart Helm (percorso o repo/chart)"),
    ("revision", "Revisione Helm"),
    ("host", "Host"),
    ("port", "Porta"),
    ("database", "Database"),
    ("user", "Utente"),
    ("backup_file", "File di backup"),
    ("backup_dir", "Cartella di backup"),
    ("container", "Container Docker"),
    ("image", "Immagine Docker (repo:tag o digest)"),
    ("build_dir", "Cartella build context Docker"),
    ("profile", "Profilo AWS CLI"),
    ("region", "Regione AWS"),
    ("eks_cluster", "Cluster EKS"),
    ("db_instance", "Istanza RDS"),
    ("snapshot_id", "Id dello snapshot RDS"),
    ("target_instance", "Nuova istanza RDS"),
    ("restore_time", "Istante di ripristino (UTC, ISO 8601)"),
    ("tf_dir", "Cartella Terraform"),
    ("keycloak_url", "URL base Keycloak"),
    ("realm", "Realm Keycloak"),
    ("client_id", "Client ID OIDC/SAML"),
    ("admin_realm", "Realm amministrativo Keycloak"),
    ("export_dir", "Cartella export configurazione"),
];

const OPERATIONS: &[&str] = &[
    "discovery", "diagnostics", "status", "logs", "resources", "troubleshooting", "dependencies", "backup", "restore", "health", "upgrade", "rollout",
    "rollback", "failover", "config", "performance", "security",
];

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum Risk {
    ReadOnly,
    Reversible,
    PotentiallyDestructive,
    Destructive,
}

impl Risk {
    fn label(self) -> &'static str {
        match self {
            Risk::ReadOnly => "sola lettura",
            Risk::Reversible => "modifica reversibile",
            Risk::PotentiallyDestructive => "modifica potenzialmente distruttiva",
            Risk::Destructive => "operazione distruttiva",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Reference {
    pub title: String,
    pub url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Step {
    pub argv: Vec<String>,
    /// Text output written to this file (a parameter or a name), never binary data.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stdout: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Template {
    pub id: String,
    #[serde(default)]
    pub tech: String,
    pub operation: String,
    pub title: String,
    pub purpose: String,
    pub explanation: String,
    pub risk: Risk,
    pub privileges: String,
    pub impact: String,
    pub versions: String,
    #[serde(default)]
    pub prerequisites: Vec<String>,
    pub expected: String,
    pub interpretation: String,
    #[serde(default)]
    pub errors: Vec<String>,
    /// Ids of templates that usually come next.
    #[serde(default)]
    pub next: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rollback: Option<String>,
    pub references: Vec<Reference>,
    pub steps: Vec<Step>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Tech {
    pub tech: String,
    pub title: String,
    pub commands: Vec<Template>,
}

pub fn catalog() -> Result<&'static [Tech], String> {
    crate::packs::default_bundled_commands()
}

fn template_in<'a>(techs: &'a [Tech], id: &str) -> Result<&'a Template, String> {
    techs
        .iter()
        .flat_map(|t| &t.commands)
        .find(|t| t.id == id)
        .ok_or_else(|| format!("comando sconosciuto: {id}"))
}

#[cfg(test)]
fn template(id: &str) -> Result<&'static Template, String> {
    template_in(crate::packs::all_bundled_commands()?, id)
}

/// Placeholder names in a token, in order.
fn placeholders(token: &str) -> Vec<&str> {
    let mut out = vec![];
    let mut rest = token;
    while let Some(start) = rest.find('{') {
        let after = &rest[start + 1..];
        match after.find('}') {
            Some(end) if !after[..end].is_empty() && after[..end].bytes().all(|b| b.is_ascii_lowercase() || b == b'_') => {
                out.push(&after[..end]);
                rest = &after[end + 1..];
            }
            _ => rest = after,
        }
    }
    out
}

pub(crate) fn validate_techs(techs: &[Tech]) -> Result<(), String> {
    validate(techs)
}

fn validate(techs: &[Tech]) -> Result<(), String> {
    let mut ids = std::collections::HashSet::new();
    let known = |p: &str| PARAMS.iter().any(|(n, _)| *n == p);
    for t in techs.iter().flat_map(|t| &t.commands) {
        let err = |m: &str| Err(format!("comando {}: {m}", t.id));
        if !ids.insert(t.id.as_str()) {
            return err("id duplicato");
        }
        if !OPERATIONS.contains(&t.operation.as_str()) {
            return err("operazione sconosciuta");
        }
        if t.references.is_empty() || t.references.iter().any(|r| !r.url.starts_with("https://")) {
            return err("servono riferimenti ufficiali https");
        }
        if t.risk != Risk::ReadOnly && t.rollback.as_deref().unwrap_or("").trim().is_empty() {
            return err("una modifica richiede rollback o la dichiarazione che non esiste");
        }
        if t.steps.is_empty() || t.steps.iter().any(|s| s.argv.is_empty()) {
            return err("passi vuoti");
        }
        for s in &t.steps {
            for token in s.argv.iter().chain(&s.stdout) {
                // Windows PowerShell 5.1 mangles embedded double quotes passed to native programs.
                if token.contains('"') || token.chars().any(char::is_control) {
                    return err("argomento con virgolette doppie o caratteri di controllo");
                }
                if let Some(p) = placeholders(token).into_iter().find(|p| !known(p)) {
                    return err(&format!("parametro sconosciuto {p}"));
                }
            }
        }
    }
    for t in techs.iter().flat_map(|t| &t.commands) {
        if let Some(n) = t.next.iter().find(|n| !ids.contains(n.as_str())) {
            return Err(format!("comando {}: successivo sconosciuto {n}", t.id));
        }
    }
    Ok(())
}

// ------------------------------------------------------------------ parameters

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct ParamValue {
    pub value: String,
    /// Where the value comes from, shown next to it.
    pub source: String,
}

#[derive(Debug, Serialize)]
pub struct AssetParams {
    pub params: BTreeMap<String, ParamValue>,
    /// Technologies of the asset, to preselect the relevant commands.
    pub techs: Vec<String>,
    /// Declared environments, shown as the target of the commands.
    pub environments: Vec<String>,
}

/// Parameters known from an inventory asset. Only facts already in the workspace: nothing guessed
/// from names (a kube context is assumed equal to the cluster name, and said so).
pub fn from_asset(meta: &Value) -> AssetParams {
    let s = |k: &str| meta[k].as_str().map(str::trim).filter(|v| !v.is_empty()).map(String::from);
    let list = |k: &str| meta[k].as_array().map(|a| a.iter().filter_map(|v| v.as_str().map(String::from)).collect::<Vec<_>>()).unwrap_or_default();
    let mut params = BTreeMap::new();
    let mut put = |k: &str, v: String, source: &str| {
        params.entry(k.to_string()).or_insert(ParamValue { value: v, source: source.into() });
    };
    let mut techs = list("tech");
    let source_ref = s("source_ref").unwrap_or_default();
    if let Some(rest) = source_ref.strip_prefix("k8s:") {
        let parts: Vec<&str> = rest.split('/').collect();
        if let [cluster, ns, kind, name] = parts[..] {
            put("context", cluster.into(), "rilevato (cluster); verificare che coincida col contesto kubectl");
            put("namespace", ns.into(), "rilevato");
            if kind == "Service" {
                put("service", name.into(), "rilevato");
            } else {
                put("kind", kind.to_ascii_lowercase(), "rilevato");
                put("workload", name.into(), "rilevato");
            }
        }
        techs.push("kubernetes".into());
    } else if let Some(rest) = source_ref.strip_prefix("pg:") {
        if let Some((host, port)) = rest.rsplit_once(':') {
            put("host", host.into(), "rilevato");
            put("port", port.into(), "rilevato");
        }
        techs.push("postgresql".into());
    } else if let Some(rest) = source_ref.strip_prefix("mongo:") {
        match rest.rsplit_once(':').filter(|(_, p)| p.parse::<u16>().is_ok()) {
            Some((host, port)) => {
                put("host", host.into(), "rilevato");
                put("port", port.into(), "rilevato");
            }
            None => put("host", rest.into(), "rilevato"),
        }
        techs.push("mongodb".into());
    } else if let Some(rest) = source_ref.strip_prefix("rabbitmq:") {
        put("host", rest.into(), "rilevato");
        techs.push("rabbitmq".into());
    } else if let Some(rest) = source_ref.strip_prefix("aws:") {
        let parts: Vec<&str> = rest.split('/').collect();
        if let [_, region, svc, name] = parts[..] {
            put("region", region.into(), "rilevato");
            match svc {
                "eks" => put("eks_cluster", name.into(), "rilevato"),
                "rds" => put("db_instance", name.into(), "rilevato"),
                _ => {}
            }
        }
        techs.push("aws".into());
    }
    if let Some(v) = s("cluster") {
        put("context", v, "inventario (cluster); verificare che coincida col contesto kubectl");
    }
    if let Some(v) = s("namespace") {
        put("namespace", v, "inventario");
    }
    if let Some(v) = s("region") {
        put("region", v, "inventario");
    }
    if let Some(v) = s("helm_chart") {
        put("chart", v, "inventario (helm_chart)");
        techs.push("helm".into());
    }
    techs.sort();
    techs.dedup();
    AssetParams { params, techs, environments: list("environments") }
}

fn check_value(name: &str, value: &str) -> Result<(), String> {
    if value.chars().any(char::is_control) || value.len() > 512 {
        return Err(format!("valore non ammesso per {name}"));
    }
    Ok(())
}

// ------------------------------------------------------------------ rendering

/// Bash word: bare when it is plainly safe, otherwise single-quoted.
fn bash_quote(s: &str) -> String {
    if !s.is_empty() && s.bytes().all(|b| b.is_ascii_alphanumeric() || b"_./:=@%+,-".contains(&b)) {
        s.into()
    } else {
        format!("'{}'", s.replace('\'', r"'\''"))
    }
}

/// PowerShell argument: bare only for characters with no meaning to PowerShell, otherwise a
/// single-quoted literal (no expansion; `'` doubled).
fn ps_quote(s: &str) -> String {
    if !s.is_empty() && s.bytes().all(|b| b.is_ascii_alphanumeric() || b"_./:=+-".contains(&b)) {
        s.into()
    } else {
        format!("'{}'", s.replace('\'', "''"))
    }
}

/// A token with every placeholder replaced, or `None` if a parameter is missing.
fn fill(token: &str, params: &BTreeMap<String, String>) -> Option<String> {
    let mut out = token.to_string();
    for p in placeholders(token) {
        out = out.replacen(&format!("{{{p}}}"), params.get(p).filter(|v| !v.trim().is_empty())?, 1);
    }
    Some(out)
}

/// Readable form for missing values: `{namespace}` becomes `<namespace>`.
fn shown(token: &str, params: &BTreeMap<String, String>) -> String {
    let mut out = token.to_string();
    for p in placeholders(token) {
        let v = params.get(p).filter(|v| !v.trim().is_empty()).cloned().unwrap_or_else(|| format!("<{p}>"));
        out = out.replacen(&format!("{{{p}}}"), &v, 1);
    }
    out
}

#[derive(Debug, Serialize)]
pub struct Rendered {
    pub id: String,
    pub bash: Vec<String>,
    pub powershell: Vec<String>,
    pub missing: Vec<String>,
}

fn line(step: &Step, params: &BTreeMap<String, String>, quote: fn(&str) -> String, powershell: bool) -> String {
    let word = |t: &str| match fill(t, params) {
        Some(v) => quote(&v),
        None => shown(t, params),
    };
    let mut l = step.argv.iter().map(|t| word(t)).collect::<Vec<_>>().join(" ");
    if let Some(out) = &step.stdout {
        l.push_str(&if powershell { format!(" | Out-File -Encoding utf8 -FilePath {}", word(out)) } else { format!(" > {}", word(out)) });
    }
    l
}

#[cfg(test)]
pub fn render(id: &str, params: &BTreeMap<String, String>) -> Result<Rendered, String> {
    render_template(template(id)?, params)
}

pub(crate) fn render_from(techs: &[Tech], id: &str, params: &BTreeMap<String, String>) -> Result<Rendered, String> {
    render_template(template_in(techs, id)?, params)
}

fn render_template(t: &Template, params: &BTreeMap<String, String>) -> Result<Rendered, String> {
    for (k, v) in params {
        check_value(k, v)?;
    }
    let mut missing: Vec<String> = t
        .steps
        .iter()
        .flat_map(|s| s.argv.iter().chain(&s.stdout))
        .flat_map(|tok| placeholders(tok))
        .filter(|p| params.get(*p).is_none_or(|v| v.trim().is_empty()))
        .map(String::from)
        .collect();
    missing.dedup();
    let mut seen = std::collections::HashSet::new();
    missing.retain(|m| seen.insert(m.clone()));
    Ok(Rendered {
        id: t.id.clone(),
        bash: t.steps.iter().map(|s| line(s, params, bash_quote, false)).collect(),
        powershell: t.steps.iter().map(|s| line(s, params, ps_quote, true)).collect(),
        missing,
    })
}

#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ScriptFormat {
    Bash,
    Powershell,
    Markdown,
}

impl ScriptFormat {
    pub fn extension(self) -> &'static str {
        match self {
            ScriptFormat::Bash => "sh",
            ScriptFormat::Powershell => "ps1",
            ScriptFormat::Markdown => "md",
        }
    }
}

pub struct ScriptRequest<'a> {
    pub ids: &'a [String],
    pub params: &'a BTreeMap<String, String>,
    pub title: &'a str,
    pub environments: &'a [String],
    pub generated_at: &'a str,
    pub app_version: &'a str,
}

fn target(params: &BTreeMap<String, String>, environments: &[String]) -> String {
    let mut parts = vec![];
    if !environments.is_empty() {
        parts.push(format!("ambiente {}", environments.join(", ")));
    }
    for (k, label) in [("context", "contesto"), ("namespace", "namespace"), ("profile", "profilo AWS"), ("region", "regione"), ("host", "host")] {
        if let Some(v) = params.get(k).filter(|v| !v.trim().is_empty()) {
            parts.push(format!("{label} {v}"));
        }
    }
    if parts.is_empty() {
        "non indicata".into()
    } else {
        parts.join(" · ")
    }
}

/// A whole script or Markdown document for the selected commands, in catalog order of selection.
#[cfg(test)]
pub fn script(format: ScriptFormat, req: &ScriptRequest) -> Result<String, String> {
    script_from(crate::packs::all_bundled_commands()?, format, req)
}

pub(crate) fn script_from(techs: &[Tech], format: ScriptFormat, req: &ScriptRequest) -> Result<String, String> {
    if req.ids.is_empty() {
        return Err("nessun comando selezionato".into());
    }
    let items: Vec<(&Template, Rendered)> = req.ids.iter().map(|id| Ok((template_in(techs, id)?, render_from(techs, id, req.params)?))).collect::<Result<_, String>>()?;
    let mut missing: Vec<String> = items.iter().flat_map(|(_, r)| r.missing.clone()).collect();
    let mut seen = std::collections::HashSet::new();
    missing.retain(|m| seen.insert(m.clone()));
    let changes = items.iter().any(|(t, _)| t.risk != Risk::ReadOnly);
    let prod = req.environments.iter().any(|e| e == "prod");
    let target = target(req.params, req.environments);
    let one_line = |s: &str| s.replace(['\r', '\n'], " ");
    let title = one_line(req.title);
    let header = [
        title.clone(),
        format!("Generato da Stratum Studio {} il {}. Stratum non esegue questi comandi.", req.app_version, req.generated_at),
        format!("Destinazione: {target}."),
        "Credenziali: mai nello script; gli strumenti le chiedono o le leggono dal tuo ambiente.".into(),
    ];
    let mut out = String::new();
    match format {
        ScriptFormat::Bash | ScriptFormat::Powershell => {
            let bash = format == ScriptFormat::Bash;
            if bash {
                out.push_str("#!/usr/bin/env bash\n");
            }
            for h in &header {
                out.push_str(&format!("# {h}\n"));
            }
            if prod && changes {
                out.push_str("# ATTENZIONE: ambiente di produzione e comandi che modificano lo stato.\n");
            }
            out.push_str(if bash { "set -euo pipefail\n\n" } else { "$ErrorActionPreference = 'Stop'\n\n" });
            if !missing.is_empty() {
                let msg = format!("Parametri mancanti: {}. Completa lo script prima di eseguirlo.", missing.join(", "));
                out.push_str(&if bash { format!("echo {} >&2\nexit 1\n\n", bash_quote(&msg)) } else { format!("Write-Error {}\nexit 1\n\n", ps_quote(&msg)) });
            }
            for (t, r) in &items {
                out.push_str(&format!("# --- {} · {} [{}]\n# {}\n", t.id, one_line(&t.title), t.risk.label(), one_line(&t.purpose)));
                if t.risk != Risk::ReadOnly {
                    let question = format!("{} ({}) su {target}. Confermi? [s/N] ", one_line(&t.title), t.risk.label());
                    out.push_str(&if bash {
                        format!("read -r -p {} answer\n[ \"$answer\" = s ] || exit 1\n", bash_quote(&question))
                    } else {
                        format!("if ((Read-Host {}) -ne 's') {{ exit 1 }}\n", ps_quote(question.trim_end()))
                    });
                }
                let lines = if bash { &r.bash } else { &r.powershell };
                for l in lines {
                    out.push_str(l);
                    out.push('\n');
                    if !bash {
                        out.push_str("if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }\n");
                    }
                }
                out.push('\n');
            }
        }
        ScriptFormat::Markdown => {
            out.push_str(&format!("# {title}\n\n"));
            for h in &header[1..] {
                out.push_str(&format!("{h}\n"));
            }
            if prod && changes {
                out.push_str("\n> **Attenzione:** ambiente di produzione e comandi che modificano lo stato.\n");
            }
            if !missing.is_empty() {
                out.push_str(&format!("\n> **Parametri mancanti:** {}.\n", missing.join(", ")));
            }
            let used: Vec<&str> = PARAMS.iter().map(|(n, _)| *n).filter(|n| req.params.get(*n).is_some_and(|v| !v.trim().is_empty())).collect();
            if !used.is_empty() {
                out.push_str("\n| Parametro | Valore |\n|---|---|\n");
                for n in used {
                    out.push_str(&format!("| {n} | `{}` |\n", req.params[n].replace('|', "\\|").replace('`', "'")));
                }
            }
            for (t, r) in &items {
                out.push_str(&format!("\n## {}\n\n{}\n\n{}\n\n", one_line(&t.title), t.purpose, t.explanation));
                out.push_str(&format!("- **Rischio:** {}\n- **Impatto:** {}\n- **Privilegi:** {}\n- **Versioni:** {}\n", t.risk.label(), t.impact, t.privileges, t.versions));
                for p in &t.prerequisites {
                    out.push_str(&format!("- **Prerequisito:** {p}\n"));
                }
                out.push_str("\n```bash\n");
                for l in &r.bash {
                    out.push_str(&format!("{l}\n"));
                }
                out.push_str("```\n\n```powershell\n");
                for l in &r.powershell {
                    out.push_str(&format!("{l}\n"));
                }
                out.push_str("```\n\n");
                out.push_str(&format!("**Output atteso.** {}\n\n**Interpretazione.** {}\n", t.expected, t.interpretation));
                if !t.errors.is_empty() {
                    out.push_str("\n**Errori comuni.**\n\n");
                    for e in &t.errors {
                        out.push_str(&format!("- {e}\n"));
                    }
                }
                out.push_str(&format!("\n**Rollback.** {}\n", t.rollback.as_deref().unwrap_or("Non necessario: sola lettura.")));
                out.push_str("\n**Riferimenti.**\n\n");
                for rf in &t.references {
                    out.push_str(&format!("- [{}]({})\n", rf.title, rf.url));
                }
            }
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn params(pairs: &[(&str, &str)]) -> BTreeMap<String, String> {
        pairs.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect()
    }

    #[test]
    fn bundled_catalog_is_valid_and_covers_the_main_technologies() {
        let cat = catalog().unwrap();
        let techs: Vec<&str> = cat.iter().map(|t| t.tech.as_str()).collect();
        for t in ["kubernetes", "helm", "postgresql", "mongodb", "rabbitmq", "aws", "docker", "redis", "terraform"] {
            assert!(techs.contains(&t), "{t}");
        }
        let all: Vec<&Template> = cat.iter().flat_map(|t| &t.commands).collect();
        assert!(all.len() >= 40, "{}", all.len());
        for op in ["backup", "restore", "rollback", "logs", "health", "security"] {
            assert!(all.iter().any(|t| t.operation == op), "{op}");
        }
        assert!(all.iter().any(|t| t.risk == Risk::Destructive));
    }

    #[test]
    fn validation_refuses_unknown_params_quotes_and_missing_rollback() {
        let base = |extra: &str, argv: &str| format!("tech: x\ntitle: X\ncommands:\n- id: a\n  operation: status\n  title: t\n  purpose: p\n  explanation: e\n  risk: {extra}\n  privileges: p\n  impact: i\n  versions: v\n  expected: e\n  interpretation: i\n  references: [{{title: d, url: https://x}}]\n  steps: [{{argv: {argv}}}]\n");
        let check = |y: String| validate(&[serde_norway::from_str::<Tech>(&y).unwrap()]);
        assert!(check(base("read-only", "[ls, '{namespace}']")).is_ok());
        assert!(check(base("read-only", "[ls, '{password}']")).unwrap_err().contains("password"));
        assert!(check(base("read-only", r#"[ls, 'a"b']"#)).unwrap_err().contains("virgolette"));
        assert!(check(base("destructive", "[rm]")).unwrap_err().contains("rollback"));
    }

    #[test]
    fn values_cannot_become_shell_syntax() {
        let hostile = "x'; rm -rf / #$(whoami)`id`";
        let p = params(&[("context", "kind-lab"), ("namespace", hostile), ("kind", "deployment"), ("workload", "api")]);
        let r = render("k8s-workload-status", &p).unwrap();
        assert!(r.missing.is_empty());
        assert!(r.bash[0].contains(r"'x'\''; rm -rf / #$(whoami)`id`'"), "{}", r.bash[0]);
        assert!(r.powershell[0].contains("'x''; rm -rf / #$(whoami)`id`'"), "{}", r.powershell[0]);
        assert_eq!(bash_quote("kind-lab"), "kind-lab");
        assert_eq!(ps_quote("a,b"), "'a,b'");
        assert_eq!(ps_quote("@x"), "'@x'");
        assert_eq!(ps_quote("{.spec}"), "'{.spec}'");
        assert_eq!(ps_quote("--tail=200"), "--tail=200");
        assert!(render("k8s-workload-status", &params(&[("namespace", "a\nb")])).is_err());
    }

    #[test]
    fn rendering_is_deterministic_and_shows_missing_parameters() {
        let p = params(&[("context", "prod-eu"), ("kind", "deployment"), ("workload", "orders")]);
        let a = render("k8s-workload-status", &p).unwrap();
        let b = render("k8s-workload-status", &p).unwrap();
        assert_eq!(a.bash, b.bash);
        assert_eq!(a.missing, vec!["namespace"]);
        assert!(a.bash[0].contains("<namespace>"), "{}", a.bash[0]);
    }

    #[test]
    fn scripts_stop_on_missing_parameters_and_confirm_changes() {
        let p = params(&[("context", "prod-eu"), ("namespace", "shop"), ("kind", "deployment"), ("workload", "orders")]);
        let ids = vec!["k8s-workload-status".to_string(), "k8s-rollout-restart".to_string()];
        let envs = vec!["prod".to_string()];
        let req = ScriptRequest { ids: &ids, params: &p, title: "Orders", environments: &envs, generated_at: "2026-12-15", app_version: "1.1.0" };
        let bash = script(ScriptFormat::Bash, &req).unwrap();
        assert!(bash.starts_with("#!/usr/bin/env bash\n"));
        assert!(bash.contains("ATTENZIONE: ambiente di produzione"));
        assert!(bash.contains("Destinazione: ambiente prod · contesto prod-eu · namespace shop."));
        assert!(bash.contains("read -r -p"));
        assert!(!bash.contains("exit 1\n\n# ---"), "no missing-parameter stop when complete");
        let ps = script(ScriptFormat::Powershell, &req).unwrap();
        assert!(ps.contains("Read-Host") && ps.contains("$LASTEXITCODE"));
        let md = script(ScriptFormat::Markdown, &req).unwrap();
        assert!(md.contains("```bash") && md.contains("```powershell") && md.contains("**Rischio:** modifica reversibile"));

        let partial = params(&[("kind", "deployment")]);
        let req = ScriptRequest { params: &partial, environments: &[], ..req };
        let bash = script(ScriptFormat::Bash, &req).unwrap();
        let stop = bash.find("exit 1").unwrap();
        assert!(stop < bash.find("kubectl").unwrap(), "stops before the first command");
        assert!(bash.contains("Parametri mancanti: context, namespace, workload"));
    }

    #[test]
    fn parameters_come_only_from_inventory_facts() {
        let meta = serde_json::json!({"source_ref": "k8s:prod-eu/shop/Deployment/orders", "environments": ["prod"], "helm_chart": "charts/orders"});
        let a = from_asset(&meta);
        assert_eq!(a.params["workload"].value, "orders");
        assert_eq!(a.params["kind"].value, "deployment");
        assert!(a.params["context"].source.contains("verificare"));
        assert_eq!(a.techs, vec!["helm", "kubernetes"]);
        assert!(!a.params.contains_key("release"), "a chart name is not a release name");
        let pg = from_asset(&serde_json::json!({"source_ref": "pg:db.internal:5433"}));
        assert_eq!((pg.params["host"].value.as_str(), pg.params["port"].value.as_str()), ("db.internal", "5433"));
        let rds = from_asset(&serde_json::json!({"source_ref": "aws:123/eu-west-1/rds/orders-db"}));
        assert_eq!(rds.params["db_instance"].value, "orders-db");
        assert_eq!(rds.params["region"].value, "eu-west-1");
        let manual = from_asset(&serde_json::json!({"tech": ["mongodb"], "namespace": "data"}));
        assert_eq!(manual.techs, vec!["mongodb"]);
        assert!(!manual.params.contains_key("host"));
    }
}

