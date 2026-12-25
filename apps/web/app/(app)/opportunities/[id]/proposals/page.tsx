"use client";

import { Button, Card, Skeleton } from "@dracara/ui";
import { FileText } from "lucide-react";
import { useParams } from "next/navigation";
import { DraftWithAiButton } from "@/components/opportunities/draft-with-ai-button";
import { ProposalDrawer } from "@/components/opportunities/proposal-drawer";
import { ProposalList } from "@/components/opportunities/proposal-list";
import { PageSection } from "@/components/shared/page-section";
import { EmptyState } from "@/components/shared/states";
import { useOpportunity } from "@/lib/records";

export default function ProposalsPage() {
  const { id } = useParams<{ id: string }>();
  const { data: opp } = useOpportunity(id);
  const proposals = opp?.proposals ?? [];

  return (
    <PageSection
      title="Proposals"
      description="Every version, and what was sent to the client."
      action={
        <div className="flex items-center gap-2">
          <DraftWithAiButton opportunityId={id} />
          <ProposalDrawer opportunityId={id} />
        </div>
      }
    >
      {!opp ? (
        <div className="space-y-2" aria-busy aria-label="Loading">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-16 w-full rounded-xl" />
          ))}
        </div>
      ) : proposals.length === 0 ? (
        <Card>
          <EmptyState
            icon={FileText}
            title="No proposal yet"
            action={
              <ProposalDrawer
                opportunityId={id}
                trigger={
                  <Button variant="outline" size="sm">
                    Draft the first version
                  </Button>
                }
              />
            }
          />
        </Card>
      ) : (
        <ProposalList opportunityId={id} proposals={proposals} currency={opp.currency} />
      )}
    </PageSection>
  );
}
