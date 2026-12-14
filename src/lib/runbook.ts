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

export interface RunbookFilter {
  risk: string;
  validation: string;
  domain: string;
  environment: string;
  text: string;
}

export const EMPTY_FILTER: RunbookFilter = { risk: "", validation: "", domain: "", environment: "", text: "" };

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
    f.domain && `Dominio: ${f.domain}`,
    f.environment && `Ambiente: ${f.environment}`,
    f.risk && `Rischio: ${RISK_LABEL[f.risk] ?? f.risk}`,
    f.validation && `Validazione: ${VALIDATION_LABEL[f.validation] ?? f.validation}`,
    f.text.trim() && `Testo: "${f.text.trim()}"`,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "Tutte le procedure";
}
