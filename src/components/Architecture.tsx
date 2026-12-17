import { save } from "@tauri-apps/plugin-dialog";
import { useEffect, useMemo, useState } from "react";
import { Crosshair, Maximize2, Network, Search } from "lucide-react";
import { api, errorText } from "../api";
import { blastRadius, BRANCH_LABEL, EVIDENCE_LABEL, GROUP_LABEL, groupBlastRadius, groupChain, nodesInGroup, computeNodeSignals, demoArchitecture, freeId, ELEMENT_LABEL, isFrozen, LEVEL_LABEL, newArchitecture, propose, RELATION_LABEL, searchNodes, type ArchitectureMeta, type Comparison, type Finding, type PaletteComponent } from "../lib/architecture";
import { localToday, type EditableKind } from "../lib/editor";
import { loadPreferences, savePreferences } from "../lib/preferences";
import type { Doc, Status, Summary } from "../types";
import { ArchitectureCanvas, DENSITY_LABEL, type Mark, type NodeDensity } from "./ArchitectureCanvas";
import type { ArchitectureDraft } from "./ArchitectureEditor";
import { ConfigStudio, ImportModel } from "./ConfigStudio";
import { Badge, DocView } from "./DocView";
import { Markdown } from "./Markdown";
import { EmptyState, ErrorState, LoadingState, ResizeHandle } from "./Ui";
import { ValidationLab } from "./ValidationLab";

const button = "rounded border border-stone-300 bg-white px-3 py-1.5 text-sm hover:border-teal-700 disabled:opacity-40";
const SEVERITY: Record<string, string> = { critical: "Critica", high: "Alta", medium: "Media", low: "Bassa", info: "Da verificare" };
const EVIDENCE: Record<string, string> = { declared: "Dichiarata", detected: "Rilevata", "to-verify": "Da verificare", missing: "Mancante" };
const CHANGE = { added: "Aggiunto", removed: "Rimosso", changed: "Modificato" };
const FIELD_LABEL: Record<string, string> = { name: "Nome", element_type: "Tipo C4", technology: "Tecnologia", description: "Descrizione", asset_id: "Asset", facts: "Fatti di progetto", source: "Origine", target: "Destinazione", label: "Etichetta", environment: "Ambiente", criticality: "Criticità", body: "Contesto", asset_type: "Tipo operativo", replicas: "Istanze", resource_limits: "Resource limits", exposure: "Esposizione", auth: "Autenticazione", owner_team: "Team", last_restore_test: "Restore test", quality_gate: "Quality Gate", component: "Componente", properties: "Proprietà", kind: "Tipo", group: "Gruppo", parent: "Contenuto in", evidence: "Provenienza", note: "Nota", protocol: "Protocollo", port: "Porta", encrypted: "Cifratura" };
function valueText(value: unknown): string {
  if (value === undefined || value === null || value === "") return "Non dichiarato";
  if (typeof value === "boolean") return value ? "Sì" : "No";
  if (Array.isArray(value)) return value.map(valueText).join(", ");
  if (typeof value === "object") return Object.entries(value).map(([k, v]) => `${FIELD_LABEL[k] ?? k}: ${valueText(v)}`).join("\n");
  return String(value);
}

/** AS-IS views, each followed by its snapshots and the TO-BE branches built on it or on its snapshots. */
function tree(list: Summary[]): { doc: Summary; depth: number }[] {
  const rootOf = (s: Summary): string => {
    if (typeof s.meta.snapshot_of === "string") return s.meta.snapshot_of;
    if (typeof s.meta.baseline === "string") { const b = list.find((x) => x.id === s.meta.baseline); return b ? rootOf(b) : s.id; }
    return s.id;
  };
  const roots = list.filter((s) => rootOf(s) === s.id);
  return roots.flatMap((r) => [{ doc: r, depth: 0 }, ...list.filter((s) => s.id !== r.id && rootOf(s) === r.id)
    .sort((a, b) => Number(a.meta.scenario === "to-be") - Number(b.meta.scenario === "to-be") || a.id.localeCompare(b.id)).map((doc) => ({ doc, depth: 1 }))]);
}

function FindingCard({ f, meta, onNode }: { f: Finding; meta: ArchitectureMeta; onNode: (id: string) => void }) {
  const rel = f.relationship_id ? meta.relationships.find((r) => r.id === f.relationship_id) : undefined;
  return <article className="rounded border border-stone-200 bg-white p-4"><div className="flex flex-wrap gap-2"><Badge className={f.severity === "critical" || f.severity === "high" ? "bg-red-100 text-red-800" : "bg-amber-50 text-amber-900"}>{SEVERITY[f.severity]}</Badge><strong className="text-sm">{f.title}</strong><button className="text-sm text-teal-700 underline" onClick={() => onNode(f.node_id)}>{meta.nodes.find((n) => n.id === f.node_id)?.name ?? f.node_id}{rel ? ` → ${meta.nodes.find((n) => n.id === rel.target)?.name ?? rel.target}` : ""}</button></div><p className="mt-2 text-sm">{f.detail}</p><p className="mt-2 text-xs text-stone-500">Evidenza: {EVIDENCE[f.evidence] ?? f.evidence} · regola {f.rule}</p></article>;
}

export function Architecture({ selected, onSelect, onOpen, onEdit, onStatus, onCommands, onInfrastructure, refresh }: {
  selected: string | null; onSelect: (id: string) => void; onOpen: (id: string) => void;
  onEdit: (draft: ArchitectureDraft) => void; onStatus: (s: Status) => void;
  onCommands: (assetId: string | null, techs: string[]) => void; onInfrastructure: (path: string) => void; refresh: unknown;
}) {
  const [dialog, setDialog] = useState<"config" | "import" | null>(null);
  const [list, setList] = useState<Summary[]>([]);
  const [risks, setRisks] = useState<Summary[]>([]);
  const [slos, setSlos] = useState<Summary[]>([]);
  const [doc, setDoc] = useState<Doc | null>(null);
  const [baseline, setBaseline] = useState<Doc | null>(null);
  const [components, setComponents] = useState<Map<string, PaletteComponent>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<"diagram" | "review" | "compare" | "validation">("diagram");
  const [nodeId, setNodeId] = useState<string | null>(null);
  const [impactOf, setImpactOf] = useState<string | null>(null);
  const [findings, setFindings] = useState<Finding[] | null>(null);
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [confirmPromote, setConfirmPromote] = useState(false);
  const [busy, setBusy] = useState(false);
  const [density, setDensity] = useState<NodeDensity>("standard");
  const [diagramQuery, setDiagramQuery] = useState("");
  const [matchCursor, setMatchCursor] = useState(0);
  const [focusTarget, setFocusTarget] = useState<{ ids: string[]; nonce: number } | null>(null);
  const [fitNonce, setFitNonce] = useState(0);
  const [listWidth, setListWidth] = useState(() => loadPreferences().paneWidths["arch-list"] ?? 240);
  const id = selected ?? list[0]?.id;
  const setAsideWidth = (w: number) => {
    setListWidth(w);
    const prefs = loadPreferences();
    savePreferences({ ...prefs, paneWidths: { ...prefs.paneWidths, "arch-list": w } });
  };
  useEffect(() => {
    api.paletteList().then((p) => setComponents(new Map(p.flatMap((c) => c.components).map((c) => [c.id, c]))), (e) => setError(errorText(e)));
  }, []);
  useEffect(() => {
    let active = true;
    Promise.all([api.docList("architecture"), api.docList("risk"), api.docList("slo")]).then(([v, r, s]) => {
      if (active) { setList(v); setRisks(r); setSlos(s); }
    }, (e) => { if (active) setError(errorText(e)); });
    return () => { active = false; };
  }, [refresh]);
  useEffect(() => {
    setDoc(null); setBaseline(null); setNodeId(null); setImpactOf(null); setError(null); setFindings(null); setComparison(null); setTab("diagram"); setConfirmPromote(false); setDiagramQuery("");
  }, [id]);
  // A refresh (after a save or a lab run) reloads the document without resetting the tab, so a
  // validation in progress keeps its console and result.
  useEffect(() => {
    let active = true;
    if (id) api.docGet(id).then((d) => { if (active) setDoc(d); }, (e) => { if (active) setError(errorText(e)); });
    return () => { active = false; };
  }, [id, refresh]);
  useEffect(() => {
    let active = true;
    setError(null);
    if (doc && doc.kind === "architecture") {
      api.architectureReview(doc.meta as ArchitectureMeta).then((f) => { if (active) setFindings(f); }, (e) => { if (active && tab === "review") setError(errorText(e)); });
    }
    if (doc && doc.kind === "architecture" && tab === "compare" && typeof doc.meta.baseline === "string") {
      setComparison(null);
      Promise.all([api.architectureCompare(doc.id), api.docGet(doc.meta.baseline)]).then(([c, b]) => { if (active) { setComparison(c); setBaseline(b); } }, (e) => { if (active) setError(errorText(e)); });
    }
    return () => { active = false; };
  }, [doc, tab]);
  const report = doc?.kind === "validation_report" ? doc : null;
  const meta = doc?.kind === "architecture" ? doc.meta as ArchitectureMeta : undefined;
  const highlighted = report ? String(report.meta.architecture) : id;
  const node = meta?.nodes.find((n) => n.id === nodeId);
  const group = meta?.groups?.find((g) => g.id === nodeId);
  const ids = list.map((a) => a.id);
  const impact = useMemo(() => {
    if (!meta || !impactOf) return undefined;
    if (meta.groups?.some((g) => g.id === impactOf)) return { source: impactOf, ...groupBlastRadius(meta, impactOf) };
    return { source: impactOf, depth: blastRadius(meta, impactOf) };
  }, [meta, impactOf]);
  const signals = useMemo(() => (meta ? computeNodeSignals(meta, findings ?? [], risks, slos) : undefined), [meta, findings, risks, slos]);
  const matches = useMemo(() => (meta ? searchNodes(meta, diagramQuery) : []), [meta, diagramQuery]);
  const matchedIds = useMemo(() => (diagramQuery.trim() ? new Set(matches.map((n) => n.id)) : undefined), [diagramQuery, matches]);
  // Overlay: the TO-BE with removed baseline elements drawn ghosted at their old position.
  const overlay = useMemo(() => {
    if (!meta || !comparison || !baseline) return null;
    const base = baseline.meta as ArchitectureMeta;
    const marks: Record<string, Mark> = {};
    for (const c of comparison.changes) if (c.scope !== "architecture") marks[c.id] = c.change;
    const removedNodes = base.nodes.filter((n) => marks[n.id] === "removed");
    const removedEdges = base.relationships.filter((r) => marks[r.id] === "removed");
    const removedGroups = (base.groups ?? []).filter((g) => marks[g.id] === "removed");
    return { marks, meta: { ...meta, groups: [...(meta.groups ?? []), ...removedGroups], nodes: [...meta.nodes, ...removedNodes], relationships: [...meta.relationships, ...removedEdges] } };
  }, [meta, comparison, baseline]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true); setError(null); setNotice(null);
    try { await action(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  const snapshot = () => run(async () => {
    const [snapId, status] = await api.architectureSnapshot(doc!.id, localToday());
    onStatus(status);
    setNotice(`Snapshot immutabile creato: ${snapId}.`);
  });
  const promote = () => run(async () => {
    setConfirmPromote(false);
    const [p, status] = await api.architecturePromote(doc!.id, localToday());
    onStatus(status);
    setNotice(`Proposta promossa: ${p.baseline} è la nuova AS-IS. Stato precedente congelato in ${p.snapshot}.${p.rebased.length ? ` Alternative spostate sullo snapshot: ${p.rebased.join(", ")}.` : ""}`);
  });
  const exportAs = (format: "svg" | "png") => run(async () => {
    const path = await save({ title: "Esporta diagramma", defaultPath: `${doc!.id}.${format}`, filters: [{ name: format.toUpperCase(), extensions: [format] }] });
    if (!path) return;
    await api.architectureExport(doc!.id, path, format);
    setNotice(`Diagramma esportato: ${path}. Contiene la versione salvata.`);
  });
  const commands = () => {
    if (!node) return;
    const techs = node.component ? components.get(node.component)?.commands ?? [] : [];
    onCommands(node.asset_id ?? null, techs);
  };
  const frozen = meta ? isFrozen(meta) : false;

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 bg-white px-5 py-3">
        <div><h1 className="font-semibold">Architecture Studio</h1><p className="text-xs text-stone-500">C4 con palette tecnologica · AS-IS, snapshot e alternative TO-BE</p></div>
        <div className="flex gap-2"><button className={button} onClick={() => onEdit({ meta: demoArchitecture(ids), body: "## Scenario dimostrativo\n\nDati inventati per esercitare la review. Non rappresentano infrastrutture reali.\n" })}>Crea demo</button><button className={button} onClick={() => onEdit({ meta: newArchitecture(ids), body: "## Contesto\n\n" })}>Nuova architettura</button><button className={button} onClick={() => setDialog("import")}>Importa…</button></div>
      </header>
      <div className="flex min-h-0 flex-1">
        <aside style={{ width: listWidth }} className="shrink-0 overflow-y-auto border-r border-stone-200 bg-white py-2" aria-label="Architetture">
          {tree(list).map(({ doc: a, depth }) => {
            const kind = a.meta.snapshot_of ? `Snapshot ${String(a.meta.snapshot_date)}` : a.meta.scenario === "as-is" ? "AS-IS" : `TO-BE · ${BRANCH_LABEL[(a.meta.branch_status as keyof typeof BRANCH_LABEL) ?? "active"] ?? "Attiva"}`;
            return <button key={a.id} onClick={() => { onSelect(a.id); setTab("diagram"); }} className={`block w-full py-2.5 pr-3 text-left text-sm ${depth ? "pl-8" : "pl-4"} ${a.id === highlighted ? "bg-teal-50 text-teal-900" : "hover:bg-stone-100"}`}><div className="font-medium">{depth ? "↳ " : ""}{a.title}</div><div className="mt-1 text-xs text-stone-500">{kind} · {LEVEL_LABEL[a.meta.level as ArchitectureMeta["level"]]}</div></button>;
          })}
          {!list.length && <div className="p-3"><EmptyState icon={Network} title="Nessuna vista" description="Crea un diagramma o prova la demo." /></div>}
        </aside>
        <ResizeHandle label="Ridimensiona elenco architetture" width={listWidth} min={180} max={420} side="left" onChange={setAsideWidth} />
        <main className="flex min-w-0 flex-1 flex-col overflow-y-auto">
          {error && <div className="p-3"><ErrorState message={error} onDismiss={() => setError(null)} /></div>}
          {notice && <p role="status" className="flex justify-between gap-3 bg-emerald-50 px-5 py-3 text-sm text-emerald-900"><span className="break-all">{notice}</span><button onClick={() => setNotice(null)} aria-label="Chiudi avviso">✕</button></p>}
          {report && <div>
            <button onClick={() => onSelect(String(report.meta.architecture))} className="px-10 pt-6 text-left text-sm text-teal-700 hover:underline">← {list.find((a) => a.id === report.meta.architecture)?.title ?? String(report.meta.architecture)}</button>
            <DocView id={report.id} onOpen={onOpen} refresh={refresh} />
          </div>}
          {doc && meta && <>
            <div className="border-b border-stone-200 px-5 pt-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div><div className="text-xs text-stone-500">{doc.id} · {meta.environment}</div><h2 className="text-xl font-semibold">{doc.title}</h2>
                  <div className="my-2 flex flex-wrap gap-2"><Badge>{meta.scenario.toUpperCase()}</Badge><Badge>{LEVEL_LABEL[meta.level]}</Badge><Badge>{meta.nodes.length} elementi</Badge>
                    {meta.snapshot_of && <Badge className="bg-stone-800 text-white">Snapshot immutabile · {meta.snapshot_date}</Badge>}
                    {meta.scenario === "to-be" && <Badge className={meta.branch_status === "promoted" ? "bg-stone-800 text-white" : undefined}>Proposta {BRANCH_LABEL[meta.branch_status ?? "active"].toLowerCase()}</Badge>}
                    {meta.promoted_from && <Badge>Promossa da {meta.promoted_from} il {meta.promoted_on}</Badge>}
                  </div></div>
                <div className="flex flex-wrap gap-2">
                  {!frozen && <button className={button} onClick={() => onEdit({ doc, meta: structuredClone(meta), body: doc.body })}>Modifica diagramma</button>}
                  {meta.scenario === "as-is" && <button className={button} onClick={() => onEdit({ meta: propose(meta, ids), body: doc.body })}>Crea alternativa TO-BE</button>}
                  {meta.scenario === "as-is" && !meta.snapshot_of && <button className={button} disabled={busy} onClick={snapshot}>Congela snapshot</button>}
                  {meta.scenario === "to-be" && (meta.branch_status ?? "active") === "active" && <button className={button} disabled={busy} onClick={() => setConfirmPromote(true)}>Promuovi a AS-IS…</button>}
                  <button className={button} onClick={() => setDialog("config")}>Genera configurazioni</button>
                  <button className={button} disabled={busy} onClick={() => exportAs("svg")}>SVG…</button>
                  <button className={button} disabled={busy} onClick={() => exportAs("png")}>PNG…</button>
                </div>
              </div>
              {confirmPromote && <div role="alertdialog" aria-label="Conferma promozione" className="my-3 rounded border border-amber-300 bg-amber-50 p-4 text-sm">
                <p className="font-semibold">Promuovere «{doc.title}» a nuova AS-IS?</p>
                <ul className="mt-2 list-disc pl-5">
                  <li>Richiede: data di implementazione {meta.implemented_on ?? <strong>mancante</strong>}, verifica sull'infrastruttura reale {meta.verified_on ?? <strong>mancante</strong>}, un ADR accettato che citi questa proposta.</li>
                  <li>L'AS-IS attuale viene prima congelata in uno snapshot; le altre alternative passano su quello snapshot.</li>
                  <li>La proposta diventa storia in sola lettura. Stratum aggiorna solo i file del workspace: nessuna modifica all'infrastruttura.</li>
                </ul>
                <div className="mt-3 flex gap-2"><button className="rounded bg-teal-700 px-3 py-1.5 text-white disabled:opacity-40" disabled={busy} onClick={promote}>Conferma promozione</button><button className={button} onClick={() => setConfirmPromote(false)}>Annulla</button></div>
              </div>}
              {meta.baseline && <p className="mb-2 text-sm text-stone-600">Baseline: <button onClick={() => onOpen(meta.baseline!)} className="text-teal-700 underline">{meta.baseline}</button></p>}
              <div className="flex gap-1" role="tablist" aria-label="Vista architettura">
                {(["diagram", "review", "compare", "validation"] as const).map((t) => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`rounded-t px-3 py-2 text-sm ${tab === t ? "bg-stone-200 font-semibold" : "text-stone-600"}`}>{t === "diagram" ? "Diagramma" : t === "review" ? "Review contestuale" : t === "compare" ? "Confronto con la baseline" : "Validation Lab"}</button>)}
              </div>
            </div>
            {tab === "diagram" && <>
              <div className="flex flex-wrap items-center gap-2 border-b border-stone-200 bg-white px-5 py-2">
                <div className="relative flex items-center">
                  <Search aria-hidden size={13} className="pointer-events-none absolute left-2 text-stone-500" />
                  <input
                    aria-label="Cerca nel diagramma"
                    placeholder="Cerca nel diagramma…"
                    className="w-48 rounded border border-stone-300 bg-white py-1 pr-10 pl-7 text-xs"
                    value={diagramQuery}
                    onChange={(e) => { setDiagramQuery(e.target.value); setMatchCursor(0); }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && matches.length > 0) {
                        e.preventDefault();
                        const idx = matchCursor % matches.length;
                        const hit = matches[idx];
                        setNodeId(hit.id);
                        setFocusTarget({ ids: [hit.id], nonce: Date.now() });
                        setMatchCursor((idx + 1) % matches.length);
                      } else if (e.key === "Escape" && diagramQuery) {
                        setDiagramQuery("");
                      }
                    }}
                  />
                  {diagramQuery.trim() && (
                    <span className="pointer-events-none absolute right-2 text-[10px] font-medium text-stone-500">
                      {matches.length ? `${(matchCursor % matches.length) + 1}/${matches.length}` : "0"}
                    </span>
                  )}
                </div>
                <button className={`${button} inline-flex items-center gap-1`} disabled={!nodeId} onClick={() => nodeId && setFocusTarget({ ids: [nodeId], nonce: Date.now() })} title="Centra sull'elemento selezionato">
                  <Crosshair aria-hidden size={14} />Centra
                </button>
                <button className={`${button} inline-flex items-center gap-1`} disabled={meta.nodes.length === 0} onClick={() => setFitNonce((n) => n + 1)} title="Adatta il diagramma alla vista">
                  <Maximize2 aria-hidden size={14} />Adatta vista
                </button>
                <label className="ml-auto flex items-center gap-2 text-xs text-stone-600">Dettaglio elementi
                  <select className="rounded border border-stone-300 bg-white px-2 py-1 text-sm" value={density} onChange={(e) => setDensity(e.target.value as NodeDensity)}>
                    {Object.entries(DENSITY_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </label>
              </div>
              <div className="h-[460px] min-h-80 shrink-0 border-b border-stone-200"><ArchitectureCanvas key={doc.id + doc.revision} meta={meta} components={components} signals={signals} selected={nodeId} onPick={setNodeId} impact={impact} density={density} matchedIds={matchedIds} focusTarget={focusTarget} fitNonce={fitNonce} /></div>
              <div className="px-5 py-4">
                <label className="text-sm">Dettaglio elemento <select aria-label="Dettaglio elemento" className="ml-2 rounded border border-stone-300 px-2 py-1" value={nodeId ?? ""} onChange={(e) => setNodeId(e.target.value)}><option value="">Seleziona dal canvas o dalla lista</option>{meta.nodes.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}{!!meta.groups?.length && <optgroup label="Gruppi">{meta.groups.map((g) => <option key={g.id} value={g.id}>{g.name} ({GROUP_LABEL[g.kind]})</option>)}</optgroup>}</select></label>
                {group && <div className="mt-3 rounded border border-stone-200 bg-white p-3 text-sm" aria-label="Dettaglio gruppo selezionato">
                  <strong>{group.name}</strong> · {GROUP_LABEL[group.kind]}{groupChain(meta, group.parent).length > 0 && <> · in {groupChain(meta, group.parent).map((g) => meta.groups!.find((x) => x.id === g)!.name).join(" › ")}</>}
                  <p className="mt-1">{nodesInGroup(meta, group.id).length} elementi: {nodesInGroup(meta, group.id).map((n) => n.name).join(", ") || "nessuno"}.</p>
                  <div className="mt-2"><button className={button} aria-pressed={impactOf === group.id} onClick={() => setImpactOf(impactOf === group.id ? null : group.id)}>{impactOf === group.id ? "Nascondi guasto del gruppo" : "Simula guasto del gruppo"}</button></div>
                  {impactOf === group.id && impact && <div className="mt-3" aria-label="Blast radius">
                    <p className="text-xs text-stone-600">Se «{group.name}» non è disponibile cadono i suoi elementi e, secondo le relazioni modellate, chi ne dipende. Monitoraggio, backup, deployment e gestione non propagano il guasto.</p>
                    {impact.depth.size === 0 ? <p className="mt-1 text-sm">Nessun elemento esterno dipende dal gruppo.</p> : <ul className="mt-1 list-disc pl-5">{[...impact.depth].sort((a, b) => a[1] - b[1]).map(([nid, d]) => <li key={nid}>{meta.nodes.find((n) => n.id === nid)?.name ?? nid} · {d === 1 ? "diretto" : `livello ${d}`}</li>)}</ul>}
                  </div>}
                </div>}
                {node && <div className="mt-3 rounded border border-stone-200 bg-white p-3 text-sm" aria-label="Dettaglio elemento selezionato">
                  <strong>{node.name}</strong> · {(node.component && components.get(node.component)?.title) || ELEMENT_LABEL[node.element_type]} · {node.technology || "Tecnologia non specificata"}
                  <p className="mt-1">{node.description}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {node.asset_id && <button className={button} onClick={() => onOpen(node.asset_id!)}>Apri asset {node.asset_id}</button>}
                    <button className={button} aria-pressed={impactOf === node.id} onClick={() => setImpactOf(impactOf === node.id ? null : node.id)}>{impactOf === node.id ? "Nascondi blast radius" : "Blast radius"}</button>
                    {(node.asset_id || (node.component && components.get(node.component)?.commands.length)) && <button className={button} onClick={commands}>Comandi operativi →</button>}
                  </div>
                  {impactOf === node.id && impact && <div className="mt-3" aria-label="Blast radius">
                    <p className="text-xs text-stone-600">Se «{node.name}» non è disponibile: elementi che ne dipendono, direttamente o a catena, secondo le relazioni modellate. Monitoraggio, backup e deployment non propagano il guasto. Un elemento non modellato non compare.</p>
                    {impact.depth.size === 0 ? <p className="mt-1 text-sm">Nessun elemento dipende da questo nella vista.</p> : <ul className="mt-1 list-disc pl-5">{[...impact.depth].sort((a, b) => a[1] - b[1]).map(([nid, d]) => <li key={nid}>{meta.nodes.find((n) => n.id === nid)?.name ?? nid} · {d === 1 ? "diretto" : `livello ${d}`}</li>)}</ul>}
                  </div>}
                  <dl className="mt-2 grid grid-cols-2 gap-1">{[...Object.entries(node.properties ?? {}).map(([k, v]) => [components.get(node.component ?? "")?.properties.find((p) => p.key === k)?.label ?? k, v] as const), ...Object.entries(node.facts ?? {}).map(([k, v]) => [FIELD_LABEL[k] ?? k, v] as const)].map(([k, v]) => <div key={k}><dt className="inline text-stone-500">{k}: </dt><dd className="inline">{valueText(v)}</dd></div>)}</dl>
                </div>}
                <p className="my-3 text-xs text-stone-500">Legenda: persona = attore; sistema = confine; container C4 = applicazione o archivio; componente = modulo. Frecce: «usa / dipende da». Tratteggio: collegamenti asincroni o fuori banda (messaging, replica, backup, monitoraggio, telemetria, controllo). La legenda nel diagramma elenca i tipi presenti e permette di nasconderli. Riquadri tratteggiati: gruppi (cloud, cluster, namespace…). I fatti dichiarati non attestano un test riuscito in produzione.</p>
                {meta.relationships.some((r) => r.kind) && <table className="mb-4 w-full text-left text-xs"><caption className="mb-1 text-left text-sm font-semibold">Relazioni</caption><thead><tr className="border-b border-stone-200"><th className="p-1">Da</th><th className="p-1">A</th><th className="p-1">Tipo</th><th className="p-1">Protocollo</th><th className="p-1">Cifratura</th><th className="p-1">Criticità</th><th className="p-1">Provenienza</th></tr></thead><tbody>{meta.relationships.map((r) => <tr key={r.id} className="border-b border-stone-100"><td className="p-1">{meta.nodes.find((n) => n.id === r.source)?.name}</td><td className="p-1">{meta.nodes.find((n) => n.id === r.target)?.name}</td><td className="p-1">{r.kind ? RELATION_LABEL[r.kind] : "—"}</td><td className="p-1">{[r.protocol ?? r.technology, r.port].filter(Boolean).join(":") || "—"}</td><td className="p-1">{r.encrypted === undefined ? "Non dichiarata" : r.encrypted ? "TLS" : "Non cifrata"}</td><td className="p-1">{r.criticality ?? "—"}</td><td className="p-1">{r.evidence ? EVIDENCE_LABEL[r.evidence] : "—"}{r.note ? ` · ${r.note}` : ""}</td></tr>)}</tbody></table>}
                <Markdown text={doc.body} />
              </div>
            </>}
            {tab === "review" && <section className="space-y-3 p-5" aria-label="Risultati review">
              <p className="text-sm text-stone-600">Contesto: {meta.environment} · criticità {meta.criticality}. Regole su fatti dichiarati, proprietà dei componenti e inventario collegato; nessun controllo live. Informazioni mancanti richiedono verifica.</p>
              {findings === null && !error && <LoadingState label="Review in corso…" />}
              {findings?.length === 0 && <p>Nessun rilievo con queste regole. Non equivale a una certificazione di affidabilità.</p>}
              {findings?.map((f) => <FindingCard key={f.node_id + f.rule + (f.relationship_id ?? "")} f={f} meta={meta} onNode={(n) => { setNodeId(n); setTab("diagram"); }} />)}
            </section>}
            {tab === "compare" && <section className="space-y-3 p-5" aria-label="Confronto semantico">
              {!meta.baseline ? <p className="text-stone-600">Crea un'alternativa TO-BE da una vista AS-IS o da uno snapshot per confrontarle.</p> : <>
                <p className="text-sm text-stone-600">Confronto fra file salvati, per id stabile. Posizioni e ordine degli elementi esclusi. Nel diagramma: <strong>+</strong> aggiunto (bordo pieno), <strong>~</strong> modificato (tratteggio), <strong>−</strong> rimosso (puntinato, attenuato).</p>
                {comparison === null && !error && <LoadingState label="Confronto in corso…" />}
                {overlay && <div className="h-[380px] rounded border border-stone-200" aria-label="Diagramma delle differenze"><ArchitectureCanvas key={`diff-${doc.id}-${doc.revision}`} meta={overlay.meta} components={components} marks={overlay.marks} /></div>}
                {comparison && <div className="grid gap-3 md:grid-cols-2">
                  <section aria-label="Rischi introdotti"><h3 className="mb-2 text-sm font-semibold">Rischi introdotti ({comparison.introduced.length})</h3>{comparison.introduced.length ? <div className="space-y-2">{comparison.introduced.map((f) => <FindingCard key={f.node_id + f.rule + (f.relationship_id ?? "")} f={f} meta={overlay?.meta ?? meta} onNode={(n) => { setNodeId(n); setTab("diagram"); }} />)}</div> : <p className="text-sm text-stone-500">Nessuno con le regole correnti.</p>}</section>
                  <section aria-label="Rischi mitigati"><h3 className="mb-2 text-sm font-semibold">Rischi mitigati ({comparison.resolved.length})</h3>{comparison.resolved.length ? <div className="space-y-2">{comparison.resolved.map((f) => <FindingCard key={f.node_id + f.rule + (f.relationship_id ?? "")} f={f} meta={overlay?.meta ?? meta} onNode={(n) => { setNodeId(n); setTab("diagram"); }} />)}</div> : <p className="text-sm text-stone-500">Nessuno con le regole correnti.</p>}</section>
                </div>}
                {comparison?.changes.length === 0 && <p>Nessuna differenza semantica.</p>}
                {comparison?.changes.map((c) => <div key={c.scope + c.id} className="rounded border border-stone-200 bg-white p-3 text-sm"><Badge>{CHANGE[c.change]}</Badge> <strong>{c.scope === "node" ? "Elemento" : c.scope === "relationship" ? "Relazione" : c.scope === "group" ? "Gruppo" : "Contesto"} {c.id}</strong>
                  <table className="mt-3 w-full table-fixed text-left text-xs"><thead><tr className="border-b border-stone-200"><th className="w-1/4 p-2">Campo</th><th className="p-2">Baseline</th><th className="p-2">TO-BE</th></tr></thead><tbody>{(c.fields.length ? c.fields : Object.keys(c.after ?? c.before ?? {}).filter((k) => k !== "id")).map((field) => <tr key={field} className="border-b border-stone-100 align-top"><th className="p-2 font-medium">{FIELD_LABEL[field] ?? field}</th>{([c.before, c.after] as const).map((side, i) => <td key={i} className="p-2 break-words whitespace-pre-wrap">{side === null ? "—" : (field === "source" || field === "target") && typeof side[field] === "string" ? (overlay?.meta ?? meta).nodes.find((n) => n.id === side[field])?.name ?? String(side[field]) : valueText(side[field])}</td>)}</tr>)}</tbody></table>
                </div>)}
              </>}
            </section>}
            {/* Kept mounted while the view stays selected: a run survives tab changes. */}
            <div hidden={tab !== "validation"}><ValidationLab key={doc.id} doc={doc} onStatus={onStatus} onOpenReport={onSelect} refresh={refresh} /></div>
          </>}
        </main>
      </div>
      {dialog === "config" && doc && <ConfigStudio id={doc.id} title={doc.title} onClose={() => setDialog(null)} onReveal={(p) => { setDialog(null); onInfrastructure(p); }} onImportDraft={(d) => { setDialog(null); onEdit({ meta: { ...d.meta, id: freeId("arch", ids) }, body: d.body }); }} />}
      {dialog === "import" && <ImportModel onClose={() => setDialog(null)} onDraft={(d) => { setDialog(null); onEdit({ meta: { ...d.meta, id: freeId("arch", ids) }, body: d.body }); }} />}
    </div>
  );
}

export function Decisions({ selected, onSelect, onOpen, onEdit, refresh }: {
  selected: string | null; onSelect: (id: string) => void; onOpen: (id: string) => void;
  onEdit: (kind: EditableKind, doc: Doc | undefined, ids: string[]) => void; refresh: unknown;
}) {
  const [list, setList] = useState<Summary[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    api.docList("adr").then((v) => { if (active) setList(v); }, (e) => { if (active) setError(errorText(e)); });
    return () => { active = false; };
  }, [refresh]);
  const id = selected ?? list[0]?.id;
  const current = list.find((d) => d.id === id);
  const refs = [current?.meta.architectures, current?.meta.assets].flatMap((a) => Array.isArray(a) ? a as string[] : []);
  if (typeof current?.meta.superseded_by === "string") refs.push(current.meta.superseded_by);
  return <div className="flex h-full flex-col">
    <header className="flex items-center justify-between border-b border-stone-200 bg-white px-5 py-3"><div><h1 className="font-semibold">Decisioni architetturali</h1><p className="text-xs text-stone-500">ADR: contesto, decisione, alternative e conseguenze</p></div><button className={button} onClick={() => onEdit("adr", undefined, list.map((d) => d.id))}>Nuovo ADR</button></header>
    {error && <p role="alert" className="p-4 text-red-800">{error}</p>}
    <div className="flex min-h-0 flex-1"><aside className="w-64 shrink-0 overflow-y-auto border-r border-stone-200 bg-white py-2">{list.map((d) => <button key={d.id} onClick={() => onSelect(d.id)} className={`block w-full px-4 py-3 text-left text-sm ${d.id === id ? "bg-teal-50" : "hover:bg-stone-100"}`}><strong>{d.id}</strong> · {d.title}<p className="text-xs text-stone-500">{String(d.meta.status)}</p></button>)}{!list.length && <p className="p-4 text-sm text-stone-500">Nessuna decisione registrata.</p>}</aside><main className="min-w-0 flex-1 overflow-y-auto">{id && <DocView id={id} onOpen={onOpen} onEdit={(d) => onEdit("adr", d, list.map((x) => x.id))} refresh={refresh}>{refs.length > 0 && <div className="my-4 flex flex-wrap gap-2">{[...new Set(refs)].map((ref) => <button key={ref} className="text-sm text-teal-700 underline" onClick={() => onOpen(ref)}>{ref}</button>)}</div>}</DocView>}</main></div>
  </div>;
}
