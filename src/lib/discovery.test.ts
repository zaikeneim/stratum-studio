import { describe, expect, it } from "vitest";
import type { Summary } from "../types";
import { guessType, imageVersion, mergeAsset, newAsset, plan, qualityFields, qualityRows, type KubeSnapshot, type SonarSnapshot, type Workload } from "./discovery";

const w = (name: string, over: Partial<Workload> = {}): Workload => ({ kind: "Deployment", namespace: "shop", name, images: [`${name}:1.0.0`], replicas: 2, ready: 2, services: [], service_types: [], hosts: [], labels: {}, ...over });
const snap = (workloads: Workload[], findings: KubeSnapshot["findings"] = []): KubeSnapshot => ({
  type: "kubernetes", connection: "dev", context: "kind-dev", cluster: "dev", environment: "staging", taken_at: "2026-12-14T10:00:00Z",
  server_version: "v1.35.0", namespaces: ["shop"], workloads, services: 0, ingresses: 0, findings,
});
const asset = (id: string, meta: Record<string, unknown>): Summary => ({ id, kind: "asset", title: id, path: `inventory/${id}.md`, meta: { id, kind: "asset", title: id, ...meta } });

describe("kubernetes import", () => {
  it("guesses types and versions from images", () => {
    expect(guessType(["docker.io/library/postgres:17-alpine"])).toBe("database");
    expect(guessType(["bitnami/rabbitmq:4.1"])).toBe("queue");
    expect(guessType(["redis:8"])).toBe("cache");
    expect(guessType(["haproxy:3.2-alpine"])).toBe("gateway");
    expect(guessType(["ghcr.io/acme/orders-api:2.3.1"])).toBe("service");
    expect(imageVersion("ghcr.io/acme/orders:2.3.1")).toBe("2.3.1");
    expect(imageVersion("registry:5000/orders")).toBe("latest");
    expect(imageVersion("orders@sha256:0123456789abcdef0123")).toBe("@0123456789ab");
  });

  it("proposes new assets with detected evidence and estimates", () => {
    const { meta, body } = newAsset(snap([]), w("orders", { hosts: ["shop.example.com"], services: ["orders"], service_types: ["ClusterIP"] }), "2026-12-14", "high");
    expect(meta).toMatchObject({ id: "k8s-dev-shop-orders", asset_type: "service", criticality: "high", evidence: "detected", evidence_date: "2026-12-14", version: "1.0.0", cluster: "dev", namespace: "shop", environments: ["staging"], exposure: "public", source_ref: "k8s:dev/shop/Deployment/orders" });
    expect(body).toContain("shop.example.com");
  });

  it("merges into existing assets without touching user-owned fields", () => {
    const existing = asset("asset-orders", { asset_type: "service", criticality: "critical", owner_team: "Payments", evidence: "declared", environments: ["prod"], exposure: "partner", version: "0.9.0" });
    const merged = mergeAsset(existing.meta, snap([]), w("orders"), "2026-12-14");
    expect(merged).toMatchObject({ criticality: "critical", owner_team: "Payments", exposure: "partner", evidence: "detected", version: "1.0.0", environments: ["prod", "staging"] });
  });

  it("plans new, changed, unchanged and missing", () => {
    const linked = asset("asset-orders", { source_ref: "k8s:dev/shop/Deployment/orders", evidence: "detected", evidence_date: "2026-12-01", version: "0.9.0", cluster: "dev", namespace: "shop", environments: ["staging"], criticality: "high" });
    const same = asset("k8s-dev-shop-cart", { source_ref: "k8s:dev/shop/Deployment/cart", evidence: "detected", evidence_date: "2026-12-01", version: "1.0.0", cluster: "dev", namespace: "shop", environments: ["staging"] });
    const gone = asset("k8s-dev-shop-legacy", { source_ref: "k8s:dev/shop/Deployment/legacy" });
    const otherNs = asset("k8s-dev-ops-x", { source_ref: "k8s:dev/ops/Deployment/x" });
    const p = plan(snap([w("orders"), w("cart"), w("search")]), [linked, same, gone, otherNs], "2026-12-14");
    expect(p.rows.map((r) => [r.workload.name, r.status, r.asset?.id ?? null])).toEqual([
      ["orders", "changed", "asset-orders"],
      ["cart", "unchanged", "k8s-dev-shop-cart"],
      ["search", "new", null],
    ]);
    expect(p.rows[0].changes).toEqual(["version: 0.9.0 → 1.0.0"]);
    expect(p.missing.map((a) => a.id)).toEqual(["k8s-dev-shop-legacy"]);
  });
});

describe("quality view", () => {
  it("maps SonarQube results and orders assets by attention", () => {
    const sonar: SonarSnapshot = { type: "sonarqube", connection: "s", url: "https://sonar", taken_at: "", server_version: "10.8", errors: [], projects: [
      { key: "shop:orders", name: "Orders", gate: "ERROR", coverage: 52.5, bugs: 1, vulnerabilities: 2, code_smells: 10, hotspots: 0, debt_minutes: 960, ncloc: 1000 },
      { key: "shop:cart", name: "Cart", gate: "OK", coverage: 88, bugs: 0, vulnerabilities: 0, code_smells: 1, hotspots: 0, debt_minutes: 30, ncloc: 500 },
    ] };
    expect(qualityFields(sonar.projects[0], "2026-12-14")).toEqual({ sonar_project: "shop:orders", quality_gate: "Non superato", coverage: "52.5%", quality_checked_at: "2026-12-14" });
    const kube = snap([w("cart")], [
      { file: "shop/Deployment/cart", severity: "warning", rule: "memory-limit", message: "" },
      { file: "shop/Deployment/cart", severity: "error", rule: "privileged", message: "" },
    ]);
    const assets = [
      asset("orders", { criticality: "medium", sonar_project: "shop:orders" }),
      asset("cart", { criticality: "critical", sonar_project: "shop:cart", source_ref: "k8s:dev/shop/Deployment/cart" }),
      asset("docs", { criticality: "low" }),
    ];
    const risks: Summary[] = [{ id: "RISK-001", kind: "risk", title: "r", path: "", meta: { id: "RISK-001", kind: "risk", title: "r", probability: 4, impact: 4, status: "open", assets: ["orders"] } }];
    const rows = qualityRows(assets, risks, [sonar, kube]);
    expect(rows.map((r) => r.asset.id)).toEqual(["orders", "cart", "docs"]);
    expect(rows[0].reasons).toEqual(["Quality Gate non superato", "2 vulnerabilità", "rischio aperto 16", "coverage 52.5%"]);
    expect(rows[0].attention).toBe(16);
    expect([rows[1].liveErrors, rows[1].liveWarnings, rows[1].attention]).toEqual([1, 1, 12]);
    expect(rows[2].reasons).toEqual([]);
  });
});
