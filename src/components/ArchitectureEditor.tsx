import { cloneElement, isValidElement, useEffect, useMemo, useRef, useState } from "react";
import { AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalSpaceAround, AlignStartHorizontal, AlignStartVertical, AlignVerticalSpaceAround, Crosshair, Grid3x3, Maximize2, Search } from "lucide-react";
import { api, errorText } from "../api";
import { ASSET_TYPE_LABEL, CRITICALITY_LABEL, localToday } from "../lib/editor";
import { addComponent, addGroup, EVIDENCE_LABEL, insertKubernetesWorkload, type RelationEvidence, alignNodes, canNest, GROUP_LABEL, GROUP_HEADER, groupBlastRadius, groupsByDepth, groupTree, itemIds, removeGroup, setGroupParent, updateGroup, type GroupKind, blastRadius, BRANCH_LABEL, computeNodeSignals, distributeNodes, ELEMENT_LABEL, ELEMENTS, freeId, historyOf, LEVEL_LABEL, pasteNode, reconnectRelationship, record, redo, RELATION_HINT, RELATION_LABEL, removeNode, removeNodes, removeRelationship, renameNode, resizeNode, reverseRelationship, searchNodes, snapPosition, undo, type AlignMode, type ArchitectureMeta, type C4Node, type C4Relationship, type DesignFacts, type DistributeAxis, type Finding, type PaletteCategory, type PaletteComponent, type PaletteProperty, type RelationKind } from "../lib/architecture";
import { loadPreferences, savePreferences } from "../lib/preferences";
import type { Doc, Status, Summary } from "../types";
import { ArchitectureCanvas, DENSITY_LABEL, type NodeDensity } from "./ArchitectureCanvas";
import { ResizeHandle } from "./Ui";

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
        <ul className="pb-1">{items.map((c) => <li key={c.id}><button draggable onDragStart={(e) => { e.dataTransfer.setData("application/x-stratum-component", c.id); e.dataTransfer.effectAllowed = "copy"; }} className="w-full cursor-grab px-2 py-0.5 text-left text-xs hover:bg-teal-50 active:cursor-grabbing" title={`${c.description ?? c.technology} (clic o trascina sul canvas)`} onClick={() => onAdd(c)}>+ {c.title}</button></li>)}</ul>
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
  const [risks, setRisks] = useState<Summary[]>([]);
  const [slos, setSlos] = useState<Summary[]>([]);
  const [findings, setFindings] = useState<Finding[]>([]);
  const [nodeId, setNodeId] = useState<string | null>(draft.meta.nodes[0]?.id ?? null);
  const [selectedIds, setSelectedIds] = useState<string[]>(draft.meta.nodes[0] ? [draft.meta.nodes[0].id] : []);
  const [edgeId, setEdgeId] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [validating, setValidating] = useState(true);
  const [saving, setSaving] = useState(false);
  const [layouting, setLayouting] = useState(false);
  const [discard, setDiscard] = useState(false);
  /** Context menu of a relationship or an element, at viewport coordinates. */
  const [menu, setMenu] = useState<{ kind: "edge" | "node"; id: string; x: number; y: number } | null>(null);
  /** Element picked on the canvas: target of Canc, F2, Ctrl+C/V/D (the side-panel selection alone is not). */
  const [armed, setArmed] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [density, setDensity] = useState<NodeDensity>("standard");
  const [snap, setSnap] = useState(false);
  const [diagramQuery, setDiagramQuery] = useState("");
  const [matchCursor, setMatchCursor] = useState(0);
  const [focusTarget, setFocusTarget] = useState<{ ids: string[]; nonce: number } | null>(null);
  const [fitNonce, setFitNonce] = useState(0);
  const [blastNodeId, setBlastNodeId] = useState<string | null>(null);
  const [leftWidth, setLeftWidth] = useState(() => loadPreferences().paneWidths["editor-left"] ?? 256);
  const [rightWidth, setRightWidth] = useState(() => loadPreferences().paneWidths["editor-right"] ?? 288);
  const clipboard = useRef<C4Node | null>(null);
  const formRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const dirty = JSON.stringify(meta) !== JSON.stringify(draft.meta) || body !== draft.body;
  const node = meta.nodes.find((n) => n.id === nodeId);
  const group = meta.groups?.find((g) => g.id === nodeId);
  const edge = meta.relationships.find((r) => r.id === edgeId);
  const snapshot = useMemo(() => JSON.stringify(meta), [meta]);
  const matches = useMemo(() => searchNodes(meta, diagramQuery), [meta, diagramQuery]);
  const matchedIds = useMemo(() => (diagramQuery.trim() ? new Set(matches.map((n) => n.id)) : undefined), [diagramQuery, matches]);
  const signals = useMemo(() => computeNodeSignals(meta, findings, risks, slos), [meta, findings, risks, slos]);
  const impact = useMemo(() => {
    if (!blastNodeId) return undefined;
    if (meta.nodes.some((n) => n.id === blastNodeId)) return { source: blastNodeId, depth: blastRadius(meta, blastNodeId) };
    if (meta.groups?.some((g) => g.id === blastNodeId)) return { source: blastNodeId, ...groupBlastRadius(meta, blastNodeId) };
    return undefined;
  }, [meta, blastNodeId]);

  const setPane = (key: "editor-left" | "editor-right", w: number) => {
    if (key === "editor-left") setLeftWidth(w); else setRightWidth(w);
    const prefs = loadPreferences();
    savePreferences({ ...prefs, paneWidths: { ...prefs.paneWidths, [key]: w } });
  };
  const focusNodes = (ids: string[]) => setFocusTarget({ ids, nonce: Date.now() });

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    formRef.current?.focus();
    let active = true;
    Promise.all([api.docList("asset"), api.docList("architecture"), api.paletteList(), api.docList("risk"), api.docList("slo")]).then(([a, d, p, r, s]) => {
      if (active) { setAssets(a); setArchitectures(d); setPalette(p); setRisks(r); setSlos(s); }
    }, (e) => { if (active) setError(errorText(e)); });
    return () => { active = false; previousFocus?.focus(); };
  }, []);
  useEffect(() => {
    let active = true;
    setValidating(true);
    const timer = setTimeout(() => api.docValidate(meta, body).then((errs) => {
      if (!active) return;
      setErrors(errs);
      setValidating(false);
      if (errs.length === 0) {
        api.architectureReview(meta).then((f) => { if (active) setFindings(f); }, () => { if (active) setFindings([]); });
      }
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
  const addFromPalette = (c: PaletteComponent, at?: { x: number; y: number }) => {
    const pos = at ?? snapPosition({ x: (meta.nodes.length % 4) * 360, y: Math.floor(meta.nodes.length / 4) * 200 }, snap);
    const added = addComponent(meta, c, pos);
    setMeta(added.meta); setNodeId(added.id); setSelectedIds([added.id]); setArmed(added.id); setEdgeId(null);
  };
  const dropFromPalette = (componentId: string, at: { x: number; y: number }) => {
    const c = components.get(componentId);
    if (c) addFromPalette(c, at);
  };
  const component = node?.component ? components.get(node.component) : undefined;
  // Relationship actions shared by the canvas, the context menu and the side panel: each one is an undo step.
  const reverseEdge = (id: string) => setMeta((m) => reverseRelationship(m, id));
  const deleteEdge = (id: string) => { setMeta((m) => removeRelationship(m, id)); setEdgeId(null); setMenu(null); };
  const moveEdge = (id: string, end: "source" | "target", nodeTo: string) => setMeta((m) => {
    const r = m.relationships.find((x) => x.id === id);
    return r ? reconnectRelationship(m, id, end === "source" ? nodeTo : r.source, end === "target" ? nodeTo : r.target) : m;
  });
  const focusEdgeField = (id: string, fieldId: "relation-label" | "relation-protocol" | "relation-port") => {
    setEdgeId(id); setMenu(null); setTimeout(() => document.getElementById(fieldId)?.focus(), 0);
  };
  const editEdge = (id: string) => focusEdgeField(id, "relation-label");
  const connectNodes = (source: string, target: string) => {
    if (!target || source === target) return;
    const id = freeId("rel", meta.relationships.map((r) => r.id));
    setMeta((m) => ({ ...m, relationships: [...m.relationships, { id, source, target, label: "Usa", kind: "dependency" }] }));
    setEdgeId(id); setMenu(null);
  };
  const menuEdge = menu?.kind === "edge" ? meta.relationships.find((r) => r.id === menu.id) : undefined;
  const menuNode = menu?.kind === "node" ? meta.nodes.find((n) => n.id === menu.id) : undefined;
  // Element actions: each one is an undo step.
  const deleteNode = (id: string) => {
    setMeta((m) => removeNode(m, id));
    setNodeId(null); setSelectedIds((s) => s.filter((x) => x !== id)); setEdgeId(null); setArmed(null); setMenu(null);
    if (blastNodeId === id) setBlastNodeId(null);
  };
  const deleteSelectedNodes = (ids: string[]) => {
    if (!ids.length) return;
    setMeta((m) => removeNodes(m, ids));
    setNodeId(null); setSelectedIds([]); setEdgeId(null); setArmed(null); setMenu(null);
    if (blastNodeId && ids.includes(blastNodeId)) setBlastNodeId(null);
  };
  /** New group; with elements selected it is drawn around them and becomes their group. */
  const createGroup = (kind: GroupKind) => {
    const wrap = selectedIds.filter((id) => meta.nodes.some((n) => n.id === id));
    const added = addGroup(meta, kind, wrap);
    setMeta(added.meta); setNodeId(added.id); setSelectedIds([added.id]); setArmed(added.id); setEdgeId(null); setMenu(null);
    // An empty group is placed beside the diagram: bring everything, the new box included, into view.
    if (!wrap.length) setTimeout(() => setFitNonce((n) => n + 1), 0);
  };
  const deleteGroup = (id: string) => {
    setMeta((m) => removeGroup(m, id));
    setNodeId(null); setSelectedIds([]); setArmed(null); setMenu(null);
    if (blastNodeId === id) setBlastNodeId(null);
  };
  const updateGroupField = (patch: Parameters<typeof updateGroup>[2]) => group && setMeta((m) => updateGroup(m, group.id, patch), keyOf(`group:${group.id}`, patch));
  const paste = (source: C4Node) => {
    const added = pasteNode(meta, source);
    const snapped = snap ? { ...added.meta, nodes: added.meta.nodes.map((n) => (n.id === added.id ? { ...n, position: snapPosition(n.position, true) } : n)) } : added.meta;
    setMeta(snapped); setNodeId(added.id); setSelectedIds([added.id]); setArmed(added.id); setEdgeId(null); setMenu(null);
  };
  const alignSelected = (mode: AlignMode) => setMeta((m) => alignNodes(m, selectedIds, mode, snap));
  const distributeSelected = (axis: DistributeAxis) => setMeta((m) => distributeNodes(m, selectedIds, axis, snap));
  const startRename = (id: string) => { setNodeId(id); setSelectedIds([id]); setArmed(id); setRenaming(id); setMenu(null); };
  /** Arrow keys move between the items of a context menu (WAI-ARIA menu pattern). */
  const menuKeys = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("[role=menuitem]"));
    const i = items.indexOf(document.activeElement as HTMLElement);
    items[(i + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
  };
  const editNode = (id: string) => {
    setNodeId(id); setEdgeId(null); setMenu(null);
    setTimeout(() => document.getElementById(meta.groups?.some((g) => g.id === id) ? "group-name" : "node-name")?.focus(), 0);
  };
  useEffect(() => { if (menu) menuRef.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus(); }, [menu?.id, menu?.x, menu?.y]);
  // The editor is modal, and a click on the canvas leaves focus on the page body: listen on the window.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (editable(e.target) || e.defaultPrevented || renaming) return;
      const ctrl = e.ctrlKey || e.metaKey;
      // Form fields keep their own text undo; elsewhere Ctrl+Z / Ctrl+Y act on the diagram, wherever focus is
      // (a click on the canvas leaves it on the page body).
      if (ctrl && e.key.toLowerCase() === "z" && !e.shiftKey) { e.preventDefault(); setHistory(undo); return; }
      if (ctrl && (e.key.toLowerCase() === "y" || (e.key.toLowerCase() === "z" && e.shiftKey))) { e.preventDefault(); setHistory(redo); return; }
      const target = armed ? meta.nodes.find((n) => n.id === armed) : undefined;
      const armedGroup = armed ? meta.groups?.find((g) => g.id === armed) : undefined;
      if (armedGroup && (e.key === "Delete" || e.key === "Backspace")) { e.preventDefault(); deleteGroup(armedGroup.id); return; }
      if (armedGroup && e.key === "F2") { e.preventDefault(); editNode(armedGroup.id); return; }
      if (e.key === "Delete" || e.key === "Backspace") {
        if (edgeId) { e.preventDefault(); deleteEdge(edgeId); }
        else if (armed && selectedIds.length > 1) { e.preventDefault(); deleteSelectedNodes(selectedIds); }
        else if (target) { e.preventDefault(); deleteNode(target.id); }
      } else if (e.key === "F2" && target) { e.preventDefault(); startRename(target.id); }
      else if (ctrl && e.key.toLowerCase() === "c" && target) { clipboard.current = structuredClone(target); }
      else if (ctrl && e.key.toLowerCase() === "v" && clipboard.current) { e.preventDefault(); paste(clipboard.current); }
      else if (ctrl && e.key.toLowerCase() === "d" && target) { e.preventDefault(); paste(target); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const editable = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
  const addNode = () => {
    const id = freeId("node", itemIds(meta));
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
      // Groups are compound nodes: ELK places their content inside them, and sizes them to fit.
      // Folded groups are laid out as boxes; what they hide keeps its place relative to them.
      type ElkNode = { id: string; width?: number; height?: number; x?: number; y?: number; children?: ElkNode[]; layoutOptions?: Record<string, string> };
      const groups = groupsByDepth(meta);
      const folded = (g: { collapsed?: boolean }) => !!g.collapsed;
      const box = (id: string): ElkNode => {
        const g = groups.find((x) => x.id === id)!;
        if (folded(g)) return { id, width: 240, height: 76 };
        // ELK gives an empty compound node no size: lay it out as a plain box of its own size.
        if (!groups.some((x) => x.parent === id) && !meta.nodes.some((n) => n.group === id)) return { id, width: g.width, height: g.height };
        return { id, layoutOptions: { "elk.padding": `[top=${GROUP_HEADER + 24},left=24,bottom=24,right=24]` }, children: [
          ...groups.filter((x) => x.parent === id).map((x) => box(x.id)),
          ...meta.nodes.filter((n) => n.group === id).map((n) => ({ id: n.id, width: n.width ?? 220, height: n.height ?? 110 })),
        ] };
      };
      const top: ElkNode[] = [
        ...groups.filter((g) => !g.parent).map((g) => box(g.id)),
        ...meta.nodes.filter((n) => !n.group).map((n) => ({ id: n.id, width: n.width ?? 220, height: n.height ?? 110 })),
      ];
      const placedIds = new Set<string>();
      const walk = (list: ElkNode[]) => list.forEach((n) => { placedIds.add(n.id); walk(n.children ?? []); });
      walk(top);
      const result = await elk.layout({ id: "root", layoutOptions: { "elk.algorithm": "layered", "elk.direction": "RIGHT", "elk.spacing.nodeNode": "60", "elk.layered.spacing.nodeNodeBetweenLayers": "100", "elk.hierarchyHandling": "INCLUDE_CHILDREN" },
        children: top,
        edges: meta.relationships.filter((r) => placedIds.has(r.source) && placedIds.has(r.target)).map((r) => ({ id: r.id, sources: [r.source], targets: [r.target] })),
      } as Parameters<typeof elk.layout>[0]);
      const at = new Map<string, { x: number; y: number; width?: number; height?: number }>();
      const absolute = (list: ElkNode[] | undefined, ox: number, oy: number) => list?.forEach((n) => {
        const x = ox + (n.x ?? 0), y = oy + (n.y ?? 0);
        at.set(n.id, { x: Math.round(x), y: Math.round(y), width: n.width, height: n.height });
        absolute(n.children, x, y);
      });
      absolute((result as ElkNode).children, 0, 0);
      setMeta((m) => {
        if (JSON.stringify(m) !== original) return m;
        // Content of a folded group follows the group's move.
        const moved = new Map<string, { dx: number; dy: number }>();
        for (const g of groups.filter(folded)) {
          const p = at.get(g.id);
          if (p) for (const id of groupTree(m, g.id)) moved.set(id, { dx: p.x - g.position.x, dy: p.y - g.position.y });
        }
        const place = <T extends { id: string; position: { x: number; y: number } }>(item: T, groupId?: string): T => {
          const p = at.get(item.id);
          if (p) return { ...item, position: { x: p.x, y: p.y } };
          const d = groupId ? moved.get(groupId) : undefined;
          return d ? { ...item, position: { x: item.position.x + d.dx, y: item.position.y + d.dy } } : item;
        };
        return {
          ...m,
          nodes: m.nodes.map((n) => place(n, n.group)),
          groups: m.groups?.map((g) => {
            const p = at.get(g.id);
            const next = place(g, g.id);
            const empty = !m.groups?.some((x) => x.parent === g.id) && !m.nodes.some((n) => n.group === g.id);
            return p && !g.collapsed && !empty && p.width && p.height ? { ...next, width: Math.max(200, Math.round(p.width)), height: Math.max(120, Math.round(p.height)) } : next;
          }),
        };
      });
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
        <aside style={{ width: leftWidth }} className="shrink-0 space-y-3 overflow-y-auto border-r border-stone-200 p-4">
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
        <ResizeHandle label="Ridimensiona pannello sinistro" width={leftWidth} min={200} max={420} side="left" onChange={(w) => setPane("editor-left", w)} />
        <section className="flex min-w-0 flex-1 flex-col">
          <div className="flex flex-wrap items-center gap-2 border-b border-stone-200 bg-white p-2">
            <button className={button} onClick={addNode}>Aggiungi elemento</button>
            <button className={button} onClick={addEdge} disabled={meta.nodes.length < 2}>Aggiungi relazione</button>
            <select aria-label="Inserisci modello" className="rounded border border-stone-300 bg-white px-2 py-1.5 text-sm" value="" disabled={!components.size}
              onChange={(e) => {
                if (e.target.value !== "k8s-workload") return;
                const right = Math.max(0, ...meta.nodes.map((n) => n.position.x + (n.width ?? 220)), ...(meta.groups ?? []).map((g) => g.position.x + g.width));
                const added = insertKubernetesWorkload(meta, components, { x: meta.nodes.length || meta.groups?.length ? right + 80 : 0, y: 0 });
                if (!added.ids.length) return;
                setMeta(added.meta); setSelectedIds([]); setNodeId(added.ids[added.ids.length - 1]); setEdgeId(null);
                setTimeout(() => setFitNonce((n) => n + 1), 0);
              }}>
              <option value="">Inserisci modello…</option>
              <option value="k8s-workload">Workload Kubernetes (Deployment, ReplicaSet, Pod, Service, EndpointSlice)</option>
            </select>
            <select aria-label="Aggiungi gruppo" className="rounded border border-stone-300 bg-white px-2 py-1.5 text-sm" value=""
              title="Con elementi selezionati, il gruppo li racchiude" onChange={(e) => e.target.value && createGroup(e.target.value as GroupKind)}>
              <option value="">{selectedIds.some((id) => meta.nodes.some((n) => n.id === id)) ? "Raggruppa selezione in…" : "Aggiungi gruppo…"}</option>
              {Object.entries(GROUP_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <button className={button} onClick={layout} disabled={layouting || (meta.nodes.length === 0 && !meta.groups?.length) || errors.length > 0}>{layouting ? "Layout…" : "Layout automatico"}</button>
            <button className={button} onClick={() => setHistory(undo)} disabled={!history.past.length} title="Ctrl+Z">Annulla modifica</button>
            <button className={button} onClick={() => setHistory(redo)} disabled={!history.future.length} title="Ctrl+Y">Ripeti modifica</button>
            <button className={`${button} inline-flex items-center gap-1 ${snap ? "border-teal-700 bg-teal-50 text-teal-900" : ""}`} aria-pressed={snap} onClick={() => setSnap((s) => !s)} title="Aggancia spostamenti e allineamento alla griglia 20px">
              <Grid3x3 aria-hidden size={14} />Griglia
            </button>
            <button className={`${button} inline-flex items-center gap-1`} onClick={() => nodeId && focusNodes([nodeId])} disabled={!nodeId} title="Centra la vista sull'elemento selezionato">
              <Crosshair aria-hidden size={14} />Centra
            </button>
            <button className={`${button} inline-flex items-center gap-1`} onClick={() => setFitNonce((n) => n + 1)} disabled={meta.nodes.length === 0} title="Adatta tutto il diagramma alla vista">
              <Maximize2 aria-hidden size={14} />Adatta vista
            </button>
            <div className="relative flex items-center">
              <Search aria-hidden size={13} className="pointer-events-none absolute left-2 text-stone-500" />
              <input
                aria-label="Cerca nel diagramma"
                placeholder="Cerca nel diagramma…"
                className="w-44 rounded border border-stone-300 bg-white py-1 pr-10 pl-7 text-xs"
                value={diagramQuery}
                onChange={(e) => { setDiagramQuery(e.target.value); setMatchCursor(0); }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && matches.length > 0) {
                    e.preventDefault();
                    const idx = matchCursor % matches.length;
                    const hit = matches[idx];
                    setNodeId(hit.id); setSelectedIds([hit.id]); setArmed(hit.id); setEdgeId(null);
                    focusNodes([hit.id]);
                    setMatchCursor((idx + 1) % matches.length);
                  } else if (e.key === "Escape" && diagramQuery) {
                    e.stopPropagation();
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
            <label className="ml-auto flex items-center gap-2 text-xs text-stone-600">Dettaglio elementi
              <select className="rounded border border-stone-300 bg-white px-2 py-1 text-sm" value={density} onChange={(e) => setDensity(e.target.value as NodeDensity)}>
                {Object.entries(DENSITY_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
          </div>
          {selectedIds.length >= 2 && (
            <div role="toolbar" aria-label="Allineamento selezione multipla" className="flex flex-wrap items-center gap-1.5 border-b border-stone-200 bg-stone-50 px-3 py-1.5 text-xs">
              <span className="font-medium text-stone-700">{selectedIds.length} elementi selezionati</span>
              <button className={button} onClick={() => alignSelected("left")} title="Allinea a sinistra" aria-label="Allinea a sinistra"><AlignStartVertical aria-hidden size={14} /></button>
              <button className={button} onClick={() => alignSelected("center")} title="Allinea al centro orizzontale" aria-label="Allinea al centro"><AlignCenterVertical aria-hidden size={14} /></button>
              <button className={button} onClick={() => alignSelected("right")} title="Allinea a destra" aria-label="Allinea a destra"><AlignEndVertical aria-hidden size={14} /></button>
              <button className={button} onClick={() => alignSelected("top")} title="Allinea in alto" aria-label="Allinea in alto"><AlignStartHorizontal aria-hidden size={14} /></button>
              <button className={button} onClick={() => alignSelected("middle")} title="Allinea al centro verticale" aria-label="Allinea in mezzo"><AlignCenterHorizontal aria-hidden size={14} /></button>
              <button className={button} onClick={() => alignSelected("bottom")} title="Allinea in basso" aria-label="Allinea in basso"><AlignEndHorizontal aria-hidden size={14} /></button>
              {selectedIds.length >= 3 && <>
                <button className={button} onClick={() => distributeSelected("horizontal")} title="Distribuisci orizzontalmente" aria-label="Distribuisci orizzontalmente"><AlignHorizontalSpaceAround aria-hidden size={14} /></button>
                <button className={button} onClick={() => distributeSelected("vertical")} title="Distribuisci verticalmente" aria-label="Distribuisci verticalmente"><AlignVerticalSpaceAround aria-hidden size={14} /></button>
              </>}
              <button className={`${button} ml-auto text-red-700`} onClick={() => deleteSelectedNodes(selectedIds)}>Elimina selezionati ({selectedIds.length})</button>
            </div>
          )}
          {impact && (
            <div role="status" className="flex items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-900">
              <span>Blast radius di <strong>{meta.nodes.find((n) => n.id === impact.source)?.name ?? meta.groups?.find((g) => g.id === impact.source)?.name ?? impact.source}</strong>: {"failed" in impact && impact.failed ? `${impact.failed.size} elementi nel gruppo, ` : ""}{impact.depth.size} {impact.depth.size === 1 ? "elemento impattato" : "elementi impattati"}.</span>
              <button className="rounded border border-amber-300 bg-white px-2 py-0.5 text-xs" onClick={() => setBlastNodeId(null)}>Chiudi blast radius</button>
            </div>
          )}
          <div className="min-h-0 flex-1"><ArchitectureCanvas meta={meta} onChange={setMeta} components={components} signals={signals} selected={nodeId} selectedIds={selectedIds} density={density}
            impact={impact} snapToGrid={snap} matchedIds={matchedIds} focusTarget={focusTarget} fitNonce={fitNonce}
            onPick={(id) => { setNodeId(id); setArmed(id); setEdgeId(null); setMenu(null); if (editable(document.activeElement)) (document.activeElement as HTMLElement).blur(); }}
            onSelectionChange={(ids) => {
              setSelectedIds(ids);
              if (ids.length) { setNodeId(ids[ids.length - 1]); setArmed(ids[ids.length - 1]); setEdgeId(null); }
              else { setArmed(null); }
            }}
            onNodeMenu={(id, x, y) => setMenu({ kind: "node", id, x, y })}
            onRename={(id, name) => setMeta((m) => renameNode(m, id, name))} renaming={renaming} onRenameStart={startRename} onRenameEnd={() => setRenaming(null)} onNodeEdit={editNode}
            onResize={(id, w, h) => setMeta((m) => resizeNode(m, id, w, h), `resize:${id}`)}
            onDropComponent={dropFromPalette}
            selectedEdge={edgeId} onPickEdge={(id) => {
              setEdgeId(id);
              setArmed(null);
              if (id) setSelectedIds([]);
              if (!id) setMenu(null);
              // A click on the SVG does not move focus out of a form field: blur it so Canc reaches the relationship.
              if (id && editable(document.activeElement)) (document.activeElement as HTMLElement).blur();
            }} onEdgeMenu={(id, x, y) => setMenu({ kind: "edge", id, x, y })} onEdgeEdit={editEdge} /></div>
          <p className="border-t border-stone-200 px-3 py-2 text-xs text-stone-500">Trascina elementi o trascina dalla palette. Ctrl/Shift+clic o Shift+trascina per selezione multipla. Collega le maniglie o trascina un'estremità per riconnettere. Doppio clic sul nome (o F2) rinomina, tasto destro per il menu, Canc elimina. Gruppi: «Aggiungi gruppo» (con una selezione la racchiude), trascina un elemento dentro o fuori da un riquadro, freccia del titolo per comprimere. Ctrl+C/V/D copiano e duplicano, Ctrl+Z/Y annullano e ripetono.</p>
        </section>
        <ResizeHandle label="Ridimensiona pannello proprietà" width={rightWidth} min={220} max={460} side="right" onChange={(w) => setPane("editor-right", w)} />
        <aside style={{ width: rightWidth }} className="shrink-0 space-y-4 overflow-y-auto border-l border-stone-200 bg-white p-4">
          <Field label="Elemento selezionato"><select className={input} value={nodeId ?? ""} onChange={(e) => { setNodeId(e.target.value); setEdgeId(null); }}><option value="">Nessuno</option>{meta.nodes.map((n) => <option key={n.id} value={n.id}>{n.name} ({n.id})</option>)}{!!meta.groups?.length && <optgroup label="Gruppi">{meta.groups.map((g) => <option key={g.id} value={g.id}>{g.name} ({g.id})</option>)}</optgroup>}</select></Field>
          {group && <div className="space-y-3" aria-label="Proprietà del gruppo">
            <Field label="Nome gruppo"><input id="group-name" className={input} value={group.name} onChange={(e) => updateGroupField({ name: e.target.value })} /></Field>
            <Field label="Tipo di gruppo"><select className={input} value={group.kind} onChange={(e) => updateGroupField({ kind: e.target.value as GroupKind })}>{Object.entries(GROUP_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
            <Field label="Contenuto in"><select className={input} value={group.parent ?? ""} onChange={(e) => setMeta((m) => setGroupParent(m, group.id, e.target.value || undefined))}>
              <option value="">Nessun gruppo (livello più alto)</option>
              {meta.groups!.filter((g) => g.id !== group.id).map((g) => <option key={g.id} value={g.id} disabled={!canNest(meta, group.id, g.id)}>{g.name} ({GROUP_LABEL[g.kind]})</option>)}
            </select></Field>
            <p className="text-xs text-stone-500">Un tipo incompatibile (un namespace fuori da un cluster) o un ciclo non si può scegliere. Gli elementi entrano nel gruppo trascinandoli dentro il riquadro.</p>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!group.collapsed} onChange={(e) => setMeta((m) => updateGroup(m, group.id, { collapsed: e.target.checked }))} /> Gruppo compresso</label>
            <div className="flex flex-wrap gap-2">
              <button className={button} onClick={() => setBlastNodeId((b) => (b === group.id ? null : group.id))}>{blastNodeId === group.id ? "Chiudi guasto del gruppo" : "Simula guasto del gruppo"}</button>
              <button className={`${button} text-red-700`} onClick={() => deleteGroup(group.id)} title="Canc">Rimuovi gruppo (mantieni il contenuto)</button>
            </div>
          </div>}
          {node && <div className="space-y-3">
            <Field label="Nome elemento"><input id="node-name" className={input} value={node.name} onChange={(e) => updateNode({ name: e.target.value })} /></Field>
            <Field label="Tipo C4"><select className={input} value={node.element_type} onChange={(e) => updateNode({ element_type: e.target.value as C4Node["element_type"] })}>{ELEMENTS[meta.level].map((v) => <option key={v} value={v}>{ELEMENT_LABEL[v]}</option>)}</select></Field>
            <Field label="Componente palette"><select className={input} value={node.component ?? ""} onChange={(e) => updateNode({ component: e.target.value || undefined, properties: undefined })}><option value="">Nessuno (elemento C4 generico)</option>{palette.map((cat) => <optgroup key={cat.category} label={cat.title}>{cat.components.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</optgroup>)}</select></Field>
            <Field label="Tecnologia"><input className={input} value={node.technology ?? ""} onChange={(e) => updateNode({ technology: e.target.value })} /></Field>
            <Field label="Descrizione elemento"><textarea className={input} rows={2} value={node.description ?? ""} onChange={(e) => updateNode({ description: e.target.value })} /></Field>
            {!!meta.groups?.length && <Field label="Gruppo dell'elemento"><select className={input} value={node.group ?? ""} onChange={(e) => updateNode({ group: e.target.value || undefined })}>
              <option value="">Nessuno</option>{meta.groups.map((g) => <option key={g.id} value={g.id}>{g.name} ({GROUP_LABEL[g.kind]})</option>)}
            </select></Field>}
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
            <button className={`${button} text-red-700`} onClick={() => deleteNode(node.id)}>Rimuovi elemento e relazioni</button>
          </div>}
          <hr className="border-stone-200" />
          <Field label="Relazione selezionata"><select className={input} value={edgeId ?? ""} onChange={(e) => setEdgeId(e.target.value)}><option value="">Nessuna</option>{meta.relationships.map((r) => <option key={r.id} value={r.id}>{r.source} · {r.label} · {r.target}</option>)}</select></Field>
          {edge && <div className="space-y-3">
            {(["source", "target"] as const).map((field) => <Field key={field} label={field === "source" ? "Origine" : "Destinazione"}><select className={input} value={edge[field]} onChange={(e) => updateEdge({ [field]: e.target.value })}>{meta.nodes.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}</select></Field>)}
            <button className={button} onClick={() => reverseEdge(edge.id)} title="Scambia origine e destinazione">Inverti direzione ⇄</button>
            <Field label="Etichetta relazione"><input id="relation-label" className={input} value={edge.label} onChange={(e) => updateEdge({ label: e.target.value })} /></Field>
            <Field label="Tipo di relazione"><select className={input} value={edge.kind ?? ""} onChange={(e) => updateEdge({ kind: (e.target.value || undefined) as RelationKind | undefined })}><option value="">Non tipizzata</option>{Object.entries(RELATION_LABEL).map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></Field>
            {edge.kind && RELATION_HINT[edge.kind] && <p className="text-xs text-stone-500">{RELATION_HINT[edge.kind]}</p>}
            <Field label="Protocollo relazione"><input id="relation-protocol" className={input} placeholder="Es. HTTPS, AMQP, postgres" value={edge.protocol ?? edge.technology ?? ""} onChange={(e) => updateEdge({ protocol: e.target.value || undefined, technology: undefined })} /></Field>
            <Field label="Porta relazione"><input id="relation-port" className={input} type="number" min={1} max={65535} value={edge.port ?? ""} onChange={(e) => updateEdge({ port: e.target.value === "" ? undefined : Number(e.target.value) })} /></Field>
            <Field label="Autenticazione relazione"><input className={input} placeholder="Es. mTLS, IAM, utente applicativo" value={edge.auth ?? ""} onChange={(e) => updateEdge({ auth: e.target.value || undefined })} /></Field>
            <Field label="Cifratura"><select className={input} value={edge.encrypted === undefined ? "" : String(edge.encrypted)} onChange={(e) => updateEdge({ encrypted: e.target.value === "" ? undefined : e.target.value === "true" })}><option value="">Non dichiarata</option><option value="true">Cifrata (TLS)</option><option value="false">Non cifrata</option></select></Field>
            <Field label="Ambiente della relazione"><select className={input} value={edge.environment ?? ""} onChange={(e) => updateEdge({ environment: e.target.value || undefined })}><option value="">Tutti (come la vista)</option>{["lab", "dev", "staging", "prod"].map((v) => <option key={v}>{v}</option>)}</select></Field>
            <Field label="Provenienza"><select className={input} value={edge.evidence ?? ""} onChange={(e) => updateEdge({ evidence: (e.target.value || undefined) as RelationEvidence | undefined })}><option value="">Non indicata</option>{Object.entries(EVIDENCE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
            <Field label="Nota relazione"><textarea className={input} rows={2} maxLength={500} value={edge.note ?? ""} onChange={(e) => updateEdge({ note: e.target.value || undefined })} /></Field>
            <Field label="Criticità relazione"><select className={input} value={edge.criticality ?? ""} onChange={(e) => updateEdge({ criticality: e.target.value || undefined })}><option value="">Non dichiarata</option>{Object.entries(CRITICALITY_LABEL).map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></Field>
            <button className={`${button} text-red-700`} onClick={() => deleteEdge(edge.id)} title="Canc">Rimuovi relazione</button>
          </div>}
        </aside>
      </div>
      {menu && menuNode && <>
        <div className="fixed inset-0 z-40" onClick={() => setMenu(null)} onContextMenu={(e) => { e.preventDefault(); setMenu(null); }} />
        <div ref={menuRef} role="menu" aria-label="Menu elemento" className="fixed z-50 w-64 rounded-md border border-stone-200 bg-white p-1 text-sm shadow-lg"
          style={{ left: Math.min(menu.x, window.innerWidth - 270), top: Math.min(menu.y, window.innerHeight - 340) }} onKeyDown={menuKeys}>
          {([["Rinomina", "F2", () => startRename(menuNode.id)], ["Modifica proprietà", "", () => editNode(menuNode.id)],
            ["Duplica", "Ctrl+D", () => paste(menuNode)], ["Copia", "Ctrl+C", () => { clipboard.current = structuredClone(menuNode); setMenu(null); }],
            ["Centra nel diagramma", "", () => { focusNodes([menuNode.id]); setMenu(null); }],
            ["Mostra blast radius", "", () => { setBlastNodeId((b) => (b === menuNode.id ? null : menuNode.id)); setMenu(null); }]] as const).map(([label, key, run]) => (
            <button key={label} role="menuitem" className="flex w-full justify-between rounded px-3 py-1.5 text-left hover:bg-teal-50" onClick={run}>{label} {key && <kbd className="text-xs text-stone-500">{key}</kbd>}</button>))}
          {meta.nodes.length > 1 && (
            <label className="block px-3 py-1.5 text-xs text-stone-600">Collega componente
              <select role="menuitem" aria-label="Collega componente" className={input} value="" onChange={(e) => connectNodes(menuNode.id, e.target.value)}>
                <option value="">Scegli destinazione…</option>
                {meta.nodes.filter((n) => n.id !== menuNode.id).map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
              </select>
            </label>
          )}
          <hr className="my-1 border-stone-200" />
          <button role="menuitem" className="flex w-full justify-between rounded px-3 py-1.5 text-left text-red-700 hover:bg-red-50" onClick={() => deleteNode(menuNode.id)}>Elimina elemento e relazioni <kbd className="text-xs text-stone-500">Canc</kbd></button>
        </div>
      </>}
      {menu && menuEdge && <>
        <div className="fixed inset-0 z-40" onClick={() => setMenu(null)} onContextMenu={(e) => { e.preventDefault(); setMenu(null); }} />
        <div ref={menuRef} role="menu" aria-label="Menu relazione" className="fixed z-50 w-72 rounded-md border border-stone-200 bg-white p-1 text-sm shadow-lg"
          style={{ left: Math.min(menu.x, window.innerWidth - 300), top: Math.min(menu.y, window.innerHeight - 440) }}
          onKeyDown={menuKeys}>
          <button role="menuitem" className="block w-full rounded px-3 py-1.5 text-left hover:bg-teal-50" onClick={() => editEdge(menuEdge.id)}>Modifica relazione</button>
          <button role="menuitem" className="block w-full rounded px-3 py-1.5 text-left hover:bg-teal-50" onClick={() => focusEdgeField(menuEdge.id, "relation-protocol")}>Modifica protocollo</button>
          <button role="menuitem" className="block w-full rounded px-3 py-1.5 text-left hover:bg-teal-50" onClick={() => focusEdgeField(menuEdge.id, "relation-port")}>Modifica porta</button>
          <button role="menuitem" className="flex w-full justify-between rounded px-3 py-1.5 text-left hover:bg-teal-50" onClick={() => { reverseEdge(menuEdge.id); setMenu(null); }}>Inverti direzione <span aria-hidden>⇄</span></button>
          <button role="menuitem" className="block w-full rounded px-3 py-1.5 text-left hover:bg-teal-50" onClick={() => { setEdgeId(menuEdge.id); focusNodes([menuEdge.source, menuEdge.target]); setMenu(null); }}>Mostra dipendenza</button>
          <button role="menuitem" className="block w-full rounded px-3 py-1.5 text-left hover:bg-teal-50" onClick={() => { setBlastNodeId(menuEdge.target); setMenu(null); }}>Analizza blast radius</button>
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
