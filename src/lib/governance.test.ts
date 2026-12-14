import { describe, expect, it } from "vitest";
import type { Meta, Summary } from "../types";
import { buildReport, context, planProgress, quadrant, raciMatrix, rank, roadmap, score, weightedLevel } from "./governance";

const doc = (id: string, kind: string, meta: Record<string, unknown>, title = id): Summary =>
  ({ id, kind, title, path: `${kind}/${id}.md`, meta: { id, kind, title, ...meta } as Meta }) as Summary;

const item = (id: string, meta: Record<string, unknown>) => doc(id, "backlog_item", { item_type: "ops", status: "ready", ...meta });

describe("prioritisation", () => {
  it("computes the three models and explains them", () => {
    const m = item("BL-001", { impact: 8, risk_reduction: 9, urgency: 7, effort: 4, rice_reach: 1000, rice_impact: 2, rice_confidence: 80, rice_effort: 4, wsjf_value: 8, wsjf_time: 5, wsjf_risk: 13, wsjf_size: 13 }).meta;
    expect(score(m, "weighted")).toMatchObject({ value: 2.04 });
    expect(score(m, "weighted")!.formula).toContain("0,40×9");
    expect(score(m, "rice")!.value).toBe(400);
    expect(score(m, "wsjf")!.value).toBe(2);
    expect(score({ ...m, effort: undefined }, "weighted")).toBeNull();
    expect([weightedLevel(2.04), weightedLevel(1), weightedLevel(0.3)]).toEqual(["alta", "media", "bassa"]);
    expect(quadrant(m)).toBe("quick-win");
    expect(quadrant({ ...m, impact: 3, effort: 8 })).toBe("rethink");
  });

  it("ranks escalations first, then by score, then unscored; closed items are left out", () => {
    const items = [
      item("BL-001", { impact: 2, risk_reduction: 2, urgency: 2, effort: 9, horizon: "later" }),
      item("BL-002", { impact: 9, risk_reduction: 9, urgency: 9, effort: 2, horizon: "now" }),
      item("BL-003", { escalation: "vulnerability", escalation_note: "CVE" }),
      item("BL-004", {}),
      item("BL-005", { status: "done", impact: 10, risk_reduction: 10, urgency: 10, effort: 1 }),
    ];
    expect(rank(items, "weighted").map((r) => r.item.id)).toEqual(["BL-003", "BL-002", "BL-001", "BL-004"]);
    const map = roadmap(items, "weighted");
    expect(map.now.map((r) => r.item.id)).toEqual(["BL-002"]);
    expect(map.unplanned.map((r) => r.item.id)).toEqual(["BL-003", "BL-004"]);
  });

  it("correlates items with linked assets and open risks", () => {
    const assets = [doc("asset-a", "asset", { criticality: "medium" }), doc("asset-b", "asset", { criticality: "critical" })];
    const risks = [doc("RISK-001", "risk", { probability: 4, impact: 5, status: "open" }), doc("RISK-002", "risk", { probability: 5, impact: 5, status: "closed" })];
    const ctx = context(item("BL-001", { assets: ["asset-a", "asset-b"], risks: ["RISK-001", "RISK-002"] }), assets, risks);
    expect(ctx).toEqual({ criticality: "critical", riskScore: 20 });
    expect(context(item("BL-002", {}), assets, risks)).toEqual({ criticality: null, riskScore: null });
  });
});

describe("RACI and onboarding", () => {
  it("builds a people × activities matrix", () => {
    const m = raciMatrix([
      { activity: "Rilascio", responsible: "Dev", accountable: "PO", consulted: "SRE; Sec", informed: "Support" },
      { activity: "Restore test", responsible: "SRE, DBA", accountable: "SRE" },
    ]);
    expect(m.people).toEqual(["Dev", "PO", "SRE", "Sec", "Support", "DBA"]);
    expect(m.cells[1]).toEqual(["", "", "RA", "", "", "R"]);
  });

  it("tracks the calendar and late tasks", () => {
    const meta = { start_date: "2027-01-01", tasks: [{ phase: 1, task: "a", done: true }, { phase: 1, task: "b" }, { phase: 2, task: "c" }] } as unknown as Meta;
    expect(planProgress(meta, "2026-12-31")).toMatchObject({ day: 0, currentPhase: null });
    const p = planProgress(meta, "2027-02-05");
    expect(p).toMatchObject({ day: 36, currentPhase: 2 });
    expect(p.phases[0]).toEqual({ phase: 1, done: 1, total: 2, late: 1 });
    expect(p.phases[1].late).toBe(0);
  });
});

describe("report", () => {
  const input = {
    workspace: "Demo",
    today: "2027-01-31",
    days: 30,
    backlog: [
      item("BL-001", { title: "Restore test", impact: 8, risk_reduction: 9, urgency: 7, effort: 4, horizon: "now", item_type: "tech-debt", interest: "Restore mai provato" }),
      item("BL-002", { status: "done", closed_at: "2027-01-10" }),
      item("BL-003", { status: "done", closed_at: "2026-11-01" }),
      item("BL-004", { escalation: "regulatory", escalation_note: "Audit | marzo" }),
    ],
    risks: [doc("RISK-001", "risk", { probability: 4, impact: 4, status: "open", review_date: "2027-01-15" })],
    assets: [doc("asset-db", "asset", { asset_type: "database", criticality: "critical", evidence: "to-verify" })],
    adrs: [doc("ADR-001", "adr", { status: "accepted", date: "2027-01-20" }), doc("ADR-002", "adr", { status: "proposed" })],
    plans: [doc("ONB-001", "onboarding", { start_date: "2027-01-11", tasks: [{ phase: 1, task: "x" }] }, "Primi 90 giorni")],
    invalidDocuments: 2,
  };

  it("summarises the period for management without technical sections", () => {
    const md = buildReport({ ...input, audience: "management" });
    expect(md).toContain("Periodo: 2027-01-02 → 2027-01-31");
    expect(md).toContain("Completati nel periodo: 1");
    expect(md).toContain("| 1 | BL-001 (BL-001) | Debito tecnico | Pronto | 2.04 | alta |");
    expect(md).toContain("**Obbligo normativo** — BL-004 (BL-004): Audit \\| marzo");
    expect(md).toContain("ADR-001 (ADR-001) — accepted, 2027-01-20");
    expect(md).toContain("ADR-002 (ADR-002) — da decidere");
    expect(md).toContain("giorno 21 di 90, fase 1");
    expect(md).not.toContain("## Debito tecnico");
    expect(md).not.toContain("BL-003");
  });

  it("adds debt, inventory and data quality for the technical audience", () => {
    const md = buildReport({ ...input, audience: "technical" });
    expect(md).toContain("## Debito tecnico");
    expect(md).toContain("Restore mai provato");
    expect(md).toContain("Dati critici senza restore test: asset-db");
    expect(md).toContain("Revisione scaduta: RISK-001 (2027-01-15)");
    expect(md).toContain("2 documenti non validi");
  });
});

describe("governance forms", async () => {
  const { formFromMeta, metaFromForm, initialId } = await import("./editor");

  it("round-trips table rows and numbers, dropping empty cells", () => {
    const base = { id: "ONB-001", kind: "onboarding" as const, title: "P", start_date: "2027-01-11", tasks: [{ phase: 2, task: "Restore", done: true }] };
    const form = formFromMeta("onboarding", base, "");
    expect(form.values.tasks).toEqual([{ phase: "2", task: "Restore", deliverable: "", done: true }]);
    (form.values.tasks as Record<string, string | boolean>[]).push({ phase: "3", task: "KPI", deliverable: " ", done: false }, { phase: "", task: "", deliverable: "", done: false });
    expect(metaFromForm("onboarding", base, form).tasks).toEqual([{ phase: 2, task: "Restore", done: true }, { phase: 3, task: "KPI" }]);

    const item = formFromMeta("backlog_item", { id: "BL-001", kind: "backlog_item", title: "B", rice_effort: 1.5, rice_impact: 0.5 }, "");
    expect(item.values).toMatchObject({ rice_effort: "1.5", rice_impact: "0.5", impact: "" });
    item.values.rice_reach = "1200";
    item.values.rice_effort = "2,5";
    expect(metaFromForm("backlog_item", {}, item)).toMatchObject({ rice_reach: 1200, rice_effort: 2.5, rice_impact: 0.5 });
    expect(metaFromForm("backlog_item", {}, item)).not.toHaveProperty("impact");
    expect(initialId("backlog_item", ["BL-007"]).id).toBe("BL-008");
  });
});
