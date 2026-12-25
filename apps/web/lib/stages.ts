import type { LeadStage } from "@dracara/types";

/**
 * What each pipeline stage is called and how it looks.
 *
 * The list pages and galleries each carried a copy of this. They had drifted: "followup later"
 * was orange in one and violet in the other, "lost" had lost its dark background to a typo,
 * and a deal in solution design counted as a new lead in one place and as discovery on the board.
 */

const BADGE: Record<LeadStage, string> = {
  prospect: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
  contacting: "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300",
  discovery_scheduled: "bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300",
  requirements_gathering: "bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-300",
  solution_design: "bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300",
  proposal_sent: "bg-fuchsia-100 text-fuchsia-700 dark:bg-fuchsia-900/30 dark:text-fuchsia-300",
  negotiation: "bg-pink-100 text-pink-700 dark:bg-pink-900/30 dark:text-pink-300",
  won: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300",
  delivery_transition: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300",
  on_hold: "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300",
  followup_later: "bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-300",
  lost: "bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300",
};

/** Badge colours for a stage. A lead without a pursuit looks like a prospect. */
export function stageBadge(stage: string | null | undefined): string {
  return BADGE[stage as LeadStage] ?? BADGE.prospect;
}

/** Values that are not simply words with a capital. */
const NAMES: Record<string, string> = {
  mvp: "MVP",
  saas: "SaaS",
  ai: "AI",
  webapp: "Web app",
  erp: "ERP",
  linkedin: "LinkedIn",
  whatsapp: "WhatsApp",
  sme: "SME",
  followup_later: "Follow up later",
};

/** What people read for a value of the API: "Proposal sent" for `proposal_sent`. */
export function labelOf(value: string | null | undefined): string {
  if (!value) return "No opportunity";
  if (NAMES[value]) return NAMES[value];
  const words = value.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** How far a company or contact has got, in the four words the lists use. */
export type RelationStage = "Leads" | "Discovery" | "Won" | "Lost";

export const RELATION_STAGES: RelationStage[] = ["Leads", "Discovery", "Won", "Lost"];

/** Agrees with the board: see lib/opportunities-kanban-columns.ts. */
export function relationStage(stage: string | null | undefined): RelationStage {
  if (stage === "won" || stage === "delivery_transition") return "Won";
  if (stage === "lost") return "Lost";
  if (stage === "discovery_scheduled" || stage === "requirements_gathering" || stage === "solution_design") return "Discovery";
  return "Leads";
}

const RELATION_BADGE: Record<RelationStage, string> = {
  Leads: BADGE.prospect,
  Discovery: BADGE.contacting,
  Won: BADGE.won,
  Lost: BADGE.lost,
};

export const relationBadge = (stage: RelationStage) => RELATION_BADGE[stage];
