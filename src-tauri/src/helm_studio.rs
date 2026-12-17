//! Helm Studio (Stratum 3.0 M5, WP-5.5, AD-027, SPEC §15):
//!
//! - Release Designer explicitly distinguishing Chart, Release, Application Version, and Kubernetes
//!   Resources, supporting custom charts, official repositories, OCI charts, Chart.yaml dependencies,
//!   per-environment values files, `values.schema.json`, and selective resource generation (never
//!   emitting unused manifests or unsatisfied CRD dependencies silently).
//! - Offline in-process `helm::analyze` + JSON Schema validation on `values.yaml` and environment
//!   overrides, plus optional read-only `helm lint` / `helm template` / `helm show` / `helm search`
//!   when the `helm` CLI is installed (handling Helm 3 and Helm 4 differences honestly).
//! - Lifecycle operations (`install`, `upgrade`, `rollback`, `uninstall`) are GENERATED ONLY with
//!   Context Guard notes — never applied automatically to any cluster (SPEC §15.4, §29.5).

use crate::edit;
use crate::exec;
use crate::helm;
use crate::infra::{Lint, Rendered};
use crate::secrets;
use crate::workspace::io_err;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::Path;
use std::time::Duration;

pub const RELEASES_DIR: &str = "helm-releases";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChartDependency {
    pub name: String,
    pub version: String,
    pub repository: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub condition: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HelmImageConfig {
    pub registry: String,
    pub repository: String,
    pub tag: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub digest: Option<String>,
    pub pull_policy: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HelmResourceToggles {
    /// `Deployment` | `StatefulSet`
    pub workload_kind: String,
    pub service: bool,
    pub ingress: bool,
    pub service_account: bool,
    pub network_policy: bool,
    pub hpa: bool,
    pub pdb: bool,
    pub service_monitor: bool,
    pub prometheus_rule: bool,
    pub notes: bool,
    pub tests: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HelmReleaseSpec {
    pub id: String,
    pub release_name: String,
    pub chart_name: String,
    pub chart_version: String,
    pub app_version: String,
    /// `custom` | `repository` | `oci`
    pub source_kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub repository_url: Option<String>,
    pub namespace: String,
    /// `lab` | `dev` | `staging` | `prod`
    pub environment: String,
    /// `v3` | `v4`
    pub helm_version_target: String,
    #[serde(default)]
    pub dependencies: Vec<ChartDependency>,
    pub image: HelmImageConfig,
    pub replica_count: u32,
    pub container_port: u16,
    pub health_path: String,
    pub service_type: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ingress_host: Option<String>,
    #[serde(default)]
    pub secret_refs: Vec<String>,
    pub resources: HelmResourceToggles,
    /// Extra environment override files: key = env name (`dev`, `staging`, `prod`), value = YAML content.
    #[serde(default)]
    pub env_values: BTreeMap<String, String>,
    pub validation_status: String,
    pub deployment_status: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub linked_architecture: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub linked_docker_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HelmChartFile {
    pub path: String,
    pub language: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct HelmCliInfo {
    pub installed: bool,
    pub version_raw: Option<String>,
    pub major: Option<u32>,
    pub diff_plugin: bool,
    pub helm_v3_v4_notes: Vec<String>,
}

#[derive(Debug, Serialize)]
pub struct HelmValidationReport {
    pub passed: bool,
    pub in_process_findings: Vec<Lint>,
    pub schema_errors: Vec<String>,
    pub crd_warnings: Vec<String>,
    pub rendered: Vec<Rendered>,
    pub cli_lint_status: String, // passed | failed | not-executed
    pub cli_lint_output: String,
    pub cli_template_status: String, // passed | failed | not-executed
    pub cli_template_output: String,
    pub helm_version: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct LifecycleCommand {
    pub id: String,
    pub title: String,
    pub risk: &'static str, // read-only | write | destructive
    pub bash: String,
    pub powershell: String,
    pub notes: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct HelmReleaseDetail {
    pub spec: HelmReleaseSpec,
    pub files: Vec<HelmChartFile>,
    pub commands: Vec<LifecycleCommand>,
}

// ------------------------------------------------------------------ Validation & Helpers

fn valid_dns_label(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 53
        && s.starts_with(|c: char| c.is_ascii_lowercase())
        && !s.ends_with('-')
        && s.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
}

fn check_release_spec(spec: &HelmReleaseSpec) -> Result<(), String> {
    if !edit::safe_id(&spec.id) {
        return Err("id release non valido: ammessi solo lettere, cifre e '-'".into());
    }
    if !valid_dns_label(&spec.release_name) {
        return Err("release_name non valido (DNS-1123: minuscole, cifre e '-', max 53)".into());
    }
    if !valid_dns_label(&spec.chart_name) {
        return Err("chart_name non valido (DNS-1123: minuscole, cifre e '-', max 53)".into());
    }
    if !valid_dns_label(&spec.namespace) {
        return Err("namespace non valido (DNS-1123)".into());
    }
    if edit::parse_semver(spec.chart_version.split(['-', '+']).next().unwrap_or("")).is_none() {
        return Err(format!("chart_version '{}' deve essere semver x.y.z", spec.chart_version));
    }
    if spec.app_version.trim().is_empty() || spec.app_version.len() > 64 {
        return Err("app_version obbligatoria (max 64 caratteri)".into());
    }
    if !matches!(spec.source_kind.as_str(), "custom" | "repository" | "oci") {
        return Err(format!("source_kind '{}' non supportato", spec.source_kind));
    }
    if let Some(repo) = spec.repository_url.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let ok = match spec.source_kind.as_str() {
            "oci" => repo.starts_with("oci://"),
            "repository" => repo.starts_with("https://"),
            _ => repo.starts_with("https://") || repo.starts_with("oci://"),
        };
        if !ok || repo.chars().any(|c| c.is_whitespace() || c.is_control()) {
            return Err(format!("repository_url non valido per '{}': '{repo}'", spec.source_kind));
        }
    }
    if !matches!(spec.environment.as_str(), "lab" | "dev" | "staging" | "prod") {
        return Err(format!("ambiente non valido: '{}'", spec.environment));
    }
    if !matches!(spec.helm_version_target.as_str(), "v3" | "v4") {
        return Err(format!("target Helm non valido: '{}'", spec.helm_version_target));
    }
    if !matches!(spec.resources.workload_kind.as_str(), "Deployment" | "StatefulSet") {
        return Err("workload_kind deve essere Deployment o StatefulSet".into());
    }
    if spec.image.repository.trim().is_empty() || spec.image.tag.trim().is_empty() {
        return Err("image.repository e image.tag sono obbligatori".into());
    }
    if spec.image.tag.trim().eq_ignore_ascii_case("latest") {
        return Err("evita il tag ':latest' in una release Helm: fissa versione o digest".into());
    }
    if let Some(d) = spec.image.digest.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let hex = d.strip_prefix("sha256:").unwrap_or("");
        if hex.len() != 64 || !hex.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err("image.digest deve essere sha256:<64 caratteri hex>".into());
        }
    }
    for sref in &spec.secret_refs {
        if !valid_dns_label(sref) {
            return Err(format!("nome Secret non valido: '{sref}' (solo nomi Kubernetes, mai valori)"));
        }
    }
    for dep in &spec.dependencies {
        if !valid_dns_label(&dep.name) || dep.version.trim().is_empty() {
            return Err(format!("dipendenza chart '{}' non valida", dep.name));
        }
        if !(dep.repository.starts_with("https://") || dep.repository.starts_with("oci://") || dep.repository.starts_with("file://")) {
            return Err(format!("repository dipendenza '{}' deve iniziare con https://, oci:// o file://", dep.name));
        }
    }
    for (env_name, yaml_text) in &spec.env_values {
        let hits = secrets::scan(&format!("values-{env_name}.yaml"), yaml_text);
        if !hits.is_empty() {
            return Err(format!("segreto rilevato in values-{env_name}.yaml (riga {}): {}", hits[0].line, hits[0].message));
        }
    }
    Ok(())
}

pub fn default_release_spec(name: &str) -> HelmReleaseSpec {
    let slug = crate::docker_studio::safe_slug(name);
    let mut env_values = BTreeMap::new();
    env_values.insert("dev".into(), "replicaCount: 1\n".into());
    env_values.insert("staging".into(), "replicaCount: 2\n".into());
    env_values.insert("prod".into(), "replicaCount: 3\npdb:\n  minAvailable: 2\n".into());

    HelmReleaseSpec {
        id: format!("rel-{slug}"),
        release_name: slug.clone(),
        chart_name: slug.clone(),
        chart_version: "0.1.0".into(),
        app_version: "0.1.0".into(),
        source_kind: "custom".into(),
        repository_url: None,
        namespace: "application".into(),
        environment: "dev".into(),
        helm_version_target: "v4".into(),
        dependencies: vec![],
        image: HelmImageConfig {
            registry: "localhost:5000".into(),
            repository: slug,
            tag: "0.1.0".into(),
            digest: None,
            pull_policy: "IfNotPresent".into(),
        },
        replica_count: 2,
        container_port: 8080,
        health_path: "/health/ready".into(),
        service_type: "ClusterIP".into(),
        ingress_host: None,
        secret_refs: vec![],
        resources: HelmResourceToggles {
            workload_kind: "Deployment".into(),
            service: true,
            ingress: false,
            service_account: true,
            network_policy: true,
            hpa: false,
            pdb: true,
            service_monitor: false,
            prometheus_rule: false,
            notes: true,
            tests: true,
        },
        env_values,
        validation_status: "not-validated".into(),
        deployment_status: "design-only".into(),
        linked_architecture: None,
        linked_docker_id: None,
    }
}

// ------------------------------------------------------------------ Chart Generation (§15.3)

pub fn generate_chart(spec: &HelmReleaseSpec) -> Result<Vec<HelmChartFile>, String> {
    check_release_spec(spec)?;
    let mut files = Vec::new();
    let cname = &spec.chart_name;

    // 1. Chart.yaml
    let mut chart_yaml = format!(
        "apiVersion: v2\nname: {cname}\ndescription: Helm chart generato da Stratum Helm Studio per la release {}\ntype: application\nversion: {}\nappVersion: \"{}\"\n",
        spec.release_name, spec.chart_version, spec.app_version
    );
    if !spec.dependencies.is_empty() {
        chart_yaml.push_str("dependencies:\n");
        for dep in &spec.dependencies {
            chart_yaml.push_str(&format!(
                "  - name: {}\n    version: \"{}\"\n    repository: \"{}\"\n",
                dep.name, dep.version, dep.repository
            ));
            if let Some(cond) = dep.condition.as_deref().filter(|s| !s.trim().is_empty()) {
                chart_yaml.push_str(&format!("    condition: {cond}\n"));
            }
        }
    }
    files.push(HelmChartFile { path: "Chart.yaml".into(), language: "yaml".into(), content: chart_yaml });

    // 2. values.yaml
    let reg = spec.image.registry.trim().trim_end_matches('/');
    let full_repo = if reg.is_empty() {
        spec.image.repository.trim().to_string()
    } else {
        format!("{reg}/{}", spec.image.repository.trim().trim_start_matches('/'))
    };
    let digest_val = spec.image.digest.as_deref().map(str::trim).unwrap_or("");
    let ing_host = spec.ingress_host.as_deref().filter(|s| !s.trim().is_empty()).unwrap_or("app.example.invalid");
    let secret_yaml = if spec.secret_refs.is_empty() {
        "secretRefs: []\n".to_string()
    } else {
        let mut s = String::from("secretRefs:\n");
        for sr in &spec.secret_refs {
            s.push_str(&format!("  - {sr}\n"));
        }
        s
    };

    let values_yaml = format!(
        concat!(
            "# Default values for {cname} (no plaintext secrets)\n",
            "replicaCount: {}\n\n",
            "image:\n",
            "  repository: {full_repo}\n",
            "  tag: \"{}\"\n",
            "  digest: \"{digest_val}\"\n",
            "  pullPolicy: {}\n\n",
            "serviceAccount:\n",
            "  create: {}\n",
            "  name: \"\"\n\n",
            "service:\n",
            "  type: {}\n",
            "  port: {}\n\n",
            "ingress:\n",
            "  enabled: {}\n",
            "  className: nginx\n",
            "  host: {ing_host}\n",
            "  tlsSecretName: {cname}-tls\n\n",
            "health:\n",
            "  path: {}\n\n",
            "resources:\n",
            "  requests:\n",
            "    cpu: 100m\n",
            "    memory: 128Mi\n",
            "  limits:\n",
            "    memory: 256Mi\n\n",
            "autoscaling:\n",
            "  enabled: {}\n",
            "  minReplicas: {}\n",
            "  maxReplicas: {}\n",
            "  targetCPUUtilizationPercentage: 75\n\n",
            "pdb:\n",
            "  enabled: {}\n",
            "  minAvailable: 1\n\n",
            "networkPolicy:\n",
            "  enabled: {}\n\n",
            "monitoring:\n",
            "  serviceMonitor:\n",
            "    enabled: {}\n",
            "    interval: 30s\n",
            "    path: /metrics\n",
            "  prometheusRule:\n",
            "    enabled: {}\n\n",
            "{secret_yaml}",
        ),
        spec.replica_count,
        spec.image.tag.trim(),
        spec.image.pull_policy,
        spec.resources.service_account,
        spec.service_type,
        spec.container_port,
        spec.resources.ingress,
        spec.health_path,
        spec.resources.hpa,
        spec.replica_count.max(2),
        spec.replica_count.max(2) * 3,
        spec.resources.pdb,
        spec.resources.network_policy,
        spec.resources.service_monitor,
        spec.resources.prometheus_rule,
        cname = cname,
        full_repo = full_repo,
        digest_val = digest_val,
        ing_host = ing_host,
        secret_yaml = secret_yaml,
    );
    files.push(HelmChartFile { path: "values.yaml".into(), language: "yaml".into(), content: values_yaml });

    // Per-environment values files
    for (env_name, yaml_body) in &spec.env_values {
        if valid_dns_label(env_name) {
            files.push(HelmChartFile {
                path: format!("values-{env_name}.yaml"),
                language: "yaml".into(),
                content: yaml_body.clone(),
            });
        }
    }

    // 3. values.schema.json (JSON Schema validating key fields)
    let schema = json!({
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "title": format!("{cname} Helm values schema"),
        "type": "object",
        "required": ["replicaCount", "image", "service", "resources"],
        "properties": {
            "replicaCount": { "type": "integer", "minimum": 1, "maximum": 1000 },
            "image": {
                "type": "object",
                "required": ["repository", "tag"],
                "properties": {
                    "repository": { "type": "string", "minLength": 1 },
                    "tag": { "type": "string", "minLength": 1, "not": { "const": "latest" } },
                    "digest": { "type": "string" },
                    "pullPolicy": { "type": "string", "enum": ["Always", "IfNotPresent", "Never"] }
                }
            },
            "service": {
                "type": "object",
                "required": ["type", "port"],
                "properties": {
                    "type": { "type": "string", "enum": ["ClusterIP", "NodePort", "LoadBalancer"] },
                    "port": { "type": "integer", "minimum": 1, "maximum": 65535 }
                }
            },
            "resources": {
                "type": "object",
                "required": ["requests", "limits"]
            },
            "secretRefs": {
                "type": "array",
                "items": { "type": "string", "minLength": 1 }
            }
        }
    });
    files.push(HelmChartFile {
        path: "values.schema.json".into(),
        language: "json".into(),
        content: format!("{}\n", serde_json::to_string_pretty(&schema).unwrap_or_default()),
    });

    // 4. .helmignore
    files.push(HelmChartFile {
        path: ".helmignore".into(),
        language: "plaintext".into(),
        content: ".DS_Store\n.git/\n.gitignore\n*.swp\n*.bak\n*.tmp\n.env\n.env.*\n*.pem\n*.key\n".into(),
    });

    // 5. templates/_helpers.tpl
    let helpers = format!(
        "{{{{- define \"{cname}.name\" -}}}}\n\
{{{{ .Chart.Name | trunc 63 | trimSuffix \"-\" }}}}\n\
{{{{- end -}}}}\n\n\
{{{{- define \"{cname}.fullname\" -}}}}\n\
{{{{ printf \"%s-%s\" .Release.Name .Chart.Name | trunc 63 | trimSuffix \"-\" }}}}\n\
{{{{- end -}}}}\n\n\
{{{{- define \"{cname}.labels\" -}}}}\n\
app.kubernetes.io/name: {{{{ include \"{cname}.name\" . }}}}\n\
app.kubernetes.io/instance: {{{{ .Release.Name }}}}\n\
app.kubernetes.io/version: {{{{ .Chart.AppVersion | quote }}}}\n\
app.kubernetes.io/managed-by: {{{{ .Release.Service }}}}\n\
{{{{- end -}}}}\n\n\
{{{{- define \"{cname}.selectorLabels\" -}}}}\n\
app.kubernetes.io/name: {{{{ include \"{cname}.name\" . }}}}\n\
app.kubernetes.io/instance: {{{{ .Release.Name }}}}\n\
{{{{- end -}}}}\n\n\
{{{{- define \"{cname}.image\" -}}}}\n\
{{{{- if .Values.image.digest -}}}}\n\
{{{{ printf \"%s@%s\" .Values.image.repository .Values.image.digest }}}}\n\
{{{{- else -}}}}\n\
{{{{ printf \"%s:%s\" .Values.image.repository .Values.image.tag }}}}\n\
{{{{- end -}}}}\n\
{{{{- end -}}}}\n"
    );
    files.push(HelmChartFile { path: "templates/_helpers.tpl".into(), language: "plaintext".into(), content: helpers });

    // 6. Primary workload template (Deployment or StatefulSet)
    let sa_line = if spec.resources.service_account {
        format!("      serviceAccountName: {{{{ include \"{cname}.fullname\" . }}}}\n")
    } else {
        String::new()
    };
    let env_from = if spec.secret_refs.is_empty() {
        String::new()
    } else {
        "          {{- if .Values.secretRefs }}\n          envFrom:\n            {{- range .Values.secretRefs }}\n            - secretRef:\n                name: {{ . }}\n            {{- end }}\n          {{- end }}\n".to_string()
    };
    let (wl_file, wl_kind, extra_spec) = if spec.resources.workload_kind == "StatefulSet" {
        ("templates/statefulset.yaml", "StatefulSet", format!("  serviceName: {{{{ include \"{cname}.fullname\" . }}}}\n"))
    } else {
        ("templates/deployment.yaml", "Deployment", String::new())
    };
    let workload_tpl = format!(
        concat!(
            "apiVersion: apps/v1\n",
            "kind: {wl_kind}\n",
            "metadata:\n",
            "  name: {{{{ include \"{cname}.fullname\" . }}}}\n",
            "  labels:\n",
            "    {{{{- include \"{cname}.labels\" . | nindent 4 }}}}\n",
            "spec:\n",
            "{extra_spec}",
            "  replicas: {{{{ .Values.replicaCount }}}}\n",
            "  selector:\n",
            "    matchLabels:\n",
            "      {{{{- include \"{cname}.selectorLabels\" . | nindent 6 }}}}\n",
            "  template:\n",
            "    metadata:\n",
            "      labels:\n",
            "        {{{{- include \"{cname}.selectorLabels\" . | nindent 8 }}}}\n",
            "    spec:\n",
            "{sa_line}",
            "      securityContext:\n",
            "        runAsNonRoot: true\n",
            "        seccompProfile:\n",
            "          type: RuntimeDefault\n",
            "      containers:\n",
            "        - name: {{{{ .Chart.Name }}}}\n",
            "          image: \"{{{{ include \"{cname}.image\" . }}}}\"\n",
            "          imagePullPolicy: {{{{ .Values.image.pullPolicy }}}}\n",
            "          ports:\n",
            "            - name: http\n",
            "              containerPort: {{{{ .Values.service.port }}}}\n",
            "              protocol: TCP\n",
            "{env_from}",
            "          readinessProbe:\n",
            "            httpGet:\n",
            "              path: {{{{ .Values.health.path }}}}\n",
            "              port: http\n",
            "            periodSeconds: 10\n",
            "          livenessProbe:\n",
            "            httpGet:\n",
            "              path: {{{{ .Values.health.path }}}}\n",
            "              port: http\n",
            "            periodSeconds: 15\n",
            "          securityContext:\n",
            "            allowPrivilegeEscalation: false\n",
            "            readOnlyRootFilesystem: true\n",
            "            runAsNonRoot: true\n",
            "            capabilities:\n",
            "              drop:\n",
            "                - ALL\n",
            "          resources:\n",
            "            {{{{- toYaml .Values.resources | nindent 12 }}}}\n",
            "          volumeMounts:\n",
            "            - name: tmp\n",
            "              mountPath: /tmp\n",
            "      volumes:\n",
            "        - name: tmp\n",
            "          emptyDir: {{}}\n",
        ),
        wl_kind = wl_kind,
        cname = cname,
        extra_spec = extra_spec,
        sa_line = sa_line,
        env_from = env_from,
    );
    files.push(HelmChartFile { path: wl_file.into(), language: "yaml".into(), content: workload_tpl });

    // 7. Optional resources — ONLY emitted when selected (§15.3)
    if spec.resources.service {
        files.push(HelmChartFile {
            path: "templates/service.yaml".into(),
            language: "yaml".into(),
            content: format!(
                "apiVersion: v1\nkind: Service\nmetadata:\n  name: {{{{ include \"{cname}.fullname\" . }}}}\n  labels:\n    {{{{- include \"{cname}.labels\" . | nindent 4 }}}}\nspec:\n  type: {{{{ .Values.service.type }}}}\n  ports:\n    - port: {{{{ .Values.service.port }}}}\n      targetPort: http\n      protocol: TCP\n      name: http\n  selector:\n    {{{{- include \"{cname}.selectorLabels\" . | nindent 4 }}}}\n"
            ),
        });
    }

    if spec.resources.service_account {
        files.push(HelmChartFile {
            path: "templates/serviceaccount.yaml".into(),
            language: "yaml".into(),
            content: format!(
                "{{{{- if .Values.serviceAccount.create -}}}}\napiVersion: v1\nkind: ServiceAccount\nmetadata:\n  name: {{{{ include \"{cname}.fullname\" . }}}}\n  labels:\n    {{{{- include \"{cname}.labels\" . | nindent 4 }}}}\nautomountServiceAccountToken: false\n{{{{- end -}}}}\n"
            ),
        });
    }

    if spec.resources.ingress {
        files.push(HelmChartFile {
            path: "templates/ingress.yaml".into(),
            language: "yaml".into(),
            content: format!(
                "{{{{- if .Values.ingress.enabled -}}}}\napiVersion: networking.k8s.io/v1\nkind: Ingress\nmetadata:\n  name: {{{{ include \"{cname}.fullname\" . }}}}\n  labels:\n    {{{{- include \"{cname}.labels\" . | nindent 4 }}}}\nspec:\n  ingressClassName: {{{{ .Values.ingress.className }}}}\n  tls:\n    - hosts:\n        - {{{{ .Values.ingress.host }}}}\n      secretName: {{{{ .Values.ingress.tlsSecretName }}}}\n  rules:\n    - host: {{{{ .Values.ingress.host }}}}\n      http:\n        paths:\n          - path: /\n            pathType: Prefix\n            backend:\n              service:\n                name: {{{{ include \"{cname}.fullname\" . }}}}\n                port:\n                  name: http\n{{{{- end -}}}}\n"
            ),
        });
    }

    if spec.resources.network_policy {
        files.push(HelmChartFile {
            path: "templates/networkpolicy.yaml".into(),
            language: "yaml".into(),
            content: format!(
                "{{{{- if .Values.networkPolicy.enabled -}}}}\napiVersion: networking.k8s.io/v1\nkind: NetworkPolicy\nmetadata:\n  name: {{{{ include \"{cname}.fullname\" . }}}}-ingress\n  labels:\n    {{{{- include \"{cname}.labels\" . | nindent 4 }}}}\nspec:\n  podSelector:\n    matchLabels:\n      {{{{- include \"{cname}.selectorLabels\" . | nindent 6 }}}}\n  policyTypes:\n    - Ingress\n  ingress:\n    - ports:\n        - port: http\n          protocol: TCP\n{{{{- end -}}}}\n"
            ),
        });
    }

    if spec.resources.hpa {
        files.push(HelmChartFile {
            path: "templates/hpa.yaml".into(),
            language: "yaml".into(),
            content: format!(
                "{{{{- if .Values.autoscaling.enabled -}}}}\napiVersion: autoscaling/v2\nkind: HorizontalPodAutoscaler\nmetadata:\n  name: {{{{ include \"{cname}.fullname\" . }}}}\n  labels:\n    {{{{- include \"{cname}.labels\" . | nindent 4 }}}}\nspec:\n  scaleTargetRef:\n    apiVersion: apps/v1\n    kind: {wl_kind}\n    name: {{{{ include \"{cname}.fullname\" . }}}}\n  minReplicas: {{{{ .Values.autoscaling.minReplicas }}}}\n  maxReplicas: {{{{ .Values.autoscaling.maxReplicas }}}}\n  metrics:\n    - type: Resource\n      resource:\n        name: cpu\n        target:\n          type: Utilization\n          averageUtilization: {{{{ .Values.autoscaling.targetCPUUtilizationPercentage }}}}\n{{{{- end -}}}}\n"
            ),
        });
    }

    if spec.resources.pdb {
        files.push(HelmChartFile {
            path: "templates/pdb.yaml".into(),
            language: "yaml".into(),
            content: format!(
                "{{{{- if .Values.pdb.enabled -}}}}\napiVersion: policy/v1\nkind: PodDisruptionBudget\nmetadata:\n  name: {{{{ include \"{cname}.fullname\" . }}}}\n  labels:\n    {{{{- include \"{cname}.labels\" . | nindent 4 }}}}\nspec:\n  minAvailable: {{{{ .Values.pdb.minAvailable }}}}\n  selector:\n    matchLabels:\n      {{{{- include \"{cname}.selectorLabels\" . | nindent 6 }}}}\n{{{{- end -}}}}\n"
            ),
        });
    }

    if spec.resources.service_monitor {
        files.push(HelmChartFile {
            path: "templates/servicemonitor.yaml".into(),
            language: "yaml".into(),
            content: format!(
                "{{{{- if .Values.monitoring.serviceMonitor.enabled -}}}}\napiVersion: monitoring.coreos.com/v1\nkind: ServiceMonitor\nmetadata:\n  name: {{{{ include \"{cname}.fullname\" . }}}}\n  labels:\n    {{{{- include \"{cname}.labels\" . | nindent 4 }}}}\nspec:\n  selector:\n    matchLabels:\n      {{{{- include \"{cname}.selectorLabels\" . | nindent 6 }}}}\n  endpoints:\n    - port: http\n      path: {{{{ .Values.monitoring.serviceMonitor.path }}}}\n      interval: {{{{ .Values.monitoring.serviceMonitor.interval }}}}\n{{{{- end -}}}}\n"
            ),
        });
    }

    if spec.resources.prometheus_rule {
        files.push(HelmChartFile {
            path: "templates/prometheusrule.yaml".into(),
            language: "yaml".into(),
            content: format!(
                "{{{{- if .Values.monitoring.prometheusRule.enabled -}}}}\napiVersion: monitoring.coreos.com/v1\nkind: PrometheusRule\nmetadata:\n  name: {{{{ include \"{cname}.fullname\" . }}}}\n  labels:\n    {{{{- include \"{cname}.labels\" . | nindent 4 }}}}\nspec:\n  groups:\n    - name: {{{{ include \"{cname}.fullname\" . }}}}.rules\n      rules:\n        - alert: HighPodRestarts\n          expr: increase(kube_pod_container_status_restarts_total{{pod=~\"{{{{ include \"{cname}.fullname\" . }}}}.*\"}}[15m]) > 3\n          for: 5m\n          labels:\n            severity: warning\n          annotations:\n            summary: \"Riavvii frequenti su {{{{ include \"{cname}.fullname\" . }}}}\"\n{{{{- end -}}}}\n"
            ),
        });
    }

    if spec.resources.notes {
        files.push(HelmChartFile {
            path: "templates/NOTES.txt".into(),
            language: "plaintext".into(),
            content: format!(
                "Release {{{{ .Release.Name }}}} (chart {{{{ .Chart.Name }}}} {{{{ .Chart.Version }}}} · appVersion {{{{ .Chart.AppVersion }}}})\nNamespace: {{{{ .Release.Namespace }}}}\nVerifica rollout:\n  kubectl -n {{{{ .Release.Namespace }}}} rollout status {}/{cname}\n",
                wl_kind.to_ascii_lowercase()
            ),
        });
    }

    if spec.resources.tests {
        files.push(HelmChartFile {
            path: "templates/tests/test-connection.yaml".into(),
            language: "yaml".into(),
            content: format!(
                "apiVersion: v1\nkind: Pod\nmetadata:\n  name: \"{{{{ include \"{cname}.fullname\" . }}}}-test-connection\"\n  labels:\n    {{{{- include \"{cname}.labels\" . | nindent 4 }}}}\n  annotations:\n    \"helm.sh/hook\": test\nspec:\n  restartPolicy: Never\n  securityContext:\n    runAsNonRoot: true\n    runAsUser: 65534\n    seccompProfile:\n      type: RuntimeDefault\n  containers:\n    - name: wget\n      image: busybox:1.37\n      command: ['wget']\n      args: ['-qO-', 'http://{{{{ include \"{cname}.fullname\" . }}}}:{{{{ .Values.service.port }}}}{{{{ .Values.health.path }}}}']\n      securityContext:\n        allowPrivilegeEscalation: false\n        readOnlyRootFilesystem: true\n        capabilities:\n          drop: [ALL]\n"
            ),
        });
    }

    Ok(files)
}

// ------------------------------------------------------------------ Schema & CLI Validation (§15.4)

pub fn cli_info() -> HelmCliInfo {
    let ver = exec::run("helm", &["version".into(), "--short".into()], None, &[], Duration::from_secs(5))
        .ok()
        .filter(|o| o.code == Some(0))
        .map(|o| o.stdout.trim().to_string())
        .filter(|s| !s.is_empty());

    let major = ver
        .as_deref()
        .and_then(|v| v.trim_start_matches('v').split('.').next())
        .and_then(|n| n.parse::<u32>().ok());

    let diff_plugin = ver.is_some()
        && exec::run("helm", &["plugin".into(), "list".into()], None, &[], Duration::from_secs(5))
            .is_ok_and(|o| o.code == Some(0) && o.stdout.lines().any(|l| l.split_whitespace().next() == Some("diff")));

    let helm_v3_v4_notes = vec![
        "Helm 3: usa Three-Way Strategic Merge Patch per gli upgrade e `--atomic` per il rollback automatico su fallimento.".into(),
        "Helm 4: supporta Server-Side Apply e watcher di stato migliorati (`--wait` con kstatus); alcuni flag legacy di Helm 3 (es. plugin v1 non migrati o `--force` su campi immutabili) si comportano diversamente — verifica sempre con `helm version` e `--dry-run`.".into(),
        "OCI Registry: sia Helm 3.8+ sia Helm 4 supportano `oci://` nativamente senza `helm repo add`.".into(),
    ];

    HelmCliInfo {
        installed: ver.is_some(),
        version_raw: ver,
        major,
        diff_plugin,
        helm_v3_v4_notes,
    }
}

fn validate_values_against_schema(values_yaml: &str, schema_json: &str) -> Vec<String> {
    let mut errors = Vec::new();
    let schema: Value = match serde_json::from_str(schema_json) {
        Ok(v) => v,
        Err(e) => return vec![format!("values.schema.json non valido: {e}")],
    };
    let values: Value = match serde_norway::from_str(values_yaml) {
        Ok(v) => v,
        Err(e) => return vec![format!("values.yaml non valido: {e}")],
    };
    let Some(obj) = values.as_object() else {
        return vec!["values.yaml deve essere una mappa YAML".into()];
    };
    for req in schema["required"].as_array().into_iter().flatten().filter_map(Value::as_str) {
        if !obj.contains_key(req) {
            errors.push(format!("values.schema.json: proprietà obbligatoria mancante '{req}'"));
        }
    }
    if let Some(rc) = obj.get("replicaCount") {
        match rc.as_i64() {
            Some(n) if (1..=1000).contains(&n) => {}
            _ => errors.push("values.schema.json: replicaCount deve essere un intero tra 1 e 1000".into()),
        }
    }
    if let Some(img) = obj.get("image").and_then(Value::as_object) {
        if img.get("repository").and_then(Value::as_str).is_none_or(|s| s.trim().is_empty()) {
            errors.push("values.schema.json: image.repository obbligatorio".into());
        }
        match img.get("tag").and_then(Value::as_str) {
            None | Some("") => errors.push("values.schema.json: image.tag obbligatorio".into()),
            Some(t) if t.eq_ignore_ascii_case("latest") => errors.push("values.schema.json: image.tag non può essere 'latest'".into()),
            _ => {}
        }
        if let Some(pp) = img.get("pullPolicy").and_then(Value::as_str) {
            if !matches!(pp, "Always" | "IfNotPresent" | "Never") {
                errors.push(format!("values.schema.json: image.pullPolicy '{pp}' non ammesso"));
            }
        }
    }
    if let Some(svc) = obj.get("service").and_then(Value::as_object) {
        if let Some(st) = svc.get("type").and_then(Value::as_str) {
            if !matches!(st, "ClusterIP" | "NodePort" | "LoadBalancer") {
                errors.push(format!("values.schema.json: service.type '{st}' non ammesso"));
            }
        }
        if let Some(p) = svc.get("port").and_then(Value::as_i64) {
            if !(1..=65535).contains(&p) {
                errors.push("values.schema.json: service.port deve essere 1–65535".into());
            }
        }
    }
    errors
}

pub fn validate_and_render(
    workspace: &Path,
    spec: &HelmReleaseSpec,
    files: &[HelmChartFile],
    run_cli: bool,
) -> Result<HelmValidationReport, String> {
    check_release_spec(spec)?;
    let mut in_process_findings = Vec::new();
    let mut schema_errors = Vec::new();
    let mut crd_warnings = Vec::new();

    for f in files {
        for hit in secrets::scan(&f.path, &f.content) {
            in_process_findings.push(Lint::new(&f.path, hit.line, "error", "secret", format!("Possibile segreto: {}", hit.message)));
        }
    }

    if spec.resources.service_monitor {
        crd_warnings.push("ServiceMonitor richiede il CRD `monitoring.coreos.com/v1` (kube-prometheus-stack / Prometheus Operator) installato sul cluster.".into());
    }
    if spec.resources.prometheus_rule {
        crd_warnings.push("PrometheusRule richiede il CRD `monitoring.coreos.com/v1` (Prometheus Operator) installato sul cluster.".into());
    }

    if let (Some(vals), Some(sch)) = (
        files.iter().find(|f| f.path == "values.yaml"),
        files.iter().find(|f| f.path == "values.schema.json"),
    ) {
        schema_errors.extend(validate_values_against_schema(&vals.content, &sch.content));
    }

    let unit = spec.chart_name.as_str();
    let prefixed: Vec<(String, String)> = files.iter().map(|f| (format!("{unit}/{}", f.path), f.content.clone())).collect();
    let (mut helm_lints, rendered) = helm::analyze(unit, &prefixed);
    in_process_findings.append(&mut helm_lints);

    let mut cli_lint_status = "not-executed".to_string();
    let mut cli_lint_output = "Controllo CLI non richiesto o `helm` non installato.".to_string();
    let mut cli_template_status = "not-executed".to_string();
    let mut cli_template_output = "Render CLI non richiesto o `helm` non installato.".to_string();
    let mut helm_version = None;

    if run_cli {
        let info = cli_info();
        helm_version = info.version_raw.clone();
        if info.installed {
            let tmp_base = workspace.join(".stratum").join("tmp-helm").join(format!("{}-{}", spec.id, std::process::id()));
            let chart_dir = tmp_base.join(&spec.chart_name);
            let _ = fs::remove_dir_all(&tmp_base);
            fs::create_dir_all(&chart_dir).map_err(io_err)?;
            let run_res = (|| -> Result<(), String> {
                for f in files {
                    if f.path.contains("..") || f.path.starts_with('/') {
                        return Err(format!("percorso file chart non sicuro: {}", f.path));
                    }
                    let target = chart_dir.join(&f.path);
                    if let Some(p) = target.parent() {
                        fs::create_dir_all(p).map_err(io_err)?;
                    }
                    fs::write(&target, &f.content).map_err(io_err)?;
                }
                let env_file = format!("values-{}.yaml", spec.environment);
                let has_env_file = chart_dir.join(&env_file).is_file();

                let mut lint_args = vec!["lint".into(), chart_dir.to_string_lossy().to_string()];
                if has_env_file {
                    lint_args.push("-f".into());
                    lint_args.push(chart_dir.join(&env_file).to_string_lossy().to_string());
                }
                let lint_out = exec::run("helm", &lint_args, None, &[], Duration::from_secs(20))?;
                cli_lint_status = if lint_out.code == Some(0) { "passed".into() } else { "failed".into() };
                cli_lint_output = lint_out.text().trim().to_string();

                let mut tpl_args = vec![
                    "template".into(),
                    spec.release_name.clone(),
                    chart_dir.to_string_lossy().to_string(),
                    "-n".into(),
                    spec.namespace.clone(),
                ];
                if has_env_file {
                    tpl_args.push("-f".into());
                    tpl_args.push(chart_dir.join(&env_file).to_string_lossy().to_string());
                }
                let tpl_out = exec::run("helm", &tpl_args, None, &[], Duration::from_secs(20))?;
                cli_template_status = if tpl_out.code == Some(0) { "passed".into() } else { "failed".into() };
                cli_template_output = tpl_out.text().trim().to_string();
                Ok(())
            })();
            let _ = fs::remove_dir_all(&tmp_base);
            run_res?;

            let _ = exec::audit(
                workspace,
                "helm",
                json!({
                    "action": "validate-local",
                    "release": spec.release_name,
                    "chart": spec.chart_name,
                    "helm_version": helm_version,
                    "cli_lint": cli_lint_status,
                    "cli_template": cli_template_status,
                }),
            );
        }
    }

    let has_blocking = in_process_findings.iter().any(|f| f.severity == "error" || f.severity == "critical")
        || !schema_errors.is_empty()
        || cli_lint_status == "failed"
        || cli_template_status == "failed";

    Ok(HelmValidationReport {
        passed: !has_blocking,
        in_process_findings,
        schema_errors,
        crd_warnings,
        rendered,
        cli_lint_status,
        cli_lint_output,
        cli_template_status,
        cli_template_output,
        helm_version,
    })
}

/// Explicit read-only Helm CLI inspection (`show chart`, `show values`, `search repo`).
pub fn inspect_remote_chart(workspace: &Path, action: &str, chart_ref: &str, version: Option<&str>) -> Result<String, String> {
    let target = chart_ref.trim();
    if target.is_empty() || target.starts_with('-') || target.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err("riferimento chart non valido".into());
    }
    let mut argv: Vec<String> = match action {
        "show-chart" => vec!["show".into(), "chart".into(), target.into()],
        "show-values" => vec!["show".into(), "values".into(), target.into()],
        "search-repo" => vec!["search".into(), "repo".into(), target.into()],
        other => return Err(format!("operazione read-only Helm non ammessa: '{other}'")),
    };
    if let Some(v) = version.map(str::trim).filter(|s| !s.is_empty()) {
        if v.starts_with('-') || v.chars().any(char::is_whitespace) {
            return Err("versione chart non valida".into());
        }
        argv.push("--version".into());
        argv.push(v.into());
    }
    let out = exec::run("helm", &argv, None, &[], Duration::from_secs(30))?;
    let _ = exec::audit(workspace, "helm", json!({ "action": action, "target": target, "code": out.code }));
    out.ok(&format!("helm {action}"))?;
    Ok(out.stdout)
}

// ------------------------------------------------------------------ Lifecycle Commands (GENERATED ONLY — §15.4, §29.5)

pub fn lifecycle_commands(spec: &HelmReleaseSpec) -> Vec<LifecycleCommand> {
    let rel = &spec.release_name;
    let ns = &spec.namespace;
    let env = &spec.environment;
    let chart_target = match spec.source_kind.as_str() {
        "oci" => spec.repository_url.as_deref().unwrap_or(&spec.chart_name).to_string(),
        "repository" => format!("{}/{}", spec.repository_url.as_deref().unwrap_or("repo"), spec.chart_name),
        _ => format!("./infrastructure/helm/{}", spec.chart_name),
    };
    let env_flag = if spec.env_values.contains_key(env) {
        format!(" -f {chart_target}/values-{env}.yaml")
    } else {
        String::new()
    };
    let version_note = if spec.helm_version_target == "v4" {
        "Target Helm 4: verifica lo stato con watcher kstatus; `--dry-run=client` non contatta il cluster."
    } else {
        "Target Helm 3: usa `--atomic --wait` per rollback automatico se i Pod non diventano Ready."
    };

    let mut cmds = Vec::new();
    if !spec.dependencies.is_empty() && spec.source_kind == "custom" {
        cmds.push(LifecycleCommand {
            id: "dep-update".into(),
            title: "Aggiorna dipendenze (Chart.lock)".into(),
            risk: "write",
            bash: format!("helm dependency update \"{chart_target}\""),
            powershell: format!("helm dependency update \"{chart_target}\""),
            notes: "Scarica i subchart dichiarati in Chart.yaml e aggiorna Chart.lock localmente.".into(),
        });
    }
    cmds.push(LifecycleCommand {
        id: "lint".into(),
        title: "Lint locale del chart".into(),
        risk: "read-only",
        bash: format!("helm lint \"{chart_target}\"{env_flag}"),
        powershell: format!("helm lint \"{chart_target}\"{env_flag}"),
        notes: "Controllo statico locale (nessun accesso al cluster).".into(),
    });
    cmds.push(LifecycleCommand {
        id: "template".into(),
        title: "Render manifest offline (helm template)".into(),
        risk: "read-only",
        bash: format!("helm template \"{rel}\" \"{chart_target}\" -n \"{ns}\"{env_flag}"),
        powershell: format!("helm template \"{rel}\" \"{chart_target}\" -n \"{ns}\"{env_flag}"),
        notes: "Renderizza i manifest YAML senza contattare l'API server.".into(),
    });
    cmds.push(LifecycleCommand {
        id: "dry-run".into(),
        title: "Dry-run install/upgrade (contesto esplicito)".into(),
        risk: "read-only",
        bash: format!("kubectl config current-context\nhelm upgrade --install \"{rel}\" \"{chart_target}\" -n \"{ns}\" --create-namespace{env_flag} --dry-run"),
        powershell: format!("kubectl config current-context\nhelm upgrade --install \"{rel}\" \"{chart_target}\" -n \"{ns}\" --create-namespace{env_flag} --dry-run"),
        notes: format!("Controlla il contesto kubectl attivo prima del dry-run. {version_note}"),
    });
    cmds.push(LifecycleCommand {
        id: "diff".into(),
        title: "Confronto diff rispetto alla release live (richiede plugin helm-diff)".into(),
        risk: "read-only",
        bash: format!("helm diff upgrade \"{rel}\" \"{chart_target}\" -n \"{ns}\"{env_flag}"),
        powershell: format!("helm diff upgrade \"{rel}\" \"{chart_target}\" -n \"{ns}\"{env_flag}"),
        notes: "Disponibile solo se il plugin `helm-diff` è installato nel terminale.".into(),
    });
    cmds.push(LifecycleCommand {
        id: "upgrade-install".into(),
        title: "Install / Upgrade controllato (solo generato — mai eseguito da Stratum)".into(),
        risk: "write",
        bash: format!("kubectl config current-context\nhelm upgrade --install \"{rel}\" \"{chart_target}\" -n \"{ns}\" --create-namespace{env_flag} --atomic --wait --timeout 5m"),
        powershell: format!("kubectl config current-context\nhelm upgrade --install \"{rel}\" \"{chart_target}\" -n \"{ns}\" --create-namespace{env_flag} --atomic --wait --timeout 5m"),
        notes: format!("Context Guard ({env}): verifica namespace `{ns}`, segreti prerequisiti ({}) e contesto prima di eseguire. {version_note}", if spec.secret_refs.is_empty() { "nessuno dichiarato".into() } else { spec.secret_refs.join(", ") }),
    });
    cmds.push(LifecycleCommand {
        id: "status-history".into(),
        title: "Stato e cronologia revisioni release".into(),
        risk: "read-only",
        bash: format!("helm status \"{rel}\" -n \"{ns}\"\nhelm history \"{rel}\" -n \"{ns}\""),
        powershell: format!("helm status \"{rel}\" -n \"{ns}\"\nhelm history \"{rel}\" -n \"{ns}\""),
        notes: "Mostra lo stato corrente e le revisioni disponibili per un eventuale rollback.".into(),
    });
    cmds.push(LifecycleCommand {
        id: "rollback".into(),
        title: "Rollback a una revisione precedente".into(),
        risk: "write",
        bash: format!("helm rollback \"{rel}\" <REVISION> -n \"{ns}\" --wait"),
        powershell: format!("helm rollback \"{rel}\" <REVISION> -n \"{ns}\" --wait"),
        notes: "Sostituisci <REVISION> con il numero letto da `helm history`.".into(),
    });
    cmds.push(LifecycleCommand {
        id: "uninstall".into(),
        title: "Disinstallazione release (distruttivo)".into(),
        risk: "destructive",
        bash: format!("helm uninstall \"{rel}\" -n \"{ns}\""),
        powershell: format!("helm uninstall \"{rel}\" -n \"{ns}\""),
        notes: "ATTENZIONE: rimuove tutte le risorse Kubernetes gestite dalla release nel namespace indicato.".into(),
    });
    cmds
}

// ------------------------------------------------------------------ Persistence

pub fn list_releases(root: &Path) -> Result<Vec<HelmReleaseSpec>, String> {
    let dir = root.join(RELEASES_DIR);
    if !dir.is_dir() {
        return Ok(Vec::new());
    }
    let mut out = Vec::new();
    let mut entries: Vec<_> = fs::read_dir(&dir).map_err(io_err)?.collect::<Result<_, _>>().map_err(io_err)?;
    entries.sort_by_key(|e| e.file_name());
    for entry in entries {
        let p = entry.path();
        if p.extension().and_then(|e| e.to_str()) != Some("json") {
            continue;
        }
        if let Ok(text) = fs::read_to_string(&p) {
            if let Ok(spec) = serde_json::from_str::<HelmReleaseSpec>(&text) {
                out.push(spec);
            }
        }
    }
    Ok(out)
}

pub fn load_release(root: &Path, id: &str) -> Result<HelmReleaseDetail, String> {
    if !edit::safe_id(id) {
        return Err("id release non valido".into());
    }
    let path = root.join(RELEASES_DIR).join(format!("{id}.json"));
    let text = fs::read_to_string(&path).map_err(|_| format!("release Helm '{id}' non trovata"))?;
    let spec: HelmReleaseSpec = serde_json::from_str(&text).map_err(|e| format!("release Helm non valida: {e}"))?;
    let chart_dir = root.join("infrastructure").join("helm").join(&spec.chart_name);
    let files = if chart_dir.join("Chart.yaml").is_file() {
        read_chart_dir(&chart_dir)?
    } else {
        generate_chart(&spec)?
    };
    let commands = lifecycle_commands(&spec);
    Ok(HelmReleaseDetail { spec, files, commands })
}

fn read_chart_dir(base: &Path) -> Result<Vec<HelmChartFile>, String> {
    let mut out = Vec::new();
    fn walk(base: &Path, dir: &Path, out: &mut Vec<HelmChartFile>) -> Result<(), String> {
        let mut entries: Vec<_> = fs::read_dir(dir).map_err(io_err)?.collect::<Result<_, _>>().map_err(io_err)?;
        entries.sort_by_key(|e| e.file_name());
        for e in entries {
            let p = e.path();
            if e.file_type().map_err(io_err)?.is_symlink() {
                continue;
            }
            if p.is_dir() {
                walk(base, &p, out)?;
            } else if p.is_file() {
                let rel = p.strip_prefix(base).unwrap_or(&p).to_string_lossy().replace('\\', "/");
                let lang = if rel.ends_with(".yaml") || rel.ends_with(".yml") {
                    "yaml"
                } else if rel.ends_with(".json") {
                    "json"
                } else {
                    "plaintext"
                };
                if let Ok(content) = fs::read_to_string(&p) {
                    out.push(HelmChartFile { path: rel, language: lang.into(), content });
                }
            }
        }
        Ok(())
    }
    walk(base, base, &mut out)?;
    Ok(out)
}

pub fn save_release(root: &Path, spec: HelmReleaseSpec, files: Vec<HelmChartFile>, write_chart_files: bool) -> Result<HelmReleaseDetail, String> {
    check_release_spec(&spec)?;
    for f in &files {
        if f.path.is_empty() || f.path.contains("..") || f.path.starts_with('/') || f.path.contains('\\') || f.path.contains(':') {
            return Err(format!("percorso file chart non sicuro: '{}'", f.path));
        }
        let hits = secrets::scan(&f.path, &f.content);
        if !hits.is_empty() {
            return Err(format!("salvataggio bloccato: possibile segreto in {} (riga {}: {})", f.path, hits[0].line, hits[0].message));
        }
    }

    let rel_dir = root.join(RELEASES_DIR);
    fs::create_dir_all(&rel_dir).map_err(io_err)?;
    let spec_json = serde_json::to_string_pretty(&spec).map_err(|e| e.to_string())?;
    edit::write_atomic(&rel_dir.join(format!("{}.json", spec.id)), &spec_json)?;

    if write_chart_files && !files.is_empty() {
        let chart_dir = root.join("infrastructure").join("helm").join(&spec.chart_name);
        fs::create_dir_all(&chart_dir).map_err(io_err)?;
        let expected: HashSet<&str> = files.iter().map(|f| f.path.as_str()).collect();
        // Clean stale optional templates that the user toggled off
        for opt in [
            "templates/deployment.yaml",
            "templates/statefulset.yaml",
            "templates/service.yaml",
            "templates/ingress.yaml",
            "templates/serviceaccount.yaml",
            "templates/networkpolicy.yaml",
            "templates/hpa.yaml",
            "templates/pdb.yaml",
            "templates/servicemonitor.yaml",
            "templates/prometheusrule.yaml",
            "templates/NOTES.txt",
            "templates/tests/test-connection.yaml",
        ] {
            if !expected.contains(opt) {
                let p = chart_dir.join(opt);
                if p.is_file() {
                    let _ = fs::remove_file(p);
                }
            }
        }
        for f in &files {
            edit::write_atomic(&chart_dir.join(&f.path), &f.content)?;
        }
    }

    load_release(root, &spec.id)
}

/// Syncs a built container image from Docker Image Studio into an existing Helm Release (`values.yaml` + spec).
pub fn sync_image_to_release(root: &Path, release_id: &str, registry: &str, repository: &str, tag: &str, digest: Option<&str>) -> Result<HelmReleaseDetail, String> {
    let mut detail = load_release(root, release_id)?;
    detail.spec.image.registry = registry.trim().to_string();
    detail.spec.image.repository = repository.trim().to_string();
    detail.spec.image.tag = tag.trim().to_string();
    detail.spec.image.digest = digest.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
    let regenerated = generate_chart(&detail.spec)?;
    save_release(root, detail.spec, regenerated, true)
}

// ------------------------------------------------------------------ Tests

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generates_only_selected_resources_and_passes_in_process_and_schema_validation() {
        let dir = tempfile::tempdir().unwrap();
        let spec = default_release_spec("demo-api");
        let files = generate_chart(&spec).unwrap();
        let paths: HashSet<&str> = files.iter().map(|f| f.path.as_str()).collect();
        assert!(paths.contains("Chart.yaml"));
        assert!(paths.contains("values.yaml"));
        assert!(paths.contains("values.schema.json"));
        assert!(paths.contains("templates/deployment.yaml"));
        assert!(paths.contains("templates/service.yaml"));
        assert!(paths.contains("templates/pdb.yaml"));
        // Disabled resources must NOT be emitted (§15.3)
        assert!(!paths.contains("templates/ingress.yaml"));
        assert!(!paths.contains("templates/hpa.yaml"));
        assert!(!paths.contains("templates/servicemonitor.yaml"));
        assert!(!paths.contains("templates/prometheusrule.yaml"));

        let report = validate_and_render(dir.path(), &spec, &files, false).unwrap();
        assert!(report.passed, "findings={:?} schema={:?}", report.in_process_findings, report.schema_errors);
        assert!(report.schema_errors.is_empty());
        assert!(report.rendered.iter().any(|r| r.text.contains("kind: Deployment")));
    }

    #[test]
    fn schema_validation_rejects_latest_tag_and_invalid_service_type() {
        let spec = default_release_spec("orders");
        let files = generate_chart(&spec).unwrap();
        let schema = &files.iter().find(|f| f.path == "values.schema.json").unwrap().content;
        let bad_vals = "replicaCount: 0\nimage:\n  repository: demo/app\n  tag: latest\nservice:\n  type: InvalidType\n  port: 70000\nresources: {}\n";
        let errs = validate_values_against_schema(bad_vals, schema);
        assert!(errs.len() >= 4, "{errs:?}");
    }

    #[test]
    fn save_release_persists_chart_and_syncs_docker_image() {
        let dir = tempfile::tempdir().unwrap();
        let spec = default_release_spec("billing");
        let files = generate_chart(&spec).unwrap();
        let saved = save_release(dir.path(), spec, files, true).unwrap();
        assert!(dir.path().join("infrastructure/helm/billing/Chart.yaml").is_file());
        assert_eq!(list_releases(dir.path()).unwrap().len(), 1);

        let synced = sync_image_to_release(dir.path(), &saved.spec.id, "ghcr.io/team", "billing-api", "2.1.0", None).unwrap();
        let values = &synced.files.iter().find(|f| f.path == "values.yaml").unwrap().content;
        assert!(values.contains("ghcr.io/team/billing-api") && values.contains("2.1.0"));
    }

    #[test]
    fn lifecycle_commands_cover_full_flow_and_warn_about_helm_version() {
        let mut spec = default_release_spec("payments");
        spec.secret_refs = vec!["payments-db-credentials".into()];
        let cmds = lifecycle_commands(&spec);
        let ids: HashSet<&str> = cmds.iter().map(|c| c.id.as_str()).collect();
        for expected in ["lint", "template", "dry-run", "diff", "upgrade-install", "status-history", "rollback", "uninstall"] {
            assert!(ids.contains(expected), "missing {expected}");
        }
        let up = cmds.iter().find(|c| c.id == "upgrade-install").unwrap();
        assert!(up.notes.contains("payments-db-credentials"));
    }
}
