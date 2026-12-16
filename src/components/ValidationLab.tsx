import { listen } from "@tauri-apps/api/event";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, errorText } from "../api";
import { localToday } from "../lib/editor";
import { appendLog } from "../lib/lab";
import { defaultRequest, LIMITS, redundancyHint, requestErrors, targetsFor, VLAB_OUTCOME_LABEL, VLAB_OUTCOME_STYLE, type ValidationSummary, type VlabDoctor, type VlabRequest, type VlabScenario, type VlabTargets } from "../lib/vlab";
import type { Doc, Status } from "../types";

const input = "mt-1 w-28 rounded border border-stone-300 px-2 py-1";

export function OutcomeBadge({ outcome }: { outcome: string }) {
  return <span className={`rounded px-1.5 py-0.5 text-xs ${VLAB_OUTCOME_STYLE[outcome] ?? "bg-stone-200 text-stone-800"}`}>{VLAB_OUTCOME_LABEL[outcome] ?? outcome}</span>;
}

/** Architecture Validation Lab for one saved view (SPEC §4.17). */
export function ValidationLab({ doc, onStatus, onOpenReport, refresh }: { doc: Doc; onStatus: (s: Status) => void; onOpenReport: (id: string) => void; refresh: unknown }) {
  const [scenarios, setScenarios] = useState<VlabScenario[]>([]);
  const [targets, setTargets] = useState<VlabTargets | null>(null);
  const [baseTargets, setBaseTargets] = useState<VlabTargets | null>(null);
  const [doctor, setDoctor] = useState<VlabDoctor | null>(null);
  const [reports, setReports] = useState<ValidationSummary[]>([]);
  const [req, setReq] = useState<VlabRequest>(() => defaultRequest(doc.id));
  const [running, setRunning] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [result, setResult] = useState<{ ok: boolean; text: string; id?: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const consoleRef = useRef<HTMLPreElement>(null);
  const baseline = doc.meta.scenario === "to-be" && typeof doc.meta.baseline === "string" ? doc.meta.baseline : null;

  useEffect(() => {
    api.vlabScenarios().then(setScenarios, (e) => setError(errorText(e)));
    api.vlabDoctor().then(setDoctor, (e) => setError(errorText(e)));
    const off = listen<string>("lab-log", (e) => setLog((l) => appendLog(l, e.payload)));
    return () => { off.then((f) => f()); };
  }, []);
  useEffect(() => { consoleRef.current?.scrollTo(0, consoleRef.current.scrollHeight); }, [log]);
  useEffect(() => {
    let active = true;
    setTargets(null); setBaseTargets(null); setError(null);
    api.vlabTargets(doc.id).then((t) => { if (active) setTargets(t); }, (e) => { if (active) setError(errorText(e)); });
    if (baseline) api.vlabTargets(baseline).then((t) => { if (active) setBaseTargets(t); }, () => { if (active) setBaseTargets({ targets: [], skipped: [] }); });
    return () => { active = false; };
  }, [doc.id, doc.revision, baseline]);
  useEffect(() => {
    let active = true;
    api.vlabReports(doc.id).then((r) => { if (active) setReports(r); }, (e) => { if (active) setError(errorText(e)); });
    return () => { active = false; };
  }, [doc.id, refresh]);

  const scenario = scenarios.find((s) => s.id === req.scenario);
  const choices = useMemo(() => targetsFor(scenario, targets?.targets ?? []), [scenario, targets]);
  // Keep the target valid when the scenario or the view changes.
  useEffect(() => {
    if (targets && !choices.some((t) => t.id === req.target)) setReq((r) => ({ ...r, target: choices.find((t) => !t.entry)?.id ?? choices[0]?.id ?? "" }));
  }, [choices, targets, req.target]);
  const target = choices.find((t) => t.id === req.target);
  const errors = targets ? requestErrors(req, scenario, targets.targets) : [];
  const missingInBaseline = req.compare && baseTargets && target && !baseTargets.targets.some((t) => t.id === target.id);
  const hint = redundancyHint(scenario, target);

  const set = <K extends keyof VlabRequest>(k: K, v: VlabRequest[K]) => setReq((r) => ({ ...r, [k]: v }));
  const run = async () => {
    setRunning(true); setResult(null); setLog([]); setError(null);
    try {
      const [id, s] = await api.vlabRun({ ...req, architecture: doc.id, compare: req.compare && !!baseline }, localToday());
      const r = await api.docGet(id);
      onStatus(s);
      const outcome = String(r.meta.outcome);
      setResult({ ok: outcome === "passed", text: `${id}: ${VLAB_OUTCOME_LABEL[outcome] ?? outcome}`, id });
    } catch (e) {
      setResult({ ok: false, text: errorText(e) });
    } finally {
      setRunning(false);
    }
  };

  return (
    <section aria-label="Architecture Validation Lab" className="space-y-4 p-5">
      <p className="max-w-3xl text-sm text-stone-600">
        La vista salvata viene avviata come progetto Docker Compose su questa macchina, su una rete interna senza uscita. Le applicazioni sono sostituite da un servizio di prova che risponde solo se le sue dipendenze rispondono; database e broker sono le immagini ufficiali, vuote. Si inietta un guasto e si misura il servizio dall'esterno, prima, durante e dopo. Livello di validazione 4: integrazione locale, non produzione.
      </p>
      {error && <p role="alert" className="rounded bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
      {doctor && doctor.problems.length > 0 && <ul aria-label="Problemi dell'ambiente" className="list-disc rounded bg-amber-50 py-2 pl-8 pr-3 text-sm text-amber-900">{doctor.problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      {targets && targets.targets.length === 0 && <p className="text-sm text-stone-600">Nessun elemento avviabile in questa vista: servono applicazioni o database della palette.</p>}
      <div className="grid max-w-5xl gap-4 lg:grid-cols-2">
        <div className="space-y-3 rounded-lg border border-stone-200 bg-white p-4 text-sm">
          <label className="block">
            <span className="text-stone-600">Scenario</span>
            <select aria-label="Scenario di guasto" value={req.scenario} onChange={(e) => set("scenario", e.target.value)} className="mt-1 block w-full rounded border border-stone-300 px-2 py-1">
              {scenarios.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="text-stone-600">Elemento</span>
            <select aria-label="Elemento del guasto" value={req.target} onChange={(e) => set("target", e.target.value)} className="mt-1 block w-full rounded border border-stone-300 px-2 py-1">
              {choices.map((t) => <option key={t.id} value={t.id}>{t.name} · {t.role === "app" ? "applicazione" : "dati"} · {t.replicas} {t.replicas === 1 ? "istanza" : "istanze"}{t.entry ? " · ingresso" : ""}</option>)}
            </select>
          </label>
          <div className="flex flex-wrap gap-3">
            {([["fault_seconds", "Durata del guasto (s)"], ["availability_min_pct", "Disponibilità minima (%)"], ["recovery_max_s", "Recupero massimo (s)"], ["p95_max_ms", "p95 massimo (ms)"]] as const).map(([k, label]) => (
              <label key={k} className="block">
                <span className="block text-stone-600">{label}</span>
                <input type="number" aria-label={label} min={LIMITS[k][0]} max={LIMITS[k][1]} value={Number.isFinite(req[k]) ? req[k] : ""} onChange={(e) => set(k, e.target.value === "" ? Number.NaN : Number(e.target.value))} className={input} />
              </label>
            ))}
          </div>
          {baseline && (
            <label className="flex items-start gap-2">
              <input type="checkbox" checked={req.compare} onChange={(e) => set("compare", e.target.checked)} className="mt-1" />
              <span>Confronta con la baseline <span className="font-mono">{baseline}</span>: stesso scenario, stesso elemento, eseguiti uno dopo l'altro.</span>
            </label>
          )}
          {missingInBaseline && <p className="text-amber-900">{target!.name} non è avviabile nella baseline: per la baseline il risultato sarà «non applicabile».</p>}
          {hint && <p className="text-stone-600">{hint}</p>}
          {errors.length > 0 && targets && targets.targets.length > 0 && <ul className="list-disc pl-5 text-red-800">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
          <div className="flex items-center gap-3 pt-1">
            <button onClick={run} disabled={running || !doctor?.daemon || errors.length > 0} className="rounded bg-teal-700 px-4 py-1.5 font-medium text-white disabled:opacity-40">
              {running ? "Validazione in corso…" : "Esegui validazione"}
            </button>
            {!doctor && <span className="text-stone-500">Controllo di Docker…</span>}
          </div>
          {result && (
            <p role="status" className={result.ok ? "text-emerald-800" : "text-red-800"}>
              {result.text}
              {result.id && <button onClick={() => onOpenReport(result.id!)} className="ml-2 text-teal-700 hover:underline">Apri il report →</button>}
            </p>
          )}
        </div>
        {scenario && (
          <dl aria-label="Dettaglio dello scenario" className="space-y-2 rounded-lg border border-stone-200 bg-white p-4 text-sm">
            <div className="flex items-center gap-2"><strong>{scenario.title}</strong>{scenario.simulated && <span className="rounded bg-sky-100 px-1.5 py-0.5 text-xs text-sky-900">simulato</span>}</div>
            {([["Azione", scenario.action], ["Risultato atteso", scenario.expected], ["Criteri di successo", scenario.success], ["Evidenze", scenario.evidence], ["Pulizia", scenario.cleanup], ["Rischio", scenario.risk]] as const).map(([k, v]) => (
              <div key={k}><dt className="inline text-stone-500">{k}: </dt><dd className="inline">{v}</dd></div>
            ))}
          </dl>
        )}
      </div>
      {targets && targets.skipped.length > 0 && <p className="max-w-3xl text-xs text-stone-500">Non avviati nel laboratorio: {targets.skipped.join("; ")}.</p>}
      {log.length > 0 && <pre ref={consoleRef} aria-label="Log del laboratorio" className="max-h-56 max-w-5xl overflow-auto rounded bg-stone-900 p-3 text-xs text-stone-100">{log.join("\n")}</pre>}
      <section aria-label="Report di validazione dell'architettura" className="max-w-5xl">
        <h3 className="font-semibold">Report di validazione</h3>
        {reports.length === 0 ? <p className="mt-1 text-sm text-stone-500">Nessuna validazione eseguita su questa vista.</p> : (
          <table className="mt-2 w-full text-left text-sm">
            <thead className="text-stone-500"><tr><th className="font-normal">Report</th><th className="font-normal">Data</th><th className="font-normal">Scenario</th><th className="font-normal">Esito</th><th className="font-normal">Stato</th></tr></thead>
            <tbody>
              {reports.map((r) => (
                <tr key={r.id} className="border-t border-stone-100">
                  <td className="py-1"><button onClick={() => onOpenReport(r.id)} className="font-mono text-teal-700 hover:underline">{r.id}</button></td>
                  <td>{r.date}</td>
                  <td>{scenarios.find((s) => s.id === r.scenario)?.title ?? r.scenario}</td>
                  <td><OutcomeBadge outcome={r.outcome} /></td>
                  <td>{r.stale ? <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-900" title="Una delle viste è cambiata dopo l'esecuzione">obsoleto</span> : <span className="text-xs text-stone-500">attuale</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </section>
  );
}
