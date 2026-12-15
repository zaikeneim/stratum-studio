import { useEffect, useMemo, useState } from "react";
import { api, errorText } from "../api";
import { formFromMeta, groups, initialId, localToday, metaFromForm, slugId, type Column, type EditableKind, type Field, type Form, type Row } from "../lib/editor";
import { MODEL_LABEL, ONBOARDING_TEMPLATE, QUADRANT_LABEL, quadrant, score, weightedLevel, type Model } from "../lib/governance";
import type { Bump, Doc, Status, Summary } from "../types";
import { Markdown } from "./Markdown";

const TEMPLATES: Partial<Record<EditableKind, string>> = {
  procedure: "## Obiettivo\n\n\n## Procedura\n\n1. \n\n```\n\n```\n\n## Verifica\n\n",
  asset: "## Descrizione\n\n\n## Note operative\n\n",
  risk: "## Scenario\n\n\n## Conseguenze\n\n",
  adr: "## Contesto\n\n\n## Alternative considerate\n\n\n## Conseguenze\n\n\n## Verifica\n\n",
  backlog_item: "## Problema\n\n\n## Risultato atteso\n\n\n## Criteri di accettazione\n\n- \n",
  raci: "## Note\n\n",
  onboarding: ONBOARDING_TEMPLATE.body,
};

/** Initial structured fields of new documents, besides the id. */
const NEW_META: Partial<Record<EditableKind, Record<string, unknown>>> = {
  onboarding: { tasks: ONBOARDING_TEMPLATE.tasks },
  raci: { activities: [{ activity: "Rilascio in produzione", responsible: "", accountable: "" }] },
};

const NEW_TITLE: Record<EditableKind, string> = {
  procedure: "Nuova procedura",
  term: "Nuovo termine",
  asset: "Nuovo asset",
  risk: "Nuovo rischio",
  adr: "Nuovo ADR",
  backlog_item: "Nuovo item di backlog",
  raci: "Nuova matrice RACI",
  onboarding: "Nuovo piano 90 giorni",
  backup_strategy: "Nuova strategia di backup",
};

function RowsEditor({ label, columns, rows, onChange }: { label: string; columns: Column[]; rows: Row[]; onChange: (rows: Row[]) => void }) {
  const blank = (): Row => Object.fromEntries(columns.map((c) => [c.key, c.type === "check" ? false : c.type === "phase" ? "1" : ""]));
  const set = (i: number, key: string, v: string | boolean) => onChange(rows.map((r, j) => (j === i ? { ...r, [key]: v } : r)));
  return (
    <div className="overflow-x-auto rounded border border-stone-300 bg-white">
      <table className="w-full text-sm" aria-label={label}>
        <thead className="bg-stone-50 text-left text-xs text-stone-500">
          <tr>{columns.map((c) => <th key={c.key} className="px-1.5 py-1 font-medium">{c.label}</th>)}<th className="w-6" /></tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-stone-100 align-top">
              {columns.map((c) => (
                <td key={c.key} className="px-1 py-0.5">
                  {c.type === "check" ? (
                    <input type="checkbox" aria-label={`${c.label} riga ${i + 1}`} checked={r[c.key] === true} onChange={(e) => set(i, c.key, e.target.checked)} />
                  ) : c.type === "phase" ? (
                    <select aria-label={`${c.label} riga ${i + 1}`} className="rounded border border-stone-200 px-1 py-0.5" value={String(r[c.key] ?? "1")} onChange={(e) => set(i, c.key, e.target.value)}>
                      {["1", "2", "3"].map((p) => <option key={p}>{p}</option>)}
                    </select>
                  ) : (
                    <input aria-label={`${c.label} riga ${i + 1}`} className="w-full min-w-16 rounded border border-stone-200 px-1 py-0.5" value={String(r[c.key] ?? "")} onChange={(e) => set(i, c.key, e.target.value)} />
                  )}
                </td>
              ))}
              <td><button type="button" aria-label={`Rimuovi riga ${i + 1}`} onClick={() => onChange(rows.filter((_, j) => j !== i))} className="px-1 text-stone-400 hover:text-red-700">✕</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <button type="button" onClick={() => onChange([...rows, blank()])} className="px-2 py-1 text-sm text-teal-700 hover:underline">+ Aggiungi riga</button>
    </div>
  );
}

/** Live scores of a backlog item under every model, with the formula behind each. */
function PriorityPreview({ meta }: { meta: Record<string, unknown> }) {
  const q = quadrant(meta as never);
  return (
    <section className="space-y-1.5 rounded-lg border border-stone-200 bg-white p-3 text-sm" aria-label="Calcolo priorità">
      <div className="text-xs font-semibold tracking-wide text-stone-600 uppercase">Priorità calcolata</div>
      {(Object.keys(MODEL_LABEL) as Model[]).map((m) => {
        const s = score(meta as never, m);
        return (
          <div key={m}>
            <span className="font-medium">{MODEL_LABEL[m]}:</span>{" "}
            {s ? <><span className="tabular-nums">{s.value.toFixed(2)}</span>{m === "weighted" && ` · ${weightedLevel(s.value)}`}<div className="text-xs text-stone-500">{s.formula}</div></> : <span className="text-stone-500">dati incompleti</span>}
          </div>
        );
      })}
      {q && <div><span className="font-medium">Impatto/sforzo:</span> {QUADRANT_LABEL[q]}</div>}
      {typeof meta.escalation === "string" && <div className="text-red-800">Escalation: precede il punteggio.</div>}
      <p className="text-xs text-stone-500">I punteggi rendono esplicite le motivazioni; la decisione resta umana.</p>
    </section>
  );
}

interface Props {
  kind: EditableKind;
  /** Document being edited; absent when creating. */
  doc?: Doc;
  existingIds: string[];
  onSaved: (id: string, status: Status) => void;
  onCancel: () => void;
}

const input = "w-full rounded border border-stone-300 bg-white px-2 py-1.5 text-sm";

function RefsPicker({ value, options, onChange, self }: { value: string[]; options: Summary[]; onChange: (v: string[]) => void; self?: string }) {
  const [filter, setFilter] = useState("");
  const q = filter.trim().toLowerCase();
  const visible = options.filter((o) => o.id !== self && (!q || o.id.includes(q) || o.title.toLowerCase().includes(q)));
  const missing = value.filter((v) => !options.some((o) => o.id === v));
  return (
    <div className="rounded border border-stone-300 bg-white">
      <input className="w-full border-b border-stone-200 px-2 py-1 text-sm outline-none" placeholder={`Filtra (${value.length} selezionati)`} value={filter} onChange={(e) => setFilter(e.target.value)} />
      <div className="max-h-40 overflow-y-auto py-1">
        {missing.map((m) => (
          <label key={m} className="flex items-center gap-2 px-2 py-0.5 text-sm text-red-700">
            <input type="checkbox" checked onChange={() => onChange(value.filter((v) => v !== m))} />
            <span className="font-mono text-xs">{m}</span> (non esiste)
          </label>
        ))}
        {visible.map((o) => (
          <label key={o.id} className="flex items-center gap-2 px-2 py-0.5 text-sm">
            <input type="checkbox" checked={value.includes(o.id)} onChange={(e) => onChange(e.target.checked ? [...value, o.id] : value.filter((v) => v !== o.id))} />
            <span className="truncate">{o.title}</span>
            <span className="ml-auto shrink-0 font-mono text-xs text-stone-400">{o.id}</span>
          </label>
        ))}
        {options.length === 0 && <p className="px-2 py-1 text-sm text-stone-500">Nessun documento disponibile nel workspace.</p>}
      </div>
    </div>
  );
}

export function DocEditor({ kind, doc, existingIds, onSaved, onCancel }: Props) {
  const creating = !doc;
  const start = useMemo(() => initialId(kind, existingIds), [kind, existingIds]);
  const initial = useMemo<Form>(
    () => (doc ? formFromMeta(kind, doc.meta, doc.body) : formFromMeta(kind, { id: start.id, ...NEW_META[kind] }, TEMPLATES[kind] ?? "", true)),
    [doc, kind, start],
  );
  const [form, setForm] = useState<Form>(initial);
  const [assets, setAssets] = useState<Summary[]>([]);
  const [architectures, setArchitectures] = useState<Summary[]>([]);
  const [risks, setRisks] = useState<Summary[]>([]);
  const [adrs, setAdrs] = useState<Summary[]>([]);
  const [bump, setBump] = useState<Bump>("patch");
  const [note, setNote] = useState("");
  const [preview, setPreview] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const meta = useMemo(() => metaFromForm(kind, doc?.meta ?? {}, form), [kind, doc, form]);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const today = localToday();
  const values = form.values;

  useEffect(() => {
    api.docList("asset").then(setAssets, () => setAssets([]));
    if (kind === "adr") api.docList("architecture").then(setArchitectures, (e) => setErrors([errorText(e)]));
    if (kind === "backlog_item") {
      api.docList("risk").then(setRisks, (e) => setErrors([errorText(e)]));
      api.docList("adr").then(setAdrs, (e) => setErrors([errorText(e)]));
    }
  }, []);

  // Live validation by the backend: the same rules that guard the save.
  useEffect(() => {
    let current = true;
    const t = setTimeout(() => api.docValidate(meta, form.body).then((errors) => { if (current) setErrors(errors); }, (e) => { if (current) setErrors([errorText(e)]); }), 250);
    return () => { current = false; clearTimeout(t); };
  }, [meta, form.body]);

  const setValue = (key: string, value: string | string[] | Row[]) =>
    setForm((f) => {
      const next = { ...f.values, [key]: value };
      // New terms and assets: the id follows the title until edited by hand.
      if (key === "title" && creating && start.fromTitle && (f.values.id === "" || f.values.id === slugId(start.fromTitle, String(f.values.title)))) {
        next.id = slugId(start.fromTitle, String(value));
      }
      return { ...f, values: next };
    });

  const save = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      const [id, status] = await api.docSave({
        original_id: doc?.id ?? null,
        base_revision: doc?.revision ?? null,
        meta,
        body: form.body,
        bump: kind === "procedure" && !creating ? bump : null,
        note: kind === "procedure" ? note : null,
        today,
      });
      onSaved(id, status);
    } catch (e) {
      setSaveError(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  const cancel = () => (dirty && !confirmDiscard ? setConfirmDiscard(true) : onCancel());

  const renderField = (f: Field) => {
    const v = values[f.key];
    const str = typeof v === "string" ? v : "";
    const list = Array.isArray(v) ? (v as unknown[]).filter((x): x is string => typeof x === "string") : [];
    let control: React.ReactNode;
    switch (f.type) {
      case "textarea":
      case "lines":
        control = <textarea aria-label={f.label} className={input} rows={f.type === "lines" ? 3 : 2} value={str} onChange={(e) => setValue(f.key, e.target.value)} />;
        break;
      case "bool":
        control = (
          <select aria-label={f.label} className={input} value={str} onChange={(e) => setValue(f.key, e.target.value)}>
            <option value="">Non dichiarato</option>
            <option value="true">Sì</option>
            <option value="false">No</option>
          </select>
        );
        break;
      case "select":
      case "int":
        control = (
          <select aria-label={f.label} className={input} value={str} onChange={(e) => setValue(f.key, e.target.value)}>
            {f.optional && <option value="">—</option>}
            {f.options?.map((o) => <option key={o} value={o}>{f.labels?.[o] ?? o}</option>)}
          </select>
        );
        break;
      case "multi":
        control = (
          <div className="flex flex-wrap gap-x-4 text-sm">
            {f.options?.map((o) => (
              <label key={o} className="flex items-center gap-1.5">
                <input type="checkbox" checked={list.includes(o)} onChange={(e) => setValue(f.key, e.target.checked ? f.options!.filter((x) => x === o || list.includes(x)) : list.filter((x) => x !== o))} />
                {o}
              </label>
            ))}
          </div>
        );
        break;
      case "refs":
        control = <RefsPicker value={list} options={{ asset: assets, architecture: architectures, risk: risks, adr: adrs }[f.refKind ?? "asset"]} self={String(values.id)} onChange={(x) => setValue(f.key, x)} />;
        break;
      case "rows":
        control = <RowsEditor label={f.label} columns={f.columns!} rows={Array.isArray(v) ? (v as Row[]) : []} onChange={(rows) => setValue(f.key, rows)} />;
        break;
      case "number":
        control = <input aria-label={f.label} inputMode="decimal" className={input} value={str} onChange={(e) => setValue(f.key, e.target.value)} />;
        break;
      case "date":
        control = (
          <div className="flex gap-2">
            <input aria-label={f.label} type="date" className={input} value={str} onChange={(e) => setValue(f.key, e.target.value)} />
            <button type="button" onClick={() => setValue(f.key, today)} className="rounded border border-stone-300 px-2 text-sm hover:bg-stone-100">Oggi</button>
          </div>
        );
        break;
      default:
        control = (
          <input
            aria-label={f.label}
            className={`${input} ${f.key === "id" ? "font-mono" : ""}`}
            placeholder={f.placeholder}
            value={str}
            readOnly={f.key === "id" && !creating}
            onChange={(e) => setValue(f.key, e.target.value)}
          />
        );
    }
    const hint = f.key === "id" && !creating ? "non modificabile" : f.hint;
    const isGroupLabel = f.type === "multi" || f.type === "refs" || f.type === "rows";
    const Wrapper = isGroupLabel ? "div" : "label";
    return (
      <Wrapper key={f.key} className="block" data-field={f.key}>
        <span className="text-xs font-semibold tracking-wide text-stone-600 uppercase">{f.label}</span>
        {hint && <span className="ml-2 text-xs text-stone-500">{hint}</span>}
        <div className="mt-1">{control}</div>
      </Wrapper>
    );
  };

  return (
    <div className="fixed inset-0 z-20 flex flex-col bg-stone-50" role="dialog" aria-label="Editor">
      <header className="flex items-center justify-between border-b border-stone-200 bg-white px-6 py-3">
        <div>
          <div className="text-xs text-stone-500">{creating ? NEW_TITLE[kind] : `Modifica ${doc.path}`}</div>
          <div className="font-semibold">{String(values.title) || "Senza titolo"}</div>
        </div>
        <div className="flex items-center gap-2">
          {confirmDiscard && <span className="text-sm text-amber-800">Modifiche non salvate.</span>}
          <button onClick={cancel} className="rounded border border-stone-300 px-3 py-1.5 text-sm hover:bg-stone-100">
            {confirmDiscard ? "Scarta modifiche" : "Annulla"}
          </button>
          <button
            onClick={save}
            disabled={saving || errors.length > 0 || (!creating && !dirty)}
            className="rounded bg-teal-700 px-4 py-1.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-40"
          >
            {saving ? "Salvataggio…" : "Salva"}
          </button>
        </div>
      </header>

      {(errors.length > 0 || saveError) && (
        <div className="border-b border-amber-200 bg-amber-50 px-6 py-2 text-sm text-amber-900" role="alert">
          {saveError && <div className="font-medium text-red-800">{saveError}</div>}
          {errors.length > 0 && <ul className="list-disc pl-5">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        <aside className="w-[440px] shrink-0 space-y-5 overflow-y-auto border-r border-stone-200 p-5">
          {groups(kind).map(([group, fields]) => (
            <section key={group || "main"} className="space-y-3">
              {group && <h3 className="border-b border-stone-200 pb-1 text-sm font-semibold text-stone-800">{group}</h3>}
              {fields.map(renderField)}
            </section>
          ))}

          {kind === "backlog_item" && <PriorityPreview meta={meta} />}

          <fieldset>
            <legend className="text-xs font-semibold tracking-wide text-stone-600 uppercase">Fonti</legend>
            <div className="mt-1 space-y-2">
              {form.sources.map((s, i) => (
                <div key={i} className="flex gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <input className={input} placeholder="Titolo" value={s.title} onChange={(e) => setForm((f) => ({ ...f, sources: f.sources.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) }))} />
                    <input className={input} placeholder="https://…" value={s.url ?? ""} onChange={(e) => setForm((f) => ({ ...f, sources: f.sources.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)) }))} />
                  </div>
                  <button type="button" aria-label="Rimuovi fonte" onClick={() => setForm((f) => ({ ...f, sources: f.sources.filter((_, j) => j !== i) }))} className="self-start px-2 text-stone-500 hover:text-red-700">✕</button>
                </div>
              ))}
              <button type="button" onClick={() => setForm((f) => ({ ...f, sources: [...f.sources, { title: "", url: "" }] }))} className="text-sm text-teal-700 hover:underline">+ Aggiungi fonte</button>
            </div>
          </fieldset>

          {kind === "procedure" && (
            <div className="space-y-3 rounded-lg border border-stone-200 bg-white p-3">
              <div className="text-xs font-semibold tracking-wide text-stone-600 uppercase">Versione</div>
              {creating ? (
                <p className="text-sm text-stone-600">Verrà creata come 0.1.0.</p>
              ) : (
                <div className="flex gap-4 text-sm">
                  {(["patch", "minor", "major"] as const).map((b) => (
                    <label key={b} className="flex items-center gap-1.5">
                      <input type="radio" name="bump" checked={bump === b} onChange={() => setBump(b)} />
                      {b === "patch" ? "Correzione" : b === "minor" ? "Integrazione" : "Revisione"}
                    </label>
                  ))}
                </div>
              )}
              <input className={input} placeholder="Nota sulla modifica" value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
          )}
        </aside>

        <section className="flex min-w-0 flex-1 flex-col">
          <div className="flex gap-1 border-b border-stone-200 bg-white px-4 pt-2">
            {[false, true].map((p) => (
              <button key={String(p)} onClick={() => setPreview(p)} className={`rounded-t px-3 py-1.5 text-sm ${preview === p ? "bg-stone-100 font-medium" : "text-stone-500"}`}>
                {p ? "Anteprima" : "Markdown"}
              </button>
            ))}
          </div>
          {preview ? (
            <div className="flex-1 overflow-y-auto bg-stone-100 px-8 py-6">
              <Markdown text={form.body} />
            </div>
          ) : (
            <textarea
              aria-label="Corpo Markdown"
              className="flex-1 resize-none bg-white p-6 font-mono text-[13px] leading-6 outline-none"
              value={form.body}
              onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))}
              spellCheck={false}
            />
          )}
        </section>
      </div>
    </div>
  );
}
