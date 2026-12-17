import { describe, expect, it } from "vitest";
import { addComponent, addGroup, insertKubernetesWorkload, alignNodes, canNest, groupBlastRadius, groupChain, groupsByDepth, moveGroup, nodesInGroup, regroupNode, removeGroup, setGroupParent, updateGroup, visibleItem, blastRadius, computeNodeSignals, demoArchitecture, distributeNodes, freeId, historyOf, isFrozen, newArchitecture, pasteNode, propose, reconnectRelationship, record, redo, removeNode, removeNodes, removeRelationship, renameNode, resizeNode, reverseRelationship, searchNodes, snapPosition, undo, type ArchitectureMeta, type Finding, type PaletteComponent } from "./architecture";
import { formFromMeta, initialId, metaFromForm } from "./editor";

describe("architecture editing invariants", () => {
  it("creates a blank graph without manufacturing inventory evidence", () => {
    const graph = newArchitecture(["arch-1", "arch-2"]);
    expect(graph.id).toBe("arch-3");
    expect(graph.nodes).toEqual([]);
    expect(graph.relationships).toEqual([]);
    expect(freeId("node", ["node-1", "node-3"])).toBe("node-2");
  });
  it("copies proposals deeply while retaining node and relationship ids", () => {
    const base = demoArchitecture([]);
    base.custom = { preserved: true };
    const proposal = propose(base, [base.id]);
    expect(proposal.baseline).toBe(base.id);
    expect(proposal.scenario).toBe("to-be");
    expect(proposal.nodes.map((n) => n.id)).toEqual(base.nodes.map((n) => n.id));
    expect(proposal.relationships.map((r) => r.id)).toEqual(base.relationships.map((r) => r.id));
    proposal.nodes[2].facts!.replicas = 3;
    expect(base.nodes[2].facts!.replicas).toBe(1);
    expect(proposal.custom).toEqual({ preserved: true });
  });
  it("removes incident edges without deleting unrelated elements or unknown fields", () => {
    const graph = demoArchitecture([]);
    graph.nodes[0].custom = "kept";
    const removed = removeNode(graph, "db");
    expect(removed.relationships.map((r) => r.id)).toEqual(["request"]);
    expect(removed.nodes.map((n) => n.id)).toEqual(["customer", "api"]);
    expect(removed.nodes[0].custom).toBe("kept");
    expect(graph.nodes).toHaveLength(3);
  });
  it("edits ADR fields and preserves unknown frontmatter and source metadata", () => {
    expect(initialId("adr", ["ADR-001", "ADR-003"]).id).toBe("ADR-004");
    const base = { id: "ADR-001", kind: "adr" as const, title: "T", status: "proposed", custom: "kept", sources: [{ title: "C4", version: "1", checked_at: "2026-12-14" }] };
    const form = formFromMeta("adr", base, "## Conseguenze");
    form.values.status = "accepted";
    form.values.decision = "Tre repliche";
    form.values.date = "2026-12-14";
    form.values.architectures = ["arch-1"];
    const meta = metaFromForm("adr", base, form);
    expect(meta.custom).toBe("kept");
    expect(meta.architectures).toEqual(["arch-1"]);
    expect(meta.sources?.[0].checked_at).toBe("2026-12-14");
    expect(meta.status).toBe("accepted");
  });
});

describe("architecture v1.2 model helpers", () => {
  const graph = (): ArchitectureMeta => ({
    ...newArchitecture([]), nodes: ["web", "api", "worker", "db", "mq", "prom", "backup"].map((id, i) => ({ id, name: id, element_type: "container" as const, position: { x: i * 100, y: 0 } })),
    relationships: [
      { id: "r1", source: "web", target: "api", label: "HTTP", kind: "http" },
      { id: "r2", source: "api", target: "db", label: "SQL", kind: "database" },
      { id: "r3", source: "worker", target: "mq", label: "consume", kind: "messaging" },
      { id: "r4", source: "api", target: "mq", label: "publish", kind: "messaging" },
      { id: "r5", source: "prom", target: "db", label: "scrape", kind: "monitoring" },
      { id: "r6", source: "db", target: "backup", label: "dump", kind: "backup" },
      { id: "r7", source: "db", target: "api", label: "cycle", kind: "dependency" },
    ],
  });
  it("computes the blast radius transitively, with depth, ignoring monitoring and backup", () => {
    const db = blastRadius(graph(), "db");
    expect(Object.fromEntries(db)).toEqual({ api: 1, web: 2 });
    expect(Object.fromEntries(blastRadius(graph(), "mq"))).toEqual({ worker: 1, api: 1, web: 2, db: 2 });
    expect(blastRadius(graph(), "backup").size).toBe(0);
    expect(blastRadius(graph(), "web").size).toBe(0);
  });
  it("adds palette components with a C4 type the level allows", () => {
    const eks: PaletteComponent = { id: "aws-eks", title: "AWS EKS", element_type: "system", technology: "AWS EKS", commands: ["aws"], properties: [] };
    const pod: PaletteComponent = { ...eks, id: "k8s-pod", title: "Pod", element_type: "component" };
    const container = newArchitecture([]);
    expect(addComponent(container, pod, { x: 0, y: 0 }).meta.nodes[0].element_type).toBe("container");
    const context = { ...container, level: "context" as const };
    const added = addComponent(context, pod, { x: 0, y: 0 });
    expect(added.meta.nodes[0]).toMatchObject({ id: "k8s-pod-1", element_type: "system", component: "k8s-pod" });
    expect(addComponent(added.meta, eks, { x: 0, y: 0 }).id).toBe("aws-eks-1");
  });
  it("undoes and redoes, merging consecutive edits of the same field", () => {
    let h = historyOf(0);
    h = record(h, 1, "name"); h = record(h, 2, "name"); h = record(h, 3, "move");
    expect(h.past).toEqual([0, 2]);
    h = undo(h); expect(h.present).toBe(2);
    h = undo(h); expect(h.present).toBe(0);
    h = undo(h); expect(h.present).toBe(0);
    h = redo(h); expect(h.present).toBe(2);
    h = record(h, 9); expect(h.future).toEqual([]);
  });
  it("branches a snapshot without copying its frozen markers", () => {
    const snap = { ...graph(), id: "arch-1-snap-2", title: "Ordini · snapshot 2026-12-15", snapshot_of: "arch-1", snapshot_date: "2026-12-15" };
    expect(isFrozen(snap)).toBe(true);
    const b = propose(snap, []);
    expect(b).toMatchObject({ id: "arch-1-to-be-1", baseline: "arch-1-snap-2", branch_status: "active", title: "Ordini — TO-BE" });
    expect(b.snapshot_of).toBeUndefined();
    expect(isFrozen(b)).toBe(false);
  });
});

describe("relationship editing from the canvas", () => {
  const base = (): ArchitectureMeta => ({ ...newArchitecture([]), nodes: [
    { id: "svc", name: "Service", element_type: "container", position: { x: 0, y: 0 } },
    { id: "dep", name: "Deployment", element_type: "container", position: { x: 300, y: 0 } },
    { id: "db", name: "DB", element_type: "container", position: { x: 600, y: 0 } },
  ], relationships: [{ id: "rel-1", source: "dep", target: "svc", label: "Usa", kind: "dependency" }] });

  it("reverses direction keeping every other property", () => {
    const m = reverseRelationship(base(), "rel-1");
    expect(m.relationships[0]).toEqual({ id: "rel-1", source: "svc", target: "dep", label: "Usa", kind: "dependency" });
    expect(reverseRelationship(m, "rel-1")).toEqual(base());
  });

  it("reconnects ends but refuses loops and unknown elements", () => {
    const m = base();
    expect(reconnectRelationship(m, "rel-1", "dep", "db").relationships[0].target).toBe("db");
    expect(reconnectRelationship(m, "rel-1", "svc", "svc")).toBe(m);
    expect(reconnectRelationship(m, "rel-1", "dep", "ghost")).toBe(m);
  });

  it("removes one relationship and each action is a single undo step", () => {
    let h = historyOf(base());
    h = record(h, reverseRelationship(h.present, "rel-1"));
    h = record(h, removeRelationship(h.present, "rel-1"));
    expect(h.present.relationships).toEqual([]);
    h = undo(h);
    expect(h.present.relationships[0].source).toBe("svc");
    h = undo(h);
    expect(h.present).toEqual(base());
  });

  it("management and monitoring do not propagate a failure; containment does", () => {
    const m = base();
    m.relationships = [
      { id: "r1", source: "dep", target: "db", label: "gestisce", kind: "management" },
      { id: "r2", source: "svc", target: "db", label: "contenuto in", kind: "containment" },
    ];
    const hit = blastRadius(m, "db");
    expect(hit.has("svc")).toBe(true);
    expect(hit.has("dep")).toBe(false);
  });
});

describe("element editing from the canvas", () => {
  const base = (): ArchitectureMeta => ({ ...newArchitecture([]), nodes: [
    { id: "api", name: "demo-api", element_type: "container", asset_id: "asset-api", position: { x: 10, y: 20 }, facts: { replicas: 3 } },
  ], relationships: [] });

  it("renames only the chosen element and keeps its id, so links survive", () => {
    const m = renameNode(base(), "api", "Worker 01");
    expect(m.nodes[0]).toMatchObject({ id: "api", name: "Worker 01" });
  });

  it("pastes an offset copy with a fresh id, no relationships and no inventory link", () => {
    const first = pasteNode(base(), base().nodes[0]);
    expect(first.id).toBe("api-copy-1");
    const copy = first.meta.nodes[1];
    expect(copy).toMatchObject({ name: "demo-api (copia)", position: { x: 50, y: 60 }, facts: { replicas: 3 } });
    expect(copy.asset_id).toBeUndefined();
    expect(first.meta.nodes[0].asset_id).toBe("asset-api");
    // Copying a copy does not nest suffixes.
    expect(pasteNode(first.meta, copy).id).toBe("api-copy-2");
    // Pasting the original again does not stack on the first copy.
    expect(pasteNode(first.meta, base().nodes[0]).meta.nodes[2].position).toEqual({ x: 90, y: 100 });
    // The clone is deep: editing the copy leaves the original untouched.
    copy.facts!.replicas = 1;
    expect(first.meta.nodes[0].facts!.replicas).toBe(3);
  });

  it("removes multiple selected nodes and their incident edges in one step", () => {
    const m: ArchitectureMeta = {
      ...newArchitecture([]),
      nodes: [
        { id: "a", name: "A", element_type: "container", position: { x: 0, y: 0 } },
        { id: "b", name: "B", element_type: "container", position: { x: 300, y: 0 } },
        { id: "c", name: "C", element_type: "container", position: { x: 600, y: 0 } },
      ],
      relationships: [
        { id: "r1", source: "a", target: "b", label: "calls" },
        { id: "r2", source: "b", target: "c", label: "calls" },
      ],
    };
    const next = removeNodes(m, ["a", "b"]);
    expect(next.nodes.map((n) => n.id)).toEqual(["c"]);
    expect(next.relationships).toEqual([]);
  });

  it("clamps resized node dimensions and aligns/distributes multi-selected nodes", () => {
    const m: ArchitectureMeta = {
      ...newArchitecture([]),
      nodes: [
        { id: "a", name: "A", element_type: "container", position: { x: 15, y: 10 }, width: 200, height: 80 },
        { id: "b", name: "B", element_type: "container", position: { x: 110, y: 95 }, width: 220, height: 100 },
        { id: "c", name: "C", element_type: "container", position: { x: 415, y: 50 }, width: 220, height: 100 },
      ],
      relationships: [],
    };
    expect(resizeNode(m, "a", 50, 999).nodes[0]).toMatchObject({ width: 160, height: 480 });
    expect(snapPosition({ x: 33, y: 49 }, true)).toEqual({ x: 40, y: 40 });
    const aligned = alignNodes(m, ["a", "b", "c"], "left", true);
    expect(aligned.nodes.map((n) => n.position.x)).toEqual([20, 20, 20]);
    const distributed = distributeNodes(m, ["a", "b", "c"], "horizontal", false);
    expect(distributed.nodes.map((n) => n.position.x)).toEqual([15, 215, 415]);
  });

  it("searches nodes across name, technology and id and computes evidence-only signals", () => {
    const m = demoArchitecture([]);
    m.nodes[1].asset_id = "asset-api";
    m.relationships.push({ id: "mon", source: "customer", target: "api", label: "scrape", kind: "monitoring" });
    expect(searchNodes(m, "postgres").map((n) => n.id)).toEqual(["db"]);
    const findings: Finding[] = [
      { node_id: "db", rule: "unmonitored", severity: "medium", title: "Monitoraggio non modellato", detail: "", evidence: "missing" },
      { node_id: "api", rule: "public-auth", severity: "critical", title: "Auth", detail: "", evidence: "declared" },
    ];
    const risks = [
      { meta: { status: "open", assets: ["asset-api"] } },
      { meta: { status: "closed", assets: ["asset-api"] } },
    ];
    const slos = [{ meta: { asset: "asset-api" } }];
    const signals = computeNodeSignals(m, findings, risks, slos);
    expect(signals.get("api")).toEqual({ findingsCount: 1, maxSeverity: "critical", monitored: true, openRisks: 1, sloCount: 1 });
    expect(signals.get("db")).toEqual({ findingsCount: 1, maxSeverity: "medium", monitored: false, openRisks: 0, sloCount: 0 });
  });
});

describe("groups and containers", () => {
  const base = (): ArchitectureMeta => ({ ...newArchitecture([]), nodes: [
    { id: "api", name: "API", element_type: "container", position: { x: 100, y: 100 } },
    { id: "db", name: "DB", element_type: "container", position: { x: 400, y: 100 } },
    { id: "web", name: "Web", element_type: "container", position: { x: 1200, y: 100 } },
  ], relationships: [
    { id: "r1", source: "api", target: "db", label: "SQL" },
    { id: "r2", source: "web", target: "api", label: "HTTP" },
  ] });

  it("wraps a selection, sized around it, and nests in the common group when the kinds allow", () => {
    const cluster = addGroup(base(), "cluster", ["api", "db"]);
    const g = cluster.meta.groups![0];
    expect(cluster.id).toBe("cluster-1");
    expect(g.position).toEqual({ x: 70, y: 34 });
    expect(g.width).toBe(400 + 220 - 100 + 60);
    expect(cluster.meta.nodes.filter((n) => n.group === "cluster-1").map((n) => n.id)).toEqual(["api", "db"]);
    const ns = addGroup(cluster.meta, "namespace", ["api"]);
    expect(ns.meta.groups!.find((x) => x.id === ns.id)!.parent).toBe("cluster-1");
    // A cloud cannot sit in a cluster: the wrapped element moves, the group stays top-level.
    const cloud = addGroup(cluster.meta, "cloud", ["db"]);
    expect(cloud.meta.groups!.find((x) => x.id === cloud.id)!.parent).toBeUndefined();
  });

  it("refuses cycles and incompatible parents", () => {
    let m = addGroup(base(), "cloud").meta;
    m = addGroup(m, "cluster").meta;
    m = addGroup(m, "namespace").meta;
    expect(setGroupParent(m, "namespace-1", "cloud-1")).toBe(m);
    m = setGroupParent(m, "cluster-1", "cloud-1");
    m = setGroupParent(m, "namespace-1", "cluster-1");
    expect(groupChain(m, "namespace-1")).toEqual(["namespace-1", "cluster-1", "cloud-1"]);
    const b = setGroupParent(addGroup(m, "boundary").meta, "boundary-1", "namespace-1");
    expect(setGroupParent(b, "boundary-1", "boundary-1")).toBe(b);
    expect(canNest(b, "cloud-1", "namespace-1")).toBe(false);
  });

  it("moves a group with its content and regroups an element dropped inside another box", () => {
    const m = addGroup(base(), "cluster", ["api", "db"]).meta;
    const moved = moveGroup(m, "cluster-1", { x: 170, y: 134 });
    expect(moved.nodes.find((n) => n.id === "api")!.position).toEqual({ x: 200, y: 200 });
    expect(moved.nodes.find((n) => n.id === "web")!.position).toEqual({ x: 1200, y: 100 });
    const dropped = { ...m, nodes: m.nodes.map((n) => (n.id === "web" ? { ...n, position: { x: 200, y: 120 } } : n)) };
    expect(regroupNode(dropped, "web").nodes.find((n) => n.id === "web")!.group).toBe("cluster-1");
    const out = { ...m, nodes: m.nodes.map((n) => (n.id === "api" ? { ...n, position: { x: 2000, y: 2000 } } : n)) };
    expect(regroupNode(out, "api").nodes.find((n) => n.id === "api")!.group).toBeUndefined();
  });

  it("removing a group keeps its content, one level up", () => {
    let m = addGroup(base(), "cluster", ["api", "db"]).meta;
    m = addGroup(m, "namespace", ["api"]).meta;
    const r = removeGroup(m, "namespace-1");
    expect(r.groups!.map((g) => g.id)).toEqual(["cluster-1"]);
    expect(r.nodes.find((n) => n.id === "api")!.group).toBe("cluster-1");
    expect(removeGroup(r, "cluster-1").nodes.every((n) => n.group === undefined)).toBe(true);
  });

  it("a folded group stands for its content, and a failing group takes its dependents down", () => {
    let m = addGroup(base(), "cluster", ["api", "db"]).meta;
    m = addGroup(m, "namespace", ["db"]).meta;
    expect(visibleItem(m, "db")).toBe("db");
    m = updateGroup(m, "namespace-1", { collapsed: true });
    expect(visibleItem(m, "db")).toBe("namespace-1");
    m = updateGroup(m, "cluster-1", { collapsed: true });
    expect(visibleItem(m, "db")).toBe("cluster-1");
    expect(nodesInGroup(m, "cluster-1").map((n) => n.id)).toEqual(["api", "db"]);
    const hit = groupBlastRadius(m, "namespace-1");
    expect([...hit.failed]).toEqual(["db"]);
    expect([...hit.depth]).toEqual([["api", 1], ["web", 2]]);
    expect(groupsByDepth(m).map((g) => g.id)).toEqual(["cluster-1", "namespace-1"]);
  });

  it("new element ids never collide with group ids", () => {
    const m = addGroup(base(), "cluster").meta;
    const c = { id: "cluster", title: "Cluster", element_type: "container", technology: "Kubernetes", commands: [], properties: [] } satisfies PaletteComponent;
    expect(addComponent(m, c, { x: 0, y: 0 }).id).toBe("cluster-2");
  });
});

describe("extended relationship semantics", () => {
  const comp = (id: string, element_type: PaletteComponent["element_type"] = "container"): [string, PaletteComponent] =>
    [id, { id, title: id, element_type, technology: "Kubernetes", commands: [], properties: [] }];
  const palette = new Map([comp("k8s-deployment"), comp("k8s-replicaset"), comp("k8s-pod", "component"), comp("k8s-service", "component"), comp("k8s-endpointslice", "component"), comp("k8s-worker-node")]);

  it("draws a workload the way the cluster runs it, inside a namespace", () => {
    const m = newArchitecture([]);
    const { meta, ids } = insertKubernetesWorkload(m, palette, { x: 0, y: 0 });
    expect(ids).toHaveLength(7);
    const kinds = meta.relationships.map((r) => `${r.source}>${r.target}:${r.kind}`);
    expect(kinds).toEqual(["k8s-deployment-1>k8s-replicaset-1:controls", "k8s-replicaset-1>k8s-pod-1:controls", "k8s-service-1>k8s-endpointslice-1:routing", "k8s-endpointslice-1>k8s-pod-1:routing", "k8s-pod-1>k8s-worker-node-1:schedules"]);
    const ns = meta.groups![0];
    expect(ns.kind).toBe("namespace");
    expect(nodesInGroup(meta, ns.id).map((n) => n.id).sort()).toEqual(["k8s-deployment-1", "k8s-endpointslice-1", "k8s-pod-1", "k8s-replicaset-1", "k8s-service-1"]);
    expect(meta.nodes.find((n) => n.id === "k8s-worker-node-1")!.group).toBeUndefined();
    // A missing palette entry inserts nothing rather than half a template.
    expect(insertKubernetesWorkload(m, new Map([comp("k8s-deployment")]), { x: 0, y: 0 }).ids).toEqual([]);
  });

  it("a node failure takes down the Pods scheduled on it, a stopped controller does not", () => {
    const { meta } = insertKubernetesWorkload(newArchitecture([]), palette, { x: 0, y: 0 });
    expect([...blastRadius(meta, "k8s-worker-node-1").keys()]).toEqual(expect.arrayContaining(["k8s-pod-1", "k8s-endpointslice-1", "k8s-service-1"]));
    expect([...blastRadius(meta, "k8s-deployment-1").keys()]).toEqual([]);
    const pod = blastRadius(meta, "k8s-pod-1");
    expect(pod.has("k8s-replicaset-1")).toBe(false);
    expect(pod.get("k8s-service-1")).toBe(2);
  });
});
