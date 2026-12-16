import { describe, expect, it } from "vitest";
import { defaultReadinessItems, formatMinutes, nextCode, reorder, selectForProfile } from "./v17";
import type { Summary } from "../types";

const doc = (id: string, kind: Summary["kind"]): Summary => ({ id, kind, title: id, path: `${id}.md`, meta: { id, kind, title: id } });

describe("v1.7 helpers", () => {
  it("picks documents by preset profile in chapter order", () => {
    const all = [
      doc("RSK-001", "risk"),
      doc("arch-1", "architecture"),
      doc("BVR-001", "backup_report"),
      doc("RUN-K8S-001", "procedure"),
      doc("PRR-001", "readiness_review"),
    ];
    expect(selectForProfile(all, "handbook")).toEqual(["arch-1", "RUN-K8S-001"]);
    expect(selectForProfile(all, "audit")).toEqual(["RSK-001", "BVR-001", "PRR-001"]);
    expect(selectForProfile(all, "executive")).toEqual(["arch-1", "RSK-001", "PRR-001"]);
  });

  it("reorders chapters safely within bounds", () => {
    expect(reorder(["a", "b", "c"], 1, -1)).toEqual(["b", "a", "c"]);
    expect(reorder(["a", "b", "c"], 1, 1)).toEqual(["a", "c", "b"]);
    expect(reorder(["a", "b", "c"], 0, -1)).toEqual(["a", "b", "c"]);
  });

  it("generates sequential ids and default readiness items", () => {
    expect(nextCode("MIG", ["MIG-001", "MIG-004"])).toBe("MIG-005");
    expect(nextCode("SLO", [])).toBe("SLO-001");
    expect(defaultReadinessItems()).toHaveLength(6);
    expect(formatMinutes(90)).toBe("1 h 30 min");
  });
});
