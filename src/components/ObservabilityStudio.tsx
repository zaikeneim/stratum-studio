import { useEffect, useState } from "react";
import { api, errorText } from "../api";
import { CRITICALITY_LABEL, localToday } from "../lib/editor";
import { formatMinutes, nextCode, SLO_INDICATORS, type CoverageRow, type SloAssessment } from "../lib/v17";
import type { Doc, Status, Summary } from "../types";
import { Markdown } from "./Markdown";

interface Props {
  selected: string | null;
  onSelect: (id: string) => void;
  onOpen: (id: string) => void;
  onStatus: (s: Status) => void;
  refresh: unknown;
}

const IND_MAP = Object.fromEntries(SLO_INDICATORS);
const SEVERITY_STYLE: Record<string, string> = {
  critical: "bg-red-700 text-white",
  high: "bg-red-100 text-red-900",
  medium: "bg-amber-100 text-amber-900",
  low: "bg-stone-200 text-stone-800",
};

export function ObservabilityStudio({ selected, onSelect, onOpen, onStatus, refresh }: Props) {
  const [slos, setSlos] = useState<Summary[]>([]);
  const [assets, setAssets] = useState<Summary[]>([]);
  const [archs, setArchs] = useState<Summary[]>([]);
  const [procs, setProcs] = useState<Summary[]>([]);
  const [assessments, setAssessments] = useState<Record<string, SloAssessment>>({});
  const [coverage, setCoverage] = useState<CoverageRow[]>([]);
  const [tab, setTab] = useState<"slos" | "coverage">("slos");
  const [snippetTab, setSnippetTab] = useState<"prometheus" | "otel">("prometheus");
  const [doc, setDoc] = useState<Doc | null>(null);
  const [editing, setEditing] = useState<Doc | "new" | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.docList("slo").then(setSlos, (e) => setError(errorText(e)));
    api.docList("asset").then(setAssets, () => setAssets([]));
    api.docList("architecture").then(setArchs, () => setArchs([]));
    api.docList("procedure").then(setProcs, () => setProcs([]));
    api.observabilityAssess().then(setAssessments, (e) => setError(errorText(e)));
    api.observabilityCoverage().then(setCoverage, (e) => setError(errorText(e)));
  }, [refresh]);

  const id = selected && slos.some((s) => s.id === selected) ? selected : slos[0]?.id ?? null;
  useEffect(() => {
    let active = true;
    setDoc(null);
    if (id) api.docGet(id).then((d) => { if (active) setDoc(d); }, (e) => { if (active) setError(errorText(e)); });
    return () => { active = false; };
  }, [id, refresh]);

  const a = id ? assessments[id] : undefined;

  const copySnippet = (text: string) => {
    navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => {});
  };

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-between border-b border-stone-200 bg-white px-6 py-3">
        <div>
          <h1 className="text-lg font-semibold">Observability Studio</h1>
          <p className="text-sm text-stone-500">SLI/SLO, error budget, politiche multi-window burn-rate, copertura Golden Signals e regole Prometheus/OpenTelemetry</p>
        </div>
        <div className="flex items-center gap-2">
          <div role="tablist" className="flex rounded border border-stone-300 text-sm">
            {(["slos", "coverage"] as const).map((t) => (
              <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`px-3 py-1.5 ${tab === t ? "bg-teal-700 text-white" : "hover:bg-stone-100"}`}>
                {t === "slos" ? "SLO" : "Copertura Golden Signals"}
              </button>
            ))}
          </div>
          <button onClick={() => setEditing("new")} className="rounded border border-stone-300 bg-white px-3 py-1.5 text-sm hover:border-teal-600">+ Nuovo SLO</button>
        </div>
      </header>
      {error && <p role="alert" className="bg-red-50 px-6 py-2 text-sm text-red-800">{error}</p>}
      {tab === "coverage" ? (
        <div className="flex-1 overflow-y-auto p-6">
          <p className="mb-3 text-sm text-stone-600">Copertura dei segnali fondamentali (errori/disponibilità, latenza, saturazione) sugli asset dell'inventario.</p>
          <table aria-label="Copertura Golden Signals" className="w-full max-w-4xl text-left text-sm">
            <thead className="border-b border-stone-200 text-xs text-stone-500">
              <tr><th className="py-2">Asset</th><th>Criticità</th><th>SLO</th><th>Coperti</th><th>Segnali mancanti</th></tr>
            </thead>
            <tbody>
              {coverage.map((r) => (
                <tr key={r.asset_id} className="border-b border-stone-100">
                  <td className="py-2"><button onClick={() => onOpen(r.asset_id)} className="text-teal-700 hover:underline">{r.asset_title}</button></td>
                  <td>{CRITICALITY_LABEL[r.criticality] ?? r.criticality}</td>
                  <td>{r.slo_count}</td>
                  <td>{r.indicators.join(", ") || "—"}</td>
                  <td className={r.missing_signals.length ? "text-amber-900" : "text-emerald-800"}>{r.missing_signals.join(", ") || "completi"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {coverage.length === 0 && <p className="text-sm text-stone-500">Nessun asset nell'inventario.</p>}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1">
          <aside aria-label="Elenco SLO" className="w-72 shrink-0 overflow-y-auto border-r border-stone-200 bg-white">
            {slos.length === 0 && <p className="p-4 text-sm text-stone-500">Nessuno SLO definito. Crea il primo con «+ Nuovo SLO».</p>}
            <ul>
              {slos.map((s) => (
                <li key={s.id}>
                  <button onClick={() => onSelect(s.id)} className={`block w-full px-4 py-2.5 text-left text-sm ${s.id === id ? "bg-teal-50 text-teal-900" : "hover:bg-stone-100"}`}>
                    <div className="font-mono text-xs text-stone-500">{s.id}</div>
                    <div className="font-medium">{s.title}</div>
                    <div className="mt-1 text-xs text-stone-600">{IND_MAP[String(s.meta.indicator)] ?? String(s.meta.indicator)} · {String(s.meta.target_pct)}% / {String(s.meta.window_days)}g</div>
                  </button>
                </li>
              ))}
            </ul>
          </aside>
          <main className="flex-1 overflow-y-auto p-8">
            {!doc ? (
              <p className="text-stone-500">Seleziona o crea uno SLO.</p>
            ) : (
              <div className="max-w-4xl space-y-6">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <div className="font-mono text-xs text-stone-500">{doc.id}</div>
                    <h2 className="text-2xl font-semibold">{doc.title}</h2>
                    <div className="mt-2 flex flex-wrap gap-2 text-xs">
                      <span className="rounded bg-teal-100 px-2 py-0.5 text-teal-900">{IND_MAP[String(doc.meta.indicator)] ?? String(doc.meta.indicator)}</span>
                      <span className="rounded bg-stone-200 px-2 py-0.5">Target {String(doc.meta.target_pct)}% su {String(doc.meta.window_days)} giorni</span>
                      {typeof doc.meta.threshold === "string" && doc.meta.threshold && <span className="rounded bg-stone-100 px-2 py-0.5">Soglia: {doc.meta.threshold}</span>}
                      {typeof doc.meta.owner === "string" && doc.meta.owner && <span className="rounded bg-stone-100 px-2 py-0.5">Owner: {doc.meta.owner}</span>}
                    </div>
                  </div>
                  <button onClick={() => setEditing(doc)} className="rounded border border-stone-300 bg-white px-3 py-1.5 text-sm hover:border-teal-600">Modifica</button>
                </div>

                {Boolean(doc.meta.asset || doc.meta.architecture || doc.meta.runbook) && (
                  <div className="flex flex-wrap gap-4 text-sm">
                    {typeof doc.meta.asset === "string" && doc.meta.asset && <span>Asset: <button onClick={() => onOpen(String(doc.meta.asset))} className="text-teal-700 hover:underline">{String(doc.meta.asset)}</button></span>}
                    {typeof doc.meta.architecture === "string" && doc.meta.architecture && <span>Architettura: <button onClick={() => onOpen(String(doc.meta.architecture))} className="text-teal-700 hover:underline">{String(doc.meta.architecture)}</button></span>}
                    {typeof doc.meta.runbook === "string" && doc.meta.runbook && <span>Runbook: <button onClick={() => onOpen(String(doc.meta.runbook))} className="text-teal-700 hover:underline">{String(doc.meta.runbook)}</button></span>}
                  </div>
                )}

                {a && (
                  <>
                    <section aria-label="Error budget e burn rate" className="rounded-lg border border-stone-200 bg-white p-5">
                      <h3 className="font-semibold">Error Budget e politiche di Burn-Rate</h3>
                      <div className="mt-3 grid grid-cols-3 gap-3 text-sm">
                        <div className="rounded bg-stone-50 p-3"><div className="text-xs text-stone-500">Error budget</div><div className="text-lg font-semibold">{a.error_budget_pct}%</div></div>
                        <div className="rounded bg-stone-50 p-3"><div className="text-xs text-stone-500">Tempo consentito</div><div className="text-lg font-semibold">{formatMinutes(a.error_budget_minutes)}</div></div>
                        <div className="rounded bg-stone-50 p-3"><div className="text-xs text-stone-500">Errori / 100k rich.</div><div className="text-lg font-semibold">{a.allowed_bad_per_100k}</div></div>
                      </div>
                      <table className="mt-4 w-full text-left text-xs">
                        <thead className="border-b border-stone-200 text-stone-500">
                          <tr><th className="py-1.5">Politica</th><th>Severità</th><th>Burn rate</th><th>Finestre</th><th>Budget consumato</th><th>Soglia errori</th></tr>
                        </thead>
                        <tbody>
                          {a.burn_policies.map((p) => (
                            <tr key={p.name} className="border-b border-stone-100">
                              <td className="py-1.5 font-medium">{p.name}</td>
                              <td><span className={`rounded px-1.5 py-0.5 ${SEVERITY_STYLE[p.severity] ?? "bg-stone-200"}`}>{p.severity}</span></td>
                              <td>{p.burn_rate}×</td>
                              <td>{p.long_window} / {p.short_window}</td>
                              <td>{p.budget_consumed_pct}%</td>
                              <td>{p.error_threshold_pct}%</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {a.findings.length > 0 && (
                        <ul aria-label="Rilievi SLO" className="mt-4 space-y-1.5 text-sm">
                          {a.findings.map((f) => (
                            <li key={f.rule} className="flex gap-2">
                              <span className={`h-fit shrink-0 rounded px-1.5 py-0.5 text-xs ${SEVERITY_STYLE[f.severity] ?? "bg-stone-200"}`}>{f.severity}</span>
                              <span>{f.message} <span className="text-stone-500">{f.recommendation}</span></span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>

                    <section aria-label="Configurazioni generate" className="rounded-lg border border-stone-200 bg-white p-5">
                      <div className="flex items-center justify-between">
                        <div className="flex gap-2 text-sm">
                          <button onClick={() => setSnippetTab("prometheus")} className={`rounded px-2.5 py-1 ${snippetTab === "prometheus" ? "bg-teal-700 text-white" : "border border-stone-300"}`}>Prometheus Alert Rules</button>
                          <button onClick={() => setSnippetTab("otel")} className={`rounded px-2.5 py-1 ${snippetTab === "otel" ? "bg-teal-700 text-white" : "border border-stone-300"}`}>OpenTelemetry Collector</button>
                        </div>
                        <button onClick={() => copySnippet(snippetTab === "prometheus" ? a.prometheus_rule_yaml : a.otel_snippet_yaml)} className="rounded border border-stone-300 px-2.5 py-1 text-xs hover:border-teal-600">{copied ? "Copiato" : "Copia YAML"}</button>
                      </div>
                      <pre className="mt-3 max-h-72 overflow-auto rounded bg-stone-900 p-3 text-xs text-stone-100">
                        {snippetTab === "prometheus" ? a.prometheus_rule_yaml : a.otel_snippet_yaml}
                      </pre>
                    </section>
                  </>
                )}

                {doc.body.trim() && <div className="rounded-lg border border-stone-200 bg-white p-5"><Markdown text={doc.body} /></div>}
              </div>
            )}
          </main>
        </div>
      )}

      {editing && (
        <SloDialog
          initial={editing === "new" ? null : editing}
          existingIds={slos.map((s) => s.id)}
          assets={assets}
          archs={archs}
          procs={procs}
          onClose={() => setEditing(null)}
          onSaved={(savedId, s) => { setEditing(null); onStatus(s); onSelect(savedId); }}
        />
      )}
    </div>
  );
}

function SloDialog({ initial, existingIds, assets, archs, procs, onClose, onSaved }: {
  initial: Doc | null; existingIds: string[]; assets: Summary[]; archs: Summary[]; procs: Summary[];
  onClose: () => void; onSaved: (id: string, s: Status) => void;
}) {
  const m: Record<string, unknown> = initial?.meta ?? {};
  const [title, setTitle] = useState(String(m.title ?? ""));
  const [indicator, setIndicator] = useState(String(m.indicator ?? "availability"));
  const [targetPct, setTargetPct] = useState(String(m.target_pct ?? "99.9"));
  const [windowDays, setWindowDays] = useState(String(m.window_days ?? "30"));
  const [threshold, setThreshold] = useState(String(m.threshold ?? ""));
  const [owner, setOwner] = useState(String(m.owner ?? ""));
  const [asset, setAsset] = useState(String(m.asset ?? ""));
  const [architecture, setArchitecture] = useState(String(m.architecture ?? ""));
  const [runbook, setRunbook] = useState(String(m.runbook ?? ""));
  const [sliQuery, setSliQuery] = useState(String(m.sli_query ?? ""));
  const [dashboardUrl, setDashboardUrl] = useState(String(m.dashboard_url ?? ""));
  const [body, setBody] = useState(initial?.body ?? "## Definizione SLI\n\n");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true); setErr(null);
    const id = initial?.id ?? nextCode("SLO", existingIds);
    const meta: Record<string, unknown> = {
      id, kind: "slo", title: title.trim(), indicator,
      target_pct: Number(targetPct), window_days: Number(windowDays),
      ...(threshold.trim() ? { threshold: threshold.trim() } : {}),
      ...(owner.trim() ? { owner: owner.trim() } : {}),
      ...(asset ? { asset } : {}),
      ...(architecture ? { architecture } : {}),
      ...(runbook ? { runbook } : {}),
      ...(sliQuery.trim() ? { sli_query: sliQuery.trim() } : {}),
      ...(dashboardUrl.trim() ? { dashboard_url: dashboardUrl.trim() } : {}),
    };
    try {
      const [savedId, s] = await api.docSave({
        original_id: initial?.id ?? null, base_revision: initial?.revision ?? null,
        meta: meta as Doc["meta"], body, bump: null, note: null, today: localToday(),
      });
      onSaved(savedId, s);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-stone-900/40" onMouseDown={onClose}>
      <div role="dialog" aria-label="Editor SLO" className="max-h-[90vh] w-[640px] overflow-y-auto rounded-lg bg-white p-6 shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <h2 className="text-lg font-semibold">{initial ? `Modifica ${initial.id}` : "Nuovo SLO"}</h2>
        {err && <p role="alert" className="mt-2 rounded bg-red-50 px-3 py-2 text-sm text-red-800">{err}</p>}
        <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
          <label className="col-span-2">Titolo<input aria-label="Titolo" value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1 w-full rounded border border-stone-300 px-2 py-1" /></label>
          <label>Indicatore<select aria-label="Indicatore" value={indicator} onChange={(e) => setIndicator(e.target.value)} className="mt-1 w-full rounded border border-stone-300 px-2 py-1">{SLO_INDICATORS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label>Target (%)<input aria-label="Target (%)" type="number" step="0.01" value={targetPct} onChange={(e) => setTargetPct(e.target.value)} className="mt-1 w-full rounded border border-stone-300 px-2 py-1" /></label>
          <label>Finestra (giorni)<input aria-label="Finestra (giorni)" type="number" value={windowDays} onChange={(e) => setWindowDays(e.target.value)} className="mt-1 w-full rounded border border-stone-300 px-2 py-1" /></label>
          <label>Soglia (es. p95 &lt;= 300ms)<input aria-label="Soglia" value={threshold} onChange={(e) => setThreshold(e.target.value)} className="mt-1 w-full rounded border border-stone-300 px-2 py-1" /></label>
          <label>Asset<select aria-label="Asset" value={asset} onChange={(e) => setAsset(e.target.value)} className="mt-1 w-full rounded border border-stone-300 px-2 py-1"><option value="">—</option>{assets.map((a) => <option key={a.id} value={a.id}>{a.id} · {a.title}</option>)}</select></label>
          <label>Architettura<select aria-label="Architettura" value={architecture} onChange={(e) => setArchitecture(e.target.value)} className="mt-1 w-full rounded border border-stone-300 px-2 py-1"><option value="">—</option>{archs.map((a) => <option key={a.id} value={a.id}>{a.id} · {a.title}</option>)}</select></label>
          <label>Runbook collegato<select aria-label="Runbook collegato" value={runbook} onChange={(e) => setRunbook(e.target.value)} className="mt-1 w-full rounded border border-stone-300 px-2 py-1"><option value="">—</option>{procs.map((p) => <option key={p.id} value={p.id}>{p.id} · {p.title}</option>)}</select></label>
          <label>Owner<input aria-label="Owner" value={owner} onChange={(e) => setOwner(e.target.value)} className="mt-1 w-full rounded border border-stone-300 px-2 py-1" /></label>
          <label>Metrica Prometheus<input aria-label="Metrica Prometheus" value={sliQuery} onChange={(e) => setSliQuery(e.target.value)} placeholder="http_requests_total" className="mt-1 w-full rounded border border-stone-300 px-2 py-1 font-mono text-xs" /></label>
          <label>Dashboard URL (https://)<input aria-label="Dashboard URL" value={dashboardUrl} onChange={(e) => setDashboardUrl(e.target.value)} className="mt-1 w-full rounded border border-stone-300 px-2 py-1" /></label>
        </div>
        <label className="mt-4 block text-sm">Note (Markdown)<textarea rows={3} value={body} onChange={(e) => setBody(e.target.value)} className="mt-1 w-full rounded border border-stone-300 p-2 font-mono text-xs" /></label>
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={onClose} className="rounded border border-stone-300 px-3 py-1.5 text-sm">Annulla</button>
          <button onClick={save} disabled={busy || !title.trim()} className="rounded bg-teal-700 px-4 py-1.5 text-sm font-medium text-white disabled:opacity-40">{busy ? "Salvataggio…" : "Salva"}</button>
        </div>
      </div>
    </div>
  );
}
