// Mirrors src-tauri/src/config.rs, compose.rs and modelimport.rs.
import type { ArchitectureMeta } from "./architecture";
import type { Lint } from "./infra";

export type ConfigTarget = "kubernetes" | "helm" | "compose";
export interface ConfigOptions {
  target: ConfigTarget;
  namespace: string;
  registry: string;
  tag: string;
}
export type FileStatus = "new" | "unchanged" | "update" | "conflict";
export interface GeneratedFile {
  path: string;
  text: string;
  status: FileStatus;
  current?: string;
}
export interface Generation {
  target: ConfigTarget;
  dir: string;
  files: GeneratedFile[];
  orphans: string[];
  unknowns: string[];
  prerequisites: string[];
  skipped: [string, string][];
  findings: Lint[];
}
export interface ComposeCheck {
  ok: boolean;
  output: string;
  command: string;
}

export type ImportKind = "compose" | "kubernetes" | "helm" | "terraform-plan";
export interface ImportDraft {
  meta: ArchitectureMeta;
  body: string;
  imported: number;
  relationships: number;
  skipped: string[];
  warnings: string[];
}

export const TARGET_LABEL: Record<ConfigTarget, string> = { kubernetes: "Kubernetes", helm: "Helm chart", compose: "Docker Compose" };
export const STATUS_LABEL: Record<FileStatus, string> = { new: "Nuovo", unchanged: "Invariato", update: "Da aggiornare", conflict: "Modificato a mano" };
export const IMPORT_LABEL: Record<ImportKind, string> = {
  compose: "Docker Compose (file)",
  kubernetes: "Manifest Kubernetes (file YAML)",
  helm: "Chart Helm (cartella)",
  "terraform-plan": "Terraform plan JSON (terraform show -json)",
};

/** DNS-1123 label, as `config::slug`. */
export function slug(s: string): string {
  let out = s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50).replace(/-+$/, "");
  if (!out || /^[0-9]/.test(out)) out = `x-${out}`.replace(/-+$/, "");
  return out;
}

export const defaultOptions = (id: string, target: ConfigTarget = "kubernetes"): ConfigOptions => ({ target, namespace: slug(id), registry: "registry.example.invalid", tag: "0.0.0-set-me" });

/** Files a write would touch: new and updated ones, plus the conflicts the user chose to overwrite. */
export function toWrite(g: Generation, overwrite: string[]): string[] {
  return g.files.filter((f) => f.status === "new" || f.status === "update" || (f.status === "conflict" && overwrite.includes(f.path))).map((f) => f.path);
}

/** Line-level comparison for a conflict: lines only in the file on disk, and only in the generation. */
export function lineDiff(current: string, generated: string): { removed: string[]; added: string[] } {
  const a = current.split("\n");
  const b = generated.split("\n");
  const inB = new Map<string, number>();
  for (const l of b) inB.set(l, (inB.get(l) ?? 0) + 1);
  const removed: string[] = [];
  for (const l of a) {
    const n = inB.get(l) ?? 0;
    if (n > 0) inB.set(l, n - 1);
    else removed.push(l);
  }
  const inA = new Map<string, number>();
  for (const l of a) inA.set(l, (inA.get(l) ?? 0) + 1);
  const added: string[] = [];
  for (const l of b) {
    const n = inA.get(l) ?? 0;
    if (n > 0) inA.set(l, n - 1);
    else added.push(l);
  }
  return { removed, added };
}

// ------------------------------------------------------------------ M2 Configuration Workbench types & helpers

export type MergeStatus = "no-change" | "local-only" | "generated-only" | "clean-merge" | "conflict";

export interface LayoutSpec {
  id: string;
  label: string;
  description: string;
  dir_pattern: string;
  builtin: boolean;
  mappings: Record<string, string>;
}

export interface DraftFile {
  path: string;
  text: string;
}

export interface ToolCheck {
  level: number;
  tool: string;
  command: string;
  status: "passed" | "warning" | "error" | "not-executed";
  message: string;
}

export interface ValidationResult {
  validated_hash: string;
  findings: Lint[];
  checks: ToolCheck[];
  blocked: boolean;
}

export interface WorkbenchFile {
  path: string;
  text: string;
  status: FileStatus;
  merge_status: MergeStatus;
  conflicts: number;
  current?: string;
  base?: string;
  merged?: string;
}

export interface WorkbenchPreview {
  target: ConfigTarget;
  layout_id: string;
  dir: string;
  files: WorkbenchFile[];
  orphans: string[];
  unknowns: string[];
  prerequisites: string[];
  skipped: [string, string][];
  validation: ValidationResult;
}

export interface WriteDraftResult {
  written: string[];
  skipped_conflicts: string[];
  dir: string;
  external: boolean;
}

export interface DivergenceItem {
  path: string;
  state: "in-sync" | "model-ahead" | "local-customized" | "conflict" | "clean-merge" | "not-written";
  provenance: string;
  summary: string;
}

export interface DivergenceReport {
  dir: string;
  items: DivergenceItem[];
  can_import: boolean;
  import_kind?: ImportKind;
  import_path?: string;
  roundtrip_note: string;
}

export interface GitFileStatus {
  code: string;
  path: string;
}

export interface GitCommit {
  short_hash: string;
  date: string;
  subject: string;
}

export interface GitInfo {
  git_available: boolean;
  is_repo: boolean;
  root: string;
  branch: string;
  files: GitFileStatus[];
  commits: GitCommit[];
  suggested_commit_message: string;
}

export const LAYOUT_VARIABLES = [
  "${project}",
  "${application}",
  "${technology}",
  "${environment}",
  "${namespace}",
  "${architecture}",
  "${release}",
] as const;

export const MERGE_STATUS_LABEL: Record<MergeStatus, string> = {
  "no-change": "Allineato",
  "local-only": "Solo modifiche locali",
  "generated-only": "Aggiornamento dal modello",
  "clean-merge": "Unione 3-vie pulita",
  conflict: "Conflitto 3-vie",
};

export const DIVERGENCE_LABEL: Record<DivergenceItem["state"], string> = {
  "in-sync": "Allineato",
  "model-ahead": "Modello aggiornato",
  "local-customized": "Personalizzato su disco",
  "clean-merge": "Unione 3-vie pronta",
  conflict: "Conflitto",
  "not-written": "Non ancora scritto",
};

/** Maps a configuration file path to a registered Monaco language id. */
export function languageForConfigPath(path: string): string {
  const name = path.split("/").pop()?.toLowerCase() ?? "";
  if (name === "dockerfile" || name.startsWith("dockerfile.")) return "dockerfile";
  const ext = name.includes(".") ? name.split(".").pop() ?? "" : "";
  if (ext === "yaml" || ext === "yml" || ext === "tpl") return "yaml";
  if (ext === "json") return "json";
  if (ext === "tf" || ext === "hcl") return "hcl";
  if (ext === "md") return "markdown";
  if (ext === "sh") return "shell";
  if (ext === "ps1") return "powershell";
  if (ext === "sql") return "sql";
  if (ext === "xml") return "xml";
  if (ext === "toml" || ext === "properties" || ext === "ini") return "ini";
  return "plaintext";
}

/** Counts files that a workbench write would actually create or update (including user edits and custom files). */
export function workbenchToWrite(
  files: WorkbenchFile[],
  edits: Record<string, string>,
  excluded: Set<string>,
  extraFiles: DraftFile[],
  overwrite: string[],
): DraftFile[] {
  const out: DraftFile[] = [];
  for (const f of files) {
    if (excluded.has(f.path)) continue;
    const text = edits[f.path] ?? f.text;
    const edited = edits[f.path] !== undefined && edits[f.path] !== f.text;
    const willWrite =
      f.status === "new" ||
      f.status === "update" ||
      (f.status === "conflict" && overwrite.includes(f.path)) ||
      (edited && (f.status !== "conflict" || overwrite.includes(f.path)));
    if (willWrite) out.push({ path: f.path, text });
  }
  for (const extra of extraFiles) {
    if (!excluded.has(extra.path)) out.push(extra);
  }
  return out;
}

/** Builds the complete active draft set validated by `workbench_validate` and written by `workbench_write`. */
export function activeDraftFiles(
  files: WorkbenchFile[],
  edits: Record<string, string>,
  excluded: Set<string>,
  extraFiles: DraftFile[],
  renames: Record<string, string>,
): DraftFile[] {
  const out: DraftFile[] = [];
  for (const f of files) {
    if (excluded.has(f.path)) continue;
    out.push({ path: renames[f.path] ?? f.path, text: edits[f.path] ?? f.text });
  }
  for (const extra of extraFiles) {
    if (!excluded.has(extra.path)) out.push(extra);
  }
  return out;
}
