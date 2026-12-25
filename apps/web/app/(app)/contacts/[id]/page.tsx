"use client";

import type { ActivityType, ContactRow } from "@dracara/types";
import { Badge, Button, Card, CardContent, Skeleton, cn, liftOnHover } from "@dracara/ui";
import {
  ArrowRight,
  Briefcase,
  Building2,
  CalendarClock,
  Clock3,
  Layers,
  Linkedin,
  Mail,
  Megaphone,
  MessageSquare,
  NotebookPen,
  Phone,
  UserCircle,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import { ActivityFeed, CONVERSATIONS } from "@/components/activities/activity-feed";
import { LogActivityDrawer } from "@/components/activities/log-activity-drawer";
import { AttributionPanel } from "@/components/contacts/attribution-panel";
import { ContactDrawer } from "@/components/contacts/contact-drawer";
import { LeadSchedule } from "@/components/meetings/lead-schedule";
import { Avatar } from "@/components/shared/avatar";
import { CountUp } from "@/components/shared/count";
import { KpiCard } from "@/components/shared/kpi-card";
import { BackLink, Facts, Meta, RecordHero, RecordHeroSkeleton, ScoreBadge, Section } from "@/components/shared/record";
import { EmptyState, ErrorState } from "@/components/shared/states";
import { TabBar, type Tab } from "@/components/shared/tab-bar";
import { QuickReminderDrawer } from "@/components/tasks/quick-reminder-drawer";
import { consentSourceLabel, consentState } from "@/lib/consent";
import { count, externalHref, formatDate, parseDate } from "@/lib/format";
import { leadCurrency, leadScore, leadStage, leadValue } from "@/lib/leads";
import { addTo, formatMoney, formatTotals, type CurrencyTotals } from "@/lib/money";
import { useAllLeads } from "@/lib/queries";
import { useActivities, useCompany, useContact, useLeadTasks } from "@/lib/records";
import { stageBadge, labelOf } from "@/lib/stages";

const CONSENT_TEXT: Record<ReturnType<typeof consentState>, (c: ContactRow) => string> = {
  agreed: (c) => `Agreed ${c.ai_call_consent_at ? `on ${formatDate(c.ai_call_consent_at)}` : ""}: ${consentSourceLabel(c.ai_call_consent_source)}${c.ai_call_consent_note ? `, ${c.ai_call_consent_note}` : ""}`,
  unproven: () => "Agreed, but nobody noted how. Not called until you add it.",
  refused: (c) => `Asked on ${formatDate(c.ai_call_opted_out_at!)} not to be called again`,
  none: () => "Not agreed",
};

type ContactTab = "overview" | "notes" | "conversations" | "timeline" | "reminders";

const NOTES: ActivityType[] = ["note"];
const whole = (n: number) => String(Math.round(n));

export default function ContactDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const [tab, setTab] = useState<ContactTab>("overview");

  const { data: contact, error, refetch } = useContact(id);
  const { data: company, isLoading: companyLoading } = useCompany(contact?.company_id);
  const leadsQuery = useAllLeads();

  const leads = useMemo(
    () =>
      contact
        ? (leadsQuery.data ?? []).filter((l) => l.primary_contact_id === id || l.company_id === contact.company_id)
        : [],
    [leadsQuery.data, id, contact]
  );
  /**
   * Notes, calls and tasks belong to a lead, not to a person. These are the ones of the lead
   * this contact is the primary contact of, or else of the first lead at their company.
   */
  const lead = leads.find((l) => l.primary_contact_id === id) ?? leads[0];
  const activities = useActivities(lead?.id);
  const { data: tasks } = useLeadTasks(lead?.id);

  if (error && !contact) {
    return (
      <div className="space-y-4">
        <BackLink href="/contacts">All contacts</BackLink>
        <Card>
          <ErrorState error={error} what="this contact" onRetry={() => void refetch()} />
        </Card>
      </div>
    );
  }
  if (!contact) {
    return (
      <div className="space-y-4">
        <BackLink href="/contacts">All contacts</BackLink>
        <RecordHeroSkeleton actions person />
        <Skeleton className="h-10 w-96 max-w-full rounded-full" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-28 w-full rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  const leadsLoading = leadsQuery.isLoading;
  const totals: CurrencyTotals = {};
  for (const l of leads) addTo(totals, leadValue(l), leadCurrency(l));

  const all = activities.data ?? [];
  const notes = all.filter((a) => NOTES.includes(a.type));
  const talks = all.filter((a) => CONVERSATIONS.includes(a.type));
  const tabs: Tab[] = [
    { key: "overview", label: "Overview" },
    { key: "notes", label: "Notes", count: notes.length },
    { key: "conversations", label: "Conversations", count: talks.length },
    { key: "timeline", label: "Timeline" },
    {
      key: "reminders",
      label: "Reminders",
      count: tasks?.filter((t) => t.status === "pending" || t.status === "snoozed").length,
    },
  ];

  const noLead = (
    <EmptyState icon={Briefcase} title="No lead yet">
      Notes, calls and reminders belong to a lead. Neither this contact nor their company has one.
    </EmptyState>
  );
  const feed = {
    loading: leadsLoading || activities.isLoading,
    error: activities.data ? null : activities.error,
    onRetry: () => void activities.refetch(),
  };

  return (
    <div className="space-y-4 pb-8">
      <BackLink href="/contacts">All contacts</BackLink>

      <RecordHero
        kind="Contact"
        title={contact.full_name}
        avatar={{ name: contact.full_name, src: contact.avatar_url, person: true }}
        badges={
          <>
            {contact.is_primary ? (
              <Badge className="bg-amber-100 font-medium text-amber-900 dark:bg-amber-900/40 dark:text-amber-100">
                Primary
              </Badge>
            ) : null}
            {lead ? (
              <>
                <Badge className={cn("font-medium", stageBadge(leadStage(lead)))}>{labelOf(leadStage(lead))}</Badge>
                <ScoreBadge score={leadScore(lead)} />
              </>
            ) : null}
          </>
        }
        meta={
          <>
            <Meta icon={UserCircle}>{contact.role || "No role"}</Meta>
            {/* This went to the list of all companies. */}
            <Meta icon={Building2}>
              {company ? (
                <Link href={`/companies/${company.id}`} className="text-foreground underline-offset-2 hover:underline">
                  {company.name}
                </Link>
              ) : companyLoading ? (
                "…"
              ) : (
                "No company"
              )}
            </Meta>
          </>
        }
        actions={
          <>
            <ContactDrawer contact={contact} />
            {contact.email ? (
              <Button variant="outline" size="sm" asChild>
                <a href={`mailto:${contact.email}`}>
                  <Mail className="h-3.5 w-3.5" /> Email
                </a>
              </Button>
            ) : null}
            {contact.phone ? (
              <Button variant="outline" size="sm" asChild>
                <a href={`tel:${contact.phone.replace(/\s/g, "")}`}>
                  <Phone className="h-3.5 w-3.5" /> Call
                </a>
              </Button>
            ) : null}
            {contact.linkedin_url ? (
              <Button variant="outline" size="sm" asChild>
                <a href={externalHref(contact.linkedin_url)} target="_blank" rel="noopener noreferrer">
                  <Linkedin className="h-3.5 w-3.5" /> LinkedIn
                </a>
              </Button>
            ) : null}
            {lead ? (
              <>
                <LogActivityDrawer leadId={lead.id} type="note" title="Add a note" trigger={<Button variant="ghost" size="sm">Add note</Button>} />
                <LogActivityDrawer leadId={lead.id} type="call" title="Log a call" trigger={<Button variant="ghost" size="sm">Log call</Button>} />
                <LogActivityDrawer leadId={lead.id} type="email" title="Log an email" trigger={<Button variant="ghost" size="sm">Log email</Button>} />
                <QuickReminderDrawer
                  leadId={lead.id}
                  defaultTitle={`Follow up with ${contact.full_name}`}
                  trigger={<Button variant="ghost" size="sm">Reminder</Button>}
                />
                <Button size="sm" variant="navy" className="group sm:ml-auto" asChild>
                  <Link href={`/leads/${lead.id}`}>
                    Open lead
                    <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
                  </Link>
                </Button>
              </>
            ) : null}
          </>
        }
      />

      <TabBar label="Contact" tabs={tabs} active={tab} onSelect={(key) => setTab(key as ContactTab)} />

      {/* Made anew for every tab, so that each comes in with the same short rise. */}
      <div key={tab} className="animate-in fade-in slide-in-from-bottom-1 duration-200">
        {tab === "overview" ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <KpiCard
                label="Related leads"
                icon={Briefcase}
                loading={leadsLoading}
                value={<CountUp value={leads.length} format={whole} />}
                hint="Theirs and their company's"
              />
              <KpiCard
                label="Opportunities"
                icon={Layers}
                loading={leadsLoading}
                value={<CountUp value={leads.reduce((n, l) => n + (l.opportunities?.length ?? 0), 0)} format={whole} />}
                hint="On these leads"
              />
              <KpiCard
                label="Pipeline"
                icon={Wallet}
                loading={leadsLoading}
                value={Object.keys(totals).length ? formatTotals(totals) : "—"}
                hint="Value of these leads"
              />
              <KpiCard
                label="Next follow-up"
                icon={CalendarClock}
                loading={leadsLoading}
                value={
                  lead?.next_followup_date
                    ? parseDate(lead.next_followup_date).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })
                    : "Not set"
                }
                hint={lead ? "On their main lead" : undefined}
              />
            </div>

            <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-3">
              <div className="space-y-4">
                <Section icon={UserCircle} title="Details">
                  <Facts
                    items={[
                      ["Email", contact.email ? <a key="e" href={`mailto:${contact.email}`} className="text-[#0B7FB3] hover:underline">{contact.email}</a> : null],
                      ["Phone", contact.phone],
                      ["Role", contact.role],
                      ["Source", contact.source ? labelOf(contact.source) : null],
                      ["AI calls", CONSENT_TEXT[consentState(contact)](contact)],
                      ["In the CRM since", formatDate(contact.created_at)],
                    ]}
                  />
                </Section>
                <Section icon={Building2} title="Company">
                  {companyLoading ? (
                    <div className="flex items-center gap-3">
                      <Skeleton className="h-10 w-10 rounded-lg" />
                      <Skeleton className="h-4 w-32" />
                    </div>
                  ) : company ? (
                    <div className="space-y-4">
                      <Link href={`/companies/${company.id}`} className="group flex items-center gap-3">
                        <Avatar name={company.name} src={company.logo_url} square className="h-10 w-10 text-sm" />
                        <span className="text-sm font-semibold underline-offset-2 group-hover:underline">{company.name}</span>
                      </Link>
                      <Facts
                        items={[
                          ["Industry", company.industry],
                          ["Segment", company.segment ? labelOf(company.segment) : null],
                          ["Size", company.size],
                          ["Location", company.location],
                          [
                            "Website",
                            company.website ? (
                              <a key="w" href={externalHref(company.website)} target="_blank" rel="noopener noreferrer" className="text-[#0B7FB3] hover:underline">
                                {company.website.replace(/^https?:\/\//, "")}
                              </a>
                            ) : null,
                          ],
                        ]}
                      />
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">No company.</p>
                  )}
                </Section>
              </div>

              <div className="space-y-4">
                <Section icon={Layers} title="Leads" description={leads.length ? count(leads.length, "lead") : undefined}>
                  {leadsLoading ? (
                    <Skeleton className="h-16 w-full rounded-xl" />
                  ) : leads.length === 0 ? (
                    <EmptyState title="No lead yet" className="py-4" />
                  ) : (
                    <div className="space-y-2">
                      {leads.slice(0, 5).map((l) => (
                        <Link key={l.id} href={`/leads/${l.id}`} className={cn("block rounded-xl border border-border/70 p-3", liftOnHover)}>
                          <span className="flex items-start justify-between gap-2">
                            <span className="text-sm font-medium">{labelOf(l.project_type)}</span>
                            <Badge className={cn("shrink-0 px-2 text-[10px]", stageBadge(leadStage(l)))}>{labelOf(leadStage(l))}</Badge>
                          </span>
                          <span className="mt-1 block text-xs text-muted-foreground">
                            {leadValue(l) ? formatMoney(leadValue(l), leadCurrency(l)) : "No value yet"} · {labelOf(l.lead_source)}
                            {l.primary_contact_id === id ? " · primary contact" : ""}
                          </span>
                        </Link>
                      ))}
                      {leads.length > 5 ? <p className="text-center text-xs text-muted-foreground">and {leads.length - 5} more</p> : null}
                    </div>
                  )}
                </Section>
                <Section icon={Megaphone} title="How they found us">
                  <AttributionPanel contact={contact} />
                </Section>
              </div>

              <Section
                icon={Clock3}
                title="Recent activity"
                action={
                  all.length ? (
                    <Button variant="ghost" size="sm" onClick={() => setTab("timeline")}>
                      Show all
                    </Button>
                  ) : null
                }
              >
                <ActivityFeed
                  compact
                  {...feed}
                  activities={all.slice(0, 6)}
                  empty={<EmptyState title="Nothing logged yet" className="py-4" />}
                />
              </Section>
            </div>
          </div>
        ) : !lead && !leadsLoading ? (
          <Card>{noLead}</Card>
        ) : tab === "reminders" ? (
          <LeadSchedule leadId={lead?.id} />
        ) : (
          // Notes and conversations always said "none yet" here, and the timeline showed events
          // that never happened, made up from the leads themselves.
          <Card>
            <CardContent className="p-5">
              {tab === "notes" ? (
                <ActivityFeed
                  key="notes"
                  {...feed}
                  activities={notes}
                  empty={<EmptyState icon={NotebookPen} title="No notes yet">Add one with the button above.</EmptyState>}
                />
              ) : tab === "conversations" ? (
                <ActivityFeed
                  key="talks"
                  {...feed}
                  activities={talks}
                  empty={<EmptyState icon={MessageSquare} title="No conversations yet">Log a call or an email and it shows up here.</EmptyState>}
                />
              ) : (
                <ActivityFeed key="all" {...feed} activities={all} empty={<EmptyState icon={Clock3} title="Nothing logged yet" />} />
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
