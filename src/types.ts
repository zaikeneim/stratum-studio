// Mirrors the Rust command payloads (src-tauri/src).

export type WorkspaceKind = "personal" | "company";

export interface Manifest {
  name: string;
  kind: WorkspaceKind;
  schema_version: number;
  packs?: string[];
}

export interface Issue {
  path: string;
  errors: string[];
}

export interface Status {
  path: string;
  manifest: Manifest;
  issues: Issue[];
}

export interface BackupReport {
  path: string;
  files: number;
  bytes: number;
  /** Left out because they must not travel: Terraform state, plans and variables, .env, temporary files. */
  excluded: string[];
}

export interface RestoreReport {
  files: number;
  bytes: number;
  workspace: string;
  created_at: string;
  app_version: string;
}

export interface Recent {
  path: string;
  name: string;
}

export interface Source {
  title: string;
  url?: string;
  version?: string;
  checked_at?: string;
}

/** Frontmatter. Common fields typed; the rest depends on `kind`. */
export interface Meta {
  id: string;
  kind: DocKind;
  title: string;
  tags?: string[];
  tech?: string[];
  links?: string[];
  sources?: Source[];
  verified_at?: string;
  [key: string]: unknown;
}

export type DocKind = "track" | "lesson" | "term" | "procedure" | "asset" | "risk" | "architecture" | "adr" | "backlog_item" | "raci" | "onboarding" | "backup_strategy" | "backup_report" | "validation_report" | "migration_plan" | "slo" | "readiness_review";

export interface Summary {
  id: string;
  kind: DocKind;
  title: string;
  path: string;
  meta: Meta;
}

export interface Doc extends Summary {
  tags: string[];
  body: string;
  /** Hash of the file when indexed; sent back on save to detect external edits. */
  revision: string;
}

export interface HistoryEntry {
  version: string;
  date: string;
  note?: string;
}

export type Bump = "patch" | "minor" | "major";
export type ExportFormat = "a5" | "a4" | "a4-2up" | "booklet" | "markdown" | "html" | "docx";

export interface Hit {
  id: string;
  kind: DocKind;
  title: string;
  snippet: string;
}

export interface ImportReport {
  imported: string[];
  skipped: string[];
  invalid: { entry: string; errors: string[] }[];
}
