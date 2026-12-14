import { useEffect, useMemo, useState } from "react";
import { api, errorText } from "../api";
import { formFromMeta, localToday, metaFromForm, nextProcedureId, termId, type Form } from "../lib/editor";
import { RISK_LABEL, RISKS, VALIDATION_LABEL, VALIDATIONS } from "../lib/runbook";
import type { Bump, Doc, Status } from "../types";
import { Markdown } from "./Markdown";

const CATEGORIES = ["triage", "diagnosis", "remediation", "backup", "dr", "checklist"];
const ENVIRONMENTS = ["lab", "dev", "staging", "prod"];

const PROCEDURE_TEMPLATE = "## Obiettivo\n\n\n## Procedura\n\n1. \n\n```\n\n```\n\n## Verifica\n\n";

interface Props {
  kind: "procedure" | "term";
  /** Document being edited; absent when creating. */
  doc?: Doc;
  existingIds: string[];
  onSaved: (id: string, status: Status) => void;
  onCancel: () => void;
}

const input = "w-full rounded border border-stone-300 bg-white px-2 py-1.5 text-sm";

function Label({ text, children, hint }: { text: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="text-xs font-semibold tracking-wide text-stone-600 uppercase">{text}</span>
      {hint && <span className="ml-2 text-xs text-stone-500">{hint}</span>}
      <div className="mt-1">{children}</div>
    </label>
  );
}

export function DocEditor({ kind, doc, existingIds, onSaved, onCancel }: Props) {
  const creating = !doc;
  const initial = useMemo(
    () =>
      doc
        ? formFromMeta(doc.meta, doc.body)
        : formFromMeta({ id: kind === "procedure" ? nextProcedureId(existingIds, "K8S") : "" }, kind === "procedure" ? PROCEDURE_TEMPLATE : ""),
    [doc, kind, existingIds],
  );
  const [form, setForm] = useState<Form>(initial);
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

  // Live validation by the backend: the same rules that guard the save.
  useEffect(() => {
    const t = setTimeout(() => api.docValidate(meta, form.body).then(setErrors, (e) => setErrors([errorText(e)])), 250);
    return () => clearTimeout(t);
  }, [meta, form.body]);

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((f) => ({ ...f, [key]: value }));
  const text = (key: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    set(key, e.target.value as never);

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
  const isProc = kind === "procedure";

  return (
    <div className="fixed inset-0 z-20 flex flex-col bg-stone-50" role="dialog" aria-label="Editor">
      <header className="flex items-center justify-between border-b border-stone-200 bg-white px-6 py-3">
        <div>
          <div className="text-xs text-stone-500">{creating ? (isProc ? "Nuova procedura" : "Nuovo termine") : `Modifica ${doc.path}`}</div>
          <div className="font-semibold">{form.title || "Senza titolo"}</div>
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
        <aside className="w-[420px] shrink-0 space-y-4 overflow-y-auto border-r border-stone-200 p-5">
          <Label text="Id" hint={creating ? (isProc ? "RUN-<DOMINIO>-<NNN>" : "lettere, cifre, '-'") : "non modificabile"}>
            <input className={`${input} font-mono`} value={form.id} onChange={text("id")} readOnly={!creating} />
          </Label>
          <Label text="Titolo">
            <input
              className={input}
              value={form.title}
              onChange={(e) => {
                const title = e.target.value;
                setForm((f) => ({ ...f, title, id: creating && !isProc && (f.id === "" || f.id === termId(f.title)) ? termId(title) : f.id }));
              }}
            />
          </Label>

          {isProc && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <Label text="Dominio">
                  <input className={input} placeholder="kubernetes/networking" value={form.domain} onChange={text("domain")} />
                </Label>
                <Label text="Categoria">
                  <select className={input} value={form.category} onChange={text("category")}>
                    {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                  </select>
                </Label>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Label text="Rischio">
                  <select className={input} value={form.risk} onChange={text("risk")}>
                    {RISKS.map((r) => <option key={r} value={r}>{RISK_LABEL[r]}</option>)}
                  </select>
                </Label>
                <Label text="Validazione">
                  <select className={input} value={form.validation} onChange={text("validation")}>
                    {VALIDATIONS.map((v) => <option key={v} value={v}>{VALIDATION_LABEL[v]}</option>)}
                  </select>
                </Label>
              </div>
              <fieldset>
                <legend className="text-xs font-semibold tracking-wide text-stone-600 uppercase">Ambienti</legend>
                <div className="mt-1 flex gap-4 text-sm">
                  {ENVIRONMENTS.map((env) => (
                    <label key={env} className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={form.environments.includes(env)}
                        onChange={(e) =>
                          set("environments", e.target.checked ? ENVIRONMENTS.filter((x) => x === env || form.environments.includes(x)) : form.environments.filter((x) => x !== env))
                        }
                      />
                      {env}
                    </label>
                  ))}
                </div>
              </fieldset>
              <Label text="Prerequisiti" hint="uno per riga">
                <textarea className={input} rows={3} value={form.prerequisites} onChange={text("prerequisites")} />
              </Label>
              <Label text="Rollback" hint={form.risk === "destructive" ? "obbligatorio" : undefined}>
                <textarea className={input} rows={2} value={form.rollback} onChange={text("rollback")} />
              </Label>
            </>
          )}

          <Label text="Verificato il" hint={form.validation === "prod-verified" && isProc ? "obbligatorio per prod-verified" : undefined}>
            <div className="flex gap-2">
              <input type="date" className={input} value={form.verified_at} onChange={text("verified_at")} />
              <button type="button" onClick={() => set("verified_at", today)} className="rounded border border-stone-300 px-2 text-sm hover:bg-stone-100">Oggi</button>
            </div>
          </Label>

          {!isProc && (
            <Label text="Sinonimi" hint="separati da virgola">
              <input className={input} value={form.aliases} onChange={text("aliases")} />
            </Label>
          )}
          <Label text="Tecnologie" hint="separate da virgola">
            <input className={input} value={form.tech} onChange={text("tech")} />
          </Label>
          <Label text="Tag" hint="separati da virgola">
            <input className={input} value={form.tags} onChange={text("tags")} />
          </Label>
          <Label text="Collegati" hint="id separati da virgola">
            <input className={`${input} font-mono`} value={form.links} onChange={text("links")} />
          </Label>

          <fieldset>
            <legend className="text-xs font-semibold tracking-wide text-stone-600 uppercase">Fonti</legend>
            <div className="mt-1 space-y-2">
              {form.sources.map((s, i) => (
                <div key={i} className="flex gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <input className={input} placeholder="Titolo" value={s.title} onChange={(e) => set("sources", form.sources.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} />
                    <input className={input} placeholder="https://…" value={s.url ?? ""} onChange={(e) => set("sources", form.sources.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))} />
                  </div>
                  <button type="button" aria-label="Rimuovi fonte" onClick={() => set("sources", form.sources.filter((_, j) => j !== i))} className="self-start px-2 text-stone-500 hover:text-red-700">✕</button>
                </div>
              ))}
              <button type="button" onClick={() => set("sources", [...form.sources, { title: "", url: "" }])} className="text-sm text-teal-700 hover:underline">+ Aggiungi fonte</button>
            </div>
          </fieldset>

          {isProc && (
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
              onChange={text("body")}
              spellCheck={false}
            />
          )}
        </section>
      </div>
    </div>
  );
}
