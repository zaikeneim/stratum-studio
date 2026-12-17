import { describe, expect, it } from "vitest";
import { activeDraftFiles, defaultOptions, languageForConfigPath, lineDiff, slug, toWrite, workbenchToWrite, type Generation, type WorkbenchFile } from "./config";

describe("configuration helpers", () => {
  it("slugs like the backend", () => {
    expect(slug("Orders API_v2")).toBe("orders-api-v2");
    expect(slug("--x--")).toBe("x");
    expect(slug("9lives")).toBe("x-9lives");
    expect(defaultOptions("arch-1").namespace).toBe("arch-1");
  });
  it("writes new and updated files, and only the chosen conflicts", () => {
    const g = { files: [
      { path: "a", status: "new" }, { path: "b", status: "unchanged" }, { path: "c", status: "update" }, { path: "d", status: "conflict" }, { path: "e", status: "conflict" },
    ] } as unknown as Generation;
    expect(toWrite(g, ["e"])).toEqual(["a", "c", "e"]);
  });
  it("diffs lines with multiplicity", () => {
    expect(lineDiff("a\nb\nb\nc", "a\nb\nd")).toEqual({ removed: ["b", "c"], added: ["d"] });
  });
  it("detects Monaco languages and builds active edited/renamed/excluded draft sets", () => {
    expect(languageForConfigPath("app/Dockerfile")).toBe("dockerfile");
    expect(languageForConfigPath("charts/app/templates/api.yaml")).toBe("yaml");
    expect(languageForConfigPath("infra/main.tf")).toBe("hcl");
    expect(languageForConfigPath("scripts/deploy.ps1")).toBe("powershell");

    const base: WorkbenchFile[] = [
      { path: "dir/a.yaml", text: "old", status: "unchanged", merge_status: "no-change", conflicts: 0 },
      { path: "dir/b.yaml", text: "gen", status: "conflict", merge_status: "conflict", conflicts: 1, current: "loc" },
      { path: "dir/c.yaml", text: "new", status: "new", merge_status: "generated-only", conflicts: 0 },
    ];
    const drafts = activeDraftFiles(base, { "dir/a.yaml": "edited" }, new Set(["dir/c.yaml"]), [{ path: "dir/extra.yaml", text: "x" }], { "dir/a.yaml": "dir/a-custom.yaml" });
    expect(drafts).toEqual([
      { path: "dir/a-custom.yaml", text: "edited" },
      { path: "dir/b.yaml", text: "gen" },
      { path: "dir/extra.yaml", text: "x" },
    ]);
    const pending = workbenchToWrite(base, { "dir/a.yaml": "edited" }, new Set(["dir/c.yaml"]), [{ path: "dir/extra.yaml", text: "x" }], []);
    expect(pending.map((p) => p.path)).toEqual(["dir/a.yaml", "dir/extra.yaml"]);
  });
});
