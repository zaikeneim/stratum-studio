export interface RecoveryStep {
  id: string;
  phase: string;
  title: string;
  owner: string;
  verification: string;
  rollback: string;
  estimated_minutes: number;
  node_id?: string | null;
}

export interface DrPlan {
  id: string;
  title: string;
  scope: string;
  disaster_scenario: string;
  business_impact: string;
  architecture_id?: string | null;
  services: string[];
  rto_target_minutes: number;
  rpo_target_minutes: number;
  recovery_strategy: "backup-restore" | "pilot-light" | "warm-standby" | "multi-site-active-active" | string;
  trigger: string;
  decision_authority: string;
  owner: string;
  contacts: string[];
  backup_strategies: string[];
  recovery_environment: string;
  emergency_access_documented: boolean;
  communication_plan: string;
  failback_plan: string;
  lessons_learned: string;
  last_reviewed?: string | null;
  custom_order: string[];
  steps: RecoveryStep[];
}

export interface RecoveryNode {
  order: number;
  node_id: string;
  name: string;
  component: string;
  tier: number;
  tier_label: string;
  asset_id?: string | null;
  depends_on: string[];
  required_by: string[];
  stateful: boolean;
  backup_strategy_ids: string[];
  backup_status: string;
  manual_override: boolean;
}

export interface RecoveryHazard {
  severity: "critical" | "high" | "medium" | "low" | "info";
  kind: string;
  message: string;
  recommendation: string;
  nodes: string[];
}

export interface RecoveryGraph {
  architecture_id: string;
  architecture_title: string;
  nodes: RecoveryNode[];
  cycles: string[][];
  hazards: RecoveryHazard[];
  manual_order_active: boolean;
}

export const RECOVERY_STRATEGY_LABEL: Record<string, string> = {
  "backup-restore": "Backup & Restore (cold DR)",
  "pilot-light": "Pilot Light (dati replicati, compute spento)",
  "warm-standby": "Warm Standby (replica ridotta attiva)",
  "multi-site-active-active": "Multi-Site Active-Active",
};

export function moveOrderItem(ids: string[], index: number, delta: -1 | 1): string[] {
  const next = index + delta;
  if (next < 0 || next >= ids.length) return ids;
  const copy = [...ids];
  const [item] = copy.splice(index, 1);
  copy.splice(next, 0, item);
  return copy;
}

export function totalEstimatedMinutes(steps: RecoveryStep[]): number {
  return steps.reduce((acc, s) => acc + (Number.isFinite(s.estimated_minutes) ? s.estimated_minutes : 0), 0);
}
