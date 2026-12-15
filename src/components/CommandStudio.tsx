import { save } from "@tauri-apps/plugin-dialog";
import { useEffect, useMemo, useState } from "react";
import { api, errorText } from "../api";
import {
  effectiveParams,
  OPERATION_LABEL,
  PARAM_LABEL,
  paramsOf,
  RISK_ICON,
  RISK_LABEL,
  RISK_STYLE,
  visibleCommands,
  type AssetParams,
  type Rendered,
  type ScriptFormat,
  type Template,
  type Tech,
} from "../lib/commands";
import type { Summary } from "../types";
import { ExternalLink } from "./ExternalLink";

const NO_ASSET: AssetParams = { params: {}, techs: [], environments: [] };
const EXT: Record<ScriptFormat, string> = { bash: "sh", powershell: "ps1", markdown: "md" };

function RiskBadge({ risk }: { risk: Template["risk"] }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium ${RISK_STYLE[risk]}`}>
      <span aria-hidden>{RISK_ICON[risk]}</span>
      {RISK_LABEL[risk]}
    </span>
  );
}

/**
 * Command Studio: pick an asset, get its operational commands already filled from the inventory.
 * Commands are shown and exported, never run.
 */
export function CommandStudio({ assetId, techs: initialTechs = [], onAsset, onOpen }: { assetId: string | null; techs?: string[]; onAsset: (id: string | null) => void; onOpen: (id: string) => void }) {
  const [catalog, setCatalog] = useState<Tech[]>([]);
  const [assets, setAssets] = useState<Summary[]>([]);
  const [fromAsset, setFromAsset] = useState<AssetParams>(NO_ASSET);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [techs, setTechs] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [current, setCurrent] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [rendered, setRendered] = useState<Rendered | null>(null);
  const [shell, setShell] = useState<"bash" | "powershell">("bash");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    api.commandsCatalog().then(setCatalog, (e) => setError(errorText(e)));
    api.docList("asset").then(setAssets, () => setAssets([]));
  }, []);

  useEffect(() => {
    setEdits({});
    setPicked([]);
    if (!assetId) {
      setFromAsset(NO_ASSET);
      setTechs(initialTechs);
      return;
    }
    api.commandsParams(assetId).then(
      (p) => {
        setFromAsset(p);
        setTechs([...new Set([...p.techs, ...initialTechs])]);
      },
      (e) => setError(errorText(e)),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- initial selection only; the user changes it afterwards
  }, [assetId, initialTechs.join(",")]);

  const commands = useMemo(() => visibleCommands(catalog, techs, query), [catalog, techs, query]);
  const all = useMemo(() => catalog.flatMap((t) => t.commands), [catalog]);
  const template = all.find((c) => c.id === current) ?? null;
  const params = useMemo(() => effectiveParams(fromAsset.params, edits), [fromAsset, edits]);

  useEffect(() => {
    if (!current && commands.length) setCurrent(commands[0].id);
  }, [commands, current]);

  useEffect(() => {
    if (!current) return setRendered(null);
    api.commandsRender([current], params).then(([r]) => { setRendered(r); setError(null); }, (e) => setError(errorText(e)));
  }, [current, params]);

  // Parameters the selected commands need: the current one plus those picked for export.
  const needed = useMemo(() => {
    const ids = [...new Set([...(current ? [current] : []), ...picked])];
    const out: string[] = [];
    for (const t of all.filter((c) => ids.includes(c.id))) for (const p of paramsOf(t)) if (!out.includes(p)) out.push(p);
    return out;
  }, [current, picked, all]);

  const asset = assets.find((a) => a.id === assetId);
  const lines = rendered ? rendered[shell] : [];

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setNotice("Copiato negli appunti.");
    } catch (e) {
      setError(errorText(e));
    }
  };

  const exportAs = async (format: ScriptFormat) => {
    const ids = picked.length ? picked : current ? [current] : [];
    if (!ids.length) return;
    const base = (asset?.id ?? "comandi").replace(/[^\p{L}\p{N}-]+/gu, "-");
    const path = await save({ title: "Esporta comandi", defaultPath: `${base}.${EXT[format]}`, filters: [{ name: format, extensions: [EXT[format]] }] });
    if (!path) return;
    try {
      await api.commandsExport(path, format, ids, params, asset ? `Comandi per ${asset.title}` : "Comandi operativi", fromAsset.environments);
      setNotice(`Esportati ${ids.length} comandi in ${path}.`);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const techOn = (t: string) => setTechs((s) => (s.includes(t) ? s.filter((x) => x !== t) : [...s, t]));
  const button = "rounded border border-stone-300 bg-white px-3 py-1 text-sm hover:border-teal-600 disabled:opacity-40";

  return (
    <div className="flex h-full flex-col">
      <header className="border-b border-stone-200 bg-white px-6 py-4">
        <h1 className="text-xl font-semibold">Command Studio</h1>
        <p className="mt-1 max-w-3xl text-sm text-stone-600">
          Comandi operativi pronti, con i parametri presi dall'inventario. Stratum li genera e li mostra: non li esegue. Le credenziali non compaiono mai; gli strumenti le chiedono o le leggono dal tuo ambiente.
        </p>
      </header>
      {error && <p role="alert" className="border-b border-red-200 bg-red-50 px-6 py-2 text-sm text-red-800">{error}</p>}
      {notice && (
        <p role="status" className="flex justify-between border-b border-emerald-200 bg-emerald-50 px-6 py-2 text-sm text-emerald-900">
          <span className="break-all">{notice}</span>
          <button onClick={() => setNotice(null)} aria-label="Chiudi avviso">✕</button>
        </p>
      )}
      <div className="flex min-h-0 flex-1">
        <aside aria-label="Catalogo comandi" className="flex w-72 shrink-0 flex-col border-r border-stone-200 bg-white">
          <div className="space-y-2 border-b border-stone-200 p-3 text-sm">
            <label className="block">
              <span className="text-xs text-stone-500">Asset</span>
              <select aria-label="Asset" className="mt-1 w-full rounded border border-stone-300 px-2 py-1" value={assetId ?? ""} onChange={(e) => onAsset(e.target.value || null)}>
                <option value="">Nessuno: parametri a mano</option>
                {assets.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}
              </select>
            </label>
            <input aria-label="Cerca comandi" placeholder="Cerca (backup, log, rollback…)" className="w-full rounded border border-stone-300 px-2 py-1" value={query} onChange={(e) => setQuery(e.target.value)} />
            <div className="flex flex-wrap gap-1" role="group" aria-label="Tecnologie">
              {catalog.map((t) => (
                <button key={t.tech} aria-pressed={techs.includes(t.tech)} onClick={() => techOn(t.tech)} className={`rounded-full border px-2 py-0.5 text-xs ${techs.includes(t.tech) ? "border-teal-700 bg-teal-700 text-white" : "border-stone-300 text-stone-600 hover:border-teal-600"}`}>
                  {t.tech}
                </button>
              ))}
            </div>
          </div>
          <ul className="min-h-0 flex-1 overflow-y-auto py-1">
            {commands.map((c) => (
              <li key={c.id} className={`flex items-start gap-2 px-3 py-1.5 ${c.id === current ? "bg-teal-50" : "hover:bg-stone-50"}`}>
                <input type="checkbox" className="mt-1" aria-label={`Seleziona ${c.title} per l'esportazione`} checked={picked.includes(c.id)} onChange={() => toggle(c.id)} />
                <button onClick={() => setCurrent(c.id)} className="min-w-0 flex-1 text-left">
                  <div className="truncate text-sm">{c.title}</div>
                  <div className="text-xs text-stone-500">
                    <span aria-hidden>{RISK_ICON[c.risk]}</span> {c.tech} · {OPERATION_LABEL[c.operation] ?? c.operation}
                  </div>
                </button>
              </li>
            ))}
            {commands.length === 0 && <li className="px-3 py-4 text-sm text-stone-500">Nessun comando per questo filtro.</li>}
          </ul>
          <div className="space-y-2 border-t border-stone-200 p-3">
            <div className="text-xs text-stone-500">{picked.length ? `${picked.length} selezionati per l'esportazione` : "Esporta il comando aperto, o spunta più comandi"}</div>
            <div className="flex flex-wrap gap-1">
              <button className={button} disabled={!current && !picked.length} onClick={() => exportAs("bash")}>Bash…</button>
              <button className={button} disabled={!current && !picked.length} onClick={() => exportAs("powershell")}>PowerShell…</button>
              <button className={button} disabled={!current && !picked.length} onClick={() => exportAs("markdown")}>Markdown…</button>
            </div>
          </div>
        </aside>

        <main className="min-w-0 flex-1 overflow-y-auto p-6">
          {template ? (
            <article aria-label={`Comando ${template.title}`} className="max-w-3xl space-y-4">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500">
                  <span className="font-mono">{template.id}</span>
                  <span>· {template.tech} · {OPERATION_LABEL[template.operation] ?? template.operation}</span>
                  <RiskBadge risk={template.risk} />
                </div>
                <h2 className="mt-1 text-lg font-semibold">{template.title}</h2>
                <p className="mt-1 text-sm">{template.purpose}</p>
                <p className="mt-2 text-sm text-stone-600">{template.explanation}</p>
              </div>

              {asset && (
                <p className="text-xs text-stone-500">
                  Destinazione: <button className="text-teal-700 hover:underline" onClick={() => onOpen(asset.id)}>{asset.title}</button>
                  {fromAsset.environments.length > 0 && <> · ambiente {fromAsset.environments.join(", ")}</>}
                  {fromAsset.environments.includes("prod") && template.risk !== "read-only" && <strong className="ml-2 text-red-800">Produzione: comando che modifica lo stato.</strong>}
                </p>
              )}

              <section aria-label="Comandi generati" className="rounded-lg border border-stone-200 bg-white">
                <div className="flex items-center justify-between border-b border-stone-200 px-3 py-1.5">
                  <div role="tablist" className="flex gap-1 text-sm">
                    {(["bash", "powershell"] as const).map((s) => (
                      <button key={s} role="tab" aria-selected={shell === s} onClick={() => setShell(s)} className={`rounded px-2 py-0.5 ${shell === s ? "bg-stone-800 text-white" : "text-stone-600 hover:bg-stone-100"}`}>
                        {s === "bash" ? "Bash" : "PowerShell"}
                      </button>
                    ))}
                  </div>
                  <button className={button} disabled={!lines.length} onClick={() => copy(lines.join("\n"))}>Copia</button>
                </div>
                {rendered && rendered.missing.length > 0 && (
                  <p className="border-b border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-900">
                    Parametri mancanti: {rendered.missing.map((m) => PARAM_LABEL[m] ?? m).join(", ")}. I segnaposto &lt;…&gt; vanno completati; gli script esportati si fermano finché mancano.
                  </p>
                )}
                <pre data-testid="command-lines" className="p-3 font-mono text-xs leading-relaxed break-all whitespace-pre-wrap">{lines.join("\n")}</pre>
                {template.steps.some((s) => s.note) && (
                  <ul className="border-t border-stone-100 px-3 py-1.5 text-xs text-stone-500">
                    {template.steps.map((s, i) => s.note && <li key={i}>Passo {i + 1}: {s.note}</li>)}
                  </ul>
                )}
              </section>

              <dl className="grid grid-cols-[10rem_1fr] gap-x-4 gap-y-2 text-sm">
                <dt className="text-stone-500">Impatto</dt><dd>{template.impact}</dd>
                <dt className="text-stone-500">Privilegi</dt><dd>{template.privileges}</dd>
                <dt className="text-stone-500">Versioni</dt><dd>{template.versions}</dd>
                {template.prerequisites.length > 0 && (<><dt className="text-stone-500">Prerequisiti</dt><dd><ul className="list-disc pl-4">{template.prerequisites.map((p) => <li key={p}>{p}</li>)}</ul></dd></>)}
                <dt className="text-stone-500">Output atteso</dt><dd>{template.expected}</dd>
                <dt className="text-stone-500">Interpretazione</dt><dd>{template.interpretation}</dd>
                {template.errors.length > 0 && (<><dt className="text-stone-500">Errori comuni</dt><dd><ul className="list-disc pl-4">{template.errors.map((e) => <li key={e}>{e}</li>)}</ul></dd></>)}
                <dt className="text-stone-500">Rollback</dt><dd>{template.rollback ?? "Non necessario: sola lettura."}</dd>
                {template.next.length > 0 && (
                  <><dt className="text-stone-500">Poi</dt><dd className="flex flex-wrap gap-2">{template.next.map((n) => <button key={n} onClick={() => setCurrent(n)} className="text-teal-700 hover:underline">{all.find((c) => c.id === n)?.title ?? n}</button>)}</dd></>
                )}
                <dt className="text-stone-500">Riferimenti</dt>
                <dd><ul>{template.references.map((r) => <li key={r.url}><ExternalLink href={r.url} className="text-teal-700 hover:underline">{r.title}</ExternalLink></li>)}</ul></dd>
              </dl>
            </article>
          ) : (
            <p className="text-sm text-stone-500">Scegli un comando dal catalogo.</p>
          )}
        </main>

        <aside aria-label="Parametri" className="w-72 shrink-0 overflow-y-auto border-l border-stone-200 bg-white p-4">
          <h2 className="text-xs font-semibold tracking-wide text-stone-500 uppercase">Parametri</h2>
          <p className="mt-1 text-xs text-stone-500">Valori dall'inventario, modificabili qui senza cambiare l'asset. Niente password o token.</p>
          <div className="mt-3 space-y-3">
            {needed.map((p) => {
              const known = fromAsset.params[p];
              const value = edits[p] ?? known?.value ?? "";
              return (
                <label key={p} className="block text-sm">
                  <span className="text-stone-600">{PARAM_LABEL[p] ?? p}</span>
                  <input
                    aria-label={PARAM_LABEL[p] ?? p}
                    className={`mt-1 w-full rounded border px-2 py-1 font-mono text-xs ${value.trim() ? "border-stone-300" : "border-amber-400 bg-amber-50"}`}
                    value={value}
                    placeholder={`<${p}>`}
                    onChange={(e) => setEdits((s) => ({ ...s, [p]: e.target.value }))}
                  />
                  <span className="mt-0.5 block text-[11px] text-stone-500">{edits[p] !== undefined ? "modificato qui" : known ? known.source : "da indicare"}</span>
                </label>
              );
            })}
            {needed.length === 0 && <p className="text-sm text-stone-500">Nessun parametro.</p>}
          </div>
        </aside>
      </div>
    </div>
  );
}
