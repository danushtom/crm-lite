"use client";

import { Card } from "@dracara/ui";
import { useParams } from "next/navigation";
import { OpportunityHero } from "@/components/opportunities/opportunity-hero";
import { OpportunitySubnav } from "@/components/opportunities/opportunity-subnav";
import { BackLink } from "@/components/shared/record";
import { ErrorState } from "@/components/shared/states";
import { useOpportunity } from "@/lib/records";

export default function OpportunityLayout({ children }: { children: React.ReactNode }) {
  const { id } = useParams<{ id: string }>();
  const { data, error, refetch } = useOpportunity(id);

  return (
    <div className="space-y-4 pb-8">
      <BackLink href="/opportunities">Pipeline</BackLink>
      {error && !data ? (
        <Card>
          <ErrorState error={error} what="this opportunity" onRetry={() => void refetch()} />
        </Card>
      ) : (
        <>
          <OpportunityHero id={id} />
          <OpportunitySubnav id={id} />
          {children}
        </>
      )}
    </div>
  );
}
