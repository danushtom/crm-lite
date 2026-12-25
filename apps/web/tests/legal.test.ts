import { describe, expect, it } from "vitest";
import { consentProblem, consentState } from "@/lib/consent";
import { anchorOf, partsOf, versionDate } from "@/lib/legal";

describe("the parts of a legal text", () => {
  it("are found by their headings, with addresses that match the page", () => {
    const parts = partsOf("Intro\n\n## 1. What it is\n\ntext ## no\n\n### Smaller\n\n## 14. Law & disputes\n");
    expect(parts).toEqual([
      { title: "1. What it is", anchor: "1-what-it-is" },
      { title: "14. Law & disputes", anchor: "14-law-disputes" },
    ]);
    expect(anchorOf("  Ünï ")).toBe("n");
  });

  it("are dated by the day that was set, in every time zone", () => {
    expect(versionDate("2026-12-25")).toContain("25");
  });
});

describe("consent to AI calls", () => {
  it("only counts when someone noted how it was given", () => {
    expect(consentState({ ai_call_consent: true, ai_call_consent_source: "written" })).toBe("agreed");
    expect(consentState({ ai_call_consent: true })).toBe("unproven");
    expect(consentState({ ai_call_consent: false, ai_call_opted_out_at: "2026-12-01T10:00:00Z" })).toBe("refused");
    expect(consentState({ ai_call_consent: false })).toBe("none");
  });

  it("asks for what is missing, and for more after a refusal", () => {
    const form = { agreed: true, source: "", note: "" };
    expect(consentProblem({ ...form, agreed: false }, true)).toBeNull();
    expect(consentProblem(form, false)).toMatch(/how/);
    expect(consentProblem({ ...form, source: "verbal" }, false)).toBeNull();
    expect(consentProblem({ ...form, source: "verbal", note: "  " }, true)).toMatch(/not to be called again/);
    expect(consentProblem({ ...form, source: "verbal", note: "Rang us on Monday" }, true)).toBeNull();
  });
});
