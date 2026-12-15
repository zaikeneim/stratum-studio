import type { Summary } from "../types";

export const RISKS = ["read-only", "write", "destructive"] as const;
export const VALIDATIONS = ["draft", "doc-verified", "lab-tested", "prod-verified"] as const;

export const RISK_LABEL: Record<string, string> = {
  "read-only": "Sola lettura",
  write: "Scrittura",
  destructive: "Distruttiva",
};

export const VALIDATION_LABEL: Record<string, string> = {
  draft: "Bozza",
  "doc-verified": "Verificata su documentazione",
  "lab-tested": "Testata in laboratorio",
  "prod-verified": "Verificata in produzione",
};

export const ENVIRONMENTS = ["lab", "dev", "staging", "prod"] as const;

export const RUNBOOK_TYPES = ["universal", "project", "component", "incident"] as const;
export const RUNBOOK_TYPE_LABEL: Record<string, string> = {
  universal: "Universale",
  project: "Di progetto",
  component: "Di componente",
  incident: "Di incidente",
};

export const APPROVALS = ["draft", "under-review", "approved", "validated", "outdated", "archived"] as const;
export const APPROVAL_LABEL: Record<string, string> = {
  draft: "Bozza",
  "under-review": "In revisione",
  approved: "Approvato",
  validated: "Validato",
  outdated: "Obsoleto",
  archived: "Archiviato",
};

/** Runbooks without `runbook_type` predate v1.3: they are project runbooks. */
export const runbookType = (meta: Record<string, unknown>): string =>
  typeof meta.runbook_type === "string" ? meta.runbook_type : "project";

// ---------------------------------------------------------------- decision trees

export interface TreeAnswer {
  label: string;
  next?: string;
  outcome?: string;
}

export interface TreeNode {
  id: string;
  question: string;
  hint?: string;
  command?: string;
  answers: TreeAnswer[];
}

export interface DecisionTree {
  title: string;
  start: string;
  nodes: TreeNode[];
}

/** One answered step: the question, the answer chosen and the operator's note. */
export interface TreeStep {
  node: string;
  answer: number;
  note: string;
}

export function asTree(v: unknown): DecisionTree | null {
  const t = v as DecisionTree | undefined;
  return t && typeof t.start === "string" && Array.isArray(t.nodes) ? t : null;
}

/** Where a walk stands: the current question, or the outcome reached. */
export function walk(tree: DecisionTree, path: TreeStep[]): { node?: TreeNode; outcome?: string } {
  const byId = new Map(tree.nodes.map((n) => [n.id, n]));
  let node = byId.get(tree.start);
  for (const step of path) {
    const answer = node?.answers[step.answer];
    if (!node || !answer) break;
    if (answer.outcome) return { outcome: answer.outcome };
    node = answer.next ? byId.get(answer.next) : undefined;
  }
  return { node };
}

/** The walk as Markdown, to paste into a ticket or an incident timeline. */
export function walkMarkdown(tree: DecisionTree, path: TreeStep[], runbook: string): string {
  const byId = new Map(tree.nodes.map((n) => [n.id, n]));
  const lines = [`### ${tree.title} (${runbook})`, ""];
  path.forEach((s, i) => {
    const n = byId.get(s.node);
    const a = n?.answers[s.answer];
    if (!n || !a) return;
    lines.push(`${i + 1}. ${n.question} — **${a.label}**${s.note.trim() ? `  \n   Nota: ${s.note.trim()}` : ""}`);
  });
  const end = walk(tree, path);
  lines.push("", end.outcome ? `Esito: ${end.outcome}` : `In corso: ${end.node?.question ?? "—"}`);
  return lines.join("\n");
}

export interface RunbookFilter {
  type: string;
  approval: string;
  risk: string;
  validation: string;
  domain: string;
  environment: string;
  text: string;
}

export const EMPTY_FILTER: RunbookFilter = { type: "", approval: "", risk: "", validation: "", domain: "", environment: "", text: "" };

/** Top-level domain: "kubernetes/networking" -> "kubernetes". */
export function rootDomain(domain: unknown): string {
  return typeof domain === "string" ? domain.split("/")[0] : "";
}

export function domains(procs: Summary[]): string[] {
  return [...new Set(procs.map((p) => rootDomain(p.meta.domain)).filter(Boolean))].sort();
}

export function filterProcedures(procs: Summary[], f: RunbookFilter): Summary[] {
  const text = f.text.trim().toLowerCase();
  return procs.filter(
    (p) =>
      (!f.type || runbookType(p.meta) === f.type) &&
      (!f.approval || p.meta.approval === f.approval) &&
      (!f.risk || p.meta.risk === f.risk) &&
      (!f.validation || p.meta.validation === f.validation) &&
      (!f.domain || rootDomain(p.meta.domain) === f.domain) &&
      (!f.environment || (Array.isArray(p.meta.environments) && p.meta.environments.includes(f.environment))) &&
      (!text || p.id.toLowerCase().includes(text) || p.title.toLowerCase().includes(text)),
  );
}

/** Cover line describing what an export contains. */
export function describeFilter(f: RunbookFilter): string {
  const parts = [
    f.type && `Tipologia: ${RUNBOOK_TYPE_LABEL[f.type] ?? f.type}`,
    f.approval && `Approvazione: ${APPROVAL_LABEL[f.approval] ?? f.approval}`,
    f.domain && `Dominio: ${f.domain}`,
    f.environment && `Ambiente: ${f.environment}`,
    f.risk && `Rischio: ${RISK_LABEL[f.risk] ?? f.risk}`,
    f.validation && `Validazione: ${VALIDATION_LABEL[f.validation] ?? f.validation}`,
    f.text.trim() && `Testo: "${f.text.trim()}"`,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "Tutte le procedure";
}
