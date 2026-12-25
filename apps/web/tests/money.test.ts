import { describe, expect, it } from "vitest";
import { addTo, formatMoney, formatTotals, mainCurrency } from "@/lib/money";
import { relationStage, stageBadge, labelOf } from "@/lib/stages";

/** Intl puts a narrow or a normal space here and there, depending on its version. */
const plain = (text: string) => text.replace(/\s/g, "");

describe("money", () => {
  it("counts rupees in lakhs and crores and everything else in thousands", () => {
    expect(plain(formatMoney(1381369, "INR"))).toBe("₹13,81,369");
    expect(plain(formatMoney(19000000, "INR", { compact: true }))).toBe("₹1.9Cr");
    expect(plain(formatMoney(2135600, "USD", { compact: true }))).toBe("$2.1M");
  });

  it("never shows a dollar sign for a workspace that did not say dollars", () => {
    expect(formatMoney(5000, null)).toContain("₹");
    expect(formatMoney(null, "INR")).toBe("—");
    expect(formatMoney("abc", "INR")).toBe("—");
    expect(formatMoney(5, "NOT-A-CODE")).toBe("NOT-A-CODE 5");
  });

  it("keeps currencies apart when adding up", () => {
    const totals = {};
    addTo(totals, 1000000, "INR");
    addTo(totals, 500000, null);
    addTo(totals, 12000, "USD");
    addTo(totals, null, "EUR");
    expect(totals).toEqual({ INR: 1500000, USD: 12000 });
    expect(plain(formatTotals(totals))).toBe("₹15L+$12K");
    expect(mainCurrency(totals)).toBe("INR");
    expect(plain(formatTotals({}))).toBe("₹0");
  });
});

describe("stages", () => {
  it("agree with the board", () => {
    expect(relationStage("solution_design")).toBe("Discovery");
    expect(relationStage("delivery_transition")).toBe("Won");
    expect(relationStage(null)).toBe("Leads");
    expect(labelOf("proposal_sent")).toBe("Proposal sent");
    expect(labelOf(null)).toBe("No opportunity");
    expect(labelOf("saas")).toBe("SaaS");
    expect(stageBadge("lost")).toContain("dark:bg-rose-900/30");
    expect(stageBadge("anything")).toBe(stageBadge("prospect"));
  });
});
