"use client";

import { Button, Card } from "@dracara/ui";
import { KanbanSquare } from "lucide-react";
import { useMemo } from "react";
import { KanbanBoard, KanbanSkeleton } from "@/components/pipeline/kanban-board";
import { OpportunitiesList } from "@/components/pipeline/opportunities-list";
import { OpportunitiesTimeline } from "@/components/pipeline/opportunities-timeline";
import {
  OPPORTUNITY_VIEWS,
  OpportunitiesToolbar,
  type OpportunitiesViewMode,
} from "@/components/pipeline/opportunities-toolbar";
import { EmptyState, ErrorState } from "@/components/shared/states";
import { useAllOpportunities } from "@/lib/queries";
import { labelOf } from "@/lib/stages";
import { useSearchText, useView } from "@/lib/use-url-state";

/**
 * One set of data in three views. Switching between them happens in the browser: it used to
 * ask the server for the page again, which then loaded everything a second time.
 */
export default function OpportunitiesPage() {
  const [view, setView] = useView<OpportunitiesViewMode>(OPPORTUNITY_VIEWS, "kanban");
  const [search, setSearch] = useSearchText();
  const { data, isLoading, error, refetch } = useAllOpportunities();

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!data || !q) return data ?? [];
    return data.filter((opp) =>
      [opp.title, opp.leads?.companies?.name, labelOf(opp.stage), labelOf(opp.leads?.project_type)].some((text) =>
        (text ?? "").toLowerCase().includes(q)
      )
    );
  }, [data, search]);

  const empty = search.trim() ? (
    <EmptyState
      icon={KanbanSquare}
      title={`No opportunity matches “${search.trim()}”`}
      action={
        <Button variant="outline" size="sm" onClick={() => setSearch("")}>
          Clear search
        </Button>
      }
    />
  ) : (
    <EmptyState icon={KanbanSquare} title="No opportunities yet">
      Add a lead and its first opportunity opens with it.
    </EmptyState>
  );

  return (
    <div className="space-y-3">
      <OpportunitiesToolbar view={view} onViewChange={setView} search={search} onSearchChange={setSearch} />
      {error && !data ? (
        <Card>
          <ErrorState error={error} what="the pipeline" onRetry={() => void refetch()} />
        </Card>
      ) : view === "list" ? (
        <OpportunitiesList opportunities={shown} isLoading={isLoading} empty={empty} />
      ) : view === "timeline" ? (
        <OpportunitiesTimeline opportunities={shown} isLoading={isLoading} empty={empty} />
      ) : isLoading ? (
        <KanbanSkeleton />
      ) : shown.length === 0 ? (
        <Card>{empty}</Card>
      ) : (
        <KanbanBoard opportunities={shown} />
      )}
    </div>
  );
}
