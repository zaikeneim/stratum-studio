import { describe, expect, it } from "vitest";
import { formFromMeta, groups, initialId, localToday, metaFromForm, nextProcedureId, nextRiskId, slugId } from "./editor";
import type { Meta } from "../types";

const proc: Meta = {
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
    expect(metaFromForm("procedure", proc, formFromMeta("procedure", proc, "body"))).toEqual(proc);
  });
  it("splits lists and drops empty optional fields", () => {
    const f = formFromMeta("procedure", proc, "");
    f.values = { ...f.values, prerequisites: "uno\n\n due ", tags: "", tech: "k8s, helm", rollback: "  " };
    const m = metaFromForm("procedure", proc, f);
    expect(m.prerequisites).toEqual(["uno", "due"]);
    expect(m.tech).toEqual(["k8s", "helm"]);
    expect("tags" in m).toBe(false);
    expect("rollback" in m).toBe(false);
  });
  it("cleans sources", () => {
    const f = { ...formFromMeta("procedure", proc, ""), sources: [{ title: " Doc ", url: " " }, { title: "", url: "x" }] };
    expect(metaFromForm("procedure", proc, f).sources).toEqual([{ title: "Doc" }]);
  });
  it("new documents get schema defaults", () => {
    const asset = metaFromForm("asset", { id: "asset-x", title: "X" }, formFromMeta("asset", { id: "asset-x", title: "X" }, "", true));
    expect(asset).toEqual({ id: "asset-x", kind: "asset", title: "X", asset_type: "service", criticality: "medium", evidence: "to-verify" });
    const risk = metaFromForm("risk", { id: "RISK-001", title: "R" }, formFromMeta("risk", { id: "RISK-001", title: "R" }, "", true));
    expect(risk).toMatchObject({ probability: 3, impact: 3, status: "open" });
    expect(formFromMeta("procedure", {}, "", true).values.environments).toEqual(["lab"]);
  });
  it("refs and ints round-trip", () => {
    const r: Meta = { id: "RISK-002", kind: "risk", title: "R", probability: 5, impact: 1, status: "open", assets: ["asset-db"] };
    expect(metaFromForm("risk", r, formFromMeta("risk", r, ""))).toEqual(r);
  });
  it("terms carry no procedure fields", () => {
    const f = formFromMeta("term", {}, "", true);
    f.values = { ...f.values, id: "term-x", title: "X", aliases: "a, b" };
    expect(metaFromForm("term", {}, f)).toEqual({ id: "term-x", kind: "term", title: "X", aliases: ["a", "b"] });
  });
  it("groups follow schema order", () => {
    expect(groups("asset").map(([g]) => g).slice(0, 3)).toEqual(["Identificazione", "Evidenza", "Ownership"]);
  });
});

describe("ids and dates", () => {
  it("next numbered ids", () => {
    expect(nextProcedureId(["RUN-K8S-001", "RUN-K8S-023", "RUN-PG-050"], "k8s")).toBe("RUN-K8S-024");
    expect(nextProcedureId([], "pg")).toBe("RUN-PG-001");
    expect(nextRiskId(["RISK-001", "RISK-009"])).toBe("RISK-010");
    expect(initialId("risk", [])).toEqual({ id: "RISK-001" });
    expect(initialId("asset", [])).toEqual({ id: "", fromTitle: "asset" });
  });
  it("local date and slugs", () => {
    expect(localToday(new Date(2026, 0, 5))).toBe("2026-01-05");
    expect(slugId("term", "Disponibilità  Zone")).toBe("term-disponibilita-zone");
    expect(slugId("asset", "Orders API")).toBe("asset-orders-api");
  });
});
