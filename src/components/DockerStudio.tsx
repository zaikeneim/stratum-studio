import { listen } from "@tauri-apps/api/event";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Box,
  CheckCircle2,
  Container,
  Copy,
  FileCode2,
  FolderOpen,
  Hammer,
  Layers,
  Link2,
  Play,
  Plus,
  RefreshCw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Square,
  Trash2,
  Upload,
} from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { api, errorText } from "../api";
import {
  ALL_DOCKER_FILES,
  createEmptyStage,
  formatBytes,
  fullImageRef,
  moveStage,
  STAGE_ROLE_LABEL,
  type BuildPreflight,
  type BuildResult,
  type DockerBuildSpec,
  type DockerLintFinding,
  type DockerTemplate,
  type GeneratedFile,
  type ImageInspection,
  type KindLoadResult,
  type PushCommandPreview,
  type SavedDesignSummary,
  type ScannerOutcome,
  type SmokeTestResult,
} from "../lib/docker";
import type { HelmReleaseSpec } from "../lib/helmStudio";
import { splitImageRef } from "../lib/helmStudio";
import type { Status, Summary } from "../types";
import { ExternalLink } from "./ExternalLink";
import { EmptyState, LoadingState } from "./Ui";

const CodeEditor = lazy(() => import("./CodeEditor"));

type DockerTab = "wizard" | "editor" | "build" | "integrate";

interface Props {
  onStatus: (s: Status) => void;
  onOpenDoc: (id: string) => void;
  onNavigateHelm: (releaseId?: string | null) => void;
  onNavigateRunbook: (id?: string | null) => void;
  refresh: Status;
}

const inputCls =
  "w-full rounded border border-stone-300 bg-white px-2.5 py-1.5 text-sm text-stone-900 placeholder:text-stone-500 focus:border-teal-700 focus:outline-none dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100 dark:placeholder:text-stone-400";
const btnSecondary =
  "inline-flex items-center gap-1.5 rounded border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium text-stone-900 hover:border-teal-700 disabled:opacity-40 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100 dark:hover:border-teal-400";
const btnPrimary =
  "inline-flex items-center gap-1.5 rounded bg-teal-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-40";

interface ArchNodeOption {
  id: string;
  name: string;
  component?: string;
}

export function DockerStudio({ onStatus, onOpenDoc, onNavigateHelm, onNavigateRunbook, refresh }: Props) {
  const [templates, setTemplates] = useState<DockerTemplate[]>([]);
  const [designs, setDesigns] = useState<SavedDesignSummary[]>([]);
  const [spec, setSpec] = useState<DockerBuildSpec | null>(null);
  const [files, setFiles] = useState<GeneratedFile[]>([]);
  const [activeFile, setActiveFile] = useState<string>("Dockerfile");
  const [findings, setFindings] = useState<DockerLintFinding[]>([]);
  const [tab, setTab] = useState<DockerTab>("wizard");

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [building, setBuilding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Build, analysis & smoke test state
  const [preflight, setPreflight] = useState<BuildPreflight | null>(null);
  const [allowExternal, setAllowExternal] = useState(false);
  const [buildLogs, setBuildLogs] = useState<string[]>([]);
  const [buildResult, setBuildResult] = useState<BuildResult | null>(null);
  const [inspection, setInspection] = useState<ImageInspection | null>(null);
  const [scanners, setScanners] = useState<ScannerOutcome[]>([]);
  const [sbomFormat, setSbomFormat] = useState<"cyclonedx-json" | "spdx-json">("cyclonedx-json");

  // Smoke test options
  const [smokePort, setSmokePort] = useState<string>("3000");
  const [smokeHealthPath, setSmokeHealthPath] = useState<string>("/health/ready");
  const [smokeMemMb, setSmokeMemMb] = useState<number>(256);
  const [smokeCpus, setSmokeCpus] = useState<number>(0.5);
  const [smokeReadOnly, setSmokeReadOnly] = useState<boolean>(true);
  const [smokeResult, setSmokeResult] = useState<SmokeTestResult | null>(null);

  // Architecture / Helm / Kind integration
  const [architectures, setArchitectures] = useState<Summary[]>([]);
  const [selectedArchId, setSelectedArchId] = useState<string>("");
  const [archNodes, setArchNodes] = useState<ArchNodeOption[]>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string>("");
  const [helmReleases, setHelmReleases] = useState<HelmReleaseSpec[]>([]);
  const [selectedReleaseId, setSelectedReleaseId] = useState<string>("");
  const [pushPreview, setPushPreview] = useState<PushCommandPreview | null>(null);
  const [kindResult, setKindResult] = useState<KindLoadResult | null>(null);

  const loadInitial = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [tmpls, saved, archs, rels] = await Promise.all([
        api.dockerTemplates(),
        api.dockerDesignsList(),
        api.docList("architecture"),
        api.helmStudioReleasesList(),
      ]);
      setTemplates(tmpls);
      setDesigns(saved);
      setArchitectures(archs);
      setHelmReleases(rels);
      if (archs.length > 0 && !selectedArchId) {
        setSelectedArchId(archs[0].id);
      }
      if (rels.length > 0 && !selectedReleaseId) {
        setSelectedReleaseId(rels[0].id);
      }
      if (saved.length > 0) {
        const detail = await api.dockerDesignLoad(saved[0].id);
        setSpec(detail.spec);
        setFiles(detail.files);
        setFindings(detail.findings);
        setActiveFile(detail.files[0]?.path ?? "Dockerfile");
      } else if (tmpls.length > 0) {
        const initial = structuredClone(tmpls[0].spec);
        setSpec(initial);
        const gen = await api.dockerGenerateFiles(initial);
        setFiles(gen);
        setActiveFile(gen[0]?.path ?? "Dockerfile");
        const df = gen.find((f) => f.path === "Dockerfile")?.content ?? "";
        const comp = gen.find((f) => f.path === "compose.yaml")?.content ?? null;
        setFindings(await api.dockerLint(df, gen.some((f) => f.path === ".dockerignore"), comp));
      }
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  }, [selectedArchId, selectedReleaseId]);

  useEffect(() => {
    void loadInitial();
  }, [loadInitial, refresh]);

  // Stream build logs from Rust `docker-log` event
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    void listen<string>("docker-log", (ev) => {
      setBuildLogs((prev) => (prev.length < 2000 ? [...prev, ev.payload] : prev));
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, []);

  // Load nodes when architecture selection changes
  useEffect(() => {
    if (!selectedArchId) {
      setArchNodes([]);
      setSelectedNodeId("");
      return;
    }
    void api.docGet(selectedArchId).then((doc) => {
      const rawNodes = Array.isArray(doc.meta.nodes) ? (doc.meta.nodes as { id: string; name: string; component?: string }[]) : [];
      const opts = rawNodes.filter((n) => !!n.component);
      setArchNodes(opts);
      setSelectedNodeId((prev) => (opts.some((o) => o.id === prev) ? prev : opts[0]?.id ?? ""));
    }).catch(() => {
      setArchNodes([]);
      setSelectedNodeId("");
    });
  }, [selectedArchId]);

  const currentImageRef = useMemo(() => (spec ? fullImageRef(spec) : ""), [spec]);

  useEffect(() => {
    if (!spec) return;
    if (spec.expose_ports.length > 0) {
      setSmokePort(String(spec.expose_ports[0]));
    }
    void api.dockerPushPreview(fullImageRef(spec)).then(setPushPreview).catch(() => setPushPreview(null));
  }, [spec]);

  const applyTemplate = async (tmpl: DockerTemplate) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const next = structuredClone(tmpl.spec);
      setSpec(next);
      const gen = await api.dockerGenerateFiles(next);
      setFiles(gen);
      setActiveFile(gen[0]?.path ?? "Dockerfile");
      const df = gen.find((f) => f.path === "Dockerfile")?.content ?? "";
      const comp = gen.find((f) => f.path === "compose.yaml")?.content ?? null;
      setFindings(await api.dockerLint(df, gen.some((f) => f.path === ".dockerignore"), comp));
      setPreflight(null);
      setBuildResult(null);
      setNotice(`Template "${tmpl.title}" (v${tmpl.version}) caricato. Modifica gli stage o passa all'editor.`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const regenerateFromSpec = async (nextSpec: DockerBuildSpec) => {
    setBusy(true);
    setError(null);
    try {
      const gen = await api.dockerGenerateFiles(nextSpec);
      setFiles(gen);
      if (!gen.some((f) => f.path === activeFile)) {
        setActiveFile(gen[0]?.path ?? "Dockerfile");
      }
      const df = gen.find((f) => f.path === "Dockerfile")?.content ?? "";
      const comp = gen.find((f) => f.path === "compose.yaml")?.content ?? null;
      setFindings(await api.dockerLint(df, gen.some((f) => f.path === ".dockerignore"), comp));
      setNotice("File rigenerati dal Wizard e verificati dal linter.");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const runLint = async (nextFiles: GeneratedFile[]) => {
    const df = nextFiles.find((f) => f.path === "Dockerfile")?.content ?? "";
    const hasIgnore = nextFiles.some((f) => f.path === ".dockerignore");
    const comp = nextFiles.find((f) => f.path === "compose.yaml")?.content ?? null;
    try {
      setFindings(await api.dockerLint(df, hasIgnore, comp));
    } catch {
      /* ignore */
    }
  };

  const handleSaveDesign = async () => {
    if (!spec) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await api.dockerDesignSave(spec, files);
      setSpec(saved.spec);
      setFiles(saved.files);
      setFindings(saved.findings);
      setDesigns(await api.dockerDesignsList());
      setNotice(`Design immagine "${saved.spec.name}" salvato in containers/${saved.spec.id}/ (${saved.files.length} file).`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const handleLoadSaved = async (id: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const detail = await api.dockerDesignLoad(id);
      setSpec(detail.spec);
      setFiles(detail.files);
      setFindings(detail.findings);
      setActiveFile(detail.files[0]?.path ?? "Dockerfile");
      setPreflight(null);
      setBuildResult(null);
      setInspection(null);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const pickContextFolder = async () => {
    if (!spec) return;
    const chosen = await openDialog({ title: "Seleziona directory build context Docker", directory: true, multiple: false });
    if (typeof chosen === "string" && chosen) {
      setSpec({ ...spec, build_context: chosen });
      setAllowExternal(false);
      setPreflight(null);
    }
  };

  const handlePreflight = async () => {
    if (!spec) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const df = files.find((f) => f.path === "Dockerfile")?.content ?? "";
      const ign = files.find((f) => f.path === ".dockerignore")?.content ?? null;
      const pf = await api.dockerPreflight(spec, df, ign);
      setPreflight(pf);
      setFindings(pf.dockerfile_findings);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const handleBuild = async () => {
    if (!spec) return;
    setBuilding(true);
    setError(null);
    setNotice(null);
    setBuildLogs([]);
    setBuildResult(null);
    try {
      const df = files.find((f) => f.path === "Dockerfile")?.content ?? "";
      const ign = files.find((f) => f.path === ".dockerignore")?.content ?? null;
      const res = await api.dockerBuild(spec, df, ign, allowExternal, 300);
      setBuildResult(res);
      if (res.inspection) setInspection(res.inspection);
      if (res.success) {
        setNotice(`Immagine "${res.image_ref}" costruita localmente in ${(res.duration_ms / 1000).toFixed(1)}s.`);
      } else {
        setError(res.error ?? "Build fallita.");
      }
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBuilding(false);
    }
  };

  const handleInspect = async () => {
    if (!currentImageRef) return;
    setBusy(true);
    setError(null);
    try {
      setInspection(await api.dockerInspect(currentImageRef));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const handleScan = async () => {
    if (!currentImageRef) return;
    setBusy(true);
    setError(null);
    try {
      setScanners(await api.dockerScan(currentImageRef, sbomFormat));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const handleSmokeTest = async () => {
    if (!currentImageRef) return;
    setBusy(true);
    setError(null);
    setSmokeResult(null);
    try {
      const parsedPort = parseInt(smokePort, 10);
      const res = await api.dockerSmokeTest({
        image_ref: currentImageRef,
        container_port: Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : null,
        host_port: null,
        health_path: smokeHealthPath.trim() || null,
        env: [],
        startup_timeout_secs: 15,
        memory_mb: smokeMemMb,
        cpus: smokeCpus,
        read_only_fs: smokeReadOnly,
      });
      setSmokeResult(res);
      setNotice(
        res.passed
          ? `Smoke test sandbox superato per "${res.image_ref}" (${(res.duration_ms / 1000).toFixed(1)}s, cleanup eseguito).`
          : `Smoke test completato con verifiche fallite per "${res.image_ref}". Controlla i dettagli.`,
      );
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const handleAssociateArchitecture = async () => {
    if (!spec || !selectedArchId || !selectedNodeId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const today = new Date().toLocaleDateString("sv-SE");
      const [archId, nextStatus] = await api.dockerAssociateArchitecture(
        selectedArchId,
        selectedNodeId,
        currentImageRef,
        spec.id,
        today,
      );
      onStatus(nextStatus);
      setSpec({ ...spec, linked_architecture: archId, linked_node: selectedNodeId });
      setDesigns(await api.dockerDesignsList());
      setNotice(`Immagine "${currentImageRef}" associata al nodo "${selectedNodeId}" nell'architettura "${archId}".`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const handleSyncHelm = async () => {
    if (!spec || !selectedReleaseId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const parts = splitImageRef(currentImageRef);
      const updated = await api.helmStudioSyncImage(
        selectedReleaseId,
        parts.registry,
        parts.repository,
        parts.tag,
        parts.digest,
      );
      setHelmReleases(await api.helmStudioReleasesList());
      setNotice(`Immagine "${currentImageRef}" sincronizzata nei values della release Helm "${updated.spec.release_name}".`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const handleKindLoad = async () => {
    if (!currentImageRef) return;
    setBusy(true);
    setError(null);
    setKindResult(null);
    try {
      const res = await api.dockerKindLoad(currentImageRef);
      setKindResult(res);
      setNotice(`Immagine "${res.image_ref}" caricata nel cluster kind di laboratorio "${res.cluster}".`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  if (loading && !spec) {
    return <LoadingState label="Caricamento Docker Image Studio…" />;
  }

  const currentFileObj = files.find((f) => f.path === activeFile) ?? files[0] ?? null;
  const errCount = findings.filter((f) => f.severity === "error").length;
  const warnCount = findings.filter((f) => f.severity === "warning").length;

  return (
    <div className="flex h-full min-h-0 flex-col bg-stone-50 dark:bg-stone-950">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 bg-white px-5 py-3 dark:border-stone-800 dark:bg-stone-900">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-semibold text-stone-900 dark:text-stone-100">
            <Container aria-hidden size={20} className="text-teal-700 dark:text-teal-400" />
            Docker Image Studio
          </h1>
          <p className="text-xs text-stone-700 dark:text-stone-300">
            {spec ? (
              <>Immagine attiva: <code className="font-mono font-semibold">{currentImageRef}</code> · {spec.stages.length} stage · {errCount} errori, {warnCount} avvisi lint</>
            ) : (
              "Seleziona un template per progettare, validare e costruire immagini container."
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={btnSecondary} onClick={() => onNavigateRunbook("UNI-DOCKER-001")}>
            Troubleshooting Docker
          </button>
          <button type="button" className={btnPrimary} disabled={busy || !spec} onClick={() => void handleSaveDesign()}>
            <Save aria-hidden size={15} />
            Salva nel workspace
          </button>
        </div>
      </header>

      {/* Alerts */}
      {error && (
        <div role="alert" className="border-b border-red-200 bg-red-50 px-5 py-2 text-sm text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
          <div className="flex items-center justify-between gap-2">
            <span>{error}</span>
            <button type="button" onClick={() => setError(null)} className="text-xs font-semibold underline">Chiudi</button>
          </div>
        </div>
      )}
      {notice && (
        <div role="status" className="border-b border-emerald-200 bg-emerald-50 px-5 py-2 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
          <div className="flex items-center justify-between gap-2">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice(null)} className="text-xs font-semibold underline">Chiudi</button>
          </div>
        </div>
      )}

      {/* Split Layout */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Rail: Saved Designs & Templates */}
        <aside aria-label="Immagini salvate e template Dockerfile" className="flex w-72 shrink-0 flex-col border-r border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-900">
          <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-stone-200 dark:divide-stone-800">
            <section className="p-3">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-stone-700 dark:text-stone-300">
                Design nel workspace ({designs.length})
              </h2>
              {designs.length === 0 ? (
                <p className="mt-1.5 text-xs text-stone-700 dark:text-stone-300">
                  Nessuna immagine salvata in <code className="font-mono">containers/</code>. Scegli un template sotto e salva.
                </p>
              ) : (
                <ul className="mt-2 space-y-1">
                  {designs.map((d) => (
                    <li key={d.id}>
                      <button
                        type="button"
                        onClick={() => void handleLoadSaved(d.id)}
                        className={`w-full rounded border px-2.5 py-2 text-left text-xs ${
                          spec?.id === d.id
                            ? "border-teal-700 bg-teal-50 text-stone-900 dark:border-teal-400 dark:bg-teal-950/50 dark:text-stone-100"
                            : "border-stone-200 hover:bg-stone-100 dark:border-stone-800 dark:hover:bg-stone-800/60"
                        }`}
                      >
                        <div className="font-semibold text-stone-900 dark:text-stone-100">{d.name}</div>
                        <div className="truncate font-mono text-[11px] text-stone-700 dark:text-stone-300">{d.image_ref}</div>
                        {d.linked_architecture && (
                          <div className="mt-0.5 text-[11px] text-teal-800 dark:text-teal-300">
                            Collegata: {d.linked_architecture} / {d.linked_node}
                          </div>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="p-3">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-stone-700 dark:text-stone-300">
                Template versionati ({templates.length})
              </h2>
              <div className="mt-2 space-y-1.5">
                {templates.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => void applyTemplate(t)}
                    className={`w-full rounded border p-2 text-left text-xs ${
                      spec?.template_id === t.id
                        ? "border-teal-700 bg-teal-50 dark:border-teal-400 dark:bg-teal-950/40"
                        : "border-stone-200 hover:bg-stone-100 dark:border-stone-800 dark:hover:bg-stone-800/60"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-semibold text-stone-900 dark:text-stone-100">{t.title}</span>
                      <span className="rounded bg-stone-100 px-1 py-0.5 text-[10px] font-medium text-stone-800 dark:bg-stone-800 dark:text-stone-200">
                        {t.ecosystem}
                      </span>
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-[11px] text-stone-700 dark:text-stone-300">{t.description}</p>
                  </button>
                ))}
              </div>
            </section>
          </div>
        </aside>

        {/* Main Content Area */}
        <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {/* Tabs */}
          <div role="tablist" className="flex items-center gap-1 border-b border-stone-200 bg-white px-5 pt-2 dark:border-stone-800 dark:bg-stone-900">
            {(
              [
                ["wizard", "Wizard & Stage Designer"],
                ["editor", `Editor & Lint (${files.length})`],
                ["build", "Build, Analisi & Smoke Test"],
                ["integrate", "Kubernetes, Helm & Kind"],
              ] as [DockerTab, string][]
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
            {!spec ? (
              <EmptyState title="Nessuna immagine selezionata" description="Scegli un template nella barra laterale per iniziare." />
            ) : tab === "wizard" ? (
              <div className="mx-auto max-w-5xl space-y-5">
                {spec.distroless_tradeoff && (
                  <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
                    <strong>Trade-off immagine minimale / distroless:</strong> {spec.distroless_tradeoff}
                  </div>
                )}

                {/* Identity, Registry & Build Context */}
                <section className="rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">1. Identità, registry e build context</h2>
                    <button type="button" className={btnSecondary} disabled={busy} onClick={() => void regenerateFromSpec(spec)}>
                      <RefreshCw aria-hidden size={14} /> Rigenera file dal Wizard
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label htmlFor="dk-id" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">ID design (cartella)</label>
                      <input id="dk-id" value={spec.id} onChange={(e) => setSpec({ ...spec, id: e.target.value.toLowerCase() })} className={inputCls} />
                    </div>
                    <div>
                      <label htmlFor="dk-name" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">Nome immagine</label>
                      <input id="dk-name" value={spec.name} onChange={(e) => setSpec({ ...spec, name: e.target.value })} className={inputCls} />
                    </div>
                    <div>
                      <label htmlFor="dk-platform" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">Platform target</label>
                      <input id="dk-platform" value={spec.platform ?? ""} onChange={(e) => setSpec({ ...spec, platform: e.target.value || null })} placeholder="linux/amd64" className={inputCls} />
                    </div>
                    <div>
                      <label htmlFor="dk-registry" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">Registry</label>
                      <input id="dk-registry" value={spec.registry} onChange={(e) => setSpec({ ...spec, registry: e.target.value })} placeholder="localhost:5000 o ghcr.io/org" className={inputCls} />
                    </div>
                    <div>
                      <label htmlFor="dk-repo" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">Repository</label>
                      <input id="dk-repo" value={spec.repository} onChange={(e) => setSpec({ ...spec, repository: e.target.value })} className={inputCls} />
                    </div>
                    <div>
                      <label htmlFor="dk-tag" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">Tag (versionato, mai latest)</label>
                      <input id="dk-tag" value={spec.tag} onChange={(e) => setSpec({ ...spec, tag: e.target.value })} className={inputCls} />
                    </div>
                    <div className="sm:col-span-2">
                      <label htmlFor="dk-context" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">Build context (relativo al workspace o cartella locale)</label>
                      <div className="flex gap-2">
                        <input id="dk-context" value={spec.build_context} onChange={(e) => setSpec({ ...spec, build_context: e.target.value })} className={inputCls} />
                        <button type="button" className={btnSecondary} onClick={() => void pickContextFolder()}>
                          <FolderOpen aria-hidden size={14} /> Sfoglia
                        </button>
                      </div>
                    </div>
                    <div>
                      <label htmlFor="dk-target" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">Build target stage</label>
                      <input id="dk-target" value={spec.build_target ?? ""} onChange={(e) => setSpec({ ...spec, build_target: e.target.value || null })} placeholder="runtime" className={inputCls} />
                    </div>
                  </div>
                </section>

                {/* Visual Build Stage Designer (§14.4) */}
                <section className="rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h2 className="flex items-center gap-2 text-base font-semibold text-stone-900 dark:text-stone-100">
                      <Layers aria-hidden size={16} className="text-teal-700 dark:text-teal-400" />
                      2. Visual Build Stage Designer ({spec.stages.length} stage)
                    </h2>
                    <button
                      type="button"
                      className={btnSecondary}
                      onClick={() => setSpec({ ...spec, stages: [...spec.stages, createEmptyStage(spec.stages.length)] })}
                    >
                      <Plus aria-hidden size={14} /> Aggiungi stage
                    </button>
                  </div>

                  {/* Visual Flow Strip */}
                  <div className="mb-4 flex flex-wrap items-center gap-2 rounded bg-stone-100 p-2.5 text-xs dark:bg-stone-950">
                    {spec.stages.map((st, idx) => (
                      <div key={`flow-${idx}`} className="flex items-center gap-2">
                        <span className="rounded border border-teal-700 bg-white px-2.5 py-1 font-medium text-stone-900 dark:border-teal-400 dark:bg-stone-900 dark:text-stone-100">
                          {STAGE_ROLE_LABEL[st.role] ?? st.role}: <code className="font-mono">{st.name}</code> ({st.base_image})
                        </span>
                        {idx < spec.stages.length - 1 && <span aria-hidden className="font-bold text-stone-600 dark:text-stone-400">→</span>}
                      </div>
                    ))}
                  </div>

                  <div className="space-y-3">
                    {spec.stages.map((st, idx) => (
                      <div key={`st-${idx}`} className="rounded-lg border border-stone-200 p-3 dark:border-stone-700">
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="rounded bg-teal-100 px-2 py-0.5 text-xs font-semibold text-teal-900 dark:bg-teal-950 dark:text-teal-200">
                              Stage {idx + 1} · {STAGE_ROLE_LABEL[st.role] ?? st.role}
                            </span>
                            <code className="font-mono text-xs text-stone-800 dark:text-stone-200">{st.name}</code>
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              aria-label={`Sposta su stage ${st.name}`}
                              disabled={idx === 0}
                              className={btnSecondary}
                              onClick={() => setSpec({ ...spec, stages: moveStage(spec.stages, idx, -1) })}
                            >
                              <ArrowUp aria-hidden size={13} />
                            </button>
                            <button
                              type="button"
                              aria-label={`Sposta giù stage ${st.name}`}
                              disabled={idx === spec.stages.length - 1}
                              className={btnSecondary}
                              onClick={() => setSpec({ ...spec, stages: moveStage(spec.stages, idx, 1) })}
                            >
                              <ArrowDown aria-hidden size={13} />
                            </button>
                            <button
                              type="button"
                              aria-label={`Rimuovi stage ${st.name}`}
                              disabled={spec.stages.length <= 1}
                              className={btnSecondary}
                              onClick={() => setSpec({ ...spec, stages: spec.stages.filter((_, i) => i !== idx) })}
                            >
                              <Trash2 aria-hidden size={13} />
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                          <div>
                            <label className="mb-0.5 block text-[11px] font-medium text-stone-700 dark:text-stone-300">Nome stage</label>
                            <input
                              aria-label={`Nome stage ${idx + 1}`}
                              value={st.name}
                              onChange={(e) => setSpec({ ...spec, stages: spec.stages.map((s, i) => (i === idx ? { ...s, name: e.target.value } : s)) })}
                              className={inputCls}
                            />
                          </div>
                          <div>
                            <label className="mb-0.5 block text-[11px] font-medium text-stone-700 dark:text-stone-300">Ruolo</label>
                            <select
                              aria-label={`Ruolo stage ${idx + 1}`}
                              value={st.role}
                              onChange={(e) => setSpec({ ...spec, stages: spec.stages.map((s, i) => (i === idx ? { ...s, role: e.target.value } : s)) })}
                              className={inputCls}
                            >
                              <option value="dependencies">Dependencies</option>
                              <option value="build">Build</option>
                              <option value="tests">Tests</option>
                              <option value="runtime">Runtime</option>
                            </select>
                          </div>
                          <div>
                            <label className="mb-0.5 block text-[11px] font-medium text-stone-700 dark:text-stone-300">Base image</label>
                            <input
                              aria-label={`Base image stage ${idx + 1}`}
                              value={st.base_image}
                              onChange={(e) => setSpec({ ...spec, stages: spec.stages.map((s, i) => (i === idx ? { ...s, base_image: e.target.value } : s)) })}
                              className={inputCls}
                            />
                          </div>
                          <div>
                            <label className="mb-0.5 block text-[11px] font-medium text-stone-700 dark:text-stone-300">WORKDIR</label>
                            <input
                              aria-label={`WORKDIR stage ${idx + 1}`}
                              value={st.workdir}
                              onChange={(e) => setSpec({ ...spec, stages: spec.stages.map((s, i) => (i === idx ? { ...s, workdir: e.target.value } : s)) })}
                              className={inputCls}
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <label className="mb-0.5 block text-[11px] font-medium text-stone-700 dark:text-stone-300">Base image digest opzionale (sha256:…)</label>
                            <input
                              aria-label={`Digest stage ${idx + 1}`}
                              value={st.base_digest ?? ""}
                              onChange={(e) => setSpec({ ...spec, stages: spec.stages.map((s, i) => (i === idx ? { ...s, base_digest: e.target.value || null } : s)) })}
                              placeholder="sha256:..."
                              className={inputCls}
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <label className="mb-0.5 block text-[11px] font-medium text-stone-700 dark:text-stone-300">Comandi RUN (uno per riga)</label>
                            <textarea
                              aria-label={`RUN stage ${idx + 1}`}
                              rows={2}
                              value={st.run_commands.join("\n")}
                              onChange={(e) =>
                                setSpec({
                                  ...spec,
                                  stages: spec.stages.map((s, i) =>
                                    i === idx ? { ...s, run_commands: e.target.value.split("\n").map((l) => l.trim()).filter(Boolean) } : s,
                                  ),
                                })
                              }
                              className={inputCls}
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                {/* Runtime Security, Exec-Form Entrypoint & File Selection */}
                <section className="rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
                  <h2 className="mb-3 text-base font-semibold text-stone-900 dark:text-stone-100">3. Sicurezza runtime, entrypoint exec-form e file da generare</h2>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label htmlFor="dk-user" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">USER (non-root)</label>
                      <input id="dk-user" value={spec.user} onChange={(e) => setSpec({ ...spec, user: e.target.value })} className={inputCls} />
                    </div>
                    <div>
                      <label htmlFor="dk-ports" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">Porte EXPOSE (separate da virgola)</label>
                      <input
                        id="dk-ports"
                        value={spec.expose_ports.join(", ")}
                        onChange={(e) =>
                          setSpec({
                            ...spec,
                            expose_ports: e.target.value
                              .split(",")
                              .map((x) => parseInt(x.trim(), 10))
                              .filter((n) => Number.isFinite(n) && n > 0 && n <= 65535),
                          })
                        }
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label htmlFor="dk-ep" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">ENTRYPOINT (exec-form, separato da spazio)</label>
                      <input
                        id="dk-ep"
                        value={spec.entrypoint.join(" ")}
                        onChange={(e) => setSpec({ ...spec, entrypoint: e.target.value.split(/\s+/).filter(Boolean) })}
                        className={inputCls}
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <span className="mb-1.5 block text-xs font-medium text-stone-800 dark:text-stone-200">File selezionati da generare</span>
                      <div className="flex flex-wrap gap-3">
                        {ALL_DOCKER_FILES.map((fname) => {
                          const checked = spec.selected_files.includes(fname);
                          return (
                            <label key={fname} className="flex items-center gap-1.5 text-xs text-stone-800 dark:text-stone-200">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  const next = e.target.checked
                                    ? [...spec.selected_files, fname]
                                    : spec.selected_files.filter((x) => x !== fname);
                                  setSpec({ ...spec, selected_files: next });
                                }}
                              />
                              <code className="font-mono">{fname}</code>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 pt-3 dark:border-stone-800">
                    {templates.find((t) => t.id === spec.template_id)?.doc_url && (
                      <ExternalLink
                        href={templates.find((t) => t.id === spec.template_id)!.doc_url}
                        className="text-xs font-medium text-teal-800 underline dark:text-teal-300"
                      >
                        Documentazione ufficiale Docker per questo template
                      </ExternalLink>
                    )}
                    <button
                      type="button"
                      className={btnPrimary}
                      disabled={busy}
                      onClick={async () => {
                        await regenerateFromSpec(spec);
                        setTab("editor");
                      }}
                    >
                      <FileCode2 aria-hidden size={15} /> Genera e apri nell&apos;editor
                    </button>
                  </div>
                </section>
              </div>
            ) : tab === "editor" ? (
              <div className="flex h-full min-h-[520px] flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-1" role="tablist" aria-label="File Docker generati">
                    {files.map((f) => (
                      <button
                        key={f.path}
                        type="button"
                        onClick={() => setActiveFile(f.path)}
                        className={`rounded border px-2.5 py-1 font-mono text-xs font-medium ${
                          currentFileObj?.path === f.path
                            ? "border-teal-700 bg-teal-700 text-white"
                            : "border-stone-300 bg-white text-stone-800 hover:border-teal-700 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200"
                        }`}
                      >
                        {f.path}
                      </button>
                    ))}
                  </div>
                  <button type="button" className={btnSecondary} onClick={() => void runLint(files)}>
                    <ShieldCheck aria-hidden size={14} /> Riesegui lint
                  </button>
                </div>

                <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-3">
                  <div className="min-h-[380px] overflow-hidden rounded-lg border border-stone-200 bg-white lg:col-span-2 dark:border-stone-800 dark:bg-stone-900">
                    {currentFileObj && (
                      <Suspense fallback={<LoadingState label="Caricamento Monaco Editor…" />}>
                        <CodeEditor
                          path={`docker-studio/${spec.id}/${currentFileObj.path}`}
                          value={currentFileObj.content}
                          language={currentFileObj.language}
                          label={`Editor ${currentFileObj.path}`}
                          onChange={(val) => {
                            const next = files.map((f) => (f.path === currentFileObj.path ? { ...f, content: val } : f));
                            setFiles(next);
                            if (currentFileObj.path === "Dockerfile" || currentFileObj.path === "compose.yaml") {
                              void runLint(next);
                            }
                          }}
                        />
                      </Suspense>
                    )}
                  </div>

                  {/* Best-practice lint panel */}
                  <section className="flex min-h-0 flex-col rounded-lg border border-stone-200 bg-white p-3 dark:border-stone-800 dark:bg-stone-900">
                    <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                      Validazione best practice ({findings.length})
                    </h2>
                    <div className="mt-2 min-h-0 flex-1 space-y-2 overflow-y-auto text-xs">
                      {findings.length === 0 ? (
                        <div className="flex items-center gap-2 rounded border border-emerald-200 bg-emerald-50 p-2.5 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
                          <CheckCircle2 aria-hidden size={15} />
                          Nessun problema rilevato su Dockerfile e Compose.
                        </div>
                      ) : (
                        findings.map((f, i) => (
                          <div
                            key={`${f.rule}-${i}`}
                            className={`rounded border p-2.5 ${
                              f.severity === "error"
                                ? "border-red-300 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
                                : f.severity === "warning"
                                  ? "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200"
                                  : "border-stone-200 bg-stone-50 text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-200"
                            }`}
                          >
                            <div className="font-semibold">
                              [{f.severity.toUpperCase()}] riga {f.line} · <code className="font-mono">{f.rule}</code>
                            </div>
                            <p className="mt-0.5">{f.message}</p>
                            <p className="mt-1 opacity-90">{f.suggestion}</p>
                          </div>
                        ))
                      )}
                    </div>
                  </section>
                </div>
              </div>
            ) : tab === "build" ? (
              <div className="mx-auto max-w-5xl space-y-5">
                {/* Controlled Local Build (§14.6, Decision D-04) */}
                <section className="rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="flex items-center gap-2 text-base font-semibold text-stone-900 dark:text-stone-100">
                        <Hammer aria-hidden size={16} className="text-teal-700 dark:text-teal-400" />
                        Build locale controllata (Decisione D-04)
                      </h2>
                      <p className="text-xs text-stone-700 dark:text-stone-300">
                        Esegue solo tramite argomenti strutturati, con verifica preventiva del build context, log sanitizzati e audit in <code className="font-mono">audit/docker-YYYY-MM.jsonl</code>.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" className={btnSecondary} disabled={busy || building} onClick={() => void handlePreflight()}>
                        Verifica pre-flight
                      </button>
                      {building ? (
                        <button type="button" className={btnSecondary} onClick={() => void api.dockerBuildCancel()}>
                          <Square aria-hidden size={14} /> Annulla build
                        </button>
                      ) : (
                        <button
                          type="button"
                          className={btnPrimary}
                          disabled={busy || (preflight?.external_context && !allowExternal)}
                          onClick={() => void handleBuild()}
                        >
                          <Play aria-hidden size={14} /> Avvia build locale
                        </button>
                      )}
                    </div>
                  </div>

                  {preflight && (
                    <div className="mt-4 space-y-3 rounded border border-stone-200 bg-stone-50 p-3 text-xs dark:border-stone-800 dark:bg-stone-950">
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        <div><strong>Docker:</strong> {preflight.docker_version ?? "non rilevato"} ({preflight.daemon_reachable ? "demone attivo" : "demone fermo"})</div>
                        <div><strong>Contesto Docker:</strong> {preflight.docker_context ?? "—"}</div>
                        <div><strong>Buildx:</strong> {preflight.buildx_version ? "disponibile" : "non rilevato"}</div>
                        <div className="sm:col-span-3"><strong>Build context:</strong> <code className="font-mono">{preflight.resolved_context}</code> ({preflight.included_files_count} file · {formatBytes(preflight.context_bytes)})</div>
                        <div className="sm:col-span-3"><strong>Comando strutturato:</strong> <code className="break-all font-mono">{preflight.command_preview}</code></div>
                      </div>
                      {preflight.risks.length > 0 && (
                        <div className="rounded border border-amber-300 bg-amber-50 p-2.5 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
                          <strong className="flex items-center gap-1"><AlertTriangle aria-hidden size={13} /> Rischi rilevati</strong>
                          <ul className="mt-1 list-disc pl-5">
                            {preflight.risks.map((r, i) => <li key={i}>{r}</li>)}
                          </ul>
                        </div>
                      )}
                      {preflight.external_context && (
                        <label className="flex items-center gap-2 font-medium text-stone-900 dark:text-stone-100">
                          <input type="checkbox" checked={allowExternal} onChange={(e) => setAllowExternal(e.target.checked)} />
                          Confermo che il build context esterno e il Dockerfile provengono da una fonte attendibile
                        </label>
                      )}
                    </div>
                  )}

                  {(buildLogs.length > 0 || buildResult) && (
                    <div className="mt-3">
                      <div className="mb-1 flex items-center justify-between text-xs text-stone-700 dark:text-stone-300">
                        <span>Log di build sanitizzati ({buildLogs.length} righe)</span>
                        {buildResult && (
                          <span className="font-semibold">
                            Esito: {buildResult.success ? "RIUSCITA" : buildResult.cancelled ? "ANNULLATA" : "FALLITA"} · {(buildResult.duration_ms / 1000).toFixed(1)}s
                          </span>
                        )}
                      </div>
                      <pre className="max-h-56 overflow-auto rounded bg-stone-900 p-3 font-mono text-[11px] text-stone-100">
                        {(buildResult ? buildResult.logs : buildLogs).join("\n")}
                      </pre>
                    </div>
                  )}
                </section>

                {/* Image Inspection & Layer History (§14.7) */}
                <section className="rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="flex items-center gap-2 text-base font-semibold text-stone-900 dark:text-stone-100">
                      <Box aria-hidden size={16} className="text-teal-700 dark:text-teal-400" />
                      Ispezione immagine, layer e scansioni di sicurezza
                    </h2>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label="Formato SBOM"
                        value={sbomFormat}
                        onChange={(e) => setSbomFormat(e.target.value as "cyclonedx-json" | "spdx-json")}
                        className="rounded border border-stone-300 bg-white px-2 py-1 text-xs text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                      >
                        <option value="cyclonedx-json">SBOM CycloneDX</option>
                        <option value="spdx-json">SBOM SPDX</option>
                      </select>
                      <button type="button" className={btnSecondary} disabled={busy} onClick={() => void handleInspect()}>
                        Ispeziona immagine
                      </button>
                      <button type="button" className={btnSecondary} disabled={busy} onClick={() => void handleScan()}>
                        <ShieldAlert aria-hidden size={14} /> Scansione CVE / SBOM
                      </button>
                    </div>
                  </div>

                  {inspection && (
                    <div className="mt-3 space-y-3 text-xs">
                      <dl className="grid grid-cols-1 gap-2 rounded border border-stone-200 bg-stone-50 p-3 sm:grid-cols-3 dark:border-stone-800 dark:bg-stone-950">
                        <div><dt className="text-stone-700 dark:text-stone-300">Image ID</dt><dd className="truncate font-mono font-semibold text-stone-900 dark:text-stone-100">{inspection.image_id.slice(0, 24)}</dd></div>
                        <div><dt className="text-stone-700 dark:text-stone-300">Dimensione / Platform</dt><dd className="font-mono font-semibold text-stone-900 dark:text-stone-100">{formatBytes(inspection.size_bytes)} · {inspection.os}/{inspection.architecture}</dd></div>
                        <div>
                          <dt className="text-stone-700 dark:text-stone-300">Utente runtime</dt>
                          <dd className={`font-mono font-semibold ${inspection.runs_as_root ? "text-red-800 dark:text-red-300" : "text-emerald-900 dark:text-emerald-300"}`}>
                            {inspection.user} {inspection.runs_as_root ? "(ROOT!)" : "(non-root)"}
                          </dd>
                        </div>
                        <div className="sm:col-span-3"><dt className="text-stone-700 dark:text-stone-300">Provenienza</dt><dd className="text-stone-900 dark:text-stone-100">{inspection.provenance_note}</dd></div>
                        <div className="sm:col-span-3"><dt className="text-stone-700 dark:text-stone-300">Entrypoint / Cmd</dt><dd className="font-mono text-stone-900 dark:text-stone-100">{JSON.stringify(inspection.entrypoint)} {JSON.stringify(inspection.cmd)}</dd></div>
                      </dl>
                      {inspection.layers.length > 0 && (
                        <div className="max-h-48 overflow-auto rounded border border-stone-200 dark:border-stone-800">
                          <table className="w-full text-left text-[11px]">
                            <thead className="bg-stone-100 text-stone-800 dark:bg-stone-800 dark:text-stone-200">
                              <tr><th className="p-2">Dimensione</th><th className="p-2">Età</th><th className="p-2">Istruzione layer</th></tr>
                            </thead>
                            <tbody className="divide-y divide-stone-200 dark:divide-stone-800">
                              {inspection.layers.slice(0, 20).map((l, i) => (
                                <tr key={i}>
                                  <td className="whitespace-nowrap p-2 font-mono">{l.size}</td>
                                  <td className="whitespace-nowrap p-2">{l.created_since}</td>
                                  <td className="max-w-md truncate p-2 font-mono" title={l.created_by}>{l.created_by}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}

                  {scanners.length > 0 && (
                    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {scanners.map((sc) => (
                        <div key={sc.tool} className="rounded border border-stone-200 p-3 text-xs dark:border-stone-800">
                          <div className="flex items-center justify-between gap-2">
                            <strong className="text-stone-900 dark:text-stone-100">{sc.tool}</strong>
                            <span className="rounded bg-stone-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-stone-800 dark:bg-stone-800 dark:text-stone-200">
                              {sc.status === "not-executed" ? "Non eseguito" : sc.status}
                            </span>
                          </div>
                          <p className="mt-1 text-stone-800 dark:text-stone-200">{sc.summary}</p>
                          <p className="mt-0.5 text-[11px] text-stone-700 dark:text-stone-300">{sc.note}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* Sandboxed Smoke Test (§14.8) */}
                <section className="rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">Smoke test in sandbox locale</h2>
                      <p className="text-xs text-stone-700 dark:text-stone-300">
                        Forza <code className="font-mono">--cap-drop=ALL</code>, <code className="font-mono">no-new-privileges</code>, porte solo su <code className="font-mono">127.0.0.1</code> e limiti CPU/RAM. Mai privileged, host-network o mount host.
                      </p>
                    </div>
                    <button type="button" className={btnPrimary} disabled={busy || building} onClick={() => void handleSmokeTest()}>
                      <Play aria-hidden size={14} /> Esegui smoke test
                    </button>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-5">
                    <div>
                      <label htmlFor="sm-port" className="mb-1 block text-[11px] font-medium text-stone-700 dark:text-stone-300">Porta container</label>
                      <input id="sm-port" value={smokePort} onChange={(e) => setSmokePort(e.target.value)} className={inputCls} />
                    </div>
                    <div className="sm:col-span-2">
                      <label htmlFor="sm-health" className="mb-1 block text-[11px] font-medium text-stone-700 dark:text-stone-300">Endpoint HTTP health</label>
                      <input id="sm-health" value={smokeHealthPath} onChange={(e) => setSmokeHealthPath(e.target.value)} placeholder="/health/ready" className={inputCls} />
                    </div>
                    <div>
                      <label htmlFor="sm-mem" className="mb-1 block text-[11px] font-medium text-stone-700 dark:text-stone-300">RAM max (MiB)</label>
                      <input id="sm-mem" type="number" min={32} max={512} value={smokeMemMb} onChange={(e) => setSmokeMemMb(Number(e.target.value))} className={inputCls} />
                    </div>
                    <div>
                      <label htmlFor="sm-cpu" className="mb-1 block text-[11px] font-medium text-stone-700 dark:text-stone-300">CPU max</label>
                      <input id="sm-cpu" type="number" step={0.1} min={0.1} max={2} value={smokeCpus} onChange={(e) => setSmokeCpus(Number(e.target.value))} className={inputCls} />
                    </div>
                  </div>
                  <label className="mt-2 inline-flex items-center gap-2 text-xs text-stone-800 dark:text-stone-200">
                    <input type="checkbox" checked={smokeReadOnly} onChange={(e) => setSmokeReadOnly(e.target.checked)} />
                    Filesystem root in sola lettura (<code className="font-mono">--read-only --tmpfs /tmp</code>)
                  </label>

                  {smokeResult && (
                    <div className="mt-3 space-y-2 rounded border border-stone-200 bg-stone-50 p-3 text-xs dark:border-stone-800 dark:bg-stone-950">
                      <div className="font-semibold text-stone-900 dark:text-stone-100">
                        Esito smoke test: {smokeResult.passed ? "SUPERATO" : "FALLITO"} · Cleanup: {smokeResult.cleanup_ok ? "eseguito" : "verifica richiesta"}
                      </div>
                      <ul className="space-y-1">
                        {smokeResult.checks.map((c, i) => (
                          <li key={i} className="flex items-start justify-between gap-2 border-b border-stone-200 py-1 last:border-0 dark:border-stone-800">
                            <span><strong>{c.name}</strong>: {c.detail}</span>
                            <span className="shrink-0 font-mono uppercase">{c.status}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </section>
              </div>
            ) : (
              /* Tab 4: Kubernetes Association, Helm Sync, Kind Load & Push Command (§14.9) */
              <div className="mx-auto max-w-5xl space-y-5">
                <section className="rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
                  <h2 className="flex items-center gap-2 text-base font-semibold text-stone-900 dark:text-stone-100">
                    <Link2 aria-hidden size={16} className="text-teal-700 dark:text-teal-400" />
                    Associa immagine a un workload dell&apos;architettura
                  </h2>
                  <p className="mt-1 text-xs text-stone-700 dark:text-stone-300">
                    Scrive <code className="font-mono">properties.image</code> sul nodo selezionato (Deployment, StatefulSet, Job, CronJob o applicazione) così Configuration Workbench e Helm usano questa immagine esatta senza duplicare Deployment.
                  </p>
                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label htmlFor="int-arch" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">Architettura</label>
                      <select id="int-arch" value={selectedArchId} onChange={(e) => setSelectedArchId(e.target.value)} className={inputCls}>
                        {architectures.length === 0 && <option value="">Nessuna architettura nel workspace</option>}
                        {architectures.map((a) => (
                          <option key={a.id} value={a.id}>{a.title} ({a.id})</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="int-node" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">Nodo / Workload</label>
                      <select id="int-node" value={selectedNodeId} onChange={(e) => setSelectedNodeId(e.target.value)} className={inputCls}>
                        {archNodes.length === 0 && <option value="">Nessun nodo con componente palette</option>}
                        {archNodes.map((n) => (
                          <option key={n.id} value={n.id}>{n.name} ({n.component})</option>
                        ))}
                      </select>
                    </div>
                    <div className="flex items-end gap-2">
                      <button
                        type="button"
                        className={btnPrimary}
                        disabled={busy || !selectedArchId || !selectedNodeId}
                        onClick={() => void handleAssociateArchitecture()}
                      >
                        Associa al nodo
                      </button>
                      {spec.linked_architecture && (
                        <button type="button" className={btnSecondary} onClick={() => onOpenDoc(spec.linked_architecture!)}>
                          Apri vista
                        </button>
                      )}
                    </div>
                  </div>
                </section>

                <section className="rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
                  <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">Sincronizza con Helm Studio</h2>
                  <div className="mt-3 flex flex-wrap items-end gap-3">
                    <div className="min-w-[240px] flex-1">
                      <label htmlFor="int-helm" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">Release Helm nel workspace</label>
                      <select id="int-helm" value={selectedReleaseId} onChange={(e) => setSelectedReleaseId(e.target.value)} className={inputCls}>
                        {helmReleases.length === 0 && <option value="">Nessuna release in Helm Studio</option>}
                        {helmReleases.map((r) => (
                          <option key={r.id} value={r.id}>{r.release_name} ({r.chart_name} · {r.environment})</option>
                        ))}
                      </select>
                    </div>
                    <button type="button" className={btnPrimary} disabled={busy || !selectedReleaseId} onClick={() => void handleSyncHelm()}>
                      Aggiorna values Helm
                    </button>
                    <button type="button" className={btnSecondary} onClick={() => onNavigateHelm(selectedReleaseId || null)}>
                      Apri Helm Studio
                    </button>
                  </div>
                </section>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {/* Kind Load — Decision D-04 */}
                  <section className="rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
                    <h2 className="flex items-center gap-2 text-base font-semibold text-stone-900 dark:text-stone-100">
                      <Upload aria-hidden size={16} className="text-teal-700 dark:text-teal-400" />
                      Carica nel cluster kind di laboratorio
                    </h2>
                    <p className="mt-1 text-xs text-stone-700 dark:text-stone-300">
                      Decisione D-04: <code className="font-mono">kind load docker-image</code> è vincolato esclusivamente al cluster isolato <code className="font-mono">stratum-lab</code>.
                    </p>
                    <button type="button" className={`${btnPrimary} mt-3`} disabled={busy} onClick={() => void handleKindLoad()}>
                      Carica in kind (stratum-lab)
                    </button>
                    {kindResult && (
                      <pre className="mt-3 max-h-32 overflow-auto rounded bg-stone-900 p-2.5 font-mono text-[11px] text-stone-100">
                        {kindResult.output || `Caricata in ${kindResult.cluster}`}
                      </pre>
                    )}
                  </section>

                  {/* Push Command (GENERATED ONLY) */}
                  <section className="rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
                    <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">Comando push su registry (solo generato)</h2>
                    {pushPreview && (
                      <>
                        <p className="mt-1 text-xs text-stone-700 dark:text-stone-300">{pushPreview.warning}</p>
                        <pre className="mt-2 overflow-x-auto rounded bg-stone-900 p-2.5 font-mono text-xs text-stone-100">
                          {pushPreview.bash}
                        </pre>
                        <button
                          type="button"
                          className={`${btnSecondary} mt-2`}
                          onClick={() => {
                            void navigator.clipboard.writeText(pushPreview.bash);
                            setNotice("Comando docker push copiato negli appunti.");
                          }}
                        >
                          <Copy aria-hidden size={14} /> Copia comando push
                        </button>
                      </>
                    )}
                  </section>
                </div>
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
