import { describe, expect, it } from "vitest";
import { emptyBuilderRequest, filterPacks, totalPackItems, type PackSummary } from "./packs";

const sample = (over: Partial<PackSummary>): PackSummary => ({
  id: "keycloak",
  name: "Keycloak",
  description: "Identity and Access Management",
  category: "identity-and-access",
  pack_version: "1.0.0",
  schema_version: 1,
  min_stratum_version: "2.4.0",
  content_version: "1.0.0",
  author: "Stratum Studio",
  license: "Proprietary",
  validation_status: "documentation-verified",
  source: "bundled",
  active: false,
  default_active: false,
  compatible: true,
  content_hash: "a".repeat(64),
  checksum_verified: false,
  file_count: 50,
  total_bytes: 64000,
  capabilities: {
    architecture: true,
    academy: true,
    glossary: true,
    commands: true,
    runbooks: true,
    troubleshooting: true,
    incidents: true,
    docker: true,
    kubernetes: true,
    helm: false,
    observability: true,
    backup: true,
    disasterRecovery: true,
    labs: false,
  },
  dependencies: ["kubernetes", "postgresql"],
  integrations: ["kubernetes", "postgresql"],
  counts: { components: 12, commands: 10, tracks: 1, lessons: 6, terms: 28, runbooks: 10, templates: 2, labs: 0 },
  warnings: [],
  history_count: 0,
  ...over,
});

describe("packs helpers", () => {
  it("filters by query, category, and status", () => {
    const packs = [
      sample({ id: "keycloak", active: false, source: "bundled" }),
      sample({ id: "kubernetes", name: "Kubernetes", description: "Container orchestration", category: "containers-and-orchestration", active: true }),
      sample({ id: "nats-custom", name: "NATS", description: "Lightweight messaging", category: "messaging", active: true, source: "workspace" }),
    ];
    expect(filterPacks(packs, "iam", "all", "all")).toHaveLength(0);
    expect(filterPacks(packs, "identity", "all", "all").map((p) => p.id)).toEqual(["keycloak"]);
    expect(filterPacks(packs, "", "containers-and-orchestration", "active").map((p) => p.id)).toEqual(["kubernetes"]);
    expect(filterPacks(packs, "", "all", "available").map((p) => p.id)).toEqual(["keycloak"]);
    expect(filterPacks(packs, "", "all", "workspace").map((p) => p.id)).toEqual(["nats-custom"]);
  });

  it("sums pack item counts and initializes empty draft builder state", () => {
    expect(totalPackItems(sample({}).counts)).toBe(69);
    const b = emptyBuilderRequest();
    expect(b.category).toBe("custom");
    expect(b.supported_versions).toEqual([]);
    expect(b.activate).toBe(true);
  });
});
