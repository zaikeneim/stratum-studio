import { describe, expect, it } from "vitest";
import { countBySeverity, groupFiles, languageOf, markersFor, moduleGraph, newFileProblem, shortPath, type InfraFile, type Lint } from "./infra";

const files: InfraFile[] = [
  { path: "infrastructure/tf/eks/main.tf", kind: "terraform", unit: "infrastructure/tf/eks" },
  { path: "infrastructure/helm/api/values.yaml", kind: "helm", unit: "infrastructure/helm/api" },
  { path: "infrastructure/helm/api/Chart.yaml", kind: "helm", unit: "infrastructure/helm/api" },
  { path: "infrastructure/k8s/web.yaml", kind: "kubernetes", unit: "infrastructure/k8s/web.yaml" },
];

describe("infrastructure helpers", () => {
  it("groups by kind and unit in a stable order", () => {
    const groups = groupFiles(files);
    expect(groups.map((g) => g.kind)).toEqual(["kubernetes", "helm", "terraform"]);
    expect(groups[1].units[0]).toMatchObject({ label: "helm/api", files: [{ path: "infrastructure/helm/api/Chart.yaml" }, { path: "infrastructure/helm/api/values.yaml" }] });
    expect(shortPath("infrastructure/helm/api/templates/a.yaml", "infrastructure/helm/api")).toBe("templates/a.yaml");
    expect(shortPath("infrastructure/k8s/web.yaml", "infrastructure/k8s/web.yaml")).toBe("web.yaml");
  });

  it("picks editor languages", () => {
    expect(languageOf("a/main.tf")).toBe("hcl");
    expect(languageOf("a/prod.tfvars.example")).toBe("hcl");
    expect(languageOf("a/_helpers.tpl")).toBe("yaml");
    expect(languageOf("a/NOTES.txt")).toBe("plaintext");
  });

  it("filters markers and counts severities", () => {
    const lints: Lint[] = [
      { file: "a.yaml", line: 3, severity: "warning", rule: "x", message: "m", rendered: false },
      { file: "a.yaml", line: 9, severity: "warning", rule: "y", message: "m", rendered: true },
      { file: "b.yaml", line: 1, severity: "critical", rule: "z", message: "m", rendered: false },
    ];
    expect(markersFor(lints, "a.yaml").map((l) => l.line)).toEqual([3]);
    expect(countBySeverity(lints)).toEqual({ critical: 1, error: 0, warning: 2, info: 0 });
  });

  it("rejects new files the backend would refuse", () => {
    expect(newFileProblem("infrastructure/k8s/new.yaml", [])).toBeNull();
    expect(newFileProblem("infrastructure/k8s/new.yaml", ["infrastructure/k8s/new.yaml"])).toMatch(/esiste/);
    expect(newFileProblem("runbook/x.yaml", [])).toMatch(/infrastructure/);
    expect(newFileProblem("infrastructure/../x.yaml", [])).toMatch(/infrastructure/);
    expect(newFileProblem("infrastructure/tf/terraform.tfstate", [])).toMatch(/State/);
    expect(newFileProblem("infrastructure/tf/prod.tfvars", [])).toMatch(/State/);
    expect(newFileProblem("infrastructure/tf/prod.tfvars.example", [])).toBeNull();
    expect(newFileProblem("infrastructure/x.exe", [])).toMatch(/Estensioni/);
  });

  it("builds the module graph from known references only", () => {
    const graph = moduleGraph({
      dir: "tf",
      backend: "s3",
      required_version: ">= 1.10",
      providers: [],
      blocks: [
        { kind: "variable", address: "var.region", file: "tf/v.tf", line: 1, refs: [] },
        { kind: "module", address: "module.vpc", file: "tf/m.tf", line: 1, refs: ["var.region", "var.unknown"] },
      ],
    });
    expect(graph.edges).toEqual([{ id: "module.vpc->var.region", source: "module.vpc", target: "var.region" }]);
  });
});
