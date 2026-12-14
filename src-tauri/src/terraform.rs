//! Static analysis of a Terraform module (one folder of `.tf` files).
//!
//! Parses HCL in-process: no `terraform init`, no provider download, no plan, no state.
//! Produces the module's blocks, their dependency graph and advisory findings.

use crate::infra::Lint;
use crate::secrets;
use hcl::{Block, Body, Expression};
use serde::Serialize;
use std::collections::BTreeSet;

#[derive(Debug, Serialize, Clone)]
pub struct TfBlock {
    /// `resource`, `data`, `module`, `variable`, `output`, `local` or `provider`.
    pub kind: String,
    /// Terraform address: `aws_db_instance.main`, `module.vpc`, `var.region`.
    pub address: String,
    pub file: String,
    pub line: usize,
    /// Addresses of other blocks of the module this one refers to.
    pub refs: Vec<String>,
}

#[derive(Debug, Serialize, Default)]
pub struct Module {
    pub dir: String,
    pub blocks: Vec<TfBlock>,
    pub backend: Option<String>,
    pub required_version: Option<String>,
    /// `(name, source, version)` from `required_providers`.
    pub providers: Vec<(String, String, String)>,
}

fn attr<'a>(body: &'a Body, key: &str) -> Option<&'a Expression> {
    body.attributes().find(|a| a.key.as_str() == key).map(|a| &a.expr)
}

fn string(e: Option<&Expression>) -> Option<&str> {
    match e {
        Some(Expression::String(s)) => Some(s.as_str()),
        _ => None,
    }
}

fn is_true(e: Option<&Expression>) -> bool {
    matches!(e, Some(Expression::Bool(true)))
}

fn number(e: Option<&Expression>) -> Option<f64> {
    match e {
        Some(Expression::Number(n)) => n.as_f64(),
        _ => None,
    }
}

fn labels(block: &Block) -> Vec<&str> {
    block.labels.iter().map(|l| l.as_str()).collect()
}

/// Line where a block starts: the first line opening it with its labels.
fn block_line(text: &str, block: &Block) -> usize {
    let id = block.identifier.as_str();
    let wanted: Vec<String> = labels(block).iter().map(|l| format!("\"{l}\"")).collect();
    text.lines()
        .position(|l| {
            let t = l.trim_start();
            t.starts_with(id) && wanted.iter().all(|w| t.contains(w.as_str()))
        })
        .map_or(1, |i| i + 1)
}

/// Line of `key =` at or after `from` (1-based), else `from`.
fn attr_line(text: &str, from: usize, key: &str) -> usize {
    text.lines()
        .enumerate()
        .skip(from.saturating_sub(1))
        .find(|(_, l)| l.trim_start().strip_prefix(key).is_some_and(|r| r.trim_start().starts_with('=')))
        .map_or(from, |(i, _)| i + 1)
}

/// Whether `text` mentions `address` as a whole reference (`aws_x.y`, not `aws_x.yz`).
fn mentions(text: &str, address: &str) -> bool {
    let ident = |c: char| c.is_ascii_alphanumeric() || c == '_' || c == '-';
    text.match_indices(address).any(|(at, _)| {
        let before = text[..at].chars().next_back();
        let after = text[at + address.len()..].chars().next();
        before.is_none_or(|c| !ident(c) && c != '.') && after.is_none_or(|c| !ident(c))
    })
}

fn parse_error_line(message: &str) -> usize {
    // hcl-edit reports positions as `line:column`; take the first such pair.
    message
        .split(|c: char| !c.is_ascii_digit() && c != ':')
        .find_map(|tok| {
            let (l, c) = tok.split_once(':')?;
            (!c.is_empty() && c.chars().all(|x| x.is_ascii_digit())).then(|| l.parse().ok()).flatten()
        })
        .unwrap_or(1)
}

/// Literal defaults of secret variables, used by the save gate as well.
pub fn secret_defaults(file: &str, text: &str) -> Vec<Lint> {
    let Ok(body) = hcl::parse(text) else { return vec![] };
    body.blocks()
        .filter(|b| b.identifier.as_str() == "variable")
        .filter_map(|b| {
            let name = labels(b).first().copied()?;
            let value = string(attr(&b.body, "default"))?;
            (secrets::secret_key(name) && secrets::literal_value(&format!("\"{value}\""))).then(|| {
                let line = attr_line(text, block_line(text, b), "default");
                Lint::new(file, line, "critical", "secret-literal", format!("variabile {name}: default letterale di un segreto"))
            })
        })
        .collect()
}

/// Blocks, graph and findings of the module in `dir`; `files` are its `.tf` files.
pub fn analyze(dir: &str, files: &[(String, String)]) -> (Module, Vec<Lint>) {
    let mut module = Module { dir: dir.into(), ..Default::default() };
    let mut out = vec![];
    let mut parsed = vec![];
    for (file, text) in files {
        match hcl::parse(text) {
            Ok(body) => parsed.push((file.as_str(), text.as_str(), body)),
            Err(e) => {
                let msg = e.to_string();
                out.push(Lint::new(file, parse_error_line(&msg), "error", "hcl", format!("HCL non valido: {}", msg.lines().next().unwrap_or(&msg))));
            }
        }
    }
    // Pass 1: declared blocks, with the text their references are searched in.
    let mut bodies: Vec<(TfBlock, String)> = vec![];
    let mut used_providers = BTreeSet::new();
    let mut has_provider_block = false;
    let mut has_terraform_block = false;
    for (file, text, body) in &parsed {
        for b in body.blocks() {
            let l = labels(b);
            let line = block_line(text, b);
            let source = hcl::format::to_string(&b.body).unwrap_or_default();
            let mut push = |kind: &str, address: String, line: usize, source: String| {
                bodies.push((TfBlock { kind: kind.into(), address, file: file.to_string(), line, refs: vec![] }, source));
            };
            match (b.identifier.as_str(), l.as_slice()) {
                ("resource", [t, n]) => {
                    used_providers.insert(t.split('_').next().unwrap_or(t).to_string());
                    push("resource", format!("{t}.{n}"), line, source);
                }
                ("data", [t, n]) => {
                    used_providers.insert(t.split('_').next().unwrap_or(t).to_string());
                    push("data", format!("data.{t}.{n}"), line, source);
                }
                ("module", [n]) => push("module", format!("module.{n}"), line, source),
                ("variable", [n]) => push("variable", format!("var.{n}"), line, source),
                ("output", [n]) => push("output", format!("output.{n}"), line, source),
                ("provider", [n]) => {
                    has_provider_block = true;
                    used_providers.insert(n.to_string());
                    push("provider", format!("provider.{n}"), line, source);
                }
                ("locals", []) => {
                    for a in b.body.attributes() {
                        let key = a.key.as_str();
                        let expr = hcl::format::to_string(&a.expr).unwrap_or_default();
                        push("local", format!("local.{key}"), attr_line(text, line, key), expr);
                    }
                }
                ("terraform", []) => {
                    has_terraform_block = true;
                    if let Some(v) = string(attr(&b.body, "required_version")) {
                        module.required_version = Some(v.into());
                    }
                    for inner in b.body.blocks() {
                        match (inner.identifier.as_str(), labels(inner).as_slice()) {
                            ("backend", [kind]) => {
                                module.backend = Some(kind.to_string());
                                backend_rules(file, text, inner, &mut out);
                            }
                            ("required_providers", []) => {
                                for p in inner.body.attributes() {
                                    let (source, version) = match &p.expr {
                                        Expression::Object(o) => {
                                            let get = |k: &str| o.iter().find(|(key, _)| key.to_string().trim_matches('"') == k).and_then(|(_, v)| string(Some(v))).unwrap_or("").to_string();
                                            (get("source"), get("version"))
                                        }
                                        Expression::String(v) => (String::new(), v.clone()),
                                        _ => (String::new(), String::new()),
                                    };
                                    module.providers.push((p.key.to_string(), source, version));
                                }
                            }
                            _ => {}
                        }
                    }
                }
                _ => {}
            }
            block_rules(file, text, b, line, &mut out);
        }
    }
    // Pass 2: references between declared blocks.
    let addresses: Vec<String> = bodies.iter().map(|(b, _)| b.address.clone()).filter(|a| !a.starts_with("output.") && !a.starts_with("provider.")).collect();
    for (block, source) in &mut bodies {
        block.refs = addresses.iter().filter(|a| **a != block.address && mentions(source, a)).cloned().collect();
    }
    module.blocks = bodies.into_iter().map(|(b, _)| b).collect();
    module.blocks.sort_by(|a, b| a.file.cmp(&b.file).then(a.line.cmp(&b.line)));
    module.providers.sort();

    let first_file = files.first().map(|(f, _)| f.as_str()).unwrap_or(dir);
    let has_content = module.blocks.iter().any(|b| b.kind == "resource" || b.kind == "data" || b.kind == "module");
    if has_content && module.required_version.is_none() {
        out.push(Lint::new(first_file, 1, "warning", "tf-required-version", "required_version non dichiarata: versione di Terraform non vincolata"));
    }
    for p in &used_providers {
        let pinned = module.providers.iter().any(|(name, _, version)| name == p && !version.is_empty());
        if !pinned && p != "terraform" {
            out.push(Lint::new(first_file, 1, "warning", "tf-provider-version", format!("provider {p} senza vincolo di versione in required_providers")));
        }
    }
    if has_provider_block && module.backend.as_deref().is_none_or(|b| b == "local") {
        out.push(Lint::new(first_file, 1, "info", "tf-backend", "state locale: tenerlo fuori dal workspace e da Git, preferire un backend remoto con locking"));
    }
    if !has_terraform_block && !has_content && module.blocks.is_empty() && out.is_empty() && !files.is_empty() {
        out.push(Lint::new(first_file, 1, "info", "tf-empty", "modulo senza blocchi"));
    }
    (module, out)
}

fn backend_rules(file: &str, text: &str, backend: &Block, out: &mut Vec<Lint>) {
    let line = block_line(text, backend);
    if labels(backend).first() == Some(&"s3") {
        let body = &backend.body;
        if !is_true(attr(body, "use_lockfile")) && attr(body, "dynamodb_table").is_none() {
            out.push(Lint::new(file, line, "warning", "tf-state-locking", "backend s3 senza locking (use_lockfile = true): apply concorrenti possono corrompere lo state"));
        }
        if !is_true(attr(body, "encrypt")) {
            out.push(Lint::new(file, line, "warning", "tf-state-encryption", "backend s3 senza encrypt = true: lo state contiene dati sensibili"));
        }
    }
}

fn block_rules(file: &str, text: &str, b: &Block, line: usize, out: &mut Vec<Lint>) {
    let l = labels(b);
    let body = &b.body;
    let at = |key: &str| attr_line(text, line, key);
    match (b.identifier.as_str(), l.as_slice()) {
        ("variable", [name]) if secrets::secret_key(name) && !is_true(attr(body, "sensitive")) => {
            out.push(Lint::new(file, line, "warning", "tf-sensitive-variable", format!("variabile {name}: aggiungi sensitive = true")));
        }
        ("module", [name]) => {
            let source = string(attr(body, "source")).unwrap_or("");
            let local = source.starts_with("./") || source.starts_with("../");
            let git = source.starts_with("git::") || source.starts_with("github.com/") || source.contains(".git");
            if git && !source.contains("ref=") {
                out.push(Lint::new(file, at("source"), "warning", "tf-module-version", format!("modulo {name} da Git senza ?ref=: versione non fissata")));
            } else if !local && !git && !source.contains("::") && source.matches('/').count() == 2 && attr(body, "version").is_none() {
                out.push(Lint::new(file, at("source"), "warning", "tf-module-version", format!("modulo {name} dal registry senza version")));
            }
            let eks = source.contains("terraform-aws-modules/eks/aws");
            if eks && (is_true(attr(body, "endpoint_public_access")) || is_true(attr(body, "cluster_endpoint_public_access"))) && attr(body, "endpoint_public_access_cidrs").is_none() && attr(body, "cluster_endpoint_public_access_cidrs").is_none() {
                out.push(Lint::new(file, at("endpoint_public_access").max(at("cluster_endpoint_public_access")), "warning", "tf-eks-public-endpoint", format!("modulo {name}: API server EKS pubblico senza CIDR ammessi")));
            }
        }
        ("resource", [kind @ ("aws_db_instance" | "aws_rds_cluster"), name]) => {
            if is_true(attr(body, "publicly_accessible")) {
                out.push(Lint::new(file, at("publicly_accessible"), "error", "tf-db-public", format!("{kind}.{name}: database raggiungibile da Internet")));
            }
            if is_true(attr(body, "skip_final_snapshot")) {
                out.push(Lint::new(file, at("skip_final_snapshot"), "warning", "tf-db-final-snapshot", format!("{kind}.{name}: nessuno snapshot finale alla distruzione")));
            }
            match number(attr(body, "backup_retention_period")) {
                Some(n) if n < 1.0 => out.push(Lint::new(file, at("backup_retention_period"), "warning", "tf-db-backup", format!("{kind}.{name}: backup automatici disattivati"))),
                None if attr(body, "backup_retention_period").is_none() => out.push(Lint::new(file, line, "info", "tf-db-backup", format!("{kind}.{name}: backup_retention_period non dichiarato (default del provider)"))),
                _ => {}
            }
            if !is_true(attr(body, "storage_encrypted")) {
                out.push(Lint::new(file, line, "warning", "tf-db-encryption", format!("{kind}.{name}: storage_encrypted non attivo")));
            }
            if *kind == "aws_db_instance" && !is_true(attr(body, "multi_az")) {
                out.push(Lint::new(file, line, "info", "tf-db-multi-az", format!("{kind}.{name}: istanza singola (multi_az non attivo): valutare rispetto a criticità e RTO")));
            }
        }
        ("resource", ["aws_security_group", name]) => {
            for ingress in body.blocks().filter(|x| x.identifier.as_str() == "ingress") {
                open_ingress(file, text, line, &format!("aws_security_group.{name}"), &ingress.body, out);
            }
        }
        ("resource", ["aws_security_group_rule", name]) if string(attr(body, "type")) == Some("ingress") => {
            open_ingress(file, text, line, &format!("aws_security_group_rule.{name}"), body, out);
        }
        ("resource", ["aws_vpc_security_group_ingress_rule", name]) => {
            open_ingress(file, text, line, &format!("aws_vpc_security_group_ingress_rule.{name}"), body, out);
        }
        ("resource", ["aws_eks_cluster", name]) => {
            let public = body.blocks().find(|x| x.identifier.as_str() == "vpc_config").map(|v| {
                let explicit = attr(&v.body, "endpoint_public_access");
                (explicit.is_none() || is_true(explicit)) && attr(&v.body, "public_access_cidrs").is_none()
            });
            if public == Some(true) {
                out.push(Lint::new(file, at("vpc_config"), "warning", "tf-eks-public-endpoint", format!("aws_eks_cluster.{name}: API server pubblico (default) senza public_access_cidrs")));
            }
        }
        _ => {}
    }
}

fn open_ingress(file: &str, text: &str, from: usize, address: &str, body: &Body, out: &mut Vec<Lint>) {
    let world = |e: Option<&Expression>| match e {
        Some(Expression::Array(items)) => items.iter().any(|i| string(Some(i)) == Some("0.0.0.0/0") || string(Some(i)) == Some("::/0")),
        Some(Expression::String(s)) => s == "0.0.0.0/0" || s == "::/0",
        _ => false,
    };
    let open = world(attr(body, "cidr_blocks")) || world(attr(body, "cidr_ipv4")) || world(attr(body, "ipv6_cidr_blocks")) || world(attr(body, "cidr_ipv6"));
    let port = number(attr(body, "from_port"));
    if open && !matches!(port, Some(p) if p == 80.0 || p == 443.0) {
        let what = port.map_or("tutte le porte".to_string(), |p| format!("porta {p}"));
        let line = ["cidr_blocks", "cidr_ipv4", "ipv6_cidr_blocks", "cidr_ipv6"].iter().map(|k| attr_line(text, from, k)).find(|l| *l != from).unwrap_or(from);
        out.push(Lint::new(file, line, "warning", "tf-open-ingress", format!("{address}: ingresso da Internet su {what}")));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const VERSIONS: &str = "terraform {\n  required_version = \">= 1.10\"\n  required_providers {\n    aws = {\n      source  = \"hashicorp/aws\"\n      version = \"~> 6.0\"\n    }\n  }\n  backend \"s3\" {\n    bucket       = \"<state-bucket>\"\n    key          = \"app/terraform.tfstate\"\n    region       = \"eu-south-1\"\n    use_lockfile = true\n    encrypt      = true\n  }\n}\n";
    const MAIN: &str = "provider \"aws\" {\n  region = var.region\n}\n\nvariable \"region\" {\n  type = string\n}\n\nlocals {\n  name = \"orders-${var.region}\"\n}\n\nmodule \"vpc\" {\n  source  = \"terraform-aws-modules/vpc/aws\"\n  version = \"~> 6.0\"\n  name    = local.name\n}\n\nresource \"aws_db_instance\" \"main\" {\n  identifier              = local.name\n  db_subnet_group_name    = module.vpc.database_subnet_group_name\n  backup_retention_period = 7\n  storage_encrypted       = true\n  multi_az                = true\n  password                = var.db_password\n}\n\nvariable \"db_password\" {\n  type      = string\n  sensitive = true\n}\n\noutput \"db\" {\n  value = aws_db_instance.main.address\n}\n";

    fn files(main: &str) -> Vec<(String, String)> {
        vec![("tf/versions.tf".into(), VERSIONS.into()), ("tf/main.tf".into(), main.into())]
    }

    #[test]
    fn module_inventory_and_graph() {
        let (m, findings) = analyze("tf", &files(MAIN));
        assert!(findings.is_empty(), "{findings:#?}");
        assert_eq!(m.backend.as_deref(), Some("s3"));
        assert_eq!(m.providers, vec![("aws".into(), "hashicorp/aws".into(), "~> 6.0".into())]);
        let get = |a: &str| m.blocks.iter().find(|b| b.address == a).unwrap_or_else(|| panic!("{a}: {:?}", m.blocks));
        assert_eq!(get("aws_db_instance.main").refs, vec!["local.name", "module.vpc", "var.db_password"]);
        assert_eq!(get("output.db").refs, vec!["aws_db_instance.main"]);
        assert_eq!(get("local.name").refs, vec!["var.region"]);
        assert_eq!(get("aws_db_instance.main").line, 19);
        assert_eq!(get("local.name").line, 10);
    }

    #[test]
    fn rules_find_risky_configuration_with_lines() {
        let bad = MAIN
            .replace("  version = \"~> 6.0\"\n  name", "  name")
            .replace("backup_retention_period = 7", "backup_retention_period = 0\n  publicly_accessible = true")
            .replace("  sensitive = true\n", "")
            + "resource \"aws_security_group\" \"db\" {\n  ingress {\n    from_port   = 5432\n    to_port     = 5432\n    protocol    = \"tcp\"\n    cidr_blocks = [\"0.0.0.0/0\"]\n  }\n}\n";
        let versions = VERSIONS.replace("    use_lockfile = true\n", "");
        let (_, findings) = analyze("tf", &[("tf/versions.tf".into(), versions), ("tf/main.tf".into(), bad)]);
        let rules: Vec<_> = findings.iter().map(|f| (f.rule.as_str(), f.line)).collect();
        for expected in [("tf-module-version", 14), ("tf-db-backup", 21), ("tf-db-public", 22), ("tf-sensitive-variable", 28), ("tf-open-ingress", 40), ("tf-state-locking", 9)] {
            assert!(rules.contains(&expected), "{expected:?} in {rules:?}");
        }
    }

    #[test]
    fn missing_versions_parse_errors_and_secret_defaults() {
        let (_, findings) = analyze("tf", &[("tf/main.tf".into(), MAIN.into())]);
        let rules: Vec<_> = findings.iter().map(|f| f.rule.as_str()).collect();
        assert!(rules.contains(&"tf-required-version") && rules.contains(&"tf-provider-version") && rules.contains(&"tf-backend"), "{rules:?}");
        let (_, findings) = analyze("tf", &[("tf/main.tf".into(), "resource \"x\" {\n  a = \n}\n".into())]);
        assert_eq!(findings[0].rule, "hcl");
        let found = secret_defaults("v.tf", "variable \"api_token\" {\n  default = \"abcd1234\"\n}\nvariable \"region\" {\n  default = \"eu-south-1\"\n}\n");
        assert_eq!(found.iter().map(|f| f.line).collect::<Vec<_>>(), vec![2]);
        assert!(mentions("x = aws_a.b.id", "aws_a.b") && !mentions("x = aws_a.bc", "aws_a.b") && !mentions("data.aws_a.b", "aws_a.b"));
    }
}
