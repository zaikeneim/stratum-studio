mod architecture;
mod doc;
mod edit;
mod export;
mod helm;
mod import;
mod index;
mod infra;
mod k8s;
mod secrets;
mod terraform;
mod workspace;

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};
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

#[tauri::command]
fn doc_list(state: State<AppState>, kind: String) -> Result<Vec<index::Summary>, String> {
    with_ws(&state, |ws| ws.index.list(&kind))
}

#[tauri::command]
fn doc_get(state: State<AppState>, id: String) -> Result<doc::Doc, String> {
    with_ws(&state, |ws| ws.index.get(&id)?.ok_or_else(|| format!("documento non trovato: {id}")))
}

#[tauri::command]
fn search(state: State<AppState>, query: String, limit: Option<u32>) -> Result<Vec<index::Hit>, String> {
    with_ws(&state, |ws| ws.index.search(&query, limit.unwrap_or(20).min(100)))
}

/// Imports YAML/JSON/CSV documents of one kind (procedure, term, asset, risk).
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
fn architecture_compare(state: State<AppState>, id: String) -> Result<Vec<architecture::Change>, String> {
    with_ws(&state, |ws| architecture::compare(&ws.index, &id))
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
async fn runbook_export(state: State<'_, AppState>, request: ExportRequest) -> Result<(), String> {
    if !request.path.to_ascii_lowercase().ends_with(".pdf") {
        return Err("il file di destinazione deve avere estensione .pdf".into());
    }
    let mut docs = with_ws(&state, |ws| {
        request
            .ids
            .iter()
            .map(|id| ws.index.get(id)?.ok_or_else(|| format!("documento non trovato: {id}")))
            .collect::<Result<Vec<_>, _>>()
    })?;
    if docs.iter().any(|d| d.kind != "procedure") {
        return Err("si possono esportare solo procedure".into());
    }
    docs.sort_by(|a, b| a.id.cmp(&b.id));
    tauri::async_runtime::spawn_blocking(move || {
        let cover = export::Cover { title: &request.title, selection: &request.selection, today: &request.today };
        let pdf = export::export(&docs, request.format, &cover)?;
        std::fs::write(&request.path, pdf).map_err(workspace::io_err)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn root_of(state: &State<AppState>) -> Result<PathBuf, String> {
    with_ws(state, |ws| Ok(ws.root.clone()))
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
fn infra_templates() -> Vec<infra::TemplateInfo> {
    infra::templates()
}

#[tauri::command]
fn infra_template_create(state: State<AppState>, id: String, name: String) -> Result<Vec<String>, String> {
    infra::create_from_template(&root_of(&state)?, &id, &name)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            workspace_create,
            workspace_open,
            workspace_recent,
            workspace_status,
            workspace_close,
            doc_list,
            doc_get,
            search,
            documents_import,
            inventory_export_csv,
            report_save,
            doc_validate,
            architecture_review,
            architecture_compare,
            doc_save,
            runbook_export,
            infra_list,
            infra_read,
            infra_save,
            infra_analyze,
            infra_templates,
            infra_template_create
        ])
        .run(tauri::generate_context!())
        .expect("error while running Stratum Studio");
}
