import { describe, expect, it } from "vitest";
import { formFromMeta, localToday, metaFromForm, nextProcedureId, termId } from "./editor";
import type { Meta } from "../types";

const base: Meta = {
  id: "RUN-K8S-001",
  kind: "procedure",
  title: "T",
  domain: "kubernetes",
  category: "triage",
  risk: "read-only",
  environments: ["lab"],
  validation: "draft",
  version: "0.2.0",
  history: [{ version: "0.2.0", date: "2026-12-01" }],
  custom: "kept",
  tags: ["a"],
};

describe("form <-> meta", () => {
  it("round-trips and keeps unknown fields", () => {
    const m = metaFromForm("procedure", base, formFromMeta(base, "body"));
    expect(m).toEqual(base);
  });
  it("splits lists and drops empty optional fields", () => {
    const f = { ...formFromMeta(base, ""), prerequisites: "uno\n\n due ", tags: "", tech: "k8s, helm", rollback: "  " };
    const m = metaFromForm("procedure", base, f);
    expect(m.prerequisites).toEqual(["uno", "due"]);
    expect(m.tech).toEqual(["k8s", "helm"]);
    expect("tags" in m).toBe(false);
    expect("rollback" in m).toBe(false);
  });
  it("cleans sources", () => {
    const f = { ...formFromMeta(base, ""), sources: [{ title: " Doc ", url: " " }, { title: "", url: "x" }] };
    expect(metaFromForm("procedure", base, f).sources).toEqual([{ title: "Doc" }]);
  });
  it("terms carry no procedure fields", () => {
    const m = metaFromForm("term", {}, { ...formFromMeta({}, ""), id: "term-x", title: "X", aliases: "a, b" });
    expect(m).toEqual({ id: "term-x", kind: "term", title: "X", aliases: ["a", "b"] });
  });
});

describe("helpers", () => {
  it("next procedure id", () => {
    expect(nextProcedureId(["RUN-K8S-001", "RUN-K8S-023", "RUN-PG-050"], "k8s")).toBe("RUN-K8S-024");
    expect(nextProcedureId([], "pg")).toBe("RUN-PG-001");
  });
  it("local date and term ids", () => {
    expect(localToday(new Date(2026, 0, 5))).toBe("2026-01-05");
    expect(termId("Disponibilità  Zone")).toBe("term-disponibilita-zone");
  });
});
