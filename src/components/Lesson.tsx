import { useEffect, useState } from "react";
import { DIATAXIS_LABEL, SKILL_LEVEL_LABEL, type LessonMeta, type QuizQuestion } from "../lib/lesson";
import { STATUS_LABEL, statusOf, type Progress } from "../lib/progress";
import type { Summary } from "../types";

/** Lesson sheet (SPEC 3.0 §8.4): level, Diátaxis type, prerequisites with their status, objectives, versions. */
export function LessonSheet({ meta, lessons, progress, onSelect }: { meta: LessonMeta; lessons: Summary[]; progress: Progress; onSelect: (id: string) => void }) {
  const has = meta.skillLevel || meta.diataxis || meta.prerequisites.length || meta.objectives.length || meta.compatibleVersions.length || meta.lastReviewed;
  if (!has) return null;
  return (
    <section aria-label="Scheda della lezione" className="mt-6 max-w-3xl rounded-lg border border-stone-200 bg-white p-5 text-sm">
      <dl className="grid grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-2">
        {meta.skillLevel && <div><dt className="text-stone-600">Livello</dt><dd className="font-medium">{SKILL_LEVEL_LABEL[meta.skillLevel] ?? meta.skillLevel}</dd></div>}
        {meta.diataxis && <div><dt className="text-stone-600">Tipo di contenuto</dt><dd className="font-medium">{DIATAXIS_LABEL[meta.diataxis] ?? meta.diataxis}</dd></div>}
        {meta.compatibleVersions.length > 0 && (
          <div><dt className="text-stone-600">Versioni compatibili</dt><dd><ul className="list-disc pl-5">{meta.compatibleVersions.map((v) => <li key={v}>{v}</li>)}</ul></dd></div>
        )}
        {meta.lastReviewed && <div><dt className="text-stone-600">Ultima revisione</dt><dd>{meta.lastReviewed}</dd></div>}
      </dl>
      {meta.prerequisites.length > 0 && (
        <div className="mt-4">
          <h2 className="font-semibold">Prerequisiti</h2>
          <ul className="mt-1 space-y-1">
            {meta.prerequisites.map((id) => {
              const l = lessons.find((x) => x.id === id);
              return (
                <li key={id}>
                  {l ? (
                    <button onClick={() => onSelect(id)} className="text-teal-800 underline hover:text-teal-950">{l.title}</button>
                  ) : (
                    <span className="text-stone-500">{id} (non disponibile: il pack che la contiene non è attivo)</span>
                  )}
                  {l && <span className="ml-2 text-xs text-stone-500">{STATUS_LABEL[statusOf(progress, id)]}</span>}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {meta.objectives.length > 0 && (
        <div className="mt-4">
          <h2 className="font-semibold">Obiettivi</h2>
          <ul className="mt-1 list-disc pl-5">{meta.objectives.map((o) => <li key={o}>{o}</li>)}</ul>
        </div>
      )}
    </section>
  );
}

/** Self-assessment quiz: the answer and its commented solution appear only after an answer is checked. */
export function LessonQuiz({ lesson, quiz }: { lesson: string; quiz: QuizQuestion[] }) {
  const [chosen, setChosen] = useState<Record<number, number>>({});
  const [checked, setChecked] = useState<Record<number, boolean>>({});
  useEffect(() => { setChosen({}); setChecked({}); }, [lesson]);
  if (quiz.length === 0) return null;
  const correct = quiz.filter((q, i) => checked[i] && chosen[i] === q.answer).length;
  const done = Object.keys(checked).length;
  return (
    <section aria-label="Quiz di autovalutazione" className="mx-10 mb-10 max-w-3xl rounded-lg border border-stone-200 bg-white p-5 text-sm">
      <div className="flex items-baseline justify-between">
        <h2 className="text-base font-semibold">Quiz di autovalutazione</h2>
        {done > 0 && <span aria-live="polite">Risposte corrette: {correct} su {done} verificate · {quiz.length} domande</span>}
      </div>
      <ol className="mt-3 space-y-5">
        {quiz.map((q, i) => {
          const ok = chosen[i] === q.answer;
          return (
            <li key={q.question}>
              <fieldset>
                <legend className="font-medium">{i + 1}. {q.question}</legend>
                <div className="mt-2 space-y-1">
                  {q.options.map((o, j) => (
                    <label key={o} className="flex items-start gap-2">
                      <input type="radio" name={`quiz-${lesson}-${i}`} checked={chosen[i] === j} onChange={() => { setChosen({ ...chosen, [i]: j }); setChecked((c) => { const n = { ...c }; delete n[i]; return n; }); }} className="mt-1" />
                      <span>{o}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <button disabled={chosen[i] === undefined} onClick={() => setChecked({ ...checked, [i]: true })} className="mt-2 rounded border border-stone-300 px-3 py-1 hover:border-teal-600 disabled:opacity-50">
                Verifica risposta
              </button>
              {checked[i] && (
                <div role="status" className={`mt-2 rounded px-3 py-2 ${ok ? "bg-teal-50 text-teal-950" : "bg-amber-50 text-amber-950"}`}>
                  <strong>{ok ? "Corretto." : `Non corretto. Risposta giusta: ${q.options[q.answer]}.`}</strong> {q.explanation}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <p className="mt-4 text-xs text-stone-500">Il quiz verifica la comprensione: non sostituisce l'esercitazione pratica né vale come validazione in laboratorio.</p>
    </section>
  );
}
