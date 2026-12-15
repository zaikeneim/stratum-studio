import type { Summary } from "../types";

export interface DrFinding {
  severity: "critical" | "high" | "medium" | "low" | "info";
  rule: string;
  message: string;
  recommendation: string;
}

export interface Assessment {
  theoretical_rpo_minutes: number;
  rto_estimate_minutes: number | null;
  copies_kept: number;
  storage_gb: number | null;
  rule_321: { copies: number | null; media_types: number | null; offsite: boolean | null; immutable: boolean | null; ok: boolean };
  status: string;
  last_report: string | null;
  observed_rpo_seconds: number | null;
  measured_rto_seconds: number | null;
  lab_scenario: string | null;
  findings: DrFinding[];
}

export interface DrDoctor {
  docker: string | null;
  daemon: boolean;
  images: [string, boolean][];
  problems: string[];
}

export const DR_STATUS_LABEL: Record<string, string> = {
  verified: "Verificata",
  stale: "Verifica scaduta",
  outdated: "Verifica obsoleta",
  failed: "Validazione fallita",
  partial: "Validazione parziale",
  inconclusive: "Validazione non conclusiva",
  blocked: "Validazione bloccata",
  "not-tested": "Non verificata",
};

export const OUTCOME_LABEL: Record<string, string> = {
  passed: "Superato",
  failed: "Fallito",
  partial: "Parziale",
  inconclusive: "Non conclusivo",
  blocked: "Bloccato",
};

export const SCENARIO_LABEL: Record<string, string> = {
  "pg-dump": "PostgreSQL: pg_dump, perdita del database, pg_restore",
  "pg-pitr": "PostgreSQL: pg_basebackup + WAL, tabella cancellata, recovery a un istante",
  "mongo-dump-oplog": "MongoDB: mongodump --oplog, perdita del database, mongorestore --oplogReplay",
};

export const SEVERITY_ORDER = ["critical", "high", "medium", "low", "info"] as const;

/** Minutes as a readable duration. */
export function minutes(m: number | null | undefined): string {
  if (m === null || m === undefined) return "—";
  if (m >= 1440 && m % 1440 === 0) return `${m / 1440} g`;
  if (m >= 60) return `${+(m / 60).toFixed(1)} h`;
  return `${+m.toFixed(1)} min`;
}

export function seconds(s: number | null | undefined): string {
  if (s === null || s === undefined) return "—";
  return s >= 120 ? minutes(s / 60) : `${s.toFixed(1)} s`;
}

/** Strategies to compare: same protected asset if given, else same technology. */
export function comparable(strategies: Summary[], focus: Summary | undefined): Summary[] {
  if (!focus) return strategies;
  const asset = focus.meta.asset;
  return strategies.filter((s) => (typeof asset === "string" && asset ? s.meta.asset === asset : s.meta.technology === focus.meta.technology));
}

/** Counts of findings by severity, most severe first, skipping zeros. */
export function residualRisk(a: Assessment | undefined): string {
  if (!a) return "—";
  const counts = SEVERITY_ORDER.map((s) => [s, a.findings.filter((f) => f.severity === s).length] as const).filter(([, n]) => n > 0);
  return counts.length ? counts.map(([s, n]) => `${n} ${s}`).join(", ") : "nessuno";
}
