import { useEffect, useState } from "react";
import { api, errorText } from "../api";
import { localToday } from "../lib/editor";
import {
  formatMinutes, MIGRATION_STATUS_LABEL, MIGRATION_STRATEGIES, nextCode, READINESS_LABEL, READINESS_STYLE,
  type MigrationAssessment, type MigrationCheck, type MigrationPhase,
} from "../lib/v17";
import type { Doc, Status, Summary } from "../types";
import { Markdown } from "./Markdown";

interface Props {
  selected: string | null;
  onSelect: (id: string) => void;
  onOpen: (id: string) => void;
  onStatus: (s: Status) => void;
  refresh: unknown;
}

const SEVERITY_STYLE: Record<string, string> = {
  critical: "bg-red-700 text-white",
  high: "bg-red-100 text-red-900",
  medium: "bg-amber-100 text-amber-900",
  low: "bg-stone-200 text-stone-800",
  info: "bg-sky-100 text-sky-900",
};

const STRATEGIES_MAP = Object.fromEntries(MIGRATION_STRATEGIES);

export function MigrationStudio({ selected, onSelect, onOpen, onStatus, refresh }: Props) {
  const [plans, setPlans] = useState<Summary[]>([]);
  const [archs, setArchs] = useState<Summary[]>([]);
  const [assets, setAssets] = useState<Summary[]>([]);
  const [assessments, setAssessments] = useState<Record<string, MigrationAssessment>>({});
  const [doc, setDoc] = useState<Doc | null>(null);
  const [editing, setEditing] = useState<Doc | "new" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.docList("migration_plan").then(setPlans, (e) => setError(errorText(e)));
    api.docList("architecture").then(setArchs, () => setArchs([]));
    api.docList("asset").then(setAssets, () => setAssets([]));
    api.migrationAssess(localToday()).then(setAssessments, (e) => setError(errorText(e)));
  }, [refresh]);

  const id = selected && plans.some((p) => p.id === selected) ? selected : plans[0]?.id ?? null;
  useEffect(() => {
    let active = true;
    setDoc(null);
    if (id) api.docGet(id).then((d) => { if (active) setDoc(d); }, (e) => { if (active) setError(errorText(e)); });
    return () => { active = false; };
  }, [id, refresh]);

  const a = id ? assessments[id] : undefined;

  const toggleItem = async (field: "phases" | "checks", index: number) => {
    if (!doc) return;
    const list = structuredClone((doc.meta[field] as Record<string, unknown>[]) ?? []);
    const key = field === "phases" ? "done" : "passed";
    list[index][key] = !list[index][key];
    try {
      const [savedId, s] = await api.docSave({
        original_id: doc.id, base_revision: doc.revision,
        meta: { ...doc.meta, [field]: list }, body: doc.body, bump: null, note: null, today: localToday(),
      });
      onStatus(s);
      onSelect(savedId);
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-between border-b border-stone-200 bg-white px-6 py-3">
        <div>
          <h1 className="text-lg font-semibold">Migration Studio</h1>
          <p className="text-sm text-stone-500">Piani di migrazione, fasi di cutover, rollback e controlli Go/No-Go collegati alle evidenze del workspace</p>
        </div>
        <button onClick={() => setEditing("new")} className="rounded border border-stone-300 bg-white px-3 py-1.5 text-sm hover:border-teal-600">+ Nuovo piano</button>
      </header>
      {error && <p role="alert" className="bg-red-50 px-6 py-2 text-sm text-red-800">{error}</p>}
      <div className="flex min-h-0 flex-1">
        <aside aria-label="Piani di migrazione" className="w-72 shrink-0 overflow-y-auto border-r border-stone-200 bg-white">
          {plans.length === 0 && <p className="p-4 text-sm text-stone-500">Nessun piano di migrazione. Crea il primo con «+ Nuovo piano».</p>}
          <ul>
            {plans.map((p) => {
              const pa = assessments[p.id];
              return (
                <li key={p.id}>
                  <button onClick={() => onSelect(p.id)} className={`block w-full px-4 py-2.5 text-left text-sm ${p.id === id ? "bg-teal-50 text-teal-900" : "hover:bg-stone-100"}`}>
                    <div className="font-mono text-xs text-stone-500">{p.id}</div>
                    <div className="font-medium">{p.title}</div>
                    <div className="mt-1 flex flex-wrap gap-1.5 text-xs">
                      {pa && <span className={`rounded px-1.5 py-0.5 ${READINESS_STYLE[pa.readiness]}`}>{READINESS_LABEL[pa.readiness]}</span>}
                      <span className="text-stone-600">{STRATEGIES_MAP[String(p.meta.strategy)] ?? String(p.meta.strategy)}</span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </aside>
        <main className="flex-1 overflow-y-auto p-8">
          {!doc ? (
            <p className="text-stone-500">Seleziona o crea un piano di migrazione.</p>
          ) : (
            <div className="max-w-4xl space-y-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="font-mono text-xs text-stone-500">{doc.id} · {String(doc.meta.environment ?? "prod")}</div>
                  <h2 className="text-2xl font-semibold">{doc.title}</h2>
                  <div className="mt-2 flex flex-wrap gap-2 text-xs">
                    {a && <span className={`rounded px-2 py-0.5 font-medium ${READINESS_STYLE[a.readiness]}`}>{READINESS_LABEL[a.readiness]}</span>}
                    <span className="rounded bg-stone-200 px-2 py-0.5">{STRATEGIES_MAP[String(doc.meta.strategy)] ?? String(doc.meta.strategy)}</span>
                    <span className="rounded bg-stone-200 px-2 py-0.5">{MIGRATION_STATUS_LABEL[String(doc.meta.status)] ?? String(doc.meta.status)}</span>
                    {typeof doc.meta.owner === "string" && doc.meta.owner && <span className="rounded bg-stone-100 px-2 py-0.5">Owner: {doc.meta.owner}</span>}
                    {typeof doc.meta.target_date === "string" && doc.meta.target_date && <span className="rounded bg-stone-100 px-2 py-0.5">Data: {doc.meta.target_date}</span>}
                  </div>
                </div>
                <button onClick={() => setEditing(doc)} className="rounded border border-stone-300 bg-white px-3 py-1.5 text-sm hover:border-teal-600">Modifica</button>
              </div>

              {Boolean(doc.meta.source_architecture || doc.meta.target_architecture || doc.meta.rollback_trigger) && (
                <dl className="grid grid-cols-2 gap-3 rounded-lg border border-stone-200 bg-white p-4 text-sm">
                  {typeof doc.meta.source_architecture === "string" && doc.meta.source_architecture && (
                    <div><dt className="text-xs text-stone-500">Architettura AS-IS</dt><dd><button onClick={() => onOpen(String(doc.meta.source_architecture))} className="text-teal-700 hover:underline">{String(doc.meta.source_architecture)}</button></dd></div>
                  )}
                  {typeof doc.meta.target_architecture === "string" && doc.meta.target_architecture && (
                    <div><dt className="text-xs text-stone-500">Architettura TO-BE</dt><dd><button onClick={() => onOpen(String(doc.meta.target_architecture))} className="text-teal-700 hover:underline">{String(doc.meta.target_architecture)}</button></dd></div>
                  )}
                  {typeof doc.meta.rollback_trigger === "string" && doc.meta.rollback_trigger && (
                    <div className="col-span-2"><dt className="text-xs text-stone-500">Criterio di rollback (abort trigger)</dt><dd>{doc.meta.rollback_trigger}</dd></div>
                  )}
                </dl>
              )}

              {a && (
                <section aria-label="Valutazione migrazione" className="rounded-lg border border-stone-200 bg-white p-5">
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold">Valutazione di prontezza</h3>
                    <span className="text-sm text-stone-600">Durata stimata: <strong>{formatMinutes(a.total_duration_minutes)}</strong> · Fasi {a.phases_done}/{a.phases_total} · Go/No-Go {a.required_checks_passed}/{a.required_checks_total}</span>
                  </div>
                  {a.findings.length === 0 ? (
                    <p className="mt-2 text-sm text-emerald-800">Nessun rilievo bloccante: rollback, verifiche e controlli Go/No-Go sono completi.</p>
                  ) : (
                    <ul aria-label="Rilievi migrazione" className="mt-3 space-y-2 text-sm">
                      {a.findings.map((f) => (
                        <li key={f.rule + f.message} className="flex gap-2">
                          <span className={`h-fit shrink-0 rounded px-1.5 py-0.5 text-xs ${SEVERITY_STYLE[f.severity]}`}>{f.severity}</span>
                          <span>{f.message} <span className="text-stone-500">{f.recommendation}</span></span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              )}

              <section aria-label="Fasi di cutover" className="rounded-lg border border-stone-200 bg-white p-5">
                <h3 className="font-semibold">Fasi di cutover</h3>
                {((doc.meta.phases as MigrationPhase[] | undefined) ?? []).length === 0 ? (
                  <p className="mt-2 text-sm text-stone-500">Nessuna fase definita.</p>
                ) : (
                  <ol className="mt-3 space-y-2 text-sm">
                    {((doc.meta.phases as MigrationPhase[]) ?? []).map((p, i) => (
                      <li key={i} className="rounded border border-stone-100 p-3">
                        <label className="flex items-start gap-2">
                          <input type="checkbox" checked={!!p.done} onChange={() => toggleItem("phases", i)} className="mt-1" />
                          <div className="flex-1">
                            <div className="flex justify-between">
                              <span className={p.done ? "font-medium line-through text-stone-400" : "font-medium"}>{i + 1}. {p.name}</span>
                              <span className="text-xs text-stone-500">{formatMinutes(p.duration_minutes)}{p.owner ? ` · ${p.owner}` : ""}</span>
                            </div>
                            <div className="mt-1 text-xs text-stone-600">Verifica: {p.verification || <em>mancante</em>}</div>
                            <div className="text-xs text-stone-600">Rollback: {p.rollback_step || <strong className="text-red-700">mancante</strong>}</div>
                          </div>
                        </label>
                      </li>
                    ))}
                  </ol>
                )}
              </section>

              <section aria-label="Checklist Go/No-Go" className="rounded-lg border border-stone-200 bg-white p-5">
                <h3 className="font-semibold">Checklist Go/No-Go</h3>
                {((doc.meta.checks as MigrationCheck[] | undefined) ?? []).length === 0 ? (
                  <p className="mt-2 text-sm text-stone-500">Nessun controllo definito.</p>
                ) : (
                  <ul className="mt-3 space-y-1.5 text-sm">
                    {((doc.meta.checks as MigrationCheck[]) ?? []).map((c, i) => (
                      <li key={i}>
                        <label className="flex items-center gap-2">
                          <input type="checkbox" checked={!!c.passed} onChange={() => toggleItem("checks", i)} />
                          <span className={c.passed ? "line-through text-stone-400" : ""}>{c.label}</span>
                          <span className="rounded bg-stone-100 px-1.5 py-0.5 text-xs text-stone-600">{c.category}</span>
                          {c.required && <span className="text-xs text-amber-800">obbligatorio</span>}
                        </label>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {doc.body.trim() && <div className="rounded-lg border border-stone-200 bg-white p-5"><Markdown text={doc.body} /></div>}
            </div>
          )}
        </main>
      </div>

      {editing && (
        <MigrationDialog
          initial={editing === "new" ? null : editing}
          existingIds={plans.map((p) => p.id)}
          archs={archs}
          assets={assets}
          onClose={() => setEditing(null)}
          onSaved={(savedId, s) => { setEditing(null); onStatus(s); onSelect(savedId); }}
        />
      )}
    </div>
  );
}

function MigrationDialog({ initial, existingIds, archs, assets, onClose, onSaved }: {
  initial: Doc | null; existingIds: string[]; archs: Summary[]; assets: Summary[];
  onClose: () => void; onSaved: (id: string, s: Status) => void;
}) {
  const m: Record<string, unknown> = initial?.meta ?? {};
  const [title, setTitle] = useState(String(m.title ?? ""));
  const [strategy, setStrategy] = useState(String(m.strategy ?? "blue-green"));
  const [status, setStatus] = useState(String(m.status ?? "planned"));
  const [environment, setEnvironment] = useState(String(m.environment ?? "prod"));
  const [owner, setOwner] = useState(String(m.owner ?? ""));
  const [targetDate, setTargetDate] = useState(String(m.target_date ?? ""));
  const [sourceArch, setSourceArch] = useState(String(m.source_architecture ?? ""));
  const [targetArch, setTargetArch] = useState(String(m.target_architecture ?? ""));
  const [assetId, setAssetId] = useState(Array.isArray(m.assets) && m.assets[0] ? String(m.assets[0]) : "");
  const [rollbackTrigger, setRollbackTrigger] = useState(String(m.rollback_trigger ?? ""));
  const [phases, setPhases] = useState<MigrationPhase[]>(
    Array.isArray(m.phases) && m.phases.length > 0
      ? structuredClone(m.phases as MigrationPhase[])
      : [{ name: "Preparazione e snapshot dati", duration_minutes: 15, verification: "Snapshot verificato", rollback_step: "Interrompi cutover senza modifiche", done: false }],
  );
  const [checks, setChecks] = useState<MigrationCheck[]>(
    Array.isArray(m.checks) && m.checks.length > 0
      ? structuredClone(m.checks as MigrationCheck[])
      : [{ label: "Backup recente verificato", category: "backup", required: true, passed: false }],
  );
  const [body, setBody] = useState(initial?.body ?? "## Note sulla migrazione dati\n\n");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true); setErr(null);
    const id = initial?.id ?? nextCode("MIG", existingIds);
    const meta: Record<string, unknown> = {
      id, kind: "migration_plan", title: title.trim(), strategy, status, environment,
      ...(owner.trim() ? { owner: owner.trim() } : {}),
      ...(targetDate.trim() ? { target_date: targetDate.trim() } : {}),
      ...(sourceArch ? { source_architecture: sourceArch } : {}),
      ...(targetArch ? { target_architecture: targetArch } : {}),
      ...(assetId ? { assets: [assetId] } : {}),
      ...(rollbackTrigger.trim() ? { rollback_trigger: rollbackTrigger.trim() } : {}),
      phases, checks,
    };
    try {
      const [savedId, s] = await api.docSave({
        original_id: initial?.id ?? null, base_revision: initial?.revision ?? null,
        meta: meta as Doc["meta"], body, bump: null, note: null, today: localToday(),
      });
      onSaved(savedId, s);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-stone-900/40" onMouseDown={onClose}>
      <div role="dialog" aria-label="Editor piano di migrazione" className="max-h-[90vh] w-[720px] overflow-y-auto rounded-lg bg-white p-6 shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <h2 className="text-lg font-semibold">{initial ? `Modifica ${initial.id}` : "Nuovo piano di migrazione"}</h2>
        {err && <p role="alert" className="mt-2 rounded bg-red-50 px-3 py-2 text-sm text-red-800">{err}</p>}
        <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
          <label className="col-span-2">Titolo<input aria-label="Titolo" value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1 w-full rounded border border-stone-300 px-2 py-1" /></label>
          <label>Strategia<select aria-label="Strategia" value={strategy} onChange={(e) => setStrategy(e.target.value)} className="mt-1 w-full rounded border border-stone-300 px-2 py-1">{MIGRATION_STRATEGIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label>Stato<select aria-label="Stato" value={status} onChange={(e) => setStatus(e.target.value)} className="mt-1 w-full rounded border border-stone-300 px-2 py-1">{Object.entries(MIGRATION_STATUS_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label>Ambiente<select aria-label="Ambiente" value={environment} onChange={(e) => setEnvironment(e.target.value)} className="mt-1 w-full rounded border border-stone-300 px-2 py-1">{["lab", "dev", "staging", "prod"].map((e) => <option key={e} value={e}>{e}</option>)}</select></label>
          <label>Owner<input aria-label="Owner" value={owner} onChange={(e) => setOwner(e.target.value)} className="mt-1 w-full rounded border border-stone-300 px-2 py-1" /></label>
          <label>Architettura AS-IS<select aria-label="Architettura AS-IS" value={sourceArch} onChange={(e) => setSourceArch(e.target.value)} className="mt-1 w-full rounded border border-stone-300 px-2 py-1"><option value="">—</option>{archs.map((a) => <option key={a.id} value={a.id}>{a.id} · {a.title}</option>)}</select></label>
          <label>Architettura TO-BE<select aria-label="Architettura TO-BE" value={targetArch} onChange={(e) => setTargetArch(e.target.value)} className="mt-1 w-full rounded border border-stone-300 px-2 py-1"><option value="">—</option>{archs.map((a) => <option key={a.id} value={a.id}>{a.id} · {a.title}</option>)}</select></label>
          <label>Asset principale<select aria-label="Asset principale" value={assetId} onChange={(e) => setAssetId(e.target.value)} className="mt-1 w-full rounded border border-stone-300 px-2 py-1"><option value="">—</option>{assets.map((a) => <option key={a.id} value={a.id}>{a.id} · {a.title}</option>)}</select></label>
          <label>Data prevista (YYYY-MM-DD)<input aria-label="Data prevista" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} placeholder="2026-12-20" className="mt-1 w-full rounded border border-stone-300 px-2 py-1" /></label>
          <label className="col-span-2">Criterio di rollback (abort trigger)<input aria-label="Criterio di rollback" value={rollbackTrigger} onChange={(e) => setRollbackTrigger(e.target.value)} placeholder="Es. 5xx > 1% per 5 min o lag replica > 30s" className="mt-1 w-full rounded border border-stone-300 px-2 py-1" /></label>
        </div>

        <div className="mt-4 text-sm">
          <div className="flex items-center justify-between"><span className="font-medium">Fasi di cutover</span><button type="button" onClick={() => setPhases([...phases, { name: "", duration_minutes: 10, verification: "", rollback_step: "", done: false }])} className="text-xs text-teal-700 hover:underline">+ Aggiungi fase</button></div>
          <div className="mt-2 space-y-2">
            {phases.map((p, i) => (
              <div key={i} className="grid grid-cols-12 gap-2 rounded border border-stone-200 p-2">
                <input placeholder="Nome fase" value={p.name} onChange={(e) => { const n = [...phases]; n[i] = { ...p, name: e.target.value }; setPhases(n); }} className="col-span-5 rounded border border-stone-300 px-2 py-1 text-xs" />
                <input type="number" min={0} placeholder="Min" value={p.duration_minutes} onChange={(e) => { const n = [...phases]; n[i] = { ...p, duration_minutes: Number(e.target.value) || 0 }; setPhases(n); }} className="col-span-2 rounded border border-stone-300 px-2 py-1 text-xs" />
                <input placeholder="Verifica" value={p.verification} onChange={(e) => { const n = [...phases]; n[i] = { ...p, verification: e.target.value }; setPhases(n); }} className="col-span-4 rounded border border-stone-300 px-2 py-1 text-xs" />
                <button type="button" onClick={() => setPhases(phases.filter((_, j) => j !== i))} className="col-span-1 text-xs text-red-700">✕</button>
                <input placeholder="Passo di rollback" value={p.rollback_step} onChange={(e) => { const n = [...phases]; n[i] = { ...p, rollback_step: e.target.value }; setPhases(n); }} className="col-span-12 rounded border border-stone-300 px-2 py-1 text-xs" />
              </div>
            ))}
          </div>
        </div>

        <div className="mt-4 text-sm">
          <div className="flex items-center justify-between"><span className="font-medium">Controlli Go/No-Go</span><button type="button" onClick={() => setChecks([...checks, { label: "", category: "operations", required: true, passed: false }])} className="text-xs text-teal-700 hover:underline">+ Aggiungi controllo</button></div>
          <div className="mt-2 space-y-1.5">
            {checks.map((c, i) => (
              <div key={i} className="flex gap-2">
                <input placeholder="Descrizione controllo" value={c.label} onChange={(e) => { const n = [...checks]; n[i] = { ...c, label: e.target.value }; setChecks(n); }} className="flex-1 rounded border border-stone-300 px-2 py-1 text-xs" />
                <select value={c.category} onChange={(e) => { const n = [...checks]; n[i] = { ...c, category: e.target.value }; setChecks(n); }} className="rounded border border-stone-300 px-2 py-1 text-xs">
                  {["architecture", "backup", "observability", "security", "operations", "data", "communication"].map((cat) => <option key={cat} value={cat}>{cat}</option>)}
                </select>
                <button type="button" onClick={() => setChecks(checks.filter((_, j) => j !== i))} className="text-xs text-red-700">✕</button>
              </div>
            ))}
          </div>
        </div>

        <label className="mt-4 block text-sm">Note (Markdown)<textarea rows={3} value={body} onChange={(e) => setBody(e.target.value)} className="mt-1 w-full rounded border border-stone-300 p-2 font-mono text-xs" /></label>
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={onClose} className="rounded border border-stone-300 px-3 py-1.5 text-sm">Annulla</button>
          <button onClick={save} disabled={busy || !title.trim()} className="rounded bg-teal-700 px-4 py-1.5 text-sm font-medium text-white disabled:opacity-40">{busy ? "Salvataggio…" : "Salva"}</button>
        </div>
      </div>
    </div>
  );
}
