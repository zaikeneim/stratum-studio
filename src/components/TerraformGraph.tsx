import { Background, Controls, MarkerType, Position, ReactFlow } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useEffect, useState } from "react";
import { moduleGraph, type TfBlock, type TfModule } from "../lib/infra";

const COLOR: Record<TfBlock["kind"], string> = {
  resource: "#0f766e",
  data: "#0369a1",
  module: "#7c3aed",
  variable: "#78716c",
  local: "#a8a29e",
  output: "#b45309",
  provider: "#334155",
};
const WIDTH = 210;
const HEIGHT = 52;

/** Dependency graph of a module, laid out by ELK: an arrow goes from a block to what it uses. */
export function TerraformGraph({ module, onPick }: { module: TfModule; onPick: (block: TfBlock) => void }) {
  const [positions, setPositions] = useState<Record<string, { x: number; y: number }> | null>(null);
  const { nodes, edges } = moduleGraph(module);
  const key = JSON.stringify([nodes.map((n) => n.address), edges.map((e) => e.id)]);

  useEffect(() => {
    let active = true;
    setPositions(null);
    import("elkjs/lib/elk.bundled.js").then(async ({ default: ELK }) => {
      const result = await new ELK().layout({
        id: "root",
        layoutOptions: { "elk.algorithm": "layered", "elk.direction": "RIGHT", "elk.spacing.nodeNode": "24", "elk.layered.spacing.nodeNodeBetweenLayers": "70" },
        children: nodes.map((n) => ({ id: n.address, width: WIDTH, height: HEIGHT })),
        edges: edges.map((e) => ({ id: e.id, sources: [e.source], targets: [e.target] })),
      });
      if (active) setPositions(Object.fromEntries((result.children ?? []).map((c) => [c.id, { x: c.x ?? 0, y: c.y ?? 0 }])));
    });
    return () => {
      active = false;
    };
    // Layout depends only on the graph's shape.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (!nodes.length) return <p className="p-4 text-sm text-stone-500">Nessun blocco nel modulo.</p>;
  if (!positions) return <p className="p-4 text-sm text-stone-500" role="status">Calcolo del grafo…</p>;
  return (
    <div className="h-full min-h-72" aria-label="Grafo delle dipendenze Terraform">
      <ReactFlow
        nodes={nodes.map((n) => ({
          id: n.address,
          position: positions[n.address] ?? { x: 0, y: 0 },
          sourcePosition: Position.Right,
          targetPosition: Position.Left,
          ariaLabel: `${n.kind} ${n.address}`,
          style: { width: WIDTH, minHeight: HEIGHT, padding: 6, border: `2px solid ${COLOR[n.kind]}`, borderRadius: 6, fontSize: 11, textAlign: "left" },
          data: { label: <div><div className="text-[9px] tracking-wide text-stone-500 uppercase">{n.kind}</div><div className="truncate font-mono">{n.address}</div></div> },
        }))}
        edges={edges.map((e) => ({ ...e, markerEnd: { type: MarkerType.ArrowClosed } }))}
        onNodeClick={(_, node) => {
          const block = nodes.find((b) => b.address === node.id);
          if (block) onPick(block);
        }}
        nodesDraggable={false}
        nodesConnectable={false}
        fitView
        minZoom={0.1}
        proOptions={{ hideAttribution: true }}
      >
        <Background />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}
