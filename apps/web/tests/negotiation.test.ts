import { describe, expect, it } from "vitest";
import { NO_RULES, rulesProblem, tidyRules } from "@/components/voice-agents/negotiation-editor";
import { dollars } from "@/lib/billing";

const site = { name: "Website", list_price: "12000", lowest_price: "9000", includes: "" };

describe("prices an agent may negotiate", () => {
  it("are fine when the lowest is the lowest", () => {
    expect(rulesProblem({ ...NO_RULES, enabled: true, items: [site] })).toBeNull();
    expect(rulesProblem({ ...NO_RULES, enabled: true, quote_discount_percent: 10 })).toBeNull();
    expect(rulesProblem(NO_RULES)).toBeNull();
  });

  it.each([
    [{ enabled: true }, /Add a price/],
    [{ items: [{ ...site, name: " " }] }, /name/],
    [{ items: [{ ...site, lowest_price: "" }] }, /both prices of Website/],
    [{ items: [{ ...site, lowest_price: "12001" }] }, /above its list price/],
    [{ items: [site, { ...site, name: "website " }] }, /same name/],
  ])("are refused with a reason: %o", (changes, reason) => {
    expect(rulesProblem({ ...NO_RULES, ...changes })).toMatch(reason);
  });

  it("lose the empty lines that typing leaves behind", () => {
    expect(tidyRules({ ...NO_RULES, may_ask: ["Half up front ", "", " "] }).may_ask).toEqual(["Half up front"]);
  });
});

it("shows cents as money", () => {
  expect(dollars(15)).toBe("$0.15");
  expect(dollars(123450)).toBe("$1,234.50");
});
