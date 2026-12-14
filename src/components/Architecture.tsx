import { useEffect, useState } from "react";
import { api, errorText } from "../api";
import { demoArchitecture, ELEMENT_LABEL, LEVEL_LABEL, newArchitecture, propose, type ArchitectureChange, type ArchitectureMeta, type Finding } from "../lib/architecture";
import type { EditableKind } from "../lib/editor";
import type { Doc, Summary } from "../types";
import { ArchitectureCanvas } from "./ArchitectureCanvas";
import type { ArchitectureDraft } from "./ArchitectureEditor";
import { Badge, DocView } from "./DocView";
import { Markdown } from "./Markdown";

const button = "rounded border border-stone-300 bg-white px-3 py-1.5 text-sm hover:border-teal-700 disabled:opacity-40";
const SEVERITY: Record<string, string> = { critical: "Critica", high: "Alta", medium: "Media", low: "Bassa", info: "Da verificare" };
const EVIDENCE: Record<string, string> = { declared: "Dichiarata", detected: "Rilevata", "to-verify": "Da verificare", missing: "Mancante" };
const CHANGE = { added: "Aggiunto", removed: "Rimosso", changed: "Modificato" };
const FIELD_LABEL: Record<string, string> = { name: "Nome", element_type: "Tipo C4", technology: "Tecnologia", description: "Descrizione", asset_id: "Asset", facts: "Fatti di progetto", source: "Origine", target: "Destinazione", label: "Etichetta", environment: "Ambiente", criticality: "Criticità", body: "Contesto", asset_type: "Tipo operativo", replicas: "Istanze", resource_limits: "Resource limits", exposure: "Esposizione", auth: "Autenticazione", owner_team: "Team", last_restore_test: "Restore test", quality_gate: "Quality Gate" };
function valueText(value: unknown): string {
  if (value === undefined || value === null || value === "") return "Non dichiarato";
  if (typeof value === "boolean") return value ? "Sì" : "No";
  if (Array.isArray(value)) return value.map(valueText).join(", ");
  if (typeof value === "object") return Object.entries(value).map(([k, v]) => `${FIELD_LABEL[k] ?? k}: ${valueText(v)}`).join("\n");
  return String(value);
}

export function Architecture({ selected, onSelect, onOpen, onEdit, refresh }: {
  selected: string | null; onSelect: (id: string) => void; onOpen: (id: string) => void;
  onEdit: (draft: ArchitectureDraft) => void; refresh: unknown;
}) {
  const [list, setList] = useState<Summary[]>([]);
  const [doc, setDoc] = useState<Doc | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"diagram" | "review" | "compare">("diagram");
  const [nodeId, setNodeId] = useState<string | null>(null);
  const [findings, setFindings] = useState<Finding[] | null>(null);
  const [changes, setChanges] = useState<ArchitectureChange[] | null>(null);
  const id = selected ?? list[0]?.id;
  useEffect(() => {
    let active = true;
    api.docList("architecture").then((v) => { if (active) setList(v); }, (e) => { if (active) setError(errorText(e)); });
    return () => { active = false; };
  }, [refresh]);
  useEffect(() => {
    let active = true;
    setDoc(null); setNodeId(null); setError(null); setFindings(null); setChanges(null); setTab("diagram");
    if (id) api.docGet(id).then((d) => { if (active) setDoc(d); }, (e) => { if (active) setError(errorText(e)); });
    return () => { active = false; };
  }, [id, refresh]);
  useEffect(() => {
    let active = true;
    setError(null);
    if (doc && tab === "review") {
      setFindings(null);
      api.architectureReview(doc.meta as ArchitectureMeta).then((f) => { if (active) setFindings(f); }, (e) => { if (active) setError(errorText(e)); });
    }
    if (doc && tab === "compare" && doc.meta.baseline) {
      setChanges(null);
      api.architectureCompare(doc.id).then((c) => { if (active) setChanges(c); }, (e) => { if (active) setError(errorText(e)); });
    }
    return () => { active = false; };
  }, [doc, tab]);
  const meta = doc?.meta as ArchitectureMeta | undefined;
  const node = meta?.nodes.find((n) => n.id === nodeId);
  const ids = list.map((a) => a.id);
  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 bg-white px-5 py-3">
        <div><h1 className="font-semibold">Architecture Studio</h1><p className="text-xs text-stone-500">C4: contesto, applicazioni e componenti · AS-IS / TO-BE</p></div>
        <div className="flex gap-2"><button className={button} onClick={() => onEdit({ meta: demoArchitecture(ids), body: "## Scenario dimostrativo\n\nDati inventati per esercitare la review. Non rappresentano infrastrutture reali.\n" })}>Crea demo</button><button className={button} onClick={() => onEdit({ meta: newArchitecture(ids), body: "## Contesto\n\n" })}>Nuova architettura</button></div>
      </header>
      <div className="flex min-h-0 flex-1">
        <aside className="w-56 shrink-0 overflow-y-auto border-r border-stone-200 bg-white py-2" aria-label="Architetture">
          {list.map((a) => <button key={a.id} onClick={() => { onSelect(a.id); setTab("diagram"); }} className={`block w-full px-4 py-3 text-left text-sm ${a.id === id ? "bg-teal-50 text-teal-900" : "hover:bg-stone-100"}`}><div className="font-medium">{a.title}</div><div className="mt-1 text-xs text-stone-500">{a.meta.scenario === "as-is" ? "AS-IS" : "TO-BE"} · {LEVEL_LABEL[a.meta.level as ArchitectureMeta["level"]]}</div></button>)}
          {!list.length && <p className="px-4 py-3 text-sm text-stone-500">Nessuna vista. Crea un diagramma o prova la demo.</p>}
        </aside>
        <main className="flex min-w-0 flex-1 flex-col overflow-y-auto">
          {error && <p role="alert" className="bg-red-50 px-5 py-3 text-sm text-red-800">{error}</p>}
          {doc && meta && <>
            <div className="border-b border-stone-200 px-5 pt-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div><div className="text-xs text-stone-500">{doc.id} · {meta.environment}</div><h2 className="text-xl font-semibold">{doc.title}</h2><div className="my-2 flex gap-2"><Badge>{meta.scenario.toUpperCase()}</Badge><Badge>{LEVEL_LABEL[meta.level]}</Badge><Badge>{meta.nodes.length} elementi</Badge></div></div>
                <div className="flex flex-wrap gap-2"><button className={button} onClick={() => onEdit({ doc, meta: structuredClone(meta), body: doc.body })}>Modifica diagramma</button>{meta.scenario === "as-is" && <button className={button} onClick={() => onEdit({ meta: propose(meta, ids), body: doc.body })}>Crea proposta TO-BE</button>}</div>
              </div>
              {meta.baseline && <p className="mb-2 text-sm text-stone-600">Baseline: <button onClick={() => onOpen(meta.baseline!)} className="text-teal-700 underline">{meta.baseline}</button></p>}
              <div className="flex gap-1" role="tablist" aria-label="Vista architettura">
                {(["diagram", "review", "compare"] as const).map((t) => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`rounded-t px-3 py-2 text-sm ${tab === t ? "bg-stone-200 font-semibold" : "text-stone-600"}`}>{t === "diagram" ? "Diagramma" : t === "review" ? "Review contestuale" : "Confronto AS-IS / TO-BE"}</button>)}
              </div>
            </div>
            {tab === "diagram" && <>
              <div className="h-[420px] min-h-80 shrink-0 border-b border-stone-200"><ArchitectureCanvas key={doc.id + doc.revision} meta={meta} selected={nodeId} onPick={setNodeId} /></div>
              <div className="px-5 py-4">
                <label className="text-sm">Dettaglio elemento <select aria-label="Dettaglio elemento" className="ml-2 rounded border border-stone-300 px-2 py-1" value={nodeId ?? ""} onChange={(e) => setNodeId(e.target.value)}><option value="">Seleziona dal canvas o dalla lista</option>{meta.nodes.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}</select></label>
                {node && <div className="mt-3 rounded border border-stone-200 bg-white p-3 text-sm"><strong>{node.name}</strong> · {ELEMENT_LABEL[node.element_type]} · {node.technology || "Tecnologia non specificata"}<p className="mt-1">{node.description}</p>{node.asset_id && <button className="mt-2 text-teal-700 underline" onClick={() => onOpen(node.asset_id!)}>Apri asset {node.asset_id}</button>}<dl className="mt-2 grid grid-cols-2 gap-1">{Object.entries(node.facts ?? {}).map(([k, v]) => <div key={k}><dt className="inline text-stone-500">{FIELD_LABEL[k] ?? k}: </dt><dd className="inline">{valueText(v)}</dd></div>)}</dl></div>}
                <p className="my-3 text-xs text-stone-500">Legenda: persona = attore; sistema = confine applicativo; container C4 = applicazione o archivio; componente = modulo. Frecce: dipendenze dirette, etichetta e protocollo. I fatti dichiarati non attestano un test riuscito in produzione.</p>
                <Markdown text={doc.body} />
              </div>
            </>}
            {tab === "review" && <section className="space-y-3 p-5" aria-label="Risultati review">
              <p className="text-sm text-stone-600">Contesto: {meta.environment} · criticità {meta.criticality}. Regole su fatti dichiarati e inventario collegato; nessun controllo live. Informazioni mancanti richiedono verifica.</p>
              {findings === null && !error && <p role="status">Review in corso…</p>}
              {findings?.length === 0 && <p>Nessun rilievo con queste regole. Non equivale a una certificazione di affidabilità.</p>}
              {findings?.map((f) => <article key={f.node_id + f.rule} className="rounded border border-stone-200 bg-white p-4"><div className="flex flex-wrap gap-2"><Badge className={f.severity === "critical" || f.severity === "high" ? "bg-red-100 text-red-800" : "bg-amber-50 text-amber-900"}>{SEVERITY[f.severity]}</Badge><strong className="text-sm">{f.title}</strong><button className="text-sm text-teal-700 underline" onClick={() => { setNodeId(f.node_id); setTab("diagram"); }}>{meta.nodes.find((n) => n.id === f.node_id)?.name ?? f.node_id}</button></div><p className="mt-2 text-sm">{f.detail}</p><p className="mt-2 text-xs text-stone-500">Evidenza: {EVIDENCE[f.evidence] ?? f.evidence} · regola {f.rule}</p></article>)}
            </section>}
            {tab === "compare" && <section className="space-y-3 p-5" aria-label="Confronto semantico">
              {!meta.baseline ? <p className="text-stone-600">Crea una proposta TO-BE da una vista AS-IS per confrontarle.</p> : <>
                <p className="text-sm text-stone-600">Confronto fra file salvati, per id stabile. Posizioni e ordine degli elementi esclusi.</p>
                {changes === null && !error && <p role="status">Confronto in corso…</p>}
                {changes?.length === 0 && <p>Nessuna differenza semantica.</p>}
                {changes?.map((c) => <div key={c.scope + c.id} className="rounded border border-stone-200 bg-white p-3 text-sm"><Badge>{CHANGE[c.change]}</Badge> <strong>{c.scope === "node" ? "Elemento" : c.scope === "relationship" ? "Relazione" : "Contesto"} {c.id}</strong>
                  <table className="mt-3 w-full table-fixed text-left text-xs"><thead><tr className="border-b border-stone-200"><th className="w-1/4 p-2">Campo</th><th className="p-2">AS-IS</th><th className="p-2">TO-BE</th></tr></thead><tbody>{(c.fields.length ? c.fields : Object.keys(c.after ?? c.before ?? {}).filter((k) => k !== "id")).map((field) => <tr key={field} className="border-b border-stone-100 align-top"><th className="p-2 font-medium">{FIELD_LABEL[field] ?? field}</th>{([c.before, c.after] as const).map((side, i) => <td key={i} className="p-2 break-words whitespace-pre-wrap">{side === null ? "—" : (field === "source" || field === "target") && typeof side[field] === "string" ? meta.nodes.find((n) => n.id === side[field])?.name ?? String(side[field]) : valueText(side[field])}</td>)}</tr>)}</tbody></table>
                </div>)}
              </>}
            </section>}
          </>}
        </main>
      </div>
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
