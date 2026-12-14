import { invoke } from "@tauri-apps/api/core";
import type { ArchitectureChange, ArchitectureMeta, Finding } from "./lib/architecture";
import type { Bump, Doc, DocKind, ExportFormat, Hit, ImportReport, Meta, Recent, Status, Summary, WorkspaceKind } from "./types";

export const api = {
  workspaceCreate: (path: string, name: string, kind: WorkspaceKind, starter: boolean) =>
    invoke<Status>("workspace_create", { path, name, kind, starter }),
  workspaceOpen: (path: string) => invoke<Status>("workspace_open", { path }),
  workspaceRecent: () => invoke<Recent[]>("workspace_recent"),
  workspaceStatus: () => invoke<Status | null>("workspace_status"),
  workspaceClose: () => invoke<void>("workspace_close"),
  docList: (kind: DocKind) => invoke<Summary[]>("doc_list", { kind }),
  docGet: (id: string) => invoke<Doc>("doc_get", { id }),
  search: (query: string, limit?: number) => invoke<Hit[]>("search", { query, limit }),
  documentsImport: (path: string, kind: DocKind) => invoke<[ImportReport, Status]>("documents_import", { path, kind }),
  inventoryExportCsv: (path: string) => invoke<number>("inventory_export_csv", { path }),
  docValidate: (meta: Meta, body: string) => invoke<string[]>("doc_validate", { meta, body }),
  architectureReview: (meta: ArchitectureMeta) => invoke<Finding[]>("architecture_review", { meta }),
  architectureCompare: (id: string) => invoke<ArchitectureChange[]>("architecture_compare", { id }),
  docSave: (request: {
    original_id: string | null;
    base_revision: string | null;
    meta: Meta;
    body: string;
    bump: Bump | null;
    note: string | null;
    today: string;
  }) => invoke<[string, Status]>("doc_save", { request }),
  runbookExport: (request: { ids: string[]; format: ExportFormat; title: string; selection: string; today: string; path: string }) =>
    invoke<void>("runbook_export", { request }),
};

/** Tauri rejects with the Rust error string. */
export function errorText(e: unknown): string {
  if (typeof e === "string") return e;
  if (Array.isArray(e)) return e.join("; ");
  return e instanceof Error ? e.message : JSON.stringify(e);
}
