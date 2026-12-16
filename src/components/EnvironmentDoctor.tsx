import { useEffect, useState } from "react";
import { api, errorText } from "../api";

export interface ToolCheck {
  id: string;
  name: string;
  installed: boolean;
  version: string | null;
  used_by: string;
  install_hint: string;
}

export interface ImageCheck {
  image: string;
  present: boolean;
  used_by: string;
}

export interface EnvironmentReport {
  os: string;
  arch: string;
  app_version: string;
  docker_daemon: boolean;
  docker_version: string | null;
  docker_cpus: string | null;
  docker_memory_gb: string | null;
  tools: ToolCheck[];
  images: ImageCheck[];
  summary: string;
}

export function EnvironmentDoctor() {
  const [report, setReport] = useState<EnvironmentReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const run = () => {
    setLoading(true);
    setError(null);
    api.environmentDoctor()
      .then(setReport, (e) => setError(errorText(e)))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    run();
  }, []);

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-between border-b border-stone-200 bg-white px-6 py-3">
        <div>
          <h1 className="text-lg font-semibold">Environment Doctor</h1>
          <p className="text-sm text-stone-500">Controllo completo di strumenti CLI, demone Docker, risorse e immagini in cache per laboratori e connettori</p>
        </div>
        <button onClick={run} disabled={loading} className="rounded border border-stone-300 bg-white px-3 py-1.5 text-sm hover:border-teal-600 disabled:opacity-40">
          {loading ? "Verifica in corso…" : "Ricontrolla"}
        </button>
      </header>

      <main className="flex-1 overflow-y-auto p-6">
        {error && <p role="alert" className="mb-4 rounded bg-red-50 px-4 py-2 text-sm text-red-800">{error}</p>}
        {!report && loading && <p role="status" className="text-sm text-stone-500">Ispezione dell'ambiente locale in corso…</p>}
        {report && (
          <div className="max-w-5xl space-y-6">
            <section aria-label="Riepilogo ambiente" className="grid gap-3 md:grid-cols-3">
              <div className="rounded-lg border border-stone-200 bg-white p-4 text-sm">
                <div className="text-xs text-stone-500">Sistema</div>
                <div className="mt-1 font-semibold">{report.os} / {report.arch}</div>
                <div className="text-xs text-stone-500">Stratum Studio {report.app_version}</div>
              </div>
              <div className="rounded-lg border border-stone-200 bg-white p-4 text-sm">
                <div className="text-xs text-stone-500">Demone Docker</div>
                <div className={`mt-1 font-semibold ${report.docker_daemon ? "text-emerald-700" : "text-amber-800"}`}>
                  {report.docker_daemon ? `Attivo (${report.docker_version ?? "?"})` : "Non raggiungibile"}
                </div>
                <div className="text-xs text-stone-500">
                  {report.docker_daemon ? `${report.docker_cpus ?? "?"} CPU · ${report.docker_memory_gb ?? "?"} GB RAM` : "Avvia Docker Desktop per usare i laboratori"}
                </div>
              </div>
              <div className="rounded-lg border border-stone-200 bg-white p-4 text-sm">
                <div className="text-xs text-stone-500">Stato complessivo</div>
                <div className="mt-1 font-medium">{report.summary}</div>
              </div>
            </section>

            <section aria-label="Strumenti CLI" className="rounded-lg border border-stone-200 bg-white p-5">
              <h2 className="font-semibold">Strumenti CLI</h2>
              <table className="mt-3 w-full text-left text-sm">
                <thead className="border-b border-stone-200 text-xs text-stone-500">
                  <tr><th className="py-2">Strumento</th><th>Stato</th><th>Versione</th><th>Usato da</th><th>Note</th></tr>
                </thead>
                <tbody>
                  {report.tools.map((t) => (
                    <tr key={t.id} className="border-b border-stone-100 align-top">
                      <td className="py-2 font-medium">{t.name}</td>
                      <td className="py-2">
                        <span className={`rounded px-1.5 py-0.5 text-xs ${t.installed ? "bg-emerald-100 text-emerald-900" : "bg-stone-200 text-stone-700"}`}>
                          {t.installed ? "Presente" : "Assente"}
                        </span>
                      </td>
                      <td className="py-2 font-mono text-xs text-stone-600">{t.version ?? "—"}</td>
                      <td className="py-2 text-xs text-stone-600">{t.used_by}</td>
                      <td className="py-2 text-xs text-stone-500">{t.installed ? "Pronto" : t.install_hint}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            <section aria-label="Immagini laboratori" className="rounded-lg border border-stone-200 bg-white p-5">
              <h2 className="font-semibold">Immagini container dei laboratori</h2>
              <p className="mt-1 text-xs text-stone-500">Le immagini assenti vengono scaricate automaticamente al primo avvio del relativo laboratorio.</p>
              <table className="mt-3 w-full text-left text-sm">
                <thead className="border-b border-stone-200 text-xs text-stone-500">
                  <tr><th className="py-2">Immagine</th><th>Cache locale</th><th>Usata da</th></tr>
                </thead>
                <tbody>
                  {report.images.map((i) => (
                    <tr key={i.image} className="border-b border-stone-100">
                      <td className="py-2 font-mono text-xs">{i.image}</td>
                      <td className="py-2">
                        <span className={`rounded px-1.5 py-0.5 text-xs ${i.present ? "bg-emerald-100 text-emerald-900" : "bg-amber-100 text-amber-900"}`}>
                          {i.present ? "In cache" : "Da scaricare"}
                        </span>
                      </td>
                      <td className="py-2 text-xs text-stone-600">{i.used_by}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
