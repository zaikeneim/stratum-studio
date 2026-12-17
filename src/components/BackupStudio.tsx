import { listen } from "@tauri-apps/api/event";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, errorText } from "../api";
import { comparable, CONSISTENCY_LABEL, DR_STATUS_LABEL, GRANULARITY_LABEL, minutes, OUTCOME_LABEL, residualRisk, SCENARIO_LABEL, seconds, SEVERITY_ORDER, STORAGE_CLASS_LABEL, type Assessment, type DrDoctor } from "../lib/dr";
import { BACKUP_METHODS, BACKUP_TECHNOLOGY_LABEL, localToday, type EditableKind } from "../lib/editor";
import { appendLog } from "../lib/lab";
import type { Doc, Status, Summary } from "../types";
import { DocView } from "./DocView";
import { DrPlanPanel } from "./DrPlanPanel";

interface Props {
  selected: string | null;
  onSelect: (id: string) => void;
  onOpen: (id: string) => void;
  onEdit: (kind: EditableKind, doc: Doc | undefined, existingIds: string[]) => void;
  onStatus: (s: Status) => void;
  refresh: unknown;
}

const METHOD_LABEL: Record<string, string> = Object.fromEntries(BACKUP_METHODS.map((m) => [m[1], m[2]]));
const ROWS = [1_000, 10_000, 100_000, 1_000_000];

const STATUS_STYLE: Record<string, string> = {
  verified: "bg-emerald-100 text-emerald-900",
  stale: "bg-amber-100 text-amber-900",
  outdated: "bg-amber-100 text-amber-900",
  partial: "bg-amber-100 text-amber-900",
  failed: "bg-red-700 text-white",
};

function StatusBadge({ status }: { status?: string }) {
  if (!status) return null;
  return <span className={`rounded px-1.5 py-0.5 text-xs ${STATUS_STYLE[status] ?? "bg-stone-200 text-stone-800"}`}>{DR_STATUS_LABEL[status] ?? status}</span>;
}

const SEVERITY_STYLE: Record<string, string> = {
  critical: "bg-red-700 text-white", high: "bg-red-100 text-red-900", medium: "bg-amber-100 text-amber-900", low: "bg-stone-200 text-stone-800", info: "bg-sky-100 text-sky-900",
};

export function BackupStudio({ selected, onSelect, onOpen, onEdit, onStatus, refresh }: Props) {
  const [strategies, setStrategies] = useState<Summary[]>([]);
  const [reports, setReports] = useState<Summary[]>([]);
  const [assessments, setAssessments] = useState<Record<string, Assessment>>({});
  const [tab, setTab] = useState<"strategies" | "compare" | "drplan">("strategies");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.docList("backup_strategy").then(setStrategies, (e) => setError(errorText(e)));
    api.docList("backup_report").then(setReports, (e) => setError(errorText(e)));
    api.drAssess(localToday()).then(setAssessments, (e) => setError(errorText(e)));
  }, [refresh]);

  const ids = strategies.map((s) => s.id);
  const report = reports.find((r) => r.id === selected);
  const strategyId = report ? String(report.meta.strategy) : selected;
  const strategy = strategies.find((s) => s.id === strategyId);

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-between border-b border-stone-200 bg-white px-6 py-3">
        <div>
          <h1 className="text-lg font-semibold">Backup & DR Studio</h1>
          <p className="text-sm text-stone-500">Strategie di backup, verifica con restore reali in laboratorio, confronto</p>
        </div>
        <div className="flex items-center gap-2">
          <div role="tablist" className="flex rounded border border-stone-300 text-sm">
            {(
              [
                ["strategies", "Strategie"],
                ["compare", "Confronto"],
                ["drplan", "DR Plan & Recovery Graph"],
              ] as const
            ).map(([t, label]) => (
              <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`px-3 py-1.5 ${tab === t ? "bg-teal-700 text-white" : "hover:bg-stone-100"}`}>
                {label}
              </button>
            ))}
          </div>
          <button onClick={() => onEdit("backup_strategy", undefined, ids)} className="rounded border border-stone-300 bg-white px-3 py-1.5 text-sm hover:border-teal-600">+ Nuova strategia</button>
        </div>
      </header>
      {error && <p role="alert" className="bg-red-50 px-6 py-2 text-sm text-red-800">{error}</p>}
      {tab === "compare" ? (
        <Compare strategies={strategies} assessments={assessments} focus={strategy} onSelect={(id) => { onSelect(id); setTab("strategies"); }} />
      ) : tab === "drplan" ? (
        <DrPlanPanel onOpen={onOpen} refresh={refresh} />
      ) : (
        <div className="flex min-h-0 flex-1">
          <aside aria-label="Strategie di backup" className="w-80 shrink-0 overflow-y-auto border-r border-stone-200 bg-white">
            {strategies.length === 0 && <p className="p-4 text-sm text-stone-500">Nessuna strategia. Crea la prima con «+ Nuova strategia».</p>}
            <ul>
              {strategies.map((s) => (
                <li key={s.id}>
                  <button onClick={() => onSelect(s.id)} className={`block w-full px-4 py-2 text-left text-sm ${s.id === strategyId ? "bg-teal-50 text-teal-900" : "hover:bg-stone-100"}`}>
                    <div className="font-mono text-xs text-stone-500">{s.id}</div>
                    <div>{s.title}</div>
                    <div className="mt-1 flex flex-wrap gap-1.5 text-xs text-stone-600">
                      <StatusBadge status={assessments[s.id]?.status} />
                      <span>{METHOD_LABEL[String(s.meta.method)] ?? String(s.meta.method)}</span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </aside>
          <main className="flex-1 overflow-y-auto">
            {report ? (
              <div>
                <button onClick={() => onSelect(String(report.meta.strategy))} className="px-10 pt-6 text-sm text-teal-700 hover:underline">← {strategy?.title ?? String(report.meta.strategy)}</button>
                <DocView id={report.id} onOpen={onOpen} refresh={refresh} />
              </div>
            ) : strategy ? (
              <>
                {/* Panels stay outside DocView: it unmounts its children while reloading after a save. */}
                <DocView id={strategy.id} onOpen={onOpen} refresh={refresh} onEdit={(d) => onEdit("backup_strategy", d, ids)} />
                <div className="px-10 pb-10">
                  <AssessmentPanel a={assessments[strategy.id]} meta={strategy.meta} />
                  {assessments[strategy.id]?.lab_scenario && (
                    <LabPanel strategy={strategy} scenario={assessments[strategy.id].lab_scenario!} onStatus={onStatus} onOpenReport={onSelect} />
                  )}
                  <Reports reports={reports.filter((r) => r.meta.strategy === strategy.id)} onSelect={onSelect} />
                </div>
              </>
            ) : (
              <p className="p-10 text-stone-500">Seleziona una strategia.</p>
            )}
          </main>
        </div>
      )}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <tr className="border-t border-stone-100">
      <th scope="row" className="py-1.5 pr-4 text-left font-normal text-stone-500">{label}</th>
      <td className="py-1.5">{children}</td>
    </tr>
  );
}

function AssessmentPanel({ a, meta }: { a?: Assessment; meta: Summary["meta"] }) {
  if (!a) return null;
  const rpo = Number(meta.rpo_minutes);
  const rto = Number(meta.rto_minutes);
  const yes = (v: boolean | null) => (v === null ? "non dichiarato" : v ? "sì" : "no");
  return (
    <section aria-label="Valutazione della strategia" className="mt-6 max-w-3xl rounded-lg border border-stone-200 bg-white p-5">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Valutazione</h2>
        <StatusBadge status={a.status} />
      </div>
      <table className="mt-3 w-full text-sm">
        <tbody>
          <Row label="RPO richiesto / teorico / osservato">
            {minutes(rpo)} / <span className={a.theoretical_rpo_minutes > rpo ? "font-semibold text-red-800" : ""}>{minutes(a.theoretical_rpo_minutes)}</span> / {seconds(a.observed_rpo_seconds)}
            {a.rpo_estimate_minutes !== null && <span className="ml-2 text-xs text-stone-600">(stima dichiarata: {minutes(a.rpo_estimate_minutes)})</span>}
          </Row>
          <Row label="RTO richiesto / stimato / misurato">
            {minutes(rto)} / {minutes(a.rto_estimate_minutes)} / {seconds(a.measured_rto_seconds)}
          </Row>
          <Row label="Copie conservate dalla retention">{a.copies_kept}</Row>
          <Row label="Storage stimato">{a.storage_gb === null ? "dati non dichiarati" : `${a.storage_gb} GB (copie complete, senza compressione né deduplica)`}</Row>
          {a.storage_class && (
            <Row label="Classe storage / recupero">
              {STORAGE_CLASS_LABEL[a.storage_class] ?? a.storage_class}
              {a.storage_retrieval_minutes && ` · recupero stimato ${a.storage_retrieval_minutes[0]}–${a.storage_retrieval_minutes[1]} min`}
            </Row>
          )}
          {(a.granularity || a.consistency) && (
            <Row label="Granularità / consistenza">
              {a.granularity ? (GRANULARITY_LABEL[a.granularity] ?? a.granularity) : "—"} / {a.consistency ? (CONSISTENCY_LABEL[a.consistency] ?? a.consistency) : "—"}
            </Row>
          )}
          <Row label="Regola 3-2-1">
            {a.rule_321.ok ? "soddisfatta" : "non soddisfatta"} · copie {a.rule_321.copies ?? "?"}, supporti {a.rule_321.media_types ?? "?"}, fuori sede {yes(a.rule_321.offsite)}, immutabile {yes(a.rule_321.immutable)}
            {(a.cross_region !== null || a.cross_account !== null) && ` · cross-region ${yes(a.cross_region)}, cross-account ${yes(a.cross_account)}`}
          </Row>
        </tbody>
      </table>
      {a.status !== "verified" && <p className="mt-3 text-sm text-stone-600">Una strategia è verificata solo da un restore riuscito e recente: la correttezza teorica non basta.</p>}
      {a.findings.length > 0 && (
        <ul aria-label="Rilievi" className="mt-4 space-y-2 text-sm">
          {[...a.findings].sort((x, y) => SEVERITY_ORDER.indexOf(x.severity) - SEVERITY_ORDER.indexOf(y.severity)).map((f) => (
            <li key={f.rule} className="flex gap-2">
              <span className={`h-fit shrink-0 rounded px-1.5 py-0.5 text-xs ${SEVERITY_STYLE[f.severity]}`}>{f.severity}</span>
              <span>{f.message} <span className="text-stone-500">{f.recommendation}</span></span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function LabPanel({ strategy, scenario, onStatus, onOpenReport }: { strategy: Summary; scenario: string; onStatus: (s: Status) => void; onOpenReport: (id: string) => void }) {
  const [doctor, setDoctor] = useState<DrDoctor | null>(null);
  const [rows, setRows] = useState(10_000);
  const [running, setRunning] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [result, setResult] = useState<{ ok: boolean; text: string; id?: string } | null>(null);
  const consoleRef = useRef<HTMLPreElement>(null);

  useEffect(() => {
    api.drlabDoctor().then(setDoctor, (e) => setResult({ ok: false, text: errorText(e) }));
    const off = listen<string>("lab-log", (e) => setLog((l) => appendLog(l, e.payload)));
    return () => { off.then((f) => f()); };
  }, []);
  useEffect(() => { setResult(null); setLog([]); }, [strategy.id]);
  useEffect(() => { consoleRef.current?.scrollTo(0, consoleRef.current.scrollHeight); }, [log]);

  const run = async () => {
    setRunning(true);
    setResult(null);
    setLog([]);
    try {
      const [id, s] = await api.drlabRun(strategy.id, rows, localToday());
      const r = await api.docGet(id);
      onStatus(s);
      setResult({ ok: r.meta.outcome === "passed", text: `${id}: ${OUTCOME_LABEL[String(r.meta.outcome)] ?? r.meta.outcome}`, id });
    } catch (e) {
      setResult({ ok: false, text: errorText(e) });
    } finally {
      setRunning(false);
    }
  };

  return (
    <section aria-label="Backup Validation Lab" className="mt-6 max-w-3xl rounded-lg border border-teal-200 bg-white p-5">
      <h2 className="font-semibold">Backup Validation Lab</h2>
      <p className="mt-1 text-sm text-stone-600">{SCENARIO_LABEL[scenario]}. Container locali isolati dalla rete, dati sintetici, rimossi alla fine. RPO misurato dai timestamp delle scritture confermate, RTO dall'evento al test funzionale superato.</p>
      {doctor && doctor.problems.length > 0 && (
        <ul className="mt-3 list-disc pl-5 text-sm text-amber-900">{doctor.problems.map((p) => <li key={p}>{p}</li>)}</ul>
      )}
      <div className="mt-4 flex flex-wrap items-end gap-3 text-sm">
        <label>
          <span className="block text-stone-600">Dataset sintetico</span>
          <select aria-label="Dimensione del dataset" value={rows} onChange={(e) => setRows(Number(e.target.value))} className="mt-1 rounded border border-stone-300 px-2 py-1">
            {ROWS.map((r) => <option key={r} value={r}>{r.toLocaleString("it-IT")} righe</option>)}
          </select>
        </label>
        <button onClick={run} disabled={running || (scenario !== "k8s-reconstruct" && !doctor?.daemon)} className="rounded bg-teal-700 px-4 py-1.5 font-medium text-white disabled:opacity-40">
          {running ? "Validazione in corso…" : "Esegui validazione"}
        </button>
        {!doctor && <span className="text-stone-500">Controllo di Docker…</span>}
      </div>
      {result && (
        <p role="status" className={`mt-3 text-sm ${result.ok ? "text-emerald-800" : "text-red-800"}`}>
          {result.text}
          {result.id && <button onClick={() => onOpenReport(result.id!)} className="ml-2 text-teal-700 hover:underline">Apri il report →</button>}
        </p>
      )}
      {log.length > 0 && (
        <pre ref={consoleRef} aria-label="Log del laboratorio" className="mt-3 max-h-56 overflow-auto rounded bg-stone-900 p-3 text-xs text-stone-100">{log.join("\n")}</pre>
      )}
    </section>
  );
}

function Reports({ reports, onSelect }: { reports: Summary[]; onSelect: (id: string) => void }) {
  if (reports.length === 0) return null;
  const sorted = [...reports].sort((a, b) => String(b.meta.executed_at).localeCompare(String(a.meta.executed_at)));
  return (
    <section aria-label="Report di validazione" className="mt-6 max-w-3xl">
      <h2 className="font-semibold">Report di validazione</h2>
      <table className="mt-2 w-full text-sm">
        <thead className="text-left text-stone-500">
          <tr><th className="font-normal">Report</th><th className="font-normal">Data</th><th className="font-normal">Esito</th><th className="font-normal">RPO</th><th className="font-normal">RTO</th><th className="font-normal">Dataset</th></tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={r.id} className="border-t border-stone-100">
              <td><button onClick={() => onSelect(r.id)} className="font-mono text-teal-700 hover:underline">{r.id}</button></td>
              <td>{String(r.meta.date)}</td>
              <td>{OUTCOME_LABEL[String(r.meta.outcome)] ?? String(r.meta.outcome)}</td>
              <td>{seconds(r.meta.rpo_observed_seconds as number | undefined)}</td>
              <td>{seconds(r.meta.rto_measured_seconds as number | undefined)}</td>
              <td>{Number(r.meta.dataset_rows).toLocaleString("it-IT")} righe</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Compare({ strategies, assessments, focus, onSelect }: { strategies: Summary[]; assessments: Record<string, Assessment>; focus?: Summary; onSelect: (id: string) => void }) {
  const [scope, setScope] = useState<"related" | "all">(focus ? "related" : "all");
  const shown = useMemo(() => (scope === "related" ? comparable(strategies, focus) : strategies), [scope, strategies, focus]);
  if (strategies.length === 0) return <p className="p-10 text-stone-500">Nessuna strategia da confrontare.</p>;
  const m = (s: Summary, k: string) => s.meta[k] as unknown;
  const num = (v: unknown) => (typeof v === "number" ? v : null);
  const rows: [string, (s: Summary, a?: Assessment) => React.ReactNode][] = [
    ["Metodo", (s) => METHOD_LABEL[String(m(s, "method"))] ?? String(m(s, "method"))],
    ["Tecnologia", (s) => BACKUP_TECHNOLOGY_LABEL[String(m(s, "technology"))] ?? String(m(s, "technology"))],
    ["Stato di verifica", (_, a) => <StatusBadge status={a?.status} />],
    ["RPO richiesto", (s) => minutes(num(m(s, "rpo_minutes")))],
    ["RPO teorico", (_, a) => minutes(a?.theoretical_rpo_minutes)],
    ["RPO stimato (stima)", (_, a) => minutes(a?.rpo_estimate_minutes)],
    ["RPO osservato (misurato)", (_, a) => seconds(a?.observed_rpo_seconds)],
    ["RTO richiesto", (s) => minutes(num(m(s, "rto_minutes")))],
    ["RTO stimato (stima)", (_, a) => minutes(a?.rto_estimate_minutes)],
    ["RTO misurato (misurato)", (_, a) => seconds(a?.measured_rto_seconds)],
    ["Classe storage", (_, a) => (a?.storage_class ? (STORAGE_CLASS_LABEL[a.storage_class] ?? a.storage_class) : "—")],
    ["Costo stimato", (s) => (num(m(s, "cost_month")) === null ? "—" : `${m(s, "cost_month")} €/mese`)],
    ["Storage stimato", (_, a) => (a?.storage_gb == null ? "—" : `${a.storage_gb} GB`)],
    ["Complessità operativa", (s) => ({ low: "bassa", medium: "media", high: "alta" } as Record<string, string>)[String(m(s, "complexity"))] ?? "—"],
    ["Frequenza dei restore test", (s) => (num(m(s, "restore_test_days")) === null ? "90 g (predefinita)" : `${m(s, "restore_test_days")} g`)],
    ["Regola 3-2-1", (_, a) => (a ? (a.rule_321.ok ? "sì" : "no") : "—")],
    ["Rischi residui", (_, a) => residualRisk(a)],
    ["Dipendenze", (s) => (Array.isArray(m(s, "dependencies")) ? (m(s, "dependencies") as string[]).join("; ") : "—")],
  ];
  return (
    <div className="overflow-auto p-6">
      <div className="mb-3 flex items-center gap-3 text-sm">
        <label className="flex items-center gap-2">
          <span className="text-stone-600">Strategie</span>
          <select aria-label="Strategie da confrontare" value={scope} onChange={(e) => setScope(e.target.value as typeof scope)} className="rounded border border-stone-300 px-2 py-1">
            {focus && <option value="related">{typeof focus.meta.asset === "string" ? `Stesso sistema di ${focus.id}` : `Stessa tecnologia di ${focus.id}`}</option>}
            <option value="all">Tutte</option>
          </select>
        </label>
        <span className="text-stone-500">Una strategia non verificata resta tale, qualunque sia la sua correttezza teorica.</span>
      </div>
      <table aria-label="Confronto strategie" className="text-sm">
        <thead>
          <tr>
            <th />
            {shown.map((s) => (
              <th key={s.id} scope="col" className="min-w-48 px-3 py-2 text-left align-bottom">
                <button onClick={() => onSelect(s.id)} className="text-left font-semibold text-teal-800 hover:underline">{s.title}</button>
                <div className="font-mono text-xs font-normal text-stone-500">{s.id}</div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, cell]) => (
            <tr key={label} className="border-t border-stone-200">
              <th scope="row" className="py-1.5 pr-4 text-left font-normal text-stone-500">{label}</th>
              {shown.map((s) => <td key={s.id} className="px-3 py-1.5">{cell(s, assessments[s.id])}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
