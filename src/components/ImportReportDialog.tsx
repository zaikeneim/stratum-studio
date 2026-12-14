import type { ImportReport } from "../types";

export function ImportReportDialog({ report, onClose }: { report: ImportReport; onClose: () => void }) {
  const section = (title: string, ids: string[], tone: string) =>
    ids.length > 0 && (
      <div>
        <h3 className={`font-semibold ${tone}`}>{title} ({ids.length})</h3>
        <p className="mt-1 font-mono text-xs break-words text-stone-700">{ids.join(", ")}</p>
      </div>
    );

  return (
    <div className="fixed inset-0 z-10 flex items-center justify-center bg-stone-900/40" onMouseDown={onClose}>
      <div role="dialog" aria-label="Esito import" className="max-h-[80vh] w-[560px] overflow-y-auto rounded-lg bg-white p-6 shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <h2 className="text-lg font-semibold">Esito import</h2>
        <div className="mt-4 space-y-4 text-sm">
          {section("Importate", report.imported, "text-emerald-700")}
          {section("Saltate, già presenti", report.skipped, "text-stone-600")}
          {report.invalid.length > 0 && (
            <div>
              <h3 className="font-semibold text-red-700">Non valide ({report.invalid.length})</h3>
              <ul className="mt-1 space-y-2">
                {report.invalid.map((i) => (
                  <li key={i.entry}>
                    <span className="font-mono text-xs">{i.entry}</span>
                    <ul className="list-disc pl-5 text-red-800">{i.errors.map((e) => <li key={e}>{e}</li>)}</ul>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {report.imported.length + report.skipped.length + report.invalid.length === 0 && <p>Il file non contiene procedure.</p>}
        </div>
        <button onClick={onClose} className="mt-6 rounded bg-stone-800 px-4 py-1.5 text-sm text-white">Chiudi</button>
      </div>
    </div>
  );
}
