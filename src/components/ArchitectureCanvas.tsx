import { Background, Controls, MarkerType, Position, ReactFlow, type OnNodesChange } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { ELEMENT_LABEL, freeId, type ArchitectureMeta } from "../lib/architecture";

interface Props {
  meta: ArchitectureMeta;
  onChange?: (update: (meta: ArchitectureMeta) => ArchitectureMeta) => void;
  selected?: string | null;
  onPick?: (id: string) => void;
}

export function ArchitectureCanvas({ meta, onChange, selected, onPick }: Props) {
  const nodes = meta.nodes.map((n) => ({
    id: n.id, position: n.position, selected: n.id === selected,
    sourcePosition: Position.Right, targetPosition: Position.Left,
    ariaLabel: `${ELEMENT_LABEL[n.element_type]}: ${n.name}`,
    style: { width: 220, minHeight: 100, border: `2px solid ${n.element_type === "person" ? "#475569" : "#0f766e"}`, borderRadius: n.element_type === "person" ? 28 : 8, background: n.element_type === "system" ? "#f0fdfa" : "white" },
    data: { label: <div><div className="text-[10px] text-stone-500">{ELEMENT_LABEL[n.element_type]}</div><div className="my-1 font-semibold">{n.name}</div><div className="text-xs text-stone-500">{n.technology || "Tecnologia non specificata"}</div></div> },
  }));
  const onNodesChange: OnNodesChange<(typeof nodes)[number]> = (changes) => {
    const selection = changes.getByType("select").find((c) => c.selected);
    if (selection) onPick?.(selection.id);
    if (!onChange) return;
    const positions = changes.getByType("position").filter((c) => c.position);
    if (!positions.length) return;
    onChange((m) => ({ ...m, nodes: m.nodes.map((node) => {
      const move = positions.find((c) => c.id === node.id);
      return move?.type === "position" && move.position ? { ...node, position: { ...node.position, ...move.position } } : node;
    }) }));
  };
  return (
    <div className="h-full min-h-64" aria-label="Diagramma C4">
      <ReactFlow
        nodes={nodes}
        edges={meta.relationships.map((r) => ({ ...r, label: `${r.label}${r.technology ? ` [${r.technology}]` : ""}`, markerEnd: { type: MarkerType.ArrowClosed }, ariaLabel: `${r.source}: ${r.label}: ${r.target}` }))}
        onNodesChange={onNodesChange}
        onNodeClick={(_, node) => onPick?.(node.id)}
        onConnect={(connection) => {
          if (!onChange || !connection.source || !connection.target || connection.source === connection.target) return;
          onChange((m) => ({ ...m, relationships: [...m.relationships, { id: freeId("rel", m.relationships.map((r) => r.id)), source: connection.source, target: connection.target, label: "Usa" }] }));
        }}
        nodesDraggable={!!onChange}
        nodesConnectable={!!onChange}
        edgesReconnectable={false}
        deleteKeyCode={null}
        fitView
        minZoom={0.15}
        maxZoom={2}
        proOptions={{ hideAttribution: true }}
      >
        <Background />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}
