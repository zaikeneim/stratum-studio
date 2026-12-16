import { nextTheme, THEME_LABEL, type ThemeMode } from "../lib/theme";
import type { Status } from "../types";

export type Area = "academy" | "glossary" | "runbook" | "inventory" | "risks" | "architecture" | "decisions" | "infrastructure" | "governance" | "lab" | "discovery" | "quality" | "commands" | "backup" | "migration" | "observability" | "export" | "doctor" | "issues";

const AREAS: { id: Area; label: string }[] = [
  { id: "academy", label: "Academy" },
  { id: "glossary", label: "Glossario" },
  { id: "runbook", label: "Runbook Studio" },
  { id: "inventory", label: "Asset Inventory" },
  { id: "risks", label: "Registro rischi" },
  { id: "architecture", label: "Architecture Studio" },
  { id: "decisions", label: "Decisioni (ADR)" },
  { id: "infrastructure", label: "Infrastructure Studio" },
  { id: "commands", label: "Command Studio" },
  { id: "backup", label: "Backup & DR" },
  { id: "migration", label: "Migration Studio" },
  { id: "observability", label: "Observability Studio" },
  { id: "governance", label: "Product Governance" },
  { id: "lab", label: "Engineering Lab" },
  { id: "discovery", label: "Live Discovery" },
  { id: "quality", label: "Quality & Reliability" },
  { id: "export", label: "Export Builder" },
  { id: "doctor", label: "Environment Doctor" },
];

interface Props {
  status: Status;
  area: Area;
  theme: ThemeMode;
  onTheme: (m: ThemeMode) => void;
  onArea: (a: Area) => void;
  onSearch: () => void;
  onImport: () => void;
  onBackup: () => void;
  onClose: () => void;
}

export function Sidebar({ status, area, theme, onTheme, onArea, onSearch, onImport, onBackup, onClose }: Props) {
  const item = (active: boolean) =>
    `w-full rounded px-3 py-1.5 text-left text-sm ${active ? "bg-stone-800 text-white" : "text-stone-300 hover:bg-stone-800/60"}`;
  return (
    <nav className="flex w-60 shrink-0 flex-col bg-stone-900 text-stone-200">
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
        {AREAS.map((a) => (
          <button key={a.id} onClick={() => onArea(a.id)} className={item(area === a.id)}>
            {a.label}
          </button>
        ))}
      </div>

      <div className="mt-auto space-y-1 border-t border-stone-800 p-2">
        {status.issues.length > 0 && (
          <button onClick={() => onArea("issues")} className={`${item(area === "issues")} text-amber-300`}>
            {status.issues.length} file non validi
          </button>
        )}
        <button onClick={() => onTheme(nextTheme(theme))} className={item(false)}>Tema: {THEME_LABEL[theme]}</button>
        <button onClick={onImport} className={item(false)}>Importa procedure…</button>
        <button onClick={onBackup} className={item(false)}>Backup del workspace…</button>
        <button onClick={onClose} className={item(false)}>Chiudi workspace</button>
      </div>
    </nav>
  );
}
