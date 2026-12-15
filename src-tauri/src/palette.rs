//! Architecture component palette (SPEC §4.13): declarative, versioned, bundled with the app.
//! A diagram node may name a palette component; its typed properties are checked here.

use include_dir::{include_dir, Dir};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::collections::HashSet;
use std::sync::LazyLock;

static FILES: Dir = include_dir!("$CARGO_MANIFEST_DIR/../content/components");

#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum PropertyType {
    Text,
    Number,
    Bool,
    Enum,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Property {
    pub key: String,
    pub label: String,
    #[serde(rename = "type")]
    pub kind: PropertyType,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub options: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max: Option<f64>,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Component {
    pub id: String,
    pub title: String,
    /// Default C4 element type; the editor falls back to what the view's level allows.
    pub element_type: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub asset_type: Option<String>,
    pub technology: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    /// Command Studio technologies that apply to this component.
    #[serde(default)]
    pub commands: Vec<String>,
    #[serde(default)]
    pub properties: Vec<Property>,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Category {
    pub category: String,
    pub title: String,
    pub version: u32,
    pub components: Vec<Component>,
}

static PALETTE: LazyLock<Result<Vec<Category>, String>> = LazyLock::new(load);

fn load() -> Result<Vec<Category>, String> {
    let mut files: Vec<_> = FILES.files().filter(|f| f.path().extension().is_some_and(|e| e == "yaml")).collect();
    files.sort_by_key(|f| f.path());
    let mut out = vec![];
    for f in files {
        let name = f.path().display().to_string();
        let text = f.contents_utf8().ok_or_else(|| format!("{name}: non UTF-8"))?;
        out.push(serde_norway::from_str::<Category>(text).map_err(|e| format!("{name}: {e}"))?);
    }
    validate(&out)?;
    Ok(out)
}

fn validate(categories: &[Category]) -> Result<(), String> {
    let techs: HashSet<&str> = crate::commands::catalog()?.iter().map(|t| t.tech.as_str()).collect();
    let mut cats = HashSet::new();
    let mut ids = HashSet::new();
    for c in categories {
        if !cats.insert(c.category.as_str()) || c.version == 0 {
            return Err(format!("categoria duplicata o senza versione: {}", c.category));
        }
        for comp in &c.components {
            let at = format!("componente {}", comp.id);
            if !crate::edit::safe_id(&comp.id) || !ids.insert(comp.id.as_str()) {
                return Err(format!("{at}: id non valido o duplicato"));
            }
            if !["system", "container", "component"].contains(&comp.element_type.as_str()) {
                return Err(format!("{at}: element_type {} non ammesso", comp.element_type));
            }
            if comp.asset_type.as_deref().is_some_and(|t| !crate::doc::ASSET_TYPES.contains(&t)) {
                return Err(format!("{at}: asset_type non valido"));
            }
            if let Some(t) = comp.commands.iter().find(|t| !techs.contains(t.as_str())) {
                return Err(format!("{at}: tecnologia comandi sconosciuta {t}"));
            }
            let mut keys = HashSet::new();
            for p in &comp.properties {
                if p.key.is_empty() || !p.key.bytes().all(|b| b.is_ascii_lowercase() || b == b'_') || !keys.insert(p.key.as_str()) {
                    return Err(format!("{at}: proprietà {} non valida o duplicata", p.key));
                }
                if (p.kind == PropertyType::Enum) == p.options.is_empty() {
                    return Err(format!("{at}.{}: options solo e sempre per enum", p.key));
                }
                if p.kind != PropertyType::Number && (p.min.is_some() || p.max.is_some()) || p.min.zip(p.max).is_some_and(|(a, b)| a > b) {
                    return Err(format!("{at}.{}: min/max solo per number, min ≤ max", p.key));
                }
            }
        }
    }
    Ok(())
}

pub fn palette() -> Result<&'static [Category], String> {
    PALETTE.as_deref().map_err(Clone::clone)
}

pub fn component(id: &str) -> Option<&'static Component> {
    palette().ok()?.iter().flat_map(|c| &c.components).find(|c| c.id == id)
}

/// Errors for a node's `component` and `properties`. Without a component there are no typed properties.
pub fn check_node(prefix: &str, component: Option<&str>, properties: Option<&Value>) -> Vec<String> {
    let mut errors = vec![];
    let props = match properties {
        None | Some(Value::Null) => &Map::new(),
        Some(Value::Object(m)) => m,
        Some(_) => return vec![format!("{prefix}.properties deve essere una mappa")],
    };
    let Some(id) = component else {
        if !props.is_empty() {
            errors.push(format!("{prefix}.properties richiede un componente della palette"));
        }
        return errors;
    };
    let Some(comp) = self::component(id) else {
        return vec![format!("{prefix}.component sconosciuto: {id}")];
    };
    for (key, value) in props {
        let Some(p) = comp.properties.iter().find(|p| &p.key == key) else {
            errors.push(format!("{prefix}.properties.{key} non previsto per {}", comp.title));
            continue;
        };
        let ok = match (p.kind, value) {
            (PropertyType::Text, Value::String(s)) => s.chars().count() <= 200 && !s.chars().any(char::is_control),
            (PropertyType::Enum, Value::String(s)) => p.options.contains(s),
            (PropertyType::Bool, Value::Bool(_)) => true,
            (PropertyType::Number, Value::Number(n)) => n.as_f64().is_some_and(|n| n.is_finite() && p.min.is_none_or(|m| n >= m) && p.max.is_none_or(|m| n <= m)),
            _ => false,
        };
        if !ok {
            errors.push(format!("{prefix}.properties.{key} non valido per {}", p.label));
        }
    }
    errors
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn bundled_palette_is_valid_and_covers_the_spec_categories() {
        let p = palette().unwrap();
        let cats: Vec<_> = p.iter().map(|c| c.category.as_str()).collect();
        assert_eq!(cats, ["infrastructure", "kubernetes", "application", "data", "platform", "observability-security"]);
        let count: usize = p.iter().map(|c| c.components.len()).sum();
        assert!(count >= 95, "{count}");
        for id in ["aws-eks", "aws-rds", "postgresql-primary", "mongodb-replica-set", "rabbitmq-cluster", "k8s-deployment", "nodejs-api", "vault", "dr-site"] {
            assert!(component(id).is_some(), "{id}");
        }
        // Shared property lists (YAML anchors) resolve.
        assert_eq!(component("k8s-statefulset").unwrap().properties.len(), component("k8s-deployment").unwrap().properties.len());
    }

    #[test]
    fn node_properties_are_typed_by_the_component() {
        let ok = json!({"version": "16", "port": 5432, "wal_archiving": true, "backup_tool": "pgbackrest"});
        assert!(check_node("n", Some("postgresql-primary"), Some(&ok)).is_empty());
        for (bad, why) in [
            (json!({"port": 70000}), "out of range"),
            (json!({"port": "5432"}), "wrong type"),
            (json!({"backup_tool": "tar"}), "not an option"),
            (json!({"password": "x"}), "unknown key"),
            (json!({"version": "a\nb"}), "control char"),
        ] {
            assert!(!check_node("n", Some("postgresql-primary"), Some(&bad)).is_empty(), "{why}");
        }
        assert!(!check_node("n", Some("nope"), None).is_empty());
        assert!(!check_node("n", None, Some(&json!({"version": "1"}))).is_empty());
        assert!(check_node("n", None, None).is_empty());
    }
}
