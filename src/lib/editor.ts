import type { Meta, Source } from "../types";
import { RISK_LABEL, VALIDATION_LABEL } from "./runbook";

/** Kinds the app can create and edit. */
export type EditableKind = "procedure" | "term" | "asset" | "risk" | "adr";

export type FieldType =
  | "text"
  | "textarea"
  | "select" // single value from options
  | "int" // integer from options
  | "multi" // checkboxes from options
  | "lines" // list, one per line
  | "comma" // list, comma separated
  | "refs" // list of ids of another kind, picked from the workspace
  | "date";

export interface Field {
  key: string;
  label: string;
  type: FieldType;
  options?: readonly string[];
  labels?: Record<string, string>;
  /** Value for new documents. */
  initial?: string | string[];
  /** Optional selects get an empty choice. */
  optional?: boolean;
  hint?: string;
  placeholder?: string;
  refKind?: "asset" | "architecture";
  group?: string;
}

const ENVIRONMENTS = ["lab", "dev", "staging", "prod"];

const COMMON_TAIL: Field[] = [
  { key: "tech", label: "Tecnologie", type: "comma", hint: "separate da virgola", group: "Classificazione" },
  { key: "tags", label: "Tag", type: "comma", hint: "separati da virgola", group: "Classificazione" },
  { key: "links", label: "Collegati", type: "comma", hint: "id separati da virgola", group: "Classificazione" },
];

export const CRITICALITY_LABEL: Record<string, string> = { low: "Bassa", medium: "Media", high: "Alta", critical: "Critica" };
export const EVIDENCE_LABEL: Record<string, string> = { declared: "Dichiarato", detected: "Rilevato", "to-verify": "Da verificare" };
export const ASSET_TYPE_LABEL: Record<string, string> = {
  service: "Servizio", database: "Database", queue: "Coda / messaging", cache: "Cache", cluster: "Cluster",
  storage: "Storage", network: "Rete", gateway: "Gateway / ingress", pipeline: "Pipeline", repository: "Repository",
  cloud: "Risorsa cloud", external: "Servizio esterno", other: "Altro",
};
export const LIFECYCLE_LABEL: Record<string, string> = { planned: "Pianificato", active: "Attivo", deprecated: "Deprecato", retired: "Dismesso" };
export const RISK_STATUS_LABEL: Record<string, string> = { open: "Aperto", mitigating: "In mitigazione", accepted: "Accettato", closed: "Chiuso" };

export const SCHEMAS: Record<EditableKind, Field[]> = {
  adr: [
    { key: "id", label: "Id", type: "text", hint: "ADR-<NNN>" },
    { key: "title", label: "Titolo", type: "text" },
    { key: "status", label: "Stato", type: "select", options: ["proposed", "accepted", "deprecated", "superseded"], labels: { proposed: "Proposto", accepted: "Accettato", deprecated: "Deprecato", superseded: "Sostituito" } },
    { key: "date", label: "Data decisione", type: "date" },
    { key: "decision", label: "Decisione", type: "textarea" },
    { key: "architectures", label: "Architetture", type: "refs", refKind: "architecture" },
    { key: "assets", label: "Asset coinvolti", type: "refs", refKind: "asset" },
    { key: "superseded_by", label: "Sostituito da ADR", type: "text", hint: "Id ADR, obbligatorio per stato Sostituito" },
    ...COMMON_TAIL,
  ],
  procedure: [
    { key: "id", label: "Id", type: "text", hint: "RUN-<DOMINIO>-<NNN>" },
    { key: "title", label: "Titolo", type: "text" },
    { key: "domain", label: "Dominio", type: "text", placeholder: "kubernetes/networking" },
    { key: "category", label: "Categoria", type: "select", options: ["triage", "diagnosis", "remediation", "backup", "dr", "checklist"] },
    { key: "risk", label: "Rischio", type: "select", options: ["read-only", "write", "destructive"], labels: RISK_LABEL },
    { key: "validation", label: "Validazione", type: "select", options: ["draft", "doc-verified", "lab-tested", "prod-verified"], labels: VALIDATION_LABEL },
    { key: "environments", label: "Ambienti", type: "multi", options: ENVIRONMENTS, initial: ["lab"] },
    { key: "prerequisites", label: "Prerequisiti", type: "lines", hint: "uno per riga" },
    { key: "rollback", label: "Rollback", type: "textarea" },
    { key: "verified_at", label: "Verificata il", type: "date" },
    ...COMMON_TAIL,
  ],
  term: [
    { key: "id", label: "Id", type: "text", hint: "generato dal titolo" },
    { key: "title", label: "Titolo", type: "text" },
    { key: "aliases", label: "Sinonimi", type: "comma", hint: "separati da virgola" },
    { key: "verified_at", label: "Verificato il", type: "date" },
    ...COMMON_TAIL,
  ],
  asset: [
    { key: "id", label: "Id", type: "text", hint: "generato dal titolo", group: "Identificazione" },
    { key: "title", label: "Nome", type: "text", group: "Identificazione" },
    { key: "asset_type", label: "Tipo", type: "select", options: Object.keys(ASSET_TYPE_LABEL), labels: ASSET_TYPE_LABEL, group: "Identificazione" },
    { key: "criticality", label: "Criticità", type: "select", options: ["low", "medium", "high", "critical"], labels: CRITICALITY_LABEL, initial: "medium", group: "Identificazione" },
    { key: "evidence", label: "Evidenza del dato", type: "select", options: ["declared", "detected", "to-verify"], labels: EVIDENCE_LABEL, initial: "to-verify", group: "Evidenza" },
    { key: "evidence_date", label: "Rilevato il", type: "date", group: "Evidenza" },
    { key: "owner_team", label: "Team", type: "text", group: "Ownership" },
    { key: "technical_contact", label: "Referente tecnico", type: "text", group: "Ownership" },
    { key: "functional_contact", label: "Referente funzionale", type: "text", group: "Ownership" },
    { key: "lifecycle", label: "Stato", type: "select", options: ["planned", "active", "deprecated", "retired"], labels: LIFECYCLE_LABEL, optional: true, group: "Ciclo di vita" },
    { key: "version", label: "Versione", type: "text", group: "Ciclo di vita" },
    { key: "end_of_support", label: "Fine supporto", type: "date", group: "Ciclo di vita" },
    { key: "environments", label: "Ambienti", type: "multi", options: ENVIRONMENTS, group: "Infrastruttura" },
    { key: "cluster", label: "Cluster", type: "text", group: "Infrastruttura" },
    { key: "namespace", label: "Namespace", type: "text", group: "Infrastruttura" },
    { key: "aws_account", label: "Account AWS", type: "text", group: "Infrastruttura" },
    { key: "region", label: "Regione", type: "text", group: "Infrastruttura" },
    { key: "repository", label: "Repository", type: "text", group: "Deployment" },
    { key: "pipeline", label: "Pipeline", type: "text", group: "Deployment" },
    { key: "helm_chart", label: "Helm chart", type: "text", group: "Deployment" },
    { key: "depends_on", label: "Dipende da", type: "refs", refKind: "asset", group: "Dipendenze" },
    { key: "exposure", label: "Esposizione", type: "select", options: ["internal", "partner", "public"], labels: { internal: "Interna", partner: "Partner", public: "Pubblica" }, optional: true, group: "Sicurezza" },
    { key: "auth", label: "Autenticazione", type: "text", group: "Sicurezza" },
    { key: "sla", label: "SLA", type: "text", group: "Affidabilità" },
    { key: "slo", label: "SLO", type: "text", group: "Affidabilità" },
    { key: "backup_frequency", label: "Frequenza backup", type: "text", group: "Backup" },
    { key: "backup_retention", label: "Retention", type: "text", group: "Backup" },
    { key: "rpo", label: "RPO", type: "text", group: "Backup" },
    { key: "rto", label: "RTO", type: "text", group: "Backup" },
    { key: "last_restore_test", label: "Ultimo restore test", type: "date", group: "Backup" },
    { key: "quality_gate", label: "Quality Gate", type: "text", group: "Qualità" },
    { key: "coverage", label: "Coverage", type: "text", group: "Qualità" },
    ...COMMON_TAIL,
  ],
  risk: [
    { key: "id", label: "Id", type: "text", hint: "RISK-<NNN>" },
    { key: "title", label: "Titolo", type: "text" },
    { key: "probability", label: "Probabilità", type: "int", options: ["1", "2", "3", "4", "5"], initial: "3" },
    { key: "impact", label: "Impatto", type: "int", options: ["1", "2", "3", "4", "5"], initial: "3" },
    { key: "status", label: "Stato", type: "select", options: ["open", "mitigating", "accepted", "closed"], labels: RISK_STATUS_LABEL },
    { key: "owner", label: "Responsabile", type: "text" },
    { key: "assets", label: "Asset coinvolti", type: "refs", refKind: "asset" },
    { key: "mitigation", label: "Mitigazione", type: "textarea" },
    { key: "review_date", label: "Prossima revisione", type: "date" },
    ...COMMON_TAIL,
  ],
};

export type Values = Record<string, string | string[]>;

export interface Form {
  values: Values;
  sources: Source[];
  body: string;
}

const isList = (t: FieldType) => t === "multi" || t === "lines" || t === "comma" || t === "refs";
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

export function formFromMeta(kind: EditableKind, meta: Partial<Meta>, body: string, isNew = false): Form {
  const values: Values = {};
  for (const f of SCHEMAS[kind]) {
    const v = meta[f.key];
    if (isList(f.type)) {
      const list = v === undefined && isNew ? strings(f.initial) : strings(v);
      values[f.key] = f.type === "lines" ? list.join("\n") : f.type === "comma" ? list.join(", ") : list;
    } else if (v !== undefined && v !== null) {
      values[f.key] = String(v);
    } else {
      const first = f.type === "select" || f.type === "int" ? (f.optional ? "" : f.options?.[0] ?? "") : "";
      values[f.key] = typeof f.initial === "string" ? f.initial : first;
    }
  }
  return { values, sources: (meta.sources ?? []).map((s) => ({ ...s })), body };
}

/**
 * Applies the form onto the original frontmatter. Fields the schema does not
 * know are kept untouched; empty optional fields are removed from the file.
 */
export function metaFromForm(kind: EditableKind, base: Partial<Meta>, form: Form): Meta {
  const m: Record<string, unknown> = { ...base, kind };
  for (const f of SCHEMAS[kind]) {
    const raw = form.values[f.key];
    let value: unknown;
    if (f.type === "lines") value = String(raw ?? "").split("\n").map((x) => x.trim()).filter(Boolean);
    else if (f.type === "comma") value = String(raw ?? "").split(",").map((x) => x.trim()).filter(Boolean);
    else if (f.type === "multi" || f.type === "refs") value = strings(raw);
    else if (f.type === "int") value = raw === "" ? "" : Number(raw);
    else value = String(raw ?? "").trim();
    if (value === "" || (Array.isArray(value) && value.length === 0)) delete m[f.key];
    else m[f.key] = value;
  }
  const sources = form.sources
    .map((s) => ({ ...s, title: s.title.trim(), url: s.url?.trim() || undefined }))
    .filter((s) => s.title)
    .map((s) => JSON.parse(JSON.stringify(s)) as Source); // drop undefined keys
  if (sources.length) m.sources = sources;
  else delete m.sources;
  return m as Meta;
}

/** Fields grouped in schema order; ungrouped fields come first. */
export function groups(kind: EditableKind): [string, Field[]][] {
  const out: [string, Field[]][] = [];
  for (const f of SCHEMAS[kind]) {
    const g = f.group ?? "";
    const last = out[out.length - 1];
    if (last && last[0] === g) last[1].push(f);
    else out.push([g, [f]]);
  }
  return out;
}

/** Next free RUN-<CODE>-<NNN> for a domain code, e.g. "K8S". */
export function nextProcedureId(existing: string[], code: string): string {
  const c = code.toUpperCase().replace(/[^A-Z0-9]/g, "") || "GEN";
  return nextNumbered(existing, `RUN-${c}-`);
}

export function nextRiskId(existing: string[]): string {
  return nextNumbered(existing, "RISK-");
}

function nextNumbered(existing: string[], prefix: string): string {
  const max = existing
    .filter((id) => id.startsWith(prefix))
    .map((id) => Number(id.slice(prefix.length)))
    .filter(Number.isInteger)
    .reduce((a, b) => Math.max(a, b), 0);
  return `${prefix}${String(max + 1).padStart(3, "0")}`;
}

/** Local calendar date, YYYY-MM-DD. */
export function localToday(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

/** Id from a title: ("asset", "Orders API") -> "asset-orders-api". */
export function slugId(prefix: string, title: string): string {
  const slug = title
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return slug ? `${prefix}-${slug}` : "";
}

/** Initial id for a new document, and whether it follows the title. */
export function initialId(kind: EditableKind, existing: string[]): { id: string; fromTitle?: string } {
  if (kind === "procedure") return { id: nextProcedureId(existing, "K8S") };
  if (kind === "risk") return { id: nextRiskId(existing) };
  if (kind === "adr") return { id: nextNumbered(existing, "ADR-") };
  return { id: "", fromTitle: kind === "term" ? "term" : "asset" };
}
