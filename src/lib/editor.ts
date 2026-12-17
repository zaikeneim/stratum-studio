import type { Meta, Source } from "../types";
import { BACKLOG_STATUS_LABEL, BACKLOG_TYPE_LABEL, ESCALATION_LABEL, HORIZON_LABEL } from "./governance";
import { APPROVAL_LABEL, APPROVALS, RISK_LABEL, RUNBOOK_TYPE_LABEL, VALIDATION_LABEL } from "./runbook";

/** Kinds the app can create and edit. */
export type EditableKind = "procedure" | "term" | "asset" | "risk" | "adr" | "backlog_item" | "raci" | "onboarding" | "backup_strategy";

export type FieldType =
  | "text"
  | "textarea"
  | "select" // single value from options
  | "int" // integer from options
  | "multi" // checkboxes from options
  | "lines" // list, one per line
  | "comma" // list, comma separated
  | "refs" // list of ids of another kind, picked from the workspace
  | "date"
  | "number" // free number
  | "bool" // yes / no / not stated
  | "rows"; // list of records edited as a table, see `columns`

export interface Column {
  key: string;
  label: string;
  type: "text" | "phase" | "check";
  required?: boolean;
}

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
  refKind?: "asset" | "architecture" | "risk" | "adr";
  columns?: Column[];
  group?: string;
}

const ENVIRONMENTS = ["lab", "dev", "staging", "prod"];

/** (technology, method, label), as in `dr.rs`. */
export const BACKUP_METHODS = [
  ["postgresql", "logical-dump", "Backup logico (pg_dump)"],
  ["postgresql", "physical-pitr", "Backup fisico + WAL archiving (PITR)"],
  ["postgresql", "managed-snapshot", "Snapshot gestito (es. RDS)"],
  ["postgresql", "pgbackrest-barman", "Backup continuo WAL (pgBackRest / Barman / CloudNativePG)"],
  ["mongodb", "logical-dump-oplog", "Backup logico con oplog (mongodump)"],
  ["mongodb", "filesystem-snapshot", "Snapshot coordinato del filesystem"],
  ["mongodb", "managed-backup", "Backup gestito continuo (es. Atlas)"],
  ["kubernetes", "gitops-manifests", "Ricostruzione dichiarativa GitOps + PV snapshot"],
  ["kubernetes", "etcd-snapshot", "Snapshot etcd (cluster autogestiti)"],
  ["kubernetes", "velero-crd", "Backup CRD/risorse + CSI VolumeSnapshot (Velero)"],
  ["rabbitmq", "definitions-export", "Export definitions, topology e policy"],
  ["redis", "redis-rdb", "Snapshot RDB (BGSAVE)"],
  ["redis", "redis-aof", "Append-Only File (AOF) + RDB continuo"],
  ["keycloak", "keycloak-db-realm", "Backup DB PostgreSQL + realm/provider/temi/certificati"],
  ["keycloak", "keycloak-realm-only", "Solo export realm (configurazione parziale)"],
  ["terraform", "terraform-state-versioned", "State remoto versionato con locking e cifratura"],
] as const;

export const BACKUP_TECHNOLOGY_LABEL: Record<string, string> = {
  postgresql: "PostgreSQL",
  mongodb: "MongoDB",
  kubernetes: "Kubernetes",
  rabbitmq: "RabbitMQ",
  redis: "Redis",
  keycloak: "Keycloak",
  terraform: "Terraform State",
};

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

const SCALE_10 = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"];
const FIBONACCI = ["1", "2", "3", "5", "8", "13", "20"];

export const SCHEMAS: Record<EditableKind, Field[]> = {
  backlog_item: [
    { key: "id", label: "Id", type: "text", hint: "BL-<NNN>" },
    { key: "title", label: "Titolo", type: "text" },
    { key: "item_type", label: "Tipo", type: "select", options: Object.keys(BACKLOG_TYPE_LABEL), labels: BACKLOG_TYPE_LABEL },
    { key: "status", label: "Stato", type: "select", options: Object.keys(BACKLOG_STATUS_LABEL), labels: BACKLOG_STATUS_LABEL },
    { key: "horizon", label: "Roadmap", type: "select", options: Object.keys(HORIZON_LABEL), labels: HORIZON_LABEL, optional: true },
    { key: "owner", label: "Responsabile", type: "text" },
    { key: "closed_at", label: "Completato il", type: "date", hint: "impostata al salvataggio se vuota" },
    { key: "interest", label: "Costo del rinvio", type: "textarea", hint: "per il debito tecnico" },
    { key: "impact", label: "Impatto sul prodotto", type: "int", options: SCALE_10, optional: true, group: "Valutazione pesata (1–10)" },
    { key: "risk_reduction", label: "Riduzione del rischio", type: "int", options: SCALE_10, optional: true, group: "Valutazione pesata (1–10)" },
    { key: "urgency", label: "Urgenza", type: "int", options: SCALE_10, optional: true, group: "Valutazione pesata (1–10)" },
    { key: "effort", label: "Sforzo", type: "int", options: SCALE_10, optional: true, group: "Valutazione pesata (1–10)" },
    { key: "rice_reach", label: "Reach (utenti o eventi per periodo)", type: "number", group: "RICE" },
    { key: "rice_impact", label: "Impatto", type: "int", options: ["0.25", "0.5", "1", "2", "3"], labels: { "0.25": "0.25 minimo", "0.5": "0.5 basso", "1": "1 medio", "2": "2 alto", "3": "3 massiccio" }, optional: true, group: "RICE" },
    { key: "rice_confidence", label: "Confidenza", type: "int", options: ["50", "80", "100"], labels: { "50": "50%", "80": "80%", "100": "100%" }, optional: true, group: "RICE" },
    { key: "rice_effort", label: "Sforzo (mesi persona)", type: "number", group: "RICE" },
    { key: "wsjf_value", label: "Valore di business", type: "int", options: FIBONACCI, optional: true, group: "WSJF (Fibonacci)" },
    { key: "wsjf_time", label: "Criticità temporale", type: "int", options: FIBONACCI, optional: true, group: "WSJF (Fibonacci)" },
    { key: "wsjf_risk", label: "Riduzione rischio / opportunità", type: "int", options: FIBONACCI, optional: true, group: "WSJF (Fibonacci)" },
    { key: "wsjf_size", label: "Dimensione del lavoro", type: "int", options: FIBONACCI, optional: true, group: "WSJF (Fibonacci)" },
    { key: "escalation", label: "Escalation", type: "select", options: Object.keys(ESCALATION_LABEL), labels: ESCALATION_LABEL, optional: true, hint: "precede qualsiasi punteggio", group: "Escalation" },
    { key: "escalation_note", label: "Motivo e riferimento", type: "textarea", group: "Escalation" },
    { key: "assets", label: "Asset coinvolti", type: "refs", refKind: "asset", group: "Collegamenti" },
    { key: "risks", label: "Rischi affrontati", type: "refs", refKind: "risk", group: "Collegamenti" },
    { key: "decisions", label: "Decisioni (ADR)", type: "refs", refKind: "adr", group: "Collegamenti" },
    ...COMMON_TAIL,
  ],
  raci: [
    { key: "id", label: "Id", type: "text", hint: "RACI-<NNN>" },
    { key: "title", label: "Ambito", type: "text", placeholder: "Rilasci del servizio ordini" },
    {
      key: "activities", label: "Attività", type: "rows", hint: "più persone separate da virgola; un solo Accountable",
      columns: [
        { key: "activity", label: "Attività", type: "text", required: true },
        { key: "responsible", label: "R", type: "text", required: true },
        { key: "accountable", label: "A", type: "text", required: true },
        { key: "consulted", label: "C", type: "text" },
        { key: "informed", label: "I", type: "text" },
      ],
    },
    { key: "assets", label: "Asset", type: "refs", refKind: "asset" },
    ...COMMON_TAIL,
  ],
  onboarding: [
    { key: "id", label: "Id", type: "text", hint: "ONB-<NNN>" },
    { key: "title", label: "Titolo", type: "text", placeholder: "Primi 90 giorni" },
    { key: "start_date", label: "Primo giorno", type: "date" },
    { key: "role", label: "Ruolo", type: "text", placeholder: "Technical Product Owner" },
    {
      key: "tasks", label: "Attività", type: "rows",
      columns: [
        { key: "phase", label: "Fase", type: "phase", required: true },
        { key: "task", label: "Attività", type: "text", required: true },
        { key: "deliverable", label: "Deliverable", type: "text" },
        { key: "done", label: "Fatto", type: "check" },
      ],
    },
    ...COMMON_TAIL,
  ],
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
  backup_strategy: [
    { key: "id", label: "Id", type: "text", hint: "BKS-<NNN>", group: "Identificazione" },
    { key: "title", label: "Nome", type: "text", placeholder: "Ordini PostgreSQL: pg_dump notturno", group: "Identificazione" },
    { key: "asset", label: "Sistema protetto (asset)", type: "text", hint: "id dell'asset in inventario, facoltativo", group: "Identificazione" },
    { key: "technology", label: "Tecnologia", type: "select", options: Object.keys(BACKUP_TECHNOLOGY_LABEL), labels: BACKUP_TECHNOLOGY_LABEL, group: "Identificazione" },
    { key: "method", label: "Metodo", type: "select", options: BACKUP_METHODS.map((m) => m[1]), labels: Object.fromEntries(BACKUP_METHODS.map((m) => [m[1], m[2]])), group: "Identificazione" },
    { key: "version_compatibility", label: "Versioni compatibili", type: "text", placeholder: "es. PostgreSQL 16–17 / Redis 7", group: "Identificazione" },
    { key: "owner", label: "Responsabile", type: "text", group: "Identificazione" },
    { key: "rpo_minutes", label: "RPO richiesto (minuti)", type: "number", group: "Obiettivi" },
    { key: "rpo_estimate_minutes", label: "RPO stimato (minuti)", type: "number", hint: "stima distinta da obiettivo e misura reale", group: "Obiettivi" },
    { key: "rto_minutes", label: "RTO richiesto (minuti)", type: "number", group: "Obiettivi" },
    { key: "rto_estimate_minutes", label: "RTO stimato (minuti)", type: "number", hint: "stima distinta da obiettivo e misura reale", group: "Obiettivi" },
    { key: "granularity", label: "Granularità restore", type: "select", options: ["cluster", "database", "table-collection", "point-in-time", "config-only"], labels: { cluster: "Intero cluster", database: "Database", "table-collection": "Tabella / Collection", "point-in-time": "Point-in-Time (PITR)", "config-only": "Solo configurazione" }, optional: true, group: "Obiettivi" },
    { key: "consistency", label: "Consistenza", type: "select", options: ["crash-consistent", "application-consistent", "coordinated-snapshot", "point-in-time"], labels: { "crash-consistent": "Crash-consistent", "application-consistent": "Application-consistent", "coordinated-snapshot": "Snapshot coordinato", "point-in-time": "Point-in-Time (WAL/Oplog/AOF)" }, optional: true, group: "Obiettivi" },
    { key: "frequency_hours", label: "Frequenza del backup (ore)", type: "number", group: "Backup" },
    { key: "log_interval_minutes", label: "Intervallo di archiviazione del log (minuti)", type: "number", hint: "solo PITR, AOF e backup continui (archive_timeout, oplog)", group: "Backup" },
    { key: "retention_days", label: "Retention (giorni)", type: "number", group: "Backup" },
    { key: "backup_window", label: "Finestra di backup", type: "text", placeholder: "01:00–03:00", group: "Backup" },
    { key: "restore_test_days", label: "Frequenza dei restore test (giorni)", type: "number", group: "Backup" },
    { key: "backup_verification", label: "Verifica integrità backup", type: "text", placeholder: "es. pg_verifybackup + checksum SHA-256", group: "Backup" },
    { key: "data_gb", label: "Dati (GB)", type: "number", group: "Volumi e costi" },
    { key: "growth_gb_month", label: "Crescita (GB/mese)", type: "number", group: "Volumi e costi" },
    { key: "cost_month", label: "Costo stimato (€/mese)", type: "number", group: "Volumi e costi" },
    { key: "complexity", label: "Complessità operativa", type: "select", options: ["low", "medium", "high"], labels: { low: "Bassa", medium: "Media", high: "Alta" }, optional: true, group: "Volumi e costi" },
    { key: "storage_class", label: "Classe di storage", type: "select", options: ["local", "nas", "s3-standard", "s3-ia", "s3-glacier-instant", "s3-glacier-flexible", "s3-glacier-deep-archive", "ebs-snapshot", "managed-repo"], labels: { local: "Storage locale", nas: "NAS / Rete", "s3-standard": "S3 Standard", "s3-ia": "S3 Infrequent Access", "s3-glacier-instant": "S3 Glacier Instant", "s3-glacier-flexible": "S3 Glacier Flexible (3–5 h)", "s3-glacier-deep-archive": "S3 Glacier Deep Archive (12–48 h)", "ebs-snapshot": "EBS Snapshot", "managed-repo": "Repository gestito" }, optional: true, group: "Protezione" },
    { key: "destination", label: "Destinazione", type: "text", placeholder: "S3 eu-south-1, bucket dedicato", group: "Protezione" },
    { key: "copies", label: "Copie totali dei dati (produzione inclusa)", type: "number", group: "Protezione" },
    { key: "media_types", label: "Tipi di supporto distinti", type: "number", group: "Protezione" },
    { key: "offsite", label: "Copia fuori sede", type: "bool", group: "Protezione" },
    { key: "cross_region", label: "Copia cross-region", type: "bool", group: "Protezione" },
    { key: "cross_account", label: "Copia cross-account", type: "bool", group: "Protezione" },
    { key: "encrypted", label: "Cifrato", type: "bool", group: "Protezione" },
    { key: "immutable", label: "Copia immutabile", type: "bool", group: "Protezione" },
    { key: "deletion_protection", label: "Protezione dalla cancellazione", type: "bool", group: "Protezione" },
    { key: "replica_only", label: "Solo replica HA (NON è un backup)", type: "bool", hint: "segnala esplicitamente se esiste solo replica senza backup indipendente", group: "Protezione" },
    { key: "access_control", label: "Controllo accessi repository", type: "text", placeholder: "IAM ruolo dedicato append-only, MFA delete", group: "Protezione" },
    { key: "dependencies", label: "Dipendenze necessarie al ripristino", type: "lines", hint: "una per riga: chiavi, credenziali (dove sono, non i valori), runbook, persone", group: "Protezione" },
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
    { key: "runbook_type", label: "Tipologia", type: "select", options: ["project", "component", "incident"], labels: RUNBOOK_TYPE_LABEL, optional: true, hint: "vuoto: di progetto" },
    { key: "approval", label: "Stato di approvazione", type: "select", options: APPROVALS, labels: APPROVAL_LABEL, optional: true, hint: "Approvato richiede revisore; Validato richiede la data dell'ultimo test" },
    { key: "owner", label: "Owner", type: "text" },
    { key: "reviewer", label: "Revisore", type: "text" },
    { key: "last_reviewed", label: "Ultima revisione", type: "date" },
    { key: "last_tested", label: "Ultimo test", type: "date" },
    { key: "versions", label: "Versioni supportate", type: "lines", hint: "una per riga" },
    { key: "permissions", label: "Permessi necessari", type: "lines", hint: "uno per riga; mai credenziali" },
    { key: "assets", label: "Asset", type: "refs", refKind: "asset", hint: "obbligatorio per un runbook di componente" },
    { key: "architectures", label: "Architetture di riferimento", type: "refs", refKind: "architecture" },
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
    { key: "sonar_project", label: "Progetto SonarQube", type: "text", hint: "chiave del progetto, per Live Discovery", group: "Qualità" },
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

export type Row = Record<string, string | boolean>;
export type Values = Record<string, string | string[] | Row[]>;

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
    if (f.type === "rows") {
      values[f.key] = Array.isArray(v) ? v.map((r) => rowFromMeta(f.columns!, r)) : [];
    } else if (isList(f.type)) {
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
    if (f.type === "rows") value = (Array.isArray(raw) ? (raw as Row[]) : []).map((r) => rowToMeta(f.columns!, r)).filter((r) => Object.keys(r).length > 0);
    else if (f.type === "number") value = String(raw ?? "").trim() === "" ? "" : Number(String(raw).replace(",", "."));
    else if (f.type === "lines") value = String(raw ?? "").split("\n").map((x) => x.trim()).filter(Boolean);
    else if (f.type === "comma") value = String(raw ?? "").split(",").map((x) => x.trim()).filter(Boolean);
    else if (f.type === "multi" || f.type === "refs") value = strings(raw);
    else if (f.type === "int") value = raw === "" ? "" : Number(raw);
    else if (f.type === "bool") value = raw === "true" ? true : raw === "false" ? false : "";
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

function rowFromMeta(columns: Column[], r: unknown): Row {
  const src = (r && typeof r === "object" ? r : {}) as Record<string, unknown>;
  return Object.fromEntries(columns.map((c) => [c.key, c.type === "check" ? src[c.key] === true : src[c.key] === undefined ? "" : String(src[c.key])]));
}

/** Empty cells are omitted; phases are numbers, checks booleans (false omitted). */
function rowToMeta(columns: Column[], r: Row): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const c of columns) {
    const v = r[c.key];
    if (c.type === "check") {
      if (v === true) out[c.key] = true;
    } else if (typeof v === "string" && v.trim()) {
      out[c.key] = c.type === "phase" ? Number(v) : v.trim();
    }
  }
  return out;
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
  if (kind === "backlog_item") return { id: nextNumbered(existing, "BL-") };
  if (kind === "raci") return { id: nextNumbered(existing, "RACI-") };
  if (kind === "onboarding") return { id: nextNumbered(existing, "ONB-") };
  if (kind === "backup_strategy") return { id: nextNumbered(existing, "BKS-") };
  return { id: "", fromTitle: kind === "term" ? "term" : "asset" };
}
