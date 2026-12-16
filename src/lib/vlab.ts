// Architecture Validation Lab (SPEC §4.17). Mirrors src-tauri/src/vlab.rs.

export interface VlabScenario {
  id: string;
  title: string;
  /** `app`, `data` or `any`: what the target element must be. */
  target: "app" | "data" | "any";
  risk: string;
  action: string;
  expected: string;
  success: string;
  evidence: string;
  cleanup: string;
  simulated: boolean;
}

export interface VlabTarget {
  id: string;
  name: string;
  role: "app" | "data";
  replicas: number;
  entry: boolean;
}

export interface VlabTargets {
  targets: VlabTarget[];
  skipped: string[];
}

export interface VlabDoctor {
  docker: string | null;
  compose: string | null;
  daemon: boolean;
  images: [string, boolean][];
  problems: string[];
}

export interface VlabRequest {
  architecture: string;
  compare: boolean;
  scenario: string;
  target: string;
  fault_seconds: number;
  availability_min_pct: number;
  recovery_max_s: number;
  p95_max_ms: number;
}

export interface ValidationSummary {
  id: string;
  title: string;
  date: string;
  scenario: string;
  outcome: string;
  /** A view changed after the run, or no longer exists. */
  stale: boolean;
}

export const VLAB_OUTCOME_LABEL: Record<string, string> = {
  passed: "Superato",
  failed: "Fallito",
  partial: "Parziale",
  "not-applicable": "Non applicabile",
  "not-tested": "Non testato",
  inconclusive: "Non conclusivo",
  blocked: "Bloccato",
};

export const VLAB_OUTCOME_STYLE: Record<string, string> = {
  passed: "bg-emerald-100 text-emerald-900",
  partial: "bg-amber-100 text-amber-900",
  failed: "bg-red-700 text-white",
  blocked: "bg-red-100 text-red-900",
};

/** Same bounds as `Request::check`. */
export const LIMITS = {
  fault_seconds: [5, 120],
  availability_min_pct: [0, 100],
  recovery_max_s: [1, 600],
  p95_max_ms: [1, 60000],
} as const;

export function defaultRequest(architecture: string): VlabRequest {
  return { architecture, compare: false, scenario: "instance-loss", target: "", fault_seconds: 20, availability_min_pct: 99, recovery_max_s: 30, p95_max_ms: 1000 };
}

/** Elements a scenario can act on. */
export function targetsFor(scenario: VlabScenario | undefined, targets: VlabTarget[]): VlabTarget[] {
  if (!scenario) return [];
  return targets.filter((t) => scenario.target === "any" || t.role === scenario.target);
}

/** Errors of a request before sending it; empty when it can run. */
export function requestErrors(r: VlabRequest, scenario: VlabScenario | undefined, targets: VlabTarget[]): string[] {
  const e: string[] = [];
  if (!scenario) e.push("Scegli uno scenario.");
  else if (!targetsFor(scenario, targets).some((t) => t.id === r.target)) e.push("Scegli un elemento su cui agisce lo scenario.");
  for (const [k, [min, max]] of Object.entries(LIMITS) as [keyof typeof LIMITS, readonly [number, number]][]) {
    const v = r[k];
    if (!Number.isFinite(v) || v < min || v > max) e.push(`${LABEL[k]}: fra ${min} e ${max}.`);
  }
  return e;
}

const LABEL: Record<keyof typeof LIMITS, string> = {
  fault_seconds: "Durata del guasto (s)",
  availability_min_pct: "Disponibilità minima (%)",
  recovery_max_s: "Recupero massimo (s)",
  p95_max_ms: "p95 massimo (ms)",
};

/** Hint about what a single-instance target means for the expected result. */
export function redundancyHint(scenario: VlabScenario | undefined, target: VlabTarget | undefined): string | null {
  if (!scenario || !target) return null;
  if ((scenario.id === "instance-crash" || scenario.id === "instance-loss") && target.replicas < 2) {
    return `${target.name} ha una sola istanza nel modello: è atteso un disservizio durante il guasto.`;
  }
  if (target.role === "data") return `${target.name} è avviato come istanza singola: replica e failover dei dati non sono riprodotti.`;
  return null;
}
