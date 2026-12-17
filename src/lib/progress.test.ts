import { describe, expect, it } from "vitest";
import { statusOf, summarize, type Progress } from "./progress";

describe("academy progress", () => {
  const progress: Progress = {
    a: { status: "completed", updated: "t" },
    b: { status: "practically_validated", evidence: "VR-1", updated: "t" },
    c: { status: "needs_review", updated: "t" },
    other: { status: "completed", updated: "t" },
  };

  it("treats lessons without an entry as not started", () => {
    expect(statusOf(progress, "zzz")).toBe("not_started");
    expect(statusOf(progress, "b")).toBe("practically_validated");
  });

  it("counts only the given lessons; practical validation also counts as done", () => {
    expect(summarize(progress, ["a", "b", "c", "d"])).toEqual({ total: 4, done: 2, validated: 1, review: 1 });
    expect(summarize({}, [])).toEqual({ total: 0, done: 0, validated: 0, review: 0 });
  });
});
