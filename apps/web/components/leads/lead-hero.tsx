"use client";

import { Badge, Button } from "@dracara/ui";
import { ArrowRight, Building2, Mail, MapPin, UserCircle } from "lucide-react";
import Link from "next/link";
import { LogActivityDrawer } from "@/components/activities/log-activity-drawer";
import { OpenPursuitButton } from "@/components/leads/open-pursuit";
import { Meta, RecordHero, RecordHeroSkeleton, ScoreBadge } from "@/components/shared/record";
import { QuickReminderDrawer } from "@/components/tasks/quick-reminder-drawer";
import { pursuitOf, useCompany, useContact, useLead } from "@/lib/records";
import { stageBadge, labelOf } from "@/lib/stages";

export function LeadHero({ id }: { id: string }) {
  const { data } = useLead(id);
  const { data: company } = useCompany(data?.lead.company_id);
  const { data: contact } = useContact(data?.lead.primary_contact_id);

  if (!data) return <RecordHeroSkeleton actions />;

  const { lead } = data;
  // Stage and score belong to the pursuit. This used to read them from the lead, which has not
  // carried them for a while, so every lead was a "Prospect" that was "Cold · 0".
  const pursuit = pursuitOf(data);

  return (
    <RecordHero
      kind="Lead"
      title={company?.name ?? "…"}
      avatar={{ name: company?.name ?? "", src: company?.logo_url }}
      badges={
        <>
          <Badge variant="outline" className="font-normal">{labelOf(lead.project_type)}</Badge>
          <Badge variant="outline" className="font-normal">{labelOf(lead.lead_source)}</Badge>
          <Badge className={`font-medium ${stageBadge(pursuit?.stage)}`}>{labelOf(pursuit?.stage)}</Badge>
          {pursuit ? <ScoreBadge score={Number(pursuit.priority_score ?? 0)} /> : null}
        </>
      }
      meta={
        <>
          <Meta icon={UserCircle}>
            {contact ? (
              <Link href={`/contacts/${contact.id}`} className="text-foreground underline-offset-2 hover:underline">
                {contact.full_name}
              </Link>
            ) : (
              "No primary contact"
            )}
          </Meta>
          {contact?.email ? (
            <Meta icon={Mail}>
              <a href={`mailto:${contact.email}`} className="text-[#0B7FB3] hover:underline">
                {contact.email}
              </a>
            </Meta>
          ) : null}
          {company?.location ? <Meta icon={MapPin}>{company.location}</Meta> : null}
          {company ? (
            <Meta icon={Building2}>
              <Link href={`/companies/${company.id}`} className="underline-offset-2 hover:text-foreground hover:underline">
                Company page
              </Link>
            </Meta>
          ) : null}
        </>
      }
      actions={
        <>
          <LogActivityDrawer leadId={id} type="note" title="Add a note" trigger={<Button variant="outline" size="sm">Add note</Button>} />
          <LogActivityDrawer leadId={id} type="call" title="Log a call" trigger={<Button variant="outline" size="sm">Log call</Button>} />
          <QuickReminderDrawer
            leadId={id}
            defaultTitle={`Follow up with ${contact?.full_name ?? company?.name ?? "this lead"}`}
            trigger={<Button variant="outline" size="sm">Reminder</Button>}
          />
          {pursuit ? (
            <Button asChild size="sm" variant="navy" className="group sm:ml-auto">
              <Link href={`/opportunities/${pursuit.id}`}>
                Open opportunity
                <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
              </Link>
            </Button>
          ) : (
            <OpenPursuitButton leadId={id} variant="navy" className="sm:ml-auto" />
          )}
        </>
      }
    />
  );
}
