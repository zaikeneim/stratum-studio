import { invoke } from "@tauri-apps/api/core";
import type { Doc, DocKind, Hit, ImportReport, Recent, Status, Summary, WorkspaceKind } from "./types";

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
  proceduresImport: (path: string) => invoke<[ImportReport, Status]>("procedures_import", { path }),
};

/** Tauri rejects with the Rust error string. */
export function errorText(e: unknown): string {
  return typeof e === "string" ? e : e instanceof Error ? e.message : JSON.stringify(e);
}
