// v1.7 types and pure helpers: Migration Studio, Observability Studio, Readiness Review, Export Builder.

import type { DocKind, Summary } from "../types";

export interface V17Finding {
  severity: "critical" | "high" | "medium" | "low" | "info";
  rule: string;
  message: string;
  recommendation: string;
}

// ------------------------------------------------------------------ Migration Studio

export interface MigrationPhase {
  name: string;
  owner?: string;
  duration_minutes: number;
  verification: string;
  rollback_step: string;
  done: boolean;
}

export interface MigrationCheck {
  label: string;
  category: string;
  required: boolean;
  passed: boolean;
}

export interface MigrationAssessment {
  total_duration_minutes: number;
  phases_total: number;
  phases_done: number;
  phases_with_rollback: number;
  required_checks_total: number;
  required_checks_passed: number;
  readiness: "ready" | "conditional" | "not-ready";
  findings: V17Finding[];
}

export const MIGRATION_STRATEGIES: [string, string][] = [
  ["blue-green", "Blue-Green"],
  ["canary", "Canary"],
  ["strangler-fig", "Strangler Fig"],
  ["parallel-run", "Parallel Run"],
  ["expand-contract", "Expand & Contract"],
  ["big-bang", "Big Bang"],
];

export const MIGRATION_STATUS_LABEL: Record<string, string> = {
  draft: "Bozza",
  planned: "Pianificata",
  "in-progress": "In corso",
  completed: "Completata",
  "rolled-back": "Rollback eseguito",
};

export const READINESS_LABEL: Record<string, string> = {
  ready: "Pronta al cutover",
  conditional: "Pronta con riserva",
  "not-ready": "Non pronta",
};

export const READINESS_STYLE: Record<string, string> = {
  ready: "bg-emerald-100 text-emerald-900",
  conditional: "bg-amber-100 text-amber-900",
  "not-ready": "bg-red-700 text-white",
};

// ------------------------------------------------------------------ Observability Studio

export interface BurnPolicy {
  name: string;
  severity: string;
  burn_rate: number;
  long_window: string;
  short_window: string;
  budget_consumed_pct: number;
  error_threshold_pct: number;
}

export interface SloAssessment {
  error_budget_pct: number;
  error_budget_minutes: number;
  allowed_bad_per_100k: number;
  burn_policies: BurnPolicy[];
  findings: V17Finding[];
  prometheus_rule_yaml: string;
  otel_snippet_yaml: string;
}

export interface CoverageRow {
  asset_id: string;
  asset_title: string;
  criticality: string;
  slo_count: number;
  indicators: string[];
  missing_signals: string[];
}

export const SLO_INDICATORS: [string, string][] = [
  ["availability", "Disponibilità"],
  ["latency", "Latenza"],
  ["error-rate", "Error rate"],
  ["saturation", "Saturazione"],
  ["freshness", "Freschezza dati"],
  ["throughput", "Throughput"],
];

// ------------------------------------------------------------------ Readiness Review

export interface ReadinessItem {
  pillar: string;
  label: string;
  required: boolean;
  status: "pending" | "passed" | "failed" | "waived";
  note?: string;
}

export interface EvidenceSignal {
  pillar: string;
  label: string;
  status: "ok" | "warning" | "blocking" | "missing";
  detail: string;
  doc_id: string | null;
}

export interface ReadinessEvaluation {
  verdict: "approved" | "conditional" | "blocked";
  score_pct: number;
  passed: number;
  failed: number;
  waived: number;
  pending: number;
  blocking_reasons: string[];
  signals: EvidenceSignal[];
}

export const PRR_PILLARS: [string, string][] = [
  ["architecture", "Architettura e resilienza"],
  ["backup-dr", "Backup e Disaster Recovery"],
  ["observability", "Osservabilità e alerting"],
  ["security", "Sicurezza e segreti"],
  ["operations", "Operazioni e runbook"],
  ["deployment", "Rilascio e rollback"],
];

export const PRR_VERDICT_LABEL: Record<string, string> = {
  approved: "Approvata",
  conditional: "Con riserva",
  blocked: "Bloccata",
};

export const PRR_VERDICT_STYLE: Record<string, string> = {
  approved: "bg-emerald-100 text-emerald-900",
  conditional: "bg-amber-100 text-amber-900",
  blocked: "bg-red-700 text-white",
};

export function defaultReadinessItems(): ReadinessItem[] {
  return [
    { pillar: "architecture", label: "Vista architetturale aggiornata e senza SPOF critici", required: true, status: "pending" },
    { pillar: "backup-dr", label: "Strategia di backup definita e restore test verificato", required: true, status: "pending" },
    { pillar: "observability", label: "SLO, dashboard e alert di burn-rate configurati", required: true, status: "pending" },
    { pillar: "security", label: "Nessun segreto in chiaro e permessi a minimo privilegio", required: true, status: "pending" },
    { pillar: "operations", label: "Runbook operativi approvati e owner on-call assegnato", required: true, status: "pending" },
    { pillar: "deployment", label: "Procedura di rollback provata e finestra di rilascio concordata", required: true, status: "pending" },
  ];
}

// ------------------------------------------------------------------ Export Builder & Bundle

export type BundleFormat = "docx" | "pdf" | "markdown" | "html" | "bundle";
export type SanitizeMode = "none" | "standard" | "strict";
export type BundleProfile = "handbook" | "executive" | "audit" | "custom";

export interface SanitizationReport {
  mode: string;
  total_redactions: number;
  secrets: number;
  ips: number;
  internal_hosts: number;
  emails: number;
  aws_accounts: number;
  local_paths: number;
}

export interface BundleRequest {
  ids: string[];
  title: string;
  profile: string;
  format: BundleFormat;
  sanitize: SanitizeMode;
  today: string;
  path: string;
}

export interface BundleResult {
  path: string;
  format: BundleFormat;
  documents: number;
  bytes: number;
  files_in_bundle: number;
  sanitization: SanitizationReport;
}

export const EXPORTABLE_KINDS: [DocKind, string][] = [
  ["architecture", "Architetture"],
  ["adr", "Decisioni (ADR)"],
  ["procedure", "Runbook"],
  ["asset", "Asset Inventory"],
  ["risk", "Rischi"],
  ["backup_strategy", "Strategie Backup"],
  ["backup_report", "Report Backup Lab"],
  ["validation_report", "Report Validation Lab"],
  ["migration_plan", "Piani di migrazione"],
  ["slo", "SLO"],
  ["readiness_review", "Readiness Review"],
  ["backlog_item", "Backlog"],
  ["raci", "Matrici RACI"],
];

const PROFILE_KINDS: Record<Exclude<BundleProfile, "custom">, DocKind[]> = {
  handbook: ["architecture", "procedure", "slo", "backup_strategy", "migration_plan"],
  executive: ["architecture", "adr", "risk", "readiness_review", "migration_plan"],
  audit: ["asset", "risk", "backup_strategy", "backup_report", "validation_report", "readiness_review", "adr"],
};

/** Selects document ids matching a preset profile, preserving deterministic order. */
export function selectForProfile(docs: Summary[], profile: BundleProfile): string[] {
  if (profile === "custom") return [];
  const kinds = PROFILE_KINDS[profile];
  return kinds.flatMap((k) => docs.filter((d) => d.kind === k).map((d) => d.id));
}

/** Moves an item up (-1) or down (+1) in an ordered list without mutating. */
export function reorder(ids: string[], index: number, delta: -1 | 1): string[] {
  const target = index + delta;
  if (index < 0 || index >= ids.length || target < 0 || target >= ids.length) return ids;
  const next = [...ids];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

/** Next sequential id for a prefix like `MIG`, `SLO`, `PRR`. */
export function nextCode(prefix: string, existing: string[]): string {
  const max = existing
    .map((id) => (id.startsWith(`${prefix}-`) ? Number(id.slice(prefix.length + 1)) : 0))
    .filter((n) => Number.isFinite(n))
    .reduce((a, b) => Math.max(a, b), 0);
  return `${prefix}-${String(max + 1).padStart(3, "0")}`;
}

export function formatMinutes(m: number): string {
  if (m >= 60) {
    const h = Math.floor(m / 60);
    const rem = Math.round(m % 60);
    return rem ? `${h} h ${rem} min` : `${h} h`;
  }
  return `${Math.round(m * 10) / 10} min`;
}
