import { describe, expect, it } from "vitest";
import type { Summary } from "../types";
import { guessType, imageVersion, itemsOf, mergeAsset, newAsset, plan, qualityFields, qualityRows, type AwsSnapshot, type KubeSnapshot, type PgSnapshot, type SonarSnapshot, type Workload } from "./discovery";

const w = (name: string, over: Partial<Workload> = {}): Workload => ({ kind: "Deployment", namespace: "shop", name, images: [`${name}:1.0.0`], replicas: 2, ready: 2, services: [], service_types: [], hosts: [], labels: {}, ...over });
const snap = (workloads: Workload[], findings: KubeSnapshot["findings"] = []): KubeSnapshot => ({
  type: "kubernetes", connection: "dev", context: "kind-dev", cluster: "dev", environment: "staging", taken_at: "2026-12-14T10:00:00Z",
  server_version: "v1.35.0", namespaces: ["shop"], workloads, services: 0, ingresses: 0, findings,
});
const item = (workload: Workload) => itemsOf(snap([workload])).items[0];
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
    const { meta, body } = newAsset(item(w("orders", { hosts: ["shop.example.com"], services: ["orders"], service_types: ["ClusterIP"] })), "staging", "2026-12-14", "high");
    expect(meta).toMatchObject({ id: "k8s-dev-shop-orders", asset_type: "service", criticality: "high", evidence: "detected", evidence_date: "2026-12-14", version: "1.0.0", cluster: "dev", namespace: "shop", environments: ["staging"], exposure: "public", source_ref: "k8s:dev/shop/Deployment/orders" });
    expect(body).toContain("shop.example.com");
  });

  it("merges into existing assets without touching user-owned fields", () => {
    const existing = asset("asset-orders", { asset_type: "service", criticality: "critical", owner_team: "Payments", evidence: "declared", environments: ["prod"], exposure: "partner", version: "0.9.0" });
    const merged = mergeAsset(existing.meta, item(w("orders")), "staging", "2026-12-14");
    expect(merged).toMatchObject({ criticality: "critical", owner_team: "Payments", exposure: "partner", evidence: "detected", version: "1.0.0", environments: ["prod", "staging"] });
  });

  it("plans new, changed, unchanged and missing", () => {
    const linked = asset("asset-orders", { source_ref: "k8s:dev/shop/Deployment/orders", evidence: "detected", evidence_date: "2026-12-01", version: "0.9.0", cluster: "dev", namespace: "shop", environments: ["staging"], criticality: "high" });
    const same = asset("k8s-dev-shop-cart", { source_ref: "k8s:dev/shop/Deployment/cart", evidence: "detected", evidence_date: "2026-12-01", version: "1.0.0", cluster: "dev", namespace: "shop", environments: ["staging"] });
    const gone = asset("k8s-dev-shop-legacy", { source_ref: "k8s:dev/shop/Deployment/legacy" });
    const otherNs = asset("k8s-dev-ops-x", { source_ref: "k8s:dev/ops/Deployment/x" });
    const p = plan(snap([w("orders"), w("cart"), w("search")]), [linked, same, gone, otherNs], "2026-12-14");
    expect(p.rows.map((r) => [r.item.title, r.status, r.asset?.id ?? null])).toEqual([
      ["orders", "changed", "asset-orders"],
      ["cart", "unchanged", "k8s-dev-shop-cart"],
      ["search", "new", null],
    ]);
    expect(p.rows[0].changes).toEqual(["version: 0.9.0 → 1.0.0"]);
    expect(p.missing.map((a) => a.id)).toEqual(["k8s-dev-shop-legacy"]);
  });
});

describe("other connectors", () => {
  it("turns database and cloud snapshots into inventory items", () => {
    const pg: PgSnapshot = {
      type: "postgresql", connection: "pg", environment: "prod", server: "db.example.com:5432", taken_at: "", version: "PostgreSQL 17.2 on x86_64", version_num: 170002, in_recovery: false,
      databases: [{ name: "orders", size_bytes: 3 * 2 ** 30 }], settings: [], replicas: [["standby1", "streaming"]], extensions: [], connections: 12,
      findings: [{ file: "db.example.com:5432", severity: "warning", rule: "pg-archive", message: "" }],
    };
    const [db] = itemsOf(pg).items;
    expect(db).toMatchObject({ ref: "pg:db.example.com:5432", proposedId: "pg-db-example-com", asset_type: "database", version: "17.2" });
    expect(db.description).toContain("orders (3.0 GiB)");
    expect(newAsset(db, "prod", "2026-12-15", "critical").meta).toMatchObject({ id: "pg-db-example-com", environments: ["prod"], evidence: "detected", version: "17.2", source_ref: "pg:db.example.com:5432" });
    expect(newAsset(db, "prod", "2026-12-15", "critical").meta.exposure).toBeUndefined();

    const aws: AwsSnapshot = {
      type: "aws", connection: "a", environment: "prod", account: "123456789012", profile: "ro", regions: ["eu-west-1", "us-east-1"], taken_at: "",
      eks: [{ region: "eu-west-1", name: "shop", version: "1.33", status: "ACTIVE", public_endpoint: true, public_cidrs: [], private_endpoint: true, logging: [], nodegroups: [] }],
      rds: [{ region: "eu-west-1", id: "orders", engine: "postgres", engine_version: "16.4", class: "db.r6g.large", multi_az: true, public: false, encrypted: true, backup_days: 7, deletion_protection: true }],
      vpcs: [], errors: ["eu-west-1 VPC: UnauthorizedOperation", "us-east-1 EKS: AccessDeniedException"], complete: ["eu-west-1/eks", "eu-west-1/rds", "us-east-1/rds"],
      findings: [{ file: "eu-west-1/rds/orders", severity: "info", rule: "x", message: "" }],
    };
    const { items, scopes } = itemsOf(aws);
    expect(items.map((i) => [i.ref, i.asset_type, i.exposure])).toEqual([["aws:123456789012/eu-west-1/eks/shop", "cluster", "public"], ["aws:123456789012/eu-west-1/rds/orders", "database", "internal"]]);
    expect(items[1].fields).toEqual({ aws_account: "123456789012", region: "eu-west-1" });
    expect(items[1].findings).toHaveLength(1);
    // Only services read in full can mark assets as gone.
    expect(scopes).toEqual(["aws:123456789012/eu-west-1/eks/", "aws:123456789012/eu-west-1/rds/", "aws:123456789012/us-east-1/rds/"]);
    const goneRds = asset("rds-old", { source_ref: "aws:123456789012/us-east-1/rds/old" });
    const unreadEks = asset("eks-east", { source_ref: "aws:123456789012/us-east-1/eks/east" });
    const unreadVpc = asset("vpc-main", { source_ref: "aws:123456789012/eu-west-1/vpc/vpc-1" });
    expect(plan(aws, [goneRds, unreadEks, unreadVpc], "2026-12-15").missing.map((a) => a.id)).toEqual(["rds-old"]);

    // Same cluster name and region in another account: a different id, and never a takeover.
    const other: AwsSnapshot = { ...aws, account: "222222222222", rds: [], complete: [] };
    const first = newAsset(items[0], "prod", "2026-12-15", "high").meta;
    expect(first.id).toBe("aws-123456789012-eu-west-1-eks-shop");
    const [second] = plan(other, [asset(first.id as string, first)], "2026-12-15").rows;
    expect([second.item.proposedId, second.status, second.asset]).toEqual(["aws-222222222222-eu-west-1-eks-shop", "new", null]);
    // An id held by an asset detected elsewhere is a conflict, not a merge.
    const squatter = asset("aws-222222222222-eu-west-1-eks-shop", { source_ref: "aws:999999999999/eu-west-1/eks/shop", aws_account: "999999999999" });
    const [row] = plan(other, [squatter], "2026-12-15").rows;
    expect([row.status, row.asset?.id]).toEqual(["conflict", "aws-222222222222-eu-west-1-eks-shop"]);
    expect(row.changes[0]).toContain("999999999999");
    // Two items of one read that sanitise to the same id: the second is a conflict.
    const twins: AwsSnapshot = { ...aws, rds: [], eks: [aws.eks[0], { ...aws.eks[0], name: "SHOP" }] };
    expect(plan(twins, [], "2026-12-15").rows.map((r) => r.status)).toEqual(["new", "conflict"]);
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
