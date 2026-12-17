import { save } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import { api, errorText } from "./api";
import { Academy, Glossary, Issues, Runbook } from "./components/Areas";
import { Architecture, Decisions } from "./components/Architecture";
import { ArchitectureEditor, type ArchitectureDraft } from "./components/ArchitectureEditor";
import { DocEditor } from "./components/DocEditor";
import { Governance } from "./components/Governance";
import { ImportDialog, type ImportableKind } from "./components/ImportDialog";
import { ImportReportDialog } from "./components/ImportReportDialog";
import { Infrastructure } from "./components/Infrastructure";
import { Lab } from "./components/Lab";
import { CommandStudio } from "./components/CommandStudio";
import { Discovery } from "./components/Discovery";
import { Quality } from "./components/Quality";
import { Inventory, Risks } from "./components/Inventory";
import type { EditableKind } from "./lib/editor";
import type { PaletteAction } from "./lib/palette";
import { SearchPalette } from "./components/SearchPalette";
import { BackupStudio } from "./components/BackupStudio";
import { DockerStudio } from "./components/DockerStudio";
import { EnvironmentDoctor } from "./components/EnvironmentDoctor";
import { ExportBuilder } from "./components/ExportBuilder";
import { HelmStudio } from "./components/HelmStudio";
import { MigrationStudio } from "./components/MigrationStudio";
import { ObservabilityStudio } from "./components/ObservabilityStudio";
import { TechnologyCatalog } from "./components/TechnologyCatalog";
import { areaInfo, GROUPS, Sidebar, type Area } from "./components/Sidebar";
import { Breadcrumb, ResizeHandle } from "./components/Ui";
import { Welcome } from "./components/Welcome";
import { applyPreferences, loadPreferences, pushRecent, savePreferences, type UiPreferences } from "./lib/preferences";
import { applyTheme, loadTheme, type ThemeMode } from "./lib/theme";
import type { Doc, DocKind, ImportReport, Status } from "./types";

const AREA_OF: Record<DocKind, Area> = {
  track: "academy",
  lesson: "academy",
  term: "glossary",
  procedure: "runbook",
  asset: "inventory",
  risk: "risks",
  architecture: "architecture",
  adr: "decisions",
  backlog_item: "governance",
  raci: "governance",
  onboarding: "governance",
  backup_strategy: "backup",
  backup_report: "backup",
  validation_report: "architecture",
  migration_plan: "migration",
  slo: "observability",
  readiness_review: "governance",
};

/** Extra words that find a section in the Command Palette: English names, acronyms, typical tasks. */
const AREA_KEYWORDS: Partial<Record<Area, string[]>> = {
  packs: ["pack", "tecnologie", "catalogo", "technology pack", "keycloak"], academy: ["corsi", "lezioni", "learning"], glossary: ["termini", "definizioni", "glossary"], runbook: ["procedure", "sop", "incident"],
  inventory: ["asset", "cmdb", "inventario"], architecture: ["diagramma", "c4", "canvas", "gruppi"], migration: ["migrazione", "cutover"],
  decisions: ["adr", "decisioni"], infrastructure: ["terraform", "iac", "yaml", "helm", "manifest"], docker: ["docker", "dockerfile", "container", "immagine", "build", "smoke", "kind", "sbom"], helm: ["helm", "chart", "release", "values", "kubernetes", "oci", "rollback"], quality: ["sonarqube", "test", "slo"],
  commands: ["kubectl", "comandi", "cli", "psql"], observability: ["prometheus", "grafana", "metriche", "log"], backup: ["disaster recovery", "dr", "restore", "rpo", "rto"],
  lab: ["kind", "laboratorio", "docker"], discovery: ["scoperta", "cluster", "inventario live"], doctor: ["prerequisiti", "tool", "diagnostica"],
  governance: ["backlog", "raci", "onboarding", "readiness"], risks: ["rischi", "risk"], export: ["pdf", "docx", "markdown", "esporta"],
};
const CREATABLE: [EditableKind, string][] = [["procedure", "Nuova procedura"], ["term", "Nuovo termine del glossario"], ["asset", "Nuovo asset"], ["risk", "Nuovo rischio"], ["adr", "Nuovo ADR"]];

export default function App() {
  const [status, setStatus] = useState<Status | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [area, setArea] = useState<Area>("academy");
  const [selected, setSelected] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [importingKind, setImportingKind] = useState<ImportableKind | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ kind: EditableKind; doc?: Doc; existingIds: string[] } | null>(null);
  const [architectureDraft, setArchitectureDraft] = useState<ArchitectureDraft | null>(null);
  // Technologies preselected when Command Studio is opened from a diagram element.
  const [commandTechs, setCommandTechs] = useState<string[]>([]);
  // Mounted on first visit and kept, so unsaved editor buffers survive area changes.
  const [infraVisited, setInfraVisited] = useState(false);
  // Same for the lab: a run in progress keeps its console and results.
  const [labVisited, setLabVisited] = useState(false);
  // Same for Docker Image Studio: build logs and inspection state survive tab switches.
  const [dockerVisited, setDockerVisited] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>(loadTheme);
  const [prefs, setPrefs] = useState<UiPreferences>(loadPreferences);

  const updatePrefs = (next: UiPreferences) => {
    setPrefs(next);
    savePreferences(next);
  };

  useEffect(() => {
    applyPreferences(prefs);
  }, [prefs.textSize, prefs.compact]);

  useEffect(() => {
    applyTheme(theme);
    if (theme !== "system" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyTheme("system");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [theme]);

  useEffect(() => {
    api.workspaceStatus().then(setStatus).finally(() => setLoaded(true));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && status && !editing && !architectureDraft) {
        e.preventDefault();
        setSearching(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [status, editing, architectureDraft]);

  const [infraTarget, setInfraTarget] = useState<{ path: string; nonce: number } | null>(null);
  const go = (a: Area, id: string | null = null, label?: string) => {
    setArea(a);
    setCommandTechs([]);
    if (a === "infrastructure") setInfraVisited(true);
    if (a === "lab") setLabVisited(true);
    if (a === "docker") setDockerVisited(true);
    setSelected(id);
    if (a !== "issues") {
      const entryLabel = label ?? (id ? `${areaInfo(a).label}: ${id}` : areaInfo(a).label);
      setPrefs((prev) => {
        const next = { ...prev, recentItems: pushRecent(prev.recentItems, { area: a, id: id ?? undefined, label: entryLabel }) };
        savePreferences(next);
        return next;
      });
    }
  };

  /** Opens any document by id in the area that owns its kind. */
  const openDoc = (id: string) =>
    api.docGet(id).then((d) => go(AREA_OF[d.kind], id, d.title), (e) => setError(errorText(e)));

  const importDocuments = (kind: DocKind) => {
    if (kind === "procedure" || kind === "asset" || kind === "risk" || kind === "term") {
      setImportingKind(kind);
    }
  };

  const backupWorkspace = async () => {
    if (!status) return;
    const day = new Date().toLocaleDateString("sv-SE");
    const name = status.manifest.name.replace(/[^\p{L}\p{N}-]+/gu, "-");
    const path = await save({ title: "Backup del workspace", defaultPath: `stratum-${name}-${day}.zip`, filters: [{ name: "Backup Stratum", extensions: ["zip"] }] });
    if (!path) return;
    try {
      const r = await api.workspaceBackup(path);
      const mb = (r.bytes / 1048576).toFixed(1);
      setNotice(`Backup salvato: ${r.path} (${r.files} file, ${mb} MB).${r.excluded.length ? ` Esclusi perché non devono uscire dal workspace: ${r.excluded.join(", ")}.` : ""}`);
    } catch (e) {
      setError(errorText(e));
    }
  };

  if (!loaded) return null;
  if (!status) return <Welcome theme={theme} onTheme={setTheme} onOpened={(s) => { setStatus(s); go("academy"); }} />;

  const props = {
    selected,
    onSelect: setSelected,
    onOpen: openDoc,
    onEdit: (kind: EditableKind, doc: Doc | undefined, existingIds: string[]) => setEditing({ kind, doc, existingIds }),
    onImport: importDocuments,
    refresh: status,
  };
  const navInfo = areaInfo(area);
  const sidebarWidth = prefs.paneWidths.sidebar ?? 240;
  return (
    <div className="flex h-full">
      <Sidebar
        status={status}
        area={area}
        theme={theme}
        prefs={prefs}
        width={sidebarWidth}
        onTheme={setTheme}
        onPrefs={updatePrefs}
        onArea={(a, id) => go(a, id ?? null)}
        onSearch={() => setSearching(true)}
        onImport={() => importDocuments("procedure")}
        onBackup={backupWorkspace}
        onClose={() => api.workspaceClose().then(() => { setStatus(null); setInfraVisited(false); setLabVisited(false); setDockerVisited(false); })}
      />
      <ResizeHandle
        label="Ridimensiona navigazione"
        width={sidebarWidth}
        min={196}
        max={360}
        side="left"
        onChange={(w) => updatePrefs({ ...prefs, paneWidths: { ...prefs.paneWidths, sidebar: w } })}
      />
      <div className="relative flex min-w-0 flex-1 flex-col">
        <Breadcrumb items={selected ? [{ label: navInfo.groupLabel }, { label: navInfo.label, onClick: () => setSelected(null) }, { label: selected }] : [{ label: navInfo.groupLabel }, { label: navInfo.label }]} />
        <div className="relative min-h-0 flex-1">
        {error && (
          <div className="absolute inset-x-0 top-0 z-10 flex justify-between bg-red-50 px-4 py-2 text-sm text-red-800">
            {error}
            <button onClick={() => setError(null)} aria-label="Chiudi errore">✕</button>
          </div>
        )}
        {notice && (
          <div role="status" className="absolute inset-x-0 top-0 z-10 flex justify-between gap-4 bg-emerald-50 px-4 py-2 text-sm text-emerald-900">
            <span className="break-all">{notice}</span>
            <button onClick={() => setNotice(null)} aria-label="Chiudi avviso">✕</button>
          </div>
        )}
        {area === "packs" && (
          <TechnologyCatalog
            selected={selected}
            onSelect={setSelected}
            onOpen={openDoc}
            onStatus={setStatus}
            onNavigateArea={(a, id) => go(a, id ?? null)}
            refresh={status}
          />
        )}
        {area === "academy" && <Academy {...props} />}
        {area === "glossary" && <Glossary {...props} />}
        {area === "runbook" && <Runbook {...props} onStatus={setStatus} onCommands={(techs) => { go("commands"); setCommandTechs(techs); }} />}
        {area === "inventory" && <Inventory {...props} onCommands={(id) => go("commands", id)} />}
        {area === "commands" && <CommandStudio assetId={selected} techs={commandTechs} onAsset={setSelected} onOpen={openDoc} />}
        {area === "risks" && <Risks {...props} />}
        {area === "backup" && <BackupStudio {...props} onStatus={setStatus} />}
        {area === "migration" && <MigrationStudio selected={selected} onSelect={setSelected} onOpen={openDoc} onStatus={setStatus} refresh={status} />}
        {area === "observability" && <ObservabilityStudio selected={selected} onSelect={setSelected} onOpen={openDoc} onStatus={setStatus} refresh={status} />}
        {area === "export" && <ExportBuilder refresh={status} />}
        {area === "doctor" && <EnvironmentDoctor />}
        {area === "architecture" && <Architecture {...props} onEdit={setArchitectureDraft} onStatus={setStatus}
          onCommands={(assetId, techs) => { go("commands", assetId); setCommandTechs(techs); }}
          onInfrastructure={(path) => { go("infrastructure"); setInfraTarget({ path, nonce: Date.now() }); }} />}
        {area === "decisions" && <Decisions {...props} />}
        {area === "governance" && <Governance status={status} selected={selected} onSelect={setSelected} onOpen={openDoc} onEdit={props.onEdit} onStatus={setStatus} />}
        {area === "issues" && <Issues issues={status.issues} />}
        {area === "discovery" && <Discovery onStatus={setStatus} />}
        {area === "helm" && <HelmStudio selected={selected} onSelect={setSelected} refresh={status} />}
        {area === "quality" && <Quality onOpen={openDoc} />}
        {dockerVisited && (
          <div className="h-full" hidden={area !== "docker"}>
            <DockerStudio
              onStatus={setStatus}
              onOpenDoc={openDoc}
              onNavigateHelm={(id) => go("helm", id ?? null)}
              onNavigateRunbook={(id) => go("runbook", id ?? null)}
              refresh={status}
            />
          </div>
        )}
        {labVisited && (
          <div className="h-full" hidden={area !== "lab"}>
            <Lab onOpen={openDoc} />
          </div>
        )}
        {infraVisited && (
          <div className="h-full" hidden={area !== "infrastructure"}>
            <Infrastructure target={infraTarget} />
          </div>
        )}
        </div>
      </div>
      {searching && (
        <SearchPalette
          actions={[
            ...GROUPS.flatMap((g) => g.areas.map((a): PaletteAction => ({ id: `go:${a.id}`, label: `Vai a ${a.label}`, group: g.label, keywords: [a.id, ...(AREA_KEYWORDS[a.id] ?? [])], run: () => go(a.id) }))),
            ...CREATABLE.map(([kind, label]): PaletteAction => ({ id: `new:${kind}`, label, group: "Crea", keywords: ["crea", "nuovo", kind],
              run: () => api.docList(kind).then((list) => setEditing({ kind, existingIds: list.map((d) => d.id) }), (e) => setError(errorText(e))) })),
            { id: "import", label: "Importa documenti", group: "Workspace", keywords: ["import", "markdown", "csv", "docx", "pdf"], run: () => importDocuments("procedure") },
            { id: "backup", label: "Backup del workspace", group: "Workspace", keywords: ["zip", "salva copia"], run: backupWorkspace },
            ...(["light", "dark", "system"] as ThemeMode[]).map((mode): PaletteAction => ({ id: `theme:${mode}`, label: `Tema ${mode === "light" ? "chiaro" : mode === "dark" ? "scuro" : "di sistema"}`, group: "Aspetto", keywords: ["tema", "theme", mode === "dark" ? "dark mode" : mode], run: () => setTheme(mode) })),
          ]}
          recent={prefs.recentItems.map((r): PaletteAction => ({ id: `recent:${r.area}:${r.id ?? ""}`, label: r.label, group: "Recente", run: () => go(r.area as Area, r.id ?? null, r.label) }))}
          onClose={() => setSearching(false)}
          onPick={(h) => {
            setSearching(false);
            go(AREA_OF[h.kind], h.id);
          }}
        />
      )}
      {importingKind && (
        <ImportDialog
          initialKind={importingKind}
          onClose={() => setImportingKind(null)}
          onImported={(r, s) => {
            setImportingKind(null);
            setStatus(s);
            setReport(r);
          }}
        />
      )}
      {report && <ImportReportDialog report={report} onClose={() => setReport(null)} />}
      {editing && (
        <DocEditor
          {...editing}
          onCancel={() => setEditing(null)}
          onSaved={(id, s) => {
            setEditing(null);
            setStatus(s);
            go(AREA_OF[editing.kind], id);
          }}
        />
      )}
      {architectureDraft && <ArchitectureEditor draft={architectureDraft} onCancel={() => setArchitectureDraft(null)} onSaved={(id, s) => { setArchitectureDraft(null); setStatus(s); go("architecture", id); }} />}
    </div>
  );
}
