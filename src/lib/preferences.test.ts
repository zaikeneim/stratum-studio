import { describe, expect, it } from "vitest";
import { clampPaneWidth, pushRecent, toggleInList } from "./preferences";

describe("ui preferences helpers", () => {
  it("toggles pinned and hidden area ids cleanly", () => {
    expect(toggleInList([], "architecture")).toEqual(["architecture"]);
    expect(toggleInList(["architecture", "lab"], "architecture")).toEqual(["lab"]);
  });

  it("deduplicates and caps recent navigation items", () => {
    let list = pushRecent([], { area: "academy", label: "Academy" }, 1);
    for (let i = 0; i < 8; i++) {
      list = pushRecent(list, { area: `a${i}`, label: `Area ${i}` }, i + 2);
    }
    expect(list).toHaveLength(6);
    list = pushRecent(list, { area: "a5", label: "Area 5" }, 99);
    expect(list[0]).toEqual({ area: "a5", label: "Area 5", at: 99 });
    expect(list.filter((x) => x.area === "a5")).toHaveLength(1);
  });

  it("clamps resizable pane widths inside safe bounds", () => {
    expect(clampPaneWidth(100, 200, 420)).toBe(200);
    expect(clampPaneWidth(600, 200, 420)).toBe(420);
    expect(clampPaneWidth(285.4, 200, 420)).toBe(285);
  });
});
