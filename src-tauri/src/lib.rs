mod architecture;
mod backup;
mod bundle;
mod commands;
mod demos;
mod doc;
mod docker_studio;
mod doctor;
mod compose;
mod config;
mod dr;
mod drlab;
mod knowledge;
mod vlab;
mod edit;
mod export;
mod helm;
mod helm_studio;
mod import;
mod import_docs;
mod index;
mod infra;
mod k8s;
mod connectors;
mod diagram;
mod packs;
mod palette;
mod runbook;
mod discovery;
mod exec;
mod lab;
mod migration;
mod modelimport;
mod observability;
mod progress;
mod readiness;
mod secrets;
mod terraform;
mod workbench;
mod workspace;

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State};
use workspace::{Issue, Manifest, Workspace, WorkspaceKind};

#[derive(Default)]
struct AppState(Mutex<Option<Workspace>>);

#[derive(Serialize)]
struct Status {
    path: String,
    manifest: Manifest,
    issues: Vec<Issue>,
}

#[derive(Serialize, Deserialize, Clone)]
struct Recent {
    path: String,
    name: String,
}

const MAX_RECENT: usize = 10;

fn recent_file(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(workspace::io_err)?;
    Ok(dir.join("recent.json"))
}

fn read_recent(app: &AppHandle) -> Vec<Recent> {
    recent_file(app)
        .ok()
        .and_then(|f| std::fs::read_to_string(f).ok())
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default()
}

fn remember(app: &AppHandle, ws: &Workspace) -> Result<(), String> {
    let path = ws.root.to_string_lossy().to_string();
    let mut list = read_recent(app);
    list.retain(|r| r.path != path);
    list.insert(0, Recent { path, name: ws.manifest.name.clone() });
    list.truncate(MAX_RECENT);
    let json = serde_json::to_string_pretty(&list).map_err(|e| e.to_string())?;
    std::fs::write(recent_file(app)?, json).map_err(workspace::io_err)
}

fn status_of(ws: &Workspace) -> Status {
    Status {
        path: ws.root.to_string_lossy().to_string(),
        manifest: ws.manifest.clone(),
        issues: ws.issues.clone(),
    }
}

fn with_ws<T>(state: &State<AppState>, f: impl FnOnce(&Workspace) -> Result<T, String>) -> Result<T, String> {
    let guard = state.0.lock().map_err(|_| "stato interno non disponibile")?;
    f(guard.as_ref().ok_or("nessun workspace aperto")?)
}

fn load(app: &AppHandle, state: &State<AppState>, root: &Path) -> Result<Status, String> {
    let ws = workspace::open(root)?;
    remember(app, &ws)?;
    let status = status_of(&ws);
    *state.0.lock().map_err(|_| "stato interno non disponibile")? = Some(ws);
    Ok(status)
}

#[tauri::command]
fn workspace_create(app: AppHandle, state: State<AppState>, path: String, name: String, kind: WorkspaceKind, starter: bool) -> Result<Status, String> {
    workspace::create(Path::new(&path), &name, kind, starter)?;
    load(&app, &state, Path::new(&path))
}

#[tauri::command]
fn demo_list() -> &'static [demos::DemoInfo] {
    demos::DEMOS
}

#[tauri::command]
fn workspace_create_demo(app: AppHandle, state: State<AppState>, path: String, demo_id: String) -> Result<Status, String> {
    let root = PathBuf::from(&path);
    demos::create_demo(&root, &demo_id)?;
    load(&app, &state, &root)
}

#[tauri::command]
async fn environment_doctor() -> Result<doctor::EnvironmentReport, String> {
    tauri::async_runtime::spawn_blocking(doctor::check).await.map_err(|e| e.to_string())
}

#[tauri::command]
fn workspace_open(app: AppHandle, state: State<AppState>, path: String) -> Result<Status, String> {
    load(&app, &state, Path::new(&path))
}

#[tauri::command]
fn workspace_recent(app: AppHandle) -> Vec<Recent> {
    read_recent(&app)
}

#[tauri::command]
fn workspace_status(state: State<AppState>) -> Result<Option<Status>, String> {
    let guard = state.0.lock().map_err(|_| "stato interno non disponibile")?;
    Ok(guard.as_ref().map(status_of))
}

#[tauri::command]
fn workspace_close(state: State<AppState>) -> Result<(), String> {
    *state.0.lock().map_err(|_| "stato interno non disponibile")? = None;
    Ok(())
}

/// Backup of the open workspace to a `.zip` outside it (SPEC §4.11).
#[tauri::command]
async fn workspace_backup(app: AppHandle, state: State<'_, AppState>, path: String) -> Result<backup::BackupReport, String> {
    let root = root_of(&state)?;
    let version = app.package_info().version.to_string();
    tauri::async_runtime::spawn_blocking(move || backup::create(&root, Path::new(&path), &version, &exec::utc_now().1)).await.map_err(|e| e.to_string())?
}

/// Restores a backup into an empty or new folder and opens it.
#[tauri::command]
async fn workspace_restore(app: AppHandle, state: State<'_, AppState>, archive: String, path: String) -> Result<(backup::RestoreReport, Status), String> {
    let target = PathBuf::from(&path);
    let report = tauri::async_runtime::spawn_blocking(move || backup::restore(Path::new(&archive), &target)).await.map_err(|e| e.to_string())??;
    let status = load(&app, &state, Path::new(&path))?;
    Ok((report, status))
}

/// Command Studio catalog (SPEC §4.12, AD-025): active Technology Packs for the open workspace
/// (or default bundled packs if no workspace is open).
#[tauri::command]
fn commands_catalog(state: State<AppState>) -> Result<Vec<commands::Tech>, String> {
    let guard = state.0.lock().map_err(|_| "stato interno non disponibile")?;
    match guard.as_ref() {
        Some(ws) => packs::active_commands(&ws.root, &ws.manifest),
        None => Ok(commands::catalog()?.to_vec()),
    }
}

/// Parameters known from an inventory asset, with their origin.
#[tauri::command]
fn commands_params(state: State<AppState>, asset_id: String) -> Result<commands::AssetParams, String> {
    with_ws(&state, |ws| {
        let d = ws.index.get(&asset_id)?.filter(|d| d.kind == "asset").ok_or_else(|| format!("asset non trovato: {asset_id}"))?;
        Ok(commands::from_asset(&d.meta))
    })
}

#[tauri::command]
fn commands_render(state: State<AppState>, ids: Vec<String>, params: std::collections::BTreeMap<String, String>) -> Result<Vec<commands::Rendered>, String> {
    let guard = state.0.lock().map_err(|_| "stato interno non disponibile")?;
    let techs = match guard.as_ref() {
        Some(ws) => packs::all_workspace_commands(&ws.root, &ws.manifest)?,
        None => packs::all_bundled_commands()?.to_vec(),
    };
    ids.iter().map(|id| commands::render_from(&techs, id, &params)).collect()
}

/// Writes the selected commands as a Bash or PowerShell script or a Markdown document. Never runs them.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn commands_export(
    app: AppHandle,
    state: State<AppState>,
    path: String,
    format: commands::ScriptFormat,
    ids: Vec<String>,
    params: std::collections::BTreeMap<String, String>,
    title: String,
    environments: Vec<String>,
) -> Result<(), String> {
    let ext = format.extension();
    if !path.to_ascii_lowercase().ends_with(&format!(".{ext}")) {
        return Err(format!("il file deve avere estensione .{ext}"));
    }
    let version = app.package_info().version.to_string();
    let now = exec::utc_now().1;
    let req = commands::ScriptRequest { ids: &ids, params: &params, title: &title, environments: &environments, generated_at: &now, app_version: &version };
    let techs = {
        let guard = state.0.lock().map_err(|_| "stato interno non disponibile")?;
        match guard.as_ref() {
            Some(ws) => packs::all_workspace_commands(&ws.root, &ws.manifest)?,
            None => packs::all_bundled_commands()?.to_vec(),
        }
    };
    edit::write_atomic(Path::new(&path), &commands::script_from(&techs, format, &req)?)
}

#[tauri::command]
fn doc_list(state: State<AppState>, kind: String) -> Result<Vec<index::Summary>, String> {
    with_ws(&state, |ws| ws.index.list(&kind))
}

/// A workspace document or, for `UNI-` ids not adopted under the same id, the pack library copy.
fn find_doc(ws: &Workspace, id: &str) -> Result<Option<doc::Doc>, String> {
    match ws.index.get(id)? {
        Some(d) => Ok(Some(d)),
        None if doc::is_library_id(id) => packs::find_runbook(&ws.root, &ws.manifest, id),
        None => Ok(None),
    }
}

/// Academy progress saved in the workspace (WP-4.1).
#[tauri::command]
fn progress_get(state: State<AppState>) -> Result<std::collections::BTreeMap<String, progress::Entry>, String> {
    with_ws(&state, |ws| progress::get(&ws.root, &ws.index))
}

#[tauri::command]
fn progress_set(state: State<AppState>, lesson: String, status: String, evidence: Option<String>) -> Result<std::collections::BTreeMap<String, progress::Entry>, String> {
    with_ws(&state, |ws| progress::set(&ws.root, &ws.index, &lesson, &status, evidence.as_deref(), &exec::utc_now().1))
}

#[tauri::command]
fn doc_get(state: State<AppState>, id: String) -> Result<doc::Doc, String> {
    with_ws(&state, |ws| find_doc(ws, &id)?.ok_or_else(|| format!("documento non trovato: {id}")))
}

/// Universal Runbook Library from active Technology Packs: read-only, available offline.
#[tauri::command]
fn library_list(state: State<AppState>) -> Result<Vec<index::Summary>, String> {
    let guard = state.0.lock().map_err(|_| "stato interno non disponibile")?;
    let docs = match guard.as_ref() {
        Some(ws) => packs::active_runbooks(&ws.root, &ws.manifest)?,
        None => runbook::library()?.to_vec(),
    };
    Ok(docs
        .into_iter()
        .map(|d| index::Summary { id: d.id, kind: d.kind, title: d.title, path: d.path, meta: d.meta })
        .collect())
}

/// Copies a library runbook into the workspace as a project runbook to adapt.
#[tauri::command]
fn library_adopt(app: AppHandle, state: State<AppState>, id: String, today: String) -> Result<(String, Status), Vec<String>> {
    let root = with_ws(&state, |ws| Ok(ws.root.clone())).map_err(|e| vec![e])?;
    let saved = with_ws(&state, |ws| {
        let lib_doc = packs::find_runbook(&ws.root, &ws.manifest, &id)?
            .ok_or_else(|| format!("runbook di libreria sconosciuto: {id}"))?;
        Ok(runbook::adopt_doc(&root, &ws.index, &lib_doc, &today))
    }).map_err(|e| vec![e])??;
    let status = load(&app, &state, &root).map_err(|e| vec![e])?;
    Ok((saved.id, status))
}

#[tauri::command]
fn search(state: State<AppState>, query: String, limit: Option<u32>) -> Result<Vec<index::Hit>, String> {
    with_ws(&state, |ws| ws.index.search(&query, limit.unwrap_or(20).min(100)))
}

/// Imports YAML/JSON/CSV documents of one kind (procedure, term, asset, risk).
#[tauri::command]
fn import_templates() -> &'static [import_docs::TemplateSpec] {
    import_docs::TEMPLATE_SPECS
}

#[tauri::command]
fn import_template_save(kind: String, format: String, path: String) -> Result<String, String> {
    let ext = match format.as_str() {
        "md" | "docx" | "pdf" | "yaml" | "csv" => format.as_str(),
        other => return Err(format!("formato template non supportato: {other}")),
    };
    let dest = PathBuf::from(&path);
    if dest.extension().and_then(|e| e.to_str()).map(str::to_ascii_lowercase).as_deref() != Some(ext) {
        return Err(format!("il file template deve avere estensione .{ext}"));
    }
    let bytes = import_docs::render_template(&kind, ext)?;
    std::fs::write(&dest, bytes).map_err(|e| format!("scrittura {}: {e}", dest.display()))?;
    Ok(path)
}

#[tauri::command]
fn documents_import(app: AppHandle, state: State<AppState>, path: String, kind: String) -> Result<(import::Report, Status), String> {
    let root = with_ws(&state, |ws| Ok(ws.root.clone()))?;
    let existing = with_ws(&state, |ws| ws.index.kinds())?;
    let report = import::import_documents(&root, Path::new(&path), &kind, &existing)?;
    let status = load(&app, &state, &root)?;
    Ok((report, status))
}

/// Writes the whole inventory as CSV (SPEC §5.3).
#[tauri::command]
fn inventory_export_csv(state: State<AppState>, path: String) -> Result<usize, String> {
    if !path.to_ascii_lowercase().ends_with(".csv") {
        return Err("il file di destinazione deve avere estensione .csv".into());
    }
    let assets = with_ws(&state, |ws| {
        ws.index.list("asset")?.into_iter().map(|s| ws.index.get(&s.id)?.ok_or("indice incoerente".to_string())).collect::<Result<Vec<_>, _>>()
    })?;
    std::fs::write(&path, import::assets_csv(&assets)?).map_err(workspace::io_err)?;
    Ok(assets.len())
}

/// Saves a governance report composed from the workspace (SPEC §4.3.3), Markdown only.
#[tauri::command]
fn report_save(path: String, text: String) -> Result<(), String> {
    if !path.to_ascii_lowercase().ends_with(".md") {
        return Err("il report deve avere estensione .md".into());
    }
    edit::write_atomic(std::path::Path::new(&path), &text)
}

/// Validation errors for a draft, without writing anything.
#[tauri::command]
fn doc_validate(state: State<AppState>, meta: serde_json::Value, body: String) -> Vec<String> {
    if let Err(errors) = doc::from_meta("", meta.clone(), body) {
        return errors;
    }
    with_ws(&state, |ws| {
        let mut errors = doc::check_references(&meta, |id| ws.index.get(id).ok().flatten().map(|d| d.kind));
        errors.extend(architecture::check_baseline(&meta, |id| ws.index.get(id).ok().flatten().map(|d| d.meta)));
        Ok(errors)
    }).unwrap_or_else(|e| vec![e])
}

/// Reviews a draft with the same structural and reference validation as a save.
#[tauri::command]
fn architecture_review(state: State<AppState>, meta: serde_json::Value) -> Result<Vec<architecture::Finding>, String> {
    with_ws(&state, |ws| architecture::review(&meta, &ws.index))
}

/// Compares saved documents, ignoring canvas positions and array order.
#[tauri::command]
fn architecture_compare(state: State<AppState>, id: String) -> Result<architecture::Comparison, String> {
    with_ws(&state, |ws| architecture::compare(&ws.index, &id))
}

/// Component palette for the architecture editor (active Technology Packs for the open workspace).
#[tauri::command]
fn palette_list(state: State<AppState>) -> Result<Vec<palette::Category>, String> {
    let guard = state.0.lock().map_err(|_| "stato interno non disponibile")?;
    match guard.as_ref() {
        Some(ws) => packs::active_palette(&ws.root, &ws.manifest),
        None => Ok(palette::palette()?.to_vec()),
    }
}

/// Freezes an AS-IS into an immutable snapshot document.
#[tauri::command]
fn architecture_snapshot(app: AppHandle, state: State<AppState>, id: String, today: String) -> Result<(String, Status), Vec<String>> {
    if !edit::is_date(&today) {
        return Err(vec![format!("data non valida: {today}")]);
    }
    let root = with_ws(&state, |ws| Ok(ws.root.clone())).map_err(|e| vec![e])?;
    let snap = with_ws(&state, |ws| Ok(architecture::snapshot(&root, &ws.index, &id, &today))).map_err(|e| vec![e])??;
    let status = load(&app, &state, &root).map_err(|e| vec![e])?;
    Ok((snap.id, status))
}

/// Promotes an implemented, verified, ADR-approved TO-BE to the new AS-IS.
#[tauri::command]
fn architecture_promote(app: AppHandle, state: State<AppState>, id: String, today: String) -> Result<(architecture::Promotion, Status), Vec<String>> {
    if !edit::is_date(&today) {
        return Err(vec![format!("data non valida: {today}")]);
    }
    let root = with_ws(&state, |ws| Ok(ws.root.clone())).map_err(|e| vec![e])?;
    let result = with_ws(&state, |ws| Ok(architecture::promote(&root, &ws.index, &id, &today))).map_err(|e| vec![e])?;
    // Reload even after a partial failure, so the UI shows what is on disk.
    let status = load(&app, &state, &root).map_err(|e| vec![e])?;
    Ok((result?, status))
}

/// Writes the saved view as SVG or PNG, rendered from the model.
#[tauri::command]
async fn architecture_export(state: State<'_, AppState>, id: String, path: String, format: String) -> Result<(), String> {
    if !["svg", "png"].contains(&format.as_str()) || !path.to_ascii_lowercase().ends_with(&format!(".{format}")) {
        return Err("formato svg o png, con l'estensione corrispondente".into());
    }
    let meta = with_ws(&state, |ws| {
        let d = ws.index.get(&id)?.filter(|d| d.kind == "architecture").ok_or_else(|| format!("architettura non trovata: {id}"))?;
        Ok(d.meta)
    })?;
    tauri::async_runtime::spawn_blocking(move || {
        let svg = diagram::svg(&meta);
        let path = std::path::Path::new(&path);
        if format == "svg" {
            edit::write_atomic(path, &svg)
        } else {
            let bytes = diagram::png(&svg)?;
            let tmp = path.with_extension("png.stratum-tmp");
            std::fs::write(&tmp, bytes).and_then(|_| std::fs::rename(&tmp, path)).map_err(workspace::io_err)
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Saves a new or edited document; errors are a list for the editor.
#[tauri::command]
fn doc_save(app: AppHandle, state: State<AppState>, request: edit::SaveRequest) -> Result<(String, Status), Vec<String>> {
    let root = with_ws(&state, |ws| Ok(ws.root.clone())).map_err(|e| vec![e])?;
    let saved = with_ws(&state, |ws| Ok(edit::save(&root, &ws.index, request))).map_err(|e| vec![e])??;
    let status = load(&app, &state, &root).map_err(|e| vec![e])?;
    Ok((saved.id, status))
}

#[derive(Deserialize)]
struct ExportRequest {
    ids: Vec<String>,
    format: export::Format,
    title: String,
    selection: String,
    today: String,
    path: String,
}

/// Composes the PDF off the main thread so the window stays responsive.
#[tauri::command]
async fn runbook_export(app: AppHandle, state: State<'_, AppState>, request: ExportRequest) -> Result<(), String> {
    let ext = request.format.extension();
    if !request.path.to_ascii_lowercase().ends_with(&format!(".{ext}")) {
        return Err(format!("il file di destinazione deve avere estensione .{ext}"));
    }
    // Chapters in the order chosen by the user; workspace documents first, then the bundled library.
    let mut seen = std::collections::HashSet::new();
    let docs = with_ws(&state, |ws| {
        request
            .ids
            .iter()
            .filter(|id| seen.insert(id.as_str()))
            .map(|id| find_doc(ws, id)?.ok_or_else(|| format!("documento non trovato: {id}")))
            .collect::<Result<Vec<_>, _>>()
    })?;
    if docs.iter().any(|d| d.kind != "procedure") {
        return Err("si possono esportare solo procedure".into());
    }
    let version = app.package_info().version.to_string();
    tauri::async_runtime::spawn_blocking(move || {
        let cover = export::Cover { title: &request.title, selection: &request.selection, today: &request.today, version: &version };
        let bytes = export::export(&docs, request.format, &cover)?;
        let path = std::path::Path::new(&request.path);
        let tmp = path.with_extension(format!("{ext}.stratum-tmp"));
        std::fs::write(&tmp, bytes).and_then(|_| std::fs::rename(&tmp, path)).map_err(workspace::io_err)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn root_of(state: &State<AppState>) -> Result<PathBuf, String> {
    with_ws(state, |ws| Ok(ws.root.clone()))
}

fn architecture_meta(state: &State<AppState>, id: &str) -> Result<serde_json::Value, String> {
    with_ws(state, |ws| Ok(ws.index.get(id)?.filter(|d| d.kind == "architecture").ok_or_else(|| format!("architettura non trovata: {id}"))?.meta))
}

/// Configuration Studio: files that would be generated from a saved view, with status and lint.
#[tauri::command]
async fn config_preview(state: State<'_, AppState>, id: String, options: config::Options) -> Result<config::Generation, String> {
    let meta = architecture_meta(&state, &id)?;
    let root = root_of(&state)?;
    tauri::async_runtime::spawn_blocking(move || config::preview(&root, &id, &meta, &options)).await.map_err(|e| e.to_string())?
}

/// Writes the generated files; conflicting files only when named in `overwrite`.
#[tauri::command]
async fn config_write(state: State<'_, AppState>, id: String, options: config::Options, overwrite: Vec<String>) -> Result<Vec<String>, String> {
    let meta = architecture_meta(&state, &id)?;
    let root = root_of(&state)?;
    tauri::async_runtime::spawn_blocking(move || config::write(&root, &id, &meta, &options, &overwrite)).await.map_err(|e| e.to_string())?
}

/// `docker compose config --quiet` on a Compose file of the workspace.
#[tauri::command]
async fn compose_check(state: State<'_, AppState>, path: String) -> Result<compose::Check, String> {
    let root = root_of(&state)?;
    tauri::async_runtime::spawn_blocking(move || compose::check(&root, &path)).await.map_err(|e| e.to_string())?
}

/// Configuration Workbench (M2): preview with 3-way merge, layout profile and multilevel validation.
#[tauri::command]
async fn workbench_preview(
    state: State<'_, AppState>,
    id: String,
    options: config::Options,
    layout_id: Option<String>,
    custom_pattern: Option<String>,
    external_dir: Option<String>,
) -> Result<workbench::WorkbenchPreview, String> {
    let meta = architecture_meta(&state, &id)?;
    let (root, project) = with_ws(&state, |ws| Ok((ws.root.clone(), ws.manifest.name.clone())))?;
    tauri::async_runtime::spawn_blocking(move || {
        workbench::preview_workbench(
            &root,
            &project,
            &id,
            &meta,
            &options,
            workbench::WorkbenchTarget {
                layout_id: layout_id.as_deref(),
                custom_pattern: custom_pattern.as_deref(),
                external_dir: external_dir.as_deref(),
            },
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Validates edited draft files across 5 levels and returns `validated_hash` required by `workbench_write`.
#[tauri::command]
async fn workbench_validate(
    state: State<'_, AppState>,
    target: String,
    files: Vec<workbench::DraftFile>,
    run_tools: bool,
    kube_context: Option<String>,
) -> Result<workbench::ValidationResult, String> {
    let root = root_of(&state)?;
    tauri::async_runtime::spawn_blocking(move || workbench::validate_draft(&root, &target, &files, run_tools, kube_context.as_deref()))
        .await
        .map_err(|e| e.to_string())?
}

/// Writes edited draft files after verifying `validated_hash` and conflict guards.
#[tauri::command]
async fn workbench_write(
    state: State<'_, AppState>,
    target: String,
    dir: String,
    files: Vec<workbench::DraftFile>,
    validated_hash: String,
    overwrite: Vec<String>,
    external_dir: Option<String>,
) -> Result<workbench::WriteDraftResult, String> {
    let root = root_of(&state)?;
    tauri::async_runtime::spawn_blocking(move || {
        workbench::write_draft(&root, &target, &dir, &files, &validated_hash, &overwrite, external_dir.as_deref())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn workbench_layouts(state: State<AppState>) -> Result<Vec<workbench::LayoutSpec>, String> {
    Ok(workbench::list_layouts(&root_of(&state)?))
}

#[tauri::command]
fn workbench_layout_save(state: State<AppState>, layout: workbench::LayoutSpec) -> Result<Vec<workbench::LayoutSpec>, String> {
    workbench::save_custom_layout(&root_of(&state)?, layout)
}

#[tauri::command]
fn workbench_layout_delete(state: State<AppState>, id: String) -> Result<Vec<workbench::LayoutSpec>, String> {
    workbench::delete_custom_layout(&root_of(&state)?, &id)
}

#[tauri::command]
async fn workbench_divergences(
    state: State<'_, AppState>,
    id: String,
    options: config::Options,
    layout_id: Option<String>,
    custom_pattern: Option<String>,
    external_dir: Option<String>,
) -> Result<workbench::DivergenceReport, String> {
    let meta = architecture_meta(&state, &id)?;
    let (root, project) = with_ws(&state, |ws| Ok((ws.root.clone(), ws.manifest.name.clone())))?;
    tauri::async_runtime::spawn_blocking(move || {
        workbench::divergences(
            &root,
            &project,
            &id,
            &meta,
            &options,
            workbench::WorkbenchTarget {
                layout_id: layout_id.as_deref(),
                custom_pattern: custom_pattern.as_deref(),
                external_dir: external_dir.as_deref(),
            },
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn workbench_git_status(state: State<'_, AppState>, external_dir: Option<String>) -> Result<workbench::GitInfo, String> {
    let root = root_of(&state)?;
    tauri::async_runtime::spawn_blocking(move || workbench::git_status(&root, external_dir.as_deref()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn workbench_git_diff(state: State<'_, AppState>, external_dir: Option<String>, file: String) -> Result<String, String> {
    let root = root_of(&state)?;
    tauri::async_runtime::spawn_blocking(move || workbench::git_diff(&root, external_dir.as_deref(), &file))
        .await
        .map_err(|e| e.to_string())?
}

/// Draft AS-IS view from a Compose file, Kubernetes YAML, a Helm chart folder or a Terraform plan JSON.
/// The source is read in place and never copied; nothing is saved.
#[tauri::command]
async fn model_import(kind: String, path: String, environment: String) -> Result<modelimport::Draft, String> {
    tauri::async_runtime::spawn_blocking(move || modelimport::import(&kind, Path::new(&path), &environment)).await.map_err(|e| e.to_string())?
}

/// Infrastructure files of the workspace, and the ones that must not be there.
#[tauri::command]
fn infra_list(state: State<AppState>) -> Result<infra::Listing, String> {
    infra::list(&root_of(&state)?)
}

#[tauri::command]
fn infra_read(state: State<AppState>, path: String) -> Result<infra::FileText, String> {
    infra::read(&root_of(&state)?, &path)
}

/// Creates or updates a file; refuses external changes and literal secrets.
#[tauri::command]
fn infra_save(state: State<AppState>, request: infra::SaveRequest) -> Result<String, Vec<String>> {
    infra::save(&root_of(&state).map_err(|e| vec![e])?, request)
}

/// Static analysis of the chart, module or manifest containing `path`, with unsaved buffers.
#[tauri::command]
async fn infra_analyze(state: State<'_, AppState>, path: String, overrides: std::collections::HashMap<String, String>) -> Result<infra::Analysis, String> {
    let root = root_of(&state)?;
    tauri::async_runtime::spawn_blocking(move || infra::analyze(&root, &path, &overrides)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
fn infra_templates(state: State<AppState>) -> Result<Vec<infra::TemplateInfo>, String> {
    let guard = state.0.lock().map_err(|_| "stato interno non disponibile")?;
    match guard.as_ref() {
        Some(ws) => packs::active_templates(&ws.root, &ws.manifest),
        None => Ok(infra::templates()),
    }
}

#[tauri::command]
fn infra_template_create(state: State<AppState>, id: String, name: String) -> Result<Vec<String>, String> {
    with_ws(&state, |ws| {
        let (info, files) = packs::find_template_files(&ws.root, &ws.manifest, &id)?
            .ok_or_else(|| "template sconosciuto".to_string())?;
        infra::create_from_template_files(&ws.root, &info, &files, &name)
    })
}

/// One lab operation at a time: they share the cluster.
static LAB_BUSY: Mutex<()> = Mutex::new(());

/// Runs a lab operation off the UI thread with streamed log lines (`lab-log` events).
async fn lab_task<T: Send + 'static>(app: AppHandle, state: State<'_, AppState>, exclusive: bool, f: impl FnOnce(&lab::Env) -> Result<T, String> + Send + 'static) -> Result<T, String> {
    let workspace = root_of(&state)?;
    let data_dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        // Read-only checks (tool status) may run while a stage is in progress.
        let _busy = if exclusive { Some(LAB_BUSY.try_lock().map_err(|_| "un'altra operazione di laboratorio è in corso".to_string())?) } else { None };
        let emit = |line: &str| {
            let _ = app.emit("lab-log", line.to_string());
        };
        f(&lab::Env { data_dir: &data_dir, workspace: &workspace, log: &emit })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn lab_list(state: State<AppState>) -> Result<Vec<lab::Lab>, String> {
    let guard = state.0.lock().map_err(|_| "stato interno non disponibile")?;
    match guard.as_ref() {
        Some(ws) => packs::active_labs(&ws.root, &ws.manifest),
        None => Ok(lab::labs()),
    }
}

#[tauri::command]
async fn lab_doctor(app: AppHandle, state: State<'_, AppState>) -> Result<lab::Doctor, String> {
    lab_task(app, state, false, |env| Ok(lab::doctor(env))).await
}

/// Applies a stage of a lab and checks its expected outcome.
#[tauri::command]
async fn lab_stage(app: AppHandle, state: State<'_, AppState>, id: String, stage: String) -> Result<lab::StageResult, String> {
    let lab = lab::get(&id)?;
    lab_task(app, state, true, move |env| Ok(lab::run_stage(env, &lab, &stage))).await
}

/// Checks a stage without applying anything (the user's own fix).
#[tauri::command]
async fn lab_verify(app: AppHandle, state: State<'_, AppState>, id: String, stage: String) -> Result<lab::StageResult, String> {
    let lab = lab::get(&id)?;
    lab_task(app, state, true, move |env| Ok(lab::verify(env, &lab, &stage))).await
}

/// Automated test of a lab: every stage in order.
#[tauri::command]
async fn lab_run_all(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<Vec<lab::StageResult>, String> {
    let lab = lab::get(&id)?;
    lab_task(app, state, true, move |env| Ok(lab::run_all(env, &lab))).await
}

#[tauri::command]
async fn lab_diagnose(app: AppHandle, state: State<'_, AppState>, id: String, index: usize) -> Result<String, String> {
    let lab = lab::get(&id)?;
    lab_task(app, state, true, move |env| lab::diagnose(env, &lab, index)).await
}

#[tauri::command]
async fn lab_delete_cluster(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    lab_task(app, state, true, lab::delete_cluster).await
}

/// Assessment of every backup strategy, with its validation reports.
#[tauri::command]
fn dr_assess(state: State<AppState>, today: String) -> Result<std::collections::BTreeMap<String, dr::Assessment>, String> {
    with_ws(&state, |ws| {
        let reports = ws.index.list("backup_report")?;
        Ok(ws
            .index
            .list("backup_strategy")?
            .into_iter()
            .map(|s| {
                let mine: Vec<serde_json::Value> = reports.iter().filter(|r| r.meta["strategy"] == s.id.as_str()).map(|r| r.meta.clone()).collect();
                (s.id.clone(), dr::assess(&s.meta, &mine, &today))
            })
            .collect())
    })
}

#[tauri::command]
async fn drlab_doctor(app: AppHandle, state: State<'_, AppState>) -> Result<drlab::Doctor, String> {
    lab_task(app, state, false, |env| Ok(drlab::doctor(env))).await
}

/// Runs the lab scenario of a strategy and saves the Backup Validation Report, whatever the outcome.
#[tauri::command]
async fn drlab_run(app: AppHandle, state: State<'_, AppState>, strategy: String, rows: u64, today: String) -> Result<(String, Status), String> {
    let s = with_ws(&state, |ws| ws.index.get(&strategy)?.filter(|d| d.kind == "backup_strategy").ok_or_else(|| format!("strategia non trovata: {strategy}")))?;
    let scenario = dr::scenario_for(s.meta["method"].as_str().unwrap_or_default()).ok_or("il laboratorio non copre il metodo di questa strategia")?;
    if !edit::is_date(&today) {
        return Err(format!("data non valida: {today}"));
    }
    if !drlab::ROWS.contains(&rows) {
        return Err(format!("dimensione del dataset non prevista: {rows}"));
    }
    let run = lab_task(app.clone(), state.clone(), true, move |env| Ok(drlab::run(env, scenario, rows))).await?;
    let root = root_of(&state)?;
    let id = with_ws(&state, |ws| {
        let n = ws.index.list("backup_report")?.iter().filter_map(|r| r.id.strip_prefix("BVR-")?.parse::<u32>().ok()).max().unwrap_or(0) + 1;
        Ok(format!("BVR-{n:03}"))
    })?;
    let (meta, body) = dr::report(&id, &s, &run, &today);
    let request = edit::SaveRequest { original_id: None, base_revision: None, meta, body, bump: None, note: None, today };
    with_ws(&state, |ws| edit::store(&root, &ws.index, request).map_err(|e| e.join("; ")))?;
    let status = load(&app, &state, &root)?;
    Ok((id, status))
}

#[tauri::command]
fn vlab_scenarios() -> &'static [vlab::Scenario] {
    vlab::SCENARIOS
}

#[tauri::command]
fn vlab_targets(state: State<AppState>, architecture: String) -> Result<vlab::Targets, String> {
    let meta = architecture_meta(&state, &architecture)?;
    vlab::targets(&architecture, &meta)
}

#[tauri::command]
async fn vlab_doctor(app: AppHandle, state: State<'_, AppState>) -> Result<vlab::Doctor, String> {
    lab_task(app, state, false, |env| Ok(vlab::doctor(env))).await
}

#[derive(Serialize)]
struct ValidationSummary {
    id: String,
    title: String,
    date: String,
    scenario: String,
    outcome: String,
    /// One of the views changed after the run, or no longer exists: the result is outdated.
    stale: bool,
}

/// Validation reports of a view (as the tested view or as its baseline), newest first.
#[tauri::command]
fn vlab_reports(state: State<AppState>, architecture: String) -> Result<Vec<ValidationSummary>, String> {
    with_ws(&state, |ws| {
        let mut out = vec![];
        for r in ws.index.list("validation_report")? {
            if r.meta["architecture"] != architecture.as_str() && r.meta["baseline"] != architecture.as_str() {
                continue;
            }
            let stale = r.meta["runs"].as_array().into_iter().flatten().any(|run| {
                let id = run["architecture"].as_str().unwrap_or_default();
                ws.index.get(id).ok().flatten().is_none_or(|d| run["revision"].as_str() != Some(vlab::fingerprint(&d.meta).as_str()))
            });
            let text = |k: &str| r.meta[k].as_str().unwrap_or_default().to_string();
            out.push(ValidationSummary { id: r.id.clone(), title: r.title.clone(), date: text("date"), scenario: text("scenario"), outcome: text("outcome"), stale });
        }
        out.sort_by(|a, b| b.id.cmp(&a.id));
        Ok(out)
    })
}

/// Runs a fault scenario on a view, and on its AS-IS baseline when asked; saves the report whatever the outcome.
#[tauri::command]
async fn vlab_run(app: AppHandle, state: State<'_, AppState>, request: vlab::Request, today: String) -> Result<(String, Status), String> {
    request.check()?;
    if !edit::is_date(&today) {
        return Err(format!("data non valida: {today}"));
    }
    let meta = architecture_meta(&state, &request.architecture)?;
    let mut views = vec![];
    if request.compare {
        let base = meta["baseline"].as_str().filter(|_| meta["scenario"] == "to-be").ok_or("il confronto richiede un TO-BE con baseline")?.to_string();
        views.push((base.clone(), architecture_meta(&state, &base)?));
    }
    views.push((request.architecture.clone(), meta));
    let req = request.clone();
    let (runs, host, executed_at) = lab_task(app.clone(), state.clone(), true, move |env| {
        let host = vlab::host(env);
        let executed_at = exec::utc_now().1;
        let stamp = executed_at.replace([':', '-'], "").to_lowercase();
        let runs: Vec<vlab::Run> = views.iter().enumerate().map(|(i, (id, meta))| {
            match &host {
                Ok(_) => vlab::run_view(env, id, meta, &req, &format!("{stamp}-{i}")),
                Err(e) => vlab::Run::blocked(id, meta, e),
            }
        }).collect();
        Ok((runs, host.unwrap_or_default(), executed_at))
    })
    .await?;
    let root = root_of(&state)?;
    let id = with_ws(&state, |ws| {
        let n = ws.index.list("validation_report")?.iter().filter_map(|r| r.id.strip_prefix("VLR-")?.parse::<u32>().ok()).max().unwrap_or(0) + 1;
        Ok(format!("VLR-{n:03}"))
    })?;
    let (meta, body) = vlab::report(&id, &request, &runs, &host, &executed_at, &today);
    let save = edit::SaveRequest { original_id: None, base_revision: None, meta, body, bump: None, note: None, today };
    with_ws(&state, |ws| edit::store(&root, &ws.index, save).map_err(|e| e.join("; ")))?;
    let status = load(&app, &state, &root)?;
    Ok((id, status))
}

/// Migration Studio: readiness and risk assessment for every saved migration plan.
#[tauri::command]
fn migration_assess(state: State<AppState>, today: String) -> Result<std::collections::HashMap<String, migration::Assessment>, String> {
    if !edit::is_date(&today) {
        return Err(format!("data non valida: {today}"));
    }
    with_ws(&state, |ws| {
        let load_all = |kind: &str| -> Result<Vec<doc::Doc>, String> {
            ws.index.list(kind)?.into_iter().filter_map(|s| ws.index.get(&s.id).transpose()).collect()
        };
        let plans = load_all("migration_plan")?;
        let vreports = load_all("validation_report")?;
        let bstrats = load_all("backup_strategy")?;
        let breports = load_all("backup_report")?;
        let risks = load_all("risk")?;
        let mut bassess = std::collections::HashMap::new();
        for s in &bstrats {
            let for_s: Vec<serde_json::Value> = breports.iter().filter(|r| r.meta["strategy"] == s.id.as_str()).map(|r| r.meta.clone()).collect();
            bassess.insert(s.id.clone(), dr::assess(&s.meta, &for_s, &today));
        }
        Ok(plans.iter().map(|p| (p.id.clone(), migration::assess(p, &vreports, &bassess, &bstrats, &risks))).collect())
    })
}

/// Observability Studio: error budgets, burn-rate policies, findings and config snippets for every SLO.
#[tauri::command]
fn observability_assess(state: State<AppState>) -> Result<std::collections::HashMap<String, observability::SloAssessment>, String> {
    with_ws(&state, |ws| {
        let mut out = std::collections::HashMap::new();
        for s in ws.index.list("slo")? {
            if let Some(d) = ws.index.get(&s.id)? {
                out.insert(d.id.clone(), observability::assess(&d));
            }
        }
        Ok(out)
    })
}

/// Observability Studio: Golden Signals coverage across inventory assets.
#[tauri::command]
fn observability_coverage(state: State<AppState>) -> Result<Vec<observability::CoverageRow>, String> {
    with_ws(&state, |ws| {
        let load_all = |kind: &str| -> Result<Vec<doc::Doc>, String> {
            ws.index.list(kind)?.into_iter().filter_map(|s| ws.index.get(&s.id).transpose()).collect()
        };
        Ok(observability::coverage(&load_all("asset")?, &load_all("slo")?))
    })
}

/// Production Readiness Review: evaluates every saved review against checklist items and real workspace evidence.
#[tauri::command]
fn readiness_evaluate(state: State<AppState>, today: String) -> Result<std::collections::HashMap<String, readiness::ReadinessEvaluation>, String> {
    if !edit::is_date(&today) {
        return Err(format!("data non valida: {today}"));
    }
    with_ws(&state, |ws| {
        let load_all = |kind: &str| -> Result<Vec<doc::Doc>, String> {
            ws.index.list(kind)?.into_iter().filter_map(|s| ws.index.get(&s.id).transpose()).collect()
        };
        let reviews = load_all("readiness_review")?;
        let architectures = load_all("architecture")?;
        let validation_reports = load_all("validation_report")?;
        let backup_strategies = load_all("backup_strategy")?;
        let backup_reports = load_all("backup_report")?;
        let slos = load_all("slo")?;
        let procedures = load_all("procedure")?;
        let risks = load_all("risk")?;
        let migrations = load_all("migration_plan")?;
        let mut backup_assessments = std::collections::HashMap::new();
        for s in &backup_strategies {
            let for_s: Vec<serde_json::Value> = backup_reports.iter().filter(|r| r.meta["strategy"] == s.id.as_str()).map(|r| r.meta.clone()).collect();
            backup_assessments.insert(s.id.clone(), dr::assess(&s.meta, &for_s, &today));
        }
        let ev = readiness::WorkspaceEvidence {
            architectures: &architectures,
            validation_reports: &validation_reports,
            backup_strategies: &backup_strategies,
            backup_assessments: &backup_assessments,
            slos: &slos,
            procedures: &procedures,
            risks: &risks,
            migrations: &migrations,
        };
        Ok(reviews.iter().map(|r| (r.id.clone(), readiness::evaluate(r, &ev))).collect())
    })
}

/// Export Builder & Sanitized Document Bundle (DOCX, PDF, Markdown, HTML, or ZIP bundle).
#[tauri::command]
fn bundle_export(state: State<AppState>, request: bundle::BundleRequest) -> Result<bundle::BundleResult, String> {
    if !edit::is_date(&request.today) {
        return Err(format!("data non valida: {}", request.today));
    }
    let docs = with_ws(&state, |ws| {
        let mut out = Vec::with_capacity(request.ids.len());
        for id in &request.ids {
            if let Some(d) = ws.index.get(id)? {
                out.push(d);
            } else if let Ok(d) = runbook::library_get(id) {
                out.push(d.clone());
            } else {
                return Err(format!("documento non trovato: {id}"));
            }
        }
        Ok(out)
    })?;
    let (bytes, result) = bundle::export_bundle(&docs, &request, env!("CARGO_PKG_VERSION"))?;
    let path = PathBuf::from(&request.path);
    if path.extension().and_then(|e| e.to_str()).map(str::to_ascii_lowercase).as_deref() != Some(request.format.extension()) {
        return Err(format!("il file di destinazione deve avere estensione .{}", request.format.extension()));
    }
    std::fs::write(&path, bytes).map_err(|e| format!("scrittura {}: {e}", path.display()))?;
    Ok(result)
}

/// Command line to reach the lab namespace from the user's own terminal.
#[tauri::command]
fn lab_shell_hint(app: AppHandle, state: State<AppState>, id: String) -> Result<String, String> {
    let lab = lab::get(&id)?;
    let data_dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    let workspace = root_of(&state)?;
    Ok(lab::shell_hint(&lab::Env { data_dir: &data_dir, workspace: &workspace, log: &|_| {} }, &lab))
}

#[derive(Serialize)]
struct ConnectionView {
    #[serde(flatten)]
    connection: discovery::Connection,
    /// SonarQube: a token is in the keychain (its value never leaves the backend).
    token: bool,
}

#[tauri::command]
fn discovery_connections(state: State<AppState>) -> Result<Vec<ConnectionView>, String> {
    let root = root_of(&state)?;
    Ok(discovery::connections(&root)?
        .into_iter()
        .map(|c| ConnectionView { token: discovery::needs_secret(&c.kind) && discovery::has_token(&root, &c.kind, &c.id), connection: c })
        .collect())
}

/// Creates or replaces a connection; a non-empty token goes to the OS keychain only.
#[tauri::command]
fn discovery_connection_save(state: State<AppState>, connection: discovery::Connection, token: Option<String>) -> Result<(), Vec<String>> {
    let root = root_of(&state).map_err(|e| vec![e])?;
    let _busy = discovery::exclusive().map_err(|e| vec![e])?;
    let id = connection.id.clone();
    let kind = connection.kind.clone();
    discovery::save_connection(&root, connection)?;
    match token.filter(|t| !t.trim().is_empty()) {
        Some(t) if discovery::needs_secret(&kind) => discovery::set_token(&root, &kind, &id, &t).map_err(|e| vec![e]),
        _ => Ok(()),
    }
}

#[tauri::command]
fn discovery_connection_delete(state: State<AppState>, id: String) -> Result<(), String> {
    let _busy = discovery::exclusive()?;
    discovery::delete_connection(&root_of(&state)?, &id)
}

#[tauri::command]
async fn discovery_contexts(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    let root = root_of(&state)?;
    tauri::async_runtime::spawn_blocking(move || discovery::contexts(&root)).await.map_err(|e| e.to_string())?
}

/// Runs a connection read-only and stores its sanitised result; returns it.
#[tauri::command]
async fn discovery_run(state: State<'_, AppState>, id: String) -> Result<serde_json::Value, String> {
    let root = root_of(&state)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _busy = discovery::exclusive()?;
        let conn = discovery::get(&root, &id)?;
        match conn.kind.as_str() {
            "kubernetes" => serde_json::to_value(discovery::run_kubernetes(&root, &conn)?).map_err(|e| e.to_string()),
            "sonarqube" => serde_json::to_value(discovery::run_sonarqube(&root, &conn)?).map_err(|e| e.to_string()),
            _ => connectors::run(&root, &conn),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn discovery_snapshot(state: State<AppState>, id: String) -> Result<Option<serde_json::Value>, String> {
    discovery::snapshot(&root_of(&state)?, &id)
}

// ------------------------------------------------------------------ Technology Packs (AD-025)

#[tauri::command]
fn packs_catalog(state: State<AppState>) -> Result<packs::CatalogResponse, String> {
    with_ws(&state, |ws| packs::catalog_list(&ws.root, &ws.manifest))
}

#[tauri::command]
fn packs_preview(state: State<AppState>, id: String) -> Result<packs::PackDetail, String> {
    with_ws(&state, |ws| packs::pack_preview(&ws.root, &ws.manifest, &id))
}

#[tauri::command]
fn packs_dashboard(state: State<AppState>, id: String) -> Result<packs::TechnologyDashboard, String> {
    with_ws(&state, |ws| packs::pack_dashboard(ws, &id))
}

#[tauri::command]
fn packs_set_active(
    app: AppHandle,
    state: State<AppState>,
    id: String,
    active: bool,
    with_dependencies: bool,
) -> Result<(Vec<String>, Status), String> {
    let (root, manifest) = with_ws(&state, |ws| Ok((ws.root.clone(), ws.manifest.clone())))?;
    let next = packs::set_active(&root, &manifest, &id, active, with_dependencies)?;
    let status = load(&app, &state, &root)?;
    Ok((next, status))
}

#[tauri::command]
fn packs_import(app: AppHandle, state: State<AppState>, path: String) -> Result<(packs::PackSummary, Status), String> {
    let (root, manifest) = with_ws(&state, |ws| Ok((ws.root.clone(), ws.manifest.clone())))?;
    let summary = packs::import_pack(&root, &manifest, &path)?;
    let status = load(&app, &state, &root)?;
    Ok((summary, status))
}

#[tauri::command]
fn packs_export(state: State<AppState>, id: String, path: String) -> Result<packs::ExportPackResult, String> {
    with_ws(&state, |ws| packs::export_pack(&ws.root, &ws.manifest, &id, &path))
}

#[tauri::command]
fn packs_rollback(app: AppHandle, state: State<AppState>, id: String, snapshot_id: String) -> Result<(packs::PackSummary, Status), String> {
    let (root, manifest) = with_ws(&state, |ws| Ok((ws.root.clone(), ws.manifest.clone())))?;
    let summary = packs::rollback_pack(&root, &manifest, &id, &snapshot_id)?;
    let status = load(&app, &state, &root)?;
    Ok((summary, status))
}

#[tauri::command]
fn packs_remove_workspace(app: AppHandle, state: State<AppState>, id: String) -> Result<Status, String> {
    let (root, manifest) = with_ws(&state, |ws| Ok((ws.root.clone(), ws.manifest.clone())))?;
    packs::remove_workspace_pack(&root, &manifest, &id)?;
    load(&app, &state, &root)
}

#[tauri::command]
fn packs_create(app: AppHandle, state: State<AppState>, request: packs::PackBuilderRequest) -> Result<(packs::PackSummary, Status), String> {
    let (root, manifest) = with_ws(&state, |ws| Ok((ws.root.clone(), ws.manifest.clone())))?;
    let summary = packs::create_pack(&root, &manifest, request)?;
    let status = load(&app, &state, &root)?;
    Ok((summary, status))
}

// ------------------------------------------------------------------ Docker Image Studio (M5, AD-027, D-04)

#[tauri::command]
fn docker_templates() -> Vec<docker_studio::DockerTemplate> {
    docker_studio::templates()
}

#[tauri::command]
fn docker_generate_files(spec: docker_studio::DockerBuildSpec) -> Result<Vec<docker_studio::GeneratedFile>, String> {
    docker_studio::generate_files(&spec)
}

#[tauri::command]
fn docker_lint(dockerfile: String, has_dockerignore: bool, compose_text: Option<String>) -> Vec<docker_studio::DockerLintFinding> {
    docker_studio::lint_dockerfile(&dockerfile, has_dockerignore, compose_text.as_deref())
}

#[tauri::command]
fn docker_designs_list(state: State<AppState>) -> Result<Vec<docker_studio::SavedDesignSummary>, String> {
    docker_studio::list_designs(&root_of(&state)?)
}

#[tauri::command]
fn docker_design_load(state: State<AppState>, id: String) -> Result<docker_studio::SavedDesignDetail, String> {
    docker_studio::load_design(&root_of(&state)?, &id)
}

#[tauri::command]
fn docker_design_save(
    state: State<AppState>,
    spec: docker_studio::DockerBuildSpec,
    files: Vec<docker_studio::GeneratedFile>,
) -> Result<docker_studio::SavedDesignDetail, String> {
    docker_studio::save_design(&root_of(&state)?, spec, files)
}

#[tauri::command]
async fn docker_preflight(
    state: State<'_, AppState>,
    spec: docker_studio::DockerBuildSpec,
    dockerfile: String,
    dockerignore: Option<String>,
) -> Result<docker_studio::BuildPreflight, String> {
    let root = root_of(&state)?;
    tauri::async_runtime::spawn_blocking(move || {
        docker_studio::preflight_build(&root, &spec, &dockerfile, dockerignore.as_deref())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn docker_build(
    app: AppHandle,
    state: State<'_, AppState>,
    spec: docker_studio::DockerBuildSpec,
    dockerfile: String,
    dockerignore: Option<String>,
    allow_external_context: bool,
    timeout_secs: Option<u64>,
) -> Result<docker_studio::BuildResult, String> {
    let root = root_of(&state)?;
    tauri::async_runtime::spawn_blocking(move || {
        let emit = |line: &str| {
            let _ = app.emit("docker-log", line.to_string());
        };
        docker_studio::run_build(
            &root,
            &spec,
            &dockerfile,
            dockerignore.as_deref(),
            allow_external_context,
            timeout_secs.unwrap_or(300),
            &emit,
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn docker_build_cancel() {
    docker_studio::cancel_build();
}

#[tauri::command]
async fn docker_inspect(state: State<'_, AppState>, image_ref: String) -> Result<docker_studio::ImageInspection, String> {
    let root = root_of(&state)?;
    tauri::async_runtime::spawn_blocking(move || docker_studio::inspect_image(&root, &image_ref))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn docker_scan(
    state: State<'_, AppState>,
    image_ref: String,
    sbom_format: Option<String>,
) -> Result<Vec<docker_studio::ScannerOutcome>, String> {
    let root = root_of(&state)?;
    tauri::async_runtime::spawn_blocking(move || docker_studio::scan_image(&root, &image_ref, sbom_format.as_deref()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn docker_smoke_test(
    state: State<'_, AppState>,
    request: docker_studio::SmokeTestRequest,
) -> Result<docker_studio::SmokeTestResult, String> {
    let root = root_of(&state)?;
    tauri::async_runtime::spawn_blocking(move || docker_studio::run_smoke_test(&root, &request))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn docker_associate_architecture(
    app: AppHandle,
    state: State<AppState>,
    arch_id: String,
    node_id: String,
    image_ref: String,
    design_id: Option<String>,
    today: String,
) -> Result<(String, Status), Vec<String>> {
    let root = with_ws(&state, |ws| Ok(ws.root.clone())).map_err(|e| vec![e])?;
    let saved_id = with_ws(&state, |ws| {
        Ok(docker_studio::associate_with_architecture(
            &root,
            &ws.index,
            &arch_id,
            &node_id,
            &image_ref,
            design_id.as_deref(),
            &today,
        ))
    })
    .map_err(|e| vec![e])??;
    let status = load(&app, &state, &root).map_err(|e| vec![e])?;
    Ok((saved_id, status))
}

#[tauri::command]
async fn docker_kind_load(state: State<'_, AppState>, image_ref: String) -> Result<docker_studio::KindLoadResult, String> {
    let root = root_of(&state)?;
    tauri::async_runtime::spawn_blocking(move || docker_studio::kind_load_image(&root, &image_ref))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn docker_push_preview(image_ref: String) -> Result<docker_studio::PushCommandPreview, String> {
    docker_studio::push_command_preview(&image_ref)
}

// ------------------------------------------------------------------ Helm Studio (M5, WP-5.5, §15)

#[tauri::command]
async fn helm_studio_cli_info() -> Result<helm_studio::HelmCliInfo, String> {
    tauri::async_runtime::spawn_blocking(helm_studio::cli_info)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn helm_studio_default_spec(name: String) -> helm_studio::HelmReleaseSpec {
    helm_studio::default_release_spec(&name)
}

#[tauri::command]
fn helm_studio_generate(spec: helm_studio::HelmReleaseSpec) -> Result<Vec<helm_studio::HelmChartFile>, String> {
    helm_studio::generate_chart(&spec)
}

#[tauri::command]
fn helm_studio_releases_list(state: State<AppState>) -> Result<Vec<helm_studio::HelmReleaseSpec>, String> {
    helm_studio::list_releases(&root_of(&state)?)
}

#[tauri::command]
fn helm_studio_release_load(state: State<AppState>, id: String) -> Result<helm_studio::HelmReleaseDetail, String> {
    helm_studio::load_release(&root_of(&state)?, &id)
}

#[tauri::command]
fn helm_studio_release_save(
    state: State<AppState>,
    spec: helm_studio::HelmReleaseSpec,
    files: Vec<helm_studio::HelmChartFile>,
    write_chart_files: bool,
) -> Result<helm_studio::HelmReleaseDetail, String> {
    helm_studio::save_release(&root_of(&state)?, spec, files, write_chart_files)
}

#[tauri::command]
async fn helm_studio_validate(
    state: State<'_, AppState>,
    spec: helm_studio::HelmReleaseSpec,
    files: Vec<helm_studio::HelmChartFile>,
    run_cli: bool,
) -> Result<helm_studio::HelmValidationReport, String> {
    let root = root_of(&state)?;
    tauri::async_runtime::spawn_blocking(move || helm_studio::validate_and_render(&root, &spec, &files, run_cli))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn helm_studio_inspect_remote(
    state: State<'_, AppState>,
    action: String,
    chart_ref: String,
    version: Option<String>,
) -> Result<String, String> {
    let root = root_of(&state)?;
    tauri::async_runtime::spawn_blocking(move || helm_studio::inspect_remote_chart(&root, &action, &chart_ref, version.as_deref()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn helm_studio_lifecycle_commands(spec: helm_studio::HelmReleaseSpec) -> Vec<helm_studio::LifecycleCommand> {
    helm_studio::lifecycle_commands(&spec)
}

#[tauri::command]
fn helm_studio_sync_image(
    state: State<AppState>,
    release_id: String,
    registry: String,
    repository: String,
    tag: String,
    digest: Option<String>,
) -> Result<helm_studio::HelmReleaseDetail, String> {
    helm_studio::sync_image_to_release(&root_of(&state)?, &release_id, &registry, &repository, &tag, digest.as_deref())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
/// Panics go to `crash.log` in the app's log folder (time, place, message: no workspace content),
/// then to the default handler.
fn install_crash_log(app: &tauri::App) {
    let Ok(dir) = app.path().app_log_dir() else { return };
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let place = info.location().map(|l| format!("{}:{}", l.file(), l.line())).unwrap_or_default();
        let message = info.payload().downcast_ref::<&str>().map(|s| s.to_string()).or_else(|| info.payload().downcast_ref::<String>().cloned()).unwrap_or_default();
        let line = format!("{} {} {place} {message}\n", exec::utc_now().1, env!("CARGO_PKG_VERSION"));
        if std::fs::create_dir_all(&dir).is_ok() {
            if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(dir.join("crash.log")) {
                let _ = std::io::Write::write_all(&mut f, line.as_bytes());
            }
        }
        previous(info);
    }));
}

pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            install_crash_log(app);
            Ok(())
        })
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            workspace_create,
            demo_list,
            workspace_create_demo,
            environment_doctor,
            workspace_open,
            workspace_recent,
            workspace_status,
            workspace_close,
            workspace_backup,
            workspace_restore,
            commands_catalog,
            commands_params,
            commands_render,
            commands_export,
            doc_list,
            doc_get,
            progress_get,
            progress_set,
            config_preview,
            config_write,
            compose_check,
            workbench_preview,
            workbench_validate,
            workbench_write,
            workbench_layouts,
            workbench_layout_save,
            workbench_layout_delete,
            workbench_divergences,
            workbench_git_status,
            workbench_git_diff,
            model_import,
            dr_assess,
            drlab_doctor,
            drlab_run,
            vlab_scenarios,
            vlab_targets,
            vlab_doctor,
            vlab_reports,
            vlab_run,
            migration_assess,
            observability_assess,
            observability_coverage,
            readiness_evaluate,
            bundle_export,
            library_list,
            library_adopt,
            search,
            import_templates,
            import_template_save,
            documents_import,
            inventory_export_csv,
            report_save,
            doc_validate,
            architecture_review,
            architecture_compare,
            architecture_snapshot,
            architecture_promote,
            architecture_export,
            palette_list,
            doc_save,
            runbook_export,
            infra_list,
            infra_read,
            infra_save,
            infra_analyze,
            infra_templates,
            infra_template_create,
            lab_list,
            lab_doctor,
            lab_stage,
            lab_verify,
            lab_run_all,
            lab_diagnose,
            lab_delete_cluster,
            lab_shell_hint,
            discovery_connections,
            discovery_connection_save,
            discovery_connection_delete,
            discovery_contexts,
            discovery_run,
            discovery_snapshot,
            packs_catalog,
            packs_preview,
            packs_dashboard,
            packs_set_active,
            packs_import,
            packs_export,
            packs_rollback,
            packs_remove_workspace,
            packs_create,
            docker_templates,
            docker_generate_files,
            docker_lint,
            docker_designs_list,
            docker_design_load,
            docker_design_save,
            docker_preflight,
            docker_build,
            docker_build_cancel,
            docker_inspect,
            docker_scan,
            docker_smoke_test,
            docker_associate_architecture,
            docker_kind_load,
            docker_push_preview,
            helm_studio_cli_info,
            helm_studio_default_spec,
            helm_studio_generate,
            helm_studio_releases_list,
            helm_studio_release_load,
            helm_studio_release_save,
            helm_studio_validate,
            helm_studio_inspect_remote,
            helm_studio_lifecycle_commands,
            helm_studio_sync_image
        ])
        .run(tauri::generate_context!())
        .expect("error while running Stratum Studio");
}
