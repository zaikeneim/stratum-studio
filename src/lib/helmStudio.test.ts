import { describe, expect, it } from "vitest";
import { countEnabledResources, splitImageRef, type HelmResourceToggles } from "./helmStudio";

describe("helm studio helpers", () => {
  it("counts enabled Kubernetes resource templates accurately", () => {
    const toggles: HelmResourceToggles = {
      workload_kind: "Deployment",
      service: true,
      ingress: false,
      service_account: true,
      network_policy: true,
      hpa: false,
      pdb: true,
      service_monitor: false,
      prometheus_rule: false,
      notes: true,
      tests: false,
    };
    expect(countEnabledResources(toggles)).toBe(6);
  });

  it("splits registry, repository, tag and optional digest", () => {
    expect(splitImageRef("localhost:5000/team/demo-api:1.2.3")).toEqual({
      registry: "localhost:5000",
      repository: "team/demo-api",
      tag: "1.2.3",
      digest: null,
    });
    expect(splitImageRef("ghcr.io/org/app:2.0.0@sha256:" + "a".repeat(64))).toEqual({
      registry: "ghcr.io",
      repository: "org/app",
      tag: "2.0.0",
      digest: "sha256:" + "a".repeat(64),
    });
  });
});
