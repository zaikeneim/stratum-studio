import { describe, expect, it } from "vitest";
import { fuzzyScore, rankActions } from "./palette";

describe("command palette ranking", () => {
  it("matches characters in order, across words and accents", () => {
    expect(fuzzyScore("arch st", "Architecture Studio")).toBeGreaterThan(0);
    expect(fuzzyScore("archst", "Architecture Studio")).toBeGreaterThan(0);
    expect(fuzzyScore("rischi", "Registro rischi")).toBeGreaterThan(0);
    expect(fuzzyScore("affidabilita", "Alta affidabilità")).toBeGreaterThan(0);
    expect(fuzzyScore("xyz", "Architecture Studio")).toBe(0);
    expect(fuzzyScore("studio arch", "Architecture Studio")).toBe(0);
  });

  it("prefers word starts and prefixes, and finds actions by keyword", () => {
    const actions = [
      { label: "Vai a Backup & DR", keywords: ["disaster recovery", "restore"] },
      { label: "Vai a Architecture Studio", keywords: ["diagramma", "c4"] },
      { label: "Vai a Academy" },
    ];
    expect(rankActions(actions, "arch")[0].label).toBe("Vai a Architecture Studio");
    expect(rankActions(actions, "restore").map((a) => a.label)).toEqual(["Vai a Backup & DR"]);
    expect(rankActions(actions, "diagr").map((a) => a.label)).toEqual(["Vai a Architecture Studio"]);
    expect(rankActions(actions, "  ")).toEqual(actions);
    expect(rankActions(actions, "zzz")).toEqual([]);
  });
});
