import { describe, expect, it } from "vitest";
import { nextTheme, resolveDark } from "./theme";

describe("theme", () => {
  it("resolves dark state for light, dark and system modes", () => {
    expect(resolveDark("light", true)).toBe(false);
    expect(resolveDark("dark", false)).toBe(true);
    expect(resolveDark("system", true)).toBe(true);
    expect(resolveDark("system", false)).toBe(false);
  });

  it("cycles cleanly between light, dark and system", () => {
    expect(nextTheme("light")).toBe("dark");
    expect(nextTheme("dark")).toBe("system");
    expect(nextTheme("system")).toBe("light");
  });
});
