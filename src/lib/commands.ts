/** Command Studio types and pure helpers (SPEC §4.12). Rendering and quoting live in the backend. */

export type Risk = "read-only" | "reversible" | "potentially-destructive" | "destructive";

export interface Step {
  argv: string[];
  stdout?: string;
  note?: string;
}

export interface Template {
  id: string;
  tech: string;
  operation: string;
  title: string;
  purpose: string;
  explanation: string;
  risk: Risk;
  privileges: string;
  impact: string;
  versions: string;
  prerequisites: string[];
  expected: string;
  interpretation: string;
  errors: string[];
  next: string[];
  rollback?: string;
  references: { title: string; url: string }[];
  steps: Step[];
}

export interface Tech {
  tech: string;
  title: string;
  commands: Template[];
}

export interface ParamValue {
  value: string;
  source: string;
}

export interface AssetParams {
  params: Record<string, ParamValue>;
  techs: string[];
  environments: string[];
}

export interface Rendered {
  id: string;
  bash: string[];
  powershell: string[];
  missing: string[];
}

export type ScriptFormat = "bash" | "powershell" | "markdown";

export const RISK_LABEL: Record<Risk, string> = {
  "read-only": "Sola lettura",
  reversible: "Modifica reversibile",
  "potentially-destructive": "Potenzialmente distruttiva",
  destructive: "Distruttiva",
};

/** Text plus a shape cue, so the risk does not rely on colour alone. */
export const RISK_STYLE: Record<Risk, string> = {
  "read-only": "bg-emerald-100 text-emerald-900",
  reversible: "bg-amber-100 text-amber-900",
  "potentially-destructive": "bg-orange-200 text-orange-950",
  destructive: "bg-red-200 text-red-950",
};

export const RISK_ICON: Record<Risk, string> = {
  "read-only": "○",
  reversible: "◐",
  "potentially-destructive": "◑",
  destructive: "●",
};

export const OPERATION_LABEL: Record<string, string> = {
  discovery: "Discovery",
  diagnostics: "Diagnostica",
  status: "Stato",
  logs: "Log",
  resources: "Risorse",
  troubleshooting: "Troubleshooting",
  dependencies: "Dipendenze",
  backup: "Backup",
  restore: "Restore",
  health: "Health check",
  upgrade: "Upgrade",
  rollout: "Rollout",
  rollback: "Rollback",
  failover: "Failover",
  config: "Configurazione",
  performance: "Performance",
  security: "Sicurezza",
};

export const PARAM_LABEL: Record<string, string> = {
  context: "Contesto kubectl",
  namespace: "Namespace",
  kind: "Tipo di workload",
  workload: "Nome del workload",
  service: "Service",
  pod: "Pod",
  release: "Release Helm",
  chart: "Chart Helm",
  revision: "Revisione Helm",
  host: "Host",
  port: "Porta",
  database: "Database",
  user: "Utente",
  backup_file: "File di backup",
  backup_dir: "Cartella di backup",
  container: "Container",
  image: "Immagine Docker",
  build_dir: "Build context Docker",
  profile: "Profilo AWS",
  region: "Regione AWS",
  eks_cluster: "Cluster EKS",
  db_instance: "Istanza RDS",
  snapshot_id: "Snapshot RDS",
  target_instance: "Nuova istanza RDS",
  restore_time: "Istante di ripristino (UTC)",
  tf_dir: "Cartella Terraform",
};

/** Parameter names a template uses, in order of first appearance. Same rule as the backend. */
export function paramsOf(t: Template): string[] {
  const out: string[] = [];
  for (const s of t.steps) {
    for (const token of [...s.argv, ...(s.stdout ? [s.stdout] : [])]) {
      for (const m of token.matchAll(/\{([a-z_]+)\}/g)) if (!out.includes(m[1])) out.push(m[1]);
    }
  }
  return out;
}

/** Commands shown for a technology filter and a text query, in catalog order. */
export function visibleCommands(catalog: Tech[], techs: string[], query: string): Template[] {
  const q = query.trim().toLowerCase();
  return catalog
    .filter((t) => techs.length === 0 || techs.includes(t.tech))
    .flatMap((t) => t.commands)
    .filter((c) => !q || [c.id, c.title, c.purpose, OPERATION_LABEL[c.operation] ?? c.operation].some((s) => s.toLowerCase().includes(q)));
}

/** Effective parameters: user edits override what the asset provides; blanks are dropped. */
export function effectiveParams(fromAsset: Record<string, ParamValue>, edits: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(fromAsset)) out[k] = v.value;
  for (const [k, v] of Object.entries(edits)) out[k] = v;
  for (const k of Object.keys(out)) if (!out[k].trim()) delete out[k];
  return out;
}
