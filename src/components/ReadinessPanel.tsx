import { useEffect, useState } from "react";
import { api, errorText } from "../api";
import { localToday } from "../lib/editor";
import {
  defaultReadinessItems, nextCode, PRR_PILLARS, PRR_VERDICT_LABEL, PRR_VERDICT_STYLE,
  type ReadinessEvaluation, type ReadinessItem,
} from "../lib/v17";
import type { Doc, Status, Summary } from "../types";

const PILLAR_MAP = Object.fromEntries(PRR_PILLARS);
const SIGNAL_STYLE: Record<string, string> = {
  ok: "bg-emerald-100 text-emerald-900",
  warning: "bg-amber-100 text-amber-900",
  blocking: "bg-red-700 text-white",
  missing: "bg-stone-200 text-stone-700",
};
const ITEM_LABEL: Record<ReadinessItem["status"], string> = {
  pending: "In attesa",
  passed: "Superato",
  failed: "Fallito",
  waived: "Deroga",
};

interface Props {
  selected: string | null;
  onSelect: (id: string | null) => void;
  onOpen: (id: string) => void;
  onStatus: (s: Status) => void;
  refresh: unknown;
}

export function ReadinessPanel({ selected, onSelect, onOpen, onStatus, refresh }: Props) {
  const [reviews, setReviews] = useState<Summary[]>([]);
  const [assets, setAssets] = useState<Summary[]>([]);
  const [archs, setArchs] = useState<Summary[]>([]);
  const [migs, setMigs] = useState<Summary[]>([]);
  const [evals, setEvals] = useState<Record<string, ReadinessEvaluation>>({});
  const [doc, setDoc] = useState<Doc | null>(null);
  const [editing, setEditing] = useState<Doc | "new" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.docList("readiness_review").then(setReviews, (e) => setError(errorText(e)));
    api.docList("asset").then(setAssets, () => setAssets([]));
    api.docList("architecture").then(setArchs, () => setArchs([]));
    api.docList("migration_plan").then(setMigs, () => setMigs([]));
    api.readinessEvaluate(localToday()).then(setEvals, (e) => setError(errorText(e)));
  }, [refresh]);

  const id = selected && reviews.some((r) => r.id === selected) ? selected : reviews[0]?.id ?? null;
  useEffect(() => {
    let active = true;
    setDoc(null);
    if (id) api.docGet(id).then((d) => { if (active) setDoc(d); }, (e) => { if (active) setError(errorText(e)); });
    return () => { active = false; };
  }, [id, refresh]);

  const ev = id ? evals[id] : undefined;

  const setItemStatus = async (index: number, status: ReadinessItem["status"]) => {
    if (!doc) return;
    const items = structuredClone((doc.meta.items as ReadinessItem[]) ?? []);
    items[index].status = status;
    if (status === "waived" && !items[index].note?.trim()) {
      items[index].note = "Deroga temporanea concordata";
    }
    try {
      const [savedId, s] = await api.docSave({
        original_id: doc.id, base_revision: doc.revision,
        meta: { ...doc.meta, items }, body: doc.body, bump: null, note: null, today: localToday(),
      });
      onStatus(s);
      onSelect(savedId);
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <div className="flex h-full">
      <aside aria-label="Readiness Review" className="w-72 shrink-0 overflow-y-auto border-r border-stone-200 bg-white">
        <div className="flex items-center justify-between border-b border-stone-100 p-3">
          <span className="text-xs font-semibold text-stone-500 uppercase">Production Readiness</span>
          <button onClick={() => setEditing("new")} className="rounded border border-stone-300 px-2 py-1 text-xs hover:border-teal-600">+ Nuova PRR</button>
        </div>
        {reviews.length === 0 && <p className="p-4 text-sm text-stone-500">Nessuna readiness review.</p>}
        <ul>
          {reviews.map((r) => {
            const re = evals[r.id];
            return (
              <li key={r.id}>
                <button onClick={() => onSelect(r.id)} className={`block w-full px-4 py-2.5 text-left text-sm ${r.id === id ? "bg-teal-50 text-teal-900" : "hover:bg-stone-100"}`}>
                  <div className="font-mono text-xs text-stone-500">{r.id}</div>
                  <div className="font-medium">{r.title}</div>
                  {re && (
                    <div className="mt-1 flex items-center gap-2 text-xs">
                      <span className={`rounded px-1.5 py-0.5 ${PRR_VERDICT_STYLE[re.verdict]}`}>{PRR_VERDICT_LABEL[re.verdict]}</span>
                      <span className="text-stone-500">{re.score_pct}%</span>
                    </div>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </aside>

      <main className="flex-1 overflow-y-auto p-6">
        {error && <p role="alert" className="mb-3 rounded bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
        {!doc ? (
          <p className="text-sm text-stone-500">Seleziona o crea una Production Readiness Review.</p>
        ) : (
          <div className="max-w-4xl space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="font-mono text-xs text-stone-500">{doc.id}</div>
                <h2 className="text-xl font-semibold">{doc.title}</h2>
                <div className="mt-2 flex flex-wrap gap-2 text-xs">
                  {ev && <span className={`rounded px-2 py-0.5 font-medium ${PRR_VERDICT_STYLE[ev.verdict]}`}>Verdetto: {PRR_VERDICT_LABEL[ev.verdict]} ({ev.score_pct}%)</span>}
                  {typeof doc.meta.reviewer === "string" && doc.meta.reviewer && <span className="rounded bg-stone-200 px-2 py-0.5">Revisore: {doc.meta.reviewer}</span>}
                  {typeof doc.meta.review_date === "string" && doc.meta.review_date && <span className="rounded bg-stone-200 px-2 py-0.5">{doc.meta.review_date}</span>}
                </div>
              </div>
              <button onClick={() => setEditing(doc)} className="rounded border border-stone-300 bg-white px-3 py-1.5 text-sm hover:border-teal-600">Modifica</button>
            </div>

            {ev && ev.blocking_reasons.length > 0 && (
              <section aria-label="Motivi di blocco" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900">
                <h3 className="font-semibold">Elementi bloccanti ({ev.blocking_reasons.length})</h3>
                <ul className="mt-2 list-disc pl-5">{ev.blocking_reasons.map((b) => <li key={b}>{b}</li>)}</ul>
              </section>
            )}

            {ev && ev.signals.length > 0 && (
              <section aria-label="Evidenze automatiche dal workspace" className="rounded-lg border border-stone-200 bg-white p-4">
                <h3 className="font-semibold text-sm">Evidenze dal workspace</h3>
                <div className="mt-3 grid gap-2 md:grid-cols-2">
                  {ev.signals.map((s) => (
                    <div key={s.pillar + s.label} className="flex items-start justify-between gap-2 rounded border border-stone-100 p-2.5 text-xs">
                      <div>
                        <div className="font-medium">{s.label}</div>
                        <div className="text-stone-600">{s.detail}</div>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <span className={`rounded px-1.5 py-0.5 ${SIGNAL_STYLE[s.status]}`}>{s.status}</span>
                        {s.doc_id && <button onClick={() => onOpen(s.doc_id!)} className="text-teal-700 hover:underline">{s.doc_id}</button>}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            <section aria-label="Checklist dei 6 pilastri" className="rounded-lg border border-stone-200 bg-white p-4">
              <h3 className="font-semibold text-sm">Checklist di prontezza</h3>
              <ul className="mt-3 space-y-2 text-sm">
                {((doc.meta.items as ReadinessItem[]) ?? []).map((item, i) => (
                  <li key={i} className="flex flex-wrap items-center justify-between gap-2 rounded border border-stone-100 p-2.5">
                    <div>
                      <div className="text-xs text-stone-500">{PILLAR_MAP[item.pillar] ?? item.pillar}</div>
                      <div className="font-medium">{item.label}</div>
                      {item.note && <div className="text-xs text-stone-500">Nota: {item.note}</div>}
                    </div>
                    <select aria-label={`Stato ${item.label}`} value={item.status} onChange={(e) => setItemStatus(i, e.target.value as ReadinessItem["status"])} className="rounded border border-stone-300 px-2 py-1 text-xs">
                      {(["pending", "passed", "failed", "waived"] as const).map((st) => <option key={st} value={st}>{ITEM_LABEL[st]}</option>)}
                    </select>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        )}
      </main>

      {editing && (
        <ReadinessDialog
          initial={editing === "new" ? null : editing}
          existingIds={reviews.map((r) => r.id)}
          assets={assets}
          archs={archs}
          migs={migs}
          onClose={() => setEditing(null)}
          onSaved={(savedId, s) => { setEditing(null); onStatus(s); onSelect(savedId); }}
        />
      )}
    </div>
  );
}

function ReadinessDialog({ initial, existingIds, assets, archs, migs, onClose, onSaved }: {
  initial: Doc | null; existingIds: string[]; assets: Summary[]; archs: Summary[]; migs: Summary[];
  onClose: () => void; onSaved: (id: string, s: Status) => void;
}) {
  const m: Record<string, unknown> = initial?.meta ?? {};
  const [title, setTitle] = useState(String(m.title ?? ""));
  const [status, setStatus] = useState(String(m.status ?? "in-review"));
  const [reviewer, setReviewer] = useState(String(m.reviewer ?? ""));
  const [reviewDate, setReviewDate] = useState(String(m.review_date ?? localToday()));
  const [asset, setAsset] = useState(String(m.asset ?? ""));
  const [architecture, setArchitecture] = useState(String(m.architecture ?? ""));
  const [migration, setMigration] = useState(String(m.migration ?? ""));
  const [items] = useState<ReadinessItem[]>(Array.isArray(m.items) && m.items.length ? (m.items as ReadinessItem[]) : defaultReadinessItems());
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true); setErr(null);
    const id = initial?.id ?? nextCode("PRR", existingIds);
    const meta: Record<string, unknown> = {
      id, kind: "readiness_review", title: title.trim(), status,
      ...(reviewer.trim() ? { reviewer: reviewer.trim() } : {}),
      ...(reviewDate.trim() ? { review_date: reviewDate.trim() } : {}),
      ...(asset ? { asset } : {}),
      ...(architecture ? { architecture } : {}),
      ...(migration ? { migration } : {}),
      items,
    };
    try {
      const [savedId, s] = await api.docSave({
        original_id: initial?.id ?? null, base_revision: initial?.revision ?? null,
        meta: meta as Doc["meta"], body: initial?.body ?? "## Note di revisione\n\n", bump: null, note: null, today: localToday(),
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
      <div role="dialog" aria-label="Editor Readiness Review" className="w-[560px] rounded-lg bg-white p-6 shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <h2 className="text-lg font-semibold">{initial ? `Modifica ${initial.id}` : "Nuova Production Readiness Review"}</h2>
        {err && <p role="alert" className="mt-2 rounded bg-red-50 px-3 py-2 text-sm text-red-800">{err}</p>}
        <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
          <label className="col-span-2">Titolo<input aria-label="Titolo" value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1 w-full rounded border border-stone-300 px-2 py-1" /></label>
          <label>Stato<select aria-label="Stato" value={status} onChange={(e) => setStatus(e.target.value)} className="mt-1 w-full rounded border border-stone-300 px-2 py-1">{[["draft", "Bozza"], ["in-review", "In revisione"], ["approved", "Approvata"], ["rejected", "Respinta"]].map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label>Data (YYYY-MM-DD)<input aria-label="Data" value={reviewDate} onChange={(e) => setReviewDate(e.target.value)} className="mt-1 w-full rounded border border-stone-300 px-2 py-1" /></label>
          <label className="col-span-2">Revisore<input aria-label="Revisore" value={reviewer} onChange={(e) => setReviewer(e.target.value)} className="mt-1 w-full rounded border border-stone-300 px-2 py-1" /></label>
          <label>Asset<select aria-label="Asset" value={asset} onChange={(e) => setAsset(e.target.value)} className="mt-1 w-full rounded border border-stone-300 px-2 py-1"><option value="">—</option>{assets.map((a) => <option key={a.id} value={a.id}>{a.id} · {a.title}</option>)}</select></label>
          <label>Architettura<select aria-label="Architettura" value={architecture} onChange={(e) => setArchitecture(e.target.value)} className="mt-1 w-full rounded border border-stone-300 px-2 py-1"><option value="">—</option>{archs.map((a) => <option key={a.id} value={a.id}>{a.id} · {a.title}</option>)}</select></label>
          <label className="col-span-2">Piano di migrazione<select aria-label="Piano di migrazione" value={migration} onChange={(e) => setMigration(e.target.value)} className="mt-1 w-full rounded border border-stone-300 px-2 py-1"><option value="">—</option>{migs.map((x) => <option key={x.id} value={x.id}>{x.id} · {x.title}</option>)}</select></label>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={onClose} className="rounded border border-stone-300 px-3 py-1.5 text-sm">Annulla</button>
          <button onClick={save} disabled={busy || !title.trim()} className="rounded bg-teal-700 px-4 py-1.5 text-sm font-medium text-white disabled:opacity-40">{busy ? "Salvataggio…" : "Salva"}</button>
        </div>
      </div>
    </div>
  );
}
