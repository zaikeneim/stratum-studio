import type { Meta } from "../types";

export type C4Level = "context" | "container" | "component";
export type ElementType = "person" | "system" | "container" | "component";
export interface DesignFacts {
  asset_type?: string;
  replicas?: number;
  resource_limits?: boolean;
  exposure?: string;
  auth?: string;
  owner_team?: string;
  last_restore_test?: string;
  quality_gate?: string;
  [key: string]: unknown;
}
export interface C4Node {
  id: string;
  name: string;
  element_type: ElementType;
  technology?: string;
  description?: string;
  asset_id?: string;
  position: { x: number; y: number };
  facts?: DesignFacts;
  [key: string]: unknown;
}
export interface C4Relationship {
  id: string;
  source: string;
  target: string;
  label: string;
  technology?: string;
  [key: string]: unknown;
}
export interface ArchitectureMeta extends Meta {
  kind: "architecture";
  scenario: "as-is" | "to-be";
  level: C4Level;
  environment: string;
  criticality: string;
  baseline?: string;
  nodes: C4Node[];
  relationships: C4Relationship[];
}
export interface Finding {
  node_id: string;
  rule: string;
  severity: "critical" | "high" | "medium" | "low" | "info";
  title: string;
  detail: string;
  evidence: string;
}
export interface ArchitectureChange {
  scope: "architecture" | "node" | "relationship";
  id: string;
  change: "added" | "removed" | "changed";
  fields: string[];
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}
export const ELEMENT_LABEL: Record<ElementType, string> = { person: "Persona", system: "Sistema", container: "Container C4", component: "Componente" };
export const LEVEL_LABEL: Record<C4Level, string> = { context: "Contesto", container: "Container", component: "Componenti" };
export const ELEMENTS: Record<C4Level, ElementType[]> = {
  context: ["person", "system"], container: ["person", "system", "container"], component: ["person", "system", "container", "component"],
};

export function freeId(prefix: string, ids: string[]): string {
  const taken = new Set(ids);
  let n = 1;
  while (taken.has(`${prefix}-${n}`)) n++;
  return `${prefix}-${n}`;
}

export function newArchitecture(ids: string[]): ArchitectureMeta {
  return { id: freeId("arch", ids), kind: "architecture", title: "Nuova architettura", scenario: "as-is", level: "container", environment: "dev", criticality: "medium", nodes: [], relationships: [] };
}

/** A proposal owns its copy; node and relationship ids stay stable for comparison. */
export function propose(base: ArchitectureMeta, ids: string[]): ArchitectureMeta {
  return { ...structuredClone(base), id: freeId(`${base.id}-to-be`, ids), title: `${base.title} — TO-BE`, scenario: "to-be", baseline: base.id };
}

/** Removing an element also removes every incident relationship. */
export function removeNode(meta: ArchitectureMeta, id: string): ArchitectureMeta {
  return { ...meta, nodes: meta.nodes.filter((n) => n.id !== id), relationships: meta.relationships.filter((r) => r.source !== id && r.target !== id) };
}

/** Explicit sample; it never claims to describe the user's infrastructure. */
export function demoArchitecture(ids: string[]): ArchitectureMeta {
  return {
    ...newArchitecture(ids), title: "Demo — Ordini (dati dimostrativi)", environment: "prod", criticality: "critical", tags: ["demo"],
    sources: [{ title: "C4 model — livelli di astrazione", url: "https://c4model.com/diagrams" }],
    nodes: [
      { id: "customer", name: "Cliente", element_type: "person", position: { x: 0, y: 120 } },
      { id: "api", name: "Orders API", element_type: "container", technology: "Node.js", position: { x: 320, y: 120 }, facts: { asset_type: "service", exposure: "public", auth: "", resource_limits: false, owner_team: "Team demo" } },
      { id: "db", name: "Orders DB", element_type: "container", technology: "PostgreSQL", position: { x: 640, y: 120 }, facts: { asset_type: "database", replicas: 1, owner_team: "Team demo" } },
    ],
    relationships: [
      { id: "request", source: "customer", target: "api", label: "Invia ordine", technology: "HTTPS" },
      { id: "persist", source: "api", target: "db", label: "Legge / scrive", technology: "SQL" },
    ],
  };
}
