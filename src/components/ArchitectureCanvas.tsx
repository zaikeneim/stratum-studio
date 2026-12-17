import { Background, Controls, Handle, MarkerType, MiniMap, NodeResizer, Position, ReactFlow, type Node, type NodeProps, type OnEdgesChange, type OnNodesChange, type ReactFlowInstance } from "@xyflow/react";
import { useEffect, useRef, useState } from "react";
import "@xyflow/react/dist/style.css";
import { Activity, Box, Boxes, Cloud, Database, Gauge, GitBranch, Globe, HardDrive, Inbox, Layers, Network, Puzzle, Router, Server, ShieldAlert, TriangleAlert, User, Workflow, Zap, type LucideIcon } from "lucide-react";
import { DASHED_KINDS, DEFAULT_NODE_WIDTH, ELEMENT_LABEL, freeId, GRID_SIZE, reconnectRelationship, RELATION_LABEL, snapPosition, type ArchitectureMeta, type NodeSignals, type PaletteComponent } from "../lib/architecture";

export type Mark = "added" | "removed" | "changed";
/** Text and line style, not colour alone, carry the meaning of every mark. */
const MARK: Record<Mark, { text: string; border: string; dash?: string; opacity?: number }> = {
  added: { text: "+ Aggiunto", border: "var(--st-added)" },
  changed: { text: "~ Modificato", border: "var(--st-changed)", dash: "6 3" },
  removed: { text: "− Rimosso", border: "var(--st-removed)", dash: "2 3", opacity: 0.55 },
};

/** Generic icons by operational type, then by C4 element: no vendor logos (trademarks). */
const TYPE_ICON: Record<string, LucideIcon> = {
  service: Server, database: Database, cache: Zap, queue: Inbox, storage: HardDrive, network: Network, gateway: Router,
  cluster: Boxes, cloud: Cloud, pipeline: Workflow, repository: GitBranch, external: Globe, other: Box,
};
const ELEMENT_ICON: Record<string, LucideIcon> = { person: User, system: Layers, container: Box, component: Puzzle };

/** How much a node shows: compact (type and name), standard, detailed (description and every property). */
export type NodeDensity = "compact" | "standard" | "detailed";
export const DENSITY_LABEL: Record<NodeDensity, string> = { compact: "Compatta", standard: "Standard", detailed: "Dettagliata" };

type C4NodeData = {
  kindLabel: string; icon: LucideIcon; name: string; technology?: string; details: string[]; description?: string;
  badge?: string; badgeColor?: string; density: NodeDensity; signals?: NodeSignals;
  onRename?: (name: string) => void; renaming?: boolean; onRenameEnd?: () => void;
  onResize?: (width: number, height: number) => void;
};

/** Element of the diagram: the user's name dominates; type, technology and key facts support it. */
function C4NodeView({ data, selected }: NodeProps<Node<C4NodeData>>) {
  const [draft, setDraft] = useState(data.name);
  const [editing, setEditing] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  // Opening is driven by `renaming`; depending on the name alone avoids resetting the draft on every render.
  const canRename = !!data.onRename;
  useEffect(() => { if (data.renaming && canRename) { setDraft(data.name); setEditing(true); } }, [data.renaming, canRename, data.name]);
  useEffect(() => { if (editing) input.current?.select(); }, [editing]);
  const finish = (commit: boolean) => {
    const name = draft.trim();
    if (commit && name && name !== data.name) data.onRename?.(name);
    setEditing(false);
    data.onRenameEnd?.();
  };
  const sig = data.signals;
  return <>
    {data.onResize && <NodeResizer isVisible={selected} minWidth={160} maxWidth={640} minHeight={64} maxHeight={480}
      lineStyle={{ borderColor: "var(--st-selected)" }}
      handleStyle={{ width: 8, height: 8, background: "var(--st-selected)", borderRadius: 2, border: "none" }}
      onResizeEnd={(_, p) => data.onResize?.(Math.round(p.width), Math.round(p.height))} />}
    <Handle type="target" position={Position.Left} />
    {data.badge && <div className="mb-1 text-[11px] font-semibold" style={{ color: data.badgeColor }}>{data.badge}</div>}
    <div className="st-node-muted flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide">
      <data.icon aria-hidden size={14} strokeWidth={2} className="shrink-0" />{data.kindLabel}
    </div>
    {editing
      ? <input ref={input} aria-label="Nuovo nome elemento" className="nodrag st-node-rename my-1 w-full rounded px-1 py-0.5 text-[15px] font-semibold" value={draft}
          onChange={(e) => setDraft(e.target.value)} onBlur={() => finish(true)}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") finish(true); if (e.key === "Escape") finish(false); }} />
      : <div data-node-name className="my-1 text-[15px] font-semibold leading-snug break-words" title={data.onRename ? "Doppio clic per rinominare" : undefined}>{data.name}</div>}
    {data.density !== "compact" && <div className="st-node-muted text-xs">{data.technology || "Tecnologia non specificata"}</div>}
    {data.density !== "compact" && data.details.length > 0 && <ul className="st-node-muted mt-1.5 space-y-0.5 text-[11px]">{data.details.map((d) => <li key={d}>{d}</li>)}</ul>}
    {data.density === "detailed" && data.description && <p className="st-node-muted mt-1.5 text-[11px] italic">{data.description}</p>}
    {data.density !== "compact" && sig && (
      <div className="mt-2 flex flex-wrap gap-1" aria-label="Indicatori da evidenze del workspace">
        {sig.findingsCount > 0 && (
          <span className="st-node-badge inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold"
            style={{ color: sig.maxSeverity === "critical" || sig.maxSeverity === "high" ? "var(--st-fail)" : "var(--st-changed)" }}
            title={`Review contestuale: ${sig.findingsCount} rilievi (massima gravità: ${sig.maxSeverity})`}>
            <ShieldAlert aria-hidden size={11} />{sig.findingsCount} {sig.findingsCount === 1 ? "rilievo" : "rilievi"}
          </span>
        )}
        {sig.monitored !== undefined && (
          <span className="st-node-badge inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold"
            style={{ color: sig.monitored ? "var(--st-added)" : "var(--st-changed)" }}
            title={sig.monitored ? "Monitoraggio modellato tramite relazione" : "Nessuna relazione di monitoraggio modellata"}>
            <Activity aria-hidden size={11} />{sig.monitored ? "Monitorato" : "No mon."}
          </span>
        )}
        {sig.openRisks > 0 && (
          <span className="st-node-badge inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold"
            style={{ color: "var(--st-fail)" }}
            title={`${sig.openRisks} rischi aperti nel Registro rischi collegati all'asset`}>
            <TriangleAlert aria-hidden size={11} />{sig.openRisks} {sig.openRisks === 1 ? "rischio" : "rischi"}
          </span>
        )}
        {sig.sloCount > 0 && (
          <span className="st-node-badge inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold"
            style={{ color: "var(--st-selected)" }}
            title={`${sig.sloCount} SLO definiti in Observability Studio collegati all'asset`}>
            <Gauge aria-hidden size={11} />{sig.sloCount} SLO
          </span>
        )}
      </div>
    )}
    <Handle type="source" position={Position.Right} />
  </>;
}
const NODE_TYPES = { c4: C4NodeView };

/** Key facts shown on the node, from declared facts and palette properties. */
function nodeDetails(n: ArchitectureMeta["nodes"][number], density: NodeDensity): string[] {
  const out: string[] = [];
  if (n.facts?.replicas !== undefined) out.push(`Istanze: ${n.facts.replicas}`);
  if (n.facts?.exposure) out.push(`Esposizione: ${n.facts.exposure}`);
  if (n.facts?.owner_team && density === "detailed") out.push(`Team: ${n.facts.owner_team}`);
  for (const [k, v] of Object.entries(n.properties ?? {})) out.push(`${k}: ${String(v)}`);
  return density === "detailed" ? out : out.slice(0, 3);
}

interface Props {
  meta: ArchitectureMeta;
  /** Called with a key that groups continuous edits (a drag) into one undo step. */
  onChange?: (update: (meta: ArchitectureMeta) => ArchitectureMeta, key?: string) => void;
  selected?: string | null;
  /** Optional multi-selection set (Ctrl/Shift-click or Shift-drag box). */
  selectedIds?: string[];
  onPick?: (id: string) => void;
  onSelectionChange?: (ids: string[]) => void;
  components?: Map<string, PaletteComponent>;
  /** Real workspace signals (review findings, monitoring, risks, SLOs) per node id. */
  signals?: Map<string, NodeSignals>;
  /** Diff overlay, by node and relationship id. */
  marks?: Record<string, Mark>;
  /** Blast radius: failing node and the depth of every affected one. */
  impact?: { source: string; depth: Map<string, number> };
  /** Selected relationship, highlighted; `onPickEdge(null)` when the pane is clicked. */
  selectedEdge?: string | null;
  onPickEdge?: (id: string | null) => void;
  /** Right click on a relationship, at viewport coordinates. */
  onEdgeMenu?: (id: string, x: number, y: number) => void;
  /** Double click on a relationship: edit its properties. */
  onEdgeEdit?: (id: string) => void;
  /** Right click on an element, at viewport coordinates. */
  onNodeMenu?: (id: string, x: number, y: number) => void;
  /** Inline rename; without it names are read-only. */
  onRename?: (id: string, name: string) => void;
  /** Element whose name opens for editing (double click on the name, F2, menu), cleared by `onRenameEnd`. */
  renaming?: string | null;
  onRenameStart?: (id: string) => void;
  onRenameEnd?: () => void;
  /** Double click on an element outside its name: edit its properties. */
  onNodeEdit?: (id: string) => void;
  /** Persisted visual box resize. */
  onResize?: (id: string, width: number, height: number) => void;
  /** Drag-and-drop from palette onto the canvas at flow coordinates. */
  onDropComponent?: (componentId: string, position: { x: number; y: number }) => void;
  /** Snap drag/drop to a 20px grid. */
  snapToGrid?: boolean;
  /** Highlight matching node ids during diagram search (others gently dimmed). */
  matchedIds?: Set<string>;
  /** Incrementing request to focus specific nodes in the viewport. */
  focusTarget?: { ids: string[]; nonce: number } | null;
  /** Incrementing request to fit the entire diagram in the viewport. */
  fitNonce?: number;
  density?: NodeDensity;
}

export function ArchitectureCanvas({ meta, onChange, selected, selectedIds, onPick, onSelectionChange, components, signals, marks, impact, selectedEdge, onPickEdge, onEdgeMenu, onEdgeEdit, onNodeMenu, onRename, renaming, onRenameStart, onRenameEnd, onNodeEdit, onResize, onDropComponent, snapToGrid = false, matchedIds, focusTarget, fitNonce, density = "standard" }: Props) {
  // Nodes are rebuilt from the model on every render; without the sizes xyflow measured, it hides
  // each node until it measures it again, and a click landing in that frame hits the pane (lost
  // double clicks, lost second clicks). Keep the measured sizes and pass them back.
  const measured = useRef(new Map<string, { width: number; height: number }>());
  const rf = useRef<ReactFlowInstance | null>(null);
  const selectedSet = new Set(selectedIds && selectedIds.length ? selectedIds : selected ? [selected] : []);
  const reducedMotion = typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-reduced-motion: reduce)").matches : false;

  useEffect(() => {
    if (!focusTarget?.ids.length || !rf.current) return;
    rf.current.fitView({ nodes: focusTarget.ids.map((id) => ({ id })), padding: 0.45, maxZoom: 1.25, duration: reducedMotion ? 0 : 220 });
  }, [focusTarget?.nonce, reducedMotion]);

  useEffect(() => {
    if (!fitNonce || !rf.current) return;
    rf.current.fitView({ padding: 0.2, duration: reducedMotion ? 0 : 220 });
  }, [fitNonce, reducedMotion]);

  const nodes = meta.nodes.map((n) => {
    const mark = marks?.[n.id] ? MARK[marks[n.id]] : undefined;
    const depth = impact?.depth.get(n.id);
    const failing = impact?.source === n.id;
    const isSelected = selectedSet.has(n.id);
    const dimmed = matchedIds && matchedIds.size > 0 && !matchedIds.has(n.id);
    const component = n.component ? components?.get(n.component) : undefined;
    const kindLabel = component?.title || ELEMENT_LABEL[n.element_type];
    const assetType = n.facts?.asset_type || component?.asset_type;
    const icon = (assetType && TYPE_ICON[assetType]) || ELEMENT_ICON[n.element_type] || Box;
    const border = failing ? "var(--st-fail)" : depth ? "var(--st-impact)" : mark?.border ?? (n.element_type === "person" ? "var(--st-node-border-person)" : "var(--st-node-border)");
    const badge = failing ? "✕ Guasto simulato" : depth ? `⚠ Impattato · livello ${depth}` : mark?.text;
    const version = n.properties?.version;
    const data: C4NodeData = {
      kindLabel, icon, name: n.name, technology: [n.technology, version !== undefined ? String(version) : ""].filter(Boolean).join(" "),
      details: nodeDetails(n, density), description: n.description, badge, badgeColor: border, density, signals: signals?.get(n.id),
      onRename: onRename ? (name) => onRename(n.id, name) : undefined, renaming: renaming === n.id, onRenameEnd,
      onResize: onResize ? (w, h) => onResize(n.id, w, h) : undefined,
    };
    return {
      id: n.id, type: "c4", position: n.position, selected: isSelected, data, measured: measured.current.get(n.id),
      ariaLabel: `${kindLabel}: ${n.name}${badge ? ` (${badge})` : ""}`,
      className: "st-node",
      style: {
        width: n.width ?? DEFAULT_NODE_WIDTH, minHeight: n.height ?? (density === "compact" ? 64 : 100), padding: 10, borderRadius: n.element_type === "person" ? 28 : 8,
        border: `${failing || depth || mark ? 3 : 2}px ${mark?.dash && !depth && !failing ? "dashed" : "solid"} ${border}`,
        background: failing ? "var(--st-fail-bg)" : depth ? "var(--st-impact-bg)" : n.element_type === "system" ? "var(--st-node-bg-system)" : "var(--st-node-bg)",
        opacity: dimmed ? 0.35 : (mark?.opacity ?? 1),
        boxShadow: isSelected ? "0 0 0 3px var(--st-selected)" : undefined,
      },
    };
  });
  const edges = meta.relationships.map((r) => {
    const mark = marks?.[r.id] ? MARK[marks[r.id]] : undefined;
    const detail = [r.protocol || r.technology, r.port ? `:${r.port}` : ""].join("");
    const secure = r.encrypted === true ? " · TLS" : r.encrypted === false ? " · non cifrato" : "";
    const label = `${mark ? `${mark.text.split(" ")[0]} ` : ""}${r.label}${detail ? ` [${detail}]` : ""}${secure}`;
    const inImpact = impact && (impact.depth.has(r.source) || impact.source === r.source) && (impact.depth.has(r.target) || impact.source === r.target);
    const dashed = r.kind && DASHED_KINDS.includes(r.kind);
    const picked = r.id === selectedEdge;
    const name = (id: string) => meta.nodes.find((n) => n.id === id)?.name ?? id;
    return {
      id: r.id, source: r.source, target: r.target, label: picked ? `● ${label}` : label, selected: picked,
      markerEnd: { type: MarkerType.ArrowClosed, color: picked ? "var(--st-selected)" : inImpact ? "var(--st-impact)" : "var(--st-edge)" },
      style: { strokeWidth: picked ? 3.5 : inImpact || mark ? 2.5 : 1.5, stroke: picked ? "var(--st-selected)" : inImpact ? "var(--st-impact)" : mark?.border ?? "var(--st-edge)", strokeDasharray: dashed ? "6 4" : mark?.dash },
      labelStyle: picked ? { fontWeight: 700 } : undefined,
      ariaLabel: `Relazione ${r.kind ? RELATION_LABEL[r.kind] : "non tipizzata"} da ${name(r.source)} a ${name(r.target)}: ${r.label}${mark ? ` (${mark.text})` : ""}${picked ? " (selezionata)" : ""}`,
    };
  });
  const onEdgesChange: OnEdgesChange<(typeof edges)[number]> = (changes) => {
    // Keyboard selection (Tab to an edge, then Enter) arrives as a select change.
    const selection = changes.getByType("select").find((c) => c.selected);
    if (selection) onPickEdge?.(selection.id);
  };
  const onNodesChange: OnNodesChange<(typeof nodes)[number]> = (changes) => {
    for (const c of changes.getByType("dimensions")) if (c.dimensions) measured.current.set(c.id, c.dimensions);
    const selectChanges = changes.getByType("select");
    if (selectChanges.length) {
      if (onSelectionChange) {
        const next = new Set(selectedSet);
        for (const c of selectChanges) {
          if (c.selected) next.add(c.id); else next.delete(c.id);
        }
        onSelectionChange([...next]);
      } else {
        const picked = selectChanges.find((c) => c.selected);
        if (picked) onPick?.(picked.id);
      }
    }
    if (!onChange) return;
    const positions = changes.getByType("position").filter((c) => c.position);
    if (!positions.length) return;
    onChange((m) => ({ ...m, nodes: m.nodes.map((node) => {
      const move = positions.find((c) => c.id === node.id);
      return move?.type === "position" && move.position ? { ...node, position: { ...node.position, ...move.position } } : node;
    }) }), `move:${positions.map((p) => p.id).join(",")}`);
  };
  return (
    <div
      className="h-full min-h-64"
      aria-label="Diagramma C4"
      onDragOver={onDropComponent ? (e) => {
        if (e.dataTransfer.types.includes("application/x-stratum-component")) {
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
        }
      } : undefined}
      onDrop={onDropComponent ? (e) => {
        const componentId = e.dataTransfer.getData("application/x-stratum-component");
        if (!componentId) return;
        e.preventDefault();
        const raw = rf.current ? rf.current.screenToFlowPosition({ x: e.clientX, y: e.clientY }) : { x: 100, y: 100 };
        onDropComponent(componentId, snapPosition({ x: Math.round(raw.x), y: Math.round(raw.y) }, snapToGrid));
      } : undefined}
    >
      <ReactFlow
        onInit={(inst) => { rf.current = inst as unknown as ReactFlowInstance; }}
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeClick={(_, node) => {
          onPick?.(node.id);
        }}
        onNodeContextMenu={onNodeMenu ? (event, node) => { event.preventDefault(); onPick?.(node.id); onNodeMenu(node.id, event.clientX, event.clientY); } : undefined}
        nodeTypes={NODE_TYPES}
        onNodeDoubleClick={(event, node) => {
          if (onRename && (event.target as Element).closest("[data-node-name]")) onRenameStart?.(node.id);
          else onNodeEdit?.(node.id);
        }}
        zoomOnDoubleClick={!onChange}
        onEdgeClick={(_, edge) => onPickEdge?.(edge.id)}
        onEdgeDoubleClick={(_, edge) => { onPickEdge?.(edge.id); onEdgeEdit?.(edge.id); }}
        onEdgeContextMenu={(event, edge) => {
          if (!onEdgeMenu) return;
          event.preventDefault();
          onPickEdge?.(edge.id);
          onEdgeMenu(edge.id, event.clientX, event.clientY);
        }}
        onPaneClick={() => { onPickEdge?.(null); onSelectionChange?.([]); }}
        onReconnect={(edge, connection) => {
          if (!onChange || !connection.source || !connection.target) return;
          onChange((m) => reconnectRelationship(m, edge.id, connection.source, connection.target));
          onPickEdge?.(edge.id);
        }}
        onConnect={(connection) => {
          if (!onChange || !connection.source || !connection.target || connection.source === connection.target) return;
          onChange((m) => ({ ...m, relationships: [...m.relationships, { id: freeId("rel", m.relationships.map((r) => r.id)), source: connection.source, target: connection.target, label: "Usa", kind: "dependency" }] }));
        }}
        nodesDraggable={!!onChange}
        nodesConnectable={!!onChange}
        edgesReconnectable={!!onChange}
        snapToGrid={snapToGrid}
        snapGrid={[GRID_SIZE, GRID_SIZE]}
        multiSelectionKeyCode={["Control", "Meta", "Shift"]}
        selectionKeyCode="Shift"
        deleteKeyCode={null}
        onlyRenderVisibleElements={meta.nodes.length > 150}
        fitView
        minZoom={0.05}
        maxZoom={2}
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={GRID_SIZE} />
        <Controls showInteractive={false} />
        <MiniMap pannable zoomable ariaLabel="Minimappa" nodeColor="#99f6e4" nodeStrokeColor="#0f766e" nodeStrokeWidth={3} maskColor="rgba(231, 229, 228, 0.6)" />
      </ReactFlow>
    </div>
  );
}
