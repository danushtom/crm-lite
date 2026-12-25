"use client";

import { Card, CardContent } from "@dracara/ui";
import { History } from "lucide-react";
import { useParams } from "next/navigation";
import { ActivityFeed } from "@/components/activities/activity-feed";
import { PageSection } from "@/components/shared/page-section";
import { EmptyState } from "@/components/shared/states";
import { useActivities, useOpportunity } from "@/lib/records";

export default function OpportunityTimelinePage() {
  const { id } = useParams<{ id: string }>();
  const { data: opp } = useOpportunity(id);
  // Activities belong to the lead, so this is its whole history, not only this deal's.
  const { data, error, refetch } = useActivities(opp?.lead_id);

  return (
    <PageSection title="Timeline" description="Everything that happened with the lead behind this deal.">
      <Card>
        <CardContent className="p-5">
          <ActivityFeed
            activities={data ?? []}
            loading={!data && !error}
            error={data ? null : error}
            onRetry={() => void refetch()}
            empty={<EmptyState icon={History} title="Nothing logged yet" />}
          />
        </CardContent>
      </Card>
    </PageSection>
  );
}
