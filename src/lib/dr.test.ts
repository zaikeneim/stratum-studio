import { describe, expect, it } from "vitest";
import type { Summary } from "../types";
import { comparable, minutes, residualRisk, seconds, type Assessment } from "./dr";

const s = (id: string, meta: Record<string, unknown>): Summary => ({ id, kind: "backup_strategy", title: id, path: "", meta: meta as unknown as Summary["meta"] });

describe("backup & DR helpers", () => {
  it("formats durations", () => {
    expect(minutes(1440)).toBe("1 g");
    expect(minutes(90)).toBe("1.5 h");
    expect(minutes(5)).toBe("5 min");
    expect(seconds(1.234)).toBe("1.2 s");
    expect(seconds(300)).toBe("5 min");
    expect(seconds(null)).toBe("—");
  });
  it("compares strategies of the same asset, or of the same technology", () => {
    const all = [s("BKS-001", { asset: "pg", technology: "postgresql" }), s("BKS-002", { asset: "pg", technology: "postgresql" }), s("BKS-003", { technology: "postgresql" }), s("BKS-004", { technology: "mongodb" })];
    expect(comparable(all, all[0]).map((x) => x.id)).toEqual(["BKS-001", "BKS-002"]);
    expect(comparable(all, all[2]).map((x) => x.id)).toEqual(["BKS-001", "BKS-002", "BKS-003"]);
  });
  it("summarises residual risk by severity", () => {
    const a = { findings: [{ severity: "high" }, { severity: "medium" }, { severity: "high" }] } as unknown as Assessment;
    expect(residualRisk(a)).toBe("2 high, 1 medium");
    expect(residualRisk({ findings: [] } as unknown as Assessment)).toBe("nessuno");
  });
});
