// Command Palette (Stratum 3.0 §5.5): actions ranked by a small fuzzy match.
// Documents are searched by the index (FTS5 with synonyms); actions and recent items are matched here.

export interface PaletteAction {
  id: string;
  label: string;
  /** Shown on the right: what kind of action it is. */
  group: string;
  /** Extra words that should find the action (synonyms, English names, acronyms). */
  keywords?: string[];
  run: () => void;
}

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * Scores `text` against `query`: 0 when not every query character appears in order.
 * Contiguous runs, word starts and an early first match score higher, so "arch st" and
 * "archst" both find "Architecture Studio", and "Vai a Architecture" beats "Backup & DR".
 */
export function fuzzyScore(query: string, text: string): number {
  const q = fold(query).replace(/\s+/g, "");
  const t = fold(text);
  if (!q) return 1;
  let score = 0;
  let ti = 0;
  let run = 0;
  let first = -1;
  for (const ch of q) {
    const at = t.indexOf(ch, ti);
    if (at < 0) return 0;
    if (first < 0) first = at;
    run = at === ti ? run + 1 : 1;
    const wordStart = at === 0 || /[\s\-_/(·:]/.test(t[at - 1]);
    score += 1 + run * 2 + (wordStart ? 6 : 0);
    ti = at + 1;
  }
  return score + Math.max(0, 10 - first) + (t.startsWith(fold(query).trim()) ? 20 : 0);
}

/** Actions that match the query, best first; ties keep the given order. Empty query keeps all. */
export function rankActions<T extends Pick<PaletteAction, "label" | "keywords">>(actions: T[], query: string): T[] {
  if (!query.trim()) return actions;
  return actions
    .map((a, i) => ({ a, i, s: Math.max(fuzzyScore(query, a.label), ...(a.keywords ?? []).map((k) => fuzzyScore(query, k) * 0.9)) }))
    .filter((x) => x.s > 0)
    .sort((x, y) => y.s - x.s || x.i - y.i)
    .map((x) => x.a);
}
