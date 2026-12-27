import type { LeadStage, LeadWithOpportunities } from "@dracara/types";
import { leadStage } from "@/lib/leads";
import { addTo, type CurrencyTotals } from "@/lib/money";
import type { OpportunityWithLead } from "@/lib/queries";
import { labelOf } from "@/lib/stages";

/**
 * What the figures on the dashboard count, and what the lists behind them show.
 *
 * Both go through here. A tile that says 7 and opens a list of 5 is worse than no tile, and that
 * is what happens as soon as each side has its own idea of "open" or "going cold".
 */

const DAY = 86_400_000;

export const QUIET_DAYS = 14;
export const CLOSED_DAYS = 30;

type Deal = Pick<OpportunityWithLead, "stage" | "status" | "updated_at" | "created_at" | "owner_id" | "awaiting_answer"> & {
  leads?: { lead_source?: string | null; companies?: { segment?: string | null } | null } | null;
};

export const isWon = (deal: Pick<Deal, "stage">) => deal.stage === "won" || deal.stage === "delivery_transition";
export const isLost = (deal: Pick<Deal, "stage">) => deal.stage === "lost";
/** Still to be won or lost. A deal on hold counts: nobody has given it up. */
export const isOpen = (deal: Pick<Deal, "stage">) => !isWon(deal) && !isLost(deal);

const age = (when: string, now: Date) => (now.getTime() - new Date(when).getTime()) / DAY;
/** The month of something, cut where the history chart cuts it: in Greenwich. */
export const monthOf = (when: string) => new Date(when).toISOString().slice(0, 7);

const monthName = (month: string) =>
  new Date(`${month}-15T12:00:00Z`).toLocaleDateString("en", { month: "long", year: "numeric" });

/** One condition that the address can hold, such as `?stage=negotiation`. */
export type Filter<Row> = {
  key: string;
  test: (row: Row, value: string, now: Date) => boolean;
  /** What stands on the chip, such as "Stage: Negotiation". */
  say: (value: string, name: (id: string) => string | undefined) => string;
};

const STATES: Record<string, { say: string; test: (deal: Pick<Deal, "stage">) => boolean }> = {
  open: { say: "Open deals", test: isOpen },
  won: { say: "Won", test: isWon },
  lost: { say: "Lost", test: isLost },
};

export const DEAL_FILTERS: Filter<Deal>[] = [
  { key: "state", test: (deal, value) => STATES[value]?.test(deal) ?? true, say: (value) => STATES[value]?.say ?? "All deals" },
  { key: "stage", test: (deal, value) => deal.stage === value, say: (value) => `Stage: ${labelOf(value)}` },
  { key: "source", test: (deal, value) => (deal.leads?.lead_source ?? "unknown") === value, say: (value) => `Source: ${labelOf(value)}` },
  { key: "owner", test: (deal, value) => deal.owner_id === value, say: (value, name) => `Owner: ${name(value) ?? "one person"}` },
  { key: "opened", test: (deal, value) => monthOf(deal.created_at) === value, say: (value) => `Opened in ${monthName(value)}` },
  {
    key: "closed",
    // The same rule as the win rate: decided, and last changed within these days.
    test: (deal, value, now) => (deal.stage === "won" || isLost(deal)) && age(deal.updated_at, now) <= Number(value),
    say: (value) => `Won or lost in the last ${value} days`,
  },
  {
    key: "quiet",
    test: (deal, value, now) => isQuiet(deal, Number(value), now),
    say: (value) => `Open, unchanged for ${value} days`,
  },
  { key: "proposal", test: (deal) => Boolean(deal.awaiting_answer), say: () => "Proposal without an answer" },
];

/** Every stage belongs to exactly one of these; a lead without a pursuit counts as new. */
export const LEAD_GROUPS: { key: string; label: string; stages: (LeadStage | null)[]; look: "calm" | "main" | "good" | "bad" }[] = [
  { key: "new", label: "New", stages: [null, "prospect", "contacting"], look: "calm" },
  {
    key: "working",
    label: "In progress",
    stages: ["discovery_scheduled", "requirements_gathering", "solution_design", "proposal_sent", "negotiation", "on_hold", "followup_later"],
    look: "main",
  },
  { key: "won", label: "Won", stages: ["won", "delivery_transition"], look: "good" },
  { key: "lost", label: "Lost", stages: ["lost"], look: "bad" },
];

export const groupOf = (lead: LeadWithOpportunities) =>
  LEAD_GROUPS.find((group) => group.stages.includes(leadStage(lead)))?.key ?? "new";

/** Hot, still being pursued, and nobody spoke to them for more than three days. */
export function goingCold(lead: LeadWithOpportunities, now: Date): boolean {
  if (!lead.last_contact_date) return false;
  if (!lead.opportunities?.some((one) => one.status === "active" && one.priority_score >= 80)) return false;
  const today = Date.parse(now.toISOString().slice(0, 10));
  return (today - Date.parse(lead.last_contact_date.slice(0, 10))) / DAY > 3;
}

/** In play, and nobody has said when to get back to them. */
export const withoutNextStep = (lead: LeadWithOpportunities) =>
  !lead.next_followup_date && ["new", "working"].includes(groupOf(lead));

const NEEDS: Record<string, { say: string; test: (lead: LeadWithOpportunities, now: Date) => boolean }> = {
  contact: { say: "Hot, and going cold", test: goingCold },
  followup: { say: "No next follow-up", test: withoutNextStep },
};

export const LEAD_FILTERS: Filter<LeadWithOpportunities>[] = [
  { key: "group", test: (lead, value) => groupOf(lead) === value, say: (value) => LEAD_GROUPS.find((one) => one.key === value)?.label ?? "All leads" },
  { key: "stage", test: (lead, value) => leadStage(lead) === value, say: (value) => `Stage: ${labelOf(value)}` },
  { key: "source", test: (lead, value) => lead.lead_source === value, say: (value) => `Source: ${labelOf(value)}` },
  { key: "segment", test: (lead, value) => (lead.companies?.segment ?? "none") === value, say: (value) => (value === "none" ? "No segment" : `Segment: ${labelOf(value)}`) },
  { key: "opened", test: (lead, value) => monthOf(lead.created_at) === value, say: (value) => `Added in ${monthName(value)}` },
  { key: "need", test: (lead, value, now) => NEEDS[value]?.test(lead, now) ?? true, say: (value) => NEEDS[value]?.say ?? "All leads" },
];

/** What was won and lost lately. The dashboard and the reports both show it. */
export function decidedLately<D extends Pick<Deal, "stage" | "updated_at">>(deals: D[], now = new Date()) {
  const lately = deals.filter((deal) => age(deal.updated_at, now) <= CLOSED_DAYS);
  return { wins: lately.filter((deal) => deal.stage === "won").length, losses: lately.filter(isLost).length };
}

export const isQuiet = (deal: Pick<Deal, "stage" | "updated_at">, days: number, now: Date) => isOpen(deal) && age(deal.updated_at, now) > days;

/** Values by currency, never added up across them. `weighed` counts each by how likely it is to be won. */
export function valueOf(deals: Pick<OpportunityWithLead, "quoted_value" | "currency" | "deal_probability">[], weighed = false): CurrencyTotals {
  const totals: CurrencyTotals = {};
  for (const deal of deals) addTo(totals, Number(deal.quoted_value ?? 0) * (weighed ? deal.deal_probability / 100 : 1), deal.currency);
  return totals;
}
