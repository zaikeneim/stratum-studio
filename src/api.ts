import type { EnvironmentReport } from "./components/EnvironmentDoctor";
import type { ImportTemplateSpec } from "./components/ImportDialog";
import type { Assessment, DrDoctor } from "./lib/dr";
import type { DriftReport } from "./lib/drift";
import type { CapacityFinopsPlan, PlanEvaluation, WorkloadCapacity } from "./lib/finops";
import type { DrPlan, RecoveryGraph } from "./lib/recovery";
import type { BundleRequest, BundleResult, CoverageRow, MigrationAssessment, ReadinessEvaluation, SloAssessment } from "./lib/v17";
import type { ValidationSummary, VlabDoctor, VlabRequest, VlabScenario, VlabTargets } from "./lib/vlab";
import type { ComposeCheck, ConfigOptions, DivergenceReport, DraftFile, Generation, GitInfo, ImportDraft, ImportKind, LayoutSpec, ValidationResult, WorkbenchPreview, WriteDraftResult } from "./lib/config";
import { invoke } from "@tauri-apps/api/core";
import type { ArchitectureMeta, Comparison, Finding, PaletteCategory, Promotion } from "./lib/architecture";
import type { Analysis, Listing, TemplateInfo } from "./lib/infra";
import type { CatalogResponse, ExportPackResult, PackBuilderRequest, PackDetail, PackSummary, TechnologyDashboard } from "./lib/packs";
import type { Doctor, Lab, StageResult } from "./lib/lab";
import type { LessonStatus, Progress } from "./lib/progress";
import type { AssetParams, Rendered, ScriptFormat, Tech } from "./lib/commands";
import type { Connection, ConnectionView, Snapshot } from "./lib/discovery";
import type { BackupReport, Bump, Doc, DocKind, ExportFormat, Hit, ImportReport, Meta, Recent, RestoreReport, Status, Summary, WorkspaceKind } from "./types";

export const api = {
  workspaceCreate: (path: string, name: string, kind: WorkspaceKind, starter: boolean) =>
    invoke<Status>("workspace_create", { path, name, kind, starter }),
  demoList: () => invoke<{ id: string; title: string; subtitle: string; highlights: string[] }[]>("demo_list"),
  workspaceCreateDemo: (path: string, demoId: string) =>
    invoke<Status>("workspace_create_demo", { path, demoId }),
  environmentDoctor: () => invoke<EnvironmentReport>("environment_doctor"),
  workspaceOpen: (path: string) => invoke<Status>("workspace_open", { path }),
  workspaceRecent: () => invoke<Recent[]>("workspace_recent"),
  workspaceStatus: () => invoke<Status | null>("workspace_status"),
  workspaceClose: () => invoke<void>("workspace_close"),
  workspaceBackup: (path: string) => invoke<BackupReport>("workspace_backup", { path }),
  commandsCatalog: () => invoke<Tech[]>("commands_catalog"),
  commandsParams: (assetId: string) => invoke<AssetParams>("commands_params", { assetId }),
  commandsRender: (ids: string[], params: Record<string, string>) => invoke<Rendered[]>("commands_render", { ids, params }),
  commandsExport: (path: string, format: ScriptFormat, ids: string[], params: Record<string, string>, title: string, environments: string[]) =>
    invoke<void>("commands_export", { path, format, ids, params, title, environments }),
  workspaceRestore: (archive: string, path: string) => invoke<[RestoreReport, Status]>("workspace_restore", { archive, path }),
  docList: (kind: DocKind) => invoke<Summary[]>("doc_list", { kind }),
  docGet: (id: string) => invoke<Doc>("doc_get", { id }),
  progressGet: () => invoke<Progress>("progress_get"),
  progressSet: (lesson: string, status: LessonStatus, evidence?: string) => invoke<Progress>("progress_set", { lesson, status, evidence: evidence ?? null }),
  libraryList: () => invoke<Summary[]>("library_list"),
  configPreview: (id: string, options: ConfigOptions) => invoke<Generation>("config_preview", { id, options }),
  configWrite: (id: string, options: ConfigOptions, overwrite: string[]) => invoke<string[]>("config_write", { id, options, overwrite }),
  composeCheck: (path: string) => invoke<ComposeCheck>("compose_check", { path }),
  workbenchPreview: (id: string, options: ConfigOptions, layoutId?: string | null, customPattern?: string | null, externalDir?: string | null) =>
    invoke<WorkbenchPreview>("workbench_preview", { id, options, layoutId: layoutId ?? null, customPattern: customPattern ?? null, externalDir: externalDir ?? null }),
  workbenchValidate: (target: string, files: DraftFile[], runTools: boolean, kubeContext?: string | null) =>
    invoke<ValidationResult>("workbench_validate", { target, files, runTools, kubeContext: kubeContext ?? null }),
  workbenchWrite: (target: string, dir: string, files: DraftFile[], validatedHash: string, overwrite: string[], externalDir?: string | null) =>
    invoke<WriteDraftResult>("workbench_write", { target, dir, files, validatedHash, overwrite, externalDir: externalDir ?? null }),
  workbenchLayouts: () => invoke<LayoutSpec[]>("workbench_layouts"),
  workbenchLayoutSave: (layout: LayoutSpec) => invoke<LayoutSpec[]>("workbench_layout_save", { layout }),
  workbenchLayoutDelete: (id: string) => invoke<LayoutSpec[]>("workbench_layout_delete", { id }),
  workbenchDivergences: (id: string, options: ConfigOptions, layoutId?: string | null, customPattern?: string | null, externalDir?: string | null) =>
    invoke<DivergenceReport>("workbench_divergences", { id, options, layoutId: layoutId ?? null, customPattern: customPattern ?? null, externalDir: externalDir ?? null }),
  workbenchGitStatus: (externalDir?: string | null) => invoke<GitInfo>("workbench_git_status", { externalDir: externalDir ?? null }),
  workbenchGitDiff: (file: string, externalDir?: string | null) => invoke<string>("workbench_git_diff", { file, externalDir: externalDir ?? null }),
  modelImport: (kind: ImportKind, path: string, environment: string) => invoke<ImportDraft>("model_import", { kind, path, environment }),
  drAssess: (today: string) => invoke<Record<string, Assessment>>("dr_assess", { today }),
  drlabDoctor: () => invoke<DrDoctor>("drlab_doctor"),
  drlabRun: (strategy: string, rows: number, today: string) => invoke<[string, Status]>("drlab_run", { strategy, rows, today }),
  vlabScenarios: () => invoke<VlabScenario[]>("vlab_scenarios"),
  vlabTargets: (architecture: string) => invoke<VlabTargets>("vlab_targets", { architecture }),
  vlabDoctor: () => invoke<VlabDoctor>("vlab_doctor"),
  vlabReports: (architecture: string) => invoke<ValidationSummary[]>("vlab_reports", { architecture }),
  vlabRun: (request: VlabRequest, today: string) => invoke<[string, Status]>("vlab_run", { request, today }),
  migrationAssess: (today: string) => invoke<Record<string, MigrationAssessment>>("migration_assess", { today }),
  observabilityAssess: () => invoke<Record<string, SloAssessment>>("observability_assess"),
  observabilityCoverage: () => invoke<CoverageRow[]>("observability_coverage"),
  readinessEvaluate: (today: string) => invoke<Record<string, ReadinessEvaluation>>("readiness_evaluate", { today }),
  bundleExport: (request: BundleRequest) => invoke<BundleResult>("bundle_export", { request }),
  libraryAdopt: (id: string, today: string) => invoke<[string, Status]>("library_adopt", { id, today }),
  search: (query: string, limit?: number) => invoke<Hit[]>("search", { query, limit }),
  importTemplates: () => invoke<ImportTemplateSpec[]>("import_templates"),
  importTemplateSave: (kind: string, format: string, path: string) => invoke<string>("import_template_save", { kind, format, path }),
  documentsImport: (path: string, kind: DocKind) => invoke<[ImportReport, Status]>("documents_import", { path, kind }),
  inventoryExportCsv: (path: string) => invoke<number>("inventory_export_csv", { path }),
  docValidate: (meta: Meta, body: string) => invoke<string[]>("doc_validate", { meta, body }),
  architectureReview: (meta: ArchitectureMeta) => invoke<Finding[]>("architecture_review", { meta }),
  architectureCompare: (id: string) => invoke<Comparison>("architecture_compare", { id }),
  architectureSnapshot: (id: string, today: string) => invoke<[string, Status]>("architecture_snapshot", { id, today }),
  architecturePromote: (id: string, today: string) => invoke<[Promotion, Status]>("architecture_promote", { id, today }),
  architectureExport: (id: string, path: string, format: "svg" | "png") => invoke<void>("architecture_export", { id, path, format }),
  paletteList: () => invoke<PaletteCategory[]>("palette_list"),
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
  labList: () => invoke<Lab[]>("lab_list"),
  labDoctor: () => invoke<Doctor>("lab_doctor"),
  labStage: (id: string, stage: string) => invoke<StageResult>("lab_stage", { id, stage }),
  labVerify: (id: string, stage: string) => invoke<StageResult>("lab_verify", { id, stage }),
  labRunAll: (id: string) => invoke<StageResult[]>("lab_run_all", { id }),
  labDiagnose: (id: string, index: number) => invoke<string>("lab_diagnose", { id, index }),
  labDeleteCluster: () => invoke<void>("lab_delete_cluster"),
  labShellHint: (id: string) => invoke<string>("lab_shell_hint", { id }),
  discoveryConnections: () => invoke<ConnectionView[]>("discovery_connections"),
  /** Rejects with the list of validation errors. A token goes to the OS keychain only. */
  discoveryConnectionSave: (connection: Connection, token: string | null) => invoke<void>("discovery_connection_save", { connection, token }),
  discoveryConnectionDelete: (id: string) => invoke<void>("discovery_connection_delete", { id }),
  discoveryContexts: () => invoke<string[]>("discovery_contexts"),
  discoveryRun: (id: string) => invoke<Snapshot>("discovery_run", { id }),
  discoverySnapshot: (id: string) => invoke<Snapshot | null>("discovery_snapshot", { id }),
  reportSave: (path: string, text: string) => invoke<void>("report_save", { path, text }),
  infraList: () => invoke<Listing>("infra_list"),
  infraRead: (path: string) => invoke<{ text: string; revision: string }>("infra_read", { path }),
  infraSave: (request: { path: string; text: string; base_revision: string | null }) => invoke<string>("infra_save", { request }),
  infraAnalyze: (path: string, overrides: Record<string, string>) => invoke<Analysis>("infra_analyze", { path, overrides }),
  infraTemplates: () => invoke<TemplateInfo[]>("infra_templates"),
  infraTemplateCreate: (id: string, name: string) => invoke<string[]>("infra_template_create", { id, name }),
  packsCatalog: () => invoke<CatalogResponse>("packs_catalog"),
  packsPreview: (id: string) => invoke<PackDetail>("packs_preview", { id }),
  packsDashboard: (id: string) => invoke<TechnologyDashboard>("packs_dashboard", { id }),
  packsSetActive: (id: string, active: boolean, withDependencies = false) =>
    invoke<[string[], Status]>("packs_set_active", { id, active, withDependencies }),
  packsImport: (path: string) => invoke<[PackSummary, Status]>("packs_import", { path }),
  packsExport: (id: string, path: string) => invoke<ExportPackResult>("packs_export", { id, path }),
  packsRollback: (id: string, snapshotId: string) => invoke<[PackSummary, Status]>("packs_rollback", { id, snapshotId }),
  packsRemoveWorkspace: (id: string) => invoke<Status>("packs_remove_workspace", { id }),
  packsCreate: (request: PackBuilderRequest) => invoke<[PackSummary, Status]>("packs_create", { request }),
  drPlansList: () => invoke<DrPlan[]>("dr_plans_list"),
  drPlanDefault: (title: string) => invoke<DrPlan>("dr_plan_default", { title }),
  drPlanSave: (plan: DrPlan) => invoke<DrPlan>("dr_plan_save", { plan }),
  drPlanDelete: (id: string) => invoke<void>("dr_plan_delete", { id }),
  drRecoveryGraph: (architectureId: string, customOrder: string[], emergencyAccessDocumented: boolean, today: string) =>
    invoke<RecoveryGraph>("dr_recovery_graph", { architectureId, customOrder, emergencyAccessDocumented, today }),
  driftAnalyze: (architectureId: string) => invoke<DriftReport>("drift_analyze", { architectureId }),
  finopsPlansList: () => invoke<CapacityFinopsPlan[]>("finops_plans_list"),
  finopsPlanDefault: (title: string) => invoke<CapacityFinopsPlan>("finops_plan_default", { title }),
  finopsPlanSave: (plan: CapacityFinopsPlan) => invoke<CapacityFinopsPlan>("finops_plan_save", { plan }),
  finopsPlanDelete: (id: string) => invoke<void>("finops_plan_delete", { id }),
  finopsPlanEvaluate: (plan: CapacityFinopsPlan, today: string) => invoke<PlanEvaluation>("finops_plan_evaluate", { plan, today }),
  finopsImportArchitecture: (architectureId: string) => invoke<WorkloadCapacity[]>("finops_import_architecture", { architectureId }),
};

/** Tauri rejects with the Rust error string. */
export function errorText(e: unknown): string {
  if (typeof e === "string") return e;
  if (Array.isArray(e)) return e.join("; ");
  return e instanceof Error ? e.message : JSON.stringify(e);
}
