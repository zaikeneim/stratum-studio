export type PackSource = "bundled" | "workspace" | "workspace-override";

export interface PackCapabilities {
  architecture: boolean;
  academy: boolean;
  glossary: boolean;
  commands: boolean;
  runbooks: boolean;
  troubleshooting: boolean;
  incidents: boolean;
  docker: boolean;
  kubernetes: boolean;
  helm: boolean;
  observability: boolean;
  backup: boolean;
  disasterRecovery: boolean;
  labs: boolean;
}

export interface PackCounts {
  components: number;
  commands: number;
  tracks: number;
  lessons: number;
  terms: number;
  runbooks: number;
  templates: number;
  labs: number;
}

export interface PackSummary {
  id: string;
  name: string;
  description: string;
  category: string;
  pack_version: string;
  schema_version: number;
  min_stratum_version: string;
  content_version: string;
  author: string;
  license: string;
  validation_status: string;
  source: PackSource;
  active: boolean;
  default_active: boolean;
  compatible: boolean;
  content_hash: string;
  /** True only when the pack carried a checksum file that matched. */
  checksum_verified: boolean;
  file_count: number;
  total_bytes: number;
  capabilities: PackCapabilities;
  dependencies: string[];
  integrations: string[];
  counts: PackCounts;
  warnings: string[];
  history_count: number;
}

export interface PackIssue {
  pack_id: string;
  error: string;
}

export interface CatalogResponse {
  stratum_version: string;
  packs: PackSummary[];
  issues: PackIssue[];
  categories: string[];
}

export interface DocSection {
  title: string;
  url: string;
}

export interface PackDocs {
  homepage?: string;
  official?: string;
  sections: DocSection[];
}

export interface SupportedVersion {
  version: string;
  note?: string;
  verifiedAt?: string;
  source?: string;
}

export interface NamedItem {
  id: string;
  title: string;
  detail: string;
}

export interface PackSnapshot {
  snapshot_id: string;
  pack_version: string;
  content_hash: string;
  saved_at: string;
}

export interface PackDetail {
  summary: PackSummary;
  documentation: PackDocs;
  supported_versions: SupportedVersion[];
  components: NamedItem[];
  commands: NamedItem[];
  tracks: NamedItem[];
  lessons: NamedItem[];
  terms: NamedItem[];
  runbooks: NamedItem[];
  templates: NamedItem[];
  labs: NamedItem[];
  history: PackSnapshot[];
}

export interface CoverageItem {
  key: string;
  label: string;
  present: boolean;
  count: number;
}

export interface CoverageSummary {
  covered: number;
  total: number;
  items: CoverageItem[];
}

export interface DependencyStatus {
  id: string;
  installed: boolean;
  active: boolean;
}

export interface BackupStatusItem {
  id: string;
  title: string;
  asset: string;
  last_test?: string | null;
  status: string;
}

export interface TechnologyDashboard {
  detail: PackDetail;
  dependencies: DependencyStatus[];
  coverage: CoverageSummary;
  workspace_versions: string[];
  linked_assets: NamedItem[];
  linked_architectures: NamedItem[];
  linked_runbooks: NamedItem[];
  linked_risks: NamedItem[];
  linked_backups: BackupStatusItem[];
  linked_slos: NamedItem[];
  customized_docs: NamedItem[];
  compatibility_warnings: string[];
}

export interface ExportPackResult {
  path: string;
  files: number;
  bytes: number;
  content_hash: string;
}

export interface BuilderComponent {
  id: string;
  title: string;
  element_type: "system" | "container" | "component";
  asset_type: string | null;
  technology: string;
  port?: number | null;
  protocol?: string | null;
  description?: string | null;
}

export interface BuilderConcept {
  id: string;
  title: string;
  summary: string;
  example: string;
  operational_relevance: string;
}

export interface BuilderCommand {
  id: string;
  title: string;
  operation: string;
  purpose: string;
  argv: string[];
  risk: "read-only" | "reversible" | "potentially-destructive" | "destructive";
  rollback?: string | null;
}

export interface BuilderRunbook {
  id: string;
  title: string;
  domain: string;
  category: "triage" | "diagnosis" | "remediation" | "backup" | "dr" | "checklist";
  risk: "read-only" | "write" | "destructive";
  purpose: string;
  procedure: string;
  rollback: string;
}

export interface PackBuilderRequest {
  id: string;
  name: string;
  description: string;
  category: string;
  author: string;
  license: string;
  homepage?: string | null;
  official_docs?: string | null;
  supported_versions: SupportedVersion[];
  dependencies: string[];
  integrations: string[];
  components: BuilderComponent[];
  concepts: BuilderConcept[];
  commands: BuilderCommand[];
  runbooks: BuilderRunbook[];
  activate: boolean;
}

export const PACK_CATEGORY_LABEL: Record<string, string> = {
  "containers-and-orchestration": "Container e orchestrazione",
  "infrastructure-as-code": "Infrastructure as Code",
  cloud: "Cloud",
  databases: "Database",
  messaging: "Messaging",
  "application-engineering": "Application engineering",
  "identity-and-access": "Identity e sicurezza",
  observability: "Observability",
  "software-quality": "Software quality",
  "operating-systems-and-networking": "Sistemi operativi e rete",
  "platform-and-reliability": "Piattaforma e affidabilità",
  custom: "Personalizzati",
};

export const VALIDATION_STATUS_LABEL: Record<string, string> = {
  draft: "Bozza",
  "documentation-verified": "Verificato su docs",
  "lab-validated": "Validato in lab",
  "review-required": "Revisione richiesta",
};

export const PACK_SOURCE_LABEL: Record<PackSource, string> = {
  bundled: "Integrato",
  workspace: "Workspace",
  "workspace-override": "Override locale",
};

export const CAPABILITY_ITEMS: { key: keyof PackCapabilities; label: string }[] = [
  { key: "architecture", label: "Architettura" },
  { key: "academy", label: "Academy" },
  { key: "glossary", label: "Glossario" },
  { key: "commands", label: "Comandi" },
  { key: "runbooks", label: "Runbook" },
  { key: "troubleshooting", label: "Troubleshooting" },
  { key: "incidents", label: "Incidenti" },
  { key: "docker", label: "Docker" },
  { key: "kubernetes", label: "Kubernetes" },
  { key: "helm", label: "Helm" },
  { key: "observability", label: "Observability" },
  { key: "backup", label: "Backup" },
  { key: "disasterRecovery", label: "Disaster Recovery" },
  { key: "labs", label: "Engineering Lab" },
];

export type PackStatusFilter = "all" | "active" | "available" | "workspace";

export function filterPacks(
  packs: PackSummary[],
  query: string,
  category: string,
  status: PackStatusFilter,
): PackSummary[] {
  const q = query.trim().toLowerCase();
  return packs.filter((p) => {
    if (category && category !== "all" && p.category !== category) return false;
    if (status === "active" && !p.active) return false;
    if (status === "available" && p.active) return false;
    if (status === "workspace" && p.source === "bundled") return false;
    if (!q) return true;
    return (
      p.id.toLowerCase().includes(q) ||
      p.name.toLowerCase().includes(q) ||
      p.description.toLowerCase().includes(q) ||
      p.category.toLowerCase().includes(q) ||
      (PACK_CATEGORY_LABEL[p.category] ?? "").toLowerCase().includes(q)
    );
  });
}

export function totalPackItems(c: PackCounts): number {
  return c.components + c.commands + c.tracks + c.lessons + c.terms + c.runbooks + c.templates + c.labs;
}

export function emptyBuilderRequest(): PackBuilderRequest {
  return {
    id: "",
    name: "",
    description: "",
    category: "custom",
    author: "",
    license: "Proprietary",
    homepage: "",
    official_docs: "",
    supported_versions: [],
    dependencies: [],
    integrations: [],
    components: [],
    concepts: [],
    commands: [],
    runbooks: [],
    activate: true,
  };
}
