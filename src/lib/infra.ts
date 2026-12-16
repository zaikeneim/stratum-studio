// Mirrors src-tauri/src/infra.rs and terraform.rs, plus pure helpers for the UI.

export type InfraKind = "kubernetes" | "helm" | "terraform" | "fleet" | "compose" | "other";
export type Severity = "critical" | "error" | "warning" | "info";

export interface InfraFile {
  path: string;
  kind: InfraKind;
  unit: string;
}
export interface Listing {
  files: InfraFile[];
  blocked: string[];
}
export interface Lint {
  file: string;
  line: number;
  severity: Severity;
  rule: string;
  message: string;
  rendered: boolean;
}
export interface TfBlock {
  kind: "resource" | "data" | "module" | "variable" | "output" | "local" | "provider";
  address: string;
  file: string;
  line: number;
  refs: string[];
}
export interface TfModule {
  dir: string;
  blocks: TfBlock[];
  backend: string | null;
  required_version: string | null;
  providers: [string, string, string][];
}
export interface Analysis {
  kind: InfraKind;
  unit: string;
  findings: Lint[];
  rendered: { template: string; text: string }[];
  module: TfModule | null;
}
export interface TemplateInfo {
  id: string;
  title: string;
  description: string;
  target: string;
  sources: string[];
}

export const ROOT = "infrastructure";

export const KIND_LABEL: Record<InfraKind, string> = {
  kubernetes: "Kubernetes",
  helm: "Helm",
  terraform: "Terraform",
  fleet: "Rancher Fleet",
  compose: "Docker Compose",
  other: "Altri file",
};

export const SEVERITY_LABEL: Record<Severity, string> = { critical: "Critico", error: "Errore", warning: "Avviso", info: "Info" };
export const SEVERITY_ORDER: Severity[] = ["critical", "error", "warning", "info"];

/** Monaco language id for a file. */
export function languageOf(path: string): string {
  const p = path.toLowerCase();
  if (p.endsWith(".tf") || p.endsWith(".hcl") || p.endsWith(".tfvars.example")) return "hcl";
  if (p.endsWith(".yaml") || p.endsWith(".yml") || p.endsWith(".tpl")) return "yaml";
  if (p.endsWith(".md")) return "markdown";
  return "plaintext";
}

export interface UnitGroup {
  unit: string;
  label: string;
  files: InfraFile[];
}

/** Files grouped by kind, then by chart or module; single manifests stand alone. */
export function groupFiles(files: InfraFile[]): { kind: InfraKind; units: UnitGroup[] }[] {
  const kinds: InfraKind[] = ["kubernetes", "helm", "terraform", "fleet", "compose", "other"];
  return kinds
    .map((kind) => {
      const units = new Map<string, InfraFile[]>();
      for (const f of files.filter((x) => x.kind === kind)) units.set(f.unit, [...(units.get(f.unit) ?? []), f]);
      return {
        kind,
        units: [...units.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([unit, fs]) => ({ unit, label: unit.slice(ROOT.length + 1), files: fs.sort((a, b) => a.path.localeCompare(b.path)) })),
      };
    })
    .filter((g) => g.units.length > 0);
}

/** Path inside the unit, for compact lists: `templates/deployment.yaml`. */
export function shortPath(file: string, unit: string): string {
  return file === unit ? file.split("/").pop()! : file.startsWith(unit + "/") ? file.slice(unit.length + 1) : file;
}

export function countBySeverity(findings: Lint[]): Record<Severity, number> {
  const out: Record<Severity, number> = { critical: 0, error: 0, warning: 0, info: 0 };
  for (const f of findings) out[f.severity]++;
  return out;
}

/** Findings shown as editor markers for one source file. */
export function markersFor(findings: Lint[], path: string): Lint[] {
  return findings.filter((f) => f.file === path && !f.rendered && f.line > 0);
}

/** Checks the editor can do before asking the backend; the backend checks again. */
export function newFileProblem(path: string, existing: string[]): string | null {
  const p = path.trim().replace(/\\/g, "/");
  if (!p.startsWith(ROOT + "/") || p.split("/").some((s) => s === "" || s === "." || s === "..")) return `Il percorso deve stare in ${ROOT}/`;
  if (existing.includes(p)) return "Il file esiste già";
  if (/\.(tfstate|tfplan|tfvars)$|\.tfstate\.|(^|\/)\.env|\.terraform\//i.test(p)) return "State, plan, tfvars ed env non vanno nel workspace";
  if (!/(\.ya?ml|\.tf|\.hcl|\.tpl|\.json|\.md|\.txt|\.tfvars\.example|\/\.helmignore)$/i.test(p)) return "Estensioni ammesse: .yaml, .yml, .tf, .hcl, .tpl, .json, .md, .txt";
  return null;
}

/** Graph of a Terraform module: one node per block, one edge per reference. */
export function moduleGraph(module: TfModule): { nodes: TfBlock[]; edges: { id: string; source: string; target: string }[] } {
  const known = new Set(module.blocks.map((b) => b.address));
  const edges = module.blocks.flatMap((b) => b.refs.filter((r) => known.has(r)).map((r) => ({ id: `${b.address}->${r}`, source: b.address, target: r })));
  return { nodes: module.blocks, edges };
}
