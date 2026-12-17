import { describe, expect, it } from "vitest";
import { filterLessons, lessonMeta } from "./lesson";

describe("lesson metadata", () => {
  it("reads extended metadata and drops malformed quiz questions", () => {
    const m = lessonMeta({
      skill_level: "L3",
      diataxis: "troubleshooting",
      prerequisites: ["a", "", 3],
      objectives: ["Capire"],
      compatible_versions: ["Kubernetes 1.21+"],
      quiz: [
        { question: "Q1", options: ["A", "B"], answer: 1, explanation: "B" },
        { question: "Q2", options: ["A"], answer: 3, explanation: "fuori intervallo" },
        { question: "Q3", options: ["A", "B"], explanation: "senza risposta" },
      ],
    });
    expect(m.skillLevel).toBe("L3");
    expect(m.prerequisites).toEqual(["a"]);
    expect(m.compatibleVersions).toEqual(["Kubernetes 1.21+"]);
    expect(m.quiz.map((q) => q.question)).toEqual(["Q1"]);
  });

  it("a lesson without metadata has none, and filters by level and Diátaxis type", () => {
    expect(lessonMeta({})).toMatchObject({ skillLevel: undefined, prerequisites: [], quiz: [] });
    const ls = [
      { id: "a", meta: { skill_level: "L1", diataxis: "explanation" } },
      { id: "b", meta: { skill_level: "L3", diataxis: "troubleshooting" } },
      { id: "c", meta: {} },
    ];
    expect(filterLessons(ls, { skillLevel: "", diataxis: "" }).map((l) => l.id)).toEqual(["a", "b", "c"]);
    expect(filterLessons(ls, { skillLevel: "L3", diataxis: "" }).map((l) => l.id)).toEqual(["b"]);
    expect(filterLessons(ls, { skillLevel: "", diataxis: "explanation" }).map((l) => l.id)).toEqual(["a"]);
  });
});
