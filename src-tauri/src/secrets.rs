//! Secret detection shared by import sanitising and infrastructure files (SPEC §7).
//!
//! Heuristic and line based, so it also works on Helm templates that are not valid
//! YAML. A finding blocks saving: the workspace must never hold a literal secret.

use crate::infra::Lint;

/// Key fragments that mark a secret value.
pub const MARKERS: &[&str] = &["password", "passwd", "token", "secret", "apikey", "api_key", "private_key", "credential"];

/// Suffixes of keys that name or point to a secret rather than hold one.
const REFERENCE_SUFFIXES: &[&str] = &[
    "name", "ref", "path", "file", "enabled", "create", "mount", "keys", "length", "ttl", "rotation",
    "arn", "url", "endpoint", "audience", "type", "version", "provider", "store", "duration", "seconds",
];

/// Whether a key holds a secret value (`db_password`, `apiKey`), not a reference to one
/// (`existingSecret`, `secretName`, `tokenSecretRef`, `password_wo_version`).
pub fn secret_key(key: &str) -> bool {
    let k: String = key.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '_').collect::<String>().to_ascii_lowercase();
    let compact = k.replace('_', "");
    MARKERS.iter().any(|m| k.contains(m) || compact.contains(&m.replace('_', "")))
        && !k.starts_with("existing")
        && !REFERENCE_SUFFIXES.iter().any(|s| compact.ends_with(s))
        && !compact.contains("keyref")
        && !compact.contains("secretref")
}

/// Whether a scalar is a literal value rather than a template, reference or placeholder.
pub fn literal_value(raw: &str) -> bool {
    let v = raw.trim();
    let v = v.strip_suffix(',').unwrap_or(v).trim();
    let v = v.trim_matches(|c| c == '"' || c == '\'');
    let upper = v.to_ascii_uppercase();
    v.chars().count() >= 4
        && !["{{", "${", "$(", "%{"].iter().any(|t| v.contains(t))
        && !(v.starts_with('<') && v.ends_with('>'))
        && !["REPLACE_ME", "CHANGE_ME", "CHANGEME", "TODO", "TBD", "NULL", "TRUE", "FALSE"].contains(&upper.as_str())
        && !upper.starts_with("REPLACE")
        && !["arn:", "vault:", "ref+", "sm://", "awssm:", "secretsmanager:"].iter().any(|p| v.starts_with(p))
        && !v.starts_with(['|', '>', '&', '*', '{', '['])
        && v.parse::<f64>().is_err()
}

fn lint(file: &str, line: usize, rule: &str, message: String) -> Lint {
    Lint { file: file.into(), line, severity: "critical".into(), rule: rule.into(), message, rendered: false }
}

/// `key: value` or `key = value`, with the 1-based line, for YAML and HCL alike.
fn key_value(line: &str, hcl: bool) -> Option<(usize, &str, &str)> {
    let body = line.trim_start();
    // A list item's keys line up after the dash: `- name:` and `  value:` are siblings.
    let mut indent = line.len() - body.len();
    let body = match body.strip_prefix("- ") {
        Some(rest) => {
            indent += 2;
            rest
        }
        None => body,
    };
    let sep = if hcl { '=' } else { ':' };
    let (key, value) = body.split_once(sep)?;
    let key = key.trim().trim_matches('"');
    if key.is_empty() || !key.chars().all(|c| c.is_ascii_alphanumeric() || "_.-".contains(c)) {
        return None;
    }
    if !hcl && !(value.is_empty() || value.starts_with(' ')) {
        return None; // `http://x` is not a key
    }
    Some((indent, key, value.split(" #").next().unwrap_or(value).trim()))
}

/// Literal secrets in a file. `path` decides the syntax (HCL for `.tf`, YAML-like otherwise).
pub fn scan(path: &str, text: &str) -> Vec<Lint> {
    let hcl = path.ends_with(".tf") || path.ends_with(".hcl");
    let mut out = token_patterns(path, text);
    // YAML `- name: DB_PASSWORD` followed by `value: literal` (container env).
    let mut env_name: Option<(usize, String)> = None;
    // Inside a Secret manifest's `data:`/`stringData:` map: (indent of the map key).
    let mut secret_doc = false;
    let mut secret_data: Option<usize> = None;
    for (i, line) in text.lines().enumerate() {
        let n = i + 1;
        let trimmed = line.trim_start();
        if trimmed.starts_with('#') || trimmed.starts_with("//") || trimmed.is_empty() {
            continue;
        }
        if !hcl && line.trim_end() == "---" {
            secret_doc = false;
            secret_data = None;
            env_name = None;
            continue;
        }
        let Some((indent, key, value)) = key_value(line, hcl) else { continue };
        if !hcl {
            if indent == 0 && key == "kind" {
                secret_doc = value.trim_matches(|c| c == '"' || c == '\'') == "Secret";
            }
            if let Some(map_indent) = secret_data {
                if indent > map_indent {
                    if literal_value(value) {
                        out.push(lint(path, n, "secret-manifest", format!("valore letterale nel Secret ({key}): i Secret non vanno nel workspace")));
                    }
                    continue;
                }
                secret_data = None;
            }
            if secret_doc && indent == 0 && (key == "data" || key == "stringData") && value.is_empty() {
                secret_data = Some(indent);
                continue;
            }
            if key == "name" {
                let name = value.trim_matches(|c| c == '"' || c == '\'');
                env_name = secret_key(name).then(|| (indent, name.to_string()));
                continue;
            }
            if key == "value" {
                if let Some((ind, name)) = &env_name {
                    if *ind == indent && literal_value(value) {
                        out.push(lint(path, n, "secret-env", format!("variabile {name} con valore letterale: usa secretKeyRef")));
                    }
                }
                env_name = None;
                continue;
            }
        }
        // In HCL only a quoted string is a literal; `var.x` is a reference.
        if secret_key(key) && literal_value(value) && (!hcl || value.starts_with('"')) {
            out.push(lint(path, n, "secret-literal", format!("{key}: valore letterale di un segreto")));
        }
    }
    out
}

/// Well-known credential formats, whatever the key.
fn token_patterns(path: &str, text: &str) -> Vec<Lint> {
    let mut out = Vec::new();
    for (i, line) in text.lines().enumerate() {
        let found = if line.contains("-----BEGIN") && line.contains("PRIVATE KEY-----") {
            Some("chiave privata PEM")
        } else if has_prefixed(line, "AKIA", 16, |c| c.is_ascii_uppercase() || c.is_ascii_digit()) {
            Some("access key AWS")
        } else if has_prefixed(line, "ghp_", 36, |c| c.is_ascii_alphanumeric()) || has_prefixed(line, "github_pat_", 40, |c| c.is_ascii_alphanumeric() || c == '_') {
            Some("token GitHub")
        } else if ["xoxb-", "xoxp-", "xoxa-", "xoxs-"].iter().any(|p| has_prefixed(line, p, 10, |c| c.is_ascii_alphanumeric() || c == '-')) {
            Some("token Slack")
        } else if has_prefixed(line, "sk_live_", 16, |c| c.is_ascii_alphanumeric()) {
            Some("chiave Stripe")
        } else {
            None
        };
        if let Some(what) = found {
            out.push(lint(path, i + 1, "secret-token", format!("{what} nel file")));
        }
    }
    out
}

fn has_prefixed(line: &str, prefix: &str, min: usize, ok: impl Fn(char) -> bool) -> bool {
    line.match_indices(prefix).any(|(at, _)| {
        let before_ok = line[..at].chars().next_back().is_none_or(|c| !c.is_ascii_alphanumeric());
        before_ok && line[at + prefix.len()..].chars().take_while(|c| ok(*c)).count() >= min
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_values_and_references() {
        for k in ["password", "db_password", "apiKey", "API_KEY", "client-secret", "githubToken"] {
            assert!(secret_key(k), "{k}");
        }
        for k in ["existingSecret", "secretName", "passwordSecretRef", "tokenTTL", "secret_arn", "token_url", "name"] {
            assert!(!secret_key(k), "{k}");
        }
        assert!(literal_value("\"hunter22\""));
        for v in ["", "\"\"", "{{ .Values.db.password }}", "${var.pw}", "<db-password>", "REPLACE_ME", "true", "1234", "arn:aws:secretsmanager:x"] {
            assert!(!literal_value(v), "{v}");
        }
    }

    #[test]
    fn finds_yaml_secrets_with_lines() {
        let text = "apiVersion: v1\nkind: Secret\nmetadata:\n  name: db\nstringData:\n  url: postgres://x\n---\napiVersion: apps/v1\nkind: Deployment\nspec:\n  template:\n    spec:\n      containers:\n        - name: api\n          env:\n            - name: DB_PASSWORD\n              value: hunter22\n            - name: DB_USER\n              value: app\n            - name: TOKEN\n              valueFrom:\n                secretKeyRef: {name: db, key: token}\n";
        let found = scan("k.yaml", text);
        assert_eq!(found.iter().map(|f| (f.rule.as_str(), f.line)).collect::<Vec<_>>(), vec![("secret-manifest", 6), ("secret-env", 17)]);
        let helm = "kind: Secret\ndata:\n  password: {{ .Values.password | b64enc }}\n";
        assert!(scan("templates/s.yaml", helm).is_empty());
        assert_eq!(scan("values.yaml", "db:\n  password: hunter22\n  existingSecret: db\n")[0].line, 2);
    }

    #[test]
    fn finds_hcl_and_token_secrets() {
        let tf = "provider \"aws\" {\n  secret_key = \"abcd1234\"\n  region = \"eu-south-1\"\n}\nresource \"x\" \"y\" {\n  password = var.db_password\n}\n";
        let found = scan("main.tf", tf);
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].line, 2);
        assert_eq!(scan("a.yaml", "note: AKIAABCDEFGHIJKLMNOP\n")[0].rule, "secret-token");
        assert!(scan("a.yaml", "note: XAKIAABCDEFGHIJKLMNOP\n").is_empty());
    }
}
