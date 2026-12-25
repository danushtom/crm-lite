"use client";

import { Card } from "@dracara/ui";
import { useParams } from "next/navigation";
import { LeadHero } from "@/components/leads/lead-hero";
import { LeadSubnav } from "@/components/leads/lead-subnav";
import { BackLink } from "@/components/shared/record";
import { ErrorState } from "@/components/shared/states";
import { useLead } from "@/lib/records";

export default function LeadLayout({ children }: { children: React.ReactNode }) {
  const { id } = useParams<{ id: string }>();
  const { data, error, refetch } = useLead(id);

  return (
    <div className="space-y-4 pb-8">
      <BackLink href="/leads">All leads</BackLink>
      {/* Said once here for all pages of a lead. They used to show placeholders for ever. */}
      {error && !data ? (
        <Card>
          <ErrorState error={error} what="this lead" onRetry={() => void refetch()} />
        </Card>
      ) : (
        <>
          <LeadHero id={id} />
          <LeadSubnav id={id} />
          {children}
        </>
      )}
    </div>
  );
}
