import { Background, Controls, Handle, MarkerType, MiniMap, NodeResizer, Panel, Position, ReactFlow, type Node, type NodeProps, type OnEdgesChange, type OnNodesChange, type ReactFlowInstance } from "@xyflow/react";
import { useEffect, useRef, useState } from "react";
import "@xyflow/react/dist/style.css";
import { Activity, Box, Boxes, ChevronDown, ChevronRight, Cloud, Cpu, Database, FolderTree, Gauge, GitBranch, Globe, HardDrive, Inbox, Layers, MapPin, Network, Puzzle, Router, Server, Shield, ShieldAlert, TriangleAlert, User, Workflow, Zap, type LucideIcon } from "lucide-react";
import { DASHED_KINDS, DEFAULT_NODE_WIDTH, EVIDENCE_LABEL, NON_PROPAGATING, ELEMENT_LABEL, freeId, GRID_SIZE, GROUP_COLLAPSED, GROUP_LABEL, groupsByDepth, groupTree, moveGroup, nodesInGroup, reconnectRelationship, regroupNode, RELATION_LABEL, resizeGroup, snapPosition, updateGroup, visibleItem, type ArchitectureMeta, type GroupKind, type NodeSignals, type PaletteComponent } from "../lib/architecture";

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
const GROUP_ICON: Record<GroupKind, LucideIcon> = {
  cloud: Cloud, region: Globe, zone: MapPin, vpc: Network, subnet: Network, cluster: Boxes,
  node_group: Server, worker_node: Cpu, namespace: FolderTree, boundary: Shield,
};
type GroupData = {
  name: string; kind: GroupKind; collapsed: boolean; count: number; badge?: string; badgeColor?: string;
  onToggle?: () => void; onResize?: (width: number, height: number) => void;
};

/** A boundary: title bar with type and fold button; folded, it shows how many elements it hides. */
function GroupView({ data, selected }: NodeProps<Node<GroupData>>) {
  const Icon = GROUP_ICON[data.kind];
  return <>
    {data.onResize && !data.collapsed && <NodeResizer isVisible={selected} minWidth={200} minHeight={120}
      lineStyle={{ borderColor: "var(--st-selected)" }}
      handleStyle={{ width: 8, height: 8, background: "var(--st-selected)", borderRadius: 2, border: "none" }}
      onResizeEnd={(_, p) => data.onResize?.(Math.round(p.width), Math.round(p.height))} />}
    {/* Folded groups stand in for their content: relationships attach to them, never by the user. */}
    <Handle type="target" position={Position.Left} isConnectable={false} style={{ opacity: 0 }} />
    <div className="st-group-title flex items-center gap-1.5 px-2 py-1.5 text-xs font-semibold">
      {data.onToggle && <button type="button" className="nodrag rounded p-0.5 hover:bg-black/10" aria-expanded={!data.collapsed}
        aria-label={`${data.collapsed ? "Espandi" : "Comprimi"} ${data.name}`} onClick={(e) => { e.stopPropagation(); data.onToggle?.(); }}>
        {data.collapsed ? <ChevronRight aria-hidden size={14} /> : <ChevronDown aria-hidden size={14} />}
      </button>}
      <Icon aria-hidden size={14} className="shrink-0" />
      <span data-node-name className="truncate text-[13px]">{data.name}</span>
      <span className="st-node-muted ml-auto shrink-0 text-[10px] font-medium uppercase tracking-wide">{GROUP_LABEL[data.kind].split(" (")[0]}</span>
    </div>
    {data.badge && <div className="px-2 text-[11px] font-semibold" style={{ color: data.badgeColor }}>{data.badge}</div>}
    {data.collapsed && <div className="st-node-muted px-2 text-[11px]">{data.count} {data.count === 1 ? "elemento" : "elementi"} compressi</div>}
    <Handle type="source" position={Position.Right} isConnectable={false} style={{ opacity: 0 }} />
  </>;
}
const NODE_TYPES = { c4: C4NodeView, group: GroupView };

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
  /** Blast radius: failing node (or group, whose elements are `failed`) and the depth of every affected one. */
  impact?: { source: string; depth: Map<string, number>; failed?: Set<string> };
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
  /** Legend of the relationship kinds in the view, each one a layer that can be hidden. */
  legend?: boolean;
}

export function ArchitectureCanvas({ meta, onChange, selected, selectedIds, onPick, onSelectionChange, components, signals, marks, impact, selectedEdge, onPickEdge, onEdgeMenu, onEdgeEdit, onNodeMenu, onRename, renaming, onRenameStart, onRenameEnd, onNodeEdit, onResize, onDropComponent, snapToGrid = false, matchedIds, focusTarget, fitNonce, density = "standard", legend = true }: Props) {
  /** Relationship kinds hidden from the canvas ("" = untyped). View state only: the model is unchanged. */
  const [hiddenKinds, setHiddenKinds] = useState<string[]>([]);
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

  const groups = groupsByDepth(meta);
  const groupById = new Map(groups.map((g) => [g.id, g]));
  // Everything under a folded group is hidden; the folded group itself stays, small.
  const folded = new Set(groups.filter((g) => g.collapsed).flatMap((g) => [...groupTree(meta, g.id)].filter((id) => id !== g.id)));
  const origin = (groupId?: string) => groupById.get(groupId ?? "")?.position ?? { x: 0, y: 0 };
  const groupNodes = groups.map((g) => {
    const mark = marks?.[g.id] ? MARK[marks[g.id]] : undefined;
    const failing = impact?.source === g.id;
    const parent = g.parent && groupById.has(g.parent) ? g.parent : undefined;
    const at = origin(parent);
    const size = g.collapsed ? GROUP_COLLAPSED : { width: g.width, height: g.height };
    const data: GroupData = {
      name: g.name, kind: g.kind, collapsed: !!g.collapsed, count: nodesInGroup(meta, g.id).length,
      badge: failing ? "✕ Guasto simulato del gruppo" : mark?.text, badgeColor: failing ? "var(--st-fail)" : mark?.border,
      onToggle: onChange ? () => onChange((m) => updateGroup(m, g.id, { collapsed: !g.collapsed })) : undefined,
      onResize: onChange ? (w, h) => onChange((m) => resizeGroup(m, g.id, w, h), `resize:${g.id}`) : undefined,
    };
    return {
      id: g.id, type: "group" as const, position: { x: g.position.x - at.x, y: g.position.y - at.y }, parentId: parent, hidden: folded.has(g.id),
      selected: selectedSet.has(g.id), data, measured: measured.current.get(g.id), selectable: true,
      ariaLabel: `${GROUP_LABEL[g.kind]}: ${g.name}${g.collapsed ? ` (compresso, ${data.count} elementi)` : ""}`,
      className: "st-group",
      style: {
        ...size, borderColor: failing ? "var(--st-fail)" : mark?.border, borderStyle: mark?.dash ? "dashed" : undefined,
        background: failing ? "var(--st-fail-bg)" : undefined, opacity: mark?.opacity,
        boxShadow: selectedSet.has(g.id) ? "0 0 0 3px var(--st-selected)" : undefined,
      },
    };
  });
  const elementNodes = meta.nodes.map((n) => {
    const mark = marks?.[n.id] ? MARK[marks[n.id]] : undefined;
    const depth = impact?.depth.get(n.id);
    const failing = impact?.source === n.id || !!impact?.failed?.has(n.id);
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
    const parent = n.group && groupById.has(n.group) ? n.group : undefined;
    const at = origin(parent);
    return {
      id: n.id, type: "c4" as const, position: { x: n.position.x - at.x, y: n.position.y - at.y }, parentId: parent,
      hidden: !!parent && (folded.has(parent) || !!groupById.get(parent)?.collapsed),
      selected: isSelected, data, measured: measured.current.get(n.id),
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
  const nodes = [...groupNodes, ...elementNodes] as Node[];
  // A relationship with an end inside a folded group is drawn once, to the group, as a summary.
  const summaries = new Map<string, { source: string; target: string; count: number }>();
  for (const r of meta.relationships) {
    const source = visibleItem(meta, r.source), target = visibleItem(meta, r.target);
    if (source === r.source && target === r.target) continue;
    if (source === target) continue;
    const key = `${source}>${target}`;
    const s = summaries.get(key) ?? { source, target, count: 0 };
    s.count++;
    summaries.set(key, s);
  }
  const name = (id: string) => meta.nodes.find((n) => n.id === id)?.name ?? groupById.get(id)?.name ?? id;
  const summaryEdges = [...summaries.entries()].map(([key, s]) => ({
    id: `fold:${key}`, source: s.source, target: s.target, label: `${s.count} ${s.count === 1 ? "relazione" : "relazioni"}`,
    selectable: false, focusable: false, reconnectable: false,
    markerEnd: { type: MarkerType.ArrowClosed, color: "var(--st-edge)" },
    style: { strokeWidth: 1.5, stroke: "var(--st-edge)", strokeDasharray: "2 4" },
    ariaLabel: `${s.count} relazioni riassunte da ${name(s.source)} a ${name(s.target)}`,
  }));
  const edges = meta.relationships.filter((r) => !hiddenKinds.includes(r.kind ?? "") && visibleItem(meta, r.source) === r.source && visibleItem(meta, r.target) === r.target).map((r) => {
    const mark = marks?.[r.id] ? MARK[marks[r.id]] : undefined;
    const detail = [r.protocol || r.technology, r.port ? `:${r.port}` : ""].join("");
    const secure = r.encrypted === true ? " · TLS" : r.encrypted === false ? " · non cifrato" : "";
    const label = `${mark ? `${mark.text.split(" ")[0]} ` : ""}${r.label}${detail ? ` [${detail}]` : ""}${secure}`;
    const hit = (id: string) => !!impact && (impact.depth.has(id) || impact.source === id || !!impact.failed?.has(id));
    const inImpact = hit(r.source) && hit(r.target);
    const dashed = r.kind && DASHED_KINDS.includes(r.kind);
    const picked = r.id === selectedEdge;
    return {
      id: r.id, source: r.source, target: r.target, label: picked ? `● ${label}` : label, selected: picked,
      markerEnd: { type: MarkerType.ArrowClosed, color: picked ? "var(--st-selected)" : inImpact ? "var(--st-impact)" : "var(--st-edge)" },
      style: { strokeWidth: picked ? 3.5 : inImpact || mark ? 2.5 : 1.5, stroke: picked ? "var(--st-selected)" : inImpact ? "var(--st-impact)" : mark?.border ?? "var(--st-edge)", strokeDasharray: dashed ? "6 4" : mark?.dash },
      labelStyle: picked ? { fontWeight: 700 } : undefined,
      ariaLabel: `Relazione ${r.kind ? RELATION_LABEL[r.kind] : "non tipizzata"} da ${name(r.source)} a ${name(r.target)}: ${r.label}${r.evidence ? ` (${EVIDENCE_LABEL[r.evidence].toLowerCase()})` : ""}${mark ? ` (${mark.text})` : ""}${picked ? " (selezionata)" : ""}`,
    };
  });
  const allEdges = [...edges, ...summaryEdges];
  const onEdgesChange: OnEdgesChange<(typeof allEdges)[number]> = (changes) => {
    // Keyboard selection (Tab to an edge, then Enter) arrives as a select change.
    const selection = changes.getByType("select").find((c) => c.selected && !c.id.startsWith("fold:"));
    if (selection) onPickEdge?.(selection.id);
  };
  const onNodesChange: OnNodesChange<Node> = (changes) => {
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
    // The canvas reports positions relative to the parent group; the model keeps them absolute.
    onChange((m) => positions.reduce((acc, c) => {
      const g = (acc.groups ?? []).find((x) => x.id === c.id);
      const parentAt = (id?: string) => (acc.groups ?? []).find((x) => x.id === id)?.position ?? { x: 0, y: 0 };
      if (g) {
        const at = parentAt(g.parent);
        return moveGroup(acc, g.id, { x: c.position!.x + at.x, y: c.position!.y + at.y });
      }
      return { ...acc, nodes: acc.nodes.map((node) => {
        if (node.id !== c.id) return node;
        const at = parentAt(node.group);
        return { ...node, position: { x: c.position!.x + at.x, y: c.position!.y + at.y } };
      }) };
    }, m), `move:${positions.map((p) => p.id).join(",")}`);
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
        edges={allEdges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeDragStop={onChange ? (_, __, dragged) => {
          // Dropping an element inside a group box (or out of every box) changes where it belongs.
          const ids = dragged.filter((d) => d.type === "c4").map((d) => d.id);
          if (ids.length) onChange((m) => ids.reduce(regroupNode, m), `move:${dragged.map((d) => d.id).join(",")}`);
        } : undefined}
        onNodeClick={(_, node) => {
          onPick?.(node.id);
        }}
        onNodeContextMenu={onNodeMenu ? (event, node) => { event.preventDefault(); onPick?.(node.id); onNodeMenu(node.id, event.clientX, event.clientY); } : undefined}
        nodeTypes={NODE_TYPES}
        onNodeDoubleClick={(event, node) => {
          if (onRename && node.type === "c4" && (event.target as Element).closest("[data-node-name]")) onRenameStart?.(node.id);
          else onNodeEdit?.(node.id);
        }}
        zoomOnDoubleClick={!onChange}
        onEdgeClick={(_, edge) => { if (!edge.id.startsWith("fold:")) onPickEdge?.(edge.id); }}
        onEdgeDoubleClick={(_, edge) => { if (edge.id.startsWith("fold:")) return; onPickEdge?.(edge.id); onEdgeEdit?.(edge.id); }}
        onEdgeContextMenu={(event, edge) => {
          if (!onEdgeMenu || edge.id.startsWith("fold:")) return;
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
          if (!meta.nodes.some((n) => n.id === connection.source) || !meta.nodes.some((n) => n.id === connection.target)) return;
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
        {legend && meta.relationships.length > 0 && <Panel position="top-right">
          <details className="st-legend max-w-64 rounded border p-2 text-xs shadow-sm">
            <summary className="cursor-pointer font-semibold">Legenda e livelli</summary>
            <ul className="mt-1.5 space-y-1" aria-label="Tipi di relazione nel diagramma">
              {[...new Set(meta.relationships.map((r) => r.kind ?? ""))].sort((a, b) => (a ? RELATION_LABEL[a as keyof typeof RELATION_LABEL] : "~").localeCompare(b ? RELATION_LABEL[b as keyof typeof RELATION_LABEL] : "~")).map((k) => {
                const label = k ? RELATION_LABEL[k as keyof typeof RELATION_LABEL] : "Non tipizzata";
                const dashed = !!k && DASHED_KINDS.includes(k as never);
                const count = meta.relationships.filter((r) => (r.kind ?? "") === k).length;
                return <li key={k || "untyped"}><label className="flex items-center gap-2">
                  <input type="checkbox" checked={!hiddenKinds.includes(k)} aria-label={`Mostra relazioni ${label}`}
                    onChange={(e) => setHiddenKinds((h) => (e.target.checked ? h.filter((x) => x !== k) : [...h, k]))} />
                  <svg aria-hidden width="26" height="8"><line x1="0" y1="4" x2="26" y2="4" stroke="currentColor" strokeWidth="2" strokeDasharray={dashed ? "5 3" : undefined} /></svg>
                  <span>{label} ({count}){k && NON_PROPAGATING.includes(k as never) ? " · non propaga" : ""}</span>
                </label></li>;
              })}
            </ul>
            <p className="st-node-muted mt-1.5">Tratteggio: asincrona o fuori banda. «Non propaga»: esclusa dal blast radius. Nascondere un livello non modifica il modello.</p>
          </details>
        </Panel>}
        <Controls showInteractive={false} />
        <MiniMap pannable zoomable ariaLabel="Minimappa" nodeColor={(n) => (n.type === "group" ? "transparent" : "#99f6e4")} nodeStrokeColor="#0f766e" nodeStrokeWidth={3} maskColor="rgba(231, 229, 228, 0.6)" />
      </ReactFlow>
    </div>
  );
}
