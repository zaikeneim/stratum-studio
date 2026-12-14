import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { snippetParts } from "../lib/snippet";
import type { Hit } from "../types";

const KIND_LABEL: Record<string, string> = { track: "Percorso", lesson: "Lezione", term: "Glossario", procedure: "Procedura", asset: "Asset", risk: "Rischio", architecture: "Architettura", adr: "ADR", backlog_item: "Backlog", raci: "RACI", onboarding: "Onboarding" };

export function SearchPalette({ onPick, onClose }: { onPick: (h: Hit) => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => input.current?.focus(), []);

  useEffect(() => {
    let stale = false;
    const t = setTimeout(() => {
      api.search(query, 20).then((h) => {
        if (!stale) {
          setHits(h);
          setActive(0);
        }
      }, () => setHits([]));
    }, 120);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [query]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") onClose();
    else if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, hits.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === "Enter" && hits[active]) onPick(hits[active]);
  };

  return (
    <div className="fixed inset-0 z-10 flex items-start justify-center bg-stone-900/40 pt-24" onMouseDown={onClose}>
      <div className="w-[640px] overflow-hidden rounded-lg bg-white shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <input
          ref={input}
          aria-label="Ricerca globale"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKey}
          placeholder="Cerca in tutti i documenti del workspace…"
          className="w-full border-b border-stone-200 px-4 py-3 outline-none"
          role="combobox"
          aria-expanded={hits.length > 0}
          aria-controls="search-results"
        />
        <ul id="search-results" role="listbox" className="max-h-[420px] overflow-y-auto">
          {hits.map((h, i) => (
            <li key={h.id} role="option" aria-selected={i === active}>
              <button
                onMouseEnter={() => setActive(i)}
                onClick={() => onPick(h)}
                className={`block w-full px-4 py-2.5 text-left ${i === active ? "bg-teal-50" : ""}`}
              >
                <div className="flex items-baseline justify-between gap-4">
                  <span className="font-medium">{h.title}</span>
                  <span className="shrink-0 text-xs text-stone-500">{KIND_LABEL[h.kind] ?? h.kind}</span>
                </div>
                <div className="mt-0.5 truncate text-sm text-stone-600">
                  {snippetParts(h.snippet).map((p, j) =>
                    p.match ? <mark key={j} className="bg-amber-100 text-inherit">{p.text}</mark> : <span key={j}>{p.text}</span>,
                  )}
                </div>
              </button>
            </li>
          ))}
          {query.trim() && hits.length === 0 && <li className="px-4 py-3 text-sm text-stone-500">Nessun risultato.</li>}
        </ul>
      </div>
    </div>
  );
}
