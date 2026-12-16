import { describe, expect, it } from "vitest";
import { defaultRequest, redundancyHint, requestErrors, targetsFor, type VlabScenario, type VlabTarget } from "./vlab";

const scenario = (id: string, target: VlabScenario["target"]): VlabScenario => ({ id, title: id, target, risk: "", action: "", expected: "", success: "", evidence: "", cleanup: "", simulated: false });
const targets: VlabTarget[] = [
  { id: "api", name: "API", role: "app", replicas: 1, entry: true },
  { id: "db", name: "DB", role: "data", replicas: 1, entry: false },
];

describe("validation lab", () => {
  it("offers only the elements a scenario can act on", () => {
    expect(targetsFor(scenario("instance-loss", "app"), targets).map((t) => t.id)).toEqual(["api"]);
    expect(targetsFor(scenario("dependency-down", "any"), targets).map((t) => t.id)).toEqual(["api", "db"]);
    expect(targetsFor(undefined, targets)).toEqual([]);
  });

  it("checks the request with the backend bounds", () => {
    const s = scenario("instance-loss", "app");
    const r = { ...defaultRequest("arch-1"), target: "api" };
    expect(requestErrors(r, s, targets)).toEqual([]);
    expect(requestErrors({ ...r, target: "db" }, s, targets)).toHaveLength(1);
    expect(requestErrors({ ...r, fault_seconds: 2, p95_max_ms: 0 }, s, targets)).toHaveLength(2);
    expect(requestErrors({ ...r, availability_min_pct: Number.NaN }, s, targets)).toHaveLength(1);
  });

  it("warns when the model has no redundancy for the fault", () => {
    expect(redundancyHint(scenario("instance-loss", "app"), targets[0])).toContain("una sola istanza");
    expect(redundancyHint(scenario("instance-loss", "app"), { ...targets[0], replicas: 3 })).toBeNull();
    expect(redundancyHint(scenario("dependency-down", "any"), targets[1])).toContain("failover");
  });
});
