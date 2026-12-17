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
  /** Innermost group holding the element (logical placement). */
  group?: string;
  [key: string]: unknown;
}
export type GroupKind = "cloud" | "region" | "zone" | "vpc" | "subnet" | "cluster" | "node_group" | "worker_node" | "namespace" | "boundary";
/** A boundary on the diagram (cloud, region, cluster, namespace…). Positions are absolute, like nodes. */
export interface C4Group {
  id: string;
  name: string;
  kind: GroupKind;
  parent?: string;
  position: { x: number; y: number };
  width: number;
  height: number;
  collapsed?: boolean;
}
export type RelationKind = "http" | "tcp" | "database" | "messaging" | "streaming" | "replication" | "backup" | "monitoring" | "authentication" | "secret" | "deployment" | "storage" | "routing" | "dependency" | "containment" | "management"
  | "controls" | "schedules" | "reads" | "writes" | "publishes" | "consumes" | "authorization" | "telemetry" | "logs" | "restores_from" | "fails_over_to" | "trusts";
/** Where a relationship comes from: declared by hand, imported from files, found by Live Discovery, or verified. */
export type RelationEvidence = "declared" | "imported" | "discovered" | "verified";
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
  /** Environment the link exists in, when it differs by environment. */
  environment?: string;
  evidence?: RelationEvidence;
  note?: string;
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
  groups?: C4Group[];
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
  scope: "architecture" | "group" | "node" | "relationship";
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
  controls: "Controlla", schedules: "Schedulato su", reads: "Legge da", writes: "Scrive su", publishes: "Pubblica su", consumes: "Consuma da",
  authorization: "Autorizzazione", telemetry: "Invia telemetria", logs: "Invia log", restores_from: "Ripristina da", fails_over_to: "Failover verso", trusts: "Si fida di",
};
export const EVIDENCE_LABEL: Record<RelationEvidence, string> = { declared: "Dichiarata", imported: "Importata da file", discovered: "Rilevata (Live Discovery)", verified: "Verificata" };
/** How to read the arrow of each kind: the source is always the element the sentence starts from. */
export const RELATION_HINT: Partial<Record<RelationKind, string>> = {
  routing: "L'origine instrada il traffico verso la destinazione (Ingress → Service, Service → Deployment). Se la destinazione cade, l'origine non serve più traffico.",
  containment: "L'origine è contenuta nella destinazione (Deployment → Namespace, Namespace → Cluster). Se il contenitore cade, cade anche il contenuto.",
  management: "L'origine gestisce la destinazione (Operator → StatefulSet, Argo CD → Deployment). Un guasto del gestore non ferma ciò che gestisce.",
  monitoring: "L'origine osserva la destinazione (Prometheus → API). Non propaga i guasti.",
  dependency: "L'origine ha bisogno della destinazione per funzionare.",
  controls: "L'origine controlla la destinazione (Deployment → ReplicaSet → Pod). Se il controller si ferma i Pod restano in esecuzione: il guasto non si propaga.",
  schedules: "L'origine gira sulla destinazione (Pod → Worker node). Se il nodo cade, cade anche il Pod.",
  reads: "L'origine legge dati dalla destinazione.",
  writes: "L'origine scrive dati sulla destinazione.",
  publishes: "L'origine pubblica messaggi o eventi sulla destinazione (broker, topic).",
  consumes: "L'origine consuma messaggi o eventi dalla destinazione.",
  authorization: "L'origine chiede alla destinazione se un'operazione è permessa (policy engine, Keycloak).",
  telemetry: "L'origine invia metriche o tracce alla destinazione (OpenTelemetry Collector). Un collector giù non ferma l'origine.",
  logs: "L'origine invia log alla destinazione. Un sistema di log giù non ferma l'origine.",
  restores_from: "L'origine si ripristina dalla destinazione (backup, snapshot). Conta solo durante un ripristino.",
  fails_over_to: "In caso di guasto l'origine passa alla destinazione (sito o istanza secondaria).",
  trusts: "L'origine accetta identità o certificati emessi dalla destinazione (IdP, CA). Se la destinazione non è raggiungibile la fiducia può cadere.",
};
/** Drawn dashed: asynchronous or out-of-band links (same set as the SVG export). */
export const DASHED_KINDS: RelationKind[] = ["messaging", "streaming", "replication", "backup", "monitoring", "management", "controls", "publishes", "consumes", "telemetry", "logs", "restores_from", "fails_over_to"];
/** Links whose failure does not take the source down: excluded from blast radius. */
export const NON_PROPAGATING: RelationKind[] = ["monitoring", "backup", "deployment", "management", "controls", "telemetry", "logs", "restores_from", "fails_over_to"];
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
  const id = freeId(c.id, itemIds(meta));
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
  const id = freeId(`${base}-copy`, itemIds(meta));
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

// ---- Groups (Stratum 3.0 §11.6) -------------------------------------------------------------

export const GROUP_LABEL: Record<GroupKind, string> = {
  cloud: "Cloud / account", region: "Region", zone: "Availability Zone", vpc: "VPC / rete", subnet: "Subnet",
  cluster: "Cluster", node_group: "Node group", worker_node: "Worker node", namespace: "Namespace", boundary: "Confine (sicurezza o logico)",
};
/** Kinds each group may sit in (same table as `architecture.rs`); a top-level group is always allowed. */
export const GROUP_PARENTS: Record<GroupKind, GroupKind[]> = {
  cloud: [], region: ["cloud"], zone: ["region"], vpc: ["cloud", "region"], subnet: ["vpc", "zone"],
  cluster: ["cloud", "region", "zone", "vpc", "subnet"], node_group: ["cluster"], worker_node: ["node_group", "cluster", "subnet", "zone"],
  namespace: ["cluster"], boundary: ["cloud", "region", "zone", "vpc", "subnet", "cluster", "node_group", "worker_node", "namespace", "boundary"],
};
const GROUP_SHORT: Record<GroupKind, string> = {
  cloud: "Cloud", region: "Region", zone: "AZ", vpc: "VPC", subnet: "Subnet", cluster: "Cluster",
  node_group: "Node group", worker_node: "Worker node", namespace: "Namespace", boundary: "Confine",
};
export const GROUP_HEADER = 36;
const GROUP_PAD = 30;
const WRAP_HEIGHT = 170;
export const GROUP_MIN = { width: 200, height: 120 };
export const GROUP_COLLAPSED = { width: 240, height: 76 };

const groupsOf = (m: ArchitectureMeta) => m.groups ?? [];
/** Every id in the view: nodes and groups share one namespace (they are all canvas items). */
export const itemIds = (m: ArchitectureMeta) => [...m.nodes.map((n) => n.id), ...groupsOf(m).map((g) => g.id)];

/** Groups ordered parents first (the canvas needs a parent before its children). */
export function groupsByDepth(m: ArchitectureMeta): C4Group[] {
  const groups = groupsOf(m);
  const depth = (g: C4Group, seen = new Set<string>()): number => {
    const p = g.parent && groups.find((x) => x.id === g.parent);
    if (!p || seen.has(p.id)) return 0;
    seen.add(p.id);
    return 1 + depth(p, seen);
  };
  return [...groups].sort((a, b) => depth(a) - depth(b));
}

/** Group ids from `id` up to the root, `id` first. */
export function groupChain(m: ArchitectureMeta, id: string | undefined): string[] {
  const out: string[] = [];
  for (let g = groupsOf(m).find((x) => x.id === id); g && !out.includes(g.id); g = groupsOf(m).find((x) => x.id === g!.parent)) out.push(g.id);
  return out;
}

/** `id` and every group nested in it. */
export function groupTree(m: ArchitectureMeta, id: string): Set<string> {
  const out = new Set([id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const g of groupsOf(m)) if (g.parent && out.has(g.parent) && !out.has(g.id)) { out.add(g.id); grew = true; }
  }
  return out;
}

/** Elements inside a group, at any depth. */
export function nodesInGroup(m: ArchitectureMeta, id: string): C4Node[] {
  const tree = groupTree(m, id);
  return m.nodes.filter((n) => n.group && tree.has(n.group));
}

export function canNest(m: ArchitectureMeta, id: string, parent: string | undefined): boolean {
  if (!parent) return true;
  const g = groupsOf(m).find((x) => x.id === id);
  const p = groupsOf(m).find((x) => x.id === parent);
  return !!g && !!p && !groupTree(m, id).has(parent) && GROUP_PARENTS[g.kind].includes(p.kind);
}

/**
 * Adds a group. With `wrap`, it is sized around those elements and becomes their group; it nests in
 * their common group when the kinds allow it.
 */
export function addGroup(m: ArchitectureMeta, kind: GroupKind, wrap: string[] = [], at?: { x: number; y: number }): { meta: ArchitectureMeta; id: string } {
  const id = freeId(kind.replace("_", "-"), itemIds(m));
  const inside = m.nodes.filter((n) => wrap.includes(n.id));
  let position = at ?? { x: 0, y: 0 };
  let width = 480, height = 320;
  if (inside.length) {
    const minX = Math.min(...inside.map((n) => n.position.x)), minY = Math.min(...inside.map((n) => n.position.y));
    const maxX = Math.max(...inside.map((n) => n.position.x + (n.width ?? DEFAULT_NODE_WIDTH)));
    // Unsized elements grow with badges and details: leave room for the tallest standard box.
    const maxY = Math.max(...inside.map((n) => n.position.y + (n.height ?? WRAP_HEIGHT)));
    position = { x: minX - GROUP_PAD, y: minY - GROUP_PAD - GROUP_HEADER };
    width = Math.max(GROUP_MIN.width, maxX - minX + 2 * GROUP_PAD);
    height = Math.max(GROUP_MIN.height, maxY - minY + 2 * GROUP_PAD + GROUP_HEADER);
  } else if (!at) {
    const right = Math.max(0, ...m.nodes.map((n) => n.position.x + (n.width ?? DEFAULT_NODE_WIDTH)), ...groupsOf(m).map((g) => g.position.x + g.width));
    position = { x: right + 80, y: 0 };
  }
  const common = new Set(inside.map((n) => n.group));
  const shared = common.size === 1 ? [...common][0] : undefined;
  const group: C4Group = { id, name: `${GROUP_SHORT[kind]} ${groupsOf(m).filter((g) => g.kind === kind).length + 1}`, kind, position, width, height };
  let next: ArchitectureMeta = { ...m, groups: [...groupsOf(m), group], nodes: m.nodes.map((n) => (wrap.includes(n.id) ? { ...n, group: id } : n)) };
  if (shared && canNest(next, id, shared)) next = { ...next, groups: next.groups!.map((g) => (g.id === id ? { ...g, parent: shared } : g)) };
  return { meta: next, id };
}

/** Moves a group and, with it, everything it contains. */
export function moveGroup(m: ArchitectureMeta, id: string, to: { x: number; y: number }): ArchitectureMeta {
  const g = groupsOf(m).find((x) => x.id === id);
  if (!g) return m;
  const dx = to.x - g.position.x, dy = to.y - g.position.y;
  if (!dx && !dy) return m;
  const tree = groupTree(m, id);
  const shift = (p: { x: number; y: number }) => ({ x: p.x + dx, y: p.y + dy });
  return {
    ...m,
    groups: groupsOf(m).map((x) => (tree.has(x.id) ? { ...x, position: shift(x.position) } : x)),
    nodes: m.nodes.map((n) => (n.group && tree.has(n.group) ? { ...n, position: shift(n.position) } : n)),
  };
}

export function resizeGroup(m: ArchitectureMeta, id: string, width: number, height: number): ArchitectureMeta {
  const w = Math.round(Math.min(6000, Math.max(GROUP_MIN.width, width))), h = Math.round(Math.min(6000, Math.max(GROUP_MIN.height, height)));
  return { ...m, groups: groupsOf(m).map((g) => (g.id === id ? { ...g, width: w, height: h } : g)) };
}

export function updateGroup(m: ArchitectureMeta, id: string, patch: Partial<Pick<C4Group, "name" | "kind" | "collapsed">>): ArchitectureMeta {
  return { ...m, groups: groupsOf(m).map((g) => (g.id === id ? { ...g, ...patch } : g)) };
}

/** Changes the parent; a cycle or an incompatible kind leaves the model unchanged. */
export function setGroupParent(m: ArchitectureMeta, id: string, parent: string | undefined): ArchitectureMeta {
  if (!canNest(m, id, parent)) return m;
  return { ...m, groups: groupsOf(m).map((g) => {
    if (g.id !== id) return g;
    const next = { ...g, parent };
    if (!parent) delete next.parent;
    return next;
  }) };
}

/** Removes a group only: what it contained moves up to its parent. */
export function removeGroup(m: ArchitectureMeta, id: string): ArchitectureMeta {
  const g = groupsOf(m).find((x) => x.id === id);
  if (!g) return m;
  const up = <T extends { group?: string; parent?: string }>(x: T, key: "group" | "parent"): T => {
    if (x[key] !== id) return x;
    const next = { ...x };
    if (g.parent) next[key] = g.parent; else delete next[key];
    return next;
  };
  return { ...m, groups: groupsOf(m).filter((x) => x.id !== id).map((x) => up(x, "parent")), nodes: m.nodes.map((n) => up(n, "group")) };
}

/** Innermost open group whose box holds the element's centre: membership after a drag. */
export function containingGroup(m: ArchitectureMeta, node: C4Node): string | undefined {
  const cx = node.position.x + (node.width ?? DEFAULT_NODE_WIDTH) / 2, cy = node.position.y + (node.height ?? DEFAULT_NODE_HEIGHT) / 2;
  const hidden = new Set(groupsOf(m).filter((g) => g.collapsed).flatMap((g) => [...groupTree(m, g.id)]));
  const hits = groupsByDepth(m).filter((g) => !hidden.has(g.id) && cx >= g.position.x && cx <= g.position.x + g.width && cy >= g.position.y + GROUP_HEADER && cy <= g.position.y + g.height);
  return hits[hits.length - 1]?.id;
}

export function regroupNode(m: ArchitectureMeta, id: string): ArchitectureMeta {
  const node = m.nodes.find((n) => n.id === id);
  if (!node) return m;
  const group = containingGroup(m, node);
  if (group === node.group) return m;
  return { ...m, nodes: m.nodes.map((n) => {
    if (n.id !== id) return n;
    const next = { ...n, group };
    if (!group) delete next.group;
    return next;
  }) };
}

/** What stands for an element on the canvas: itself, or its outermost folded group. */
export function visibleItem(m: ArchitectureMeta, nodeId: string): string {
  const node = m.nodes.find((n) => n.id === nodeId);
  const folded = groupChain(m, node?.group).filter((id) => groupsOf(m).find((g) => g.id === id)?.collapsed);
  return folded[folded.length - 1] ?? nodeId;
}

/** Failure of a whole group: its elements fail, and so does everything depending on them. */
export function groupBlastRadius(m: ArchitectureMeta, id: string): { failed: Set<string>; depth: Map<string, number> } {
  const failed = new Set(nodesInGroup(m, id).map((n) => n.id));
  const depth = new Map<string, number>();
  for (const f of failed) {
    for (const [n, d] of blastRadius(m, f)) if (!failed.has(n) && (depth.get(n) ?? Infinity) > d) depth.set(n, d);
  }
  return { failed, depth };
}

/**
 * A Kubernetes workload drawn the way the cluster works (Stratum 3.0 §11.10): Deployment controls a
 * ReplicaSet that controls the Pod; Service routes to an EndpointSlice that lists the Pod; the Pod
 * runs on a worker node and belongs to a namespace (a group). Element types follow the view's level.
 */
export function insertKubernetesWorkload(meta: ArchitectureMeta, components: Map<string, PaletteComponent>, at: { x: number; y: number }): { meta: ArchitectureMeta; ids: string[] } {
  let m = meta;
  const ids: Record<string, string> = {};
  const place: [string, string, number, number][] = [
    ["deployment", "k8s-deployment", 0, 0], ["replicaset", "k8s-replicaset", 300, 0], ["pod", "k8s-pod", 600, 120],
    ["service", "k8s-service", 0, 240], ["endpoints", "k8s-endpointslice", 300, 240], ["node", "k8s-worker-node", 900, 120],
  ];
  for (const [key, component, dx, dy] of place) {
    const c = components.get(component);
    if (!c) return { meta, ids: [] };
    const added = addComponent(m, c, { x: at.x + dx, y: at.y + dy + GROUP_HEADER + GROUP_PAD });
    m = added.meta; ids[key] = added.id;
  }
  const links: [string, string, RelationKind, string][] = [
    ["deployment", "replicaset", "controls", "Gestisce"], ["replicaset", "pod", "controls", "Mantiene"],
    ["service", "endpoints", "routing", "Instrada"], ["endpoints", "pod", "routing", "Elenca"], ["pod", "node", "schedules", "Gira su"],
  ];
  for (const [s, t, kind, label] of links) {
    m = { ...m, relationships: [...m.relationships, { id: freeId("rel", m.relationships.map((r) => r.id)), source: ids[s], target: ids[t], label, kind }] };
  }
  const workload = ["deployment", "replicaset", "pod", "service", "endpoints"].map((k) => ids[k]);
  const ns = addGroup(m, "namespace", workload);
  return { meta: ns.meta, ids: [...Object.values(ids), ns.id] };
}
