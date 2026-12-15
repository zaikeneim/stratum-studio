import { describe, expect, it } from "vitest";
import type { Summary } from "../types";
import { EMPTY_FILTER, filterProcedures, walk, walkMarkdown, type DecisionTree } from "./runbook";

const tree: DecisionTree = {
  title: "503",
  start: "a",
  nodes: [
    { id: "a", question: "Pod pronti?", answers: [{ label: "No", next: "b" }, { label: "Sì", outcome: "Controllare targetPort." }] },
    { id: "b", question: "Probe fallita?", command: "k8s-pods-diagnostics", answers: [{ label: "Sì", outcome: "Correggere la probe." }, { label: "No", next: "a" }] },
  ],
};

describe("decision tree walk", () => {
  it("follows answers to the next question or an outcome", () => {
    expect(walk(tree, []).node?.id).toBe("a");
    expect(walk(tree, [{ node: "a", answer: 0, note: "" }]).node?.id).toBe("b");
    expect(walk(tree, [{ node: "a", answer: 0, note: "" }, { node: "b", answer: 0, note: "" }]).outcome).toBe("Correggere la probe.");
    expect(walk(tree, [{ node: "a", answer: 1, note: "" }]).outcome).toBe("Controllare targetPort.");
  });

  it("writes the path with notes as Markdown", () => {
    const md = walkMarkdown(tree, [{ node: "a", answer: 0, note: "0/3 ready" }, { node: "b", answer: 0, note: "" }], "UNI-K8S-001");
    expect(md).toContain("### 503 (UNI-K8S-001)");
    expect(md).toContain("1. Pod pronti? — **No**");
    expect(md).toContain("Nota: 0/3 ready");
    expect(md).toContain("Esito: Correggere la probe.");
    expect(walkMarkdown(tree, [], "X")).toContain("In corso: Pod pronti?");
  });
});

describe("runbook type and approval filters", () => {
  const s = (id: string, meta: Record<string, unknown>): Summary => ({ id, kind: "procedure", title: id, path: "", meta: meta as unknown as Summary["meta"] });
  const procs = [s("RUN-A-001", {}), s("RUN-B-001", { runbook_type: "incident", approval: "approved" })];
  it("treats runbooks without a type as project runbooks", () => {
    expect(filterProcedures(procs, { ...EMPTY_FILTER, type: "project" }).map((p) => p.id)).toEqual(["RUN-A-001"]);
    expect(filterProcedures(procs, { ...EMPTY_FILTER, type: "incident", approval: "approved" }).map((p) => p.id)).toEqual(["RUN-B-001"]);
  });
});
