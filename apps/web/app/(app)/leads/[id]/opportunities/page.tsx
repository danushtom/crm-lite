"use client";

import { Badge, Button, Card, Skeleton, cn, enter, fieldLabel, stagger } from "@dracara/ui";
import { ArrowRight, Layers, Pencil, Plus } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { OpportunityDrawer } from "@/components/opportunities/opportunity-drawer";
import { PageSection } from "@/components/shared/page-section";
import { Chance } from "@/components/shared/record";
import { EmptyState } from "@/components/shared/states";
import { formatMoney } from "@/lib/money";
import { useLead } from "@/lib/records";
import { stageBadge, labelOf } from "@/lib/stages";

export default function LeadOpportunitiesPage() {
  const { id } = useParams<{ id: string }>();
  // A lead may hold several pursuits over time -- the build, then the retainer.
  const { data } = useLead(id);

  return (
    <PageSection
      title="Opportunities"
      description="Every pursuit against this lead. Only one may be active at a time."
      action={
        <OpportunityDrawer
          leadId={id}
          trigger={
            <Button size="sm" variant="navy">
              <Plus className="h-3.5 w-3.5" />
              Open opportunity
            </Button>
          }
        />
      }
    >
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
        {!data ? (
          [0, 1].map((i) => <Skeleton key={i} className="h-44 w-full rounded-xl" />)
        ) : data.opportunities.length === 0 ? (
          <Card className="col-span-full">
            <EmptyState icon={Layers} title="No opportunity yet">
              Open one when there is something to win.
            </EmptyState>
          </Card>
        ) : (
          data.opportunities.map((opp, index) => (
            <Card key={opp.id} className={cn("flex flex-col p-4", enter)} style={stagger(index)}>
              <div className="flex items-start justify-between gap-2">
                <h3 className="font-semibold">{opp.title || "Untitled opportunity"}</h3>
                <Badge className={cn("shrink-0 font-medium", stageBadge(opp.stage))}>{labelOf(opp.stage)}</Badge>
              </div>
              <div className="my-4 grid grid-cols-2 gap-4">
                <div>
                  <p className={fieldLabel}>Value</p>
                  <p className="mt-1 text-lg font-semibold tabular-nums">{formatMoney(opp.quoted_value, opp.currency)}</p>
                </div>
                <div>
                  <p className={fieldLabel}>Probability</p>
                  <p className="mb-1.5 mt-1 text-lg font-semibold tabular-nums">{opp.deal_probability}%</p>
                  <Chance value={opp.deal_probability} />
                </div>
              </div>
              <div className="mt-auto flex items-center justify-end gap-2">
                <OpportunityDrawer
                  opportunityId={opp.id}
                  trigger={
                    <Button size="sm" variant="ghost">
                      <Pencil className="h-3.5 w-3.5" />
                      Edit
                    </Button>
                  }
                />
                <Button size="sm" variant="outline" className="group" asChild>
                  <Link href={`/opportunities/${opp.id}`}>
                    Open
                    <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
                  </Link>
                </Button>
              </div>
            </Card>
          ))
        )}
      </div>
    </PageSection>
  );
}
