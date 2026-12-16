import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { api, errorText } from "../api";
import {
  countBySeverity, groupFiles, KIND_LABEL, languageOf, markersFor, newFileProblem, ROOT, SEVERITY_LABEL, SEVERITY_ORDER, shortPath,
  type Analysis, type Lint, type Listing, type TemplateInfo, type TfBlock,
} from "../lib/infra";
import { ExternalLink } from "./ExternalLink";
import { TerraformGraph } from "./TerraformGraph";

const CodeEditor = lazy(() => import("./CodeEditor"));

interface Buffer {
  text: string;
  saved: string;
  /** `null` until the file exists on disk. */
  revision: string | null;
}

type Tab = "source" | "render" | "module";

const button = "rounded border border-stone-300 bg-white px-3 py-1.5 text-sm hover:border-teal-700 disabled:opacity-40";
const SEVERITY_STYLE: Record<Lint["severity"], string> = {
  critical: "bg-red-700 text-white",
  error: "bg-red-100 text-red-800",
  warning: "bg-amber-100 text-amber-900",
  info: "bg-stone-200 text-stone-700",
};

const isDirty = (b: Buffer) => b.revision === null || b.text !== b.saved;

export function Infrastructure({ target }: { target?: { path: string; nonce: number } | null } = {}) {
  const [listing, setListing] = useState<Listing | null>(null);
  const [buffers, setBuffers] = useState<Record<string, Buffer>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [tab, setTab] = useState<Tab>("source");
  const [renderTemplate, setRenderTemplate] = useState<string | null>(null);
  const [reveal, setReveal] = useState<{ line: number; nonce: number } | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmReload, setConfirmReload] = useState(false);
  const [dialog, setDialog] = useState<"new" | "template" | null>(null);

  const refreshList = useCallback(() => api.infraList().then(setListing, (e) => setErrors([errorText(e)])), []);
  useEffect(() => {
    refreshList();
  }, [refreshList]);

  const dirtyPaths = Object.entries(buffers).filter(([, b]) => isDirty(b)).map(([p]) => p);
  useEffect(() => {
    if (!dirtyPaths.length) return;
    const guard = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirtyPaths.length]);

  // Unsaved buffers take part in the analysis of the unit they belong to.
  const overrides = useMemo(() => Object.fromEntries(Object.entries(buffers).filter(([, b]) => isDirty(b)).map(([p, b]) => [p, b.text])), [buffers]);
  useEffect(() => {
    if (!open || !buffers[open]) return;
    let active = true;
    setAnalyzing(true);
    const timer = setTimeout(() => {
      api.infraAnalyze(open, overrides).then(
        (a) => {
          if (!active) return;
          setAnalysis(a);
          setAnalyzing(false);
          setRenderTemplate((t) => (t && a.rendered.some((r) => r.template === t) ? t : a.rendered[0]?.template ?? null));
        },
        (e) => {
          if (!active) return;
          setAnalysis(null);
          setAnalyzing(false);
          setErrors([errorText(e)]);
        },
      );
    }, 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
    // `buffers[open]` presence is what matters, its text is in `overrides`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, overrides, !!(open && buffers[open])]);

  const openFile = async (path: string, line?: number) => {
    setErrors([]);
    setConfirmReload(false);
    if (!buffers[path]) {
      try {
        const f = await api.infraRead(path);
        setBuffers((b) => ({ ...b, [path]: { text: f.text, saved: f.text, revision: f.revision } }));
      } catch (e) {
        setErrors([errorText(e)]);
        return;
      }
    }
    if (path !== open) setAnalysis(null);
    setOpen(path);
    setTab("source");
    if (line) setReveal({ line, nonce: Date.now() });
  };

  // Opened from elsewhere (Configuration Studio): reload the listing and the file from disk,
  // unless the editor holds unsaved changes to it.
  useEffect(() => {
    if (!target) return;
    refreshList();
    api.infraRead(target.path).then(
      (f) => {
        setBuffers((b) => (b[target.path] && isDirty(b[target.path]) ? b : { ...b, [target.path]: { text: f.text, saved: f.text, revision: f.revision } }));
        setAnalysis(null);
        setOpen(target.path);
        setTab("source");
      },
      (e) => setErrors([errorText(e)]),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target?.nonce]);

  const goto = (f: Lint) => {
    if (f.rendered) {
      setTab("render");
      setRenderTemplate(f.file);
      setReveal({ line: Math.max(f.line, 1), nonce: Date.now() });
    } else {
      openFile(f.file, Math.max(f.line, 1));
    }
  };

  const save = async () => {
    if (!open) return;
    const b = buffers[open];
    setSaving(true);
    setErrors([]);
    try {
      const revision = await api.infraSave({ path: open, text: b.text, base_revision: b.revision });
      setBuffers((all) => ({ ...all, [open]: { text: b.text, saved: b.text, revision } }));
      setNotice(`Salvato ${open}`);
      refreshList();
    } catch (e) {
      setErrors(Array.isArray(e) ? e.map(String) : [errorText(e)]);
    } finally {
      setSaving(false);
    }
  };

  const reload = async () => {
    if (!open) return;
    const b = buffers[open];
    if (isDirty(b) && !confirmReload) {
      setConfirmReload(true);
      return;
    }
    setConfirmReload(false);
    if (b.revision === null) {
      // Never saved: discarding removes the draft.
      setBuffers(({ [open]: _, ...rest }) => rest);
      setOpen(null);
      setAnalysis(null);
      return;
    }
    try {
      const f = await api.infraRead(open);
      setBuffers((all) => ({ ...all, [open]: { text: f.text, saved: f.text, revision: f.revision } }));
      setErrors([]);
    } catch (e) {
      setErrors([errorText(e)]);
    }
  };

  const buffer = open ? buffers[open] : undefined;
  const findings = analysis?.findings ?? [];
  const counts = countBySeverity(findings);
  const rendered = analysis?.rendered.find((r) => r.template === renderTemplate);
  const allPaths = [...new Set([...(listing?.files.map((f) => f.path) ?? []), ...Object.keys(buffers)])];
  const drafts = Object.entries(buffers).filter(([p, b]) => b.revision === null && !listing?.files.some((f) => f.path === p)).map(([p]) => p);
  const groups = groupFiles(listing?.files ?? []);

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 bg-white px-5 py-3">
        <div>
          <h1 className="font-semibold">Infrastructure Studio</h1>
          <p className="text-xs text-stone-500">Kubernetes · Helm · Terraform · Rancher Fleet. Analisi statica e render locali: nessun comando, nessun cluster, nessun cloud.</p>
        </div>
        <div className="flex gap-2">
          <button className={button} onClick={() => { setNotice(null); refreshList(); }} title="Rilegge i file dal disco (es. dopo git pull)">Aggiorna</button>
          <button className={button} onClick={() => setDialog("new")}>Nuovo file</button>
          <button className={button} onClick={() => setDialog("template")}>Da template…</button>
        </div>
      </header>
      {listing && listing.blocked.length > 0 && (
        <div role="alert" className="border-b border-red-200 bg-red-50 px-5 py-2 text-sm text-red-900">
          <strong>File che non devono stare nel workspace</strong> (non mostrati, da rimuovere a mano):
          <ul className="ml-5 list-disc">{listing.blocked.map((b) => <li key={b} className="break-all">{b}</li>)}</ul>
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        <aside className="w-72 shrink-0 overflow-y-auto border-r border-stone-200 bg-white py-2 text-sm" aria-label="File infrastruttura">
          {drafts.length > 0 && (
            <section className="mb-2">
              <h2 className="px-4 py-1 text-xs font-semibold tracking-wide text-stone-500 uppercase">Bozze non salvate</h2>
              {drafts.map((p) => <FileButton key={p} label={p.slice(ROOT.length + 1)} active={p === open} dirty onClick={() => openFile(p)} />)}
            </section>
          )}
          {groups.map((g) => (
            <section key={g.kind} className="mb-2">
              <h2 className="px-4 py-1 text-xs font-semibold tracking-wide text-stone-500 uppercase">{KIND_LABEL[g.kind]}</h2>
              {g.units.map((u) =>
                u.files.length === 1 && u.files[0].path === u.unit ? (
                  <FileButton key={u.unit} label={u.label} active={u.unit === open} dirty={!!buffers[u.unit] && isDirty(buffers[u.unit])} onClick={() => openFile(u.unit)} />
                ) : (
                  <div key={u.unit} className="mb-1">
                    <div className="px-4 pt-1 font-medium text-stone-700">{u.label}</div>
                    {u.files.map((f) => <FileButton key={f.path} indent label={shortPath(f.path, u.unit)} active={f.path === open} dirty={!!buffers[f.path] && isDirty(buffers[f.path])} onClick={() => openFile(f.path)} />)}
                  </div>
                ),
              )}
            </section>
          ))}
          {listing && !listing.files.length && !drafts.length && <p className="px-4 py-3 text-stone-500">Nessun file in {ROOT}/. Parti da un template o crea un file.</p>}
        </aside>

        <main className="flex min-w-0 flex-1 flex-col">
          {errors.length > 0 && (
            <div role="alert" className="max-h-36 overflow-y-auto border-b border-red-200 bg-red-50 px-5 py-2 text-sm text-red-900">
              <ul>{errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
            </div>
          )}
          {notice && !errors.length && <p role="status" className="border-b border-teal-100 bg-teal-50 px-5 py-1.5 text-sm text-teal-900">{notice}</p>}
          {!open || !buffer ? (
            <Intro onTemplate={() => setDialog("template")} />
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 bg-white px-4 py-2">
                <div className="min-w-0">
                  <div className="truncate font-mono text-sm" title={open}>{open}{isDirty(buffer) && <span className="ml-2 text-amber-700" aria-label="modificato">●</span>}</div>
                  {analysis && <div className="text-xs text-stone-500">{KIND_LABEL[analysis.kind]} · unità {analysis.unit.slice(ROOT.length + 1)}</div>}
                </div>
                <div className="flex items-center gap-2">
                  {confirmReload && <span className="text-sm text-amber-800">{buffer.revision === null ? "Scartare la bozza?" : "Scartare le modifiche?"}</span>}
                  <button className={button} onClick={reload}>{confirmReload ? "Conferma" : buffer.revision === null ? "Scarta bozza" : "Ricarica dal disco"}</button>
                  <button className="rounded bg-teal-700 px-4 py-1.5 text-sm font-medium text-white disabled:opacity-40" onClick={save} disabled={saving || !isDirty(buffer)}>
                    {saving ? "Salvataggio…" : "Salva"}
                  </button>
                </div>
              </div>
              <div className="flex gap-1 border-b border-stone-200 bg-stone-50 px-4 pt-1" role="tablist" aria-label="Vista file">
                <TabButton active={tab === "source"} onClick={() => setTab("source")}>Sorgente</TabButton>
                {analysis?.kind === "helm" && <TabButton active={tab === "render"} onClick={() => setTab("render")}>Render ({analysis.rendered.length})</TabButton>}
                {analysis?.kind === "terraform" && <TabButton active={tab === "module"} onClick={() => setTab("module")}>Modulo e dipendenze</TabButton>}
              </div>
              <div className="min-h-0 flex-1">
                <Suspense fallback={<p className="p-4 text-sm text-stone-500">Caricamento editor…</p>}>
                  {tab === "source" && (
                    <CodeEditor
                      path={open}
                      label={`Sorgente ${open}`}
                      value={buffer.text}
                      language={languageOf(open)}
                      markers={markersFor(findings, open)}
                      reveal={reveal}
                      onChange={(text) => {
                        setNotice(null);
                        setBuffers((all) => (all[open] && all[open].text !== text ? { ...all, [open]: { ...all[open], text } } : all));
                      }}
                    />
                  )}
                  {tab === "render" && analysis?.kind === "helm" && (
                    <div className="flex h-full flex-col">
                      <div className="flex items-center gap-2 border-b border-stone-200 px-4 py-2 text-sm">
                        <label>Template <select aria-label="Template renderizzato" className="ml-1 rounded border border-stone-300 px-2 py-1" value={renderTemplate ?? ""} onChange={(e) => setRenderTemplate(e.target.value)}>
                          {analysis.rendered.map((r) => <option key={r.template} value={r.template}>{shortPath(r.template, analysis.unit)}</option>)}
                        </select></label>
                        <span className="text-xs text-stone-500">Release «release-name», namespace «default», Kubernetes 1.33. Sola lettura; lookup restituisce vuoto come in helm template.</span>
                      </div>
                      <div className="min-h-0 flex-1">
                        {rendered ? (
                          <CodeEditor path={`render:${rendered.template}`} label={`Render ${rendered.template}`} value={rendered.text} language="yaml" readOnly markers={findings.filter((f) => f.rendered && f.file === rendered.template)} reveal={reveal} />
                        ) : (
                          <p className="p-4 text-sm text-stone-500">Nessun output: controlla gli errori di render.</p>
                        )}
                      </div>
                    </div>
                  )}
                  {tab === "module" && analysis?.module && (
                    <div className="grid h-full min-h-0 grid-cols-[minmax(0,1fr)_22rem]">
                      <TerraformGraph module={analysis.module} onPick={(b) => openFile(b.file, b.line)} />
                      <section className="overflow-y-auto border-l border-stone-200 bg-white p-3 text-sm" aria-label="Blocchi del modulo">
                        <dl className="mb-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                          <dt className="text-stone-500">Terraform</dt><dd>{analysis.module.required_version ?? "non vincolato"}</dd>
                          <dt className="text-stone-500">Backend</dt><dd>{analysis.module.backend ?? "locale (state fuori dal workspace)"}</dd>
                          <dt className="text-stone-500">Provider</dt><dd>{analysis.module.providers.map(([n, , v]) => `${n} ${v || "(nessun vincolo)"}`).join(", ") || "—"}</dd>
                        </dl>
                        <BlockList blocks={analysis.module.blocks} unit={analysis.unit} onPick={(b) => openFile(b.file, b.line)} />
                      </section>
                    </div>
                  )}
                </Suspense>
              </div>
              <section className="h-48 shrink-0 overflow-y-auto border-t border-stone-200 bg-white" aria-label="Risultati analisi">
                <div className="sticky top-0 flex items-center gap-3 border-b border-stone-100 bg-white px-4 py-1.5 text-xs">
                  <strong className="text-sm">Analisi</strong>
                  {analyzing ? <span role="status">in corso…</span> : SEVERITY_ORDER.map((s) => <span key={s}>{SEVERITY_LABEL[s]}: {counts[s]}</span>)}
                  <span className="ml-auto text-stone-500">Regole statiche: non sostituiscono plan, test in laboratorio o review umana.</span>
                </div>
                {!analyzing && analysis && !findings.length && <p className="px-4 py-2 text-sm text-stone-600">Nessun rilievo.</p>}
                <ul>
                  {findings.map((f, i) => (
                    <li key={i}>
                      <button onClick={() => goto(f)} className="flex w-full items-start gap-2 px-4 py-1 text-left text-sm hover:bg-stone-100">
                        <span className={`mt-0.5 w-16 shrink-0 rounded px-1.5 text-center text-xs ${SEVERITY_STYLE[f.severity]}`}>{SEVERITY_LABEL[f.severity]}</span>
                        <span className="min-w-0 flex-1">{f.message}</span>
                        <span className="shrink-0 font-mono text-xs text-stone-500">{shortPath(f.file, analysis?.unit ?? "")}{f.line ? `:${f.line}` : ""}{f.rendered ? " (render)" : ""}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            </>
          )}
        </main>
      </div>
      {dialog === "new" && (
        <NewFileDialog
          existing={allPaths}
          onCancel={() => setDialog(null)}
          onCreate={(path) => {
            setDialog(null);
            setBuffers((b) => ({ ...b, [path]: { text: "", saved: "", revision: null } }));
            setAnalysis(null);
            setOpen(path);
            setTab("source");
          }}
        />
      )}
      {dialog === "template" && (
        <TemplateDialog
          onCancel={() => setDialog(null)}
          onCreated={async (paths) => {
            setDialog(null);
            setNotice(`Creati ${paths.length} file`);
            await refreshList();
            const main = paths.find((p) => /\/(values\.yaml|main\.tf|fleet\.yaml)$/.test(p)) ?? paths.find((p) => !p.endsWith(".helmignore")) ?? paths[0];
            openFile(main);
          }}
        />
      )}
    </div>
  );
}

function FileButton({ label, active, dirty, indent, onClick }: { label: string; active: boolean; dirty?: boolean; indent?: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} title={label} className={`block w-full truncate py-1 text-left font-mono text-xs ${indent ? "pr-4 pl-7" : "px-4"} ${active ? "bg-teal-50 text-teal-900" : "hover:bg-stone-100"}`}>
      {label}{dirty && <span className="ml-1 text-amber-700">●</span>}
    </button>
  );
}

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button role="tab" aria-selected={active} onClick={onClick} className={`rounded-t px-3 py-1.5 text-sm ${active ? "bg-white font-semibold" : "text-stone-600"}`}>{children}</button>;
}

function BlockList({ blocks, unit, onPick }: { blocks: TfBlock[]; unit: string; onPick: (b: TfBlock) => void }) {
  const kinds: TfBlock["kind"][] = ["provider", "module", "resource", "data", "variable", "local", "output"];
  return (
    <>
      {kinds.map((k) => {
        const items = blocks.filter((b) => b.kind === k);
        if (!items.length) return null;
        return (
          <div key={k} className="mb-2">
            <h3 className="text-xs font-semibold tracking-wide text-stone-500 uppercase">{k} ({items.length})</h3>
            <ul>
              {items.map((b) => (
                <li key={b.address}>
                  <button onClick={() => onPick(b)} className="w-full rounded px-1 py-0.5 text-left hover:bg-stone-100" title={b.refs.length ? `usa: ${b.refs.join(", ")}` : undefined}>
                    <span className="font-mono text-xs">{b.address}</span>
                    <span className="ml-1 text-xs text-stone-400">{shortPath(b.file, unit)}:{b.line}{b.refs.length ? ` · ${b.refs.length} dip.` : ""}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </>
  );
}

function Intro({ onTemplate }: { onTemplate: () => void }) {
  return (
    <div className="max-w-2xl space-y-3 p-8 text-sm text-stone-700">
      <h2 className="text-lg font-semibold text-stone-900">File di infrastruttura nel workspace</h2>
      <p>I sorgenti stanno in <code className="font-mono">{ROOT}/</code> come file normali, versionabili con Git e usabili dagli strumenti reali. Stratum li analizza senza eseguire nulla:</p>
      <ul className="ml-5 list-disc space-y-1">
        <li><strong>Kubernetes</strong>: probe, limiti di memoria, tag delle immagini, sicurezza dei container, Service che non selezionano nessun pod (503), backend degli Ingress.</li>
        <li><strong>Helm</strong>: render locale dei template con i values (anche non salvati) e le stesse regole sul risultato.</li>
        <li><strong>Terraform</strong>: blocchi del modulo, grafo delle dipendenze, versioni, backend e locking dello state, database e security group esposti.</li>
        <li><strong>Rancher Fleet</strong>: struttura di fleet.yaml e selettori dei cluster.</li>
      </ul>
      <p>Il salvataggio rifiuta segreti in chiaro; state, plan, tfvars, chiavi e file .env non sono ammessi.</p>
      <button className={button} onClick={onTemplate}>Parti da un template</button>
    </div>
  );
}

function Modal({ title, children, onCancel }: { title: string; children: React.ReactNode; onCancel: () => void }) {
  return (
    <div className="fixed inset-0 z-30 flex items-start justify-center bg-black/30 pt-24" onMouseDown={onCancel} onKeyDown={(e) => e.key === "Escape" && onCancel()}>
      <div role="dialog" aria-modal="true" aria-label={title} className="w-[560px] rounded-lg bg-white p-5 shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <h2 className="mb-3 font-semibold">{title}</h2>
        {children}
      </div>
    </div>
  );
}

function NewFileDialog({ existing, onCreate, onCancel }: { existing: string[]; onCreate: (path: string) => void; onCancel: () => void }) {
  const [path, setPath] = useState(`${ROOT}/kubernetes/`);
  const problem = newFileProblem(path, existing);
  const normalized = path.trim().replace(/\\/g, "/");
  return (
    <Modal title="Nuovo file" onCancel={onCancel}>
      <form onSubmit={(e) => { e.preventDefault(); if (!problem) onCreate(normalized); }}>
        <label className="block text-sm">Percorso<input autoFocus aria-label="Percorso nuovo file" className="mt-1 w-full rounded border border-stone-300 px-2 py-1.5 font-mono text-sm" value={path} onChange={(e) => setPath(e.target.value)} /></label>
        <p className="mt-1 text-xs text-stone-500">Es. {ROOT}/kubernetes/api.yaml, {ROOT}/terraform/rete/main.tf. Il file viene scritto al primo salvataggio.</p>
        {problem && <p className="mt-2 text-sm text-amber-800">{problem}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className={button} onClick={onCancel}>Annulla</button>
          <button type="submit" className="rounded bg-teal-700 px-4 py-1.5 text-sm font-medium text-white disabled:opacity-40" disabled={!!problem}>Crea</button>
        </div>
      </form>
    </Modal>
  );
}

function TemplateDialog({ onCreated, onCancel }: { onCreated: (paths: string[]) => void; onCancel: () => void }) {
  const [templates, setTemplates] = useState<TemplateInfo[]>([]);
  const [id, setId] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.infraTemplates().then((t) => {
      setTemplates(t);
      setId((current) => current || t[0]?.id || "");
    }, (e) => setError(errorText(e)));
  }, []);
  const chosen = templates.find((t) => t.id === id);
  const valid = /^[a-z][a-z0-9-]{0,49}$/.test(name) && !name.endsWith("-");
  return (
    <Modal title="Nuovo da template" onCancel={onCancel}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          api.infraTemplateCreate(id, name).then(onCreated, (err) => setError(errorText(err)));
        }}
      >
        <fieldset className="space-y-1">
          <legend className="sr-only">Template</legend>
          {templates.map((t) => (
            <label key={t.id} className={`flex cursor-pointer gap-2 rounded border p-2 text-sm ${t.id === id ? "border-teal-600 bg-teal-50" : "border-stone-200"}`}>
              <input type="radio" name="template" checked={t.id === id} onChange={() => setId(t.id)} />
              <span><strong>{t.title}</strong><span className="block text-xs text-stone-600">{t.description}</span></span>
            </label>
          ))}
        </fieldset>
        <label className="mt-3 block text-sm">Nome<input aria-label="Nome" className="mt-1 w-full rounded border border-stone-300 px-2 py-1.5 font-mono text-sm" placeholder="orders-api" value={name} onChange={(e) => setName(e.target.value)} /></label>
        {chosen && <p className="mt-1 text-xs text-stone-500">Destinazione: {ROOT}/{chosen.target}/{name || "<nome>"}/. Nessun file esistente viene sovrascritto.</p>}
        {chosen && chosen.sources.length > 0 && (
          <p className="mt-2 text-xs text-stone-500">Fonti: {chosen.sources.map((s, i) => <span key={s}>{i > 0 && " · "}<ExternalLink href={s}>{new URL(s).hostname}</ExternalLink></span>)}</p>
        )}
        {error && <p role="alert" className="mt-2 text-sm text-red-800">{error}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className={button} onClick={onCancel}>Annulla</button>
          <button type="submit" className="rounded bg-teal-700 px-4 py-1.5 text-sm font-medium text-white disabled:opacity-40" disabled={!valid || !id}>Crea file</button>
        </div>
      </form>
    </Modal>
  );
}
