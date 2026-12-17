import { useRef } from "react";
import { ChevronRight, CircleAlert, Loader2, type LucideIcon } from "lucide-react";
import { clampPaneWidth } from "../lib/preferences";

export interface BreadcrumbItem {
  label: string;
  onClick?: () => void;
}

/** Accessible domain breadcrumb for workspace orientation (SPEC §5.2). */
export function Breadcrumb({ items }: { items: BreadcrumbItem[] }) {
  if (!items.length) return null;
  return (
    <nav aria-label="Percorso" className="flex items-center gap-1 border-b border-[var(--st-border)] bg-[var(--st-surface)] px-4 py-1.5 text-xs text-[var(--st-text-muted)]">
      <ol className="flex flex-wrap items-center gap-1">
        {items.map((item, i) => {
          const last = i === items.length - 1;
          return (
            <li key={`${item.label}-${i}`} className="flex items-center gap-1">
              {i > 0 && <ChevronRight aria-hidden size={12} className="shrink-0 opacity-70" />}
              {item.onClick && !last ? (
                <button type="button" aria-label={`Torna a ${item.label}`} onClick={item.onClick} className="rounded px-1 py-0.5 hover:text-[var(--st-accent)]">
                  {item.label}
                </button>
              ) : (
                <span aria-current={last ? "location" : undefined} className={last ? "font-medium text-[var(--st-text)]" : ""}>
                  {item.label}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** Uniform informative empty state (SPEC §5.2). */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: { label: string; onClick: () => void };
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-[var(--st-border-strong)] bg-[var(--st-surface)] p-8 text-center">
      {Icon && <Icon aria-hidden size={28} className="text-[var(--st-text-muted)]" />}
      <p className="text-sm font-semibold text-[var(--st-text)]">{title}</p>
      {description && <p className="max-w-md text-xs text-[var(--st-text-muted)]">{description}</p>}
      {action && (
        <button
          type="button"
          onClick={action.onClick}
          className="mt-2 rounded border border-[var(--st-border-strong)] bg-[var(--st-surface)] px-3 py-1.5 text-sm font-medium text-[var(--st-text)] hover:border-[var(--st-accent)]"
        >
          {action.label}
        </button>
      )}
    </div>
  );
}

/** Accessible loading indicator respecting prefers-reduced-motion (SPEC §5.2). */
export function LoadingState({ label = "Caricamento in corso…" }: { label?: string }) {
  return (
    <div role="status" className="flex items-center gap-2 py-4 text-sm text-[var(--st-text-muted)]">
      <Loader2 aria-hidden size={16} className="animate-spin shrink-0" />
      <span>{label}</span>
    </div>
  );
}

/** Uniform error banner (SPEC §5.2). */
export function ErrorState({ message, onDismiss }: { message: string; onDismiss?: () => void }) {
  return (
    <div role="alert" className="flex items-start justify-between gap-3 rounded border border-[var(--st-danger)] bg-[var(--st-danger-bg)] px-4 py-2.5 text-sm text-[var(--st-danger-text)]">
      <span className="flex items-start gap-2">
        <CircleAlert aria-hidden size={16} className="mt-0.5 shrink-0" />
        <span>{message}</span>
      </span>
      {onDismiss && (
        <button type="button" onClick={onDismiss} aria-label="Chiudi errore" className="shrink-0 px-1 font-semibold">
          ✕
        </button>
      )}
    </div>
  );
}

/**
 * Accessible vertical panel splitter (mouse drag + ArrowLeft/ArrowRight keys).
 * `side="left"` grows width as pointer moves right; `side="right"` grows width as pointer moves left.
 */
export function ResizeHandle({
  label,
  width,
  min = 180,
  max = 520,
  side = "left",
  onChange,
}: {
  label: string;
  width: number;
  min?: number;
  max?: number;
  side?: "left" | "right";
  onChange: (next: number) => void;
}) {
  const start = useRef<{ x: number; w: number } | null>(null);
  const deltaSign = side === "left" ? 1 : -1;

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    start.current = { x: e.clientX, w: width };
    const onMove = (ev: PointerEvent) => {
      if (!start.current) return;
      onChange(clampPaneWidth(start.current.w + (ev.clientX - start.current.x) * deltaSign, min, max));
    };
    const onUp = () => {
      start.current = null;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation="vertical"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={width}
      title={`${label} (trascina o usa le frecce sinistra/destra)`}
      onPointerDown={onPointerDown}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 40 : 16;
        if (e.key === "ArrowRight") { e.preventDefault(); onChange(clampPaneWidth(width + step * deltaSign, min, max)); }
        if (e.key === "ArrowLeft") { e.preventDefault(); onChange(clampPaneWidth(width - step * deltaSign, min, max)); }
      }}
      className="w-1.5 shrink-0 cursor-col-resize bg-transparent transition-colors hover:bg-[var(--st-accent)]/40 focus-visible:bg-[var(--st-accent)]/60"
    />
  );
}
