import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { domains, EMPTY_FILTER, filterProcedures, RISK_LABEL, RISKS, VALIDATION_LABEL, VALIDATIONS } from "../lib/runbook";
import type { DocKind, Issue, Summary } from "../types";
import { DocView, RiskBadge, ValidationBadge } from "./DocView";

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
  refresh: unknown;
}

export function Academy({ selected, onSelect, onOpen, refresh }: AreaProps) {
  const tracks = useDocs("track", refresh, byOrder);
  const lessons = useDocs("lesson", refresh, byOrder);
  const selectedLesson = lessons.find((l) => l.id === selected);
  const trackId = selectedLesson ? String(selectedLesson.meta.track) : selected ?? tracks[0]?.id;
  const track = tracks.find((t) => t.id === trackId);
  const trackLessons = lessons.filter((l) => l.meta.track === trackId);

  if (tracks.length === 0) return <Empty>Nessun percorso nel workspace.</Empty>;
  return (
    <div className="flex h-full">
      <aside className="w-64 shrink-0 overflow-y-auto border-r border-stone-200 bg-white py-2">
        {tracks.map((t) => (
          <ListButton key={t.id} active={t.id === trackId} onClick={() => onSelect(t.id)}>
            <span className="mr-2 font-mono text-xs text-stone-400">{String(order(t)).padStart(2, "0")}</span>
            {t.title}
          </ListButton>
        ))}
      </aside>
      <main className="flex-1 overflow-y-auto">
        {selectedLesson ? (
          <DocView id={selectedLesson.id} onOpen={onOpen} />
        ) : track ? (
          <div className="px-10 py-8">
            <div className="font-mono text-xs text-stone-500">PERCORSO {String(order(track)).padStart(2, "0")}</div>
            <h1 className="mt-1 text-2xl font-semibold">{track.title}</h1>
            <p className="mt-2 max-w-2xl text-stone-600">{String(track.meta.summary ?? "")}</p>
            <h2 className="mt-8 font-semibold">Lezioni</h2>
            {trackLessons.length === 0 ? (
              <p className="mt-2 text-sm text-stone-500">Nessuna lezione ancora per questo percorso.</p>
            ) : (
              <ol className="mt-3 max-w-2xl divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white">
                {trackLessons.map((l) => (
                  <li key={l.id}>
                    <button onClick={() => onSelect(l.id)} className="flex w-full justify-between px-4 py-3 text-left hover:bg-stone-50">
                      <span>{l.title}</span>
                      <span className="text-xs text-stone-500">{String(l.meta.level ?? "")}</span>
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

export function Glossary({ selected, onSelect, onOpen, refresh }: AreaProps) {
  const terms = useDocs("term", refresh, byTitle);
  const current = selected ?? terms[0]?.id;
  if (terms.length === 0) return <Empty>Nessun termine nel glossario.</Empty>;
  return (
    <div className="flex h-full">
      <aside className="w-64 shrink-0 overflow-y-auto border-r border-stone-200 bg-white py-2">
        {terms.map((t) => (
          <ListButton key={t.id} active={t.id === current} onClick={() => onSelect(t.id)}>{t.title}</ListButton>
        ))}
      </aside>
      <main className="flex-1 overflow-y-auto">{current && <DocView id={current} onOpen={onOpen} />}</main>
    </div>
  );
}

export function Runbook({ selected, onSelect, onOpen, refresh }: AreaProps) {
  const procs = useDocs("procedure", refresh);
  const [filter, setFilter] = useState(EMPTY_FILTER);
  const visible = useMemo(() => filterProcedures(procs, filter), [procs, filter]);
  const set = (k: keyof typeof filter) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setFilter({ ...filter, [k]: e.target.value });
  const select = "rounded border border-stone-300 bg-white px-2 py-1 text-sm";

  return (
    <div className="flex h-full">
      <aside className="flex w-96 shrink-0 flex-col border-r border-stone-200 bg-white">
        <div className="space-y-2 border-b border-stone-200 p-3">
          <input placeholder="Filtra per id o titolo" value={filter.text} onChange={set("text")} className="w-full rounded border border-stone-300 px-2 py-1 text-sm" />
          <div className="flex gap-2">
            <select value={filter.domain} onChange={set("domain")} className={select} aria-label="Dominio">
              <option value="">Tutti i domini</option>
              {domains(procs).map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
            <select value={filter.risk} onChange={set("risk")} className={select} aria-label="Rischio">
              <option value="">Ogni rischio</option>
              {RISKS.map((r) => <option key={r} value={r}>{RISK_LABEL[r]}</option>)}
            </select>
          </div>
          <select value={filter.validation} onChange={set("validation")} className={`${select} w-full`} aria-label="Validazione">
            <option value="">Ogni stato di validazione</option>
            {VALIDATIONS.map((v) => <option key={v} value={v}>{VALIDATION_LABEL[v]}</option>)}
          </select>
        </div>
        <div className="px-4 py-2 text-xs text-stone-500">{visible.length} di {procs.length} procedure</div>
        <ul className="flex-1 overflow-y-auto">
          {visible.map((p) => (
            <li key={p.id}>
              <ListButton active={p.id === selected} onClick={() => onSelect(p.id)}>
                <div className="font-mono text-xs text-stone-500">{p.id}</div>
                <div className="mt-0.5">{p.title}</div>
                <div className="mt-1 flex gap-1.5">
                  <RiskBadge risk={p.meta.risk} />
                  <ValidationBadge validation={p.meta.validation} />
                </div>
              </ListButton>
            </li>
          ))}
        </ul>
      </aside>
      <main className="flex-1 overflow-y-auto">
        {selected ? <DocView id={selected} onOpen={onOpen} /> : <Empty>Seleziona una procedura.</Empty>}
      </main>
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
