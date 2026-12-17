import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  FileCode2,
  Play,
  Plus,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Ship,
  Terminal,
  Trash2,
} from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { api, errorText } from "../api";
import {
  countEnabledResources,
  RESOURCE_TOGGLE_ITEMS,
  type HelmChartFile,
  type HelmCliInfo,
  type HelmReleaseSpec,
  type HelmValidationReport,
  type LifecycleCommand,
} from "../lib/helmStudio";
import type { Status } from "../types";
import { EmptyState, LoadingState } from "./Ui";

const CodeEditor = lazy(() => import("./CodeEditor"));

type HelmTab = "designer" | "chart" | "validate" | "lifecycle";

interface Props {
  selected: string | null;
  onSelect: (id: string | null) => void;
  refresh: Status;
}

const inputCls =
  "w-full rounded border border-stone-300 bg-white px-2.5 py-1.5 text-sm text-stone-900 placeholder:text-stone-500 focus:border-teal-700 focus:outline-none dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100 dark:placeholder:text-stone-400";
const btnSecondary =
  "inline-flex items-center gap-1.5 rounded border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium text-stone-900 hover:border-teal-700 disabled:opacity-40 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100 dark:hover:border-teal-400";
const btnPrimary =
  "inline-flex items-center gap-1.5 rounded bg-teal-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-40";

export function HelmStudio({ selected, onSelect, refresh }: Props) {
  const [releases, setReleases] = useState<HelmReleaseSpec[]>([]);
  const [cliInfo, setCliInfo] = useState<HelmCliInfo | null>(null);
  const [spec, setSpec] = useState<HelmReleaseSpec | null>(null);
  const [files, setFiles] = useState<HelmChartFile[]>([]);
  const [activeFile, setActiveFile] = useState<string>("Chart.yaml");
  const [commands, setCommands] = useState<LifecycleCommand[]>([]);
  const [validation, setValidation] = useState<HelmValidationReport | null>(null);

  const [tab, setTab] = useState<HelmTab>("designer");
  const [newName, setNewName] = useState("demo-app");
  const [secretInput, setSecretInput] = useState("");
  const [shellMode, setShellMode] = useState<"bash" | "powershell">("bash");

  // Remote read-only inspection
  const [inspectAction, setInspectAction] = useState<"show-chart" | "show-values" | "search-repo">("search-repo");
  const [inspectRef, setInspectRef] = useState("");
  const [inspectVersion, setInspectVersion] = useState("");
  const [inspectOutput, setInspectOutput] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [list, info] = await Promise.all([api.helmStudioReleasesList(), api.helmStudioCliInfo()]);
      setReleases(list);
      setCliInfo(info);

      const targetId = selected && list.some((r) => r.id === selected) ? selected : list[0]?.id ?? null;
      if (targetId) {
        const detail = await api.helmStudioReleaseLoad(targetId);
        setSpec(detail.spec);
        setFiles(detail.files);
        setCommands(detail.commands);
        setActiveFile(detail.files[0]?.path ?? "Chart.yaml");
      } else {
        const def = await api.helmStudioDefaultSpec("demo-app");
        setSpec(def);
        const [gen, cmds] = await Promise.all([api.helmStudioGenerate(def), api.helmStudioLifecycleCommands(def)]);
        setFiles(gen);
        setCommands(cmds);
        setActiveFile(gen[0]?.path ?? "Chart.yaml");
      }
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  }, [selected]);

  useEffect(() => {
    void loadAll();
  }, [loadAll, refresh]);

  const createNewDraft = async () => {
    const clean = newName.trim() || "demo-app";
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const def = await api.helmStudioDefaultSpec(clean);
      setSpec(def);
      const [gen, cmds] = await Promise.all([api.helmStudioGenerate(def), api.helmStudioLifecycleCommands(def)]);
      setFiles(gen);
      setCommands(cmds);
      setActiveFile(gen[0]?.path ?? "Chart.yaml");
      setValidation(null);
      setNotice(`Nuova bozza release "${def.release_name}" pronta nel Release Designer.`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const regenerateChart = async (nextSpec: HelmReleaseSpec) => {
    setBusy(true);
    setError(null);
    try {
      const [gen, cmds] = await Promise.all([api.helmStudioGenerate(nextSpec), api.helmStudioLifecycleCommands(nextSpec)]);
      setFiles(gen);
      setCommands(cmds);
      if (!gen.some((f) => f.path === activeFile)) {
        setActiveFile(gen[0]?.path ?? "Chart.yaml");
      }
      setNotice(`Chart "${nextSpec.chart_name}" rigenerato (${gen.length} file, solo risorse abilitate).`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const handleSave = async (writeChartFiles = true) => {
    if (!spec) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await api.helmStudioReleaseSave(spec, files, writeChartFiles);
      setSpec(saved.spec);
      setFiles(saved.files);
      setCommands(saved.commands);
      setReleases(await api.helmStudioReleasesList());
      onSelect(saved.spec.id);
      setNotice(
        writeChartFiles
          ? `Release "${saved.spec.release_name}" e chart salvati in infrastructure/helm/${saved.spec.chart_name}/.`
          : `Specifiche release "${saved.spec.release_name}" salvate in helm-releases/${saved.spec.id}.json.`,
      );
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const handleValidate = async (runCli: boolean) => {
    if (!spec) return;
    setBusy(true);
    setError(null);
    try {
      const report = await api.helmStudioValidate(spec, files, runCli);
      setValidation(report);
      const nextStatus = !report.passed
        ? "errors"
        : report.cli_lint_status === "passed" && report.cli_template_status === "passed"
          ? "cli-validated"
          : "in-process-ok";
      setSpec({ ...spec, validation_status: nextStatus });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const handleRemoteInspect = async () => {
    if (!inspectRef.trim()) return;
    setBusy(true);
    setError(null);
    setInspectOutput(null);
    try {
      setInspectOutput(await api.helmStudioInspectRemote(inspectAction, inspectRef.trim(), inspectVersion.trim() || null));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  if (loading && !spec) {
    return <LoadingState label="Caricamento Helm Studio…" />;
  }

  const currentFile = files.find((f) => f.path === activeFile) ?? files[0] ?? null;

  return (
    <div className="flex h-full min-h-0 flex-col bg-stone-50 dark:bg-stone-950">
      {/* Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 bg-white px-5 py-3 dark:border-stone-800 dark:bg-stone-900">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-semibold text-stone-900 dark:text-stone-100">
            <Ship aria-hidden size={20} className="text-teal-700 dark:text-teal-400" />
            Helm Studio
          </h1>
          <p className="text-xs text-stone-700 dark:text-stone-300">
            {cliInfo?.installed ? `Helm CLI rilevata: ${cliInfo.version_raw}` : "Helm CLI non rilevata (render e lint offline in-process attivi)"}
            {spec && (
              <> · Release <code className="font-mono font-semibold">{spec.release_name}</code> ≠ Chart <code className="font-mono">{spec.chart_name}@{spec.chart_version}</code> ≠ App <code className="font-mono">{spec.app_version}</code></>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={btnSecondary} disabled={busy || !spec} onClick={() => void handleValidate(true)}>
            <ShieldCheck aria-hidden size={15} /> Lint &amp; Template
          </button>
          <button type="button" className={btnPrimary} disabled={busy || !spec} onClick={() => void handleSave(true)}>
            <Save aria-hidden size={15} /> Salva release e chart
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

      {/* Split Pane */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Left Sidebar: Saved Releases */}
        <aside aria-label="Release Helm del workspace" className="flex w-72 shrink-0 flex-col border-r border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-900">
          <div className="border-b border-stone-200 p-3 dark:border-stone-800">
            <label htmlFor="hm-new-name" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">Nuova release</label>
            <div className="flex gap-1.5">
              <input id="hm-new-name" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="es. demo-app" className={inputCls} />
              <button type="button" className={btnSecondary} disabled={busy} onClick={() => void createNewDraft()} aria-label="Crea bozza release Helm">
                <Plus aria-hidden size={14} />
              </button>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-stone-700 dark:text-stone-300">
              Release salvate ({releases.length})
            </h2>
            {releases.length === 0 ? (
              <p className="mt-2 text-xs text-stone-700 dark:text-stone-300">
                Nessuna release salvata in <code className="font-mono">helm-releases/</code>. Configura il Release Designer e salva.
              </p>
            ) : (
              <ul className="mt-2 space-y-1.5">
                {releases.map((r) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={async () => {
                        onSelect(r.id);
                        const d = await api.helmStudioReleaseLoad(r.id);
                        setSpec(d.spec);
                        setFiles(d.files);
                        setCommands(d.commands);
                        setActiveFile(d.files[0]?.path ?? "Chart.yaml");
                        setValidation(null);
                      }}
                      className={`w-full rounded border p-2.5 text-left text-xs ${
                        spec?.id === r.id
                          ? "border-teal-700 bg-teal-50 dark:border-teal-400 dark:bg-teal-950/50"
                          : "border-stone-200 hover:bg-stone-100 dark:border-stone-800 dark:hover:bg-stone-800/60"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-semibold text-stone-900 dark:text-stone-100">{r.release_name}</span>
                        <span className="rounded bg-stone-100 px-1.5 py-0.5 font-mono text-[10px] text-stone-800 dark:bg-stone-800 dark:text-stone-200">{r.environment}</span>
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-stone-700 dark:text-stone-300">
                        chart {r.chart_name} v{r.chart_version} · ns {r.namespace}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>

        {/* Right Tabs */}
        <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <div role="tablist" className="flex items-center gap-1 border-b border-stone-200 bg-white px-5 pt-2 dark:border-stone-800 dark:bg-stone-900">
            {(
              [
                ["designer", "Release Designer"],
                ["chart", `Chart & Schema (${files.length})`],
                ["validate", "Lint, Template & Inspection"],
                ["lifecycle", "Operazioni & Lifecycle (solo generati)"],
              ] as [HelmTab, string][]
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
              <EmptyState title="Nessuna release Helm selezionata" description="Crea una nuova bozza release a sinistra." />
            ) : tab === "designer" ? (
              <div className="mx-auto max-w-5xl space-y-5">
                {/* Explicit Distinction Banner (§15.2) */}
                <div className="rounded-lg border border-stone-200 bg-white p-3.5 text-xs text-stone-800 dark:border-stone-800 dark:bg-stone-900 dark:text-stone-200">
                  <strong>Modello Helm Studio (§15.2):</strong> distingue separatamente <strong>Chart</strong> (<code className="font-mono">{spec.chart_name}@{spec.chart_version}</code>), <strong>Release</strong> (<code className="font-mono">{spec.release_name}</code> in <code className="font-mono">{spec.namespace}</code>), <strong>Versione applicativa</strong> (<code className="font-mono">{spec.app_version}</code>) e <strong>Risorse Kubernetes</strong> ({countEnabledResources(spec.resources)} template selezionati). Stato deployment: <code className="font-mono">{spec.deployment_status}</code> (i comandi di deploy sono sempre generati, mai applicati automaticamente).
                </div>

                {/* Release Identity */}
                <section className="rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">1. Identità Release, Chart e Ambiente</h2>
                    <button type="button" className={btnSecondary} disabled={busy} onClick={() => void regenerateChart(spec)}>
                      <RefreshCw aria-hidden size={14} /> Rigenera chart
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label htmlFor="hm-rel" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">Release name</label>
                      <input id="hm-rel" value={spec.release_name} onChange={(e) => setSpec({ ...spec, release_name: e.target.value.toLowerCase() })} className={inputCls} />
                    </div>
                    <div>
                      <label htmlFor="hm-chart" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">Chart name</label>
                      <input id="hm-chart" value={spec.chart_name} onChange={(e) => setSpec({ ...spec, chart_name: e.target.value.toLowerCase() })} className={inputCls} />
                    </div>
                    <div>
                      <label htmlFor="hm-ns" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">Namespace</label>
                      <input id="hm-ns" value={spec.namespace} onChange={(e) => setSpec({ ...spec, namespace: e.target.value.toLowerCase() })} className={inputCls} />
                    </div>
                    <div>
                      <label htmlFor="hm-cver" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">Chart version (SemVer)</label>
                      <input id="hm-cver" value={spec.chart_version} onChange={(e) => setSpec({ ...spec, chart_version: e.target.value })} className={inputCls} />
                    </div>
                    <div>
                      <label htmlFor="hm-aver" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">Application version</label>
                      <input id="hm-aver" value={spec.app_version} onChange={(e) => setSpec({ ...spec, app_version: e.target.value })} className={inputCls} />
                    </div>
                    <div>
                      <label htmlFor="hm-env" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">Ambiente</label>
                      <select id="hm-env" value={spec.environment} onChange={(e) => setSpec({ ...spec, environment: e.target.value as HelmReleaseSpec["environment"] })} className={inputCls}>
                        <option value="lab">lab</option>
                        <option value="dev">dev</option>
                        <option value="staging">staging</option>
                        <option value="prod">prod</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="hm-src" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">Origine chart</label>
                      <select id="hm-src" value={spec.source_kind} onChange={(e) => setSpec({ ...spec, source_kind: e.target.value as HelmReleaseSpec["source_kind"] })} className={inputCls}>
                        <option value="custom">Chart locale personalizzato</option>
                        <option value="repository">Repository Helm (https://)</option>
                        <option value="oci">OCI Registry (oci://)</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="hm-repo" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">Repository / OCI URL</label>
                      <input id="hm-repo" value={spec.repository_url ?? ""} onChange={(e) => setSpec({ ...spec, repository_url: e.target.value || null })} placeholder="https://... o oci://..." className={inputCls} />
                    </div>
                    <div>
                      <label htmlFor="hm-ver" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">Compatibilità Helm</label>
                      <select id="hm-ver" value={spec.helm_version_target} onChange={(e) => setSpec({ ...spec, helm_version_target: e.target.value as "v3" | "v4" })} className={inputCls}>
                        <option value="v4">Helm 4 (kstatus / Server-Side Apply)</option>
                        <option value="v3">Helm 3 (Three-Way Strategic Merge)</option>
                      </select>
                    </div>
                  </div>
                </section>

                {/* Image & Secret References */}
                <section className="rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
                  <h2 className="mb-3 text-base font-semibold text-stone-900 dark:text-stone-100">2. Immagine container, repliche e riferimenti Secret</h2>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                    <div>
                      <label htmlFor="hm-ireg" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">Registry</label>
                      <input id="hm-ireg" value={spec.image.registry} onChange={(e) => setSpec({ ...spec, image: { ...spec.image, registry: e.target.value } })} className={inputCls} />
                    </div>
                    <div>
                      <label htmlFor="hm-irepo" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">Repository</label>
                      <input id="hm-irepo" value={spec.image.repository} onChange={(e) => setSpec({ ...spec, image: { ...spec.image, repository: e.target.value } })} className={inputCls} />
                    </div>
                    <div>
                      <label htmlFor="hm-itag" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">Tag</label>
                      <input id="hm-itag" value={spec.image.tag} onChange={(e) => setSpec({ ...spec, image: { ...spec.image, tag: e.target.value } })} className={inputCls} />
                    </div>
                    <div>
                      <label htmlFor="hm-ipull" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">Pull Policy</label>
                      <select id="hm-ipull" value={spec.image.pull_policy} onChange={(e) => setSpec({ ...spec, image: { ...spec.image, pull_policy: e.target.value } })} className={inputCls}>
                        <option value="IfNotPresent">IfNotPresent</option>
                        <option value="Always">Always</option>
                        <option value="Never">Never</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="hm-rep" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">Repliche base</label>
                      <input id="hm-rep" type="number" min={1} max={1000} value={spec.replica_count} onChange={(e) => setSpec({ ...spec, replica_count: Number(e.target.value) })} className={inputCls} />
                    </div>
                    <div>
                      <label htmlFor="hm-port" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">Porta container</label>
                      <input id="hm-port" type="number" min={1} max={65535} value={spec.container_port} onChange={(e) => setSpec({ ...spec, container_port: Number(e.target.value) })} className={inputCls} />
                    </div>
                    <div>
                      <label htmlFor="hm-health" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">Health probe path</label>
                      <input id="hm-health" value={spec.health_path} onChange={(e) => setSpec({ ...spec, health_path: e.target.value })} className={inputCls} />
                    </div>
                    <div>
                      <label htmlFor="hm-svct" className="mb-1 block text-xs font-medium text-stone-800 dark:text-stone-200">Tipo Service</label>
                      <select id="hm-svct" value={spec.service_type} onChange={(e) => setSpec({ ...spec, service_type: e.target.value as HelmReleaseSpec["service_type"] })} className={inputCls}>
                        <option value="ClusterIP">ClusterIP</option>
                        <option value="NodePort">NodePort</option>
                        <option value="LoadBalancer">LoadBalancer</option>
                      </select>
                    </div>
                  </div>

                  {/* Secret references (names ONLY) */}
                  <div className="mt-4 border-t border-stone-200 pt-3 dark:border-stone-800">
                    <div className="flex flex-wrap items-center gap-2">
                      <label htmlFor="hm-sec" className="text-xs font-medium text-stone-800 dark:text-stone-200">Riferimenti Kubernetes Secret (solo nomi, mai valori):</label>
                      <input id="hm-sec" value={secretInput} onChange={(e) => setSecretInput(e.target.value.toLowerCase())} placeholder="es. demo-app-credentials" className="w-56 rounded border border-stone-300 bg-white px-2 py-1 text-xs text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100" />
                      <button
                        type="button"
                        className={btnSecondary}
                        onClick={() => {
                          const s = secretInput.trim();
                          if (s && !spec.secret_refs.includes(s)) {
                            setSpec({ ...spec, secret_refs: [...spec.secret_refs, s] });
                            setSecretInput("");
                          }
                        }}
                      >
                        <Plus aria-hidden size={13} /> Aggiungi Secret ref
                      </button>
                    </div>
                    {spec.secret_refs.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {spec.secret_refs.map((s) => (
                          <span key={s} className="inline-flex items-center gap-1 rounded bg-stone-100 px-2 py-0.5 font-mono text-xs text-stone-900 dark:bg-stone-800 dark:text-stone-100">
                            {s}
                            <button type="button" aria-label={`Rimuovi secret ${s}`} onClick={() => setSpec({ ...spec, secret_refs: spec.secret_refs.filter((x) => x !== s) })}>
                              <Trash2 aria-hidden size={11} />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </section>

                {/* Selective Resources (§15.3) */}
                <section className="rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">3. Risorse del chart (genera solo ciò che serve)</h2>
                    <select
                      aria-label="Tipo workload primario"
                      value={spec.resources.workload_kind}
                      onChange={(e) => setSpec({ ...spec, resources: { ...spec.resources, workload_kind: e.target.value as "Deployment" | "StatefulSet" } })}
                      className="rounded border border-stone-300 bg-white px-2.5 py-1 text-xs text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                    >
                      <option value="Deployment">Workload: Deployment</option>
                      <option value="StatefulSet">Workload: StatefulSet</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {RESOURCE_TOGGLE_ITEMS.map((item) => (
                      <label key={item.key} className="flex items-start gap-2 rounded border border-stone-200 p-2.5 text-xs dark:border-stone-800">
                        <input
                          type="checkbox"
                          checked={spec.resources[item.key]}
                          onChange={(e) =>
                            setSpec({ ...spec, resources: { ...spec.resources, [item.key]: e.target.checked } })
                          }
                        />
                        <span>
                          <strong className="text-stone-900 dark:text-stone-100">{item.label}</strong>
                          {item.crdWarning && <span className="block text-[11px] text-amber-900 dark:text-amber-300">{item.crdWarning}</span>}
                        </span>
                      </label>
                    ))}
                  </div>
                  <div className="mt-4 flex justify-end">
                    <button
                      type="button"
                      className={btnPrimary}
                      disabled={busy}
                      onClick={async () => {
                        await regenerateChart(spec);
                        setTab("chart");
                      }}
                    >
                      <FileCode2 aria-hidden size={15} /> Genera chart e apri in Monaco
                    </button>
                  </div>
                </section>
              </div>
            ) : tab === "chart" ? (
              <div className="flex h-full min-h-[520px] flex-col gap-3">
                <div className="flex flex-wrap gap-1" role="tablist" aria-label="File del chart Helm">
                  {files.map((f) => (
                    <button
                      key={f.path}
                      type="button"
                      onClick={() => setActiveFile(f.path)}
                      className={`rounded border px-2.5 py-1 font-mono text-xs font-medium ${
                        currentFile?.path === f.path
                          ? "border-teal-700 bg-teal-700 text-white"
                          : "border-stone-300 bg-white text-stone-800 hover:border-teal-700 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-200"
                      }`}
                    >
                      {f.path}
                    </button>
                  ))}
                </div>
                <div className="min-h-[420px] flex-1 overflow-hidden rounded-lg border border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-900">
                  {currentFile && (
                    <Suspense fallback={<LoadingState label="Caricamento Monaco Editor…" />}>
                      <CodeEditor
                        path={`helm-studio/${spec.id}/${currentFile.path}`}
                        value={currentFile.content}
                        language={currentFile.language}
                        label={`Editor ${currentFile.path}`}
                        onChange={(val) => setFiles(files.map((f) => (f.path === currentFile.path ? { ...f, content: val } : f)))}
                      />
                    </Suspense>
                  )}
                </div>
              </div>
            ) : tab === "validate" ? (
              <div className="mx-auto max-w-5xl space-y-5">
                <section className="rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">Validazione in-process, values.schema.json e CLI Helm</h2>
                      <p className="text-xs text-stone-700 dark:text-stone-300">
                        Verifica sintassi Go template, manifest Kubernetes, JSON Schema e (se installata) <code className="font-mono">helm lint</code> / <code className="font-mono">helm template</code> su directory temporanea isolata.
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <button type="button" className={btnSecondary} disabled={busy} onClick={() => void handleValidate(false)}>
                        Solo offline (in-process)
                      </button>
                      <button type="button" className={btnPrimary} disabled={busy} onClick={() => void handleValidate(true)}>
                        <Play aria-hidden size={14} /> Esegui Lint + Template CLI
                      </button>
                    </div>
                  </div>

                  {validation && (
                    <div className="mt-4 space-y-3 text-xs">
                      <div className={`flex items-center gap-2 rounded border p-3 font-semibold ${
                        validation.passed
                          ? "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
                          : "border-red-300 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
                      }`}>
                        {validation.passed ? <CheckCircle2 aria-hidden size={15} /> : <AlertTriangle aria-hidden size={15} />}
                        Esito: {validation.passed ? "VALIDAZIONE SUPERATA" : "ERRORI RILEVATI"} · CLI lint: {validation.cli_lint_status} · CLI template: {validation.cli_template_status}
                        {validation.helm_version ? ` (${validation.helm_version})` : ""}
                      </div>

                      {validation.crd_warnings.length > 0 && (
                        <div className="rounded border border-amber-300 bg-amber-50 p-2.5 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
                          <strong>Dipendenze CRD dichiarate:</strong>
                          <ul className="mt-1 list-disc pl-5">{validation.crd_warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
                        </div>
                      )}

                      {validation.schema_errors.length > 0 && (
                        <div className="rounded border border-red-300 bg-red-50 p-2.5 text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
                          <strong>Errori values.schema.json:</strong>
                          <ul className="mt-1 list-disc pl-5">{validation.schema_errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
                        </div>
                      )}

                      {validation.cli_lint_output && (
                        <div>
                          <div className="mb-1 font-semibold text-stone-800 dark:text-stone-200">Output helm lint</div>
                          <pre className="max-h-40 overflow-auto rounded bg-stone-900 p-2.5 font-mono text-[11px] text-stone-100">{validation.cli_lint_output}</pre>
                        </div>
                      )}

                      {validation.rendered.length > 0 && (
                        <div>
                          <div className="mb-1 font-semibold text-stone-800 dark:text-stone-200">Manifest renderizzati offline ({validation.rendered.length} template)</div>
                          <pre className="max-h-64 overflow-auto rounded bg-stone-900 p-2.5 font-mono text-[11px] text-stone-100">
                            {validation.rendered.map((r) => `# --- ${r.template} ---\n${r.text}`).join("\n")}
                          </pre>
                        </div>
                      )}
                    </div>
                  )}
                </section>

                {/* Read-Only Remote / Repo Inspection */}
                <section className="rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
                  <h2 className="flex items-center gap-2 text-base font-semibold text-stone-900 dark:text-stone-100">
                    <Search aria-hidden size={16} className="text-teal-700 dark:text-teal-400" />
                    Ispezione chart ufficiali e OCI (sola lettura)
                  </h2>
                  <p className="mt-1 text-xs text-stone-700 dark:text-stone-300">
                    Esegue solo <code className="font-mono">helm search repo</code>, <code className="font-mono">helm show chart</code> o <code className="font-mono">helm show values</code>. Richiede Helm CLI installata.
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <select
                      aria-label="Operazione read-only Helm"
                      value={inspectAction}
                      onChange={(e) => setInspectAction(e.target.value as "show-chart" | "show-values" | "search-repo")}
                      className="rounded border border-stone-300 bg-white px-2.5 py-1.5 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                    >
                      <option value="search-repo">helm search repo</option>
                      <option value="show-chart">helm show chart</option>
                      <option value="show-values">helm show values</option>
                    </select>
                    <input
                      aria-label="Riferimento chart o termine di ricerca"
                      value={inspectRef}
                      onChange={(e) => setInspectRef(e.target.value)}
                      placeholder="es. prometheus-community/kube-prometheus-stack o oci://..."
                      className="min-w-[260px] flex-1 rounded border border-stone-300 bg-white px-2.5 py-1.5 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                    />
                    <input
                      aria-label="Versione chart opzionale"
                      value={inspectVersion}
                      onChange={(e) => setInspectVersion(e.target.value)}
                      placeholder="versione (opz.)"
                      className="w-32 rounded border border-stone-300 bg-white px-2.5 py-1.5 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                    />
                    <button type="button" className={btnSecondary} disabled={busy || !cliInfo?.installed || !inspectRef.trim()} onClick={() => void handleRemoteInspect()}>
                      Ispeziona
                    </button>
                  </div>
                  {inspectOutput !== null && (
                    <pre className="mt-3 max-h-60 overflow-auto rounded bg-stone-900 p-3 font-mono text-[11px] text-stone-100">
                      {inspectOutput || "(output vuoto)"}
                    </pre>
                  )}
                </section>
              </div>
            ) : (
              /* Tab 4: Lifecycle Commands (GENERATED ONLY — §15.4) */
              <div className="mx-auto max-w-5xl space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
                  <span>
                    <strong>Sicurezza (§15.4, §29.5):</strong> le operazioni di installazione, upgrade, rollback e disinstallazione vengono <strong>solo generate</strong> e mai eseguite automaticamente da Stratum sui cluster.
                  </span>
                  <div className="flex gap-1" role="group" aria-label="Formato shell">
                    {(["bash", "powershell"] as const).map((sh) => (
                      <button
                        key={sh}
                        type="button"
                        aria-pressed={shellMode === sh}
                        onClick={() => setShellMode(sh)}
                        className={`rounded border px-2 py-1 text-xs font-medium ${
                          shellMode === sh
                            ? "border-teal-700 bg-teal-700 text-white"
                            : "border-stone-300 bg-white text-stone-900 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-100"
                        }`}
                      >
                        {sh === "bash" ? "Bash" : "PowerShell"}
                      </button>
                    ))}
                  </div>
                </div>

                {cliInfo && cliInfo.helm_v3_v4_notes.length > 0 && (
                  <section className="rounded-lg border border-stone-200 bg-white p-4 text-xs dark:border-stone-800 dark:bg-stone-900">
                    <h2 className="font-semibold text-stone-900 dark:text-stone-100">Differenze Helm 3 e Helm 4</h2>
                    <ul className="mt-1.5 list-disc space-y-1 pl-5 text-stone-800 dark:text-stone-200">
                      {cliInfo.helm_v3_v4_notes.map((n, i) => <li key={i}>{n}</li>)}
                    </ul>
                  </section>
                )}

                <div className="space-y-3">
                  {commands.map((c) => {
                    const text = shellMode === "bash" ? c.bash : c.powershell;
                    return (
                      <section key={c.id} className="rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Terminal aria-hidden size={15} className="text-teal-700 dark:text-teal-400" />
                            <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100">{c.title}</h3>
                            <span className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                              c.risk === "read-only"
                                ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
                                : c.risk === "destructive"
                                  ? "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200"
                                  : "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200"
                            }`}>
                              {c.risk}
                            </span>
                          </div>
                          <button
                            type="button"
                            className={btnSecondary}
                            onClick={() => {
                              void navigator.clipboard.writeText(text);
                              setNotice(`Comando "${c.title}" copiato negli appunti.`);
                            }}
                          >
                            <Copy aria-hidden size={13} /> Copia
                          </button>
                        </div>
                        <p className="mt-1 text-xs text-stone-700 dark:text-stone-300">{c.notes}</p>
                        <pre className="mt-2 overflow-x-auto rounded bg-stone-900 p-2.5 font-mono text-xs text-stone-100">{text}</pre>
                      </section>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
