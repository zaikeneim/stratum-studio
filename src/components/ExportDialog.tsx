import { save } from "@tauri-apps/plugin-dialog";
import { useState } from "react";
import { api, errorText } from "../api";
import { localToday } from "../lib/editor";
import type { ExportFormat } from "../types";

const FORMATS: { id: ExportFormat; label: string; hint: string }[] = [
  { id: "a5", label: "PDF A5 tascabile", hint: "Una pagina A5 per facciata." },
  { id: "booklet", label: "Booklet A4", hint: "Pagine A5 imposte due per foglio A4. Stampa fronte-retro, capovolgi sul lato corto, piega a metà e pinza." },
  { id: "a4-2up", label: "A4 2-up", hint: "Due pagine A5 affiancate per foglio A4 orizzontale, in ordine di lettura: stampa e taglia a metà. Non è un libretto." },
  { id: "a4", label: "PDF A4", hint: "Manuale operativo tradizionale." },
  { id: "html", label: "HTML offline", hint: "Un solo file da aprire nel browser, senza rete: indice navigabile, stampabile. Nessuno script, nessuna risorsa esterna." },
  { id: "markdown", label: "Markdown", hint: "Un solo file, per wiki e repository Git. Gli alberi decisionali diventano passi numerati." },
  { id: "docx", label: "Word (DOCX)", hint: "Documento .docx generato offline, apribile in Microsoft Word e LibreOffice." },
];

const FILE: Record<ExportFormat, { ext: string; name: string }> = {
  a5: { ext: "pdf", name: "PDF" }, a4: { ext: "pdf", name: "PDF" }, "a4-2up": { ext: "pdf", name: "PDF" }, booklet: { ext: "pdf", name: "PDF" },
  html: { ext: "html", name: "HTML" }, markdown: { ext: "md", name: "Markdown" }, docx: { ext: "docx", name: "Word DOCX" },
};

interface Props {
  ids: string[];
  selection: string;
  onClose: () => void;
}

export function ExportDialog({ ids, selection, onClose }: Props) {
  const [title, setTitle] = useState("Production Engineering Pocket Runbook");
  const [format, setFormat] = useState<ExportFormat>("a5");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const run = async () => {
    const today = localToday();
    const path = await save({
      title: "Esporta runbook",
      defaultPath: `runbook-${format}-${today}.${FILE[format].ext}`,
      filters: [{ name: FILE[format].name, extensions: [FILE[format].ext] }],
    });
    if (!path) return;
    setBusy(true);
    setResult(null);
    try {
      await api.runbookExport({ ids, format, title, selection, today, path });
      setResult({ ok: true, text: `Salvato in ${path}` });
    } catch (e) {
      setResult({ ok: false, text: errorText(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-10 flex items-center justify-center bg-stone-900/40" onMouseDown={onClose}>
      <div role="dialog" aria-label="Esporta runbook" className="w-[520px] rounded-lg bg-white p-6 shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <h2 className="text-lg font-semibold">Esporta runbook</h2>
        <p className="mt-1 text-sm text-stone-600">
          {ids.length} procedure · {selection}
        </p>
        <label className="mt-4 block text-sm">
          <span className="text-stone-600">Titolo in copertina</span>
          <input className="mt-1 w-full rounded border border-stone-300 px-2 py-1.5" value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <fieldset className="mt-4 space-y-2 text-sm">
          {FORMATS.map((f) => (
            <label key={f.id} className="flex gap-2">
              <input type="radio" name="format" className="mt-1" checked={format === f.id} onChange={() => setFormat(f.id)} />
              <span>
                <span className="font-medium">{f.label}</span>
                <span className="block text-stone-500">{f.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
        {result && <p className={`mt-4 text-sm break-all ${result.ok ? "text-emerald-700" : "text-red-700"}`}>{result.text}</p>}
        <div className="mt-6 flex justify-end gap-2">
          <button onClick={onClose} className="rounded border border-stone-300 px-3 py-1.5 text-sm">Chiudi</button>
          <button onClick={run} disabled={busy || ids.length === 0 || !title.trim()} className="rounded bg-teal-700 px-4 py-1.5 text-sm font-medium text-white disabled:opacity-40">
            {busy ? "Composizione…" : "Esporta…"}
          </button>
        </div>
      </div>
    </div>
  );
}
