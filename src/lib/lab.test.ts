import { describe, expect, it } from "vitest";
import { appendLog, commandLine, nextStage, ready, validated, type Lab, type StageResult } from "./lab";

const stage = (id: string) => ({ id, title: id, description: "", apply: [], wait: [], expect: [] });
const lab = { id: "x", stages: [stage("setup"), stage("incident"), stage("solution")] } as unknown as Lab;
const r = (stage: string, passed: boolean): StageResult => ({ stage, passed, checks: [], error: null });

describe("lab helpers", () => {
  it("knows the next stage and when a run validates the lab", () => {
    expect(nextStage(lab, {})).toBe("setup");
    expect(nextStage(lab, { setup: r("setup", true), incident: r("incident", false) })).toBe("incident");
    expect(nextStage(lab, { setup: r("setup", true), incident: r("incident", true), solution: r("solution", true) })).toBeNull();
    expect(validated(lab, [r("setup", true), r("incident", true), r("solution", true)])).toBe(true);
    expect(validated(lab, [r("setup", true), r("incident", false)])).toBe(false);
  });

  it("requires every tool and the daemon", () => {
    expect(ready(null)).toBe(false);
    expect(ready({ kind: "v", kubectl: "v", docker: "v", daemon: false, cluster: false, problems: ["avvia Docker"] })).toBe(false);
    expect(ready({ kind: "v", kubectl: "v", docker: "v", daemon: true, cluster: false, problems: [] })).toBe(true);
  });

  it("shows diagnosis commands as typed in a terminal and bounds the console", () => {
    expect(commandLine(["get", "pods", "-o", "wide"], "lab-x")).toBe("kubectl -n lab-x get pods -o wide");
    expect(commandLine(["get", "pods", "-o", "jsonpath={.items[*]}"], "lab-x")).toBe("kubectl -n lab-x get pods -o 'jsonpath={.items[*]}'");
    let lines: string[] = [];
    for (let i = 0; i < 5; i++) lines = appendLog(lines, String(i), 3);
    expect(lines).toEqual(["2", "3", "4"]);
  });
});
