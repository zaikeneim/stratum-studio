import { describe, expect, it } from "vitest";
import { defaultOptions, lineDiff, slug, toWrite, type Generation } from "./config";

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
});
