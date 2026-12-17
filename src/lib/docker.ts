export interface EnvEntry {
  key: string;
  value: string;
}

export interface CopyStep {
  src: string;
  dst: string;
  from_stage?: string | null;
  chown?: string | null;
}

export interface CacheMount {
  target: string;
  id?: string | null;
}

export interface SecretMount {
  id: string;
  target: string;
}

export interface BuildStage {
  name: string;
  role: "dependencies" | "build" | "tests" | "runtime" | string;
  base_image: string;
  base_digest?: string | null;
  workdir: string;
  args: EnvEntry[];
  env: EnvEntry[];
  copies: CopyStep[];
  run_commands: string[];
  cache_mounts: CacheMount[];
  secret_mounts: SecretMount[];
}

export interface HealthcheckSpec {
  enabled: boolean;
  command: string[];
  interval: string;
  timeout: string;
  start_period: string;
  retries: number;
}

export interface DockerBuildSpec {
  id: string;
  name: string;
  template_id: string;
  ecosystem: string;
  runtime_version: string;
  build_context: string;
  platform?: string | null;
  stages: BuildStage[];
  user: string;
  uid: number;
  gid: number;
  expose_ports: number[];
  entrypoint: string[];
  cmd: string[];
  healthcheck?: HealthcheckSpec | null;
  oci_labels: Record<string, string>;
  build_target?: string | null;
  registry: string;
  repository: string;
  tag: string;
  selected_files: string[];
  linked_architecture?: string | null;
  linked_node?: string | null;
  distroless_tradeoff?: string | null;
}

export interface DockerTemplate {
  id: string;
  version: string;
  ecosystem: string;
  title: string;
  description: string;
  doc_url: string;
  distroless_tradeoff?: string | null;
  spec: DockerBuildSpec;
}

export interface GeneratedFile {
  path: string;
  language: string;
  content: string;
}

export interface DockerLintFinding {
  severity: "error" | "warning" | "info";
  rule: string;
  line: number;
  message: string;
  suggestion: string;
}

export interface SavedDesignSummary {
  id: string;
  name: string;
  template_id: string;
  ecosystem: string;
  image_ref: string;
  files: string[];
  linked_architecture?: string | null;
  linked_node?: string | null;
}

export interface SavedDesignDetail {
  spec: DockerBuildSpec;
  files: GeneratedFile[];
  findings: DockerLintFinding[];
}

export interface BuildPreflight {
  docker_version?: string | null;
  docker_context?: string | null;
  buildx_version?: string | null;
  daemon_reachable: boolean;
  resolved_context: string;
  external_context: boolean;
  included_files_count: number;
  included_files_sample: string[];
  context_bytes: number;
  command_argv: string[];
  command_preview: string;
  dockerfile_findings: DockerLintFinding[];
  risks: string[];
  can_build: boolean;
}

export interface ImageLayer {
  created_by: string;
  size: string;
  created_since: string;
}

export interface ImageInspection {
  image_ref: string;
  image_id: string;
  repo_tags: string[];
  repo_digests: string[];
  size_bytes: number;
  created: string;
  os: string;
  architecture: string;
  user: string;
  runs_as_root: boolean;
  entrypoint: string[];
  cmd: string[];
  exposed_ports: string[];
  labels: Record<string, string>;
  non_sensitive_env: string[];
  redacted_env_count: number;
  layers: ImageLayer[];
  provenance_note: string;
}

export interface BuildResult {
  success: boolean;
  cancelled: boolean;
  timed_out: boolean;
  exit_code?: number | null;
  duration_ms: number;
  image_ref: string;
  command_preview: string;
  logs: string[];
  inspection?: ImageInspection | null;
  error?: string | null;
}

export interface ScannerOutcome {
  tool: string;
  status: "passed" | "findings" | "error" | "not-executed";
  version?: string | null;
  summary: string;
  output_excerpt: string;
  note: string;
}

export interface SmokeTestRequest {
  image_ref: string;
  container_port?: number | null;
  host_port?: number | null;
  health_path?: string | null;
  env: EnvEntry[];
  startup_timeout_secs: number;
  memory_mb: number;
  cpus: number;
  read_only_fs: boolean;
}

export interface SmokeCheck {
  name: string;
  status: "passed" | "failed" | "skipped";
  detail: string;
}

export interface SmokeTestResult {
  passed: boolean;
  image_ref: string;
  duration_ms: number;
  host_port?: number | null;
  checks: SmokeCheck[];
  container_logs: string[];
  cleanup_ok: boolean;
  safety_guards: string[];
}

export interface PushCommandPreview {
  image_ref: string;
  bash: string;
  powershell: string;
  warning: string;
}

export interface KindLoadResult {
  cluster: string;
  image_ref: string;
  success: boolean;
  duration_ms: number;
  output: string;
}

export const ALL_DOCKER_FILES = [
  "Dockerfile",
  ".dockerignore",
  "compose.yaml",
  "README.md",
  "build.sh",
  "build.ps1",
] as const;

export const STAGE_ROLE_LABEL: Record<string, string> = {
  dependencies: "Dependencies",
  build: "Build",
  tests: "Tests",
  runtime: "Runtime",
};

export function fullImageRef(spec: Pick<DockerBuildSpec, "registry" | "repository" | "tag">): string {
  const reg = spec.registry.trim().replace(/\/+$/, "");
  const repo = spec.repository.trim().replace(/^\/+|\/+$/g, "");
  const tag = spec.tag.trim();
  return reg ? `${reg}/${repo}:${tag}` : `${repo}:${tag}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

export function moveStage(stages: BuildStage[], index: number, delta: -1 | 1): BuildStage[] {
  const nextIdx = index + delta;
  if (nextIdx < 0 || nextIdx >= stages.length) return stages;
  const copy = [...stages];
  const [item] = copy.splice(index, 1);
  copy.splice(nextIdx, 0, item);
  return copy;
}

export function createEmptyStage(existingCount: number, role: BuildStage["role"] = "tests"): BuildStage {
  return {
    name: role === "tests" ? `tests-${existingCount + 1}` : `stage-${existingCount + 1}`,
    role,
    base_image: "node:22-alpine",
    base_digest: null,
    workdir: "/app",
    args: [],
    env: [],
    copies: [],
    run_commands: [],
    cache_mounts: [],
    secret_mounts: [],
  };
}
