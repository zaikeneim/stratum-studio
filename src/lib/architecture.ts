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
  /** Palette component id; `properties` are typed by it. */
  component?: string;
  properties?: Record<string, string | number | boolean>;
  /** Optional persisted visual size (layout only; ignored by semantic diff). */
  width?: number;
  height?: number;
  [key: string]: unknown;
}
export type RelationKind = "http" | "tcp" | "database" | "messaging" | "streaming" | "replication" | "backup" | "monitoring" | "authentication" | "secret" | "deployment" | "storage" | "routing" | "dependency" | "containment" | "management";
export interface C4Relationship {
  id: string;
  source: string;
  target: string;
  label: string;
  technology?: string;
  kind?: RelationKind;
  protocol?: string;
  port?: number;
  auth?: string;
  encrypted?: boolean;
  criticality?: string;
  [key: string]: unknown;
}
export type BranchStatus = "active" | "archived" | "rejected" | "promoted";
export interface ArchitectureMeta extends Meta {
  kind: "architecture";
  scenario: "as-is" | "to-be";
  level: C4Level;
  environment: string;
  criticality: string;
  baseline?: string;
  snapshot_of?: string;
  snapshot_date?: string;
  branch_status?: BranchStatus;
  implemented_on?: string;
  verified_on?: string;
  promoted_from?: string;
  promoted_on?: string;
  nodes: C4Node[];
  relationships: C4Relationship[];
}
export interface Finding {
  node_id: string;
  relationship_id?: string;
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
export interface Comparison {
  changes: ArchitectureChange[];
  introduced: Finding[];
  resolved: Finding[];
}
export interface PaletteProperty {
  key: string;
  label: string;
  type: "text" | "number" | "bool" | "enum";
  options?: string[];
  min?: number;
  max?: number;
}
export interface PaletteComponent {
  id: string;
  title: string;
  element_type: "system" | "container" | "component";
  asset_type?: string;
  technology: string;
  description?: string;
  commands: string[];
  properties: PaletteProperty[];
}
export interface PaletteCategory {
  category: string;
  title: string;
  version: number;
  components: PaletteComponent[];
}
export interface Promotion {
  baseline: string;
  snapshot: string;
  rebased: string[];
}

export const RELATION_LABEL: Record<RelationKind, string> = {
  http: "HTTP/HTTPS", tcp: "TCP", database: "Connessione database", messaging: "Messaging", streaming: "Event streaming",
  replication: "Replica", backup: "Backup", monitoring: "Monitoraggio", authentication: "Autenticazione", secret: "Lettura segreti",
  deployment: "Deployment", storage: "Storage", routing: "Instradamento di rete", dependency: "Dipendenza funzionale",
  containment: "Contenimento", management: "Gestione",
};
/** How to read the arrow of each kind: the source is always the element the sentence starts from. */
export const RELATION_HINT: Partial<Record<RelationKind, string>> = {
  routing: "L'origine instrada il traffico verso la destinazione (Ingress → Service, Service → Deployment). Se la destinazione cade, l'origine non serve più traffico.",
  containment: "L'origine è contenuta nella destinazione (Deployment → Namespace, Namespace → Cluster). Se il contenitore cade, cade anche il contenuto.",
  management: "L'origine gestisce la destinazione (Operator → StatefulSet, Argo CD → Deployment). Un guasto del gestore non ferma ciò che gestisce.",
  monitoring: "L'origine osserva la destinazione (Prometheus → API). Non propaga i guasti.",
  dependency: "L'origine ha bisogno della destinazione per funzionare.",
};
/** Drawn dashed: asynchronous or out-of-band links (same set as the SVG export). */
export const DASHED_KINDS: RelationKind[] = ["messaging", "streaming", "replication", "backup", "monitoring", "management"];
/** Links whose failure does not take the source down: excluded from blast radius. */
export const NON_PROPAGATING: RelationKind[] = ["monitoring", "backup", "deployment", "management"];
export const BRANCH_LABEL: Record<BranchStatus, string> = { active: "Attiva", archived: "Archiviata", rejected: "Scartata", promoted: "Promossa" };

export const ELEMENT_LABEL: Record<ElementType, string> = { person: "Persona", system: "Sistema", container: "Container C4", component: "Componente" };
export const LEVEL_LABEL: Record<C4Level, string> = { context: "Contesto", container: "Container", component: "Componenti" };
export const ELEMENTS: Record<C4Level, ElementType[]> = {
  context: ["person", "system"], container: ["person", "system", "container"], component: ["person", "system", "container", "component"],
};

/** Swaps source and target of a relationship. */
export function reverseRelationship(m: ArchitectureMeta, id: string): ArchitectureMeta {
  return { ...m, relationships: m.relationships.map((r) => (r.id === id ? { ...r, source: r.target, target: r.source } : r)) };
}

/** Moves the ends of a relationship; a loop or an unknown element leaves the model unchanged. */
export function reconnectRelationship(m: ArchitectureMeta, id: string, source: string, target: string): ArchitectureMeta {
  const known = (n: string) => m.nodes.some((x) => x.id === n);
  if (source === target || !known(source) || !known(target)) return m;
  return { ...m, relationships: m.relationships.map((r) => (r.id === id ? { ...r, source, target } : r)) };
}

export function removeRelationship(m: ArchitectureMeta, id: string): ArchitectureMeta {
  return { ...m, relationships: m.relationships.filter((r) => r.id !== id) };
}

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
  const copy = structuredClone(base);
  for (const field of ["snapshot_of", "snapshot_date", "promoted_from", "promoted_on"] as const) delete copy[field];
  const root = base.snapshot_of ?? base.id;
  return { ...copy, id: freeId(`${root}-to-be`, ids), title: `${base.title.replace(/ · snapshot .*$/, "")} — TO-BE`, scenario: "to-be", baseline: base.id, branch_status: "active" };
}

/** A view that Stratum treats as history: frozen snapshot or promoted branch. */
export function isFrozen(meta: ArchitectureMeta): boolean {
  return !!meta.snapshot_of || meta.branch_status === "promoted";
}

/**
 * Elements affected if `id` fails: everything that depends on it, directly or transitively.
 * A relationship means "source uses target"; monitoring, backup and deployment links do not propagate.
 * Returns the distance (1 = direct dependent).
 */
export function blastRadius(meta: ArchitectureMeta, id: string): Map<string, number> {
  const depth = new Map<string, number>();
  let frontier = [id];
  for (let d = 1; frontier.length; d++) {
    const next: string[] = [];
    for (const target of frontier) {
      for (const r of meta.relationships) {
        if (r.target !== target || (r.kind && NON_PROPAGATING.includes(r.kind)) || r.source === id || depth.has(r.source)) continue;
        depth.set(r.source, d);
        next.push(r.source);
      }
    }
    frontier = next;
  }
  return depth;
}

/** Adds a palette component, with the C4 type the view's level allows. */
export function addComponent(meta: ArchitectureMeta, c: PaletteComponent, at: { x: number; y: number }): { meta: ArchitectureMeta; id: string } {
  const id = freeId(c.id, meta.nodes.map((n) => n.id));
  const allowed = ELEMENTS[meta.level];
  const element_type: ElementType = allowed.includes(c.element_type) ? c.element_type : allowed.includes("container") ? "container" : "system";
  const node: C4Node = { id, name: c.title, element_type, technology: c.technology, component: c.id, position: at };
  return { meta: { ...meta, nodes: [...meta.nodes, node] }, id };
}

/** Undo history. Consecutive updates with the same key (a drag, typing in one field) are one step. */
export interface History<T> {
  past: T[];
  present: T;
  future: T[];
  key?: string;
}
export const historyOf = <T>(present: T): History<T> => ({ past: [], present, future: [] });
export function record<T>(h: History<T>, next: T, key?: string): History<T> {
  if (next === h.present) return h;
  if (key !== undefined && key === h.key) return { ...h, present: next, future: [] };
  return { past: [...h.past, h.present].slice(-200), present: next, future: [], key };
}
export function undo<T>(h: History<T>): History<T> {
  if (!h.past.length) return h;
  return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] };
}
export function redo<T>(h: History<T>): History<T> {
  if (!h.future.length) return h;
  return { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) };
}

/** Removing an element also removes every incident relationship. */
export function renameNode(meta: ArchitectureMeta, id: string, name: string): ArchitectureMeta {
  return { ...meta, nodes: meta.nodes.map((n) => (n.id === id ? { ...n, name } : n)) };
}

/**
 * Pastes a copy of an element, offset so it does not cover the original. Relationships are not copied,
 * and neither is the inventory link: two elements claiming the same asset would be false evidence.
 */
export function pasteNode(meta: ArchitectureMeta, source: C4Node): { meta: ArchitectureMeta; id: string } {
  const base = source.id.replace(/-copy-\d+$/, "");
  const id = freeId(`${base}-copy`, meta.nodes.map((n) => n.id));
  // Repeated pastes cascade instead of stacking on the same spot.
  const position = { x: source.position.x + 40, y: source.position.y + 40 };
  while (meta.nodes.some((n) => n.position.x === position.x && n.position.y === position.y)) { position.x += 40; position.y += 40; }
  const copy: C4Node = { ...structuredClone(source), id, name: `${source.name} (copia)`, position };
  delete copy.asset_id;
  return { meta: { ...meta, nodes: [...meta.nodes, copy] }, id };
}

export function removeNode(meta: ArchitectureMeta, id: string): ArchitectureMeta {
  return { ...meta, nodes: meta.nodes.filter((n) => n.id !== id), relationships: meta.relationships.filter((r) => r.source !== id && r.target !== id) };
}

/** Removes multiple elements and every incident relationship in one undo step. */
export function removeNodes(meta: ArchitectureMeta, ids: Iterable<string>): ArchitectureMeta {
  const drop = new Set(ids);
  if (!drop.size) return meta;
  return {
    ...meta,
    nodes: meta.nodes.filter((n) => !drop.has(n.id)),
    relationships: meta.relationships.filter((r) => !drop.has(r.source) && !drop.has(r.target)),
  };
}

export const GRID_SIZE = 20;
export const DEFAULT_NODE_WIDTH = 220;
export const DEFAULT_NODE_HEIGHT = 100;

export function snapPosition(pos: { x: number; y: number }, enabled: boolean): { x: number; y: number } {
  if (!enabled) return pos;
  return { x: Math.round(pos.x / GRID_SIZE) * GRID_SIZE, y: Math.round(pos.y / GRID_SIZE) * GRID_SIZE };
}

/** Persists a resized node box within backend schema limits (160–640 × 64–480). */
export function resizeNode(meta: ArchitectureMeta, id: string, width: number, height: number): ArchitectureMeta {
  const w = Math.round(Math.min(640, Math.max(160, width)));
  const h = Math.round(Math.min(480, Math.max(64, height)));
  return { ...meta, nodes: meta.nodes.map((n) => (n.id === id ? { ...n, width: w, height: h } : n)) };
}

export type AlignMode = "left" | "center" | "right" | "top" | "middle" | "bottom";
export type DistributeAxis = "horizontal" | "vertical";

/** Aligns 2+ selected nodes along an edge or centre line. */
export function alignNodes(meta: ArchitectureMeta, ids: string[], mode: AlignMode, snap = false): ArchitectureMeta {
  const pick = new Set(ids);
  const targets = meta.nodes.filter((n) => pick.has(n.id));
  if (targets.length < 2) return meta;
  const w = (n: C4Node) => n.width ?? DEFAULT_NODE_WIDTH;
  const h = (n: C4Node) => n.height ?? DEFAULT_NODE_HEIGHT;
  const minX = Math.min(...targets.map((n) => n.position.x));
  const maxX = Math.max(...targets.map((n) => n.position.x + w(n)));
  const midX = (minX + maxX) / 2;
  const minY = Math.min(...targets.map((n) => n.position.y));
  const maxY = Math.max(...targets.map((n) => n.position.y + h(n)));
  const midY = (minY + maxY) / 2;
  return {
    ...meta,
    nodes: meta.nodes.map((n) => {
      if (!pick.has(n.id)) return n;
      let { x, y } = n.position;
      if (mode === "left") x = minX;
      else if (mode === "center") x = Math.round(midX - w(n) / 2);
      else if (mode === "right") x = maxX - w(n);
      else if (mode === "top") y = minY;
      else if (mode === "middle") y = Math.round(midY - h(n) / 2);
      else if (mode === "bottom") y = maxY - h(n);
      return { ...n, position: snapPosition({ x, y }, snap) };
    }),
  };
}

/** Evenly spaces 3+ selected nodes between the outermost two along the chosen axis. */
export function distributeNodes(meta: ArchitectureMeta, ids: string[], axis: DistributeAxis, snap = false): ArchitectureMeta {
  const pick = new Set(ids);
  const targets = meta.nodes.filter((n) => pick.has(n.id));
  if (targets.length < 3) return meta;
  const sorted = [...targets].sort((a, b) => (axis === "horizontal" ? a.position.x - b.position.x : a.position.y - b.position.y));
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const start = axis === "horizontal" ? first.position.x : first.position.y;
  const end = axis === "horizontal" ? last.position.x : last.position.y;
  const step = (end - start) / (sorted.length - 1);
  const placed = new Map<string, number>();
  sorted.forEach((n, i) => placed.set(n.id, Math.round(start + step * i)));
  return {
    ...meta,
    nodes: meta.nodes.map((n) => {
      const v = placed.get(n.id);
      if (v === undefined) return n;
      const pos = axis === "horizontal" ? { x: v, y: n.position.y } : { x: n.position.x, y: v };
      return { ...n, position: snapPosition(pos, snap) };
    }),
  };
}

/** Finds nodes in a diagram matching text across name, technology, id, component or description. */
export function searchNodes(meta: ArchitectureMeta, query: string): C4Node[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return meta.nodes.filter((n) => `${n.name} ${n.technology ?? ""} ${n.id} ${n.component ?? ""} ${n.description ?? ""}`.toLowerCase().includes(q));
}

/** Evidence-backed operational signals displayed as badges on a canvas node (never fabricated). */
export interface NodeSignals {
  findingsCount: number;
  maxSeverity?: Finding["severity"];
  /** true = monitoring relationship modelled; false = flagged unmonitored by review; undefined = not applicable/unknown. */
  monitored?: boolean;
  openRisks: number;
  sloCount: number;
}

const SEV_RANK: Record<Finding["severity"], number> = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };

/** Aggregates real review findings, modelled monitoring edges, open risks and SLOs per node. */
export function computeNodeSignals(
  meta: ArchitectureMeta,
  findings: Finding[],
  risks: { meta: Record<string, unknown> }[],
  slos: { meta: Record<string, unknown> }[],
): Map<string, NodeSignals> {
  const monitoredIds = new Set<string>();
  for (const r of meta.relationships) {
    if (r.kind === "monitoring") { monitoredIds.add(r.source); monitoredIds.add(r.target); }
  }
  const out = new Map<string, NodeSignals>();
  for (const n of meta.nodes) {
    const nodeFindings = findings.filter((f) => f.node_id === n.id);
    const actionable = nodeFindings.filter((f) => f.severity !== "info");
    let maxSeverity: Finding["severity"] | undefined;
    for (const f of actionable) {
      if (!maxSeverity || SEV_RANK[f.severity] < SEV_RANK[maxSeverity]) maxSeverity = f.severity;
    }
    const unmonitored = nodeFindings.some((f) => f.rule === "unmonitored");
    const monitored = monitoredIds.has(n.id) ? true : unmonitored ? false : undefined;
    const openRisks = n.asset_id
      ? risks.filter((r) => r.meta.status !== "closed" && Array.isArray(r.meta.assets) && r.meta.assets.includes(n.asset_id)).length
      : 0;
    const sloCount = n.asset_id
      ? slos.filter((s) => s.meta.asset === n.asset_id).length
      : 0;
    if (actionable.length || monitored !== undefined || openRisks || sloCount) {
      out.set(n.id, { findingsCount: actionable.length, maxSeverity, monitored, openRisks, sloCount });
    }
  }
  return out;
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
