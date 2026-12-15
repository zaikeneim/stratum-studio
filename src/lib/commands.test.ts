import { describe, expect, it } from "vitest";
import { effectiveParams, paramsOf, visibleCommands, type Template, type Tech } from "./commands";

const t = (id: string, argv: string[], extra: Partial<Template> = {}): Template => ({
  id, tech: "kubernetes", operation: "status", title: id, purpose: "p", explanation: "e", risk: "read-only", privileges: "", impact: "", versions: "",
  prerequisites: [], expected: "", interpretation: "", errors: [], next: [], references: [], steps: [{ argv }], ...extra,
});

describe("command studio helpers", () => {
  it("finds parameters like the backend, ignoring Go templates and jsonpath", () => {
    expect(paramsOf(t("a", ["kubectl", "--context", "{context}", "logs", "{kind}/{workload}", "-o", "jsonpath={.spec}"]))).toEqual(["context", "kind", "workload"]);
    expect(paramsOf(t("b", ["docker", "inspect", "--format", "{{.State.Status}} {{json .State.Health}}", "{container}"]))).toEqual(["container"]);
    expect(paramsOf(t("c", ["kubectl", "get", "x"], { steps: [{ argv: ["kubectl"], stdout: "{backup_file}" }] }))).toEqual(["backup_file"]);
  });

  it("filters by technology and text", () => {
    const catalog: Tech[] = [
      { tech: "kubernetes", title: "K8s", commands: [t("k8s-logs", ["kubectl"], { title: "Log del workload", operation: "logs" })] },
      { tech: "postgresql", title: "PG", commands: [t("pg-dump", ["pg_dump"], { tech: "postgresql", title: "Backup logico", operation: "backup" })] },
    ];
    expect(visibleCommands(catalog, [], "").map((c) => c.id)).toEqual(["k8s-logs", "pg-dump"]);
    expect(visibleCommands(catalog, ["postgresql"], "").map((c) => c.id)).toEqual(["pg-dump"]);
    expect(visibleCommands(catalog, [], "backup").map((c) => c.id)).toEqual(["pg-dump"]);
    expect(visibleCommands(catalog, [], "WORKLOAD").map((c) => c.id)).toEqual(["k8s-logs"]);
  });

  it("lets user edits override asset values and drops blanks", () => {
    const fromAsset = { namespace: { value: "shop", source: "inventario" }, context: { value: "prod", source: "inventario" } };
    expect(effectiveParams(fromAsset, { namespace: "shop-canary", context: " ", user: "ops" })).toEqual({ namespace: "shop-canary", user: "ops" });
  });
});
