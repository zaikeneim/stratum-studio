import { cloneElement, isValidElement, useEffect, useMemo, useRef, useState } from "react";
import { api, errorText } from "../api";
import { ASSET_TYPE_LABEL, CRITICALITY_LABEL, localToday } from "../lib/editor";
import { addComponent, BRANCH_LABEL, ELEMENT_LABEL, ELEMENTS, freeId, historyOf, LEVEL_LABEL, reconnectRelationship, record, redo, RELATION_HINT, RELATION_LABEL, removeNode, removeRelationship, reverseRelationship, undo, type ArchitectureMeta, type C4Node, type C4Relationship, type DesignFacts, type PaletteCategory, type PaletteComponent, type PaletteProperty, type RelationKind } from "../lib/architecture";
import type { Doc, Status, Summary } from "../types";
import { ArchitectureCanvas } from "./ArchitectureCanvas";

export interface ArchitectureDraft { doc?: Doc; meta: ArchitectureMeta; body: string }
const input = "mt-1 w-full rounded border border-stone-300 bg-white px-2 py-1.5 text-sm";
const button = "rounded border border-stone-300 bg-white px-3 py-1.5 text-sm hover:border-teal-700 disabled:opacity-40";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block text-xs font-medium text-stone-600">{label}{isValidElement(children) ? cloneElement(children as React.ReactElement<{ "aria-label"?: string }>, { "aria-label": label }) : children}</label>;
}

function PropertyInput({ p, value, onChange }: { p: PaletteProperty; value: string | number | boolean | undefined; onChange: (v: string | number | boolean | undefined) => void }) {
  if (p.type === "bool") return <Field label={p.label}><select className={input} value={value === undefined ? "" : String(value)} onChange={(e) => onChange(e.target.value === "" ? undefined : e.target.value === "true")}><option value="">Non dichiarato</option><option value="true">Sì</option><option value="false">No</option></select></Field>;
  if (p.type === "enum") return <Field label={p.label}><select className={input} value={String(value ?? "")} onChange={(e) => onChange(e.target.value || undefined)}><option value="">Non dichiarato</option>{p.options!.map((o) => <option key={o}>{o}</option>)}</select></Field>;
  if (p.type === "number") return <Field label={p.label}><input className={input} type="number" min={p.min} max={p.max} value={value === undefined ? "" : String(value)} onChange={(e) => onChange(e.target.value === "" ? undefined : Number(e.target.value))} /></Field>;
  return <Field label={p.label}><input className={input} value={String(value ?? "")} onChange={(e) => onChange(e.target.value || undefined)} /></Field>;
}

function Palette({ categories, onAdd }: { categories: PaletteCategory[]; onAdd: (c: PaletteComponent) => void }) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  return <section aria-label="Palette componenti" className="space-y-2">
    <h2 className="text-sm font-semibold">Palette</h2>
    <input aria-label="Cerca nella palette" placeholder="Cerca: postgres, ingress, eks…" className={input} value={query} onChange={(e) => setQuery(e.target.value)} />
    {categories.map((cat) => {
      const items = cat.components.filter((c) => !q || `${c.title} ${c.technology} ${c.id}`.toLowerCase().includes(q));
      if (!items.length) return null;
      return <details key={cat.category} open={!!q} className="rounded border border-stone-200 bg-white">
        <summary className="cursor-pointer px-2 py-1 text-xs font-medium text-stone-600">{cat.title} ({items.length})</summary>
        <ul className="pb-1">{items.map((c) => <li key={c.id}><button className="w-full px-2 py-0.5 text-left text-xs hover:bg-teal-50" title={c.description ?? c.technology} onClick={() => onAdd(c)}>+ {c.title}</button></li>)}</ul>
      </details>;
    })}
  </section>;
}

export function ArchitectureEditor({ draft, onCancel, onSaved }: { draft: ArchitectureDraft; onCancel: () => void; onSaved: (id: string, status: Status) => void }) {
  const [history, setHistory] = useState(() => historyOf(draft.meta));
  const meta = history.present;
  /** Every change goes through the undo history; `key` merges continuous edits into one step. */
  const setMeta = (next: ArchitectureMeta | ((m: ArchitectureMeta) => ArchitectureMeta), key?: string) =>
    setHistory((h) => record(h, typeof next === "function" ? next(h.present) : next, key));
  const [palette, setPalette] = useState<PaletteCategory[]>([]);
  const components = useMemo(() => new Map(palette.flatMap((c) => c.components).map((c) => [c.id, c])), [palette]);
  const [body, setBody] = useState(draft.body);
  const [assets, setAssets] = useState<Summary[]>([]);
  const [architectures, setArchitectures] = useState<Summary[]>([]);
  const [nodeId, setNodeId] = useState<string | null>(draft.meta.nodes[0]?.id ?? null);
  const [edgeId, setEdgeId] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [validating, setValidating] = useState(true);
  const [saving, setSaving] = useState(false);
  const [layouting, setLayouting] = useState(false);
  const [discard, setDiscard] = useState(false);
  /** Context menu of a relationship, at viewport coordinates. */
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const formRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const dirty = JSON.stringify(meta) !== JSON.stringify(draft.meta) || body !== draft.body;
  const node = meta.nodes.find((n) => n.id === nodeId);
  const edge = meta.relationships.find((r) => r.id === edgeId);
  const snapshot = useMemo(() => JSON.stringify(meta), [meta]);

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    formRef.current?.focus();
    let active = true;
    Promise.all([api.docList("asset"), api.docList("architecture"), api.paletteList()]).then(([a, d, p]) => {
      if (active) { setAssets(a); setArchitectures(d); setPalette(p); }
    }, (e) => { if (active) setError(errorText(e)); });
    return () => { active = false; previousFocus?.focus(); };
  }, []);
  useEffect(() => {
    let active = true;
    setValidating(true);
    const timer = setTimeout(() => api.docValidate(meta, body).then((errors) => {
      if (active) { setErrors(errors); setValidating(false); }
    }, (e) => { if (active) { setErrors([errorText(e)]); setValidating(false); } }), 200);
    return () => { active = false; clearTimeout(timer); };
  }, [meta, body]);
  useEffect(() => {
    const unload = (e: BeforeUnloadEvent) => { if (dirty || !draft.doc) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", unload);
    return () => window.removeEventListener("beforeunload", unload);
  }, [dirty, draft.doc]);

  const keyOf = (scope: string, patch: object) => `${scope}:${Object.keys(patch).join(",")}`;
  // Adding or removing elements is always its own undo step; field edits merge per field.
  const update = (patch: Partial<ArchitectureMeta>) => setMeta((m) => ({ ...m, ...patch }), "nodes" in patch || "relationships" in patch ? undefined : keyOf("doc", patch));
  /** Patch keys set to `undefined` are removed, so cleared fields do not reach the file. */
  const prune = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
  const updateNode = (patch: Partial<C4Node>) => setMeta((m) => ({ ...m, nodes: m.nodes.map((n) => n.id === nodeId ? prune({ ...n, ...patch }) : n) }), keyOf(`node:${nodeId}`, patch));
  const updateEdge = (patch: Partial<C4Relationship>) => setMeta((m) => ({ ...m, relationships: m.relationships.map((r) => r.id === edgeId ? prune({ ...r, ...patch }) : r) }), keyOf(`edge:${edgeId}`, patch));
  const fact = (key: keyof DesignFacts, value: unknown) => {
    if (!node) return;
    const facts = { ...node.facts };
    if (value === undefined) delete facts[key]; else facts[key] = value;
    setMeta((m) => ({ ...m, nodes: m.nodes.map((n) => n.id === node.id ? { ...n, facts } : n) }), `fact:${node.id}:${String(key)}`);
  };
  const property = (key: string, value: string | number | boolean | undefined) => {
    if (!node) return;
    const properties = { ...node.properties };
    if (value === undefined) delete properties[key]; else properties[key] = value;
    setMeta((m) => ({ ...m, nodes: m.nodes.map((n) => n.id === node.id ? prune({ ...n, properties: Object.keys(properties).length ? properties : undefined }) : n) }), `prop:${node.id}:${key}`);
  };
  const addFromPalette = (c: PaletteComponent) => {
    const added = addComponent(meta, c, { x: (meta.nodes.length % 4) * 360, y: Math.floor(meta.nodes.length / 4) * 200 });
    setMeta(added.meta); setNodeId(added.id); setEdgeId(null);
  };
  const component = node?.component ? components.get(node.component) : undefined;
  // Relationship actions shared by the canvas, the context menu and the side panel: each one is an undo step.
  const reverseEdge = (id: string) => setMeta((m) => reverseRelationship(m, id));
  const deleteEdge = (id: string) => { setMeta((m) => removeRelationship(m, id)); setEdgeId(null); setMenu(null); };
  const moveEdge = (id: string, end: "source" | "target", nodeTo: string) => setMeta((m) => {
    const r = m.relationships.find((x) => x.id === id);
    return r ? reconnectRelationship(m, id, end === "source" ? nodeTo : r.source, end === "target" ? nodeTo : r.target) : m;
  });
  const editEdge = (id: string) => { setEdgeId(id); setMenu(null); setTimeout(() => document.getElementById("relation-label")?.focus(), 0); };
  const menuEdge = menu ? meta.relationships.find((r) => r.id === menu.id) : undefined;
  useEffect(() => { if (menu) menuRef.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus(); }, [menu?.id, menu?.x, menu?.y]);
  // The editor is modal, and a click on the canvas leaves focus on the page body: listen on the window.
  useEffect(() => {
    if (!edgeId) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== "Delete" && e.key !== "Backspace") || editable(e.target) || e.defaultPrevented) return;
      e.preventDefault();
      deleteEdge(edgeId);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const editable = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
  const addNode = () => {
    const id = freeId("node", meta.nodes.map((n) => n.id));
    update({ nodes: [...meta.nodes, { id, name: "Nuovo elemento", element_type: meta.level === "context" ? "system" : meta.level, position: { x: meta.nodes.length * 80, y: meta.nodes.length * 60 } }] });
    setNodeId(id); setEdgeId(null);
  };
  const addEdge = () => {
    const id = freeId("rel", meta.relationships.map((r) => r.id));
    const source = nodeId && meta.nodes.some((n) => n.id === nodeId) ? nodeId : meta.nodes[0].id;
    update({ relationships: [...meta.relationships, { id, source, target: meta.nodes.find((n) => n.id !== source)!.id, label: "Usa" }] });
    setEdgeId(id);
  };
  const layout = async () => {
    setLayouting(true); setError(null);
    const original = snapshot;
    try {
      const { default: ELK } = await import("elkjs/lib/elk.bundled.js");
      const elk = new ELK();
      const result = await elk.layout({ id: "root", layoutOptions: { "elk.algorithm": "layered", "elk.direction": "RIGHT", "elk.spacing.nodeNode": "60", "elk.layered.spacing.nodeNodeBetweenLayers": "100" },
        children: meta.nodes.map((n) => ({ id: n.id, width: 220, height: 110 })),
        edges: meta.relationships.map((r) => ({ id: r.id, sources: [r.source], targets: [r.target] })),
      });
      setMeta((m) => JSON.stringify(m) !== original ? m : { ...m, nodes: m.nodes.map((n) => {
        const placed = result.children?.find((p) => p.id === n.id);
        return placed ? { ...n, position: { ...n.position, x: placed.x ?? 0, y: placed.y ?? 0 } } : n;
      }) });
    } catch (e) { setError(errorText(e)); } finally { setLayouting(false); }
  };
  const save = async () => {
    setSaving(true); setError(null);
    try {
      const [id, status] = await api.docSave({ original_id: draft.doc?.id ?? null, base_revision: draft.doc?.revision ?? null,
        meta, body, bump: null, note: null, today: localToday() });
      onSaved(id, status);
    } catch (e) { setError(errorText(e)); } finally { setSaving(false); }
  };
  const cancel = () => dirty && !discard ? setDiscard(true) : onCancel();
  return (
    <div ref={formRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Editor architettura" className="fixed inset-0 z-30 flex flex-col bg-stone-50 outline-none" onKeyDown={(e) => {
      if (e.key === "Escape" && menu) { e.stopPropagation(); setMenu(null); return; }
      if (e.key === "Escape" && !saving) { e.stopPropagation(); cancel(); }
      // Form fields keep their own text undo; elsewhere Ctrl+Z / Ctrl+Y act on the diagram.
      if ((e.ctrlKey || e.metaKey) && !editable(e.target)) {
        const k = e.key.toLowerCase();
        if (k === "z" && !e.shiftKey) { e.preventDefault(); setHistory(undo); }
        if (k === "y" || (k === "z" && e.shiftKey)) { e.preventDefault(); setHistory(redo); }
      }
      if (e.key === "Tab") {
        const controls = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]')).filter((el) => el.getClientRects().length > 0);
        const first = controls[0], last = controls[controls.length - 1];
        if (e.shiftKey && (document.activeElement === first || document.activeElement === e.currentTarget)) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
      }
    }}>
      <header className="flex items-center justify-between gap-3 border-b border-stone-200 bg-white px-5 py-3">
        <div><h1 className="font-semibold">{draft.doc ? "Modifica architettura" : "Nuova architettura"}</h1><p className="text-xs text-stone-500">Solo file locali · {dirty ? "Modifiche non salvate" : "Bozza"}</p></div>
        <div className="flex gap-2">
          {discard && <span className="self-center text-sm text-amber-800">Scartare le modifiche?</span>}
          <button className={button} onClick={cancel} disabled={saving}>{discard ? "Scarta modifiche" : "Annulla"}</button>
          <button className="rounded bg-teal-700 px-4 py-1.5 text-sm font-medium text-white disabled:opacity-40" onClick={save} disabled={saving || validating || errors.length > 0 || (!!draft.doc && !dirty)}>{saving ? "Salvataggio…" : "Salva architettura"}</button>
        </div>
      </header>
      {(error || errors.length > 0) && <div role="alert" className="max-h-28 overflow-y-auto border-b border-amber-200 bg-amber-50 px-5 py-2 text-sm text-red-800">{error}<ul>{errors.map((e) => <li key={e}>{e}</li>)}</ul></div>}
      <div className="flex min-h-0 flex-1">
        <aside className="w-64 shrink-0 space-y-3 overflow-y-auto border-r border-stone-200 p-4">
          <Field label="Id architettura"><input className={input} value={meta.id} readOnly={!!draft.doc} onChange={(e) => update({ id: e.target.value })} /></Field>
          <Field label="Titolo architettura"><input className={input} value={meta.title} onChange={(e) => update({ title: e.target.value })} /></Field>
          <Field label="Scenario"><select className={input} value={meta.scenario} onChange={(e) => { const m = { ...meta, scenario: e.target.value as ArchitectureMeta["scenario"] }; if (m.scenario === "as-is") delete m.baseline; setMeta(m); }}><option value="as-is">AS-IS</option><option value="to-be">TO-BE</option></select></Field>
          <Field label="Livello C4"><select className={input} value={meta.level} onChange={(e) => update({ level: e.target.value as ArchitectureMeta["level"] })}>{Object.entries(LEVEL_LABEL).map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></Field>
          <p className="text-xs text-stone-500">Contesto: persone e sistemi. Container: applicazioni e archivi dati, non container Docker. Componenti: moduli interni.</p>
          <Field label="Ambiente"><select className={input} value={meta.environment} onChange={(e) => update({ environment: e.target.value })}>{["lab", "dev", "staging", "prod"].map((v) => <option key={v}>{v}</option>)}</select></Field>
          <Field label="Criticità"><select className={input} value={meta.criticality} onChange={(e) => update({ criticality: e.target.value })}>{Object.entries(CRITICALITY_LABEL).map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></Field>
          {meta.scenario === "to-be" && <>
            <Field label="Stato della proposta"><select className={input} value={meta.branch_status ?? "active"} onChange={(e) => update({ branch_status: e.target.value as ArchitectureMeta["branch_status"] })}>{(["active", "archived", "rejected"] as const).map((v) => <option key={v} value={v}>{BRANCH_LABEL[v]}</option>)}</select></Field>
            <Field label="Implementata il"><input className={input} type="date" value={meta.implemented_on ?? ""} onChange={(e) => update({ implemented_on: e.target.value || undefined })} /></Field>
            <Field label="Verificata sull'infrastruttura reale il"><input className={input} type="date" value={meta.verified_on ?? ""} onChange={(e) => update({ verified_on: e.target.value || undefined })} /></Field>
            <p className="text-xs text-stone-500">Una proposta diventa la nuova AS-IS solo con «Promuovi»: richiede queste due date e un ADR accettato.</p>
          </>}
          {meta.scenario === "to-be" && <Field label="Baseline AS-IS"><select className={input} value={meta.baseline ?? ""} onChange={(e) => { const m = { ...meta }; if (e.target.value) m.baseline = e.target.value; else delete m.baseline; setMeta(m); }}><option value="">Nessuna</option>{architectures.filter((a) => a.id !== meta.id && a.meta.scenario === "as-is" && a.meta.level === meta.level).map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}</select></Field>}
          <Field label="Contesto Markdown"><textarea className={input} rows={6} value={body} onChange={(e) => setBody(e.target.value)} /></Field>
          <hr className="border-stone-200" />
          <Palette categories={palette} onAdd={addFromPalette} />
        </aside>
        <section className="flex min-w-0 flex-1 flex-col">
          <div className="flex flex-wrap gap-2 border-b border-stone-200 bg-white p-2">
            <button className={button} onClick={addNode}>Aggiungi elemento</button>
            <button className={button} onClick={addEdge} disabled={meta.nodes.length < 2}>Aggiungi relazione</button>
            <button className={button} onClick={layout} disabled={layouting || meta.nodes.length === 0 || errors.length > 0}>{layouting ? "Layout…" : "Layout automatico"}</button>
            <button className={button} onClick={() => setHistory(undo)} disabled={!history.past.length} title="Ctrl+Z">Annulla modifica</button>
            <button className={button} onClick={() => setHistory(redo)} disabled={!history.future.length} title="Ctrl+Y">Ripeti modifica</button>
          </div>
          <div className="min-h-0 flex-1"><ArchitectureCanvas meta={meta} onChange={setMeta} components={components} selected={nodeId} onPick={(id) => { setNodeId(id); setEdgeId(null); setMenu(null); }}
            selectedEdge={edgeId} onPickEdge={(id) => {
              setEdgeId(id);
              if (!id) setMenu(null);
              // A click on the SVG does not move focus out of a form field: blur it so Canc reaches the relationship.
              if (id && editable(document.activeElement)) (document.activeElement as HTMLElement).blur();
            }} onEdgeMenu={(id, x, y) => setMenu({ id, x, y })} onEdgeEdit={editEdge} /></div>
          <p className="border-t border-stone-200 px-3 py-2 text-xs text-stone-500">Trascina per spostare. Collega le maniglie per creare una relazione; trascina un'estremità di una freccia per riconnetterla. Clic su una freccia per selezionarla, doppio clic per modificarla, tasto destro per il menu, Canc per eliminarla. Ctrl+Z / Ctrl+Y annullano e ripetono.</p>
        </section>
        <aside className="w-72 shrink-0 space-y-4 overflow-y-auto border-l border-stone-200 bg-white p-4">
          <Field label="Elemento selezionato"><select className={input} value={nodeId ?? ""} onChange={(e) => { setNodeId(e.target.value); setEdgeId(null); }}><option value="">Nessuno</option>{meta.nodes.map((n) => <option key={n.id} value={n.id}>{n.name} ({n.id})</option>)}</select></Field>
          {node && <div className="space-y-3">
            <Field label="Nome elemento"><input className={input} value={node.name} onChange={(e) => updateNode({ name: e.target.value })} /></Field>
            <Field label="Tipo C4"><select className={input} value={node.element_type} onChange={(e) => updateNode({ element_type: e.target.value as C4Node["element_type"] })}>{ELEMENTS[meta.level].map((v) => <option key={v} value={v}>{ELEMENT_LABEL[v]}</option>)}</select></Field>
            <Field label="Componente palette"><select className={input} value={node.component ?? ""} onChange={(e) => updateNode({ component: e.target.value || undefined, properties: undefined })}><option value="">Nessuno (elemento C4 generico)</option>{palette.map((cat) => <optgroup key={cat.category} label={cat.title}>{cat.components.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</optgroup>)}</select></Field>
            <Field label="Tecnologia"><input className={input} value={node.technology ?? ""} onChange={(e) => updateNode({ technology: e.target.value })} /></Field>
            <Field label="Descrizione elemento"><textarea className={input} rows={2} value={node.description ?? ""} onChange={(e) => updateNode({ description: e.target.value })} /></Field>
            <Field label="Asset collegato"><select className={input} value={node.asset_id ?? ""} onChange={(e) => updateNode({ asset_id: e.target.value || undefined })}><option value="">Nessuno</option>{assets.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}</select></Field>
            {node.asset_id && <p className="text-xs text-stone-500">{node.asset_id}. Campi omessi ereditati dall'inventario; inventario non modificato.</p>}
            {component && component.properties.length > 0 && <section aria-label="Proprietà del componente" className="space-y-3">
              <h2 className="text-sm font-semibold">Proprietà {component.title}</h2>
              {component.properties.map((p) => <PropertyInput key={p.key} p={p} value={node.properties?.[p.key]} onChange={(v) => property(p.key, v)} />)}
            </section>}
            <h2 className="text-sm font-semibold">Fatti di progetto dichiarati</h2>
            <Field label="Tipo operativo"><select className={input} value={node.facts?.asset_type ?? ""} onChange={(e) => fact("asset_type", e.target.value || undefined)}><option value="">Da inventario / non dichiarato</option>{Object.entries(ASSET_TYPE_LABEL).map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></Field>
            <Field label="Istanze"><input className={input} type="number" min={1} max={100000} value={node.facts?.replicas ?? ""} onChange={(e) => fact("replicas", e.target.value === "" ? undefined : Number(e.target.value))} /></Field>
            <Field label="Resource limits"><select className={input} value={node.facts?.resource_limits === undefined ? "" : String(node.facts.resource_limits)} onChange={(e) => fact("resource_limits", e.target.value === "" ? undefined : e.target.value === "true")}><option value="">Da inventario / non dichiarato</option><option value="true">Presenti</option><option value="false">Assenti</option></select></Field>
            <Field label="Esposizione"><select className={input} value={node.facts?.exposure ?? ""} onChange={(e) => fact("exposure", e.target.value || undefined)}><option value="">Da inventario / non dichiarata</option>{["internal", "partner", "public"].map((v) => <option key={v}>{v}</option>)}</select></Field>
            <Field label="Autenticazione"><input className={input} placeholder="Es. OIDC; none se assente" value={node.facts?.auth ?? ""} onChange={(e) => fact("auth", e.target.value || undefined)} /></Field>
            <Field label="Team responsabile"><input className={input} value={node.facts?.owner_team ?? ""} onChange={(e) => fact("owner_team", e.target.value || undefined)} /></Field>
            <Field label="Ultimo restore test riuscito"><input className={input} type="date" value={node.facts?.last_restore_test ?? ""} onChange={(e) => fact("last_restore_test", e.target.value || undefined)} /></Field>
            <Field label="Quality Gate"><input className={input} placeholder="passed / failed / non dichiarato" value={node.facts?.quality_gate ?? ""} onChange={(e) => fact("quality_gate", e.target.value || undefined)} /></Field>
            <button className={`${button} text-red-700`} onClick={() => { setMeta((m) => removeNode(m, node.id)); setNodeId(null); setEdgeId(null); }}>Rimuovi elemento e relazioni</button>
          </div>}
          <hr className="border-stone-200" />
          <Field label="Relazione selezionata"><select className={input} value={edgeId ?? ""} onChange={(e) => setEdgeId(e.target.value)}><option value="">Nessuna</option>{meta.relationships.map((r) => <option key={r.id} value={r.id}>{r.source} · {r.label} · {r.target}</option>)}</select></Field>
          {edge && <div className="space-y-3">
            {(["source", "target"] as const).map((field) => <Field key={field} label={field === "source" ? "Origine" : "Destinazione"}><select className={input} value={edge[field]} onChange={(e) => updateEdge({ [field]: e.target.value })}>{meta.nodes.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}</select></Field>)}
            <button className={button} onClick={() => reverseEdge(edge.id)} title="Scambia origine e destinazione">Inverti direzione ⇄</button>
            <Field label="Etichetta relazione"><input id="relation-label" className={input} value={edge.label} onChange={(e) => updateEdge({ label: e.target.value })} /></Field>
            <Field label="Tipo di relazione"><select className={input} value={edge.kind ?? ""} onChange={(e) => updateEdge({ kind: (e.target.value || undefined) as RelationKind | undefined })}><option value="">Non tipizzata</option>{Object.entries(RELATION_LABEL).map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></Field>
            {edge.kind && RELATION_HINT[edge.kind] && <p className="text-xs text-stone-500">{RELATION_HINT[edge.kind]}</p>}
            <Field label="Protocollo relazione"><input className={input} placeholder="Es. HTTPS, AMQP, postgres" value={edge.protocol ?? edge.technology ?? ""} onChange={(e) => updateEdge({ protocol: e.target.value || undefined, technology: undefined })} /></Field>
            <Field label="Porta relazione"><input className={input} type="number" min={1} max={65535} value={edge.port ?? ""} onChange={(e) => updateEdge({ port: e.target.value === "" ? undefined : Number(e.target.value) })} /></Field>
            <Field label="Autenticazione relazione"><input className={input} placeholder="Es. mTLS, IAM, utente applicativo" value={edge.auth ?? ""} onChange={(e) => updateEdge({ auth: e.target.value || undefined })} /></Field>
            <Field label="Cifratura"><select className={input} value={edge.encrypted === undefined ? "" : String(edge.encrypted)} onChange={(e) => updateEdge({ encrypted: e.target.value === "" ? undefined : e.target.value === "true" })}><option value="">Non dichiarata</option><option value="true">Cifrata (TLS)</option><option value="false">Non cifrata</option></select></Field>
            <Field label="Criticità relazione"><select className={input} value={edge.criticality ?? ""} onChange={(e) => updateEdge({ criticality: e.target.value || undefined })}><option value="">Non dichiarata</option>{Object.entries(CRITICALITY_LABEL).map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></Field>
            <button className={`${button} text-red-700`} onClick={() => deleteEdge(edge.id)} title="Canc">Rimuovi relazione</button>
          </div>}
        </aside>
      </div>
      {menu && menuEdge && <>
        <div className="fixed inset-0 z-40" onClick={() => setMenu(null)} onContextMenu={(e) => { e.preventDefault(); setMenu(null); }} />
        <div ref={menuRef} role="menu" aria-label="Menu relazione" className="fixed z-50 w-72 rounded-md border border-stone-200 bg-white p-1 text-sm shadow-lg"
          style={{ left: Math.min(menu.x, window.innerWidth - 300), top: Math.min(menu.y, window.innerHeight - 330) }}
          onKeyDown={(e) => {
            if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
            e.preventDefault();
            const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("[role=menuitem]"));
            const i = items.indexOf(document.activeElement as HTMLElement);
            items[(i + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
          }}>
          <button role="menuitem" className="block w-full rounded px-3 py-1.5 text-left hover:bg-teal-50" onClick={() => editEdge(menuEdge.id)}>Modifica relazione</button>
          <button role="menuitem" className="flex w-full justify-between rounded px-3 py-1.5 text-left hover:bg-teal-50" onClick={() => { reverseEdge(menuEdge.id); setMenu(null); }}>Inverti direzione <span aria-hidden>⇄</span></button>
          {([["Cambia tipo di relazione", "kind"], ["Cambia origine", "source"], ["Cambia destinazione", "target"]] as const).map(([label, field]) => (
            <label key={field} className="block px-3 py-1.5 text-xs text-stone-600">{label}
              <select role="menuitem" aria-label={label} className={input} value={(field === "kind" ? menuEdge.kind : menuEdge[field]) ?? ""}
                onChange={(e) => field === "kind"
                  ? setMeta((m) => ({ ...m, relationships: m.relationships.map((r) => r.id === menuEdge.id ? prune({ ...r, kind: (e.target.value || undefined) as RelationKind | undefined }) : r) }))
                  : moveEdge(menuEdge.id, field, e.target.value)}>
                {field === "kind"
                  ? <><option value="">Non tipizzata</option>{Object.entries(RELATION_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</>
                  : meta.nodes.map((n) => <option key={n.id} value={n.id} disabled={n.id === (field === "source" ? menuEdge.target : menuEdge.source)}>{n.name}</option>)}
              </select>
            </label>))}
          <hr className="my-1 border-stone-200" />
          <button role="menuitem" className="flex w-full justify-between rounded px-3 py-1.5 text-left text-red-700 hover:bg-red-50" onClick={() => deleteEdge(menuEdge.id)}>Elimina relazione <kbd className="text-xs text-stone-500">Canc</kbd></button>
        </div>
      </>}
    </div>
  );
}
