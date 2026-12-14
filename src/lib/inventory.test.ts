import { describe, expect, it } from "vitest";
import { dashboard, dependents, EMPTY_INVENTORY_FILTER, filterAssets, reach, riskLevel, riskScore } from "./inventory";
import type { Summary } from "../types";

const asset = (id: string, deps: string[] = [], extra: Record<string, unknown> = {}): Summary => ({
  id,
  kind: "asset",
  title: id.toUpperCase(),
  path: `inventory/${id}.md`,
  meta: { id, kind: "asset", title: id.toUpperCase(), asset_type: "service", criticality: "medium", evidence: "declared", depends_on: deps, ...extra },
});

// web -> api -> db, api -> mq, mq -> api (cycle)
const assets = [asset("web", ["api"]), asset("api", ["db", "mq"]), asset("db", [], { asset_type: "database", criticality: "critical" }), asset("mq", ["api"], { evidence: "to-verify" })];

describe("dependency graph", () => {
  it("direct dependents", () => {
    expect(dependents(assets, "api").sort()).toEqual(["mq", "web"]);
  });
  it("impact of a failure goes upward with depth", () => {
    expect(reach(assets, "db", "up")).toEqual([
      { id: "api", depth: 1 },
      { id: "web", depth: 2 },
      { id: "mq", depth: 2 },
    ]);
  });
  it("needs go downward and survive cycles", () => {
    expect(reach(assets, "web", "down").map((x) => x.id)).toEqual(["api", "db", "mq"]);
    expect(reach(assets, "mq", "down").map((x) => x.id)).toEqual(["api", "db"]);
  });
});

describe("dashboard and filters", () => {
  it("counts", () => {
    const risks = [{ ...asset("r"), kind: "risk" as const, meta: { id: "r", kind: "risk" as const, title: "R", status: "open" } }];
    const d = dashboard(assets, risks);
    expect(d.total).toBe(4);
    expect(d.byType[0]).toEqual(["service", 3]);
    expect(d.toVerify).toBe(1);
    expect(d.withoutOwner).toBe(4);
    expect(d.untestedBackups).toEqual(["db"]);
    expect(d.openRisks).toBe(1);
  });
  it("filters and sorts by criticality first", () => {
    expect(filterAssets(assets, EMPTY_INVENTORY_FILTER)[0].id).toBe("db");
    expect(filterAssets(assets, { ...EMPTY_INVENTORY_FILTER, evidence: "to-verify" }).map((a) => a.id)).toEqual(["mq"]);
  });
  it("risk score", () => {
    expect(riskScore({ id: "x", kind: "risk", title: "x", probability: 3, impact: 5 })).toBe(15);
    expect(riskLevel(15)).toBe("alto");
    expect(riskLevel(8)).toBe("medio");
    expect(riskLevel(4)).toBe("basso");
  });
});
