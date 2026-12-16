import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useMemo, useState } from "react";
import { api, errorText } from "../api";
import { defaultOptions, IMPORT_LABEL, lineDiff, STATUS_LABEL, TARGET_LABEL, toWrite, type ComposeCheck, type ConfigOptions, type ConfigTarget, type Generation, type ImportDraft, type ImportKind } from "../lib/config";
import { countBySeverity, SEVERITY_LABEL, SEVERITY_ORDER } from "../lib/infra";

const button = "rounded border border-stone-300 bg-white px-3 py-1.5 text-sm hover:border-teal-700 disabled:opacity-40";
const primary = "rounded bg-teal-700 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-40";
const input = "mt-1 w-full rounded border border-stone-300 px-2 py-1 text-sm";
const STATUS_STYLE: Record<string, string> = { new: "bg-sky-100 text-sky-900", unchanged: "bg-stone-100 text-stone-700", update: "bg-teal-100 text-teal-900", conflict: "bg-amber-200 text-amber-950" };

/** Configuration Studio: preview, lint and write the configuration generated from a saved view. */
export function ConfigStudio({ id, title, onClose, onReveal }: { id: string; title: string; onClose: () => void; onReveal: (path: string) => void }) {
  const [options, setOptions] = useState<ConfigOptions>(() => defaultOptions(id));
  const [gen, setGen] = useState<Generation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [file, setFile] = useState<string | null>(null);
  const [overwrite, setOverwrite] = useState<string[]>([]);
  const [written, setWritten] = useState<string[] | null>(null);
  const [check, setCheck] = useState<ComposeCheck | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    const t = setTimeout(() => {
      api.configPreview(id, options).then(
        (g) => {
          if (!active) return;
          setGen(g);
          setError(null);
          setFile((f) => (f && g.files.some((x) => x.path === f) ? f : g.files[0]?.path ?? null));
          setOverwrite((o) => o.filter((p) => g.files.some((x) => x.path === p && x.status === "conflict")));
        },
        (e) => active && (setGen(null), setError(errorText(e))),
      );
    }, 250);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [id, options, written]);

  const set = (k: keyof ConfigOptions, v: string) => {
    setOptions((o) => ({ ...o, [k]: v }));
    setWritten(null);
    setCheck(null);
  };
  const current = gen?.files.find((f) => f.path === file);
  const counts = gen ? countBySeverity(gen.findings) : null;
  const pending = gen ? toWrite(gen, overwrite) : [];
  const blocked = (counts?.critical ?? 0) > 0;
  const diff = useMemo(() => (current?.status === "conflict" && current.current ? lineDiff(current.current, current.text) : null), [current]);
  const compose = gen?.files.find((f) => f.path.endsWith("/compose.yaml"));

  const write = async () => {
    setBusy(true);
    try {
      setWritten(await api.configWrite(id, options, overwrite));
      setOverwrite([]);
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

  return (
    <div role="dialog" aria-modal="true" aria-label="Configuration Studio" className="fixed inset-0 z-30 flex bg-stone-900/40 p-6">
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg bg-white shadow-xl">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 px-5 py-3">
          <div>
            <h2 className="font-semibold">Configuration Studio · {title}</h2>
            <p className="text-xs text-stone-500">Generazione deterministica dal modello salvato. Stratum scrive i file nel workspace e non li applica.</p>
          </div>
          <button className={button} onClick={onClose}>Chiudi</button>
        </header>
        <div className="flex flex-wrap items-end gap-3 border-b border-stone-200 px-5 py-3 text-sm">
          <div role="tablist" aria-label="Destinazione" className="flex rounded border border-stone-300">
            {(Object.keys(TARGET_LABEL) as ConfigTarget[]).map((t) => (
              <button key={t} role="tab" aria-selected={options.target === t} onClick={() => set("target", t)} className={`px-3 py-1.5 ${options.target === t ? "bg-teal-700 text-white" : "hover:bg-stone-100"}`}>{TARGET_LABEL[t]}</button>
            ))}
          </div>
          {options.target !== "compose" && <label className="w-44">Namespace<input aria-label="Namespace" className={input} value={options.namespace} onChange={(e) => set("namespace", e.target.value)} /></label>}
          <label className="w-64">Registro delle immagini<input aria-label="Registro delle immagini" className={input} value={options.registry} onChange={(e) => set("registry", e.target.value)} /></label>
          <label className="w-40">Tag delle immagini<input aria-label="Tag delle immagini" className={input} value={options.tag} onChange={(e) => set("tag", e.target.value)} /></label>
        </div>
        {error && <p role="alert" className="bg-red-50 px-5 py-2 text-sm text-red-800">{error}</p>}
        {gen && (
          <div className="flex min-h-0 flex-1">
            <aside className="w-72 shrink-0 overflow-y-auto border-r border-stone-200">
              <ul aria-label="File generati">
                {gen.files.map((f) => (
                  <li key={f.path}>
                    <button onClick={() => setFile(f.path)} className={`block w-full px-4 py-2 text-left text-sm ${f.path === file ? "bg-teal-50" : "hover:bg-stone-100"}`}>
                      <div className="font-mono text-xs break-all">{f.path.slice(gen.dir.length + 1)}</div>
                      <span className={`mt-1 inline-block rounded px-1.5 text-xs ${STATUS_STYLE[f.status]}`}>{STATUS_LABEL[f.status]}</span>
                    </button>
                  </li>
                ))}
              </ul>
              {gen.orphans.length > 0 && (
                <div className="border-t border-stone-200 p-4 text-xs text-stone-600">
                  <p className="font-semibold">Non più generati</p>
                  <p>Restano su disco finché non li elimini da Infrastructure Studio:</p>
                  <ul className="mt-1 list-disc pl-4">{gen.orphans.map((o) => <li key={o} className="break-all">{o.slice(gen.dir.length + 1)}</li>)}</ul>
                </div>
              )}
              <section aria-label="Riepilogo della generazione" className="space-y-3 border-t border-stone-200 p-4 text-xs">
                <Summary title="Valori ipotizzati o da completare" items={gen.unknowns} />
                <Summary title="Prerequisiti" items={gen.prerequisites} />
                <Summary title="Elementi non generati" items={gen.skipped.map(([a, b]) => `${a}: ${b}`)} />
              </section>
            </aside>
            <main className="flex min-w-0 flex-1 flex-col">
              <div className="flex flex-wrap items-center gap-2 border-b border-stone-200 px-4 py-2 text-xs">
                <span className="font-semibold">Rilievi della validazione statica:</span>
                {SEVERITY_ORDER.map((s) => <span key={s} className="rounded bg-stone-100 px-1.5">{SEVERITY_LABEL[s]} {counts?.[s] ?? 0}</span>)}
                {blocked && <span className="text-red-800">Scrittura bloccata: possibile segreto in chiaro.</span>}
              </div>
              {current && (
                <div className="min-h-0 flex-1 overflow-auto">
                  {current.status === "conflict" && (
                    <div className="border-b border-amber-300 bg-amber-50 px-4 py-2 text-sm">
                      <label className="flex items-center gap-2">
                        <input type="checkbox" checked={overwrite.includes(current.path)} onChange={(e) => setOverwrite((o) => (e.target.checked ? [...o, current.path] : o.filter((p) => p !== current.path)))} />
                        Il file è stato modificato a mano dopo la generazione. Sovrascrivi con la nuova generazione
                      </label>
                      {diff && (
                        <div className="mt-2 grid grid-cols-2 gap-2 font-mono text-xs">
                          <pre aria-label="Righe solo nel file attuale" className="max-h-40 overflow-auto rounded bg-red-50 p-2">{diff.removed.map((l) => `- ${l}`).join("\n") || "(nessuna)"}</pre>
                          <pre aria-label="Righe solo nella generazione" className="max-h-40 overflow-auto rounded bg-emerald-50 p-2">{diff.added.map((l) => `+ ${l}`).join("\n") || "(nessuna)"}</pre>
                        </div>
                      )}
                    </div>
                  )}
                  <ul className="px-4 pt-2 text-xs">
                    {gen.findings.filter((f) => f.file === current.path).map((f, i) => <li key={i} className="text-stone-700">{SEVERITY_LABEL[f.severity]} · riga {f.line}{f.rendered ? " (render)" : ""} · {f.message}</li>)}
                  </ul>
                  <pre aria-label="Contenuto generato" className="p-4 font-mono text-xs leading-5">{current.text}</pre>
                </div>
              )}
              <footer className="flex flex-wrap items-center gap-3 border-t border-stone-200 px-4 py-3 text-sm">
                <button className={primary} disabled={busy || blocked || pending.length === 0} onClick={write}>{pending.length ? `Scrivi ${pending.length} file nel workspace` : "Nessun file da scrivere"}</button>
                {written && (
                  <span role="status" className="text-emerald-800">
                    {written.length} file scritti in {gen.dir}.
                    {written[0] && <button className="ml-2 text-teal-700 underline" onClick={() => onReveal(written.find((w) => !w.endsWith("README.md")) ?? written[0])}>Apri in Infrastructure Studio</button>}
                  </span>
                )}
                {compose && compose.status === "unchanged" && <button className={button} disabled={busy} onClick={runCheck}>Valida con docker compose config</button>}
                {check && <span role="status" aria-label="Esito docker compose config" className={check.ok ? "text-emerald-800" : "text-red-800"}>{check.ok ? "docker compose config: nessun errore" : `docker compose config: ${check.output}`}</span>}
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

