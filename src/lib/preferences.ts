// Persisted UI preferences for navigation customization, text scale, compact mode and resizable panels.

export type TextSize = "sm" | "md" | "lg";

export const TEXT_SIZE_LABEL: Record<TextSize, string> = {
  sm: "Piccolo",
  md: "Normale",
  lg: "Grande",
};

export interface RecentNavItem {
  area: string;
  id?: string;
  label: string;
  at: number;
}

export interface UiPreferences {
  textSize: TextSize;
  compact: boolean;
  pinnedAreas: string[];
  hiddenAreas: string[];
  recentItems: RecentNavItem[];
  paneWidths: Record<string, number>;
}

const PREFS_KEY = "stratum-ui-prefs";
const MAX_RECENT = 6;

export const DEFAULT_PREFS: UiPreferences = {
  textSize: "md",
  compact: false,
  pinnedAreas: [],
  hiddenAreas: [],
  recentItems: [],
  paneWidths: {},
};

function readRaw(): Partial<UiPreferences> {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function loadPreferences(): UiPreferences {
  const raw = readRaw();
  const textSize: TextSize = raw.textSize === "sm" || raw.textSize === "lg" ? raw.textSize : "md";
  const compact = raw.compact === true;
  const pinnedAreas = Array.isArray(raw.pinnedAreas) ? raw.pinnedAreas.filter((x): x is string => typeof x === "string") : [];
  const hiddenAreas = Array.isArray(raw.hiddenAreas) ? raw.hiddenAreas.filter((x): x is string => typeof x === "string") : [];
  const recentItems = Array.isArray(raw.recentItems)
    ? raw.recentItems.filter((x): x is RecentNavItem => !!x && typeof x === "object" && typeof x.area === "string" && typeof x.label === "string" && typeof x.at === "number").slice(0, MAX_RECENT)
    : [];
  const paneWidths: Record<string, number> = {};
  if (raw.paneWidths && typeof raw.paneWidths === "object") {
    for (const [k, v] of Object.entries(raw.paneWidths)) {
      if (typeof v === "number" && Number.isFinite(v) && v >= 160 && v <= 640) paneWidths[k] = Math.round(v);
    }
  }
  return { textSize, compact, pinnedAreas, hiddenAreas, recentItems, paneWidths };
}

export function savePreferences(prefs: UiPreferences): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // storage unavailable
  }
}

export function applyPreferences(prefs: Pick<UiPreferences, "textSize" | "compact">): void {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.textSize = prefs.textSize;
  document.documentElement.classList.toggle("st-compact", prefs.compact);
}

export function toggleInList(list: string[], id: string): string[] {
  return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
}

export function pushRecent(list: RecentNavItem[], item: Omit<RecentNavItem, "at">, now = Date.now()): RecentNavItem[] {
  const key = `${item.area}:${item.id ?? ""}`;
  const deduped = list.filter((x) => `${x.area}:${x.id ?? ""}` !== key);
  return [{ ...item, at: now }, ...deduped].slice(0, MAX_RECENT);
}

export function clampPaneWidth(width: number, min = 180, max = 520): number {
  return Math.round(Math.min(max, Math.max(min, width)));
}
