import { useEffect, useState } from "react";
import { api, errorText } from "../api";
import { ASSET_TYPE_LABEL, CRITICALITY_LABEL, EVIDENCE_LABEL, groups, RISK_STATUS_LABEL, type EditableKind } from "../lib/editor";
import { BACKLOG_STATUS_LABEL, BACKLOG_TYPE_LABEL, ESCALATION_LABEL, HORIZON_LABEL } from "../lib/governance";
import { APPROVAL_LABEL, asTree, RISK_LABEL, RUNBOOK_TYPE_LABEL, runbookType, VALIDATION_LABEL } from "../lib/runbook";
import { DecisionTreePanel } from "./DecisionTree";

const RUNBOOK_FIELD_LABEL = {
  owner: "Owner",
  reviewer: "Revisore",
  last_reviewed: "Ultima revisione",
  last_tested: "Ultimo test",
  derived_from: "Derivato da (libreria)",
} as const;
import type { Doc, HistoryEntry, Meta } from "../types";
import { ExternalLink } from "./ExternalLink";
import { Markdown } from "./Markdown";

const RISK_STYLE: Record<string, string> = {
  "read-only": "bg-emerald-100 text-emerald-800",
  write: "bg-amber-100 text-amber-900",
  destructive: "bg-red-100 text-red-800",
};

const VALIDATION_STYLE: Record<string, string> = {
  draft: "bg-stone-200 text-stone-700",
  "doc-verified": "bg-sky-100 text-sky-800",
  "lab-tested": "bg-teal-100 text-teal-800",
  "prod-verified": "bg-emerald-100 text-emerald-800",
};

export function Badge({ className, children }: { className?: string; children: React.ReactNode }) {
  return <span className={`inline-block rounded px-2 py-0.5 text-xs font-medium ${className ?? "bg-stone-200 text-stone-700"}`}>{children}</span>;
}

const CRITICALITY_STYLE: Record<string, string> = {
  critical: "bg-red-100 text-red-800",
  high: "bg-amber-100 text-amber-900",
  medium: "bg-sky-100 text-sky-800",
  low: "bg-stone-200 text-stone-700",
};

export function CriticalityBadge({ value }: { value: unknown }) {
  const v = String(value);
  return <Badge className={CRITICALITY_STYLE[v]}>{CRITICALITY_LABEL[v] ?? v}</Badge>;
}

export function EvidenceBadge({ value }: { value: unknown }) {
  const v = String(value);
  return <Badge className={v === "to-verify" ? "bg-amber-50 text-amber-800 ring-1 ring-amber-300" : "bg-white text-stone-600 ring-1 ring-stone-200"}>{EVIDENCE_LABEL[v] ?? v}</Badge>;
}

export function RiskBadge({ risk }: { risk: unknown }) {
  const r = String(risk);
  return <Badge className={RISK_STYLE[r]}>{RISK_LABEL[r] ?? r}</Badge>;
}

export function ValidationBadge({ validation }: { validation: unknown }) {
  const v = String(validation);
  return <Badge className={VALIDATION_STYLE[v]}>{VALIDATION_LABEL[v] ?? v}</Badge>;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-semibold tracking-wide text-stone-500 uppercase">{label}</dt>
      <dd className="mt-1 text-sm">{children}</dd>
    </div>
  );
}

/** Fields shown in a card elsewhere (header, badges, relations panels). */
const SHOWN_ELSEWHERE = new Set([
  "id", "title", "tags", "tech", "links", "depends_on", "assets", // header and relation panels
  "asset_type", "criticality", "evidence", "status", "probability", "impact", // badges and score panel
  "item_type", "horizon", "escalation", "risks", "decisions", // backlog badges and panels
  "risk_reduction", "urgency", "effort", "rice_reach", "rice_impact", "rice_confidence", "rice_effort",
  "wsjf_value", "wsjf_time", "wsjf_risk", "wsjf_size", // priority panel
]);

/** Schema-driven card of the filled-in fields of an asset or risk. */
function SchemaCard({ kind, meta }: { kind: EditableKind; meta: Meta }) {
  const sections = groups(kind)
    .map(([group, fields]) => [group, fields.filter((f) => f.type !== "rows" && !SHOWN_ELSEWHERE.has(f.key) && meta[f.key] !== undefined && meta[f.key] !== "")] as const)
    .filter(([, fields]) => fields.length > 0);
  if (sections.length === 0) return null;
  return (
    <div className="mt-6 grid max-w-3xl grid-cols-2 gap-x-8 gap-y-4 rounded-lg border border-stone-200 bg-white p-5">
      {sections.map(([group, fields]) => (
        <div key={group || "main"}>
          {group && <div className="mb-1 text-xs font-semibold tracking-wide text-stone-500 uppercase">{group}</div>}
          <dl className="space-y-0.5 text-sm">
            {fields.map((f) => {
              const v = meta[f.key];
              const text = Array.isArray(v) ? v.join(", ") : f.type === "bool" ? (v ? "Sì" : "No") : f.labels?.[String(v)] ?? String(v);
              return (
                <div key={f.key} className="flex gap-2">
                  <dt className="shrink-0 text-stone-500">{f.label}:</dt>
                  <dd>{text}</dd>
                </div>
              );
            })}
          </dl>
        </div>
      ))}
    </div>
  );
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

interface DocViewProps {
  id: string;
  onOpen: (id: string) => void;
  onEdit?: (doc: Doc) => void;
  /** Changes after a save or reload: the document is read again. */
  refresh?: unknown;
  /** Area-specific panels, shown between the card and the body. */
  children?: React.ReactNode;
  /** Opens Command Studio from a decision tree step. */
  onCommands?: (techs: string[]) => void;
}

export function DocView({ id, onOpen, onEdit, refresh, children, onCommands }: DocViewProps) {
  const [doc, setDoc] = useState<Doc | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDoc(null);
    setError(null);
    api.docGet(id).then(setDoc, (e) => setError(errorText(e)));
  }, [id, refresh]);

  if (error) return <p className="p-8 text-red-700">{error}</p>;
  if (!doc) return null;
  const m = doc.meta;
  const isProc = doc.kind === "procedure";
  /** Academy and glossary shipped with the app: read-only, saving a term writes a workspace copy. */
  const bundled = doc.path.startsWith("bundled/");

  return (
    <article className="px-10 py-8">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="text-xs font-medium tracking-wide text-stone-500">
            {isProc ? `${doc.id} · ${String(m.domain)}` : bundled ? `Integrato in Stratum · ${doc.id}` : doc.path}
          </div>
          <h1 className="mt-1 text-2xl font-semibold">{doc.title}</h1>
        </div>
        {onEdit && runbookType(m) !== "universal" && ["procedure", "term", "asset", "risk", "adr", "backlog_item", "raci", "onboarding", "backup_strategy"].includes(doc.kind) && (
          <button onClick={() => onEdit(doc)} className="shrink-0 rounded border border-stone-300 bg-white px-3 py-1.5 text-sm hover:border-teal-600">
            {bundled ? "Personalizza nel workspace" : "Modifica"}
          </button>
        )}
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {isProc && <RiskBadge risk={m.risk} />}
        {isProc && <ValidationBadge validation={m.validation} />}
        {isProc && <Badge>{String(m.category)}</Badge>}
        {isProc && <Badge className="bg-indigo-50 text-indigo-800">Runbook {RUNBOOK_TYPE_LABEL[runbookType(m)]?.toLowerCase() ?? runbookType(m)}</Badge>}
        {isProc && typeof m.approval === "string" && <Badge className="bg-white text-stone-700 ring-1 ring-stone-300">{APPROVAL_LABEL[m.approval] ?? m.approval}</Badge>}
        {doc.kind === "asset" && <CriticalityBadge value={m.criticality} />}
        {doc.kind === "asset" && <Badge>{ASSET_TYPE_LABEL[String(m.asset_type)] ?? String(m.asset_type)}</Badge>}
        {doc.kind === "asset" && <EvidenceBadge value={m.evidence} />}
        {doc.kind === "risk" && <Badge>{RISK_STATUS_LABEL[String(m.status)] ?? String(m.status)}</Badge>}
        {doc.kind === "backlog_item" && <Badge>{BACKLOG_TYPE_LABEL[String(m.item_type)] ?? String(m.item_type)}</Badge>}
        {doc.kind === "backlog_item" && <Badge className="bg-sky-100 text-sky-800">{BACKLOG_STATUS_LABEL[String(m.status)] ?? String(m.status)}</Badge>}
        {doc.kind === "backlog_item" && typeof m.horizon === "string" && <Badge className="bg-white text-stone-600 ring-1 ring-stone-200">Roadmap: {HORIZON_LABEL[m.horizon] ?? m.horizon}</Badge>}
        {doc.kind === "backlog_item" && typeof m.escalation === "string" && <Badge className="bg-red-700 text-white">Escalation: {ESCALATION_LABEL[m.escalation] ?? m.escalation}</Badge>}
        {typeof m.level === "string" && <Badge>{m.level}</Badge>}
        {strings(m.tech).map((t) => (
          <Badge key={t} className="bg-indigo-50 text-indigo-800">{t}</Badge>
        ))}
        {doc.tags.map((t) => (
          <Badge key={t} className="bg-white text-stone-600 ring-1 ring-stone-200">#{t}</Badge>
        ))}
      </div>

      {isProc && (
        <dl className="mt-6 grid max-w-3xl grid-cols-2 gap-x-8 gap-y-4 rounded-lg border border-stone-200 bg-white p-5">
          <Field label="Ambienti">{strings(m.environments).join(", ")}</Field>
          <Field label="Versione">{typeof m.version === "string" ? m.version : "—"}</Field>
          <Field label="Prerequisiti">
            {strings(m.prerequisites).length ? (
              <ul className="list-disc pl-5">{strings(m.prerequisites).map((p) => <li key={p}>{p}</li>)}</ul>
            ) : "—"}
          </Field>
          <Field label="Rollback">{typeof m.rollback === "string" ? m.rollback : "—"}</Field>
          {strings(m.versions).length > 0 && <Field label="Versioni supportate">{strings(m.versions).join("; ")}</Field>}
          {strings(m.permissions).length > 0 && (
            <Field label="Permessi necessari">
              <ul className="list-disc pl-5">{strings(m.permissions).map((p) => <li key={p}>{p}</li>)}</ul>
            </Field>
          )}
          {(["owner", "reviewer", "last_reviewed", "last_tested", "derived_from"] as const).map((k) =>
            typeof m[k] === "string" ? <Field key={k} label={RUNBOOK_FIELD_LABEL[k]}>{String(m[k])}</Field> : null,
          )}
        </dl>
      )}
      {isProc && asTree(m.decision_tree) && <DecisionTreePanel tree={asTree(m.decision_tree)!} runbook={doc.id} onCommands={onCommands} />}

      {(["asset", "risk", "adr", "backlog_item", "raci", "onboarding", "backup_strategy"] as const).map((k) => doc.kind === k && <SchemaCard key={k} kind={k} meta={m} />)}
      {children}

      {strings(m.aliases).length > 0 && <p className="mt-4 text-sm text-stone-600">Anche: {strings(m.aliases).join(", ")}</p>}

      <div className="mt-6">
        <Markdown text={doc.body} />
      </div>

      <footer className="mt-10 max-w-3xl space-y-4 border-t border-stone-200 pt-6 text-sm">
        {strings(m.links).length > 0 && (
          <div>
            <h2 className="font-semibold">Collegati</h2>
            <div className="mt-2 flex flex-wrap gap-2">
              {strings(m.links).map((l) => (
                <button key={l} onClick={() => onOpen(l)} className="rounded border border-stone-300 bg-white px-2 py-1 font-mono text-xs hover:border-teal-600">
                  {l}
                </button>
              ))}
            </div>
          </div>
        )}
        {m.sources && m.sources.length > 0 && (
          <div>
            <h2 className="font-semibold">Fonti</h2>
            <ul className="mt-2 space-y-1">
              {m.sources.map((s) => (
                <li key={s.title}>
                  {s.url ? <ExternalLink className="text-teal-700 underline" href={s.url}>{s.title}</ExternalLink> : s.title}
                  {s.version && <span className="text-stone-500"> · v{s.version}</span>}
                  {s.checked_at && <span className="text-stone-500"> · verificata {s.checked_at}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
        {Array.isArray(m.history) && m.history.length > 0 && (
          <div>
            <h2 className="font-semibold">Versioni</h2>
            <ol className="mt-2 space-y-1">
              {[...(m.history as HistoryEntry[])].reverse().map((h) => (
                <li key={h.version + h.date}>
                  <span className="font-mono text-xs">{h.version}</span> <span className="text-stone-500">· {h.date}</span>
                  {h.note && <span> · {h.note}</span>}
                </li>
              ))}
            </ol>
          </div>
        )}
        <p className="text-stone-500">
          Ultima verifica del contenuto: {m.verified_at ? String(m.verified_at) : "mai verificato"}
        </p>
      </footer>
    </article>
  );
}
