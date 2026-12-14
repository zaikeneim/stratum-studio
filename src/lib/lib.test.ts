import { describe, expect, it } from "vitest";
import { describeFilter, domains, EMPTY_FILTER, filterProcedures } from "./runbook";
import { snippetParts } from "./snippet";
import type { Summary } from "../types";

const proc = (id: string, risk: string, validation: string, domain: string): Summary => ({
  id,
  kind: "procedure",
  title: `Procedura ${id}`,
  path: `runbook/${id}.md`,
  meta: { id, kind: "procedure", title: `Procedura ${id}`, risk, validation, domain, environments: domain === "postgresql" ? ["prod"] : ["lab"] },
});

const procs = [
  proc("RUN-K8S-001", "read-only", "draft", "kubernetes/networking"),
  proc("RUN-K8S-002", "destructive", "lab-tested", "kubernetes/storage"),
  proc("RUN-PG-001", "write", "draft", "postgresql"),
];

describe("filterProcedures", () => {
  it("returns all with empty filter", () => {
    expect(filterProcedures(procs, EMPTY_FILTER)).toHaveLength(3);
  });
  it("combines filters", () => {
    const r = filterProcedures(procs, { ...EMPTY_FILTER, domain: "kubernetes", validation: "draft" });
    expect(r.map((p) => p.id)).toEqual(["RUN-K8S-001"]);
  });
  it("matches text on id and title, case-insensitive", () => {
    expect(filterProcedures(procs, { ...EMPTY_FILTER, text: "run-pg" })).toHaveLength(1);
  });
  it("filters by environment", () => {
    expect(filterProcedures(procs, { ...EMPTY_FILTER, environment: "prod" }).map((p) => p.id)).toEqual(["RUN-PG-001"]);
  });
  it("describes the selection", () => {
    expect(describeFilter(EMPTY_FILTER)).toBe("Tutte le procedure");
    expect(describeFilter({ ...EMPTY_FILTER, domain: "kubernetes", risk: "read-only" })).toBe("Dominio: kubernetes · Rischio: Sola lettura");
  });
  it("lists root domains once, sorted", () => {
    expect(domains(procs)).toEqual(["kubernetes", "postgresql"]);
  });
});

describe("snippetParts", () => {
  it("marks highlighted ranges", () => {
    expect(snippetParts("la \u0002readiness\u0003 probe")).toEqual([
      { text: "la ", match: false },
      { text: "readiness", match: true },
      { text: " probe", match: false },
    ]);
  });
});
