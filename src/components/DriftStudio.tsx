import { AlertTriangle, CheckCircle2, ExternalLink as LinkIcon, GitCompare, HelpCircle, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, errorText } from "../api";
import { ARTIFACT_KIND_LABEL, DRIFT_STATUS_LABEL, filterDriftItems, type DriftItem, type DriftReport } from "../lib/drift";
import type { Summary } from "../types";
import { EmptyState, LoadingState } from "./Ui";

interface Props {
  onOpen: (id: string) => void;
  onNavigateDr: () => void;
  refresh: unknown;
}

const STATUS_BADGE: Record<DriftItem["status"], string> = {
  aligned: "bg-emerald-100 text-emerald-900",
  drift: "bg-red-100 text-red-900",
  "not-detected": "bg-stone-200 text-stone-800",
};

export function DriftStudio({ onOpen, onNavigateDr, refresh }: Props) {
  const [architectures, setArchitectures] = useState<Summary[]>([]);
  const [selectedArch, setSelectedArch] = useState<string>("");
  const [report, setReport] = useState<DriftReport | null>(null);
  const [filter, setFilter] = useState<"all" | DriftItem["status"]>("all");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runAnalysis = useCallback(async (archId: string) => {
    if (!archId) {
      setReport(null);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setReport(await api.driftAnalyze(archId));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    setLoading(true);
    api
      .docList("architecture")
      .then((list) => {
        setArchitectures(list);
        const target = selectedArch && list.some((a) => a.id === selectedArch) ? selectedArch : list[0]?.id ?? "";
        setSelectedArch(target);
        if (target) return runAnalysis(target);
      })
      .catch((e) => setError(errorText(e)))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh]);

  if (loading) return <LoadingState label="Caricamento Architecture Drift & Impact Analysis…" />;

  const visibleItems = report ? filterDriftItems(report.items, filter) : [];

  return (
    <div className="flex h-full min-h-0 flex-col bg-stone-50">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 bg-white px-5 py-3">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-semibold text-stone-900">
            <GitCompare aria-hidden size={20} className="text-teal-700" />
            Architecture Drift &amp; Impact Analysis
          </h1>
          <p className="text-xs text-stone-700">
            Confronta modello progettato, configurazioni su disco, Asset Inventory, Git (sola lettura) e Live Discovery. Distingue esplicitamente <strong>Drift confermato</strong> da <strong>Non rilevato</strong> (§25.3) e marca <strong>Review required</strong> gli artefatti impattati senza riscriverli (§19.6).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            aria-label="Architettura da analizzare"
            value={selectedArch}
            onChange={(e) => {
              setSelectedArch(e.target.value);
              void runAnalysis(e.target.value);
            }}
            className="rounded border border-stone-300 bg-white px-2.5 py-1.5 text-sm text-stone-900"
          >
            {architectures.length === 0 && <option value="">Nessuna architettura</option>}
            {architectures.map((a) => (
              <option key={a.id} value={a.id}>{a.title} ({a.id})</option>
            ))}
          </select>
          <button
            type="button"
            disabled={busy || !selectedArch}
            onClick={() => void runAnalysis(selectedArch)}
            className="inline-flex items-center gap-1.5 rounded bg-teal-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-40"
          >
            <RefreshCw aria-hidden size={14} /> Analizza drift
          </button>
        </div>
      </header>

      {error && (
        <div role="alert" className="border-b border-red-200 bg-red-50 px-5 py-2 text-sm text-red-900">
          {error}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto p-5">
        {architectures.length === 0 ? (
          <EmptyState
            title="Nessuna architettura nel workspace"
            description="Crea o importa una vista in Architecture Studio per confrontarla con configurazioni su disco, Asset Inventory e Live Discovery."
          />
        ) : !report ? (
          <LoadingState label="Analisi drift in corso…" />
        ) : (
          <div className="mx-auto max-w-6xl space-y-5">
            {/* 5 Sources Availability */}
            <section aria-label="Fonti confrontate" className="grid grid-cols-1 gap-2 sm:grid-cols-5">
              {report.sources.map((s) => (
                <div key={s.source} className="rounded-lg border border-stone-200 bg-white p-3 text-xs">
                  <div className="flex items-center justify-between gap-1">
                    <strong className="text-stone-900">{s.label}</strong>
                    {s.available ? (
                      <CheckCircle2 aria-hidden size={14} className="shrink-0 text-emerald-700" />
                    ) : (
                      <HelpCircle aria-hidden size={14} className="shrink-0 text-stone-500" />
                    )}
                  </div>
                  <p className="mt-1 text-[11px] text-stone-700">{s.detail}</p>
                </div>
              ))}
            </section>

            {/* Summary KPIs */}
            <section aria-label="Riepilogo drift e impatti" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-stone-200 bg-white p-3">
                <div className="text-xs text-stone-700">Drift confermati</div>
                <div className={`mt-1 text-2xl font-bold ${report.summary.drift > 0 ? "text-red-800" : "text-stone-900"}`}>{report.summary.drift}</div>
              </div>
              <div className="rounded-lg border border-stone-200 bg-white p-3">
                <div className="text-xs text-stone-700">Non rilevati (no drift)</div>
                <div className="mt-1 text-2xl font-bold text-stone-900">{report.summary.not_detected}</div>
              </div>
              <div className="rounded-lg border border-stone-200 bg-white p-3">
                <div className="text-xs text-stone-700">Proprietà allineate</div>
                <div className="mt-1 text-2xl font-bold text-emerald-800">{report.summary.aligned}</div>
              </div>
              <div className="rounded-lg border border-stone-200 bg-white p-3">
                <div className="text-xs text-stone-700">Artefatti Review required</div>
                <div className="mt-1 text-2xl font-bold text-amber-800">{report.summary.impacted_review_required}</div>
              </div>
            </section>

            {/* Drift Matrix */}
            <section aria-label="Matrice di confronto fonti" className="rounded-lg border border-stone-200 bg-white p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-stone-900">Confronto multi-fonte ({visibleItems.length})</h2>
                <div className="flex gap-1" role="group" aria-label="Filtra stato drift">
                  {(
                    [
                      ["all", "Tutti"],
                      ["drift", "Solo Drift"],
                      ["not-detected", "Non rilevati"],
                      ["aligned", "Allineati"],
                    ] as const
                  ).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      aria-pressed={filter === val}
                      onClick={() => setFilter(val)}
                      className={`rounded border px-2.5 py-1 text-xs font-medium ${
                        filter === val ? "border-teal-700 bg-teal-700 text-white" : "border-stone-300 bg-white text-stone-900 hover:border-teal-700"
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-stone-100 text-stone-800">
                    <tr>
                      <th className="p-2">Elemento</th>
                      <th className="p-2">Proprietà</th>
                      <th className="p-2">Stato</th>
                      <th className="p-2">Progettato</th>
                      <th className="p-2">Disco</th>
                      <th className="p-2">Inventario</th>
                      <th className="p-2">Scoperto (Live)</th>
                      <th className="p-2">Spiegazione</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-200">
                    {visibleItems.map((item, idx) => (
                      <tr key={`${item.subject}-${item.property}-${idx}`} className="bg-white align-top">
                        <td className="p-2 font-semibold text-stone-900">{item.subject}</td>
                        <td className="p-2 font-mono text-stone-800">{item.property}</td>
                        <td className="p-2">
                          <span className={`inline-block rounded px-2 py-0.5 text-[11px] font-semibold ${STATUS_BADGE[item.status]}`}>
                            {DRIFT_STATUS_LABEL[item.status]}
                          </span>
                        </td>
                        <td className="p-2 font-mono text-[11px] text-stone-800">{item.designed ?? "—"}</td>
                        <td className="p-2 font-mono text-[11px] text-stone-800">{item.generated ?? "—"}</td>
                        <td className="p-2 font-mono text-[11px] text-stone-800">{item.imported ?? "—"}</td>
                        <td className="p-2 font-mono text-[11px] text-stone-800">{item.discovered ?? "—"}</td>
                        <td className="p-2 text-stone-700">{item.explanation}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Impacted Artifacts -> Review required (§19.6, §25.4) */}
            <section aria-label="Impatto su runbook, SLO, backup, ADR e DR" className="rounded-lg border border-stone-200 bg-white p-4">
              <div className="mb-3">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-stone-900">
                  <AlertTriangle aria-hidden size={15} className="text-amber-700" />
                  Impact Analysis — Artefatti marcati Review required ({report.impacted.length})
                </h2>
                <p className="mt-0.5 text-xs text-stone-700">
                  Le procedure personalizzate, gli SLO, i backup e gli ADR non vengono mai riscritti automaticamente da Stratum: rivedi manualmente gli elementi impattati.
                </p>
              </div>
              {report.impacted.length === 0 ? (
                <p className="text-xs text-stone-700">Nessun runbook, SLO, strategia di backup, ADR o piano DR collegato risulta impattato per questa architettura.</p>
              ) : (
                <ul className="divide-y divide-stone-200 text-xs">
                  {report.impacted.map((art) => (
                    <li key={`${art.kind}-${art.id}`} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                      <div>
                        <span className="mr-2 rounded bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">Review required</span>
                        <span className="mr-2 rounded bg-stone-100 px-1.5 py-0.5 text-[11px] font-medium text-stone-800">
                          {ARTIFACT_KIND_LABEL[art.kind] ?? art.kind}
                        </span>
                        <strong className="text-stone-900">{art.title}</strong>
                        <span className="ml-1.5 font-mono text-stone-700">({art.id})</span>
                        <p className="mt-0.5 text-stone-700">{art.reason}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => (art.kind === "dr_plan" ? onNavigateDr() : onOpen(art.id))}
                        className="inline-flex items-center gap-1 rounded border border-stone-300 bg-white px-2.5 py-1 text-xs font-medium text-teal-800 hover:border-teal-700"
                      >
                        Apri <LinkIcon aria-hidden size={12} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
