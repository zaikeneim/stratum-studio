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
