import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { rankActions, type PaletteAction } from "../lib/palette";
import { snippetParts } from "../lib/snippet";
import type { Hit } from "../types";

const KIND_LABEL: Record<string, string> = { track: "Percorso", lesson: "Lezione", term: "Glossario", procedure: "Procedura", asset: "Asset", risk: "Rischio", architecture: "Architettura", adr: "ADR", backlog_item: "Backlog", raci: "RACI", onboarding: "Onboarding" };
/** "Azioni" or a document kind; null shows everything. */
type Filter = "actions" | string | null;
type Row = { type: "action"; action: PaletteAction } | { type: "doc"; hit: Hit };

/**
 * Command Palette (Ctrl+K, Stratum 3.0 §5.5): actions and recent items matched fuzzily here,
 * workspace documents found by the index (full text, prefixes, acronyms and synonyms).
 */
export function SearchPalette({ actions, recent, onPick, onClose }: { actions: PaletteAction[]; recent: PaletteAction[]; onPick: (h: Hit) => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [filter, setFilter] = useState<Filter>(null);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => input.current?.focus(), []);

  useEffect(() => {
    let stale = false;
    const t = setTimeout(() => {
      api.search(query, 50).then((h) => { if (!stale) setHits(h); }, () => setHits([]));
    }, 120);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [query]);

  const typed = query.trim().length > 0;
  const shownActions = filter && filter !== "actions" ? [] : typed ? rankActions(actions, query).slice(0, 8) : recent;
  const shownHits = filter === "actions" ? [] : hits.filter((h) => !filter || h.kind === filter).slice(0, 20);
  const rows: Row[] = [...shownActions.map((action) => ({ type: "action" as const, action })), ...shownHits.map((hit) => ({ type: "doc" as const, hit }))];
  const kinds = [...new Set(hits.map((h) => h.kind))];
  useEffect(() => setActive(0), [query, filter]);

  const run = (row: Row) => {
    if (row.type === "doc") onPick(row.hit);
    else { onClose(); row.action.run(); }
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") onClose();
    else if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, rows.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === "Enter" && rows[active]) run(rows[active]);
  };
  const chip = (value: Filter, label: string) => (
    <button key={value ?? "all"} type="button" aria-pressed={filter === value} onClick={() => { setFilter(value); input.current?.focus(); }}
      className={`rounded-full border px-2.5 py-0.5 text-xs ${filter === value ? "border-teal-700 bg-teal-700 text-white" : "border-stone-300 text-stone-600 hover:border-teal-600"}`}>{label}</button>
  );

  return (
    <div className="fixed inset-0 z-10 flex items-start justify-center bg-stone-900/40 pt-24" onMouseDown={onClose}>
      <div role="dialog" aria-label="Command Palette" className="w-[640px] overflow-hidden rounded-lg bg-white shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <input
          ref={input}
          aria-label="Ricerca globale"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKey}
          placeholder="Cerca documenti o azioni (k8s, pg, DR…)"
          className="w-full border-b border-stone-200 px-4 py-3 outline-none"
          role="combobox"
          aria-expanded={rows.length > 0}
          aria-controls="search-results"
          aria-activedescendant={rows[active] ? `palette-row-${active}` : undefined}
        />
        <div className="flex flex-wrap gap-1.5 border-b border-stone-100 px-4 py-2" role="group" aria-label="Filtra per tipo">
          {chip(null, "Tutto")}
          {chip("actions", "Azioni")}
          {kinds.map((k) => chip(k, KIND_LABEL[k] ?? k))}
        </div>
        <ul id="search-results" role="listbox" aria-label="Risultati" className="max-h-[420px] overflow-y-auto">
          {!typed && shownActions.length > 0 && <li role="presentation" className="px-4 pt-2 text-xs font-semibold uppercase text-stone-500">Recenti</li>}
          {rows.map((row, i) => (
            <li key={row.type === "doc" ? `doc:${row.hit.id}` : `action:${row.action.id}`} id={`palette-row-${i}`} role="option" aria-selected={i === active}>
              <button
                onMouseEnter={() => setActive(i)}
                onClick={() => run(row)}
                className={`block w-full px-4 py-2.5 text-left ${i === active ? "bg-teal-50" : ""}`}
              >
                {row.type === "action" ? (
                  <div className="flex items-baseline justify-between gap-4">
                    <span className="font-medium">{row.action.label}</span>
                    <span className="shrink-0 text-xs text-stone-500">{row.action.group}</span>
                  </div>
                ) : (
                  <>
                    <div className="flex items-baseline justify-between gap-4">
                      <span className="font-medium">{row.hit.title}</span>
                      <span className="shrink-0 text-xs text-stone-500">{KIND_LABEL[row.hit.kind] ?? row.hit.kind}</span>
                    </div>
                    <div className="mt-0.5 truncate text-sm text-stone-600">
                      {snippetParts(row.hit.snippet).map((p, j) =>
                        p.match ? <mark key={j} className="bg-amber-100 text-inherit">{p.text}</mark> : <span key={j}>{p.text}</span>,
                      )}
                    </div>
                  </>
                )}
              </button>
            </li>
          ))}
          {typed && rows.length === 0 && <li className="px-4 py-3 text-sm text-stone-500">Nessun risultato.</li>}
        </ul>
      </div>
    </div>
  );
}
