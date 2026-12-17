import { save } from "@tauri-apps/plugin-dialog";
import { useEffect, useMemo, useState } from "react";
import { api, errorText } from "../api";
import { CRITICALITY_LABEL, localToday, type EditableKind } from "../lib/editor";
import {
  BACKLOG_STATUS_LABEL, BACKLOG_TYPE_LABEL, buildReport, context, ESCALATION_LABEL, HORIZON_LABEL, isOpenItem, MODEL_LABEL, PHASES,
  planProgress, planTasks, QUADRANT_LABEL, quadrant, raciMatrix, raciRows, rank, roadmap, score, weightedLevel,
  type Audience, type Model, type Ranked,
} from "../lib/governance";
import { riskLevel, riskScore } from "../lib/inventory";
import type { Doc, DocKind, Status, Summary } from "../types";
import { CapacityFinopsPanel } from "./CapacityFinopsPanel";
import { Badge, CriticalityBadge, DocView } from "./DocView";
import { Markdown } from "./Markdown";
import { ReadinessPanel } from "./ReadinessPanel";

type Tab = "backlog" | "roadmap" | "debt" | "raci" | "onboarding" | "readiness" | "finops" | "report";
const TABS: [Tab, string][] = [
  ["backlog", "Backlog"], ["roadmap", "Roadmap"], ["debt", "Debito tecnico"], ["raci", "RACI"], ["onboarding", "Onboarding 90 giorni"], ["readiness", "Readiness Review"], ["finops", "Capacity & FinOps"], ["report", "Report"],
];

interface Props {
  status: Status;
  selected: string | null;
  onSelect: (id: string | null) => void;
  onOpen: (id: string) => void;
  onEdit: (kind: EditableKind, doc: Doc | undefined, existingIds: string[]) => void;
  /** A document was saved from inside the area (onboarding checklist). */
  onStatus: (status: Status) => void;
}

function useKind(kind: DocKind, refresh: unknown): Summary[] {
  const [docs, setDocs] = useState<Summary[]>([]);
  useEffect(() => {
    api.docList(kind).then(setDocs, () => setDocs([]));
  }, [kind, refresh]);
  return docs;
}

const LEVEL_STYLE: Record<string, string> = { alta: "bg-red-100 text-red-800", media: "bg-amber-100 text-amber-900", bassa: "bg-stone-200 text-stone-700" };
const box = "rounded-lg border border-stone-200 bg-white p-4";
const heading = "mb-2 text-xs font-semibold tracking-wide text-stone-500 uppercase";
const link = "text-teal-700 hover:underline";

const tabOf = (id: string): Tab | null => (id.startsWith("BL-") ? "backlog" : id.startsWith("RACI-") ? "raci" : id.startsWith("ONB-") ? "onboarding" : id.startsWith("PRR-") ? "readiness" : null);

function ScoreBadge({ r, model }: { r: Ranked; model: Model }) {
  if (r.escalated) return <span className="w-12 shrink-0 rounded bg-red-700 py-0.5 text-center text-xs font-semibold text-white" title="Escalation">ESC</span>;
  if (!r.score) return <span className="w-12 shrink-0 rounded bg-stone-100 py-0.5 text-center text-xs text-stone-400" title="Dati incompleti">—</span>;
  const style = model === "weighted" ? LEVEL_STYLE[weightedLevel(r.score.value)] : "bg-sky-100 text-sky-800";
  return <span className={`w-12 shrink-0 rounded py-0.5 text-center text-xs font-semibold tabular-nums ${style}`}>{r.score.value >= 100 ? Math.round(r.score.value) : r.score.value.toFixed(2)}</span>;
}

export function Governance({ status, selected, onSelect, onOpen, onEdit, onStatus }: Props) {
  const refresh = status;
  const backlog = useKind("backlog_item", refresh);
  const raci = useKind("raci", refresh);
  const plans = useKind("onboarding", refresh);
  const assets = useKind("asset", refresh);
  const risks = useKind("risk", refresh);
  const adrs = useKind("adr", refresh);
  const [tab, setTab] = useState<Tab>("backlog");
  const [model, setModel] = useState<Model>("weighted");

  // Search and links land here with an id: show the view that owns it.
  useEffect(() => {
    const t = selected && tabOf(selected);
    if (t && t !== tab && !(t === "backlog" && (tab === "roadmap" || tab === "debt"))) setTab(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);

  const openItem = (id: string) => {
    setTab("backlog");
    onSelect(id);
  };

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 bg-white px-5 pt-3">
        <div className="pb-2">
          <h1 className="font-semibold">Product Governance</h1>
          <p className="text-xs text-stone-500">Backlog, priorità esplicite, responsabilità e report dal workspace. I punteggi motivano le decisioni, non le prendono.</p>
        </div>
        <nav className="flex gap-1" role="tablist" aria-label="Viste governance">
          {TABS.map(([t, label]) => (
            <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`rounded-t px-3 py-1.5 text-sm ${tab === t ? "bg-stone-100 font-semibold" : "text-stone-600 hover:bg-stone-50"}`}>
              {label}
            </button>
          ))}
        </nav>
      </header>
      <div className="min-h-0 flex-1 bg-stone-100">
        {tab === "backlog" && <Backlog {...{ backlog, assets, risks, adrs, model, setModel, selected, onSelect, onOpen, onEdit, refresh }} />}
        {tab === "roadmap" && <Roadmap backlog={backlog} model={model} onPick={openItem} />}
        {tab === "debt" && <Debt backlog={backlog} onPick={openItem} />}
        {tab === "raci" && <Raci {...{ raci, selected, onSelect, onOpen, onEdit, refresh }} />}
        {tab === "onboarding" && <Onboarding {...{ plans, selected, onSelect, onOpen, onEdit, onStatus, refresh }} />}
        {tab === "readiness" && <ReadinessPanel selected={selected} onSelect={onSelect} onOpen={onOpen} onStatus={onStatus} refresh={refresh} />}
        {tab === "finops" && <CapacityFinopsPanel refresh={refresh} />}
        {tab === "report" && <Report {...{ status, backlog, risks, assets, adrs, plans }} />}
      </div>
    </div>
  );
}

function ListPane({ children, onNew, newLabel }: { children: React.ReactNode; onNew: () => void; newLabel: string }) {
  return (
    <aside className="flex w-96 shrink-0 flex-col border-r border-stone-200 bg-white">
      <div className="flex justify-end border-b border-stone-200 px-4 py-2 text-sm">
        <button onClick={onNew} className={link}>+ {newLabel}</button>
      </div>
      {children}
    </aside>
  );
}

interface BacklogProps {
  backlog: Summary[];
  assets: Summary[];
  risks: Summary[];
  adrs: Summary[];
  model: Model;
  setModel: (m: Model) => void;
  selected: string | null;
  onSelect: (id: string) => void;
  onOpen: (id: string) => void;
  onEdit: Props["onEdit"];
  refresh: unknown;
}

function Backlog({ backlog, assets, risks, adrs, model, setModel, selected, onSelect, onOpen, onEdit, refresh }: BacklogProps) {
  const [type, setType] = useState("");
  const [showClosed, setShowClosed] = useState(false);
  const ranked = rank(backlog.filter((b) => !type || b.meta.item_type === type), model);
  const closed = backlog.filter((b) => !isOpenItem(b) && (!type || b.meta.item_type === type)).sort((a, b) => String(b.meta.closed_at ?? "").localeCompare(String(a.meta.closed_at ?? "")) || a.id.localeCompare(b.id));
  const ids = backlog.map((b) => b.id);
  const current = backlog.find((b) => b.id === selected);

  return (
    <div className="flex h-full">
      <ListPane onNew={() => onEdit("backlog_item", undefined, ids)} newLabel="Nuovo item">
        <div className="space-y-2 border-b border-stone-200 p-3 text-sm">
          <label className="flex items-center justify-between gap-2">Ordina per
            <select aria-label="Modello di priorità" className="rounded border border-stone-300 px-2 py-1" value={model} onChange={(e) => setModel(e.target.value as Model)}>
              {(Object.keys(MODEL_LABEL) as Model[]).map((m) => <option key={m} value={m}>{MODEL_LABEL[m]}</option>)}
            </select>
          </label>
          <label className="flex items-center justify-between gap-2">Tipo
            <select aria-label="Filtro tipo" className="rounded border border-stone-300 px-2 py-1" value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">Tutti</option>
              {Object.entries(BACKLOG_TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-1.5 text-xs text-stone-500"><input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} /> Mostra completati e abbandonati</label>
        </div>
        <ol className="flex-1 overflow-y-auto" aria-label="Backlog in ordine di priorità">
          {ranked.map((r) => (
            <li key={r.item.id}>
              <button onClick={() => onSelect(r.item.id)} className={`flex w-full items-center gap-3 px-4 py-2 text-left text-sm ${r.item.id === selected ? "bg-teal-50" : "hover:bg-stone-100"}`}>
                <ScoreBadge r={r} model={model} />
                <span className="min-w-0">
                  <span className="block font-mono text-xs text-stone-500">{r.item.id} · {BACKLOG_STATUS_LABEL[String(r.item.meta.status)]}{typeof r.item.meta.horizon === "string" ? ` · ${HORIZON_LABEL[r.item.meta.horizon]}` : ""}</span>
                  <span className="block truncate">{r.item.title}</span>
                </span>
              </button>
            </li>
          ))}
          {ranked.length === 0 && <li className="px-4 py-2 text-sm text-stone-500">Nessun item aperto.</li>}
          {showClosed && closed.map((b) => (
            <li key={b.id}>
              <button onClick={() => onSelect(b.id)} className={`flex w-full items-center gap-3 px-4 py-2 text-left text-sm text-stone-500 ${b.id === selected ? "bg-teal-50" : "hover:bg-stone-100"}`}>
                <span className="w-12 shrink-0 text-center text-xs">{b.meta.status === "done" ? "✓" : "✕"}</span>
                <span className="min-w-0"><span className="block font-mono text-xs">{b.id} · {BACKLOG_STATUS_LABEL[String(b.meta.status)]}</span><span className="block truncate">{b.title}</span></span>
              </button>
            </li>
          ))}
        </ol>
        <p className="border-t border-stone-200 px-4 py-2 text-xs text-stone-500">Escalation in cima, poi punteggio {MODEL_LABEL[model]}, poi item senza dati.</p>
      </ListPane>
      <main className="flex-1 overflow-y-auto">
        {current ? (
          <DocView id={current.id} onOpen={onOpen} refresh={refresh} onEdit={(d) => onEdit("backlog_item", d, ids)}>
            <PriorityPanel item={current} assets={assets} risks={risks} adrs={adrs} onOpen={onOpen} />
          </DocView>
        ) : (
          <p className="p-10 text-stone-500">{backlog.length ? "Seleziona un item." : "Backlog vuoto: crea il primo item con + Nuovo item."}</p>
        )}
      </main>
    </div>
  );
}

function PriorityPanel({ item, assets, risks, adrs, onOpen }: { item: Summary; assets: Summary[]; risks: Summary[]; adrs: Summary[]; onOpen: (id: string) => void }) {
  const m = item.meta;
  const ctx = context(item, assets, risks);
  const q = quadrant(m);
  const listed = (key: string) => (Array.isArray(m[key]) ? (m[key] as string[]) : []);
  return (
    <div className="mt-6 grid max-w-3xl grid-cols-2 gap-4" data-testid="priority-panel">
      <section className={box}>
        <h2 className={heading}>Priorità</h2>
        {typeof m.escalation === "string" && <p className="mb-2 rounded bg-red-50 px-2 py-1 text-sm text-red-900"><strong>{ESCALATION_LABEL[m.escalation]}</strong>: {String(m.escalation_note ?? "")}</p>}
        <dl className="space-y-2 text-sm">
          {(Object.keys(MODEL_LABEL) as Model[]).map((model) => {
            const s = score(m, model);
            return (
              <div key={model}>
                <dt className="font-medium">{MODEL_LABEL[model]} {s && <span className="tabular-nums">{s.value.toFixed(2)}{model === "weighted" && ` · ${weightedLevel(s.value)}`}</span>}</dt>
                <dd className="text-xs text-stone-500">{s ? s.formula : "dati incompleti"}</dd>
              </div>
            );
          })}
          {q && <div><dt className="font-medium">Impatto / sforzo</dt><dd className="text-xs text-stone-500">{QUADRANT_LABEL[q]}</dd></div>}
        </dl>
      </section>
      <section className={box}>
        <h2 className={heading}>Contesto operativo</h2>
        <p className="mb-2 text-sm">
          Criticità massima: {ctx.criticality ? CRITICALITY_LABEL[ctx.criticality] : "nessun asset collegato"} · Rischio aperto: {ctx.riskScore ? `${ctx.riskScore} (${riskLevel(ctx.riskScore)})` : "nessuno"}
        </p>
        <ul className="space-y-0.5 text-sm">
          {listed("assets").map((id) => { const a = assets.find((x) => x.id === id); return <li key={id}><button className={link} onClick={() => onOpen(id)}>{a?.title ?? id}</button> {a && <CriticalityBadge value={a.meta.criticality} />}</li>; })}
          {listed("risks").map((id) => { const r = risks.find((x) => x.id === id); return <li key={id}><button className={link} onClick={() => onOpen(id)}>{r?.title ?? id}</button> {r && <Badge>{riskScore(r.meta)}</Badge>}</li>; })}
          {listed("decisions").map((id) => <li key={id}><button className={link} onClick={() => onOpen(id)}>{adrs.find((x) => x.id === id)?.title ?? id}</button> <span className="text-xs text-stone-500">ADR</span></li>)}
        </ul>
      </section>
    </div>
  );
}

function Roadmap({ backlog, model, onPick }: { backlog: Summary[]; model: Model; onPick: (id: string) => void }) {
  const map = roadmap(backlog, model);
  const columns: [keyof typeof map, string][] = [["now", HORIZON_LABEL.now], ["next", HORIZON_LABEL.next], ["later", HORIZON_LABEL.later], ["unplanned", "Non pianificati"]];
  return (
    <div className="grid h-full grid-cols-4 gap-3 overflow-y-auto p-4">
      {columns.map(([key, label]) => (
        <section key={key} aria-label={`Roadmap ${label}`} className="flex flex-col rounded-lg bg-stone-200/60 p-2">
          <h2 className="px-1 pb-2 text-sm font-semibold">{label} <span className="font-normal text-stone-500">({map[key].length})</span></h2>
          <ul className="space-y-2">
            {map[key].map((r) => (
              <li key={r.item.id}>
                <button onClick={() => onPick(r.item.id)} className="flex w-full items-start gap-2 rounded border border-stone-200 bg-white p-2 text-left text-sm hover:border-teal-600">
                  <ScoreBadge r={r} model={model} />
                  <span className="min-w-0">
                    <span className="block">{r.item.title}</span>
                    <span className="block text-xs text-stone-500">{BACKLOG_TYPE_LABEL[String(r.item.meta.item_type)]} · {BACKLOG_STATUS_LABEL[String(r.item.meta.status)]}{typeof r.item.meta.owner === "string" ? ` · ${r.item.meta.owner}` : ""}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Debt({ backlog, onPick }: { backlog: Summary[]; onPick: (id: string) => void }) {
  const debt = rank(backlog.filter((b) => b.meta.item_type === "tech-debt"), "weighted");
  const quadrants = debt.reduce<Record<string, number>>((acc, r) => { const q = quadrant(r.item.meta); if (q) acc[q] = (acc[q] ?? 0) + 1; return acc; }, {});
  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mb-4 flex flex-wrap gap-3">
        <div className={box}><div className="text-xs text-stone-500">Debito aperto</div><div className="text-xl font-semibold tabular-nums">{debt.length}</div></div>
        {Object.entries(QUADRANT_LABEL).map(([q, label]) => <div key={q} className={box}><div className="text-xs text-stone-500">{label}</div><div className="text-xl font-semibold tabular-nums">{quadrants[q] ?? 0}</div></div>)}
      </div>
      <table className="w-full max-w-5xl rounded-lg bg-white text-sm" aria-label="Registro del debito tecnico">
        <thead className="text-left text-xs text-stone-500"><tr><th className="p-2">Item</th><th className="p-2">Costo del rinvio</th><th className="p-2">Punteggio</th><th className="p-2">Impatto/sforzo</th><th className="p-2">Responsabile</th></tr></thead>
        <tbody>
          {debt.map((r) => {
            const q = quadrant(r.item.meta);
            return (
              <tr key={r.item.id} className="border-t border-stone-100 align-top">
                <td className="p-2"><button className={link} onClick={() => onPick(r.item.id)}>{r.item.title}</button><div className="font-mono text-xs text-stone-500">{r.item.id}</div></td>
                <td className="p-2">{String(r.item.meta.interest ?? "—")}</td>
                <td className="p-2 tabular-nums">{r.escalated ? "Escalation" : r.score ? `${r.score.value.toFixed(2)} · ${weightedLevel(r.score.value)}` : "—"}</td>
                <td className="p-2">{q ? QUADRANT_LABEL[q] : "—"}</td>
                <td className="p-2">{String(r.item.meta.owner ?? "—")}</td>
              </tr>
            );
          })}
          {debt.length === 0 && <tr><td className="p-3 text-stone-500" colSpan={5}>Nessun debito tecnico aperto. Registralo come item di tipo «Debito tecnico».</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

interface DocListProps {
  selected: string | null;
  onSelect: (id: string) => void;
  onOpen: (id: string) => void;
  onEdit: Props["onEdit"];
  refresh: unknown;
}

function SimpleList({ docs, selected, onSelect, empty, sub }: { docs: Summary[]; selected: string | null; onSelect: (id: string) => void; empty: string; sub: (d: Summary) => string }) {
  return (
    <ul className="flex-1 overflow-y-auto">
      {docs.map((d) => (
        <li key={d.id}>
          <button onClick={() => onSelect(d.id)} className={`block w-full px-4 py-2 text-left text-sm ${d.id === selected ? "bg-teal-50" : "hover:bg-stone-100"}`}>
            <span className="block font-mono text-xs text-stone-500">{d.id} · {sub(d)}</span>
            <span className="block truncate">{d.title}</span>
          </button>
        </li>
      ))}
      {docs.length === 0 && <li className="px-4 py-2 text-sm text-stone-500">{empty}</li>}
    </ul>
  );
}

function Raci({ raci, selected, onSelect, onOpen, onEdit, refresh }: DocListProps & { raci: Summary[] }) {
  const ids = raci.map((r) => r.id);
  const current = raci.find((r) => r.id === selected);
  const rows = current ? raciRows(current.meta) : [];
  const matrix = raciMatrix(rows);
  return (
    <div className="flex h-full">
      <ListPane onNew={() => onEdit("raci", undefined, ids)} newLabel="Nuova matrice">
        <SimpleList docs={raci} selected={selected} onSelect={onSelect} empty="Nessuna matrice RACI." sub={(d) => `${raciRows(d.meta).length} attività`} />
      </ListPane>
      <main className="flex-1 overflow-y-auto">
        {current ? (
          <DocView id={current.id} onOpen={onOpen} refresh={refresh} onEdit={(d) => onEdit("raci", d, ids)}>
            <div className={`mt-6 max-w-4xl overflow-x-auto ${box}`}>
              <table className="w-full text-sm" aria-label="Matrice RACI">
                <thead className="text-left text-xs text-stone-500">
                  <tr><th className="p-2">Attività</th>{matrix.people.map((p) => <th key={p} className="p-2 text-center">{p}</th>)}</tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={i} className="border-t border-stone-100">
                      <td className="p-2">{r.activity}</td>
                      {matrix.cells[i].map((c, j) => <td key={j} className={`p-2 text-center font-semibold ${c.includes("A") ? "text-teal-800" : ""}`}>{c}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-2 text-xs text-stone-500">R esegue · A risponde del risultato (uno solo) · C consultato prima · I informato dopo.</p>
            </div>
          </DocView>
        ) : (
          <p className="p-10 text-stone-500">Seleziona una matrice o creane una per chiarire chi decide e chi esegue.</p>
        )}
      </main>
    </div>
  );
}

function Onboarding({ plans, selected, onSelect, onOpen, onEdit, onStatus, refresh }: DocListProps & { plans: Summary[]; onStatus: Props["onStatus"] }) {
  const ids = plans.map((p) => p.id);
  const current = plans.find((p) => p.id === selected);
  const today = localToday();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Ticks a task and saves the plan, with the usual revision check. */
  const toggle = async (index: number) => {
    if (!current) return;
    setBusy(true);
    setError(null);
    try {
      const doc = await api.docGet(current.id);
      const tasks = planTasks(doc.meta).map((t, i) => (i === index ? { ...t, done: !t.done || undefined } : t)).map((t) => JSON.parse(JSON.stringify(t)));
      const [, s] = await api.docSave({ original_id: doc.id, base_revision: doc.revision, meta: { ...doc.meta, tasks }, body: doc.body, bump: null, note: null, today });
      onStatus(s);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const progress = current ? planProgress(current.meta, today) : null;
  const tasks = current ? planTasks(current.meta) : [];
  return (
    <div className="flex h-full">
      <ListPane onNew={() => onEdit("onboarding", undefined, ids)} newLabel="Nuovo piano">
        <SimpleList docs={plans} selected={selected} onSelect={onSelect} empty="Nessun piano. Il nuovo piano parte dai deliverable dei 90 giorni." sub={(d) => `dal ${String(d.meta.start_date)}`} />
      </ListPane>
      <main className="flex-1 overflow-y-auto">
        {current && progress ? (
          <DocView id={current.id} onOpen={onOpen} refresh={refresh} onEdit={(d) => onEdit("onboarding", d, ids)}>
            <p className="mt-4 text-sm" role="status">
              {progress.day < 1 ? `Inizia tra ${1 - progress.day} giorni (${String(current.meta.start_date)}).` : progress.day > 90 ? `Concluso: giorno ${progress.day}.` : `Giorno ${progress.day} di 90 · fase ${progress.currentPhase}.`}
            </p>
            {error && <p role="alert" className="mt-2 text-sm text-red-800">{error}</p>}
            <div className="mt-4 grid max-w-5xl grid-cols-3 gap-4">
              {PHASES.map((ph) => {
                const p = progress.phases[ph.phase - 1];
                return (
                  <section key={ph.phase} aria-label={`Fase ${ph.phase}`} className={`${box} ${progress.currentPhase === ph.phase ? "ring-2 ring-teal-600" : ""}`}>
                    <div className="text-xs text-stone-500">Giorni {ph.days}</div>
                    <h2 className="font-semibold">{ph.title}</h2>
                    <div className="mt-1 text-xs text-stone-500">{p.done}/{p.total} completate{p.late ? <span className="text-red-700"> · {p.late} in ritardo</span> : null}</div>
                    <div className="mt-2 h-1.5 rounded bg-stone-200"><div className="h-1.5 rounded bg-teal-600" style={{ width: `${p.total ? (100 * p.done) / p.total : 0}%` }} /></div>
                    <ul className="mt-3 space-y-1.5 text-sm">
                      {tasks.map((t, i) => t.phase === ph.phase && (
                        <li key={i}>
                          <label className="flex gap-2">
                            <input type="checkbox" disabled={busy} checked={!!t.done} onChange={() => toggle(i)} />
                            <span className={t.done ? "text-stone-400 line-through" : ""}>{t.task}{t.deliverable && <span className="block text-xs text-stone-500">→ {t.deliverable}</span>}</span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  </section>
                );
              })}
            </div>
          </DocView>
        ) : (
          <p className="p-10 text-stone-500">Seleziona un piano o creane uno con + Nuovo piano.</p>
        )}
      </main>
    </div>
  );
}

function Report({ status, backlog, risks, assets, adrs, plans }: { status: Status; backlog: Summary[]; risks: Summary[]; assets: Summary[]; adrs: Summary[]; plans: Summary[] }) {
  const [days, setDays] = useState(30);
  const [audience, setAudience] = useState<Audience>("management");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const today = localToday();
  const text = useMemo(
    () => buildReport({ workspace: status.manifest.name, today, days, audience, backlog, risks, assets, adrs, plans, invalidDocuments: status.issues.length }),
    [status, today, days, audience, backlog, risks, assets, adrs, plans],
  );

  const saveReport = async () => {
    setNotice(null);
    setError(null);
    const sep = status.path.includes("\\") ? "\\" : "/";
    const path = await save({ title: "Salva report", defaultPath: `${status.path}${sep}reports${sep}report-${today}-${audience}.md`, filters: [{ name: "Markdown", extensions: ["md"] }] });
    if (!path) return;
    try {
      await api.reportSave(path, text);
      setNotice(`Salvato in ${path}`);
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-4 border-b border-stone-200 bg-white px-5 py-2 text-sm">
        <label>Periodo{" "}
          <select aria-label="Periodo del report" className="rounded border border-stone-300 px-2 py-1" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {[7, 14, 30, 90].map((d) => <option key={d} value={d}>ultimi {d} giorni</option>)}
          </select>
        </label>
        <label>Destinatari{" "}
          <select aria-label="Destinatari del report" className="rounded border border-stone-300 px-2 py-1" value={audience} onChange={(e) => setAudience(e.target.value as Audience)}>
            <option value="management">Management</option>
            <option value="technical">Team tecnici</option>
          </select>
        </label>
        <button onClick={saveReport} className="ml-auto rounded bg-teal-700 px-4 py-1.5 font-medium text-white hover:bg-teal-800">Salva Markdown…</button>
      </div>
      {notice && <p role="status" className="bg-teal-50 px-5 py-1.5 text-sm text-teal-900">{notice}</p>}
      {error && <p role="alert" className="bg-red-50 px-5 py-1.5 text-sm text-red-800">{error}</p>}
      <div className="flex-1 overflow-y-auto px-10 py-6" data-testid="report-preview">
        <div className="mx-auto max-w-3xl rounded-lg bg-white p-8 shadow-sm"><Markdown text={text} /></div>
      </div>
    </div>
  );
}
