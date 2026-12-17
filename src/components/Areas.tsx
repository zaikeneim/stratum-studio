import { useEffect, useMemo, useState } from "react";
import { api, errorText } from "../api";
import { localToday, type EditableKind } from "../lib/editor";
import { APPROVAL_LABEL, APPROVALS, describeFilter, domains, EMPTY_FILTER, ENVIRONMENTS, filterProcedures, RISK_LABEL, RISKS, RUNBOOK_TYPE_LABEL, RUNBOOK_TYPES, runbookType, VALIDATION_LABEL, VALIDATIONS } from "../lib/runbook";
import { STATUS_LABEL, STATUS_STYLE, statusOf, summarize, type LessonStatus, type Progress } from "../lib/progress";
import type { Doc, DocKind, Issue, Status, Summary } from "../types";
import { DocView, RiskBadge, ValidationBadge } from "./DocView";
import { LessonQuiz, LessonSheet } from "./Lesson";
import { DIATAXIS_LABEL, filterLessons, lessonMeta, SKILL_LEVEL_LABEL } from "../lib/lesson";
import { ExportDialog } from "./ExportDialog";

/** Loads a kind's summaries; reloads when `refresh` changes (e.g. after import). */
function useDocs(kind: DocKind, refresh: unknown, compare?: (a: Summary, b: Summary) => number): Summary[] {
  const [docs, setDocs] = useState<Summary[]>([]);
  useEffect(() => {
    api.docList(kind).then((d) => setDocs(compare ? d.sort(compare) : d), () => setDocs([]));
    // compare is a module-level constant at every call site
  }, [kind, refresh]);
  return docs;
}

const order = (s: Summary) => (typeof s.meta.order === "number" ? s.meta.order : 0);
const byTitle = (a: Summary, b: Summary) => a.title.localeCompare(b.title);
const byOrder = (a: Summary, b: Summary) => order(a) - order(b) || byTitle(a, b);

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="p-10 text-stone-500">{children}</p>;
}

function ListButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} className={`block w-full px-4 py-2 text-left text-sm ${active ? "bg-teal-50 text-teal-900" : "hover:bg-stone-100"}`}>
      {children}
    </button>
  );
}

interface AreaProps {
  selected: string | null;
  onSelect: (id: string) => void;
  onOpen: (id: string) => void;
  /** Opens the editor; `doc` absent means "create", with the ids already in use. */
  onEdit: (kind: EditableKind, doc: Doc | undefined, existingIds: string[]) => void;
  onImport?: (kind: DocKind) => void;
  refresh: unknown;
}

function StatusBadge({ status }: { status: LessonStatus }) {
  return <span className={`shrink-0 rounded px-1.5 py-0.5 text-xs font-medium ${STATUS_STYLE[status]}`}>{STATUS_LABEL[status]}</span>;
}

/** Status of the open lesson, saved in the workspace; practical validation links a lab report. */
function LessonProgress({ lesson, progress, onChange, refresh }: { lesson: string; progress: Progress; onChange: (p: Progress) => void; refresh: unknown }) {
  const status = statusOf(progress, lesson);
  const [choice, setChoice] = useState<LessonStatus>(status);
  const [evidence, setEvidence] = useState(progress[lesson]?.evidence ?? "");
  const [error, setError] = useState<string | null>(null);
  const reports = [...useDocs("validation_report", refresh, byTitle), ...useDocs("backup_report", refresh, byTitle)];
  useEffect(() => { setChoice(status); setEvidence(progress[lesson]?.evidence ?? ""); setError(null); }, [lesson, status]);
  const save = (next: LessonStatus, report: string) => {
    setChoice(next);
    if (next === "practically_validated" && !report) return; // waits for a report to be chosen
    api.progressSet(lesson, next, next === "practically_validated" ? report : undefined).then((p) => { setError(null); onChange(p); }, (e) => setError(errorText(e)));
  };
  return (
    <section aria-label="Avanzamento della lezione" className="mx-10 mt-6 flex flex-wrap items-center gap-3 rounded-lg border border-stone-200 bg-white px-4 py-3 text-sm">
      <StatusBadge status={status} />
      <label className="flex items-center gap-2">Stato
        <select className="rounded border border-stone-300 px-2 py-1" value={choice} onChange={(e) => save(e.target.value as LessonStatus, evidence)}>
          {(Object.keys(STATUS_LABEL) as LessonStatus[]).map((s) => <option key={s} value={s} disabled={s === "needs_review"}>{STATUS_LABEL[s]}</option>)}
        </select>
      </label>
      {choice === "practically_validated" && (
        <label className="flex items-center gap-2">Report di laboratorio
          <select className="rounded border border-stone-300 px-2 py-1" value={evidence} onChange={(e) => { setEvidence(e.target.value); save("practically_validated", e.target.value); }}>
            <option value="">Scegli un report…</option>
            {reports.map((r) => <option key={r.id} value={r.id}>{r.title} ({r.id})</option>)}
          </select>
        </label>
      )}
      {choice === "practically_validated" && !reports.length && <span className="text-stone-500">Nessun report nel workspace: esegui uno scenario in Validation Lab o un test di restore.</span>}
      {status === "needs_review" && <span className="text-amber-900">Il report che la validava non esiste più.</span>}
      {error && <span role="alert" className="text-red-800">{error}</span>}
      <span className="text-xs text-stone-500">Salvato nel workspace ({"learning/progress.json"}), non nei contenuti integrati.</span>
    </section>
  );
}

export function Academy({ selected, onSelect, onOpen, refresh }: AreaProps) {
  const tracks = useDocs("track", refresh, byOrder);
  const lessons = useDocs("lesson", refresh, byOrder);
  const [progress, setProgress] = useState<Progress>({});
  useEffect(() => { api.progressGet().then(setProgress, () => setProgress({})); }, [refresh]);
  const selectedLesson = lessons.find((l) => l.id === selected);
  const trackId = selectedLesson ? String(selectedLesson.meta.track) : selected ?? tracks[0]?.id;
  const track = tracks.find((t) => t.id === trackId);
  const trackLessons = lessons.filter((l) => l.meta.track === trackId);
  const [lessonFilter, setLessonFilter] = useState({ skillLevel: "", diataxis: "" });
  const visibleLessons = filterLessons(trackLessons, lessonFilter);
  const selectedMeta = selectedLesson ? lessonMeta(selectedLesson.meta) : null;

  if (tracks.length === 0) return <Empty>Nessun percorso disponibile.</Empty>;
  return (
    <div className="flex h-full">
      <aside className="w-64 shrink-0 overflow-y-auto border-r border-stone-200 bg-white py-2">
        {tracks.map((t) => (
          <ListButton key={t.id} active={t.id === trackId} onClick={() => onSelect(t.id)}>
            <span className="mr-2 font-mono text-xs text-stone-400">{String(order(t)).padStart(2, "0")}</span>
            {t.title}
            {(() => {
              const sum = summarize(progress, lessons.filter((l) => l.meta.track === t.id).map((l) => l.id));
              return sum.done > 0 && <span className="ml-1 text-xs text-stone-500" aria-label={`${sum.done} lezioni su ${sum.total} completate`}>· {sum.done}/{sum.total}</span>;
            })()}
          </ListButton>
        ))}
      </aside>
      <main className="flex-1 overflow-y-auto">
        {selectedLesson ? (
          <>
            <LessonProgress lesson={selectedLesson.id} progress={progress} onChange={setProgress} refresh={refresh} />
            <DocView id={selectedLesson.id} onOpen={onOpen} refresh={refresh}>
              {selectedMeta && <LessonSheet meta={selectedMeta} lessons={lessons} progress={progress} onSelect={onSelect} />}
            </DocView>
            {selectedMeta && <LessonQuiz lesson={selectedLesson.id} quiz={selectedMeta.quiz} />}
          </>
        ) : track ? (
          <div className="px-10 py-8">
            <div className="font-mono text-xs text-stone-500">PERCORSO {String(order(track)).padStart(2, "0")}</div>
            <h1 className="mt-1 text-2xl font-semibold">{track.title}</h1>
            <p className="mt-2 max-w-2xl text-stone-600">{String(track.meta.summary ?? "")}</p>
            {(() => {
              const sum = summarize(progress, trackLessons.map((l) => l.id));
              return sum.total > 0 && (
                <div className="mt-4 max-w-2xl" aria-label="Avanzamento del percorso">
                  <div className="flex justify-between text-sm"><span>{sum.done} di {sum.total} lezioni completate{sum.validated ? `, ${sum.validated} validate in pratica` : ""}{sum.review ? `, ${sum.review} da rivedere` : ""}</span><span>{Math.round((sum.done / sum.total) * 100)}%</span></div>
                  <div className="mt-1 h-2 rounded bg-stone-200" role="progressbar" aria-valuemin={0} aria-valuemax={sum.total} aria-valuenow={sum.done} aria-label="Lezioni completate">
                    <div className="h-2 rounded bg-teal-700" style={{ width: `${(sum.done / sum.total) * 100}%` }} />
                  </div>
                </div>
              );
            })()}
            <h2 className="mt-8 font-semibold">Lezioni</h2>
            {trackLessons.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-3 text-sm" role="group" aria-label="Filtra le lezioni">
                <label className="flex items-center gap-2">Livello
                  <select className="rounded border border-stone-300 px-2 py-1" value={lessonFilter.skillLevel} onChange={(e) => setLessonFilter({ ...lessonFilter, skillLevel: e.target.value })}>
                    <option value="">Tutti</option>
                    {Object.entries(SKILL_LEVEL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </label>
                <label className="flex items-center gap-2">Tipo di contenuto
                  <select className="rounded border border-stone-300 px-2 py-1" value={lessonFilter.diataxis} onChange={(e) => setLessonFilter({ ...lessonFilter, diataxis: e.target.value })}>
                    <option value="">Tutti</option>
                    {Object.entries(DIATAXIS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </label>
              </div>
            )}
            {trackLessons.length === 0 ? (
              <p className="mt-2 text-sm text-stone-500">Nessuna lezione ancora per questo percorso.</p>
            ) : visibleLessons.length === 0 ? (
              <p className="mt-3 text-sm text-stone-500">Nessuna lezione del percorso corrisponde ai filtri.</p>
            ) : (
              <ol className="mt-3 max-w-2xl divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white">
                {visibleLessons.map((l) => (
                  <li key={l.id}>
                    <button onClick={() => onSelect(l.id)} className="flex w-full justify-between px-4 py-3 text-left hover:bg-stone-50">
                      <span>{l.title}</span>
                      <span className="flex items-center gap-2">{typeof l.meta.skill_level === "string" && <span className="text-xs text-stone-600">{l.meta.skill_level}</span>}{typeof l.meta.diataxis === "string" && <span className="text-xs text-stone-500">{DIATAXIS_LABEL[l.meta.diataxis] ?? l.meta.diataxis}</span>}<span className="text-xs text-stone-500">{String(l.meta.level ?? "")}</span>{statusOf(progress, l.id) !== "not_started" && <StatusBadge status={statusOf(progress, l.id)} />}</span>
                    </button>
                  </li>
                ))}
              </ol>
            )}
          </div>
        ) : null}
      </main>
    </div>
  );
}

export function Glossary({ selected, onSelect, onOpen, onEdit, onImport, refresh }: AreaProps) {
  const terms = useDocs("term", refresh, byTitle);
  const current = selected ?? terms[0]?.id;
  const ids = terms.map((t) => t.id);
  return (
    <div className="flex h-full">
      <aside className="w-64 shrink-0 overflow-y-auto border-r border-stone-200 bg-white py-2">
        <div className="flex gap-1.5 px-3 pb-2">
          <button onClick={() => onEdit("term", undefined, ids)} className="flex-1 rounded border border-stone-300 px-3 py-1 text-sm hover:border-teal-600">
            + Nuovo termine
          </button>
          {onImport && <button onClick={() => onImport("term")} className="rounded border border-stone-300 px-2.5 py-1 text-sm hover:border-teal-600">Importa…</button>}
        </div>
        {terms.length === 0 && <p className="px-4 text-sm text-stone-500">Nessun termine nel glossario.</p>}
        {terms.map((t) => (
          <ListButton key={t.id} active={t.id === current} onClick={() => onSelect(t.id)}>{t.title}</ListButton>
        ))}
      </aside>
      <main className="flex-1 overflow-y-auto">{current && <DocView id={current} onOpen={onOpen} refresh={refresh} onEdit={(d) => onEdit("term", d, ids)} />}</main>
    </div>
  );
}

interface RunbookProps extends AreaProps {
  onStatus: (s: Status) => void;
  onCommands: (techs: string[]) => void;
}

export function Runbook({ selected, onSelect, onOpen, onEdit, onImport, refresh, onStatus, onCommands }: RunbookProps) {
  const procs = useDocs("procedure", refresh);
  const [library, setLibrary] = useState<Summary[]>([]);
  const [source, setSource] = useState<"workspace" | "library">("workspace");
  const [filter, setFilter] = useState(EMPTY_FILTER);
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { api.libraryList().then(setLibrary, () => setLibrary([])); }, []);
  // A library runbook opened from elsewhere (search, links) shows the library.
  useEffect(() => {
    if (selected && !procs.some((p) => p.id === selected) && library.some((p) => p.id === selected)) setSource("library");
  }, [selected, procs, library]);
  const list = source === "library" ? library : procs;
  const ids = procs.map((p) => p.id);
  const visible = useMemo(() => filterProcedures(list, filter), [list, filter]);
  const set = (k: keyof typeof filter) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setFilter({ ...filter, [k]: e.target.value });
  const switchTo = (s: typeof source) => { setSource(s); setFilter(EMPTY_FILTER); setNotice(null); };
  const select = "rounded border border-stone-300 bg-white px-2 py-1 text-sm";
  const isLibraryDoc = source === "library" && selected !== null && library.some((p) => p.id === selected);
  const adoptions = (id: string) => procs.filter((p) => typeof p.meta.derived_from === "string" && p.meta.derived_from.startsWith(`${id}@`));

  const adopt = async (id: string) => {
    try {
      const [newId, s] = await api.libraryAdopt(id, localToday());
      onStatus(s);
      setSource("workspace");
      setFilter(EMPTY_FILTER);
      onSelect(newId);
      setNotice({ ok: true, text: `Copiato nel workspace come ${newId}, in bozza: adattalo all'infrastruttura del progetto.` });
    } catch (e) {
      setNotice({ ok: false, text: errorText(e) });
    }
  };

  return (
    <div className="flex h-full">
      <aside className="flex w-96 shrink-0 flex-col border-r border-stone-200 bg-white">
        <div className="flex border-b border-stone-200 text-sm" role="group" aria-label="Origine dei runbook">
          {(["workspace", "library"] as const).map((s) => (
            <button key={s} aria-pressed={source === s} onClick={() => switchTo(s)}
              className={`flex-1 px-3 py-2 ${source === s ? "border-b-2 border-teal-700 font-medium text-teal-900" : "text-stone-600 hover:bg-stone-50"}`}>
              {s === "workspace" ? `Workspace (${procs.length})` : `Libreria universale (${library.length})`}
            </button>
          ))}
        </div>
        <div className="space-y-2 border-b border-stone-200 p-3">
          <input placeholder="Filtra per id o titolo" value={filter.text} onChange={set("text")} className="w-full rounded border border-stone-300 px-2 py-1 text-sm" />
          <div className="flex gap-2">
            <select value={filter.domain} onChange={set("domain")} className={select} aria-label="Dominio">
              <option value="">Tutti i domini</option>
              {domains(list).map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
            <select value={filter.risk} onChange={set("risk")} className={select} aria-label="Rischio">
              <option value="">Ogni rischio</option>
              {RISKS.map((r) => <option key={r} value={r}>{RISK_LABEL[r]}</option>)}
            </select>
          </div>
          <div className="flex gap-2">
            <select value={filter.validation} onChange={set("validation")} className={`${select} min-w-0 flex-1`} aria-label="Validazione">
              <option value="">Ogni stato di validazione</option>
              {VALIDATIONS.map((v) => <option key={v} value={v}>{VALIDATION_LABEL[v]}</option>)}
            </select>
            <select value={filter.environment} onChange={set("environment")} className={select} aria-label="Ambiente">
              <option value="">Ogni ambiente</option>
              {ENVIRONMENTS.map((e) => <option key={e} value={e}>{e}</option>)}
            </select>
          </div>
          {source === "workspace" && (
            <div className="flex gap-2">
              <select value={filter.type} onChange={set("type")} className={`${select} min-w-0 flex-1`} aria-label="Tipologia">
                <option value="">Ogni tipologia</option>
                {RUNBOOK_TYPES.filter((t) => t !== "universal").map((t) => <option key={t} value={t}>{RUNBOOK_TYPE_LABEL[t]}</option>)}
              </select>
              <select value={filter.approval} onChange={set("approval")} className={`${select} min-w-0 flex-1`} aria-label="Approvazione">
                <option value="">Ogni approvazione</option>
                {APPROVALS.map((a) => <option key={a} value={a}>{APPROVAL_LABEL[a]}</option>)}
              </select>
            </div>
          )}
        </div>
        <div className="flex items-center justify-between px-4 py-2 text-xs text-stone-500">
          <span>{visible.length} di {list.length} procedure</span>
          <span className="flex gap-3">
            {onImport && <button onClick={() => onImport("procedure")} className="text-teal-700 hover:underline">Importa…</button>}
            <button onClick={() => setExporting(true)} disabled={visible.length === 0} className="text-teal-700 hover:underline disabled:opacity-40">Esporta…</button>
            {source === "workspace" && <button onClick={() => onEdit("procedure", undefined, ids)} className="text-teal-700 hover:underline">+ Nuova</button>}
          </span>
        </div>
        <ul className="flex-1 overflow-y-auto">
          {visible.map((p) => (
            <li key={p.id}>
              <ListButton active={p.id === selected} onClick={() => { setNotice(null); onSelect(p.id); }}>
                <div className="font-mono text-xs text-stone-500">{p.id}</div>
                <div className="mt-0.5">{p.title}</div>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <RiskBadge risk={p.meta.risk} />
                  <ValidationBadge validation={p.meta.validation} />
                  {source === "workspace" && runbookType(p.meta) !== "project" && <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-xs text-indigo-800">{RUNBOOK_TYPE_LABEL[runbookType(p.meta)]}</span>}
                  {p.meta.decision_tree != null && <span className="rounded bg-teal-50 px-1.5 py-0.5 text-xs text-teal-800">Albero decisionale</span>}
                </div>
              </ListButton>
            </li>
          ))}
        </ul>
      </aside>
      <main className="flex-1 overflow-y-auto">
        {notice && (
          <div role="status" className={`flex items-start justify-between gap-4 px-10 py-3 text-sm ${notice.ok ? "bg-emerald-50 text-emerald-900" : "bg-red-50 text-red-800"}`}>
            <span>{notice.text}</span>
            <button onClick={() => setNotice(null)} aria-label="Chiudi avviso">✕</button>
          </div>
        )}
        {selected ? (
          <DocView id={selected} onOpen={onOpen} refresh={refresh} onCommands={onCommands} onEdit={(d) => onEdit("procedure", d, ids)}>
            {isLibraryDoc && (
              <div className="mt-6 flex max-w-3xl flex-wrap items-center gap-3 rounded-lg border border-indigo-200 bg-indigo-50 p-4 text-sm text-indigo-900">
                <span className="flex-1">
                  Runbook della libreria universale, in sola lettura e disponibile offline. Per adattarlo al progetto, copialo nel workspace: gli aggiornamenti della libreria non toccano la copia.
                  {adoptions(selected).length > 0 && <> Già copiato come {adoptions(selected).map((p) => p.id).join(", ")}.</>}
                </span>
                <button onClick={() => adopt(selected)} className="rounded bg-teal-700 px-3 py-1.5 font-medium text-white">Copia nel workspace</button>
              </div>
            )}
          </DocView>
        ) : <Empty>Seleziona una procedura.</Empty>}
      </main>
      {exporting && <ExportDialog ids={visible.map((p) => p.id)} selection={`${source === "library" ? "Libreria universale" : "Workspace"} · ${describeFilter(filter)}`} onClose={() => setExporting(false)} />}
    </div>
  );
}

export function Issues({ issues }: { issues: Issue[] }) {
  return (
    <div className="max-w-4xl px-10 py-8">
      <h1 className="text-2xl font-semibold">File non validi</h1>
      <p className="mt-1 text-sm text-stone-600">Esclusi dall'indice. Correggi il file e riapri il workspace.</p>
      <ul className="mt-6 space-y-3">
        {issues.map((i) => (
          <li key={i.path} className="rounded-lg border border-amber-200 bg-amber-50 p-4">
            <div className="font-mono text-sm">{i.path}</div>
            <ul className="mt-1 list-disc pl-5 text-sm text-amber-900">
              {i.errors.map((e) => <li key={e}>{e}</li>)}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  );
}
