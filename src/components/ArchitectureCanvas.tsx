import { Background, Controls, MarkerType, MiniMap, Position, ReactFlow, type OnEdgesChange, type OnNodesChange } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { DASHED_KINDS, ELEMENT_LABEL, freeId, reconnectRelationship, RELATION_LABEL, type ArchitectureMeta, type PaletteComponent } from "../lib/architecture";

export type Mark = "added" | "removed" | "changed";
/** Text and line style, not colour alone, carry the meaning of every mark. */
const MARK: Record<Mark, { text: string; border: string; dash?: string; opacity?: number }> = {
  added: { text: "+ Aggiunto", border: "#15803d" },
  changed: { text: "~ Modificato", border: "#b45309", dash: "6 3" },
  removed: { text: "− Rimosso", border: "#b91c1c", dash: "2 3", opacity: 0.55 },
};

interface Props {
  meta: ArchitectureMeta;
  /** Called with a key that groups continuous edits (a drag) into one undo step. */
  onChange?: (update: (meta: ArchitectureMeta) => ArchitectureMeta, key?: string) => void;
  selected?: string | null;
  onPick?: (id: string) => void;
  components?: Map<string, PaletteComponent>;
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
}

export function ArchitectureCanvas({ meta, onChange, selected, onPick, components, marks, impact, selectedEdge, onPickEdge, onEdgeMenu, onEdgeEdit }: Props) {
  const nodes = meta.nodes.map((n) => {
    const mark = marks?.[n.id] ? MARK[marks[n.id]] : undefined;
    const depth = impact?.depth.get(n.id);
    const failing = impact?.source === n.id;
    const kindLabel = (n.component && components?.get(n.component)?.title) || ELEMENT_LABEL[n.element_type];
    const border = failing ? "#b91c1c" : depth ? "#c2410c" : mark?.border ?? (n.element_type === "person" ? "#475569" : "#0f766e");
    const badge = failing ? "✕ Guasto simulato" : depth ? `⚠ Impattato · livello ${depth}` : mark?.text;
    return {
      id: n.id, position: n.position, selected: n.id === selected,
      sourcePosition: Position.Right, targetPosition: Position.Left,
      ariaLabel: `${kindLabel}: ${n.name}${badge ? ` (${badge})` : ""}`,
      style: {
        width: 220, minHeight: 100, borderRadius: n.element_type === "person" ? 28 : 8,
        border: `${failing || depth || mark ? 3 : 2}px ${mark?.dash && !depth && !failing ? "dashed" : "solid"} ${border}`,
        background: failing ? "#fef2f2" : depth ? "#fff7ed" : n.element_type === "system" ? "#f0fdfa" : "white",
        opacity: mark?.opacity ?? 1,
      },
      data: {
        label: <div>
          {badge && <div className="mb-1 text-[11px] font-semibold" style={{ color: border }}>{badge}</div>}
          <div className="text-[10px] text-stone-500">{kindLabel}</div>
          <div className="my-1 font-semibold">{n.name}</div>
          <div className="text-xs text-stone-500">{n.technology || "Tecnologia non specificata"}</div>
        </div>,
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
      markerEnd: { type: MarkerType.ArrowClosed, color: picked ? "#0f766e" : undefined },
      style: { strokeWidth: picked ? 3.5 : inImpact || mark ? 2.5 : 1.5, stroke: picked ? "#0f766e" : inImpact ? "#c2410c" : mark?.border, strokeDasharray: dashed ? "6 4" : mark?.dash },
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
    const selection = changes.getByType("select").find((c) => c.selected);
    if (selection) onPick?.(selection.id);
    if (!onChange) return;
    const positions = changes.getByType("position").filter((c) => c.position);
    if (!positions.length) return;
    onChange((m) => ({ ...m, nodes: m.nodes.map((node) => {
      const move = positions.find((c) => c.id === node.id);
      return move?.type === "position" && move.position ? { ...node, position: { ...node.position, ...move.position } } : node;
    }) }), `move:${positions.map((p) => p.id).join(",")}`);
  };
  return (
    <div className="h-full min-h-64" aria-label="Diagramma C4">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeClick={(_, node) => onPick?.(node.id)}
        onEdgeClick={(_, edge) => onPickEdge?.(edge.id)}
        onEdgeDoubleClick={(_, edge) => { onPickEdge?.(edge.id); onEdgeEdit?.(edge.id); }}
        onEdgeContextMenu={(event, edge) => {
          if (!onEdgeMenu) return;
          event.preventDefault();
          onPickEdge?.(edge.id);
          onEdgeMenu(edge.id, event.clientX, event.clientY);
        }}
        onPaneClick={() => onPickEdge?.(null)}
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
        deleteKeyCode={null}
        onlyRenderVisibleElements={meta.nodes.length > 150}
        fitView
        minZoom={0.05}
        maxZoom={2}
        proOptions={{ hideAttribution: true }}
      >
        <Background />
        <Controls showInteractive={false} />
        <MiniMap pannable zoomable ariaLabel="Minimappa" nodeColor="#99f6e4" nodeStrokeColor="#0f766e" nodeStrokeWidth={3} maskColor="rgba(231, 229, 228, 0.6)" />
      </ReactFlow>
    </div>
  );
}
