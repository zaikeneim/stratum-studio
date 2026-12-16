import { save } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import { api, errorText } from "../api";
import { localToday } from "../lib/editor";
import {
  EXPORTABLE_KINDS, reorder, selectForProfile,
  type BundleFormat, type BundleProfile, type BundleResult, type SanitizeMode,
} from "../lib/v17";
import type { Summary } from "../types";

const FORMATS: { id: BundleFormat; label: string; ext: string; hint: string }[] = [
  { id: "bundle", label: "Document Bundle (.zip)", ext: "zip", hint: "Archivio completo: Markdown, HTML, DOCX, PDF, file sorgenti sanitizzati, SVG delle architetture e manifest.json con hash." },
  { id: "docx", label: "Word (.docx)", ext: "docx", hint: "Documento OOXML generato offline, apribile in Microsoft Word e LibreOffice." },
  { id: "pdf", label: "PDF A4 (.pdf)", ext: "pdf", hint: "Documento impaginato via Typst incorporato, offline." },
  { id: "html", label: "HTML offline (.html)", ext: "html", hint: "File unico autonomo senza script né risorse esterne." },
  { id: "markdown", label: "Markdown (.md)", ext: "md", hint: "File unico per wiki e repository Git." },
];

const SANITIZE_MODES: { id: SanitizeMode; label: string; hint: string }[] = [
  { id: "standard", label: "Standard (consigliata)", hint: "Oscura segreti, IP/CIDR (tranne loopback), host interni (.internal/.local/.corp), email e account AWS negli ARN." },
  { id: "strict", label: "Rigorosa", hint: "Come Standard, in più oscura percorsi locali del filesystem." },
  { id: "none", label: "Nessuna", hint: "Esporta il testo integrale senza redazioni (solo uso interno)." },
];

const PROFILES: { id: BundleProfile; label: string }[] = [
  { id: "handbook", label: "Technical Handbook" },
  { id: "executive", label: "Executive Summary" },
  { id: "audit", label: "Audit & Compliance" },
  { id: "custom", label: "Selezione manuale" },
];

export function ExportBuilder({ refresh }: { refresh: unknown }) {
  const [docs, setDocs] = useState<Summary[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [profile, setProfile] = useState<BundleProfile>("audit");
  const [title, setTitle] = useState("Stratum Documentation Bundle");
  const [format, setFormat] = useState<BundleFormat>("bundle");
  const [sanitize, setSanitize] = useState<SanitizeMode>("standard");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<BundleResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all(EXPORTABLE_KINDS.map(([k]) => api.docList(k).catch(() => [] as Summary[])))
      .then((lists) => {
        const flat = lists.flat();
        setDocs(flat);
        setSelected((prev) => (prev.length ? prev.filter((id) => flat.some((d) => d.id === id)) : selectForProfile(flat, "audit")));
      })
      .catch((e) => setError(errorText(e)));
  }, [refresh]);

  const applyProfile = (p: BundleProfile) => {
    setProfile(p);
    if (p !== "custom") setSelected(selectForProfile(docs, p));
  };

  const toggle = (id: string) => {
    setProfile("custom");
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const run = async () => {
    const f = FORMATS.find((x) => x.id === format)!;
    const today = localToday();
    const path = await save({
      title: "Esporta documentazione",
      defaultPath: `stratum-${profile}-${today}.${f.ext}`,
      filters: [{ name: f.label, extensions: [f.ext] }],
    });
    if (!path) return;
    setBusy(true); setError(null); setResult(null);
    try {
      const r = await api.bundleExport({ ids: selected, title, profile, format, sanitize, today, path });
      setResult(r);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const byId = new Map(docs.map((d) => [d.id, d]));

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-between border-b border-stone-200 bg-white px-6 py-3">
        <div>
          <h1 className="text-lg font-semibold">Export Builder &amp; Document Bundle</h1>
          <p className="text-sm text-stone-500">Componi pacchetti documentali multi-area in DOCX, PDF, HTML, Markdown o ZIP sanitizzato con manifest e hash</p>
        </div>
        <button onClick={run} disabled={busy || selected.length === 0 || !title.trim()} className="rounded bg-teal-700 px-4 py-1.5 text-sm font-medium text-white disabled:opacity-40">
          {busy ? "Generazione…" : `Esporta (${selected.length})…`}
        </button>
      </header>
      {error && <p role="alert" className="bg-red-50 px-6 py-2 text-sm text-red-800">{error}</p>}
      {result && (
        <div role="status" className="border-b border-emerald-200 bg-emerald-50 px-6 py-3 text-sm text-emerald-900">
          <strong>Esportazione completata:</strong> <span className="font-mono">{result.path}</span> · {result.documents} documenti · {(result.bytes / 1024).toFixed(1)} KB
          {result.files_in_bundle > 1 ? ` · ${result.files_in_bundle} file nel bundle` : ""}.
          Sanitizzazione <strong>{result.sanitization.mode}</strong>: {result.sanitization.total_redactions} redazioni
          (segreti {result.sanitization.secrets}, IP {result.sanitization.ips}, host interni {result.sanitization.internal_hosts}, email {result.sanitization.emails}, account AWS {result.sanitization.aws_accounts}, percorsi {result.sanitization.local_paths}).
        </div>
      )}

      <div className="grid min-h-0 flex-1 grid-cols-12">
        <section aria-label="Selezione documenti" className="col-span-5 overflow-y-auto border-r border-stone-200 bg-white p-5">
          <div className="flex flex-wrap gap-1.5">
            {PROFILES.map((p) => (
              <button key={p.id} onClick={() => applyProfile(p.id)} className={`rounded px-2.5 py-1 text-xs ${profile === p.id ? "bg-teal-700 text-white" : "border border-stone-300 hover:bg-stone-100"}`}>
                {p.label}
              </button>
            ))}
          </div>
          <div className="mt-4 space-y-4">
            {EXPORTABLE_KINDS.map(([kind, label]) => {
              const items = docs.filter((d) => d.kind === kind);
              if (items.length === 0) return null;
              return (
                <div key={kind}>
                  <h2 className="text-xs font-semibold tracking-wide text-stone-500 uppercase">{label} ({items.length})</h2>
                  <ul className="mt-1 space-y-1 text-sm">
                    {items.map((d) => (
                      <li key={d.id}>
                        <label className="flex items-center gap-2">
                          <input type="checkbox" checked={selected.includes(d.id)} onChange={() => toggle(d.id)} />
                          <span className="font-mono text-xs text-stone-500">{d.id}</span>
                          <span className="truncate">{d.title}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
            {docs.length === 0 && <p className="text-sm text-stone-500">Nessun documento esportabile nel workspace.</p>}
          </div>
        </section>

        <section aria-label="Ordine capitoli e opzioni" className="col-span-7 overflow-y-auto p-6 space-y-6">
          <div className="rounded-lg border border-stone-200 bg-white p-4 text-sm space-y-3">
            <label className="block">
              <span className="text-stone-600">Titolo del documento / bundle</span>
              <input aria-label="Titolo del bundle" value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1 w-full rounded border border-stone-300 px-2.5 py-1.5" />
            </label>
            <fieldset className="space-y-1.5">
              <legend className="text-stone-600">Formato di uscita</legend>
              {FORMATS.map((f) => (
                <label key={f.id} className="flex items-start gap-2">
                  <input type="radio" name="bundle-format" checked={format === f.id} onChange={() => setFormat(f.id)} className="mt-1" />
                  <span><strong className="font-medium">{f.label}</strong> <span className="text-xs text-stone-500">— {f.hint}</span></span>
                </label>
              ))}
            </fieldset>
            <fieldset className="space-y-1.5 pt-2">
              <legend className="text-stone-600">Sanitizzazione prima dell'esportazione</legend>
              {SANITIZE_MODES.map((s) => (
                <label key={s.id} className="flex items-start gap-2">
                  <input type="radio" name="bundle-sanitize" checked={sanitize === s.id} onChange={() => setSanitize(s.id)} className="mt-1" />
                  <span><strong className="font-medium">{s.label}</strong> <span className="text-xs text-stone-500">— {s.hint}</span></span>
                </label>
              ))}
            </fieldset>
          </div>

          <div className="rounded-lg border border-stone-200 bg-white p-4">
            <h2 className="text-sm font-semibold">Ordine dei capitoli ({selected.length})</h2>
            {selected.length === 0 ? (
              <p className="mt-2 text-sm text-stone-500">Seleziona almeno un documento a sinistra o scegli un profilo.</p>
            ) : (
              <ol aria-label="Ordine capitoli" className="mt-2 space-y-1 text-sm">
                {selected.map((id, i) => (
                  <li key={id} className="flex items-center justify-between rounded border border-stone-100 px-2.5 py-1">
                    <span><span className="mr-2 font-mono text-xs text-stone-400">{i + 1}.</span><span className="font-mono text-xs text-stone-500">{id}</span> {byId.get(id)?.title}</span>
                    <span className="flex gap-1">
                      <button aria-label={`Sposta su ${id}`} disabled={i === 0} onClick={() => setSelected((s) => reorder(s, i, -1))} className="rounded border border-stone-200 px-1.5 text-xs disabled:opacity-30">↑</button>
                      <button aria-label={`Sposta giù ${id}`} disabled={i === selected.length - 1} onClick={() => setSelected((s) => reorder(s, i, 1))} className="rounded border border-stone-200 px-1.5 text-xs disabled:opacity-30">↓</button>
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
