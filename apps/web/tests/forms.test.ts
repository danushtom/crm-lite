import { describe, expect, it } from "vitest";
import { externalHref } from "@/lib/format";
import { changedFields } from "@/lib/forms";
import { pursuitOf, type LeadBundle } from "@/lib/records";

describe("changedFields", () => {
  it("sends null for a field that was emptied", () => {
    expect(changedFields({ phone: "+91 98450 00000", role: "CTO" }, { phone: "", role: "CTO" })).toEqual({ phone: null });
  });

  it("leaves out what did not change, spaces and all", () => {
    expect(changedFields({ name: "Kite", size: "" }, { name: " Kite ", size: "" })).toEqual({});
  });

  it("keeps zero and false, which are values and not empty", () => {
    expect(changedFields({ value: 5, active: true }, { value: 0, active: false })).toEqual({ value: 0, active: false });
  });
});

describe("externalHref", () => {
  it("only ever leads to a web page", () => {
    expect(externalHref("https://example.com")).toBe("https://example.com");
    expect(externalHref("example.com")).toBe("https://example.com");
    expect(externalHref("javascript:alert(1)")).toBe("https://javascript:alert(1)");
  });
});

describe("pursuitOf", () => {
  const bundle = (statuses: string[]) =>
    ({ opportunities: statuses.map((status, i) => ({ id: String(i), status })) }) as unknown as LeadBundle;

  it("prefers the active one, then the most recent", () => {
    expect(pursuitOf(bundle(["lost", "active"]))?.id).toBe("1");
    expect(pursuitOf(bundle(["won", "lost"]))?.id).toBe("0");
    expect(pursuitOf(bundle([]))).toBeNull();
    expect(pursuitOf(undefined)).toBeNull();
  });
});
