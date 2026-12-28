"use client";

import type { LeadRow } from "@dracara/types";
import { Badge, Button, Input, Skeleton, cn, liftOnHover } from "@dracara/ui";
import { useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import {
  Building2,
  Calendar,
  Clock3,
  Globe,
  Layers,
  Linkedin,
  Mail,
  Percent,
  Phone,
  Sparkles,
  UserCircle,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ActivityFeed } from "@/components/activities/activity-feed";
import { FollowUp } from "@/components/leads/follow-up";
import { LeadTasks } from "@/components/leads/lead-tasks";
import { OpenPursuitButton } from "@/components/leads/open-pursuit";
import { PreCallBrief } from "@/components/leads/pre-call-brief";
import { ReadMessage } from "@/components/leads/read-message";
import { Avatar } from "@/components/shared/avatar";
import { KpiCard } from "@/components/shared/kpi-card";
import { Chance, Facts, Section } from "@/components/shared/record";
import { EmptyState } from "@/components/shared/states";
import { apiFetch } from "@/lib/api";
import { externalHref, formatDate, parseDate } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { changeNow } from "@/lib/optimistic";
import { pursuitOf, useCompany, useContact, useLead, type LeadBundle } from "@/lib/records";
import { stageBadge, labelOf } from "@/lib/stages";
import { useApiMutation } from "@/lib/use-api-mutation";

const linkButton = "flex-1 gap-1.5";

export default function LeadOverviewPage() {
  const { id } = useParams<{ id: string }>();
  const { data } = useLead(id);
  const lead = data?.lead;
  const company = useCompany(lead?.company_id);
  const contact = useContact(lead?.primary_contact_id);

  // A lead carries no pipeline data of its own; everything below reads from its pursuit.
  const pursuit = pursuitOf(data);
  const chance = pursuit?.deal_probability ?? 0;
  const intelligence = data?.lead_intelligence;
  const highlights = (
    [
      ["Pain points", intelligence?.pain_points],
      ["Budget hints", intelligence?.budget_hints],
      ["Decision makers", intelligence?.decision_makers],
      ["Objections", intelligence?.objections_raised],
    ] as const
  ).filter(([, text]) => text?.trim());
  const activities = data?.activities ?? [];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Estimated value"
          icon={Wallet}
          loading={!data}
          value={formatMoney(pursuit?.quoted_value, pursuit?.currency)}
          hint={pursuit ? undefined : "No opportunity yet"}
        />
        <KpiCard
          label="Win probability"
          icon={Percent}
          loading={!data}
          value={pursuit ? `${chance}%` : "—"}
          hint={pursuit ? <Chance value={chance} /> : "No opportunity yet"}
        />
        <NextFollowUp lead={lead} />
        <KpiCard
          label="Last contact"
          icon={Clock3}
          loading={!data}
          value={lead?.last_contact_date ? formatDate(lead.last_contact_date) : "Never"}
          hint={
            lead?.last_contact_date
              ? formatDistanceToNow(parseDate(lead.last_contact_date), { addSuffix: true })
              : undefined
          }
        />
      </div>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-3">
        <div className="space-y-4">
          {/* First in the column: it is what a rep opens this page for just before a call. */}
          <PreCallBrief leadId={id} />
          <ReadMessage leadId={id} />
          <FollowUp leadId={id} email={contact.data?.email} phone={contact.data?.phone} />
          <Section icon={Building2} title="Company">
            {company.isLoading || !data ? (
              <PersonSkeleton square />
            ) : company.data ? (
              <div className="space-y-4">
                <Link href={`/companies/${company.data.id}`} className="group flex items-center gap-3">
                  <Avatar name={company.data.name} src={company.data.logo_url} square className="h-10 w-10 text-sm" />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold underline-offset-2 group-hover:underline">
                      {company.data.name}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {company.data.website?.replace(/^https?:\/\//, "") || "No website"}
                    </span>
                  </span>
                </Link>
                <Facts
                  items={[
                    ["Industry", company.data.industry],
                    ["Size", company.data.size],
                    ["Location", company.data.location],
                  ]}
                />
                {company.data.website || company.data.linkedin_url ? (
                  <div className="flex gap-2">
                    {company.data.website ? (
                      <Button variant="outline" size="sm" className={linkButton} asChild>
                        <a href={externalHref(company.data.website)} target="_blank" rel="noopener noreferrer">
                          <Globe className="h-3.5 w-3.5" /> Website
                        </a>
                      </Button>
                    ) : null}
                    {company.data.linkedin_url ? (
                      <Button variant="outline" size="sm" className={linkButton} asChild>
                        <a href={externalHref(company.data.linkedin_url)} target="_blank" rel="noopener noreferrer">
                          <Linkedin className="h-3.5 w-3.5" /> LinkedIn
                        </a>
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="py-4 text-center text-sm text-muted-foreground">The company could not be loaded.</p>
            )}
          </Section>

          <Section icon={UserCircle} title="Primary contact">
            {contact.isLoading || !data ? (
              <PersonSkeleton />
            ) : contact.data ? (
              <div className="space-y-4">
                <Link href={`/contacts/${contact.data.id}`} className="group flex items-center gap-3">
                  <Avatar name={contact.data.full_name} src={contact.data.avatar_url} className="h-10 w-10 text-sm" />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold underline-offset-2 group-hover:underline">
                      {contact.data.full_name}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">{contact.data.role || "No role"}</span>
                  </span>
                </Link>
                <Facts
                  items={[
                    ["Email", contact.data.email],
                    ["Phone", contact.data.phone],
                  ]}
                />
                {/* These linked to "mailto:null" and "tel:null" for people without either. */}
                {contact.data.email || contact.data.phone ? (
                  <div className="flex gap-2">
                    {contact.data.email ? (
                      <Button variant="outline" size="sm" className={linkButton} asChild>
                        <a href={`mailto:${contact.data.email}`}>
                          <Mail className="h-3.5 w-3.5" /> Email
                        </a>
                      </Button>
                    ) : null}
                    {contact.data.phone ? (
                      <Button variant="outline" size="sm" className={linkButton} asChild>
                        <a href={`tel:${contact.data.phone.replace(/\s/g, "")}`}>
                          <Phone className="h-3.5 w-3.5" /> Call
                        </a>
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="py-4 text-center text-sm text-muted-foreground">No primary contact.</p>
            )}
          </Section>
        </div>

        <div className="space-y-4">
          <Section
            icon={Layers}
            title="Opportunities"
            action={
              <Button variant="ghost" size="sm" asChild>
                <Link href={`/leads/${id}/opportunities`}>Show all</Link>
              </Button>
            }
          >
            {!data ? (
              <Skeleton className="h-16 w-full rounded-xl" />
            ) : data.opportunities.length === 0 ? (
              <EmptyState title="No opportunity yet" className="py-4" action={<OpenPursuitButton leadId={id} variant="outline" />} />
            ) : (
              <div className="space-y-2">
                {data.opportunities.slice(0, 3).map((opp) => (
                  <Link
                    key={opp.id}
                    href={`/opportunities/${opp.id}`}
                    className={cn("block rounded-xl border border-border/70 p-3", liftOnHover)}
                  >
                    <span className="flex items-start justify-between gap-2">
                      <span className="text-sm font-medium">{opp.title || "Untitled opportunity"}</span>
                      <Badge className={cn("shrink-0 px-2 text-[10px]", stageBadge(opp.stage))}>{labelOf(opp.stage)}</Badge>
                    </span>
                    <span className="mt-1 block text-xs text-muted-foreground">
                      {formatMoney(opp.quoted_value, opp.currency)} · {opp.deal_probability}% likely
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </Section>

          <Section
            icon={Sparkles}
            title="Sales intelligence"
            action={
              <Button variant="ghost" size="sm" asChild>
                <Link href={`/leads/${id}/notes`}>Edit</Link>
              </Button>
            }
          >
            {!data ? (
              <div className="space-y-3">
                <Skeleton className="h-3 w-24" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-3 w-24" />
                <Skeleton className="h-4 w-4/5" />
              </div>
            ) : highlights.length === 0 && !intelligence?.comm_preference ? (
              <EmptyState title="Nothing noted yet" className="py-4">
                Pain points, budget and who decides are worth writing down.
              </EmptyState>
            ) : (
              <dl className="space-y-3 text-sm">
                {highlights.map(([label, text]) => (
                  <div key={label}>
                    <dt className="text-xs text-muted-foreground">{label}</dt>
                    <dd className="mt-0.5 whitespace-pre-wrap leading-snug">{text}</dd>
                  </div>
                ))}
                {intelligence?.comm_preference ? (
                  <div>
                    <dt className="text-xs text-muted-foreground">Prefers</dt>
                    <dd className="mt-0.5">{labelOf(intelligence.comm_preference)}</dd>
                  </div>
                ) : null}
              </dl>
            )}
          </Section>

          {lead?.tags.length ? (
            <Section title="Tags">
              <div className="flex flex-wrap gap-1.5">
                {lead.tags.map((tag) => (
                  <Badge key={tag} variant="secondary" className="font-normal">
                    {tag}
                  </Badge>
                ))}
              </div>
            </Section>
          ) : null}
        </div>

        <div className="space-y-4">
          <LeadTasks leadId={id} />
          <Section
            icon={Clock3}
            title="Recent activity"
            action={
              <Button variant="ghost" size="sm" asChild>
                <Link href={`/leads/${id}/timeline`}>Show all</Link>
              </Button>
            }
          >
            <ActivityFeed
              compact
              loading={!data}
              activities={activities.slice(0, 6)}
              empty={<EmptyState title="Nothing logged yet" className="py-4" />}
            />
          </Section>
        </div>
      </div>
    </div>
  );
}

function PersonSkeleton({ square }: { square?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <Skeleton className={cn("h-10 w-10", square ? "rounded-lg" : "rounded-full")} />
      <div className="space-y-2">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-3 w-20" />
      </div>
    </div>
  );
}

/** The date is the field: choosing one saves it. */
function NextFollowUp({ lead }: { lead: LeadRow | undefined }) {
  const qc = useQueryClient();
  const saved = lead?.next_followup_date?.slice(0, 10) ?? "";
  const [draft, setDraft] = useState(saved);
  useEffect(() => setDraft(saved), [saved]);

  const save = useApiMutation({
    errorTitle: "Could not save the follow-up",
    mutationFn: (date: string | null) =>
      apiFetch<LeadRow>(`/leads/${lead!.id}`, {
        method: "PATCH",
        headers: { "If-Match": `"${lead!.version}"` },
        body: JSON.stringify({ next_followup_date: date }),
      }),
    onMutate: (date) =>
      changeNow<LeadBundle>(qc, ["lead", lead!.id], (bundle) => ({
        ...bundle,
        lead: { ...bundle.lead, next_followup_date: date },
      })),
    onSuccess: (_saved, date) => void toast.success(date ? `Follow-up on ${formatDate(date)}` : "Follow-up removed"),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["lead", lead?.id] });
      void qc.invalidateQueries({ queryKey: ["leads"] });
    },
  });

  return (
    <KpiCard
      label="Next follow-up"
      icon={Calendar}
      loading={!lead}
      value={saved ? parseDate(saved).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }) : "Not set"}
      hint={
        <form
          className="mt-1 flex items-center gap-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            if (draft !== saved) save.mutate(draft || null);
          }}
        >
          <Input
            type="date"
            aria-label="Next follow-up"
            className="h-8 w-36 text-xs"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
          {draft !== saved ? (
            <Button type="submit" size="sm" className="animate-in fade-in zoom-in-95 duration-150">
              {draft ? "Save" : "Remove"}
            </Button>
          ) : null}
        </form>
      }
    />
  );
}
