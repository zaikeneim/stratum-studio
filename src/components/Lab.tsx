import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef, useState } from "react";
import { api, errorText } from "../api";
import { appendLog, commandLine, nextStage, ready, validated, type Doctor, type Lab as LabDef, type StageResult } from "../lib/lab";
import { Markdown } from "./Markdown";

const button = "rounded border border-stone-300 bg-white px-3 py-1.5 text-sm hover:border-teal-700 disabled:opacity-40";
const primary = "rounded bg-teal-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-40";

function Result({ r }: { r: StageResult }) {
  return (
    <div className="mt-2 space-y-1 text-sm" data-testid={`result-${r.stage}`}>
      {r.error && <p role="alert" className="rounded bg-red-50 px-2 py-1 text-red-800">{r.error}</p>}
      {r.checks.map((c) => (
        <details key={c.id} className="rounded bg-stone-50 px-2 py-1">
          <summary className={c.passed ? "text-emerald-800" : "text-red-800"}>{c.passed ? "✔" : "✘"} {c.title}</summary>
          <pre className="mt-1 overflow-x-auto text-xs whitespace-pre-wrap text-stone-600">{c.output || "(nessun output)"}</pre>
        </details>
      ))}
    </div>
  );
}

export function Lab({ onOpen }: { onOpen: (id: string) => void }) {
  const [labs, setLabs] = useState<LabDef[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [doctor, setDoctor] = useState<Doctor | null>(null);
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, Record<string, StageResult>>>({});
  const [fullRun, setFullRun] = useState<Record<string, StageResult[]>>({});
  const [diagnosis, setDiagnosis] = useState<{ index: number; text: string } | null>(null);
  const [hint, setHint] = useState("");
  const [log, setLog] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const consoleRef = useRef<HTMLPreElement>(null);

  const check = () => {
    setChecking(true);
    api.labDoctor().then(setDoctor, (e) => setError(errorText(e))).finally(() => setChecking(false));
  };

  useEffect(() => {
    api.labList().then((l) => {
      setLabs(l);
      setSelected((s) => s ?? l[0]?.id ?? null);
    }, (e) => setError(errorText(e)));
    check();
    const off = listen<string>("lab-log", (e) => setLog((l) => appendLog(l, e.payload)));
    return () => {
      off.then((f) => f());
    };
  }, []);

  useEffect(() => {
    consoleRef.current?.scrollTo(0, consoleRef.current.scrollHeight);
  }, [log]);

  useEffect(() => {
    setDiagnosis(null);
    if (selected) api.labShellHint(selected).then(setHint, () => setHint(""));
  }, [selected]);

  const lab = labs.find((l) => l.id === selected);
  const mine = (lab && results[lab.id]) ?? {};

  /** Runs one backend operation, keeping one at a time and surfacing errors. */
  const task = async <T,>(label: string, f: () => Promise<T>): Promise<T | undefined> => {
    setBusy(label);
    setError(null);
    try {
      return await f();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const record = (labId: string, r: StageResult) => setResults((all) => ({ ...all, [labId]: { ...all[labId], [r.stage]: r } }));

  const runStage = async (stage: string) => {
    if (!lab) return;
    const r = await task(`Fase ${stage}`, () => api.labStage(lab.id, stage));
    if (r) {
      // A new setup restarts the exercise: earlier outcomes no longer describe the cluster.
      if (stage === lab.stages[0].id) setResults((all) => ({ ...all, [lab.id]: { [stage]: r } }));
      else record(lab.id, r);
    }
    check();
  };

  const verify = async (stage: string) => {
    if (!lab) return;
    const r = await task("Verifica", () => api.labVerify(lab.id, stage));
    if (r) record(lab.id, r);
  };

  const runAll = async () => {
    if (!lab) return;
    const rs = await task("Test completo", () => api.labRunAll(lab.id));
    if (rs) {
      setFullRun((all) => ({ ...all, [lab.id]: rs }));
      setResults((all) => ({ ...all, [lab.id]: Object.fromEntries(rs.map((r) => [r.stage, r])) }));
    }
    check();
  };

  const diagnose = async (index: number) => {
    if (!lab) return;
    const text = await task("Diagnosi", () => api.labDiagnose(lab.id, index));
    if (text !== undefined) setDiagnosis({ index, text });
  };

  const deleteCluster = async () => {
    if (!confirmDelete) return setConfirmDelete(true);
    setConfirmDelete(false);
    await task("Eliminazione cluster", () => api.labDeleteCluster());
    setResults({});
    check();
  };

  const canRun = ready(doctor) && !busy;
  const next = lab ? nextStage(lab, mine) : null;
  const run = lab ? fullRun[lab.id] : undefined;

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 bg-white px-5 py-3">
        <div>
          <h1 className="font-semibold">Engineering Lab</h1>
          <p className="text-xs text-stone-500">Incidenti riprodotti su un cluster kind locale dedicato (stratum-lab). Mai sui tuoi contesti kubectl, mai su sistemi remoti.</p>
        </div>
        <div className="flex items-center gap-2 text-xs" aria-label="Stato strumenti">
          {doctor && (
            <span className="text-stone-600">
              kind {doctor.kind ? "✔" : "✘"} · kubectl {doctor.kubectl ? "✔" : "✘"} · Docker {doctor.daemon ? "✔" : doctor.docker ? "fermo" : "✘"} · cluster {doctor.cluster ? "attivo" : "assente"}
            </span>
          )}
          <button className={button} onClick={check} disabled={checking || !!busy}>{checking ? "Controllo…" : "Ricontrolla"}</button>
          {doctor?.cluster && (
            <button className={button} onClick={deleteCluster} disabled={!!busy}>{confirmDelete ? "Conferma eliminazione" : "Elimina cluster"}</button>
          )}
        </div>
      </header>
      {doctor && doctor.problems.length > 0 && (
        <div role="alert" className="border-b border-amber-200 bg-amber-50 px-5 py-2 text-sm text-amber-900">
          <strong>Laboratorio non disponibile.</strong>
          <ul className="ml-5 list-disc">{doctor.problems.map((p) => <li key={p}>{p}</li>)}</ul>
        </div>
      )}
      {error && <p role="alert" className="border-b border-red-200 bg-red-50 px-5 py-2 text-sm text-red-800">{error}</p>}
      <div className="flex min-h-0 flex-1">
        <aside className="w-56 shrink-0 overflow-y-auto border-r border-stone-200 bg-white" aria-label="Laboratori">
          {labs.map((l) => (
            <button key={l.id} onClick={() => setSelected(l.id)} className={`block w-full px-4 py-3 text-left ${l.id === selected ? "bg-teal-50" : "hover:bg-stone-100"}`}>
              <span className="block text-sm font-medium">{l.title}</span>
              <span className="block text-xs text-stone-500">{l.level} · {l.duration} · {l.tech.join(", ")}</span>
            </button>
          ))}
        </aside>
        {lab ? (
          <main className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(18rem,24rem)]">
            <section className="min-w-0 overflow-y-auto px-6 py-6">
              <h2 className="text-2xl font-semibold">{lab.title}</h2>
              <p className="mt-1 text-sm text-stone-600">{lab.summary}</p>
              <p className="mt-2 text-xs text-stone-500">Immagini scaricate al primo avvio: {lab.images.join(", ")} e il nodo kind.</p>

              <div className="mt-5 space-y-3">
                {lab.stages.map((s, i) => {
                  const r = mine[s.id];
                  const isLast = i === lab.stages.length - 1;
                  return (
                    <section key={s.id} aria-label={`Fase ${s.title}`} className={`rounded-lg border bg-white p-4 ${next === s.id ? "border-teal-600" : "border-stone-200"}`}>
                      <div>
                        <div className="text-xs text-stone-500">Fase {i + 1}{r && (r.passed ? " · superata" : " · non superata")}</div>
                        <h3 className="font-semibold">{s.title}</h3>
                        <p className="text-sm text-stone-600">{s.description}</p>
                        <div className="mt-3 flex flex-wrap gap-2">
                          {isLast && <button className={button} disabled={!canRun || !mine[lab.stages[i - 1]?.id]?.passed} onClick={() => verify(s.id)}>Verifica la mia correzione</button>}
                          <button className={isLast ? button : primary} disabled={!canRun} onClick={() => runStage(s.id)}>
                            {i === 0 ? (r ? "Ricomincia" : "Avvia") : isLast ? "Applica soluzione di riferimento" : "Provoca l'incidente"}
                          </button>
                        </div>
                      </div>
                      {r && <Result r={r} />}
                    </section>
                  );
                })}
              </div>

              <div className="mt-6 rounded-lg border border-stone-200 bg-white p-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold">Test automatico</h3>
                  <button className={button} disabled={!canRun} onClick={runAll}>Esegui tutte le fasi</button>
                </div>
                <p className="text-sm text-stone-600">Ricrea l'ambiente, provoca l'incidente, applica la soluzione e controlla ogni esito atteso.</p>
                {run && (
                  <p role="status" className={`mt-2 text-sm font-medium ${validated(lab, run) ? "text-emerald-800" : "text-red-800"}`}>
                    {validated(lab, run) ? "Laboratorio superato: tutte le fasi hanno dato l'esito atteso." : `Laboratorio non superato alla fase «${run[run.length - 1]?.stage}».`}
                  </p>
                )}
                {run && validated(lab, run) && lab.procedures.length > 0 && (
                  <p className="mt-1 text-sm">
                    Procedure esercitate:{" "}
                    {lab.procedures.map((p) => <button key={p} className="mr-2 font-mono text-teal-700 hover:underline" onClick={() => onOpen(p)}>{p}</button>)}
                    — se il laboratorio conferma i passi, aggiornane la validazione a «Testata in lab».
                  </p>
                )}
              </div>

              <div className="mt-8"><Markdown text={lab.guide} /></div>
            </section>

            <section className="flex min-h-0 flex-col border-l border-stone-200 bg-white">
              <div className="border-b border-stone-200 p-4">
                <h3 className="font-semibold">Diagnosi (sola lettura)</h3>
                <p className="mb-2 text-xs text-stone-500">Passi del runbook {lab.procedures.join(", ")} sul namespace lab-{lab.id}.</p>
                <ul className="space-y-1">
                  {lab.diagnose.map((d, i) => (
                    <li key={i}>
                      <button className="w-full rounded px-2 py-1 text-left text-sm hover:bg-stone-100 disabled:opacity-40" disabled={!canRun} title={commandLine(d.args, `lab-${lab.id}`)} onClick={() => diagnose(i)}>{d.title}</button>
                    </li>
                  ))}
                </ul>
                {hint && <p className="mt-3 text-xs text-stone-500">Dal tuo terminale: <code className="break-all select-all">{hint}</code></p>}
              </div>
              {diagnosis && (
                <div className="max-h-72 overflow-y-auto border-b border-stone-200 p-3" aria-label="Output diagnosi">
                  <div className="mb-1 font-mono text-xs text-stone-500">{commandLine(lab.diagnose[diagnosis.index].args, `lab-${lab.id}`)}</div>
                  <pre className="text-xs whitespace-pre-wrap">{diagnosis.text}</pre>
                </div>
              )}
              <div className="flex items-center justify-between px-4 pt-3 text-xs text-stone-500">
                <span>{busy ? `${busy} in corso…` : "Console"}</span>
                <button className="hover:underline" onClick={() => setLog([])}>Pulisci</button>
              </div>
              <pre ref={consoleRef} role="log" aria-label="Console laboratorio" className="m-3 min-h-0 flex-1 overflow-y-auto rounded bg-stone-900 p-3 text-[11px] leading-5 whitespace-pre-wrap text-stone-100">{log.join("\n")}</pre>
            </section>
          </main>
        ) : (
          <p className="p-10 text-stone-500">Nessun laboratorio disponibile.</p>
        )}
      </div>
    </div>
  );
}
