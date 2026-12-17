import { AlertTriangle, ArrowDown, ArrowUp, CheckCircle2, Plus, RefreshCw, RotateCcw, Save, ShieldAlert, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, errorText } from "../api";
import { localToday } from "../lib/editor";
import { moveOrderItem, RECOVERY_STRATEGY_LABEL, totalEstimatedMinutes, type DrPlan, type RecoveryGraph } from "../lib/recovery";
import type { Summary } from "../types";

interface Props {
  onOpen: (id: string) => void;
  refresh: unknown;
}

const inputCls =
  "w-full rounded border border-stone-300 bg-white px-2.5 py-1.5 text-sm text-stone-900 focus:border-teal-700 focus:outline-none";
const btnPrimary =
  "inline-flex items-center gap-1.5 rounded bg-teal-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-40";
const btnSecondary =
  "inline-flex items-center gap-1.5 rounded border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium text-stone-900 hover:border-teal-700 disabled:opacity-40";

const HAZARD_STYLE: Record<string, string> = {
  critical: "border-red-300 bg-red-50 text-red-900",
  high: "border-amber-300 bg-amber-50 text-amber-900",
  medium: "border-amber-200 bg-amber-50 text-amber-900",
  low: "border-stone-200 bg-stone-50 text-stone-800",
  info: "border-stone-200 bg-stone-50 text-stone-800",
};

export function DrPlanPanel({ onOpen, refresh }: Props) {
  const [plans, setPlans] = useState<DrPlan[]>([]);
  const [architectures, setArchitectures] = useState<Summary[]>([]);
  const [plan, setPlan] = useState<DrPlan | null>(null);
  const [graph, setGraph] = useState<RecoveryGraph | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setError(null);
    try {
      const [list, archs] = await Promise.all([api.drPlansList(), api.docList("architecture")]);
      setPlans(list);
      setArchitectures(archs);
      setPlan((prev) => {
        if (prev && list.some((p) => p.id === prev.id)) return prev;
        return list[0] ?? prev;
      });
    } catch (e) {
      setError(errorText(e));
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll, refresh]);

  const computeGraph = useCallback(async (p: DrPlan) => {
    if (!p.architecture_id) {
      setGraph(null);
      return;
    }
    try {
      const g = await api.drRecoveryGraph(p.architecture_id, p.custom_order, p.emergency_access_documented, localToday());
      setGraph(g);
    } catch (e) {
      setError(errorText(e));
      setGraph(null);
    }
  }, []);

  useEffect(() => {
    if (plan?.architecture_id) {
      void computeGraph(plan);
    } else {
      setGraph(null);
    }
  }, [plan, computeGraph]);

  const createPlan = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const created = await api.drPlanDefault(newTitle.trim() || "Piano Disaster Recovery");
      if (architectures.length > 0) {
        created.architecture_id = architectures[0].id;
      }
      setPlan(created);
      setNewTitle("");
      setNotice(`Bozza piano DR "${created.id}" pronta. Personalizza i campi e salva.`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const saveCurrent = async () => {
    if (!plan) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await api.drPlanSave(plan);
      setPlan(saved);
      setPlans(await api.drPlansList());
      setNotice(`Piano DR "${saved.id}" salvato in dr-plans/${saved.id}.json (incluso nei backup).`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const deleteCurrent = async (id: string) => {
    setBusy(true);
    setError(null);
    try {
      await api.drPlanDelete(id);
      const next = await api.drPlansList();
      setPlans(next);
      setPlan(next[0] ?? null);
      setNotice(`Piano DR "${id}" eliminato.`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const reorderGraphNode = (index: number, delta: -1 | 1) => {
    if (!plan || !graph) return;
    const baseIds = graph.nodes.map((n) => n.node_id);
    const nextOrder = moveOrderItem(baseIds, index, delta);
    setPlan({ ...plan, custom_order: nextOrder });
  };

  const totalStepMinutes = plan ? totalEstimatedMinutes(plan.steps) : 0;

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      <aside aria-label="Piani Disaster Recovery" className="flex w-80 shrink-0 flex-col border-r border-stone-200 bg-white">
        <div className="border-b border-stone-200 p-3">
          <label htmlFor="drp-new-title" className="mb-1 block text-xs font-medium text-stone-800">Nuovo piano DR</label>
          <div className="flex gap-1.5">
            <input
              id="drp-new-title"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="es. DR Core E-Commerce"
              className={inputCls}
            />
            <button type="button" className={btnSecondary} disabled={busy} onClick={() => void createPlan()} aria-label="Crea bozza piano DR">
              <Plus aria-hidden size={14} />
            </button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-stone-700">Piani salvati ({plans.length})</h2>
          {plans.length === 0 ? (
            <p className="mt-2 text-xs text-stone-700">Nessun piano DR salvato in <code className="font-mono">dr-plans/</code>. Crea il primo sopra.</p>
          ) : (
            <ul className="mt-2 space-y-1.5">
              {plans.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => setPlan(p)}
                    className={`w-full rounded border p-2.5 text-left text-xs ${
                      plan?.id === p.id ? "border-teal-700 bg-teal-50 text-teal-900" : "border-stone-200 hover:bg-stone-100"
                    }`}
                  >
                    <div className="font-mono text-[11px] font-semibold">{p.id}</div>
                    <div className="font-medium text-stone-900">{p.title}</div>
                    <div className="mt-0.5 text-[11px] text-stone-700">
                      RTO {p.rto_target_minutes}m · RPO {p.rpo_target_minutes}m · {p.architecture_id ?? "senza architettura"}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>

      <main className="min-w-0 flex-1 overflow-y-auto bg-stone-50 p-5">
        {error && (
          <div role="alert" className="mb-4 rounded border border-red-300 bg-red-50 px-4 py-2 text-sm text-red-900">
            {error}
          </div>
        )}
        {notice && (
          <div role="status" className="mb-4 rounded border border-emerald-300 bg-emerald-50 px-4 py-2 text-sm text-emerald-900">
            {notice}
          </div>
        )}

        {!plan ? (
          <div className="rounded-lg border border-stone-200 bg-white p-8 text-center">
            <h2 className="text-base font-semibold text-stone-900">Nessun Disaster Recovery Plan selezionato</h2>
            <p className="mt-1 text-sm text-stone-700">
              Crea un piano DR per definire RTO/RPO, trigger, autorità di decisione, failback e derivare il <strong>Recovery Dependency Graph</strong> dall&apos;architettura.
            </p>
            <button type="button" className={`${btnPrimary} mt-4`} onClick={() => void createPlan()}>
              <Plus aria-hidden size={15} /> Crea primo piano DR
            </button>
          </div>
        ) : (
          <div className="mx-auto max-w-5xl space-y-5">
            {/* Header Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-stone-200 bg-white p-4">
              <div>
                <div className="font-mono text-xs text-stone-700">{plan.id}</div>
                <h2 className="text-base font-semibold text-stone-900">{plan.title}</h2>
              </div>
              <div className="flex items-center gap-2">
                {plans.some((p) => p.id === plan.id) && (
                  <button type="button" className={btnSecondary} disabled={busy} onClick={() => void deleteCurrent(plan.id)}>
                    <Trash2 aria-hidden size={14} /> Elimina
                  </button>
                )}
                <button type="button" className={btnPrimary} disabled={busy} onClick={() => void saveCurrent()}>
                  <Save aria-hidden size={15} /> Salva piano DR
                </button>
              </div>
            </div>

            {/* DR Plan Metadata (§22.7) */}
            <section className="rounded-lg border border-stone-200 bg-white p-4">
              <h3 className="mb-3 text-sm font-semibold text-stone-900">1. Perimetro, obiettivi e governance del piano (§22.7)</h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label htmlFor="drp-title" className="mb-1 block text-xs font-medium text-stone-800">Titolo piano</label>
                  <input id="drp-title" value={plan.title} onChange={(e) => setPlan({ ...plan, title: e.target.value })} className={inputCls} />
                </div>
                <div>
                  <label htmlFor="drp-arch" className="mb-1 block text-xs font-medium text-stone-800">Architettura collegata</label>
                  <select
                    id="drp-arch"
                    value={plan.architecture_id ?? ""}
                    onChange={(e) => setPlan({ ...plan, architecture_id: e.target.value || null, custom_order: [] })}
                    className={inputCls}
                  >
                    <option value="">Nessuna architettura</option>
                    {architectures.map((a) => (
                      <option key={a.id} value={a.id}>{a.title} ({a.id})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="drp-strategy" className="mb-1 block text-xs font-medium text-stone-800">Strategia di recovery</label>
                  <select
                    id="drp-strategy"
                    value={plan.recovery_strategy}
                    onChange={(e) => setPlan({ ...plan, recovery_strategy: e.target.value })}
                    className={inputCls}
                  >
                    {Object.entries(RECOVERY_STRATEGY_LABEL).map(([k, lbl]) => (
                      <option key={k} value={k}>{lbl}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="drp-rto" className="mb-1 block text-xs font-medium text-stone-800">RTO obiettivo (minuti)</label>
                  <input id="drp-rto" type="number" min={1} value={plan.rto_target_minutes} onChange={(e) => setPlan({ ...plan, rto_target_minutes: Number(e.target.value) })} className={inputCls} />
                </div>
                <div>
                  <label htmlFor="drp-rpo" className="mb-1 block text-xs font-medium text-stone-800">RPO obiettivo (minuti)</label>
                  <input id="drp-rpo" type="number" min={0} value={plan.rpo_target_minutes} onChange={(e) => setPlan({ ...plan, rpo_target_minutes: Number(e.target.value) })} className={inputCls} />
                </div>
                <div className="sm:col-span-3">
                  <label htmlFor="drp-scenario" className="mb-1 block text-xs font-medium text-stone-800">Scenario di disastro</label>
                  <input id="drp-scenario" value={plan.disaster_scenario} onChange={(e) => setPlan({ ...plan, disaster_scenario: e.target.value })} className={inputCls} />
                </div>
                <div>
                  <label htmlFor="drp-owner" className="mb-1 block text-xs font-medium text-stone-800">Owner</label>
                  <input id="drp-owner" value={plan.owner} onChange={(e) => setPlan({ ...plan, owner: e.target.value })} className={inputCls} />
                </div>
                <div>
                  <label htmlFor="drp-auth" className="mb-1 block text-xs font-medium text-stone-800">Autorità di attivazione</label>
                  <input id="drp-auth" value={plan.decision_authority} onChange={(e) => setPlan({ ...plan, decision_authority: e.target.value })} className={inputCls} />
                </div>
                <div>
                  <label htmlFor="drp-env" className="mb-1 block text-xs font-medium text-stone-800">Ambiente di ripristino</label>
                  <input id="drp-env" value={plan.recovery_environment} onChange={(e) => setPlan({ ...plan, recovery_environment: e.target.value })} className={inputCls} />
                </div>
                <div className="sm:col-span-3">
                  <label htmlFor="drp-trigger" className="mb-1 block text-xs font-medium text-stone-800">Trigger di attivazione</label>
                  <input id="drp-trigger" value={plan.trigger} onChange={(e) => setPlan({ ...plan, trigger: e.target.value })} className={inputCls} />
                </div>
                <div className="sm:col-span-3">
                  <label htmlFor="drp-failback" className="mb-1 block text-xs font-medium text-stone-800">Piano di failback</label>
                  <textarea id="drp-failback" rows={2} value={plan.failback_plan} onChange={(e) => setPlan({ ...plan, failback_plan: e.target.value })} className={inputCls} />
                </div>
                <div className="sm:col-span-3">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-stone-900">
                    <input
                      type="checkbox"
                      checked={plan.emergency_access_documented}
                      onChange={(e) => setPlan({ ...plan, emergency_access_documented: e.target.checked })}
                    />
                    Accessi di emergenza (break-glass) documentati fuori banda e indipendenti dall&apos;IdP primario (§22.8)
                  </label>
                </div>
              </div>
            </section>

            {/* Recovery Dependency Graph (§22.8) */}
            <section aria-label="Recovery Dependency Graph" className="rounded-lg border border-stone-200 bg-white p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-stone-900">2. Recovery Dependency Graph (ordine di ripristino derivato)</h3>
                  <p className="text-xs text-stone-700">
                    Derivato invertendo il grafo delle dipendenze dell&apos;architettura. Riordina manualmente se necessario: Stratum segnala dipendenze circolari, bootstrap e repository backup autocontenuti.
                  </p>
                </div>
                <div className="flex gap-2">
                  {plan.custom_order.length > 0 && (
                    <button type="button" className={btnSecondary} onClick={() => setPlan({ ...plan, custom_order: [] })}>
                      <RotateCcw aria-hidden size={13} /> Ripristina ordine derivato
                    </button>
                  )}
                  {plan.architecture_id && (
                    <button type="button" className={btnSecondary} onClick={() => void computeGraph(plan)}>
                      <RefreshCw aria-hidden size={13} /> Ricalcola
                    </button>
                  )}
                </div>
              </div>

              {!graph ? (
                <p className="rounded border border-stone-200 bg-stone-50 p-3 text-xs text-stone-700">
                  Collega un&apos;architettura nel campo «Architettura collegata» per derivare automaticamente la sequenza di ripristino e l&apos;analisi dei rischi strutturali.
                </p>
              ) : (
                <div className="space-y-4">
                  {/* Structural Hazards */}
                  {graph.hazards.length === 0 ? (
                    <div className="flex items-center gap-2 rounded border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                      <CheckCircle2 aria-hidden size={15} />
                      Nessun rischio strutturale rilevato (nessun ciclo, nessun repository backup circolare, tutti gli elementi stateful coperti).
                    </div>
                  ) : (
                    <div className="space-y-2" role="region" aria-label="Rischi strutturali del ripristino">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-900">
                        <ShieldAlert aria-hidden size={14} className="text-red-800" />
                        Rischi strutturali rilevati ({graph.hazards.length})
                      </div>
                      {graph.hazards.map((h, i) => (
                        <div key={`${h.kind}-${i}`} className={`rounded border p-2.5 text-xs ${HAZARD_STYLE[h.severity] ?? HAZARD_STYLE.info}`}>
                          <div className="flex items-center gap-1.5 font-semibold">
                            <AlertTriangle aria-hidden size={13} />
                            [{h.severity.toUpperCase()}] {h.message}
                          </div>
                          <p className="mt-1">{h.recommendation}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Ordered Recovery Nodes */}
                  <div className="overflow-x-auto rounded border border-stone-200">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-stone-100 text-stone-800">
                        <tr>
                          <th className="p-2">Ordine</th>
                          <th className="p-2">Tier</th>
                          <th className="p-2">Componente</th>
                          <th className="p-2">Richiede prima</th>
                          <th className="p-2">Backup</th>
                          <th className="p-2 text-right">Riordina</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-200">
                        {graph.nodes.map((n, idx) => (
                          <tr key={n.node_id} className="bg-white">
                            <td className="p-2 font-mono font-semibold text-stone-900">
                              #{n.order} {n.manual_override && <span className="rounded bg-amber-100 px-1 text-[10px] text-amber-900">manuale</span>}
                            </td>
                            <td className="p-2 text-stone-700">T{n.tier} · {n.tier_label}</td>
                            <td className="p-2">
                              <strong className="text-stone-900">{n.name}</strong>
                              <span className="ml-1 font-mono text-[11px] text-stone-700">({n.component})</span>
                            </td>
                            <td className="p-2 font-mono text-[11px] text-stone-700">{n.depends_on.length ? n.depends_on.join(", ") : "—"}</td>
                            <td className="p-2">
                              <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
                                n.backup_status === "verified"
                                  ? "bg-emerald-100 text-emerald-900"
                                  : n.backup_status === "missing" || n.backup_status === "failed"
                                    ? "bg-red-100 text-red-900"
                                    : "bg-stone-100 text-stone-800"
                              }`}>
                                {n.backup_status}
                              </span>
                              {n.backup_strategy_ids.map((bid) => (
                                <button key={bid} type="button" onClick={() => onOpen(bid)} className="ml-1 font-mono text-[11px] text-teal-800 underline">
                                  {bid}
                                </button>
                              ))}
                            </td>
                            <td className="p-2 text-right">
                              <span className="inline-flex gap-1">
                                <button
                                  type="button"
                                  aria-label={`Anticipa ${n.name}`}
                                  disabled={idx === 0}
                                  onClick={() => reorderGraphNode(idx, -1)}
                                  className="rounded border border-stone-300 bg-white p-1 text-stone-900 disabled:opacity-40"
                                >
                                  <ArrowUp aria-hidden size={12} />
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Posticipa ${n.name}`}
                                  disabled={idx === graph.nodes.length - 1}
                                  onClick={() => reorderGraphNode(idx, 1)}
                                  className="rounded border border-stone-300 bg-white p-1 text-stone-900 disabled:opacity-40"
                                >
                                  <ArrowDown aria-hidden size={12} />
                                </button>
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </section>

            {/* Recovery Steps Summary */}
            <section className="rounded-lg border border-stone-200 bg-white p-4">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-stone-900">3. Sequenza operativa di ripristino ({plan.steps.length} fasi)</h3>
                <span className={`rounded px-2 py-0.5 text-xs font-medium ${totalStepMinutes > plan.rto_target_minutes ? "bg-amber-100 text-amber-900" : "bg-emerald-100 text-emerald-900"}`}>
                  Durata stimata fasi: {totalStepMinutes} min (obiettivo RTO: {plan.rto_target_minutes} min)
                </span>
              </div>
              <ol className="space-y-1.5 text-xs">
                {plan.steps.map((st, idx) => (
                  <li key={st.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-stone-200 bg-stone-50 px-3 py-2">
                    <div>
                      <strong className="text-stone-900">{idx + 1}. {st.title}</strong>
                      <span className="ml-2 text-stone-700">Owner: {st.owner} · Verifica: {st.verification}</span>
                    </div>
                    <span className="font-mono text-stone-800">{st.estimated_minutes} min</span>
                  </li>
                ))}
              </ol>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
