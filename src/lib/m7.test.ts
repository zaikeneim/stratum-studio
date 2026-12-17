import { describe, expect, it } from "vitest";
import { filterDriftItems, type DriftItem } from "./drift";
import { createEmptyCostItem, formatMoney } from "./finops";
import { moveOrderItem, totalEstimatedMinutes } from "./recovery";

describe("M7 recovery, drift and finops helpers", () => {
  it("reorders recovery graph nodes safely and sums step durations", () => {
    expect(moveOrderItem(["net", "db", "api"], 2, -1)).toEqual(["net", "api", "db"]);
    expect(moveOrderItem(["net", "db"], 0, -1)).toEqual(["net", "db"]);
    expect(
      totalEstimatedMinutes([
        { id: "1", phase: "net", title: "Net", owner: "SRE", verification: "", rollback: "", estimated_minutes: 10 },
        { id: "2", phase: "db", title: "DB", owner: "DBA", verification: "", rollback: "", estimated_minutes: 25 },
      ]),
    ).toBe(35);
  });

  it("filters drift items without conflating drift with not-detected", () => {
    const items: DriftItem[] = [
      { subject: "api", property: "replicas", status: "drift", severity: "high", explanation: "diff" },
      { subject: "api", property: "secrets", status: "not-detected", severity: "info", explanation: "uncollected" },
      { subject: "db", property: "version", status: "aligned", severity: "info", explanation: "same" },
    ];
    expect(filterDriftItems(items, "drift")).toHaveLength(1);
    expect(filterDriftItems(items, "not-detected")).toHaveLength(1);
    expect(filterDriftItems(items, "all")).toHaveLength(3);
  });

  it("formats currency and initializes estimate cost items with explicit date and region", () => {
    expect(formatMoney(120, "EUR")).toContain("€");
    expect(formatMoney(50, "USD")).toContain("$");
    const item = createEmptyCostItem(0, "EUR", "2026-12-17");
    expect(item.basis).toBe("estimate");
    expect(item.price_date).toBe("2026-12-17");
    expect(item.region).toBe("eu-south-1");
  });
});
