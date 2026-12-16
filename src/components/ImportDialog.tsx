import { open, save } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import { api, errorText } from "../api";
import type { DocKind, ImportReport, Status } from "../types";

export type ImportableKind = "procedure" | "asset" | "risk" | "term";

export interface ImportTemplateSpec {
  kind: ImportableKind;
  title: string;
  id_hint: string;
  required_fields: string[];
  summary: string;
}

const FORMATS: { id: "md" | "docx" | "pdf" | "yaml" | "csv"; label: string }[] = [
  { id: "md", label: "Markdown (.md)" },
  { id: "docx", label: "Word (.docx)" },
  { id: "pdf", label: "PDF (.pdf)" },
  { id: "yaml", label: "YAML (.yaml)" },
  { id: "csv", label: "CSV (.csv)" },
];

interface Props {
  initialKind: ImportableKind;
  onClose: () => void;
  onImported: (report: ImportReport, status: Status) => void;
}

export function ImportDialog({ initialKind, onClose, onImported }: Props) {
  const [specs, setSpecs] = useState<ImportTemplateSpec[]>([]);
  const [kind, setKind] = useState<ImportableKind>(initialKind);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.importTemplates().then(setSpecs, (e) => setError(errorText(e)));
  }, []);

  const spec = specs.find((s) => s.kind === kind);

  const downloadTemplate = async (format: "md" | "docx" | "pdf" | "yaml" | "csv") => {
    setError(null); setNotice(null);
    const dest = await save({
      title: `Salva template ${spec?.title ?? kind} (.${format})`,
      defaultPath: `stratum-template-${kind}.${format}`,
      filters: [{ name: format.toUpperCase(), extensions: [format] }],
    });
    if (!dest) return;
    setBusy(true);
    try {
      await api.importTemplateSave(kind, format, dest);
      setNotice(`Template salvato in ${dest}. Compilalo seguendo le istruzioni interne e poi importalo qui.`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const chooseAndImport = async () => {
    setError(null); setNotice(null);
    const file = await open({
      title: `Importa ${spec?.title ?? kind}`,
      filters: [{ name: "Markdown, Word, PDF, YAML, JSON, CSV", extensions: ["md", "markdown", "docx", "pdf", "yaml", "yml", "json", "csv"] }],
    });
    if (typeof file !== "string") return;
    setBusy(true);
    try {
      const [rep, st] = await api.documentsImport(file, kind as DocKind);
      onImported(rep, st);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-stone-900/40" onMouseDown={onClose}>
      <div role="dialog" aria-label="Importa documenti e template" className="w-[620px] rounded-lg bg-white p-6 shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <h2 className="text-lg font-semibold">Importa documenti &amp; Template</h2>
        <p className="mt-1 text-sm text-stone-600">
          Supporta <strong>Markdown (.md)</strong>, <strong>Word (.docx)</strong>, <strong>PDF (.pdf)</strong>, YAML, JSON e CSV. Non sovrascrive mai file esistenti e scarta eventuali chiavi segrete.
        </p>

        <div className="mt-4 flex flex-wrap gap-1.5" role="tablist" aria-label="Tipologia da importare">
          {(specs.length ? specs : [{ kind: initialKind, title: initialKind, id_hint: "", required_fields: [], summary: "" }]).map((s) => (
            <button key={s.kind} role="tab" aria-selected={kind === s.kind} onClick={() => { setKind(s.kind); setNotice(null); setError(null); }}
              className={`rounded px-3 py-1.5 text-sm ${kind === s.kind ? "bg-teal-700 text-white" : "border border-stone-300 hover:bg-stone-100"}`}>
              {s.title}
            </button>
          ))}
        </div>

        {spec && (
          <div className="mt-4 rounded-lg border border-stone-200 bg-stone-50 p-4 text-sm">
            <div className="font-medium">Regole di compilazione — {spec.title}</div>
            <div className="mt-1 text-xs text-stone-600"><strong>ID:</strong> {spec.id_hint}</div>
            <div className="mt-1 text-xs text-stone-600"><strong>Obbligatori:</strong> <span className="font-mono">{spec.required_fields.join(", ")}</span></div>
            <p className="mt-1.5 text-xs text-stone-600">{spec.summary}</p>

            <div className="mt-3">
              <div className="text-xs font-medium text-stone-700">Scarica template pronto con istruzioni ed esempio:</div>
              <div className="mt-2 flex flex-wrap gap-2">
                {FORMATS.map((f) => (
                  <button key={f.id} disabled={busy} onClick={() => downloadTemplate(f.id)} className="rounded border border-stone-300 bg-white px-2.5 py-1 text-xs hover:border-teal-600 disabled:opacity-40">
                    ↓ {f.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {notice && <p role="status" className="mt-3 rounded bg-emerald-50 px-3 py-2 text-sm text-emerald-900 break-all">{notice}</p>}
        {error && <p role="alert" className="mt-3 rounded bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}

        <div className="mt-5 flex justify-end gap-2">
          <button onClick={onClose} className="rounded border border-stone-300 px-3 py-1.5 text-sm">Chiudi</button>
          <button onClick={chooseAndImport} disabled={busy} className="rounded bg-teal-700 px-4 py-1.5 text-sm font-medium text-white disabled:opacity-40">
            {busy ? "Elaborazione…" : "Scegli file da importare…"}
          </button>
        </div>
      </div>
    </div>
  );
}
