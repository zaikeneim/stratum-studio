import { useState } from "react";
import { Activity, ArrowRightLeft, BookA, BookOpen, ChevronDown, ChevronRight, ClipboardList, Clock, Container, DatabaseBackup, Eye, EyeOff, FileCode, FileOutput, FlaskConical, Gauge, GraduationCap, Landmark, Network, Package, Pin, PinOff, Radar, RotateCcw, Scale, Ship, SlidersHorizontal, SquareTerminal, Stethoscope, TriangleExclamationPoint, type LucideIcon } from "lucide-react";
import { DEFAULT_PREFS, TEXT_SIZE_LABEL, toggleInList, type TextSize, type UiPreferences } from "../lib/preferences";
import { nextTheme, THEME_LABEL, type ThemeMode } from "../lib/theme";
import type { Status } from "../types";

export type Area = "packs" | "academy" | "glossary" | "runbook" | "inventory" | "risks" | "architecture" | "decisions" | "infrastructure" | "docker" | "helm" | "governance" | "lab" | "discovery" | "quality" | "commands" | "backup" | "migration" | "observability" | "export" | "doctor" | "issues";

/** Navigation by domain (Stratum 3.0 §5.1). Only sections that exist are listed: no empty groups. */
export const GROUPS: { id: string; label: string; areas: { id: Area; icon: LucideIcon; label: string }[] }[] = [
  { id: "knowledge", label: "Knowledge Center", areas: [
    { id: "packs", icon: Package, label: "Technology Catalog" },
    { id: "academy", icon: GraduationCap, label: "Academy" },
    { id: "glossary", icon: BookA, label: "Glossario" },
  ] },
  { id: "design", label: "Design & Architecture", areas: [
    { id: "inventory", icon: ClipboardList, label: "Asset Inventory" },
    { id: "architecture", icon: Network, label: "Architecture Studio" },
    { id: "migration", icon: ArrowRightLeft, label: "Migration Studio" },
    { id: "decisions", icon: Scale, label: "Decisioni (ADR)" },
  ] },
  { id: "build", label: "Build & Delivery", areas: [
    { id: "infrastructure", icon: FileCode, label: "Infrastructure Studio" },
    { id: "docker", icon: Container, label: "Docker Image Studio" },
    { id: "helm", icon: Ship, label: "Helm Studio" },
    { id: "quality", icon: Gauge, label: "Quality & Reliability" },
  ] },
  { id: "operations", label: "Operations & Reliability", areas: [
    { id: "commands", icon: SquareTerminal, label: "Command Studio" },
    { id: "observability", icon: Activity, label: "Observability Studio" },
    { id: "backup", icon: DatabaseBackup, label: "Backup & DR" },
    { id: "runbook", icon: BookOpen, label: "Runbook Studio" },
  ] },
  { id: "validation", label: "Validation & Discovery", areas: [
    { id: "lab", icon: FlaskConical, label: "Engineering Lab" },
    { id: "discovery", icon: Radar, label: "Live Discovery" },
    { id: "doctor", icon: Stethoscope, label: "Environment Doctor" },
  ] },
  { id: "governance", label: "Governance & Documentation", areas: [
    { id: "governance", icon: Landmark, label: "Product Governance" },
    { id: "risks", icon: TriangleExclamationPoint, label: "Registro rischi" },
    { id: "export", icon: FileOutput, label: "Export Builder" },
  ] },
];

export const ALL_AREAS = GROUPS.flatMap((g) => g.areas.map((a) => ({ ...a, groupId: g.id, groupLabel: g.label })));

export function areaInfo(id: Area): { label: string; groupLabel: string } {
  if (id === "issues") return { label: "File non validi", groupLabel: "Workspace" };
  const found = ALL_AREAS.find((a) => a.id === id);
  return found ? { label: found.label, groupLabel: found.groupLabel } : { label: id, groupLabel: "Stratum" };
}

const COLLAPSED_KEY = "stratum-nav-collapsed";
function loadCollapsed(): string[] {
  try { const v = JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; }
}

interface Props {
  status: Status;
  area: Area;
  theme: ThemeMode;
  prefs: UiPreferences;
  width?: number;
  onTheme: (m: ThemeMode) => void;
  onPrefs: (next: UiPreferences) => void;
  onArea: (a: Area, id?: string | null) => void;
  onSearch: () => void;
  onImport: () => void;
  onBackup: () => void;
  onClose: () => void;
}

export function Sidebar({ status, area, theme, prefs, width = 240, onTheme, onPrefs, onArea, onSearch, onImport, onBackup, onClose }: Props) {
  const [collapsed, setCollapsed] = useState<string[]>(loadCollapsed);
  const [customizing, setCustomizing] = useState(false);
  const toggle = (id: string) => setCollapsed((c) => {
    const next = c.includes(id) ? c.filter((x) => x !== id) : [...c, id];
    try { localStorage.setItem(COLLAPSED_KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
    return next;
  });
  const item = (active: boolean) =>
    `w-full rounded px-3 py-1 text-left text-sm ${active ? "bg-stone-800 text-white" : "text-stone-300 hover:bg-stone-800/60"}`;

  const pinnedEntries = prefs.pinnedAreas
    .map((id) => ALL_AREAS.find((a) => a.id === id))
    .filter((a): a is NonNullable<typeof a> => !!a);

  return (
    <nav style={{ width }} className="flex shrink-0 flex-col bg-stone-900 text-stone-200" aria-label="Navigazione principale">
      <div className="px-4 pt-5 pb-4">
        <div className="text-sm font-semibold tracking-wide text-white">STRATUM STUDIO</div>
        <div className="mt-0.5 truncate text-xs text-stone-400" title={status.path}>
          {status.manifest.name} · {status.manifest.kind === "personal" ? "personale" : "aziendale"}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        <button onClick={onSearch} className="mb-3 flex w-full items-center justify-between rounded border border-stone-700 px-3 py-1.5 text-sm text-stone-400 hover:border-stone-500">
          Cerca <kbd className="text-xs">Ctrl K</kbd>
        </button>

        {pinnedEntries.length > 0 && (
          <div className="mb-2">
            <div className="flex items-center gap-1 px-3 py-1 text-[11px] font-semibold tracking-wider text-stone-400 uppercase">
              <Pin aria-hidden size={11} />Preferiti
            </div>
            <div role="group" aria-label="Sezioni preferite">
              {pinnedEntries.map((a) => (
                <button
                  key={`pin-${a.id}`}
                  aria-label={`Preferito: ${a.label}`}
                  onClick={() => onArea(a.id)}
                  className={item(area === a.id)}
                >
                  <span className="flex items-center gap-2"><a.icon aria-hidden size={15} className="shrink-0 opacity-80" />{a.label}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {GROUPS.map((g) => {
          const visibleAreas = g.areas.filter((a) => !prefs.hiddenAreas.includes(a.id) || a.id === area);
          if (!visibleAreas.length) return null;
          // The group holding the current section stays open, so the active item is never hidden.
          const open = !collapsed.includes(g.id) || visibleAreas.some((a) => a.id === area);
          return (
            <div key={g.id} className="mb-2">
              <button onClick={() => toggle(g.id)} aria-expanded={open} aria-controls={`nav-${g.id}`}
                className="flex w-full items-center justify-between rounded px-3 py-1 text-left text-[11px] font-semibold tracking-wider text-stone-400 uppercase hover:text-stone-200">
                {g.label}{open ? <ChevronDown aria-hidden size={14} /> : <ChevronRight aria-hidden size={14} />}
              </button>
              {open && <div id={`nav-${g.id}`} role="group" aria-label={g.label}>
                {visibleAreas.map((a) => (
                  <button key={a.id} onClick={() => onArea(a.id)} className={item(area === a.id)} aria-current={area === a.id ? "page" : undefined}>
                    <span className="flex items-center gap-2"><a.icon aria-hidden size={16} className="shrink-0 opacity-80" />{a.label}</span>
                  </button>
                ))}
              </div>}
            </div>
          );
        })}

        {prefs.recentItems.length > 0 && (
          <div className="mt-2 border-t border-stone-800 pt-2">
            <button onClick={() => toggle("recent")} aria-expanded={!collapsed.includes("recent")} aria-controls="nav-recent"
              className="flex w-full items-center justify-between rounded px-3 py-1 text-left text-[11px] font-semibold tracking-wider text-stone-400 uppercase hover:text-stone-200">
              <span className="flex items-center gap-1"><Clock aria-hidden size={11} />Recenti</span>
              {!collapsed.includes("recent") ? <ChevronDown aria-hidden size={14} /> : <ChevronRight aria-hidden size={14} />}
            </button>
            {!collapsed.includes("recent") && (
              <div id="nav-recent" role="group" aria-label="Elementi recenti">
                {prefs.recentItems.map((r) => (
                  <button
                    key={`${r.area}:${r.id ?? ""}`}
                    aria-label={`Recente: ${r.label}`}
                    onClick={() => onArea(r.area as Area, r.id ?? null)}
                    className="block w-full truncate rounded px-3 py-1 text-left text-xs text-stone-300 hover:bg-stone-800/60"
                    title={r.label}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {customizing && (
          <section aria-label="Personalizza interfaccia e navigazione" className="mt-2 space-y-2 rounded border border-stone-700 bg-stone-950/80 p-2.5 text-xs">
            <div className="flex items-center justify-between">
              <strong className="text-stone-200">Personalizza</strong>
              <button
                type="button"
                aria-label="Ripristina preferenze"
                onClick={() => onPrefs({ ...DEFAULT_PREFS, recentItems: prefs.recentItems, paneWidths: {} })}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-stone-300 hover:bg-stone-800"
              >
                <RotateCcw aria-hidden size={11} />Ripristina
              </button>
            </div>
            <div>
              <div className="mb-1 text-[11px] text-stone-400">Dimensione testo</div>
              <div className="flex gap-1" role="group" aria-label="Dimensione testo">
                {(["sm", "md", "lg"] as TextSize[]).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    aria-pressed={prefs.textSize === sz}
                    onClick={() => onPrefs({ ...prefs, textSize: sz })}
                    className={`flex-1 rounded border px-1.5 py-1 text-[11px] ${prefs.textSize === sz ? "border-teal-400 bg-stone-800 text-white" : "border-stone-700 text-stone-300 hover:border-stone-500"}`}
                  >
                    {TEXT_SIZE_LABEL[sz]}
                  </button>
                ))}
              </div>
            </div>
            <label className="flex cursor-pointer items-center justify-between rounded px-1 py-0.5 text-stone-200">
              <span>Modalità compatta</span>
              <input
                type="checkbox"
                checked={prefs.compact}
                onChange={(e) => onPrefs({ ...prefs, compact: e.target.checked })}
              />
            </label>
            <div className="max-h-44 space-y-1 overflow-y-auto border-t border-stone-800 pt-1.5">
              <div className="text-[11px] text-stone-400">Fissa o nascondi sezioni</div>
              {ALL_AREAS.map((a) => {
                const pinned = prefs.pinnedAreas.includes(a.id);
                const hidden = prefs.hiddenAreas.includes(a.id);
                return (
                  <div key={`cfg-${a.id}`} className="flex items-center justify-between gap-1 rounded px-1 py-0.5 hover:bg-stone-800/50">
                    <span className={`truncate ${hidden ? "text-stone-500 line-through" : "text-stone-200"}`}>{a.label}</span>
                    <span className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        aria-label={pinned ? `Rimuovi dai preferiti ${a.label}` : `Fissa ${a.label}`}
                        aria-pressed={pinned}
                        onClick={() => onPrefs({ ...prefs, pinnedAreas: toggleInList(prefs.pinnedAreas, a.id) })}
                        className={`rounded p-0.5 ${pinned ? "text-teal-300" : "text-stone-400 hover:text-stone-200"}`}
                        title={pinned ? "Rimuovi dai preferiti" : "Fissa in alto"}
                      >
                        {pinned ? <PinOff aria-hidden size={12} /> : <Pin aria-hidden size={12} />}
                      </button>
                      <button
                        type="button"
                        aria-label={hidden ? `Mostra ${a.label}` : `Nascondi ${a.label}`}
                        aria-pressed={hidden}
                        disabled={a.id === area}
                        onClick={() => onPrefs({ ...prefs, hiddenAreas: toggleInList(prefs.hiddenAreas, a.id) })}
                        className={`rounded p-0.5 disabled:opacity-40 ${hidden ? "text-amber-300" : "text-stone-400 hover:text-stone-200"}`}
                        title={a.id === area ? "La sezione attiva resta visibile" : hidden ? "Mostra sezione" : "Nascondi sezione"}
                      >
                        {hidden ? <EyeOff aria-hidden size={12} /> : <Eye aria-hidden size={12} />}
                      </button>
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>

      <div className="mt-auto space-y-1 border-t border-stone-800 p-2">
        {status.issues.length > 0 && (
          <button onClick={() => onArea("issues")} className={`${item(area === "issues")} text-amber-300`}>
            {status.issues.length} file non validi
          </button>
        )}
        <button onClick={() => setCustomizing((c) => !c)} aria-expanded={customizing} className={item(customizing)}>
          <span className="flex items-center gap-2"><SlidersHorizontal aria-hidden size={15} className="shrink-0 opacity-80" />Personalizza</span>
        </button>
        <button onClick={() => onTheme(nextTheme(theme))} className={item(false)}>Tema: {THEME_LABEL[theme]}</button>
        <button onClick={onImport} className={item(false)}>Importa procedure…</button>
        <button onClick={onBackup} className={item(false)}>Backup del workspace…</button>
        <button onClick={onClose} className={item(false)}>Chiudi workspace</button>
      </div>
    </nav>
  );
}
