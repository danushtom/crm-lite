import { describe, expect, it } from "vitest";
import { goesTo, safeToOpen } from "@/lib/ai-apps";

describe("where an AI app sends the answer", () => {
  it("names the place that a person can judge", () => {
    expect(goesTo("https://claude.ai/api/mcp/auth_callback")).toEqual({ name: "claude.ai", onThisComputer: false });
    expect(goesTo("http://127.0.0.1:5432/callback")?.onThisComputer).toBe(true);
    expect(goesTo("cursor://anysphere/callback")?.name).toContain("cursor://");
  });

  it("has nothing good to say about the rest", () => {
    expect(goesTo("http://example.com/callback")).toBeNull();
    expect(goesTo("nonsense")).toBeNull();
    // A name in front of the @ is not where it goes.
    expect(goesTo("https://claude.ai@evil.test/x")?.name).toBe("evil.test");
  });

  it("never opens a script", () => {
    expect(safeToOpen("https://claude.ai/x?code=1")).toBe(true);
    expect(safeToOpen("cursor://x")).toBe(true);
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "", "nonsense"]) expect(safeToOpen(bad)).toBe(false);
  });
});
