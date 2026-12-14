import { describe, expect, it } from "vitest";
import { demoArchitecture, freeId, newArchitecture, propose, removeNode } from "./architecture";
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
