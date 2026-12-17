import { open } from "@tauri-apps/plugin-dialog";
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { FileCode, FilePlus2, FolderCog, GitBranch, GitCompare, RotateCcw, ShieldCheck, Trash2 } from "lucide-react";
import { api, errorText } from "../api";
import {
  activeDraftFiles, defaultOptions, DIVERGENCE_LABEL, IMPORT_LABEL, languageForConfigPath, LAYOUT_VARIABLES,
  lineDiff, MERGE_STATUS_LABEL, STATUS_LABEL, TARGET_LABEL, workbenchToWrite,
  type ComposeCheck, type ConfigOptions, type ConfigTarget, type DivergenceReport, type DraftFile,
  type GitInfo, type ImportDraft, type ImportKind, type LayoutSpec, type ValidationResult, type WorkbenchPreview,
} from "../lib/config";
import { countBySeverity, SEVERITY_LABEL, SEVERITY_ORDER } from "../lib/infra";

const CodeEditor = lazy(() => import("./CodeEditor"));
const DiffEditor = lazy(() => import("./DiffEditor"));

const button = "rounded border border-stone-300 bg-white px-3 py-1.5 text-sm hover:border-teal-700 disabled:opacity-40";
const smallBtn = "rounded border border-stone-300 bg-white px-2 py-1 text-xs hover:border-teal-700 disabled:opacity-40";
const primary = "rounded bg-teal-700 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40";
const input = "mt-1 w-full rounded border border-stone-300 px-2 py-1 text-sm";
const STATUS_STYLE: Record<string, string> = {
  new: "bg-sky-100 text-sky-900",
  unchanged: "bg-stone-100 text-stone-700",
  update: "bg-teal-100 text-teal-900",
  conflict: "bg-amber-200 text-amber-950",
};
const CHECK_STYLE: Record<string, string> = {
  passed: "bg-emerald-100 text-emerald-900",
  warning: "bg-amber-100 text-amber-900",
  error: "bg-red-100 text-red-900",
  "not-executed": "bg-stone-200 text-stone-700",
};
const CHECK_LABEL: Record<string, string> = {
  passed: "Passato",
  warning: "Avviso",
  error: "Errore",
  "not-executed": "Non eseguito",
};

type ViewTab = "editor" | "diff" | "validation" | "layout" | "git";

/** Configuration Workbench (Stratum 3.0 M2): editable Monaco preview, 3-way merge, 5-level validation, layouts, divergences & read-only Git. */
export function ConfigStudio({
  id,
  title,
  onClose,
  onReveal,
  onImportDraft,
}: {
  id: string;
  title: string;
  onClose: () => void;
  onReveal: (path: string) => void;
  onImportDraft?: (draft: ImportDraft) => void;
}) {
  const [options, setOptions] = useState<ConfigOptions>(() => defaultOptions(id));
  const [layouts, setLayouts] = useState<LayoutSpec[]>([]);
  const [layoutId, setLayoutId] = useState<string>("legacy");
  const [customPattern, setCustomPattern] = useState<string>("infrastructure/custom/${environment}/${architecture}");
  const [externalDir, setExternalDir] = useState<string>("");
  const [wb, setWb] = useState<WorkbenchPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(true);
  const [validation, setValidation] = useState<ValidationResult | null>(null);
  const [validatedSig, setValidatedSig] = useState<string>("");
  const [validating, setValidating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [file, setFile] = useState<string | null>(null);
  const [openTabs, setOpenTabs] = useState<string[]>([]);
  const [view, setView] = useState<ViewTab>("editor");
  const [reveal, setReveal] = useState<{ line: number; nonce: number } | null>(null);

  // Per-file edits, renames, exclusions and extra user-added files in the current preview session.
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [renames, setRenames] = useState<Record<string, string>>({});
  const [excluded, setExcluded] = useState<Set<string>>(() => new Set());
  const [extraFiles, setExtraFiles] = useState<DraftFile[]>([]);
  const [overwrite, setOverwrite] = useState<string[]>([]);
  const [written, setWritten] = useState<{ files: string[]; dir: string; external: boolean } | null>(null);
  const [check, setCheck] = useState<ComposeCheck | null>(null);
  const [busy, setBusy] = useState(false);

  // New/rename inline controls
  const [addingFile, setAddingFile] = useState(false);
  const [newFileName, setNewFileName] = useState("");
  const [renamingFile, setRenamingFile] = useState(false);
  const [renameTarget, setRenameTarget] = useState("");

  // Layout Designer save custom layout form
  const [newLayoutId, setNewLayoutId] = useState("");
  const [newLayoutLabel, setNewLayoutLabel] = useState("");

  // Level-4 official tools + explicit Kubernetes context for --dry-run=server
  const [contexts, setContexts] = useState<string[]>([]);
  const [kubeContext, setKubeContext] = useState<string>("");

  // Source of truth divergences & read-only Git
  const [divergences, setDivergences] = useState<DivergenceReport | null>(null);
  const [gitInfo, setGitInfo] = useState<GitInfo | null>(null);
  const [gitDiffFile, setGitDiffFile] = useState<string | null>(null);
  const [gitDiffText, setGitDiffText] = useState<string>("");

  useEffect(() => {
    api.workbenchLayouts().then(setLayouts, () => setLayouts([]));
    api.discoveryContexts().then(setContexts, () => setContexts([]));
  }, []);

  const clearEdits = () => {
    setEdits({});
    setRenames({});
    setExcluded(new Set());
    setExtraFiles([]);
  };

  useEffect(() => {
    let active = true;
    setPreviewLoading(true);
    const t = setTimeout(() => {
      api.workbenchPreview(id, options, layoutId, layoutId === "custom" ? customPattern : null, externalDir || null).then(
        (g) => {
          if (!active) return;
          setWb(g);
          setPreviewLoading(false);
          setValidation(g.validation);
          setValidatedSig(g.files.map((x) => `${x.path}\0${x.text}`).join("\x1e"));
          setError(null);
          setFile((f) => (f && g.files.some((x) => x.path === f) ? f : g.files[0]?.path ?? null));
          setOpenTabs((tabs) => {
            const valid = tabs.filter((p) => g.files.some((x) => x.path === p));
            return valid.length ? valid : g.files[0] ? [g.files[0].path] : [];
          });
          setOverwrite((o) => o.filter((p) => g.files.some((x) => x.path === p && x.status === "conflict")));
        },
        (e) => {
          if (active) {
            setWb(null);
            setPreviewLoading(false);
            setValidation(null);
            setError(errorText(e));
          }
        },
      );
    }, 220);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [id, options, layoutId, customPattern, externalDir, written]);

  const draftFiles = useMemo(
    () => (wb ? activeDraftFiles(wb.files, edits, excluded, extraFiles, renames) : []),
    [wb, edits, excluded, extraFiles, renames],
  );
  const draftSignature = useMemo(() => draftFiles.map((d) => `${d.path}\0${d.text}`).join("\x1e"), [draftFiles]);
  const hasManualDraftEdits =
    Object.keys(edits).length > 0 || Object.keys(renames).length > 0 || excluded.size > 0 || extraFiles.length > 0;
  const validationStale = hasManualDraftEdits && validatedSig !== draftSignature;

  // Live 5-level validation on edited content whenever the user edits/adds/renames/excludes files.
  useEffect(() => {
    if (!wb) return;
    if (!hasManualDraftEdits) {
      setValidation(wb.validation);
      setValidatedSig(wb.files.map((x) => `${x.path}\0${x.text}`).join("\x1e"));
      setValidating(false);
      return;
    }
    let active = true;
    const sig = draftSignature;
    setValidating(true);
    const t = setTimeout(() => {
      api.workbenchValidate(wb.target, draftFiles, false, null).then(
        (v) => {
          if (active) {
            setValidation(v);
            setValidatedSig(sig);
            setValidating(false);
            setError(null);
          }
        },
        (e) => {
          if (active) {
            setValidating(false);
            setError(errorText(e));
          }
        },
      );
    }, 220);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [wb, draftFiles, draftSignature, hasManualDraftEdits]);

  const loadDivergencesAndGit = useCallback(() => {
    api
      .workbenchDivergences(id, options, layoutId, layoutId === "custom" ? customPattern : null, externalDir || null)
      .then(setDivergences, () => setDivergences(null));
    api.workbenchGitStatus(externalDir || null).then(setGitInfo, () => setGitInfo(null));
  }, [id, options, layoutId, customPattern, externalDir]);

  useEffect(() => {
    if (view === "git") loadDivergencesAndGit();
  }, [view, loadDivergencesAndGit, written]);

  const set = (k: keyof ConfigOptions, v: string) => {
    setOptions((o) => ({ ...o, [k]: v }));
    clearEdits();
    setWritten(null);
    setCheck(null);
    setNotice(null);
  };

  const selectFile = (p: string) => {
    setFile(p);
    setOpenTabs((tabs) => (tabs.includes(p) ? tabs : [...tabs, p]));
    setRenamingFile(false);
  };

  const currentGenerated = wb?.files.find((f) => f.path === file);
  const currentExtra = extraFiles.find((f) => f.path === file);
  const activePath = file ? renames[file] ?? file : null;
  const activeText = currentGenerated ? (edits[currentGenerated.path] ?? currentGenerated.text) : (currentExtra?.text ?? "");
  const isEdited = !!(currentGenerated && edits[currentGenerated.path] !== undefined && edits[currentGenerated.path] !== currentGenerated.text);
  const isExcluded = !!(file && excluded.has(file));

  const findings = validation?.findings ?? wb?.validation.findings ?? [];
  const counts = validation ? countBySeverity(findings) : null;
  const blocked = validation?.blocked ?? false;
  const pending = useMemo(
    () => (wb ? workbenchToWrite(wb.files, edits, excluded, extraFiles, overwrite) : []),
    [wb, edits, excluded, extraFiles, overwrite],
  );
  const diff = useMemo(
    () => (currentGenerated?.status === "conflict" && currentGenerated.current ? lineDiff(currentGenerated.current, activeText) : null),
    [currentGenerated, activeText],
  );
  const compose = wb?.files.find((f) => f.path.endsWith("/compose.yaml") || f.path === "compose.yaml");

  const updateActiveText = (next: string) => {
    if (!file) return;
    if (currentGenerated) {
      setEdits((prev) => {
        if (next === currentGenerated.text) {
          const copy = { ...prev };
          delete copy[currentGenerated.path];
          return copy;
        }
        return { ...prev, [currentGenerated.path]: next };
      });
    } else if (currentExtra) {
      setExtraFiles((prev) => prev.map((x) => (x.path === file ? { ...x, text: next } : x)));
    }
    setWritten(null);
  };

  const resetActiveFile = () => {
    if (!currentGenerated) return;
    setEdits((prev) => {
      const copy = { ...prev };
      delete copy[currentGenerated.path];
      return copy;
    });
    setRenames((prev) => {
      const copy = { ...prev };
      delete copy[currentGenerated.path];
      return copy;
    });
  };

  const addExtraFile = () => {
    if (!wb) return;
    const clean = newFileName.trim().replace(/^\/+/, "");
    if (!clean) return;
    const full = clean.includes("/") && clean.startsWith(wb.dir) ? clean : `${wb.dir}/${clean}`;
    if (draftFiles.some((d) => d.path === full)) {
      setError(`File già presente: ${full}`);
      return;
    }
    setExtraFiles((prev) => [...prev, { path: full, text: `# File personalizzato: ${clean}\n` }]);
    setAddingFile(false);
    setNewFileName("");
    selectFile(full);
    setView("editor");
  };

  const applyRename = () => {
    if (!wb || !file) return;
    const clean = renameTarget.trim().replace(/^\/+/, "");
    if (!clean) return;
    const nextPath = clean.startsWith(wb.dir) ? clean : `${wb.dir}/${clean}`;
    if (currentGenerated) {
      setRenames((prev) => ({ ...prev, [currentGenerated.path]: nextPath }));
    } else if (currentExtra) {
      setExtraFiles((prev) => prev.map((x) => (x.path === file ? { ...x, path: nextPath } : x)));
      setFile(nextPath);
      setOpenTabs((tabs) => tabs.map((t) => (t === file ? nextPath : t)));
    }
    setRenamingFile(false);
  };

  const toggleExclude = (p: string) => {
    setExcluded((prev) => {
      const next = new Set(prev);
      if (next.has(p)) next.delete(p);
      else next.add(p);
      return next;
    });
  };

  const write = async () => {
    if (!wb || !validation) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      // Ensure overwrite paths reflect any renames too.
      const mappedOverwrite = overwrite.map((p) => renames[p] ?? p);
      const res = await api.workbenchWrite(wb.target, wb.dir, draftFiles, validation.validated_hash, mappedOverwrite, externalDir || null);
      setWritten({ files: res.written, dir: res.dir, external: res.external });
      setOverwrite([]);
      clearEdits();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const runCheck = async () => {
    if (!compose) return;
    setBusy(true);
    setCheck(null);
    try {
      setCheck(await api.composeCheck(compose.path));
    } catch (e) {
      setCheck({ ok: false, output: errorText(e), command: "docker compose config --quiet" });
    } finally {
      setBusy(false);
    }
  };

  const runOfficialTools = async () => {
    if (!wb) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.workbenchValidate(wb.target, draftFiles, true, kubeContext || null);
      setValidation(res);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const pickExternalDir = async () => {
    const picked = await open({ directory: true, title: "Scegli cartella di output autorizzata" });
    if (typeof picked === "string") {
      setExternalDir(picked);
      clearEdits();
      setWritten(null);
    }
  };

  const saveCustomLayout = async () => {
    if (!newLayoutId.trim() || !newLayoutLabel.trim()) return;
    setError(null);
    try {
      const next = await api.workbenchLayoutSave({
        id: newLayoutId.trim(),
        label: newLayoutLabel.trim(),
        description: `Layout personalizzato (${customPattern})`,
        dir_pattern: customPattern.trim(),
        builtin: false,
        mappings: {},
      });
      setLayouts(next);
      setLayoutId(newLayoutId.trim());
      setNewLayoutId("");
      setNewLayoutLabel("");
      setNotice("Layout salvato nel workspace.");
    } catch (e) {
      setError(errorText(e));
    }
  };

  const importSupportedChanges = async () => {
    if (!divergences?.can_import || !divergences.import_kind || !divergences.import_path || !onImportDraft) return;
    setBusy(true);
    setError(null);
    try {
      const draft = await api.modelImport(divergences.import_kind, divergences.import_path, "staging");
      onImportDraft(draft);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const loadGitDiff = async (path: string) => {
    setGitDiffFile(path);
    try {
      setGitDiffText(await api.workbenchGitDiff(path, externalDir || null));
    } catch (e) {
      setGitDiffText(errorText(e));
    }
  };

  const shortRel = (fullPath: string) => (wb && fullPath.startsWith(`${wb.dir}/`) ? fullPath.slice(wb.dir.length + 1) : fullPath);
  const fileFindings = activePath ? findings.filter((f) => f.file === activePath || f.file === file) : [];

  return (
    <div role="dialog" aria-modal="true" aria-label="Configuration Studio" className="fixed inset-0 z-30 flex bg-stone-900/40 p-4">
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg bg-white shadow-xl">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 px-5 py-3">
          <div>
            <h2 className="font-semibold">Configuration Studio · {title}</h2>
            <p className="text-xs text-stone-500">
              Workbench modificabile con Monaco, merge a 3 vie, validazione multilivello (L1–L5) e layout personalizzabili. Stratum non applica nulla automaticamente.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {externalDir && (
              <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900" title={externalDir}>
                Output esterno
              </span>
            )}
            <button className={button} onClick={onClose}>Chiudi</button>
          </div>
        </header>

        <div className="flex flex-wrap items-end gap-3 border-b border-stone-200 px-5 py-2.5 text-sm">
          <div role="tablist" aria-label="Destinazione" className="flex rounded border border-stone-300">
            {(Object.keys(TARGET_LABEL) as ConfigTarget[]).map((t) => (
              <button key={t} role="tab" aria-selected={options.target === t} onClick={() => set("target", t)} className={`px-3 py-1.5 ${options.target === t ? "bg-teal-700 text-white" : "hover:bg-stone-100"}`}>{TARGET_LABEL[t]}</button>
            ))}
          </div>
          {options.target !== "compose" && <label className="w-40">Namespace<input aria-label="Namespace" className={input} value={options.namespace} onChange={(e) => set("namespace", e.target.value)} /></label>}
          <label className="w-56">Registro delle immagini<input aria-label="Registro delle immagini" className={input} value={options.registry} onChange={(e) => set("registry", e.target.value)} /></label>
          <label className="w-36">Tag delle immagini<input aria-label="Tag delle immagini" className={input} value={options.tag} onChange={(e) => set("tag", e.target.value)} /></label>
          <label className="w-48">
            Profilo layout
            <select
              aria-label="Profilo layout"
              className={input}
              value={layoutId}
              onChange={(e) => {
                setLayoutId(e.target.value);
                clearEdits();
                setWritten(null);
              }}
            >
              {layouts.map((l) => (
                <option key={l.id} value={l.id}>{l.label}</option>
              ))}
              <option value="custom">Personalizzato…</option>
            </select>
          </label>
        </div>

        {error && <p role="alert" className="bg-red-50 px-5 py-2 text-sm text-red-800">{error}</p>}
        {notice && <p role="status" className="bg-emerald-50 px-5 py-2 text-sm text-emerald-900">{notice}</p>}

        {wb && (
          <div className="flex min-h-0 flex-1">
            <aside className="flex w-72 shrink-0 flex-col overflow-y-auto border-r border-stone-200">
              <div className="flex items-center justify-between border-b border-stone-200 px-3 py-2 text-xs">
                <span className="truncate font-mono text-stone-600" title={wb.dir}>{wb.dir}/</span>
                <button
                  type="button"
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-teal-700 hover:bg-teal-50"
                  onClick={() => setAddingFile((a) => !a)}
                  title="Aggiungi file all'insieme"
                >
                  <FilePlus2 aria-hidden size={13} />+ File
                </button>
              </div>
              {addingFile && (
                <div className="flex gap-1 border-b border-stone-200 bg-stone-50 p-2 text-xs">
                  <input
                    aria-label="Nome nuovo file"
                    placeholder="es. configmap.yaml"
                    className="min-w-0 flex-1 rounded border border-stone-300 bg-white px-2 py-1"
                    value={newFileName}
                    onChange={(e) => setNewFileName(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") addExtraFile(); }}
                  />
                  <button type="button" className={smallBtn} onClick={addExtraFile}>Aggiungi</button>
                </div>
              )}

              <ul aria-label="File generati">
                {wb.files.map((f) => {
                  const dirty = edits[f.path] !== undefined && edits[f.path] !== f.text;
                  const ex = excluded.has(f.path);
                  const shownPath = shortRel(renames[f.path] ?? f.path);
                  return (
                    <li key={f.path}>
                      <button
                        onClick={() => selectFile(f.path)}
                        className={`block w-full px-4 py-2 text-left text-sm ${f.path === file ? "bg-teal-50" : "hover:bg-stone-100"} ${ex ? "opacity-50 line-through" : ""}`}
                      >
                        <div className="font-mono text-xs break-all">
                          {shownPath}{dirty ? " ●" : ""}
                        </div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          <span className={`inline-block rounded px-1.5 text-xs ${STATUS_STYLE[f.status]}`}>{STATUS_LABEL[f.status]}</span>
                          {dirty && <span className="inline-block rounded bg-teal-100 px-1.5 text-xs text-teal-900">Modificato in anteprima</span>}
                          {f.status === "conflict" && f.merge_status === "clean-merge" && (
                            <span className="inline-block rounded bg-emerald-100 px-1.5 text-xs text-emerald-900">Merge 3-vie</span>
                          )}
                        </div>
                      </button>
                    </li>
                  );
                })}
                {extraFiles.map((f) => (
                  <li key={f.path}>
                    <button
                      onClick={() => selectFile(f.path)}
                      className={`block w-full px-4 py-2 text-left text-sm ${f.path === file ? "bg-teal-50" : "hover:bg-stone-100"}`}
                    >
                      <div className="font-mono text-xs break-all">{shortRel(f.path)} ●</div>
                      <span className="mt-1 inline-block rounded bg-sky-100 px-1.5 text-xs text-sky-900">Aggiunto</span>
                    </button>
                  </li>
                ))}
              </ul>

              {wb.orphans.length > 0 && (
                <div className="border-t border-stone-200 p-4 text-xs text-stone-600">
                  <p className="font-semibold">Non più generati</p>
                  <p>Restano su disco finché non li elimini da Infrastructure Studio:</p>
                  <ul className="mt-1 list-disc pl-4">{wb.orphans.map((o) => <li key={o} className="break-all">{shortRel(o)}</li>)}</ul>
                </div>
              )}

              <section aria-label="Riepilogo della generazione" className="space-y-3 border-t border-stone-200 p-4 text-xs">
                <Summary title="Valori ipotizzati o da completare" items={wb.unknowns} />
                <Summary title="Prerequisiti" items={wb.prerequisites} />
                <Summary title="Elementi non generati" items={wb.skipped.map(([a, b]) => `${a}: ${b}`)} />
              </section>
            </aside>

            <main className="flex min-w-0 flex-1 flex-col">
              {/* Workbench view tabs + static validation counters */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 px-4 py-2 text-xs">
                <div role="tablist" aria-label="Modalità workbench" className="flex flex-wrap gap-1">
                  {([
                    ["editor", "Editor Monaco", FileCode],
                    ["diff", "Diff & Merge 3-vie", GitCompare],
                    ["validation", "Validazione (L1–L5)", ShieldCheck],
                    ["layout", "Layout Designer", FolderCog],
                    ["git", "Divergenze & Git", GitBranch],
                  ] as const).map(([v, label, Icon]) => (
                    <button
                      key={v}
                      role="tab"
                      aria-selected={view === v}
                      onClick={() => setView(v)}
                      className={`inline-flex items-center gap-1 rounded px-2.5 py-1 font-medium ${view === v ? "bg-teal-700 text-white" : "bg-stone-100 text-stone-700 hover:bg-stone-200"}`}
                    >
                      <Icon aria-hidden size={13} />{label}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold">Rilievi della validazione statica:</span>
                  {SEVERITY_ORDER.map((s) => (
                    <span key={s} className="rounded bg-stone-100 px-1.5">{SEVERITY_LABEL[s]} {counts?.[s] ?? 0}</span>
                  ))}
                  {validating && <span className="text-stone-500">Verifica…</span>}
                  {blocked && <span className="text-red-800">Scrittura bloccata: possibile segreto in chiaro.</span>}
                </div>
              </div>

              {/* Open file tabs bar when in Editor / Diff mode */}
              {(view === "editor" || view === "diff") && (currentGenerated || currentExtra) && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 bg-stone-50 px-3 py-1.5 text-xs">
                  <div className="flex flex-wrap items-center gap-1">
                    {openTabs.map((t) => (
                      <button
                        key={t}
                        onClick={() => setFile(t)}
                        className={`rounded px-2 py-0.5 font-mono ${t === file ? "bg-white font-semibold shadow-sm" : "text-stone-600 hover:bg-stone-200/70"}`}
                      >
                        {shortRel(renames[t] ?? t)}{(edits[t] !== undefined && edits[t] !== wb.files.find((x) => x.path === t)?.text) ? " ●" : ""}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {renamingFile ? (
                      <>
                        <input
                          aria-label="Nuovo percorso file"
                          className="w-48 rounded border border-stone-300 bg-white px-2 py-0.5 font-mono text-xs"
                          value={renameTarget}
                          onChange={(e) => setRenameTarget(e.target.value)}
                          onKeyDown={(e) => { if (e.key === "Enter") applyRename(); if (e.key === "Escape") setRenamingFile(false); }}
                        />
                        <button type="button" className={smallBtn} onClick={applyRename}>Salva nome</button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className={smallBtn}
                        onClick={() => { setRenameTarget(shortRel(activePath ?? "")); setRenamingFile(true); }}
                      >
                        Rinomina
                      </button>
                    )}
                    {isEdited && (
                      <button type="button" className={`${smallBtn} inline-flex items-center gap-1`} onClick={resetActiveFile}>
                        <RotateCcw aria-hidden size={12} />Ripristina generato
                      </button>
                    )}
                    {file && (
                      <button type="button" className={`${smallBtn} inline-flex items-center gap-1`} onClick={() => toggleExclude(file)}>
                        <Trash2 aria-hidden size={12} />{isExcluded ? "Includi file" : "Escludi file"}
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Conflict banner (3-way actions + v1.5 compatible overwrite checkbox & line diff) */}
              {(view === "editor" || view === "diff") && currentGenerated?.status === "conflict" && (
                <div className="border-b border-amber-300 bg-amber-50 px-4 py-2 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={overwrite.includes(currentGenerated.path)}
                        onChange={(e) => setOverwrite((o) => (e.target.checked ? [...o, currentGenerated.path] : o.filter((p) => p !== currentGenerated.path)))}
                      />
                      Il file è stato modificato a mano dopo la generazione ({MERGE_STATUS_LABEL[currentGenerated.merge_status]}). Sovrascrivi con la nuova generazione
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {currentGenerated.current && (
                        <button
                          type="button"
                          className={smallBtn}
                          onClick={() => {
                            updateActiveText(currentGenerated.current!);
                            setOverwrite((o) => (o.includes(currentGenerated.path) ? o : [...o, currentGenerated.path]));
                          }}
                        >
                          Accetta locale
                        </button>
                      )}
                      <button
                        type="button"
                        className={smallBtn}
                        onClick={() => {
                          resetActiveFile();
                          setOverwrite((o) => (o.includes(currentGenerated.path) ? o : [...o, currentGenerated.path]));
                        }}
                      >
                        Accetta generato
                      </button>
                      {currentGenerated.merged && (
                        <button
                          type="button"
                          className={smallBtn}
                          onClick={() => {
                            updateActiveText(currentGenerated.merged!);
                            setOverwrite((o) => (o.includes(currentGenerated.path) ? o : [...o, currentGenerated.path]));
                          }}
                        >
                          Applica merge 3-vie{currentGenerated.conflicts > 0 ? ` (${currentGenerated.conflicts} conflitti)` : ""}
                        </button>
                      )}
                    </div>
                  </div>
                  {diff && (
                    <div className="mt-2 grid grid-cols-2 gap-2 font-mono text-xs">
                      <pre aria-label="Righe solo nel file attuale" className="max-h-32 overflow-auto rounded bg-red-50 p-2">{diff.removed.map((l) => `- ${l}`).join("\n") || "(nessuna)"}</pre>
                      <pre aria-label="Righe solo nella generazione" className="max-h-32 overflow-auto rounded bg-emerald-50 p-2">{diff.added.map((l) => `+ ${l}`).join("\n") || "(nessuna)"}</pre>
                    </div>
                  )}
                </div>
              )}

              {/* VIEW 1: Editable Monaco Editor */}
              {view === "editor" && (currentGenerated || currentExtra) && activePath && (
                <div className="flex min-h-0 flex-1 flex-col">
                  {/* Accessible mirror of full active content so screen readers and line-complete checks read full text even when Monaco virtualizes lines. */}
                  <pre className="sr-only" aria-label="Contenuto generato">{activeText}</pre>
                  {fileFindings.length > 0 && (
                    <ul className="max-h-24 overflow-y-auto border-b border-stone-200 px-4 py-1.5 text-xs">
                      {fileFindings.map((f, i) => (
                        <li key={i}>
                          <button
                            type="button"
                            className="text-left text-stone-700 hover:text-teal-700 hover:underline"
                            onClick={() => setReveal({ line: f.line || 1, nonce: Date.now() })}
                          >
                            {SEVERITY_LABEL[f.severity]} · riga {f.line}{f.rendered ? " (render)" : ""} · {f.message}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="min-h-0 flex-1">
                    <Suspense fallback={<p className="p-4 text-sm text-stone-500">Caricamento editor…</p>}>
                      <CodeEditor
                        path={`wb:${activePath}`}
                        label={`Editor configurazione ${shortRel(activePath)}`}
                        value={activeText}
                        language={languageForConfigPath(activePath)}
                        markers={fileFindings}
                        reveal={reveal}
                        onChange={updateActiveText}
                      />
                    </Suspense>
                  </div>
                </div>
              )}

              {/* VIEW 2: Monaco Side-by-Side Diff & 3-Way Merge Editor */}
              {view === "diff" && (currentGenerated || currentExtra) && activePath && (
                <div className="flex min-h-0 flex-1 flex-col">
                  <div className="flex items-center justify-between border-b border-stone-200 bg-stone-50 px-4 py-1.5 text-xs text-stone-600">
                    <span>
                      Sinistra: <strong>{currentGenerated?.current ? "File su disco (LOCAL)" : "Generato originale"}</strong> · Destra: <strong>Bozza modificabile (salvata al click su Scrivi)</strong>
                    </span>
                    <span>Hash bozza: <code className="font-mono">{validation?.validated_hash.slice(0, 12) ?? "—"}</code></span>
                  </div>
                  <div className="min-h-0 flex-1">
                    <Suspense fallback={<p className="p-4 text-sm text-stone-500">Caricamento diff…</p>}>
                      <DiffEditor
                        path={`diff:${activePath}`}
                        label={`Confronto ${shortRel(activePath)}`}
                        original={currentGenerated?.current ?? currentGenerated?.text ?? ""}
                        modified={activeText}
                        language={languageForConfigPath(activePath)}
                        onChange={updateActiveText}
                      />
                    </Suspense>
                  </div>
                </div>
              )}

              {/* VIEW 3: Multilevel Validation (Levels 1-5) */}
              {view === "validation" && (
                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 text-sm">
                  <div className="flex flex-wrap items-end justify-between gap-3 rounded border border-stone-200 bg-stone-50 p-3">
                    <div>
                      <h3 className="font-semibold">Validazione multilivello sulla bozza modificata (L1–L5)</h3>
                      <p className="text-xs text-stone-600">
                        Ogni scrittura verifica lato Rust l'hash crittografico della bozza validata (<code>{validation?.validated_hash.slice(0, 16) ?? "—"}</code>).
                      </p>
                    </div>
                    <div className="flex flex-wrap items-end gap-2">
                      {wb.target === "kubernetes" && (
                        <label className="text-xs">
                          Contesto Kubernetes (opzionale, per <code>--dry-run=server</code>)
                          <select aria-label="Contesto Kubernetes per dry-run server" className="mt-1 block rounded border border-stone-300 bg-white px-2 py-1 text-xs" value={kubeContext} onChange={(e) => setKubeContext(e.target.value)}>
                            <option value="">Solo client-side (nessun cluster)</option>
                            {contexts.map((c) => <option key={c} value={c}>{c}</option>)}
                          </select>
                        </label>
                      )}
                      <button type="button" className={button} disabled={busy} onClick={runOfficialTools}>
                        Esegui tool ufficiali (Livello 4)
                      </button>
                    </div>
                  </div>

                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-stone-200">
                        <th className="p-2">Livello</th>
                        <th className="p-2">Controllo</th>
                        <th className="p-2">Comando</th>
                        <th className="p-2">Esito</th>
                        <th className="p-2">Dettaglio</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(validation?.checks ?? []).map((c, idx) => (
                        <tr key={`${c.tool}-${idx}`} className="border-b border-stone-100">
                          <td className="p-2 font-mono">L{c.level}</td>
                          <td className="p-2 font-medium">{c.tool}</td>
                          <td className="p-2 font-mono text-stone-600">{c.command}</td>
                          <td className="p-2"><span className={`rounded px-1.5 py-0.5 font-medium ${CHECK_STYLE[c.status]}`}>{CHECK_LABEL[c.status]}</span></td>
                          <td className="p-2 text-stone-700">{c.message}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  <div>
                    <h4 className="mb-2 font-semibold">Tutti i rilievi ({findings.length})</h4>
                    {findings.length === 0 ? (
                      <p className="text-xs text-stone-600">Nessun rilievo statico sulla bozza corrente.</p>
                    ) : (
                      <ul className="space-y-1 text-xs">
                        {findings.map((f, i) => (
                          <li key={i} className="flex items-baseline gap-2 rounded border border-stone-200 px-3 py-1.5">
                            <span className="font-semibold">{SEVERITY_LABEL[f.severity]}</span>
                            <button
                              type="button"
                              className="font-mono text-teal-700 underline"
                              onClick={() => {
                                const orig = Object.entries(renames).find(([, v]) => v === f.file)?.[0] ?? f.file;
                                selectFile(orig);
                                setView("editor");
                                setReveal({ line: f.line || 1, nonce: Date.now() });
                              }}
                            >
                              {shortRel(f.file)}:{f.line}
                            </button>
                            <span>{f.message}</span>
                            <span className="ml-auto font-mono text-stone-500">[{f.rule}]</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}

              {/* VIEW 4: Layout Designer & External Repository Output */}
              {view === "layout" && (
                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 text-sm">
                  <section aria-label="Layout Designer" className="space-y-3 rounded border border-stone-200 p-4">
                    <h3 className="font-semibold">Layout Designer</h3>
                    <p className="text-xs text-stone-600">
                      Scegli un profilo predefinito oppure personalizza il percorso di destinazione con le variabili supportate. I workspace esistenti mantengono il profilo <code>legacy</code> finché non cambi scelta.
                    </p>
                    <div className="grid gap-2 md:grid-cols-2">
                      {layouts.map((l) => (
                        <div key={l.id} className={`flex items-start justify-between gap-2 rounded border p-2.5 text-xs ${layoutId === l.id ? "border-teal-700 bg-teal-50" : "border-stone-200"}`}>
                          <button type="button" className="text-left" onClick={() => { setLayoutId(l.id); clearEdits(); setWritten(null); }}>
                            <div className="font-semibold">{l.label}</div>
                            <div className="font-mono text-[11px] text-stone-600">{l.dir_pattern}</div>
                            <div className="mt-0.5 text-stone-600">{l.description}</div>
                          </button>
                          {!l.builtin && (
                            <button
                              type="button"
                              aria-label={`Elimina layout ${l.label}`}
                              className="text-red-700 hover:underline"
                              onClick={() => api.workbenchLayoutDelete(l.id).then((next) => { setLayouts(next); if (layoutId === l.id) setLayoutId("legacy"); }, (e) => setError(errorText(e)))}
                            >
                              Elimina
                            </button>
                          )}
                        </div>
                      ))}
                    </div>

                    <div className="space-y-2 border-t border-stone-200 pt-3">
                      <label className="block text-xs font-medium">
                        Pattern directory personalizzato
                        <input
                          aria-label="Pattern directory personalizzato"
                          className={`${input} font-mono`}
                          value={customPattern}
                          onChange={(e) => { setCustomPattern(e.target.value); setLayoutId("custom"); clearEdits(); }}
                        />
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {LAYOUT_VARIABLES.map((v) => (
                          <button
                            key={v}
                            type="button"
                            className="rounded border border-stone-300 bg-stone-50 px-2 py-0.5 font-mono text-xs hover:border-teal-700"
                            onClick={() => { setCustomPattern((p) => `${p.replace(/\/$/, "")}/${v}`); setLayoutId("custom"); }}
                          >
                            + {v}
                          </button>
                        ))}
                      </div>
                      <div className="flex flex-wrap items-end gap-2 pt-1">
                        <label className="w-40 text-xs">ID template<input aria-label="ID layout personalizzato" placeholder="team-gitops" className={input} value={newLayoutId} onChange={(e) => setNewLayoutId(e.target.value)} /></label>
                        <label className="w-56 text-xs">Nome template<input aria-label="Nome layout personalizzato" placeholder="GitOps Aziendale" className={input} value={newLayoutLabel} onChange={(e) => setNewLayoutLabel(e.target.value)} /></label>
                        <button type="button" className={button} disabled={!newLayoutId.trim() || !newLayoutLabel.trim()} onClick={saveCustomLayout}>Salva come template</button>
                      </div>
                    </div>

                    <div className="border-t border-stone-200 pt-3">
                      <p className="text-xs font-semibold">Anteprima percorsi risolti ({wb.files.length} file)</p>
                      <ul className="mt-1 space-y-0.5 font-mono text-xs text-stone-700">
                        {draftFiles.map((d) => <li key={d.path}>{d.path}</li>)}
                      </ul>
                    </div>
                  </section>

                  <section aria-label="Cartella di output esterna" className="space-y-2 rounded border border-stone-200 p-4">
                    <h3 className="font-semibold">Repository / cartella di output esterna (opzionale)</h3>
                    <p className="text-xs text-stone-600">
                      Esporta la configurazione validata in un repository applicativo o infrastrutturale esterno senza spostare i file interni del workspace Stratum.
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        aria-label="Cartella di output esterna"
                        placeholder="Vuoto = scrivi nel workspace Stratum"
                        className="min-w-0 flex-1 rounded border border-stone-300 px-2 py-1.5 font-mono text-xs"
                        value={externalDir}
                        onChange={(e) => { setExternalDir(e.target.value); clearEdits(); setWritten(null); }}
                      />
                      <button type="button" className={button} onClick={pickExternalDir}>Sfoglia…</button>
                      {externalDir && <button type="button" className={button} onClick={() => setExternalDir("")}>Usa workspace</button>}
                    </div>
                  </section>
                </div>
              )}

              {/* VIEW 5: Source of Truth Divergences & Read-Only Git */}
              {view === "git" && (
                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 text-sm">
                  <section aria-label="Source of truth e divergenze" className="space-y-3 rounded border border-stone-200 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="font-semibold">Source of Truth & Divergenze</h3>
                        <p className="text-xs text-stone-600">{divergences?.roundtrip_note ?? "Confronto fra modello architetturale e configurazioni su disco."}</p>
                      </div>
                      <div className="flex gap-2">
                        <button type="button" className={smallBtn} onClick={loadDivergencesAndGit}>Aggiorna</button>
                        {divergences?.can_import && onImportDraft && (
                          <button type="button" className={button} disabled={busy} onClick={importSupportedChanges}>
                            Importa modifiche supportate ({divergences.import_kind})
                          </button>
                        )}
                      </div>
                    </div>
                    {divergences && (
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-stone-200">
                            <th className="p-2">File</th>
                            <th className="p-2">Stato</th>
                            <th className="p-2">Origine</th>
                            <th className="p-2">Azioni</th>
                          </tr>
                        </thead>
                        <tbody>
                          {divergences.items.map((item) => (
                            <tr key={item.path} className="border-b border-stone-100">
                              <td className="p-2 font-mono">{shortRel(item.path)}</td>
                              <td className="p-2 font-medium">{DIVERGENCE_LABEL[item.state]}</td>
                              <td className="p-2 text-stone-600">{item.summary}</td>
                              <td className="p-2">
                                <div className="flex flex-wrap gap-1">
                                  <button type="button" className={smallBtn} onClick={() => { selectFile(item.path); setView("diff"); }}>Riconcilia</button>
                                  {(item.state === "conflict" || item.state === "local-customized" || item.state === "clean-merge") && (
                                    <>
                                      <button
                                        type="button"
                                        className={smallBtn}
                                        onClick={() => {
                                          setOverwrite((o) => (o.includes(item.path) ? o : [...o, item.path]));
                                          selectFile(item.path);
                                          setView("editor");
                                          setNotice("Impostato per mantenere l'architettura (sovrascrittura esplicita abilitata).");
                                        }}
                                      >
                                        Mantieni architettura
                                      </button>
                                      <button
                                        type="button"
                                        className={smallBtn}
                                        onClick={() => {
                                          setOverwrite((o) => o.filter((p) => p !== item.path));
                                          setNotice("Configurazione su disco preservata (non sarà sovrascritta).");
                                        }}
                                      >
                                        Mantieni configurazione
                                      </button>
                                    </>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </section>

                  <section aria-label="Stato Git sola lettura" className="space-y-3 rounded border border-stone-200 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="font-semibold">Git (sola lettura)</h3>
                        <p className="text-xs text-stone-600">Nessun commit, push o merge automatico: ispezione stato, diff e cronologia.</p>
                      </div>
                      {gitInfo?.is_repo && <span className="rounded bg-stone-100 px-2 py-0.5 font-mono text-xs">branch: {gitInfo.branch}</span>}
                    </div>
                    {!gitInfo ? (
                      <p className="text-xs text-stone-500">Lettura stato Git…</p>
                    ) : !gitInfo.git_available ? (
                      <p className="text-xs text-stone-600">Git non trovato nel PATH.</p>
                    ) : !gitInfo.is_repo ? (
                      <p className="text-xs text-stone-600">La cartella corrente ({gitInfo.root}) non è un repository Git.</p>
                    ) : (
                      <div className="space-y-3 text-xs">
                        {gitInfo.suggested_commit_message && (
                          <div className="flex items-center justify-between gap-2 rounded bg-stone-50 px-3 py-2">
                            <span>Messaggio di commit suggerito: <code className="font-mono">{gitInfo.suggested_commit_message}</code></span>
                            <button
                              type="button"
                              className={smallBtn}
                              onClick={() => navigator.clipboard?.writeText(gitInfo.suggested_commit_message).then(() => setNotice("Messaggio di commit copiato."))}
                            >
                              Copia messaggio
                            </button>
                          </div>
                        )}
                        <div className="grid gap-3 md:grid-cols-2">
                          <div>
                            <p className="mb-1 font-semibold">File modificati ({gitInfo.files.length})</p>
                            {gitInfo.files.length === 0 ? (
                              <p className="text-stone-500">Working tree pulito.</p>
                            ) : (
                              <ul className="max-h-40 space-y-1 overflow-y-auto">
                                {gitInfo.files.map((gf) => (
                                  <li key={`${gf.code}-${gf.path}`}>
                                    <button type="button" className="w-full rounded px-2 py-1 text-left font-mono hover:bg-teal-50" onClick={() => loadGitDiff(gf.path)}>
                                      <span className="mr-2 font-semibold">{gf.code}</span>{gf.path}
                                    </button>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                          <div>
                            <p className="mb-1 font-semibold">Ultimi commit ({gitInfo.commits.length})</p>
                            <ul className="max-h-40 space-y-1 overflow-y-auto">
                              {gitInfo.commits.map((c) => (
                                <li key={c.short_hash} className="truncate font-mono">
                                  <span className="text-teal-700">{c.short_hash}</span> · {c.date} · {c.subject}
                                </li>
                              ))}
                            </ul>
                          </div>
                        </div>
                        {gitDiffFile && (
                          <div>
                            <p className="mb-1 font-semibold">Diff di <code>{gitDiffFile}</code></p>
                            <pre className="max-h-48 overflow-auto rounded border border-stone-200 bg-stone-50 p-2 font-mono text-[11px]">{gitDiffText || "(nessuna differenza tracciata; file non tracciato)"}</pre>
                          </div>
                        )}
                      </div>
                    )}
                  </section>
                </div>
              )}

              <footer className="flex flex-wrap items-center gap-3 border-t border-stone-200 px-4 py-3 text-sm">
                <button className={primary} disabled={busy || previewLoading || validating || validationStale || blocked || pending.length === 0} onClick={write}>
                  {pending.length
                    ? externalDir
                      ? `Scrivi ${pending.length} file nella cartella esterna`
                      : `Scrivi ${pending.length} file nel workspace`
                    : "Nessun file da scrivere"}
                </button>
                {written && (
                  <span role="status" className="text-emerald-800">
                    {written.files.length} file scritti in {written.dir}.
                    {written.files[0] && !written.external && written.dir.startsWith("infrastructure/") && (
                      <button className="ml-2 text-teal-700 underline" onClick={() => onReveal(written.files.find((w) => !w.endsWith("README.md")) ?? written.files[0])}>
                        Apri in Infrastructure Studio
                      </button>
                    )}
                  </span>
                )}
                {compose && compose.status === "unchanged" && !externalDir && wb.dir.startsWith("infrastructure/") && (
                  <button className={button} disabled={busy} onClick={runCheck}>Valida con docker compose config</button>
                )}
                {check && (
                  <span role="status" aria-label="Esito docker compose config" className={check.ok ? "text-emerald-800" : "text-red-800"}>
                    {check.ok ? "docker compose config: nessun errore" : `docker compose config: ${check.output}`}
                  </span>
                )}
              </footer>
            </main>
          </div>
        )}
      </div>
    </div>
  );
}

function Summary({ title, items }: { title: string; items: string[] }) {
  return (
    <div>
      <p className="font-semibold">{title}</p>
      {items.length ? <ul className="mt-1 list-disc space-y-1 pl-4 text-stone-700">{items.map((i) => <li key={i}>{i}</li>)}</ul> : <p className="text-stone-500">nessuno</p>}
    </div>
  );
}

/** Import into a draft AS-IS view: the source is read in place, the draft opens in the editor. */
export function ImportModel({ onClose, onDraft }: { onClose: () => void; onDraft: (d: ImportDraft) => void }) {
  const [kind, setKind] = useState<ImportKind>("compose");
  const [path, setPath] = useState("");
  const [environment, setEnvironment] = useState("dev");
  const [draft, setDraft] = useState<ImportDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const browse = async () => {
    const picked = await open(kind === "helm" ? { directory: true, title: "Cartella del chart" } : { title: "File da importare", filters: [{ name: kind === "terraform-plan" ? "JSON" : "YAML", extensions: kind === "terraform-plan" ? ["json"] : ["yaml", "yml"] }] });
    if (typeof picked === "string") setPath(picked);
  };
  const read = async () => {
    setBusy(true);
    setError(null);
    setDraft(null);
    try {
      setDraft(await api.modelImport(kind, path.trim(), environment));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div role="dialog" aria-modal="true" aria-label="Importa nel modello" className="fixed inset-0 z-30 flex items-start justify-center bg-stone-900/40 p-10">
      <div className="w-full max-w-2xl rounded-lg bg-white p-6 shadow-xl">
        <h2 className="font-semibold">Importa in una vista AS-IS</h2>
        <p className="mt-1 text-sm text-stone-600">Il file viene letto dove si trova e non viene copiato nel workspace. Le relazioni nascono solo da riferimenti espliciti; valori delle variabili e dei Secret non vengono letti né salvati. La vista si apre nell'editor e va salvata a mano.</p>
        <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
          <label>Fonte<select aria-label="Fonte" className={input} value={kind} onChange={(e) => { setKind(e.target.value as ImportKind); setDraft(null); }}>{(Object.keys(IMPORT_LABEL) as ImportKind[]).map((k) => <option key={k} value={k}>{IMPORT_LABEL[k]}</option>)}</select></label>
          <label>Ambiente<select aria-label="Ambiente" className={input} value={environment} onChange={(e) => setEnvironment(e.target.value)}>{["lab", "dev", "staging", "prod"].map((e) => <option key={e}>{e}</option>)}</select></label>
          <label className="col-span-2">Percorso<div className="flex gap-2"><input aria-label="Percorso" className={input} value={path} onChange={(e) => { setPath(e.target.value); setDraft(null); }} placeholder={kind === "helm" ? "cartella con Chart.yaml" : "file"} /><button type="button" className={`${button} mt-1`} onClick={browse}>Sfoglia…</button></div></label>
        </div>
        {error && <p role="alert" className="mt-3 text-sm text-red-800">{error}</p>}
        {draft && (
          <div role="region" aria-label="Anteprima dell'import" className="mt-4 rounded border border-stone-200 p-3 text-sm">
            <p><strong>{draft.imported}</strong> elementi, <strong>{draft.relationships}</strong> relazioni.</p>
            {draft.skipped.length > 0 && <p className="mt-1 text-stone-600">Non importati: {draft.skipped.join(", ")}</p>}
            {draft.warnings.length > 0 && <ul className="mt-2 list-disc pl-5 text-amber-900">{draft.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
          </div>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <button className={button} onClick={onClose}>Annulla</button>
          {draft ? <button className={primary} onClick={() => onDraft(draft)}>Apri nell'editor</button> : <button className={primary} disabled={busy || !path.trim()} onClick={read}>Leggi</button>}
        </div>
      </div>
    </div>
  );
}
