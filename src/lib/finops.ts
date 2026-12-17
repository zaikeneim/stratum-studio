export interface WorkloadCapacity {
  id: string;
  name: string;
  asset_id?: string | null;
  current_replicas: number;
  baseline_rps: number;
  peak_multiplier: number;
  target_utilization_pct: number;
  cpu_per_replica_mcpu: number;
  memory_per_replica_mib: number;
  storage_gb: number;
  storage_growth_gb_month: number;
  backup_retention_copies: number;
  basis: "estimate" | "measured" | string;
}

export interface CostLineItem {
  id: string;
  category: "compute" | "storage" | "database" | "network" | "backup" | "observability" | "other" | string;
  label: string;
  asset_id?: string | null;
  unit: string;
  quantity: number;
  unit_price: number;
  currency: "EUR" | "USD" | string;
  region: string;
  source: string;
  price_date: string;
  basis: "estimate" | "measured" | string;
  scenario: "as-is" | "to-be" | string;
}

export interface CapacityFinopsPlan {
  id: string;
  title: string;
  environment: "lab" | "dev" | "staging" | "prod" | string;
  architecture_id?: string | null;
  horizon_months: number;
  currency: "EUR" | "USD" | string;
  notes: string;
  workloads: WorkloadCapacity[];
  cost_items: CostLineItem[];
}

export interface WorkloadEvaluation {
  id: string;
  name: string;
  basis: string;
  current_replicas: number;
  recommended_min_replicas: number;
  peak_replicas: number;
  baseline_cpu_cores: number;
  peak_cpu_cores: number;
  baseline_memory_gib: number;
  peak_memory_gib: number;
  projected_storage_gb: number;
  projected_backup_storage_gb: number;
  warnings: string[];
}

export interface PlanEvaluation {
  plan_id: string;
  horizon_months: number;
  currency: string;
  mixed_currencies: string[];
  workloads: WorkloadEvaluation[];
  total_baseline_cpu_cores: number;
  total_peak_cpu_cores: number;
  total_baseline_memory_gib: number;
  total_peak_memory_gib: number;
  total_projected_storage_gb: number;
  as_is_monthly: number;
  to_be_monthly: number;
  monthly_delta: number;
  estimated_monthly: number;
  measured_monthly: number;
  annual_estimate: number;
  by_category_as_is: Record<string, number>;
  by_category_to_be: Record<string, number>;
  warnings: string[];
}

export const COST_CATEGORY_LABEL: Record<string, string> = {
  compute: "Compute",
  storage: "Storage",
  database: "Database",
  network: "Networking",
  backup: "Backup & DR",
  observability: "Observability",
  other: "Altro",
};

export const BASIS_LABEL: Record<string, string> = {
  estimate: "Stima dichiarata",
  measured: "Valore misurato",
};

export function formatMoney(amount: number, currency: string): string {
  const sym = currency === "USD" ? "$" : "€";
  return `${amount.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${sym}`;
}

export function createEmptyCostItem(index: number, currency: string, today: string): CostLineItem {
  return {
    id: `cost-${index + 1}`,
    category: "compute",
    label: `Voce costo ${index + 1}`,
    asset_id: null,
    unit: "istanza/mese",
    quantity: 1,
    unit_price: 0,
    currency,
    region: "eu-south-1",
    source: "",
    price_date: today,
    basis: "estimate",
    scenario: "as-is",
  };
}
