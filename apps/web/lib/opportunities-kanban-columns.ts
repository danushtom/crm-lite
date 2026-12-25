import type { LeadStage } from "@dracara/types";

/** Grouped Kanban columns — maps CRM stages → swimlanes (pipeline lives on opportunities). */
export type OpportunityKanbanColumnId = "leads" | "discovery" | "demo" | "won" | "lost";

export type OpportunityKanbanColumn = {
  id: OpportunityKanbanColumnId;
  label: string;
  stages: LeadStage[];
  /** Stage applied when a card is dropped on this column */
  dropStage: LeadStage;
  /** Colour of the dot beside the label. The columns themselves stay plain. */
  dot: string;
};

export const OPPORTUNITY_KANBAN_COLUMNS: OpportunityKanbanColumn[] = [
  { id: "leads", label: "Leads", stages: ["prospect", "contacting"], dropStage: "prospect", dot: "bg-slate-400" },
  {
    id: "discovery",
    label: "Discovery",
    stages: ["discovery_scheduled", "requirements_gathering", "solution_design"],
    dropStage: "discovery_scheduled",
    dot: "bg-blue-500",
  },
  {
    id: "demo",
    label: "Demo",
    stages: ["proposal_sent", "negotiation", "on_hold", "followup_later"],
    dropStage: "proposal_sent",
    dot: "bg-amber-500",
  },
  { id: "won", label: "Won", stages: ["won", "delivery_transition"], dropStage: "won", dot: "bg-emerald-500" },
  { id: "lost", label: "Lost", stages: ["lost"], dropStage: "lost", dot: "bg-rose-400" },
];

export function columnForStage(stage: LeadStage): OpportunityKanbanColumnId | null {
  for (const col of OPPORTUNITY_KANBAN_COLUMNS) {
    if (col.stages.includes(stage)) return col.id;
  }
  return null;
}
