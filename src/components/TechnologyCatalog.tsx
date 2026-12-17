import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink as ExternalIcon,
  FolderPlus,
  History,
  Layers,
  Package,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, errorText } from "../api";
import {
  CAPABILITY_ITEMS,
  emptyBuilderRequest,
  filterPacks,
  PACK_CATEGORY_LABEL,
  PACK_SOURCE_LABEL,
  totalPackItems,
  VALIDATION_STATUS_LABEL,
  type BuilderCommand,
  type BuilderComponent,
  type BuilderConcept,
  type BuilderRunbook,
  type CatalogResponse,
  type PackBuilderRequest,
  type PackStatusFilter,
  type TechnologyDashboard,
} from "../lib/packs";
import type { Status } from "../types";
import { ExternalLink } from "./ExternalLink";
import { EmptyState, LoadingState } from "./Ui";

type DetailTab = "dashboard" | "contents" | "builder";

interface Props {
  selected: string | null;
  onSelect: (id: string | null) => void;
  onOpen: (id: string) => void;
  onStatus: (status: Status) => void;
  onNavigateArea: (area: "architecture" | "commands" | "infrastructure" | "runbook" | "academy" | "glossary", id?: string | null) => void;
  refresh: Status;
}

const inputCls =
  "w-full rounded border border-stone-300 bg-white px-2.5 py-1.5 text-sm text-stone-900 placeholder:text-stone-500 focus:border-teal-700 focus:outline-none dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100 dark:placeholder:text-stone-400";
const btnSecondary =
  "inline-flex items-center gap-1.5 rounded border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium text-stone-900 hover:border-teal-700 disabled:opacity-40 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100 dark:hover:border-teal-400";
const btnPrimary =
  "inline-flex items-center gap-1.5 rounded bg-teal-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-40";

export function TechnologyCatalog({ selected, onSelect, onOpen, onStatus, onNavigateArea, refresh }: Props) {
  const [catalog, setCatalog] = useState<CatalogResponse | null>(null);
  const [dashboard, setDashboard] = useState<TechnologyDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [statusFilter, setStatusFilter] = useState<PackStatusFilter>("all");
  const [tab, setTab] = useState<DetailTab>("dashboard");
  const [importPath, setImportPath] = useState("");
  const [showImportBar, setShowImportBar] = useState(false);

  // Pack Builder state (WP-3.6)
  const [builder, setBuilder] = useState<PackBuilderRequest>(emptyBuilderRequest);
  const [builderDepText, setBuilderDepText] = useState("");
  const [builderIntText, setBuilderIntText] = useState("");

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.packsCatalog();
      setCatalog(res);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog, refresh]);

  useEffect(() => {
    if (!selected && catalog && catalog.packs.length > 0) {
      onSelect(catalog.packs[0].id);
    }
  }, [selected, catalog, onSelect]);

  const activePackId = selected ?? catalog?.packs[0]?.id ?? null;

  const loadDashboard = useCallback(async (id: string | null) => {
    if (!id) {
      setDashboard(null);
      return;
    }
    setDetailLoading(true);
    try {
      const d = await api.packsDashboard(id);
      setDashboard(d);
    } catch (e) {
      setError(errorText(e));
      setDashboard(null);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab !== "builder") {
      void loadDashboard(activePackId);
    }
  }, [activePackId, tab, loadDashboard, refresh]);

  const filtered = useMemo(
    () => filterPacks(catalog?.packs ?? [], query, category, statusFilter),
    [catalog, query, category, statusFilter],
  );

  const toggleActive = async (id: string, nextActive: boolean, withDeps = false) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const [, newStatus] = await api.packsSetActive(id, nextActive, withDeps);
      onStatus(newStatus);
      setNotice(
        nextActive
          ? `Technology Pack "${id}" attivato nel workspace e indicizzato nei moduli compatibili.`
          : `Technology Pack "${id}" disattivato. Personalizzazioni e architetture esistenti preservate.`,
      );
      await loadCatalog();
      await loadDashboard(id);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const handleImport = async (pathOverride?: string) => {
    const target = (pathOverride ?? importPath).trim();
    if (!target) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const [summary, newStatus] = await api.packsImport(target);
      onStatus(newStatus);
      onSelect(summary.id);
      setImportPath("");
      setShowImportBar(false);
      setTab("dashboard");
      setNotice(`Technology Pack "${summary.name}" (${summary.pack_version}) importato nel workspace (${summary.checksum_verified ? "checksum SHA-256 verificato: il contenuto non è stato alterato" : "senza checksum: integrità non verificata"}).`);
      await loadCatalog();
      await loadDashboard(summary.id);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const pickImportArchive = async (directory: boolean) => {
    const chosen = await openDialog({
      title: directory ? "Seleziona cartella Technology Pack" : "Seleziona archivio Technology Pack (.zip)",
      directory,
      multiple: false,
      filters: directory ? undefined : [{ name: "Technology Pack (.zip)", extensions: ["zip"] }],
    });
    if (typeof chosen === "string" && chosen) {
      setImportPath(chosen);
      await handleImport(chosen);
    }
  };

  const handleExport = async (id: string, version: string) => {
    const dest = await saveDialog({
      title: `Esporta Technology Pack ${id}`,
      defaultPath: `stratum-pack-${id}-${version}.zip`,
      filters: [{ name: "Archivio Technology Pack", extensions: ["zip"] }],
    });
    if (!dest) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.packsExport(id, dest);
      setNotice(`Pack "${id}" esportato in ${res.path} (${res.files} file, SHA-256 ${res.content_hash.slice(0, 12)}…).`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const handleRollback = async (id: string, snapshotId: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const [summary, newStatus] = await api.packsRollback(id, snapshotId);
      onStatus(newStatus);
      setNotice(`Pack "${id}" ripristinato alla versione ${summary.pack_version} (snapshot ${snapshotId}).`);
      await loadCatalog();
      await loadDashboard(id);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveWorkspaceCopy = async (id: string, isOverride: boolean) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const newStatus = await api.packsRemoveWorkspace(id);
      onStatus(newStatus);
      setNotice(
        isOverride
          ? `Override locale di "${id}" rimosso (archiviato in cronologia); ripristinata la versione integrata.`
          : `Pack locale "${id}" rimosso dal workspace (archiviato in cronologia rollback).`,
      );
      await loadCatalog();
      if (isOverride) {
        await loadDashboard(id);
      } else {
        onSelect(null);
      }
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const handleCreatePack = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    const parseList = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);
    const payload: PackBuilderRequest = {
      ...builder,
      homepage: builder.homepage?.trim() || null,
      official_docs: builder.official_docs?.trim() || null,
      dependencies: parseList(builderDepText),
      integrations: parseList(builderIntText),
    };
    try {
      const [summary, newStatus] = await api.packsCreate(payload);
      onStatus(newStatus);
      setBuilder(emptyBuilderRequest());
      setBuilderDepText("");
      setBuilderIntText("");
      onSelect(summary.id);
      setTab("dashboard");
      setNotice(`Technology Pack "${summary.name}" creato in stato bozza (draft) in packs/${summary.id}/.`) ;
      await loadCatalog();
      await loadDashboard(summary.id);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const addBuilderComponent = () => {
    const slug = (builder.id || "tech").replace(/[^a-z0-9-]/g, "");
    const next: BuilderComponent = {
      id: `${slug}-service-${builder.components.length + 1}`,
      title: `${builder.name || "Componente"} ${builder.components.length + 1}`,
      element_type: "container",
      asset_type: "service",
      technology: builder.name || "Custom",
      port: 8080,
      protocol: "HTTP",
      description: "",
    };
    setBuilder((b) => ({ ...b, components: [...b.components, next] }));
  };

  const addBuilderConcept = () => {
    const slug = (builder.id || "tech").replace(/[^a-z0-9-]/g, "");
    const next: BuilderConcept = {
      id: `term-${slug}-${builder.concepts.length + 1}`,
      title: "",
      summary: "",
      example: "",
      operational_relevance: "",
    };
    setBuilder((b) => ({ ...b, concepts: [...b.concepts, next] }));
  };

  const addBuilderCommand = () => {
    const slug = (builder.id || "tech").replace(/[^a-z0-9-]/g, "");
    const next: BuilderCommand = {
      id: `${slug}-health-${builder.commands.length + 1}`,
      title: "Verifica stato",
      operation: "health",
      purpose: "Controllare lo stato del servizio.",
      argv: ["curl", "-fsS", "http://{host}:{port}/health"],
      risk: "read-only",
      rollback: null,
    };
    setBuilder((b) => ({ ...b, commands: [...b.commands, next] }));
  };

  const addBuilderRunbook = () => {
    const code = (builder.id || "CUS").replace(/[^a-z0-9]/gi, "").slice(0, 4).toUpperCase() || "CUS";
    const num = String(builder.runbooks.length + 1).padStart(3, "0");
    const next: BuilderRunbook = {
      id: `UNI-${code}-${num}`,
      title: "",
      domain: `${builder.id || "custom"}/operations`,
      category: "triage",
      risk: "read-only",
      purpose: "",
      procedure: "1. Verificare lo stato del servizio in sola lettura.",
      rollback: "Non applicabile: procedura solo diagnostica.",
    };
    setBuilder((b) => ({ ...b, runbooks: [...b.runbooks, next] }));
  };

  if (loading && !catalog) {
    return <LoadingState label="Caricamento Technology Catalog…" />;
  }

  const summary = dashboard?.detail.summary ?? null;
  const activeCount = catalog?.packs.filter((p) => p.active).length ?? 0;

  return (
    <div className="flex h-full min-h-0 flex-col bg-stone-50 dark:bg-stone-950">
      {/* Top Toolbar */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 bg-white px-5 py-3 dark:border-stone-800 dark:bg-stone-900">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-semibold text-stone-900 dark:text-stone-100">
            <Package aria-hidden size={20} className="text-teal-700 dark:text-teal-400" />
            Technology Catalog
          </h1>
          <p className="text-xs text-stone-700 dark:text-stone-300">
            {activeCount} attivi su {catalog?.packs.length ?? 0} Technology Pack installati · Schema stratum.io/v1 · Stratum {catalog?.stratum_version ?? ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={btnSecondary} onClick={() => setShowImportBar((v) => !v)} disabled={busy}>
            <Upload aria-hidden size={15} />
            Importa pack…
          </button>
          <button
            type="button"
            className={btnPrimary}
            onClick={() => {
              setTab("builder");
              setError(null);
            }}
            disabled={busy}
          >
            <Plus aria-hidden size={15} />
            Nuovo pack (Builder)
          </button>
        </div>
      </header>

      {/* Optional Import Bar */}
      {showImportBar && (
        <section
          aria-label="Importa Technology Pack locale"
          className="flex flex-wrap items-center gap-2 border-b border-stone-200 bg-stone-100 px-5 py-2.5 dark:border-stone-800 dark:bg-stone-900/70"
        >
          <label htmlFor="pack-import-path" className="text-xs font-medium text-stone-800 dark:text-stone-200">
            Percorso cartella o .zip:
          </label>
          <input
            id="pack-import-path"
            type="text"
            value={importPath}
            onChange={(e) => setImportPath(e.target.value)}
            placeholder="C:\percorso\mio-pack.zip o cartella pack"
            className="min-w-[260px] flex-1 rounded border border-stone-300 bg-white px-2.5 py-1 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
          />
          <button type="button" className={btnSecondary} onClick={() => void pickImportArchive(false)} disabled={busy}>
            Scegli .zip
          </button>
          <button type="button" className={btnSecondary} onClick={() => void pickImportArchive(true)} disabled={busy}>
            <FolderPlus aria-hidden size={14} />
            Scegli cartella
          </button>
          <button type="button" className={btnPrimary} onClick={() => void handleImport()} disabled={busy || !importPath.trim()}>
            Importa e valida
          </button>
        </section>
      )}

      {/* Alerts */}
      {error && (
        <div className="border-b border-red-200 bg-red-50 px-5 py-2 text-sm text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-200" role="alert">
          <div className="flex items-center justify-between gap-2">
            <span>{error}</span>
            <button type="button" onClick={() => setError(null)} className="text-xs font-semibold underline">
              Chiudi
            </button>
          </div>
        </div>
      )}
      {notice && (
        <div className="border-b border-emerald-200 bg-emerald-50 px-5 py-2 text-sm text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200" role="status">
          <div className="flex items-center justify-between gap-2">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice(null)} className="text-xs font-semibold underline">
              Chiudi
            </button>
          </div>
        </div>
      )}
      {catalog && catalog.issues.length > 0 && (
        <div className="border-b border-amber-300 bg-amber-50 px-5 py-2 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
          <strong>Pack locali scartati dalla validazione di sicurezza:</strong>{" "}
          {catalog.issues.map((i) => `${i.pack_id}: ${i.error}`).join(" · ")}
        </div>
      )}

      {/* Main Split Pane */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Master List */}
        <aside
          aria-label="Elenco Technology Pack"
          className="flex w-80 shrink-0 flex-col border-r border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-900"
        >
          <div className="space-y-2 border-b border-stone-200 p-3 dark:border-stone-800">
            <input
              type="search"
              aria-label="Cerca tecnologia o pack"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cerca tecnologia (es. Keycloak, PostgreSQL…)"
              className={inputCls}
            />
            <select
              aria-label="Filtra per categoria"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className={inputCls}
            >
              <option value="all">Tutte le categorie</option>
              {(catalog?.categories ?? []).map((c) => (
                <option key={c} value={c}>
                  {PACK_CATEGORY_LABEL[c] ?? c}
                </option>
              ))}
            </select>
            <div className="flex gap-1" role="group" aria-label="Filtra per stato pack">
              {(
                [
                  ["all", "Tutti"],
                  ["active", "Attivi"],
                  ["available", "Disponibili"],
                  ["workspace", "Locali"],
                ] as [PackStatusFilter, string][]
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  aria-pressed={statusFilter === val}
                  onClick={() => setStatusFilter(val)}
                  className={`flex-1 rounded border px-2 py-1 text-xs font-medium ${
                    statusFilter === val
                      ? "border-teal-700 bg-teal-700 text-white"
                      : "border-stone-300 bg-white text-stone-800 hover:border-teal-700 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-200"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-stone-200 dark:divide-stone-800">
            {filtered.length === 0 ? (
              <div className="p-4 text-sm text-stone-700 dark:text-stone-300">Nessun Technology Pack corrisponde ai filtri.</div>
            ) : (
              filtered.map((p) => {
                const isSelected = activePackId === p.id && tab !== "builder";
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      onSelect(p.id);
                      if (tab === "builder") setTab("dashboard");
                    }}
                    className={`w-full p-3 text-left transition-colors ${
                      isSelected
                        ? "bg-teal-50 dark:bg-teal-950/60"
                        : "hover:bg-stone-100 dark:hover:bg-stone-800/60"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-semibold text-sm text-stone-900 dark:text-stone-100">{p.name}</span>
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                          p.active
                            ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
                            : "bg-stone-200 text-stone-800 dark:bg-stone-800 dark:text-stone-200"
                        }`}
                      >
                        {p.active ? "Attivo" : "Disponibile"}
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs text-stone-700 dark:text-stone-300 line-clamp-2">{p.description}</div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-stone-700 dark:text-stone-300">
                      <span className="rounded bg-stone-100 px-1.5 py-0.5 font-mono dark:bg-stone-800">{p.id}</span>
                      <span>v{p.pack_version}</span>
                      <span>· {PACK_SOURCE_LABEL[p.source]}</span>
                      <span>· {totalPackItems(p.counts)} elem.</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Workspace / Dashboard / Preview / Builder */}
        <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {/* Sub-navigation tabs */}
          <div className="flex items-center gap-1 border-b border-stone-200 bg-white px-5 pt-2 dark:border-stone-800 dark:bg-stone-900" role="tablist">
            {(
              [
                ["dashboard", "Technology Dashboard"],
                ["contents", "Contenuti, Integrità & Rollback"],
                ["builder", "Pack Builder"],
              ] as [DetailTab, string][]
            ).map(([t, label]) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className={`border-b-2 px-3 py-2 text-sm font-medium ${
                  tab === t
                    ? "border-teal-700 text-teal-800 dark:border-teal-400 dark:text-teal-300"
                    : "border-transparent text-stone-700 hover:text-stone-900 dark:text-stone-300 dark:hover:text-stone-100"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-5">
            {tab === "builder" ? (
              <form onSubmit={handleCreatePack} className="mx-auto max-w-4xl space-y-6" aria-label="Wizard creazione Technology Pack">
                <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
                  <strong>Nota di qualità e provenienza (WP-3.6):</strong> i pack creati con il Builder vengono salvati in <code className="font-mono">packs/&lt;id&gt;/</code> con stato <code className="font-mono">draft</code> (bozza) fino a revisione. Nessuna fonte esterna viene inventata: per aggiungere comandi o runbook indica un URL ufficiale <code className="font-mono">https://</code>.
                </div>

                {/* Step 1: Metadata */}
                <section className="rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
                  <h2 className="mb-3 text-base font-semibold text-stone-900 dark:text-stone-100">1. Identità, documentazione e dipendenze</h2>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="pb-id" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">ID pack (slug minuscolo)*</label>
                      <input id="pb-id" required value={builder.id} onChange={(e) => setBuilder({ ...builder, id: e.target.value.toLowerCase() })} placeholder="es. nats-jetstream" className={inputCls} />
                    </div>
                    <div>
                      <label htmlFor="pb-name" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">Nome tecnologia*</label>
                      <input id="pb-name" required value={builder.name} onChange={(e) => setBuilder({ ...builder, name: e.target.value })} placeholder="es. NATS JetStream" className={inputCls} />
                    </div>
                    <div className="sm:col-span-2">
                      <label htmlFor="pb-desc" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">Descrizione*</label>
                      <input id="pb-desc" required value={builder.description} onChange={(e) => setBuilder({ ...builder, description: e.target.value })} placeholder="Ruolo operativo della tecnologia" className={inputCls} />
                    </div>
                    <div>
                      <label htmlFor="pb-cat" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">Categoria*</label>
                      <select id="pb-cat" value={builder.category} onChange={(e) => setBuilder({ ...builder, category: e.target.value })} className={inputCls}>
                        {(catalog?.categories ?? Object.keys(PACK_CATEGORY_LABEL)).map((c) => (
                          <option key={c} value={c}>{PACK_CATEGORY_LABEL[c] ?? c}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="pb-author" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">Autore*</label>
                      <input id="pb-author" required value={builder.author} onChange={(e) => setBuilder({ ...builder, author: e.target.value })} placeholder="es. Platform Team" className={inputCls} />
                    </div>
                    <div>
                      <label htmlFor="pb-license" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">Licenza*</label>
                      <input id="pb-license" required value={builder.license} onChange={(e) => setBuilder({ ...builder, license: e.target.value })} placeholder="es. Apache-2.0 o Proprietary" className={inputCls} />
                    </div>
                    <div>
                      <label htmlFor="pb-docs" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">Documentazione ufficiale (https://)</label>
                      <input id="pb-docs" type="url" value={builder.official_docs ?? ""} onChange={(e) => setBuilder({ ...builder, official_docs: e.target.value })} placeholder="https://docs.example.com/" className={inputCls} />
                    </div>
                    <div>
                      <label htmlFor="pb-deps" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">Dipendenze pack (ID separati da virgola)</label>
                      <input id="pb-deps" value={builderDepText} onChange={(e) => setBuilderDepText(e.target.value)} placeholder="es. kubernetes" className={inputCls} />
                    </div>
                    <div>
                      <label htmlFor="pb-ints" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">Integrazioni (ID separati da virgola)</label>
                      <input id="pb-ints" value={builderIntText} onChange={(e) => setBuilderIntText(e.target.value)} placeholder="es. kubernetes, prometheus" className={inputCls} />
                    </div>
                  </div>
                </section>

                {/* Step 2: Components */}
                <section className="rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">2. Componenti architetturali ({builder.components.length})</h2>
                    <button type="button" className={btnSecondary} onClick={addBuilderComponent}>
                      <Plus aria-hidden size={14} /> Aggiungi componente
                    </button>
                  </div>
                  <div className="space-y-3">
                    {builder.components.map((c, idx) => (
                      <div key={idx} className="grid grid-cols-1 gap-2 rounded border border-stone-200 p-3 sm:grid-cols-3 dark:border-stone-700">
                        <input aria-label={`ID componente ${idx + 1}`} value={c.id} onChange={(e) => setBuilder((b) => ({ ...b, components: b.components.map((x, i) => (i === idx ? { ...x, id: e.target.value } : x)) }))} placeholder="ID componente" className={inputCls} />
                        <input aria-label={`Titolo componente ${idx + 1}`} value={c.title} onChange={(e) => setBuilder((b) => ({ ...b, components: b.components.map((x, i) => (i === idx ? { ...x, title: e.target.value } : x)) }))} placeholder="Titolo" className={inputCls} />
                        <div className="flex gap-2">
                          <input aria-label={`Tecnologia componente ${idx + 1}`} value={c.technology} onChange={(e) => setBuilder((b) => ({ ...b, components: b.components.map((x, i) => (i === idx ? { ...x, technology: e.target.value } : x)) }))} placeholder="Tecnologia" className={inputCls} />
                          <button type="button" aria-label={`Rimuovi componente ${idx + 1}`} className={btnSecondary} onClick={() => setBuilder((b) => ({ ...b, components: b.components.filter((_, i) => i !== idx) }))}>
                            <Trash2 aria-hidden size={14} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                {/* Step 3: Glossary Concepts */}
                <section className="rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">3. Concetti del glossario ({builder.concepts.length})</h2>
                    <button type="button" className={btnSecondary} onClick={addBuilderConcept}>
                      <Plus aria-hidden size={14} /> Aggiungi concetto
                    </button>
                  </div>
                  <div className="space-y-3">
                    {builder.concepts.map((c, idx) => (
                      <div key={idx} className="space-y-2 rounded border border-stone-200 p-3 dark:border-stone-700">
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <input aria-label={`ID termine ${idx + 1}`} value={c.id} onChange={(e) => setBuilder((b) => ({ ...b, concepts: b.concepts.map((x, i) => (i === idx ? { ...x, id: e.target.value } : x)) }))} placeholder="term-..." className={inputCls} />
                          <div className="flex gap-2">
                            <input aria-label={`Titolo termine ${idx + 1}`} value={c.title} onChange={(e) => setBuilder((b) => ({ ...b, concepts: b.concepts.map((x, i) => (i === idx ? { ...x, title: e.target.value } : x)) }))} placeholder="Nome concetto" className={inputCls} />
                            <button type="button" aria-label={`Rimuovi concetto ${idx + 1}`} className={btnSecondary} onClick={() => setBuilder((b) => ({ ...b, concepts: b.concepts.filter((_, i) => i !== idx) }))}>
                              <Trash2 aria-hidden size={14} />
                            </button>
                          </div>
                        </div>
                        <input aria-label={`Definizione termine ${idx + 1}`} value={c.summary} onChange={(e) => setBuilder((b) => ({ ...b, concepts: b.concepts.map((x, i) => (i === idx ? { ...x, summary: e.target.value } : x)) }))} placeholder="Definizione sintetica" className={inputCls} />
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <input aria-label={`Esempio termine ${idx + 1}`} value={c.example} onChange={(e) => setBuilder((b) => ({ ...b, concepts: b.concepts.map((x, i) => (i === idx ? { ...x, example: e.target.value } : x)) }))} placeholder="Esempio pratico" className={inputCls} />
                          <input aria-label={`Rilevanza operativa termine ${idx + 1}`} value={c.operational_relevance} onChange={(e) => setBuilder((b) => ({ ...b, concepts: b.concepts.map((x, i) => (i === idx ? { ...x, operational_relevance: e.target.value } : x)) }))} placeholder="Rilevanza operativa" className={inputCls} />
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                {/* Step 4: Commands & Runbooks */}
                <section className="rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
                      4. Comandi ({builder.commands.length}) e Runbook ({builder.runbooks.length})
                    </h2>
                    <div className="flex gap-2">
                      <button type="button" className={btnSecondary} onClick={addBuilderCommand}>
                        <Plus aria-hidden size={14} /> Aggiungi comando
                      </button>
                      <button type="button" className={btnSecondary} onClick={addBuilderRunbook}>
                        <Plus aria-hidden size={14} /> Aggiungi runbook
                      </button>
                    </div>
                  </div>
                  <div className="space-y-3">
                    {builder.commands.map((cmd, idx) => (
                      <div key={`cmd-${idx}`} className="space-y-2 rounded border border-stone-200 p-3 dark:border-stone-700">
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                          <input aria-label={`ID comando ${idx + 1}`} value={cmd.id} onChange={(e) => setBuilder((b) => ({ ...b, commands: b.commands.map((x, i) => (i === idx ? { ...x, id: e.target.value } : x)) }))} placeholder="ID comando" className={inputCls} />
                          <input aria-label={`Titolo comando ${idx + 1}`} value={cmd.title} onChange={(e) => setBuilder((b) => ({ ...b, commands: b.commands.map((x, i) => (i === idx ? { ...x, title: e.target.value } : x)) }))} placeholder="Titolo" className={inputCls} />
                          <div className="flex gap-2">
                            <select aria-label={`Rischio comando ${idx + 1}`} value={cmd.risk} onChange={(e) => setBuilder((b) => ({ ...b, commands: b.commands.map((x, i) => (i === idx ? { ...x, risk: e.target.value as BuilderCommand["risk"] } : x)) }))} className={inputCls}>
                              <option value="read-only">read-only</option>
                              <option value="reversible">reversible</option>
                              <option value="potentially-destructive">potentially-destructive</option>
                              <option value="destructive">destructive</option>
                            </select>
                            <button type="button" aria-label={`Rimuovi comando ${idx + 1}`} className={btnSecondary} onClick={() => setBuilder((b) => ({ ...b, commands: b.commands.filter((_, i) => i !== idx) }))}>
                              <Trash2 aria-hidden size={14} />
                            </button>
                          </div>
                        </div>
                        <input aria-label={`Argomenti comando ${idx + 1}`} value={cmd.argv.join(" ")} onChange={(e) => setBuilder((b) => ({ ...b, commands: b.commands.map((x, i) => (i === idx ? { ...x, argv: e.target.value.split(/\s+/).filter(Boolean) } : x)) }))} placeholder="Argomenti separati da spazio (es. curl -fsS http://{host}:{port}/health)" className={inputCls} />
                      </div>
                    ))}
                    {builder.runbooks.map((rb, idx) => (
                      <div key={`rb-${idx}`} className="space-y-2 rounded border border-stone-200 p-3 dark:border-stone-700">
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                          <input aria-label={`ID runbook ${idx + 1}`} value={rb.id} onChange={(e) => setBuilder((b) => ({ ...b, runbooks: b.runbooks.map((x, i) => (i === idx ? { ...x, id: e.target.value } : x)) }))} placeholder="UNI-DOM-001" className={inputCls} />
                          <input aria-label={`Titolo runbook ${idx + 1}`} value={rb.title} onChange={(e) => setBuilder((b) => ({ ...b, runbooks: b.runbooks.map((x, i) => (i === idx ? { ...x, title: e.target.value } : x)) }))} placeholder="Titolo runbook" className={inputCls} />
                          <div className="flex gap-2">
                            <input aria-label={`Dominio runbook ${idx + 1}`} value={rb.domain} onChange={(e) => setBuilder((b) => ({ ...b, runbooks: b.runbooks.map((x, i) => (i === idx ? { ...x, domain: e.target.value } : x)) }))} placeholder="tech/operations" className={inputCls} />
                            <button type="button" aria-label={`Rimuovi runbook ${idx + 1}`} className={btnSecondary} onClick={() => setBuilder((b) => ({ ...b, runbooks: b.runbooks.filter((_, i) => i !== idx) }))}>
                              <Trash2 aria-hidden size={14} />
                            </button>
                          </div>
                        </div>
                        <input aria-label={`Scopo runbook ${idx + 1}`} value={rb.purpose} onChange={(e) => setBuilder((b) => ({ ...b, runbooks: b.runbooks.map((x, i) => (i === idx ? { ...x, purpose: e.target.value } : x)) }))} placeholder="Scopo del runbook" className={inputCls} />
                      </div>
                    ))}
                  </div>
                </section>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="flex items-center gap-2 text-sm text-stone-800 dark:text-stone-200">
                    <input type="checkbox" checked={builder.activate} onChange={(e) => setBuilder({ ...builder, activate: e.target.checked })} />
                    Attiva subito nel workspace
                  </label>
                  <button type="submit" className={btnPrimary} disabled={busy}>
                    <ShieldCheck aria-hidden size={16} />
                    Crea Technology Pack (bozza)
                  </button>
                </div>
              </form>
            ) : detailLoading && !dashboard ? (
              <LoadingState label="Caricamento Technology Dashboard…" />
            ) : !dashboard || !summary ? (
              <EmptyState title="Seleziona un Technology Pack" description="Scegli una tecnologia dal catalogo a sinistra oppure crea un nuovo pack con il Builder." />
            ) : tab === "dashboard" ? (
              <div className="mx-auto max-w-5xl space-y-5">
                {/* Pack Header & Actions */}
                <section className="rounded-lg border border-stone-200 bg-white p-5 dark:border-stone-800 dark:bg-stone-900">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-xl font-semibold text-stone-900 dark:text-stone-100">{summary.name}</h2>
                        <span
                          className={`rounded px-2 py-0.5 text-xs font-semibold ${
                            summary.active
                              ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
                              : "bg-stone-200 text-stone-800 dark:bg-stone-800 dark:text-stone-200"
                          }`}
                        >
                          {summary.active ? "Attivo nel workspace" : "Non attivo"}
                        </span>
                        <span className="rounded bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-800 dark:bg-stone-800 dark:text-stone-200">
                          {VALIDATION_STATUS_LABEL[summary.validation_status] ?? summary.validation_status}
                        </span>
                        <span className="rounded bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-800 dark:bg-stone-800 dark:text-stone-200">
                          {PACK_SOURCE_LABEL[summary.source]}
                        </span>
                      </div>
                      <p className="mt-1.5 text-sm text-stone-700 dark:text-stone-300">{summary.description}</p>
                      <div className="mt-2 flex flex-wrap gap-3 text-xs text-stone-700 dark:text-stone-300">
                        <span>ID: <code className="font-mono">{summary.id}</code></span>
                        <span>Pack: v{summary.pack_version}</span>
                        <span>Contenuti: v{summary.content_version}</span>
                        <span>Categoria: {PACK_CATEGORY_LABEL[summary.category] ?? summary.category}</span>
                        <span>Licenza: {summary.license}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {summary.active ? (
                        <button type="button" className={btnSecondary} disabled={busy} onClick={() => void toggleActive(summary.id, false)}>
                          Disattiva pack
                        </button>
                      ) : (
                        <button
                          type="button"
                          className={btnPrimary}
                          disabled={busy || !summary.compatible}
                          onClick={() => void toggleActive(summary.id, true, dashboard.dependencies.some((d) => !d.active))}
                        >
                          <CheckCircle2 aria-hidden size={15} />
                          Attiva nel workspace
                        </button>
                      )}
                      <button type="button" className={btnSecondary} disabled={busy} onClick={() => void handleExport(summary.id, summary.pack_version)}>
                        <Download aria-hidden size={15} />
                        Esporta .zip
                      </button>
                      {summary.source !== "bundled" && (
                        <button
                          type="button"
                          className={btnSecondary}
                          disabled={busy}
                          onClick={() => void handleRemoveWorkspaceCopy(summary.id, summary.source === "workspace-override")}
                        >
                          <Trash2 aria-hidden size={15} />
                          {summary.source === "workspace-override" ? "Ripristina integrato" : "Rimuovi locale"}
                        </button>
                      )}
                    </div>
                  </div>

                  {dashboard.compatibility_warnings.length > 0 && (
                    <div className="mt-4 rounded border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
                      <div className="flex items-center gap-1.5 font-semibold">
                        <AlertTriangle aria-hidden size={14} />
                        Avvisi di compatibilità e revisione
                      </div>
                      <ul className="mt-1 list-disc pl-5">
                        {dashboard.compatibility_warnings.map((w, i) => (
                          <li key={i}>{w}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </section>

                {/* Explicit Denominator Coverage (WP-3.4) */}
                <section className="rounded-lg border border-stone-200 bg-white p-5 dark:border-stone-800 dark:bg-stone-900">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="flex items-center gap-2 text-base font-semibold text-stone-900 dark:text-stone-100">
                      <Layers aria-hidden size={16} className="text-teal-700 dark:text-teal-400" />
                      Copertura del Technology Pack
                    </h3>
                    <span className="rounded bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-900 dark:bg-teal-950 dark:text-teal-200">
                      {dashboard.coverage.covered} / {dashboard.coverage.total} dimensioni coperte
                    </span>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    {dashboard.coverage.items.map((item) => (
                      <div
                        key={item.key}
                        className={`rounded border p-3 ${
                          item.present
                            ? "border-emerald-200 bg-emerald-50/70 dark:border-emerald-900 dark:bg-emerald-950/40"
                            : "border-stone-200 bg-stone-50 dark:border-stone-800 dark:bg-stone-950/40"
                        }`}
                      >
                        <div className="text-xs font-medium text-stone-700 dark:text-stone-300">{item.label}</div>
                        <div className="mt-1 text-lg font-semibold text-stone-900 dark:text-stone-100">{item.count}</div>
                      </div>
                    ))}
                  </div>
                </section>

                {/* Real Workspace Evidence Grid (SPEC §7.2) */}
                <section className="rounded-lg border border-stone-200 bg-white p-5 dark:border-stone-800 dark:bg-stone-900">
                  <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100">Evidenze reali nel workspace</h3>
                  <p className="mt-0.5 text-xs text-stone-700 dark:text-stone-300">
                    Conteggi calcolati esclusivamente dai documenti presenti nell&apos;indice del workspace aperto.
                  </p>
                  <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="rounded border border-stone-200 p-3 dark:border-stone-800">
                      <h4 className="text-xs font-semibold uppercase tracking-wide text-stone-700 dark:text-stone-300">
                        Asset collegati ({dashboard.linked_assets.length})
                      </h4>
                      {dashboard.workspace_versions.length > 0 && (
                        <p className="mt-1 text-xs text-stone-700 dark:text-stone-300">
                          Versioni dichiarate nel progetto: <strong>{dashboard.workspace_versions.join(", ")}</strong>
                        </p>
                      )}
                      {dashboard.linked_assets.length === 0 ? (
                        <p className="mt-2 text-xs text-stone-700 dark:text-stone-300">Nessun asset collegato a questa tecnologia nell&apos;inventario.</p>
                      ) : (
                        <ul className="mt-2 space-y-1 text-sm">
                          {dashboard.linked_assets.map((a) => (
                            <li key={a.id} className="flex items-center justify-between gap-2">
                              <button type="button" onClick={() => onOpen(a.id)} className="text-left font-medium text-teal-800 underline hover:text-teal-900 dark:text-teal-300">
                                {a.title}
                              </button>
                              <span className="text-xs text-stone-700 dark:text-stone-300">{a.detail}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className="rounded border border-stone-200 p-3 dark:border-stone-800">
                      <h4 className="text-xs font-semibold uppercase tracking-wide text-stone-700 dark:text-stone-300">
                        Architetture collegate ({dashboard.linked_architectures.length})
                      </h4>
                      {dashboard.linked_architectures.length === 0 ? (
                        <p className="mt-2 text-xs text-stone-700 dark:text-stone-300">Nessuna vista architetturale usa ancora questa tecnologia.</p>
                      ) : (
                        <ul className="mt-2 space-y-1 text-sm">
                          {dashboard.linked_architectures.map((a) => (
                            <li key={a.id} className="flex items-center justify-between gap-2">
                              <button type="button" onClick={() => onOpen(a.id)} className="text-left font-medium text-teal-800 underline hover:text-teal-900 dark:text-teal-300">
                                {a.title}
                              </button>
                              <span className="text-xs text-stone-700 dark:text-stone-300">{a.detail}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className="rounded border border-stone-200 p-3 dark:border-stone-800">
                      <h4 className="text-xs font-semibold uppercase tracking-wide text-stone-700 dark:text-stone-300">
                        Backup, Restore e Rischi ({dashboard.linked_backups.length} backup · {dashboard.linked_risks.length} rischi)
                      </h4>
                      {dashboard.linked_backups.length === 0 && dashboard.linked_risks.length === 0 ? (
                        <p className="mt-2 text-xs text-stone-700 dark:text-stone-300">Nessuna strategia di backup o rischio collegato agli asset di questa tecnologia.</p>
                      ) : (
                        <ul className="mt-2 space-y-1 text-xs">
                          {dashboard.linked_backups.map((b) => (
                            <li key={b.id} className="flex items-center justify-between gap-2">
                              <button type="button" onClick={() => onOpen(b.id)} className="font-medium text-teal-800 underline dark:text-teal-300">
                                {b.title}
                              </button>
                              <span className="text-stone-700 dark:text-stone-300">
                                {b.status}{b.last_test ? ` (${b.last_test})` : ""}
                              </span>
                            </li>
                          ))}
                          {dashboard.linked_risks.map((r) => (
                            <li key={r.id} className="flex items-center justify-between gap-2">
                              <button type="button" onClick={() => onOpen(r.id)} className="font-medium text-amber-900 underline dark:text-amber-300">
                                {r.title}
                              </button>
                              <span className="text-stone-700 dark:text-stone-300">rischio: {r.detail}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className="rounded border border-stone-200 p-3 dark:border-stone-800">
                      <h4 className="text-xs font-semibold uppercase tracking-wide text-stone-700 dark:text-stone-300">
                        Runbook workspace ({dashboard.linked_runbooks.length}) · SLO ({dashboard.linked_slos.length}) · Personalizzazioni ({dashboard.customized_docs.length})
                      </h4>
                      {dashboard.linked_runbooks.length === 0 && dashboard.linked_slos.length === 0 && dashboard.customized_docs.length === 0 ? (
                        <p className="mt-2 text-xs text-stone-700 dark:text-stone-300">Nessun runbook adottato, SLO o termine personalizzato per questa tecnologia.</p>
                      ) : (
                        <ul className="mt-2 space-y-1 text-xs">
                          {dashboard.linked_runbooks.map((r) => (
                            <li key={r.id} className="flex items-center justify-between gap-2">
                              <button type="button" onClick={() => onOpen(r.id)} className="font-medium text-teal-800 underline dark:text-teal-300">
                                {r.title}
                              </button>
                              <span className="text-stone-700 dark:text-stone-300">{r.detail}</span>
                            </li>
                          ))}
                          {dashboard.linked_slos.map((s) => (
                            <li key={s.id} className="flex items-center justify-between gap-2">
                              <button type="button" onClick={() => onOpen(s.id)} className="font-medium text-teal-800 underline dark:text-teal-300">
                                {s.title}
                              </button>
                              <span className="text-stone-700 dark:text-stone-300">SLO {s.detail}</span>
                            </li>
                          ))}
                          {dashboard.customized_docs.map((c) => (
                            <li key={c.id} className="flex items-center justify-between gap-2">
                              <button type="button" onClick={() => onOpen(c.id)} className="font-medium text-teal-800 underline dark:text-teal-300">
                                {c.title}
                              </button>
                              <span className="text-stone-700 dark:text-stone-300">override: {c.detail}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                </section>

                {/* Versions, Dependencies & Official Docs */}
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <section className="rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
                    <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100">Versioni supportate e dipendenze</h3>
                    {dashboard.detail.supported_versions.length === 0 ? (
                      <p className="mt-2 text-xs text-stone-700 dark:text-stone-300">
                        Nessuna tabella versioni dichiarata nel manifest (nessun valore inventato). Verificare sempre sulla documentazione ufficiale.
                      </p>
                    ) : (
                      <ul className="mt-2 space-y-2 text-xs text-stone-800 dark:text-stone-200">
                        {dashboard.detail.supported_versions.map((sv, i) => (
                          <li key={i} className="rounded border border-stone-200 p-2 dark:border-stone-800">
                            <div className="font-semibold">{sv.version} {sv.verifiedAt ? `· verificato ${sv.verifiedAt}` : ""}</div>
                            {sv.note && <p className="mt-0.5 text-stone-700 dark:text-stone-300">{sv.note}</p>}
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="mt-3">
                      <div className="text-xs font-semibold text-stone-800 dark:text-stone-200">Dipendenze richieste</div>
                      {dashboard.dependencies.length === 0 ? (
                        <p className="mt-1 text-xs text-stone-700 dark:text-stone-300">Nessuna dipendenza obbligatoria.</p>
                      ) : (
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {dashboard.dependencies.map((d) => (
                            <button
                              key={d.id}
                              type="button"
                              onClick={() => onSelect(d.id)}
                              className={`rounded px-2 py-0.5 text-xs font-medium ${
                                d.active
                                  ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
                                  : "bg-amber-100 text-amber-950 dark:bg-amber-950 dark:text-amber-200"
                              }`}
                            >
                              {d.id} ({d.active ? "attivo" : d.installed ? "inattivo" : "mancante"})
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </section>

                  <section className="rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
                    <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100">Documentazione ufficiale e accesso rapido</h3>
                    <ul className="mt-2 space-y-1.5 text-xs">
                      {dashboard.detail.documentation.homepage && (
                        <li>
                          <ExternalLink href={dashboard.detail.documentation.homepage} className="inline-flex items-center gap-1 font-medium text-teal-800 underline dark:text-teal-300">
                            Homepage ufficiale <ExternalIcon aria-hidden size={12} />
                          </ExternalLink>
                        </li>
                      )}
                      {dashboard.detail.documentation.official && (
                        <li>
                          <ExternalLink href={dashboard.detail.documentation.official} className="inline-flex items-center gap-1 font-medium text-teal-800 underline dark:text-teal-300">
                            Documentazione principale <ExternalIcon aria-hidden size={12} />
                          </ExternalLink>
                        </li>
                      )}
                      {(dashboard.detail.documentation.sections ?? []).map((s) => (
                        <li key={s.url}>
                          <ExternalLink href={s.url} className="inline-flex items-center gap-1 text-teal-800 underline dark:text-teal-300">
                            {s.title} <ExternalIcon aria-hidden size={12} />
                          </ExternalLink>
                        </li>
                      ))}
                    </ul>
                    {summary.active && (
                      <div className="mt-4 flex flex-wrap gap-2 border-t border-stone-200 pt-3 dark:border-stone-800">
                        {summary.counts.components > 0 && (
                          <button type="button" className={btnSecondary} onClick={() => onNavigateArea("architecture")}>Apri Architecture Studio</button>
                        )}
                        {summary.counts.commands > 0 && (
                          <button type="button" className={btnSecondary} onClick={() => onNavigateArea("commands")}>Apri Command Studio</button>
                        )}
                        {summary.counts.lessons > 0 && (
                          <button type="button" className={btnSecondary} onClick={() => onNavigateArea("academy", dashboard.detail.lessons[0]?.id ?? null)}>Apri Academy</button>
                        )}
                        {summary.counts.runbooks > 0 && (
                          <button type="button" className={btnSecondary} onClick={() => onNavigateArea("runbook", dashboard.detail.runbooks[0]?.id ?? null)}>Apri Runbook Studio</button>
                        )}
                        {summary.counts.templates > 0 && (
                          <button type="button" className={btnSecondary} onClick={() => onNavigateArea("infrastructure")}>Apri Infrastructure Studio</button>
                        )}
                      </div>
                    )}
                  </section>
                </div>
              </div>
            ) : (
              /* Tab 2: Contents, Capabilities, SHA-256 Integrity & Rollback */
              <div className="mx-auto max-w-5xl space-y-5">
                <section className="rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
                  <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100">Integrità, versioni e capability dichiarate</h3>
                  <dl className="mt-2 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2 lg:grid-cols-3">
                    <div><dt className="text-stone-700 dark:text-stone-300">Versione pack / contenuti</dt><dd className="font-mono font-semibold text-stone-900 dark:text-stone-100">{summary.pack_version} / {summary.content_version}</dd></div>
                    <div><dt className="text-stone-700 dark:text-stone-300">Schema / Stratum minimo</dt><dd className="font-mono font-semibold text-stone-900 dark:text-stone-100">v{summary.schema_version} / ≥ {summary.min_stratum_version}</dd></div>
                    <div><dt className="text-stone-700 dark:text-stone-300">File / Dimensione</dt><dd className="font-mono font-semibold text-stone-900 dark:text-stone-100">{summary.file_count} file · {(summary.total_bytes / 1024).toFixed(1)} KiB</dd></div>
                    <div className="sm:col-span-2 lg:col-span-3">
                      <dt className="text-stone-700 dark:text-stone-300">Integrità SHA-256</dt>
                      <dd className="break-all font-mono text-stone-900 dark:text-stone-100">{summary.content_hash}</dd>
                      <dd className="text-xs text-stone-700 dark:text-stone-300">{summary.source === "bundled" ? "Pack integrato nell'app." : summary.checksum_verified ? "Checksum del pacchetto verificato all'importazione: rileva alterazioni, non garantisce chi lo ha creato." : "Nessun checksum verificato: il pack proviene da una cartella o da un archivio senza checksum."}</dd>
                    </div>
                  </dl>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {CAPABILITY_ITEMS.map(({ key, label }) => {
                      const on = summary.capabilities[key];
                      return (
                        <span
                          key={key}
                          className={`rounded px-2 py-0.5 text-xs font-medium ${
                            on
                              ? "bg-teal-100 text-teal-950 dark:bg-teal-950 dark:text-teal-200"
                              : "bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-300"
                          }`}
                        >
                          {on ? "✓" : "—"} {label}
                        </span>
                      );
                    })}
                  </div>
                </section>

                {/* Preview lists of every content type */}
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {(
                    [
                      ["Componenti palette", dashboard.detail.components, false],
                      ["Comandi Command Studio", dashboard.detail.commands, false],
                      ["Lezioni Academy", dashboard.detail.lessons, summary.active],
                      ["Termini Glossario", dashboard.detail.terms, summary.active],
                      ["Runbook e incidenti", dashboard.detail.runbooks, summary.active],
                      ["Template infrastruttura", dashboard.detail.templates, false],
                      ["Laboratori Engineering Lab", dashboard.detail.labs, false],
                    ] as [string, typeof dashboard.detail.components, boolean][]
                  )
                    .filter(([, items]) => items.length > 0)
                    .map(([heading, items, clickable]) => (
                      <section key={heading} className="rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
                        <h4 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                          {heading} ({items.length})
                        </h4>
                        <ul className="mt-2 max-h-60 space-y-1 overflow-y-auto text-xs">
                          {items.map((it) => (
                            <li key={it.id} className="flex items-center justify-between gap-2 border-b border-stone-100 py-1 last:border-0 dark:border-stone-800">
                              {clickable ? (
                                <button type="button" onClick={() => onOpen(it.id)} className="text-left font-medium text-teal-800 underline dark:text-teal-300">
                                  {it.title}
                                </button>
                              ) : (
                                <span className="font-medium text-stone-900 dark:text-stone-100">{it.title}</span>
                              )}
                              <span className="shrink-0 font-mono text-[11px] text-stone-700 dark:text-stone-300">{it.id}</span>
                            </li>
                          ))}
                        </ul>
                      </section>
                    ))}
                </div>

                {/* Rollback history */}
                <section className="rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
                  <h3 className="flex items-center gap-1.5 text-sm font-semibold text-stone-900 dark:text-stone-100">
                    <History aria-hidden size={15} />
                    Cronologia versioni locali e rollback ({dashboard.detail.history.length})
                  </h3>
                  {dashboard.detail.history.length === 0 ? (
                    <p className="mt-2 text-xs text-stone-700 dark:text-stone-300">
                      Nessuno snapshot precedente salvato per questo pack. Gli snapshot vengono creati automaticamente a ogni aggiornamento o sovrascrittura locale.
                    </p>
                  ) : (
                    <ul className="mt-2 space-y-2 text-xs">
                      {dashboard.detail.history.map((snap) => (
                        <li key={snap.snapshot_id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-stone-200 p-2.5 dark:border-stone-800">
                          <div>
                            <div className="font-semibold text-stone-900 dark:text-stone-100">v{snap.pack_version} · {snap.saved_at}</div>
                            <div className="font-mono text-[11px] text-stone-700 dark:text-stone-300">SHA-256: {snap.content_hash.slice(0, 16)}…</div>
                          </div>
                          <button
                            type="button"
                            className={btnSecondary}
                            disabled={busy}
                            onClick={() => void handleRollback(summary.id, snap.snapshot_id)}
                          >
                            <RotateCcw aria-hidden size={14} />
                            Ripristina versione
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
