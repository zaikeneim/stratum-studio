import { describe, expect, it } from "vitest";
import { createEmptyStage, formatBytes, fullImageRef, moveStage } from "./docker";

describe("docker studio helpers", () => {
  it("formats image references cleanly with or without registry", () => {
    expect(fullImageRef({ registry: "localhost:5000/", repository: "/demo-api/", tag: "0.1.0" })).toBe("localhost:5000/demo-api:0.1.0");
    expect(fullImageRef({ registry: "", repository: "demo-api", tag: "1.2.0" })).toBe("demo-api:1.2.0");
  });

  it("reorders build stages safely without mutating bounds", () => {
    const stages = [
      { ...createEmptyStage(0, "dependencies"), name: "deps" },
      { ...createEmptyStage(1, "build"), name: "build" },
      { ...createEmptyStage(2, "runtime"), name: "runtime" },
    ];
    expect(moveStage(stages, 0, -1).map((s) => s.name)).toEqual(["deps", "build", "runtime"]);
    expect(moveStage(stages, 1, -1).map((s) => s.name)).toEqual(["build", "deps", "runtime"]);
    expect(moveStage(stages, 1, 1).map((s) => s.name)).toEqual(["deps", "runtime", "build"]);
  });

  it("formats byte sizes human-readably", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2.0 KiB");
    expect(formatBytes(5 * 1024 * 1024)).toBe("5.0 MiB");
  });
});
