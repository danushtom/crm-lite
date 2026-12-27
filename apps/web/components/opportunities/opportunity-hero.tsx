"use client";

import { Badge, Button } from "@dracara/ui";
import { ArrowRight, Building2, MapPin, Pencil, UserCircle } from "lucide-react";
import Link from "next/link";
import { LogActivityDrawer } from "@/components/activities/log-activity-drawer";
import { OpportunityDrawer } from "@/components/opportunities/opportunity-drawer";
import { Meta, RecordHero, RecordHeroSkeleton, ScoreBadge } from "@/components/shared/record";
import { useCompany, useContact, useLead, useOpportunity } from "@/lib/records";
import { stageBadge, labelOf } from "@/lib/stages";

export function OpportunityHero({ id }: { id: string }) {
  const { data: opp } = useOpportunity(id);
  const { data: bundle } = useLead(opp?.lead_id);
  const { data: company } = useCompany(bundle?.lead.company_id);
  const { data: contact } = useContact(bundle?.lead.primary_contact_id);

  if (!opp) return <RecordHeroSkeleton actions />;

  return (
    <RecordHero
      kind="Opportunity"
      title={opp.title}
      avatar={{ name: company?.name ?? opp.title, src: company?.logo_url }}
      badges={
        <>
          <Badge className={`font-medium ${stageBadge(opp.stage)}`}>{labelOf(opp.stage)}</Badge>
          <ScoreBadge score={Number(opp.priority_score ?? 0)} reason={opp.score_override == null ? null : opp.score_override_reason} />
        </>
      }
      meta={
        <>
          {company ? (
            <Meta icon={Building2}>
              <Link href={`/companies/${company.id}`} className="text-foreground underline-offset-2 hover:underline">
                {company.name}
              </Link>
            </Meta>
          ) : null}
          <Meta icon={UserCircle}>
            {contact ? (
              <Link href={`/contacts/${contact.id}`} className="underline-offset-2 hover:text-foreground hover:underline">
                {contact.full_name}
              </Link>
            ) : (
              "No contact"
            )}
          </Meta>
          {company?.location ? <Meta icon={MapPin}>{company.location}</Meta> : null}
        </>
      }
      actions={
        <>
          {/* There was no way to change an opportunity from its own page. */}
          <OpportunityDrawer
            opportunity={opp}
            trigger={
              <Button variant="outline" size="sm">
                <Pencil className="h-3.5 w-3.5" />
                Edit
              </Button>
            }
          />
          <LogActivityDrawer leadId={opp.lead_id} type="note" title="Add a note" trigger={<Button variant="outline" size="sm">Add note</Button>} />
          <Button asChild size="sm" variant="navy" className="group sm:ml-auto">
            <Link href={`/leads/${opp.lead_id}`}>
              Open lead
              <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
            </Link>
          </Button>
        </>
      }
    />
  );
}
