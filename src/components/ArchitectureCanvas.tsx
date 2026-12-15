import { Background, Controls, MarkerType, MiniMap, Position, ReactFlow, type OnNodesChange } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { DASHED_KINDS, ELEMENT_LABEL, freeId, type ArchitectureMeta, type PaletteComponent } from "../lib/architecture";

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
}

export function ArchitectureCanvas({ meta, onChange, selected, onPick, components, marks, impact }: Props) {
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
    return {
      id: r.id, source: r.source, target: r.target, label,
      markerEnd: { type: MarkerType.ArrowClosed },
      style: { strokeWidth: inImpact || mark ? 2.5 : 1.5, stroke: inImpact ? "#c2410c" : mark?.border, strokeDasharray: dashed ? "6 4" : mark?.dash },
      ariaLabel: `${r.source}: ${r.label}: ${r.target}${mark ? ` (${mark.text})` : ""}`,
    };
  });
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
        onNodeClick={(_, node) => onPick?.(node.id)}
        onConnect={(connection) => {
          if (!onChange || !connection.source || !connection.target || connection.source === connection.target) return;
          onChange((m) => ({ ...m, relationships: [...m.relationships, { id: freeId("rel", m.relationships.map((r) => r.id)), source: connection.source, target: connection.target, label: "Usa", kind: "dependency" }] }));
        }}
        nodesDraggable={!!onChange}
        nodesConnectable={!!onChange}
        edgesReconnectable={false}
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
