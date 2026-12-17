import type { Lint } from "./infra";

export interface RenderedTemplate {
  template: string;
  text: string;
}

export interface ChartDependency {
  name: string;
  version: string;
  repository: string;
  condition?: string | null;
}

export interface HelmImageConfig {
  registry: string;
  repository: string;
  tag: string;
  digest?: string | null;
  pull_policy: "Always" | "IfNotPresent" | "Never" | string;
}

export interface HelmResourceToggles {
  workload_kind: "Deployment" | "StatefulSet";
  service: boolean;
  ingress: boolean;
  service_account: boolean;
  network_policy: boolean;
  hpa: boolean;
  pdb: boolean;
  service_monitor: boolean;
  prometheus_rule: boolean;
  notes: boolean;
  tests: boolean;
}

export interface HelmReleaseSpec {
  id: string;
  release_name: string;
  chart_name: string;
  chart_version: string;
  app_version: string;
  source_kind: "custom" | "repository" | "oci";
  repository_url?: string | null;
  namespace: string;
  environment: "lab" | "dev" | "staging" | "prod";
  helm_version_target: "v3" | "v4";
  dependencies: ChartDependency[];
  image: HelmImageConfig;
  replica_count: number;
  container_port: number;
  health_path: string;
  service_type: "ClusterIP" | "NodePort" | "LoadBalancer";
  ingress_host?: string | null;
  secret_refs: string[];
  resources: HelmResourceToggles;
  env_values: Record<string, string>;
  validation_status: string;
  deployment_status: string;
  linked_architecture?: string | null;
  linked_docker_id?: string | null;
}

export interface HelmChartFile {
  path: string;
  language: string;
  content: string;
}

export interface HelmCliInfo {
  installed: boolean;
  version_raw?: string | null;
  major?: number | null;
  diff_plugin: boolean;
  helm_v3_v4_notes: string[];
}

export interface HelmValidationReport {
  passed: boolean;
  in_process_findings: Lint[];
  schema_errors: string[];
  crd_warnings: string[];
  rendered: RenderedTemplate[];
  cli_lint_status: "passed" | "failed" | "not-executed";
  cli_lint_output: string;
  cli_template_status: "passed" | "failed" | "not-executed";
  cli_template_output: string;
  helm_version?: string | null;
}

export interface LifecycleCommand {
  id: string;
  title: string;
  risk: "read-only" | "write" | "destructive";
  bash: string;
  powershell: string;
  notes: string;
}

export interface HelmReleaseDetail {
  spec: HelmReleaseSpec;
  files: HelmChartFile[];
  commands: LifecycleCommand[];
}

export const RESOURCE_TOGGLE_ITEMS: { key: keyof Omit<HelmResourceToggles, "workload_kind">; label: string; crdWarning?: string }[] = [
  { key: "service", label: "Service" },
  { key: "service_account", label: "ServiceAccount" },
  { key: "ingress", label: "Ingress (TLS)" },
  { key: "network_policy", label: "NetworkPolicy" },
  { key: "hpa", label: "HPA (autoscaling/v2)" },
  { key: "pdb", label: "PodDisruptionBudget" },
  { key: "service_monitor", label: "ServiceMonitor", crdWarning: "Richiede Prometheus Operator CRD" },
  { key: "prometheus_rule", label: "PrometheusRule", crdWarning: "Richiede Prometheus Operator CRD" },
  { key: "notes", label: "NOTES.txt" },
  { key: "tests", label: "Helm Test hook" },
];

export function countEnabledResources(r: HelmResourceToggles): number {
  let count = 1; // primary Deployment or StatefulSet
  for (const item of RESOURCE_TOGGLE_ITEMS) {
    if (r[item.key]) count += 1;
  }
  return count;
}

export function splitImageRef(ref: string): { registry: string; repository: string; tag: string; digest: string | null } {
  let clean = ref.trim();
  let digest: string | null = null;
  const atIdx = clean.indexOf("@sha256:");
  if (atIdx !== -1) {
    digest = clean.slice(atIdx + 1);
    clean = clean.slice(0, atIdx);
  }
  const lastSlash = clean.lastIndexOf("/");
  const lastColon = clean.lastIndexOf(":");
  let tag = "0.1.0";
  let pathPart = clean;
  if (lastColon > lastSlash) {
    tag = clean.slice(lastColon + 1);
    pathPart = clean.slice(0, lastColon);
  }
  const parts = pathPart.split("/");
  if (parts.length >= 2 && (parts[0].includes(".") || parts[0].includes(":") || parts[0] === "localhost")) {
    return { registry: parts[0], repository: parts.slice(1).join("/"), tag, digest };
  }
  return { registry: "", repository: pathPart, tag, digest };
}
