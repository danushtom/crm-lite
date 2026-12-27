import type { LeadWithOpportunities } from "@dracara/types";
import { describe, expect, it } from "vitest";
import { DEAL_FILTERS, LEAD_FILTERS, LEAD_GROUPS, goingCold, groupOf, isOpen, valueOf, withoutNextStep } from "@/lib/figures";
import { PIPELINE_STAGES } from "@/lib/pipeline-stages";

const NOW = new Date("2026-12-27T10:00:00Z");
const deal = (more: object = {}) => ({ stage: "proposal_sent" as const, status: "active" as const, owner_id: "u1", created_at: "2026-11-30T23:30:00Z", updated_at: "2026-12-01T10:00:00Z", quoted_value: 100, currency: "INR", deal_probability: 50, ...more });
const lead = (more: object = {}, pursuit: object | null = {}) =>
  ({ id: "l", lead_source: "website", created_at: "2026-12-02T10:00:00Z", last_contact_date: "2026-12-20", next_followup_date: null, companies: { segment: "sme" }, opportunities: pursuit ? [{ stage: "negotiation", status: "active", priority_score: 90, ...pursuit }] : [], ...more }) as unknown as LeadWithOpportunities;
const deals = (key: string, value: string, row: object) => DEAL_FILTERS.find((one) => one.key === key)!.test(row as never, value, NOW);
const leads = (key: string, value: string, row: LeadWithOpportunities) => LEAD_FILTERS.find((one) => one.key === key)!.test(row, value, NOW);

describe("what the dashboard counts, and what its links show", () => {
  it("takes every stage as either open or decided, and puts it in one group of leads", () => {
    expect(PIPELINE_STAGES.filter((stage) => !isOpen({ stage }))).toEqual(["won", "delivery_transition", "lost"]);
    for (const stage of PIPELINE_STAGES) expect(LEAD_GROUPS.filter((group) => group.stages.includes(stage))).toHaveLength(1);
    expect(groupOf(lead({}, null))).toBe("new");
  });

  it("finds deals by month, silence, result and unanswered proposal", () => {
    expect(deals("opened", "2026-11", deal())).toBe(true);
    expect(deals("quiet", "14", deal())).toBe(true);
    expect(deals("quiet", "14", deal({ updated_at: "2026-12-20T10:00:00Z" }))).toBe(false);
    expect(deals("quiet", "14", deal({ stage: "lost" }))).toBe(false);
    expect(deals("closed", "30", deal({ stage: "lost" }))).toBe(true);
    expect(deals("closed", "30", deal())).toBe(false);
    expect(deals("proposal", "waiting", deal({ awaiting_answer: true }))).toBe(true);
    expect(deals("proposal", "waiting", deal())).toBe(false);
    expect(deals("state", "open", deal({ stage: "on_hold" }))).toBe(true);
  });

  it("calls a lead cold only while it is hot, open and silent for more than three days", () => {
    expect(goingCold(lead(), NOW)).toBe(true);
    expect(goingCold(lead({ last_contact_date: "2026-12-24" }), NOW)).toBe(false);
    expect(goingCold(lead({ last_contact_date: null }), NOW)).toBe(false);
    expect(goingCold(lead({}, { priority_score: 79 }), NOW)).toBe(false);
    expect(goingCold(lead({}, { status: "lost", stage: "lost" }), NOW)).toBe(false);
    expect(leads("need", "contact", lead())).toBe(true);
  });

  it("asks for a next step only where there still is one", () => {
    expect(withoutNextStep(lead())).toBe(true);
    expect(withoutNextStep(lead({ next_followup_date: "2026-12-30" }))).toBe(false);
    expect(withoutNextStep(lead({}, { stage: "won", status: "won" }))).toBe(false);
  });

  it("keeps a lead without a segment findable, and lets unknown values through", () => {
    expect(leads("segment", "none", lead({ companies: null }))).toBe(true);
    expect(leads("segment", "sme", lead())).toBe(true);
    expect(leads("need", "nonsense", lead())).toBe(true);
  });

  it("never adds up different currencies", () => {
    expect(valueOf([deal(), deal({ currency: "USD" }), deal({ quoted_value: null })])).toEqual({ INR: 100, USD: 100 });
    expect(valueOf([deal()], true)).toEqual({ INR: 50 });
  });

  it("says in words what a list is narrowed to", () => {
    const say = (key: string, value: string) => DEAL_FILTERS.find((one) => one.key === key)!.say(value, (id) => (id === "u1" ? "Asha" : undefined));
    expect(say("stage", "proposal_sent")).toBe("Stage: Proposal sent");
    expect(say("owner", "u1")).toBe("Owner: Asha");
    expect(say("owner", "u2")).toBe("Owner: one person");
    expect(say("opened", "2026-11")).toBe("Opened in November 2026");
  });
});
