export interface SourceStatus {
  source: "designed" | "generated" | "imported" | "git" | "discovered" | string;
  label: string;
  available: boolean;
  detail: string;
}

export interface DriftItem {
  subject: string;
  property: string;
  status: "aligned" | "drift" | "not-detected";
  severity: "critical" | "high" | "medium" | "low" | "info";
  designed?: string | null;
  generated?: string | null;
  imported?: string | null;
  discovered?: string | null;
  explanation: string;
}

export interface ImpactedArtifact {
  id: string;
  kind: "procedure" | "slo" | "backup_strategy" | "adr" | "dr_plan" | string;
  title: string;
  state: "review-required" | string;
  reason: string;
}

export interface DriftSummary {
  aligned: number;
  drift: number;
  not_detected: number;
  impacted_review_required: number;
}

export interface DriftReport {
  architecture_id: string;
  architecture_title: string;
  analyzed_at: string;
  sources: SourceStatus[];
  git_dirty_infra_files: string[];
  items: DriftItem[];
  impacted: ImpactedArtifact[];
  summary: DriftSummary;
}

export const DRIFT_STATUS_LABEL: Record<DriftItem["status"], string> = {
  aligned: "Allineato",
  drift: "Drift confermato",
  "not-detected": "Non rilevato",
};

export const ARTIFACT_KIND_LABEL: Record<string, string> = {
  procedure: "Runbook",
  slo: "SLO",
  backup_strategy: "Strategia Backup",
  adr: "ADR",
  dr_plan: "Piano DR",
};

export function filterDriftItems(items: DriftItem[], filter: "all" | DriftItem["status"]): DriftItem[] {
  return filter === "all" ? items : items.filter((i) => i.status === filter);
}
