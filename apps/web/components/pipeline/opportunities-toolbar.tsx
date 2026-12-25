"use client";

import { Button } from "@dracara/ui";
import { LayoutGrid, List, Sparkles, Timer } from "lucide-react";
import { useState } from "react";
import { AskAiDrawer } from "@/components/ai/ask-ai-drawer";
import { AddLeadDrawer } from "@/components/leads/add-lead-drawer";
import { ListToolbar, ToolbarSearch } from "@/components/shared/list-toolbar";
import { Segmented } from "@/components/shared/segmented";

export type OpportunitiesViewMode = "kanban" | "list" | "timeline";

export const OPPORTUNITY_VIEWS = ["kanban", "list", "timeline"] as const;

export function OpportunitiesToolbar({
  view,
  onViewChange,
  search,
  onSearchChange,
}: {
  view: OpportunitiesViewMode;
  onViewChange: (view: OpportunitiesViewMode) => void;
  search: string;
  onSearchChange: (text: string) => void;
}) {
  const [showAi, setShowAi] = useState(false);

  return (
    <>
      <AskAiDrawer open={showAi} onOpenChange={setShowAi} />
      <ListToolbar
        left={
          <>
            <ToolbarSearch
              value={search}
              onChange={onSearchChange}
              placeholder="Search opportunities…"
              label="Search opportunities"
            />
            <Button type="button" size="sm" variant="outline" onClick={() => setShowAi(true)} className="gap-1.5 border-border/70">
              <Sparkles className="h-3.5 w-3.5 text-[#0B7FB3]" />
              Ask AI
            </Button>
          </>
        }
        right={
          <>
            <Segmented
              label="View"
              value={view}
              onChange={onViewChange}
              segments={[
                { value: "kanban", icon: LayoutGrid, label: "Board" },
                { value: "list", icon: List, label: "List" },
                { value: "timeline", icon: Timer, label: "Timeline" },
              ]}
            />
            {/* Work enters the pipeline as a lead; creating one opens its first pursuit. */}
            <AddLeadDrawer />
          </>
        }
      />
    </>
  );
}
