import { AlertTriangle, Download, Plus, Save, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, errorText } from "../api";
import { localToday } from "../lib/editor";
import {
  BASIS_LABEL,
  COST_CATEGORY_LABEL,
  createEmptyCostItem,
  formatMoney,
  type CapacityFinopsPlan,
  type PlanEvaluation,
} from "../lib/finops";
import type { Summary } from "../types";

interface Props {
  refresh: unknown;
}

const inputCls =
  "w-full rounded border border-stone-300 bg-white px-2 py-1 text-xs text-stone-900 focus:border-teal-700 focus:outline-none";
const btnPrimary =
  "inline-flex items-center gap-1.5 rounded bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-40";
const btnSecondary =
  "inline-flex items-center gap-1.5 rounded border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-900 hover:border-teal-700 disabled:opacity-40";

export function CapacityFinopsPanel({ refresh }: Props) {
  const [plans, setPlans] = useState<CapacityFinopsPlan[]>([]);
  const [architectures, setArchitectures] = useState<Summary[]>([]);
  const [plan, setPlan] = useState<CapacityFinopsPlan | null>(null);
  const [evaluation, setEvaluation] = useState<PlanEvaluation | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [importArchId, setImportArchId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setError(null);
    try {
      const [list, archs] = await Promise.all([api.finopsPlansList(), api.docList("architecture")]);
      setPlans(list);
      setArchitectures(archs);
      if (archs.length > 0 && !importArchId) setImportArchId(archs[0].id);
      setPlan((prev) => (prev && list.some((p) => p.id === prev.id) ? prev : list[0] ?? prev));
    } catch (e) {
      setError(errorText(e));
    }
  }, [importArchId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll, refresh]);

  const recompute = useCallback(async (p: CapacityFinopsPlan) => {
    try {
      setEvaluation(await api.finopsPlanEvaluate(p, localToday()));
    } catch {
      setEvaluation(null);
    }
  }, []);

  useEffect(() => {
    if (plan) void recompute(plan);
    else setEvaluation(null);
  }, [plan, recompute]);

  const createNew = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const p = await api.finopsPlanDefault(newTitle.trim() || "Piano Capacity & FinOps");
      setPlan(p);
      setNewTitle("");
      setNotice(`Bozza "${p.id}" pronta. Inserisci workload e voci di costo con fonte, regione, valuta e data.`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const handleSave = async () => {
    if (!plan) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await api.finopsPlanSave(plan);
      setPlan(saved);
      setPlans(await api.finopsPlansList());
      setEvaluation(await api.finopsPlanEvaluate(saved, localToday()));
      setNotice(`Piano "${saved.id}" salvato in finops/${saved.id}.json.`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    setBusy(true);
    setError(null);
    try {
      await api.finopsPlanDelete(id);
      const next = await api.finopsPlansList();
      setPlans(next);
      setPlan(next[0] ?? null);
      setNotice(`Piano "${id}" eliminato.`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const handleImportArch = async () => {
    if (!plan || !importArchId) return;
    setBusy(true);
    setError(null);
    try {
      const wls = await api.finopsImportArchitecture(importArchId);
      setPlan({ ...plan, architecture_id: importArchId, workloads: wls });
      setNotice(`Importati ${wls.length} workload (marcati come Stima) dall'architettura ${importArchId}.`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 overflow-hidden">
      <aside aria-label="Piani Capacity e FinOps" className="flex w-72 shrink-0 flex-col border-r border-stone-200 bg-white">
        <div className="border-b border-stone-200 p-3">
          <label htmlFor="fin-new" className="mb-1 block text-xs font-medium text-stone-800">Nuovo piano Capacity / FinOps</label>
          <div className="flex gap-1.5">
            <input id="fin-new" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="es. Capacity Prod 2027" className={inputCls} />
            <button type="button" className={btnSecondary} disabled={busy} onClick={() => void createNew()} aria-label="Crea bozza piano Capacity FinOps">
              <Plus aria-hidden size={14} />
            </button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-stone-700">Piani salvati ({plans.length})</h2>
          {plans.length === 0 ? (
            <p className="mt-2 text-xs text-stone-700">Nessun piano salvato in <code className="font-mono">finops/</code>.</p>
          ) : (
            <ul className="mt-2 space-y-1.5">
              {plans.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => setPlan(p)}
                    className={`w-full rounded border p-2 text-left text-xs ${
                      plan?.id === p.id ? "border-teal-700 bg-teal-50 text-teal-900" : "border-stone-200 hover:bg-stone-100"
                    }`}
                  >
                    <div className="font-mono text-[11px] font-semibold">{p.id}</div>
                    <div className="font-medium text-stone-900">{p.title}</div>
                    <div className="text-[11px] text-stone-700">{p.environment} · {p.horizon_months} mesi · {p.currency}</div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>

      <main className="min-w-0 flex-1 overflow-y-auto bg-stone-50 p-5">
        <div className="mx-auto max-w-6xl space-y-4">
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
            <strong>Trasparenza stime (§26.5–26.6):</strong> i dimensionamenti e i costi FinOps sono <strong>stime di pianificazione</strong> distinte dai valori misurati. Ogni voce di prezzo richiede <strong>fonte listino</strong>, <strong>regione</strong>, <strong>valuta</strong> e <strong>data listino</strong>.
          </div>

          {error && <div role="alert" className="rounded border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-900">{error}</div>}
          {notice && <div role="status" className="rounded border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">{notice}</div>}

          {!plan ? (
            <div className="rounded-lg border border-stone-200 bg-white p-8 text-center">
              <h2 className="text-base font-semibold text-stone-900">Capacity Planning &amp; FinOps</h2>
              <p className="mt-1 text-sm text-stone-700">Crea un piano per modellare picchi, headroom, crescita storage e confrontare i costi AS-IS vs TO-BE con provenienza tracciabile.</p>
              <button type="button" className={`${btnPrimary} mt-4`} onClick={() => void createNew()}>
                <Plus aria-hidden size={14} /> Crea primo piano
              </button>
            </div>
          ) : (
            <>
              {/* Plan Header */}
              <section className="rounded-lg border border-stone-200 bg-white p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-stone-900">{plan.id} · {plan.title}</h2>
                  <div className="flex flex-wrap items-center gap-2">
                    {architectures.length > 0 && (
                      <>
                        <select aria-label="Architettura sorgente capacity" value={importArchId} onChange={(e) => setImportArchId(e.target.value)} className="rounded border border-stone-300 bg-white px-2 py-1 text-xs text-stone-900">
                          {architectures.map((a) => (
                            <option key={a.id} value={a.id}>{a.title}</option>
                          ))}
                        </select>
                        <button type="button" className={btnSecondary} disabled={busy} onClick={() => void handleImportArch()}>
                          <Download aria-hidden size={13} /> Importa da architettura
                        </button>
                      </>
                    )}
                    {plans.some((p) => p.id === plan.id) && (
                      <button type="button" className={btnSecondary} disabled={busy} onClick={() => void handleDelete(plan.id)}>
                        <Trash2 aria-hidden size={13} /> Elimina
                      </button>
                    )}
                    <button type="button" className={btnPrimary} disabled={busy} onClick={() => void handleSave()}>
                      <Save aria-hidden size={13} /> Salva piano
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                  <div className="sm:col-span-2">
                    <label htmlFor="fin-title" className="mb-1 block text-xs font-medium text-stone-800">Titolo</label>
                    <input id="fin-title" value={plan.title} onChange={(e) => setPlan({ ...plan, title: e.target.value })} className={inputCls} />
                  </div>
                  <div>
                    <label htmlFor="fin-env" className="mb-1 block text-xs font-medium text-stone-800">Ambiente</label>
                    <select id="fin-env" value={plan.environment} onChange={(e) => setPlan({ ...plan, environment: e.target.value })} className={inputCls}>
                      <option value="lab">lab</option>
                      <option value="dev">dev</option>
                      <option value="staging">staging</option>
                      <option value="prod">prod</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="fin-hor" className="mb-1 block text-xs font-medium text-stone-800">Orizzonte (mesi)</label>
                      <input id="fin-hor" type="number" min={1} max={60} value={plan.horizon_months} onChange={(e) => setPlan({ ...plan, horizon_months: Number(e.target.value) })} className={inputCls} />
                    </div>
                    <div>
                      <label htmlFor="fin-cur" className="mb-1 block text-xs font-medium text-stone-800">Valuta</label>
                      <select id="fin-cur" value={plan.currency} onChange={(e) => setPlan({ ...plan, currency: e.target.value })} className={inputCls}>
                        <option value="EUR">EUR</option>
                        <option value="USD">USD</option>
                      </select>
                    </div>
                  </div>
                </div>
              </section>

              {/* Evaluation KPIs */}
              {evaluation && (
                <section aria-label="Riepilogo capacità e costi" className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                  <div className="rounded-lg border border-stone-200 bg-white p-3">
                    <div className="text-[11px] text-stone-700">CPU (base → picco)</div>
                    <div className="mt-1 font-mono text-base font-bold text-stone-900">
                      {evaluation.total_baseline_cpu_cores} → {evaluation.total_peak_cpu_cores} vCPU
                    </div>
                  </div>
                  <div className="rounded-lg border border-stone-200 bg-white p-3">
                    <div className="text-[11px] text-stone-700">RAM (base → picco)</div>
                    <div className="mt-1 font-mono text-base font-bold text-stone-900">
                      {evaluation.total_baseline_memory_gib} → {evaluation.total_peak_memory_gib} GiB
                    </div>
                  </div>
                  <div className="rounded-lg border border-stone-200 bg-white p-3">
                    <div className="text-[11px] text-stone-700">Storage a {evaluation.horizon_months} mesi</div>
                    <div className="mt-1 font-mono text-base font-bold text-stone-900">{evaluation.total_projected_storage_gb} GB</div>
                  </div>
                  <div className="rounded-lg border border-stone-200 bg-white p-3">
                    <div className="text-[11px] text-stone-700">AS-IS / TO-BE mese</div>
                    <div className="mt-1 font-mono text-sm font-bold text-stone-900">
                      {formatMoney(evaluation.as_is_monthly, evaluation.currency)} / {formatMoney(evaluation.to_be_monthly, evaluation.currency)}
                    </div>
                  </div>
                  <div className="rounded-lg border border-stone-200 bg-white p-3">
                    <div className="text-[11px] text-stone-700">Delta mensile (stima)</div>
                    <div className={`mt-1 font-mono text-base font-bold ${evaluation.monthly_delta > 0 ? "text-amber-800" : "text-emerald-800"}`}>
                      {evaluation.monthly_delta >= 0 ? "+" : ""}
                      {formatMoney(evaluation.monthly_delta, evaluation.currency)}
                    </div>
                  </div>
                </section>
              )}

              {evaluation && evaluation.warnings.length > 0 && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
                  <strong className="flex items-center gap-1"><AlertTriangle aria-hidden size={13} /> Avvisi e limiti</strong>
                  <ul className="mt-1 list-disc pl-5">
                    {evaluation.warnings.map((w, i) => <li key={i}>{w}</li>)}
                  </ul>
                </div>
              )}

              {/* Capacity Workloads */}
              <section className="rounded-lg border border-stone-200 bg-white p-4">
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-stone-900">1. Dimensionamento Capacity Planning ({plan.workloads.length} workload)</h3>
                  <button
                    type="button"
                    className={btnSecondary}
                    onClick={() =>
                      setPlan({
                        ...plan,
                        workloads: [
                          ...plan.workloads,
                          {
                            id: `wl-${plan.workloads.length + 1}`,
                            name: `Servizio ${plan.workloads.length + 1}`,
                            asset_id: null,
                            current_replicas: 2,
                            baseline_rps: 50,
                            peak_multiplier: 2,
                            target_utilization_pct: 65,
                            cpu_per_replica_mcpu: 500,
                            memory_per_replica_mib: 512,
                            storage_gb: 10,
                            storage_growth_gb_month: 1,
                            backup_retention_copies: 7,
                            basis: "estimate",
                          },
                        ],
                      })
                    }
                  >
                    <Plus aria-hidden size={13} /> Aggiungi workload
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-stone-100 text-stone-800">
                      <tr>
                        <th className="p-2">Workload</th>
                        <th className="p-2">Natura dato</th>
                        <th className="p-2">Repliche</th>
                        <th className="p-2">Picco ×</th>
                        <th className="p-2">Target %</th>
                        <th className="p-2">CPU (m)</th>
                        <th className="p-2">RAM (MiB)</th>
                        <th className="p-2">Storage / +GB/m</th>
                        <th className="p-2">Risultato (min → picco)</th>
                        <th className="p-2" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-200">
                      {plan.workloads.map((w, idx) => {
                        const ev = evaluation?.workloads[idx];
                        const patch = (p: Partial<typeof w>) =>
                          setPlan({ ...plan, workloads: plan.workloads.map((x, i) => (i === idx ? { ...x, ...p } : x)) });
                        return (
                          <tr key={w.id} className="align-top">
                            <td className="p-1.5"><input aria-label={`Nome workload ${idx + 1}`} value={w.name} onChange={(e) => patch({ name: e.target.value })} className={inputCls} /></td>
                            <td className="p-1.5">
                              <select aria-label={`Natura workload ${idx + 1}`} value={w.basis} onChange={(e) => patch({ basis: e.target.value })} className={inputCls}>
                                {Object.entries(BASIS_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                              </select>
                            </td>
                            <td className="p-1.5 w-16"><input aria-label={`Repliche ${idx + 1}`} type="number" min={1} value={w.current_replicas} onChange={(e) => patch({ current_replicas: Number(e.target.value) })} className={inputCls} /></td>
                            <td className="p-1.5 w-16"><input aria-label={`Picco ${idx + 1}`} type="number" step={0.5} min={1} value={w.peak_multiplier} onChange={(e) => patch({ peak_multiplier: Number(e.target.value) })} className={inputCls} /></td>
                            <td className="p-1.5 w-16"><input aria-label={`Target utilizzo ${idx + 1}`} type="number" min={10} max={95} value={w.target_utilization_pct} onChange={(e) => patch({ target_utilization_pct: Number(e.target.value) })} className={inputCls} /></td>
                            <td className="p-1.5 w-20"><input aria-label={`CPU ${idx + 1}`} type="number" min={50} value={w.cpu_per_replica_mcpu} onChange={(e) => patch({ cpu_per_replica_mcpu: Number(e.target.value) })} className={inputCls} /></td>
                            <td className="p-1.5 w-20"><input aria-label={`RAM ${idx + 1}`} type="number" min={64} value={w.memory_per_replica_mib} onChange={(e) => patch({ memory_per_replica_mib: Number(e.target.value) })} className={inputCls} /></td>
                            <td className="p-1.5">
                              <div className="flex gap-1">
                                <input aria-label={`Storage GB ${idx + 1}`} type="number" min={0} value={w.storage_gb} onChange={(e) => patch({ storage_gb: Number(e.target.value) })} className={`${inputCls} w-16`} />
                                <input aria-label={`Crescita GB mese ${idx + 1}`} type="number" min={0} value={w.storage_growth_gb_month} onChange={(e) => patch({ storage_growth_gb_month: Number(e.target.value) })} className={`${inputCls} w-16`} />
                              </div>
                            </td>
                            <td className="p-1.5 text-[11px] text-stone-800">
                              {ev ? (
                                <div>
                                  <div className="font-mono font-semibold">{ev.recommended_min_replicas} → {ev.peak_replicas} rep · {ev.projected_storage_gb} GB</div>
                                  {ev.warnings.map((warn, wi) => <div key={wi} className="text-amber-900">{warn}</div>)}
                                </div>
                              ) : "—"}
                            </td>
                            <td className="p-1.5">
                              <button type="button" aria-label={`Rimuovi workload ${w.name}`} onClick={() => setPlan({ ...plan, workloads: plan.workloads.filter((_, i) => i !== idx) })} className="p-1 text-stone-700 hover:text-red-800">
                                <Trash2 aria-hidden size={13} />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* FinOps Cost Line Items (§26.6) */}
              <section className="rounded-lg border border-stone-200 bg-white p-4">
                <div className="mb-3 flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-stone-900">2. Voci di costo FinOps con provenienza obbligatoria ({plan.cost_items.length})</h3>
                    <p className="text-xs text-stone-700">Ogni prezzo richiede fonte del listino, regione, valuta e data listino (`YYYY-MM-DD`). Nessun prezzo viene inventato.</p>
                  </div>
                  <button
                    type="button"
                    className={btnSecondary}
                    onClick={() =>
                      setPlan({
                        ...plan,
                        cost_items: [...plan.cost_items, createEmptyCostItem(plan.cost_items.length, plan.currency, localToday())],
                      })
                    }
                  >
                    <Plus aria-hidden size={13} /> Aggiungi voce costo
                  </button>
                </div>

                {plan.cost_items.length === 0 ? (
                  <p className="text-xs text-stone-700">Nessuna voce di costo inserita. Aggiungi una voce per calcolare totali AS-IS / TO-BE e proiezione annuale.</p>
                ) : (
                  <div className="space-y-2.5">
                    {plan.cost_items.map((c, idx) => {
                      const patch = (p: Partial<typeof c>) =>
                        setPlan({ ...plan, cost_items: plan.cost_items.map((x, i) => (i === idx ? { ...x, ...p } : x)) });
                      return (
                        <div key={c.id} className="rounded border border-stone-200 bg-stone-50 p-3 text-xs">
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-6">
                            <div className="sm:col-span-2">
                              <label className="mb-0.5 block text-[11px] font-medium text-stone-800">Descrizione</label>
                              <input aria-label={`Descrizione costo ${idx + 1}`} value={c.label} onChange={(e) => patch({ label: e.target.value })} className={inputCls} />
                            </div>
                            <div>
                              <label className="mb-0.5 block text-[11px] font-medium text-stone-800">Categoria</label>
                              <select aria-label={`Categoria costo ${idx + 1}`} value={c.category} onChange={(e) => patch({ category: e.target.value })} className={inputCls}>
                                {Object.entries(COST_CATEGORY_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                              </select>
                            </div>
                            <div>
                              <label className="mb-0.5 block text-[11px] font-medium text-stone-800">Scenario</label>
                              <select aria-label={`Scenario costo ${idx + 1}`} value={c.scenario} onChange={(e) => patch({ scenario: e.target.value })} className={inputCls}>
                                <option value="as-is">AS-IS</option>
                                <option value="to-be">TO-BE</option>
                              </select>
                            </div>
                            <div>
                              <label className="mb-0.5 block text-[11px] font-medium text-stone-800">Natura</label>
                              <select aria-label={`Natura costo ${idx + 1}`} value={c.basis} onChange={(e) => patch({ basis: e.target.value })} className={inputCls}>
                                {Object.entries(BASIS_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                              </select>
                            </div>
                            <div className="flex items-end justify-between gap-1">
                              <span className="font-mono font-semibold text-stone-900">{formatMoney(c.quantity * c.unit_price, c.currency)}/m</span>
                              <button type="button" aria-label={`Rimuovi costo ${c.label}`} onClick={() => setPlan({ ...plan, cost_items: plan.cost_items.filter((_, i) => i !== idx) })} className="p-1 text-stone-700 hover:text-red-800">
                                <Trash2 aria-hidden size={13} />
                              </button>
                            </div>
                            <div>
                              <label className="mb-0.5 block text-[11px] font-medium text-stone-800">Quantità</label>
                              <input aria-label={`Quantità costo ${idx + 1}`} type="number" min={0} step={0.1} value={c.quantity} onChange={(e) => patch({ quantity: Number(e.target.value) })} className={inputCls} />
                            </div>
                            <div>
                              <label className="mb-0.5 block text-[11px] font-medium text-stone-800">Prezzo unitario ({c.currency})</label>
                              <input aria-label={`Prezzo unitario ${idx + 1}`} type="number" min={0} step={0.01} value={c.unit_price} onChange={(e) => patch({ unit_price: Number(e.target.value) })} className={inputCls} />
                            </div>
                            <div>
                              <label className="mb-0.5 block text-[11px] font-medium text-stone-800">Regione (obbl.)</label>
                              <input aria-label={`Regione costo ${idx + 1}`} value={c.region} onChange={(e) => patch({ region: e.target.value })} placeholder="eu-south-1" className={inputCls} />
                            </div>
                            <div>
                              <label className="mb-0.5 block text-[11px] font-medium text-stone-800">Data listino (obbl.)</label>
                              <input aria-label={`Data listino ${idx + 1}`} value={c.price_date} onChange={(e) => patch({ price_date: e.target.value })} placeholder="YYYY-MM-DD" className={inputCls} />
                            </div>
                            <div className="sm:col-span-2">
                              <label className="mb-0.5 block text-[11px] font-medium text-stone-800">Fonte listino (obbl.)</label>
                              <input aria-label={`Fonte listino ${idx + 1}`} value={c.source} onChange={(e) => patch({ source: e.target.value })} placeholder="es. AWS EC2 Pricing eu-south-1 (https://...)" className={inputCls} />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
