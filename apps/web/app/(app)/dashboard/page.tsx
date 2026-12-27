"use client";

import type { CallActivity, CallStatus, VoiceAgent } from "@dracara/types";
import { Button, Card, Skeleton, cardShell, cn, enter, liftOnHover, stagger } from "@dracara/ui";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { addDays, format, parseISO } from "date-fns";
import { ArrowUpRight, CalendarClock, CheckCheck, PhoneCall, Target, TrendingUp, Trophy, Wallet } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { DashboardCalendarWidget } from "@/components/dashboard/dashboard-calendar-widget";
import { DealsAtRisk } from "@/components/dashboard/deals-at-risk";
import { Avatar } from "@/components/shared/avatar";
import { Chart, Columns, Heat, NoData, Rows, Split, Stat, ToDo, plain, type Look } from "@/components/shared/graphs";
import { Segmented } from "@/components/shared/segmented";
import { EmptyState, ErrorState } from "@/components/shared/states";
import { apiFetch } from "@/lib/api";
import { CALL_STATUS_LABEL } from "@/lib/calls";
import { CLOSED_DAYS, LEAD_GROUPS, QUIET_DAYS, decidedLately, goingCold, groupOf, isOpen, isQuiet, isWon, monthOf, valueOf, withoutNextStep } from "@/lib/figures";
import { count } from "@/lib/format";
import { DEFAULT_CURRENCY, formatMoney, formatTotals, mainCurrency } from "@/lib/money";
import { PIPELINE_STAGES } from "@/lib/pipeline-stages";
import { useAllLeads, useAllOpportunities, useFollowUps, useTeam, type OpportunityWithLead } from "@/lib/queries";
import { labelOf } from "@/lib/stages";

type TrendPoint = { month: string; label: string; won_value: number; won_count: number; opened_value: number; opened_count: number };

/** The history is kept by calendar month, so shorter ranges are not offered: they could not be honoured. */
const TREND_RANGES = [
  { value: "3", label: "3M" },
  { value: "6", label: "6M" },
  { value: "12", label: "1Y" },
  { value: "24", label: "2Y" },
];
const MEASURES = [
  { value: "value" as const, label: "Value" },
  { value: "deals" as const, label: "Deals" },
];
const CALL_DAYS = 30;
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const CALL_LOOK: Record<CallStatus, Look> = { completed: "good", in_progress: "main", ringing: "soft", queued: "calm", failed: "bad", no_consent_blocked: "wait" };

/** How many overdue tasks the person has been told about, so that they are told once. */
let toldOverdue = 0;

/**
 * What goes on in the workspace. Every number, bar and row opens the list that it counted, and both
 * count by the rules in lib/figures.ts.
 */
export default function DashboardPage() {
  const router = useRouter();
  const [months, setMonths] = useState("6");
  const [measure, setMeasure] = useState<"value" | "deals">("value");

  const leadsQuery = useAllLeads();
  const dealsQuery = useAllOpportunities();
  const followUps = useFollowUps();
  const trendQuery = useQuery({
    queryKey: ["dashboard", "trend", Number(months)],
    queryFn: () => apiFetch<TrendPoint[]>(`/dashboard/trend?months=${months}`),
    // The old range stays, faded, until the new one is here.
    placeholderData: keepPreviousData,
  });

  const overdue = followUps.data?.overdue.length ?? 0;
  useEffect(() => {
    if (overdue > toldOverdue) {
      toast.warning(`${count(overdue, "follow-up")} overdue`, {
        id: "overdue-toast",
        action: { label: "Show", onClick: () => router.push("/follow-ups?show=overdue") },
      });
    }
    toldOverdue = overdue;
  }, [overdue, router]);

  const deals = useMemo(() => dealsQuery.data ?? [], [dealsQuery.data]);
  const leads = useMemo(() => leadsQuery.data ?? [], [leadsQuery.data]);

  const sales = useMemo(() => {
    const now = new Date();
    const open = deals.filter(isOpen);
    const totals = valueOf(open);
    return {
      open,
      totals,
      expected: valueOf(open, true),
      currency: mainCurrency(totals),
      mixed: Object.keys(totals).length > 1,
      ...decidedLately(deals, now),
      quiet: open.filter((deal) => isQuiet(deal, QUIET_DAYS, now)).length,
      unanswered: deals.filter((deal) => deal.awaiting_answer).length,
    };
  }, [deals]);

  const people = useMemo(() => {
    const now = new Date();
    const month = monthOf(now.toISOString());
    const bySource = new Map<string, number>();
    const bySegment = new Map<string, number>();
    for (const lead of leads) {
      bySource.set(lead.lead_source, (bySource.get(lead.lead_source) ?? 0) + 1);
      const segment = lead.companies?.segment ?? "none";
      bySegment.set(segment, (bySegment.get(segment) ?? 0) + 1);
    }
    return {
      fresh: leads.filter((lead) => monthOf(lead.created_at) === month).length,
      cold: leads.filter((lead) => goingCold(lead, now)),
      stuck: leads.filter(withoutNextStep).length,
      groups: LEAD_GROUPS.map((group) => ({ ...group, value: leads.filter((lead) => groupOf(lead) === group.key).length })),
      sources: [...bySource].sort((a, b) => b[1] - a[1]),
      segments: [...bySegment].sort((a, b) => Number(a[0] === "none") - Number(b[0] === "none") || b[1] - a[1]),
    };
  }, [leads]);

  const noDeals = dealsQuery.error && !dealsQuery.data ? dealsQuery.error : null;
  const noLeads = leadsQuery.error && !leadsQuery.data ? leadsQuery.error : null;
  const dealsBox = { loading: dealsQuery.isLoading, error: noDeals, retry: () => void dealsQuery.refetch() };
  const leadsBox = { loading: leadsQuery.isLoading, error: noLeads, retry: () => void leadsQuery.refetch() };

  /** Amounts are compared in the currency most of them are in. The others are named, never added. */
  const byValue = measure === "value";
  const inMain = (list: OpportunityWithLead[]) => valueOf(list)[sales.currency] ?? 0;
  const show = (value: number) => (byValue ? formatMoney(value, sales.currency, { compact: true }) : plain(value));
  const leftOut = byValue && sales.mixed ? `Only amounts in ${sales.currency}. The others are in the lists.` : undefined;
  const stages = PIPELINE_STAGES.filter((stage) => isOpen({ stage })).flatMap((stage) => {
    const list = sales.open.filter((deal) => deal.stage === stage);
    return list.length ? [{ label: labelOf(stage), value: byValue ? inMain(list) : list.length, note: byValue ? count(list.length, "deal") : formatTotals(valueOf(list)), to: `/opportunities?stage=${stage}` }] : [];
  });

  const decided = sales.wins + sales.losses;
  const waiting = overdue + (followUps.data?.today.length ?? 0);

  return (
    <div className="space-y-4">
      {/* Above the figures on purpose: this asks the reader to do something today. It renders
          nothing when nothing is at risk. */}
      <DealsAtRisk />

      {noDeals || noLeads ? (
        <Card>
          <ErrorState error={noDeals ?? noLeads} what="the figures" onRetry={noDeals ? dealsBox.retry : leadsBox.retry} className="py-8" />
        </Card>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {dealsQuery.isLoading ? <StatSkeletons n={3} /> : (
          <>
            <Stat icon={Wallet} label="Open pipeline" value={dealsQuery.data ? formatTotals(sales.totals) : "—"} hint={dealsQuery.data ? count(sales.open.length, "open deal") : undefined} to="/opportunities?state=open" />
            <Stat icon={TrendingUp} label="Forecast" value={dealsQuery.data ? formatTotals(sales.expected) : "—"} hint="By their chance" to="/opportunities?state=open&view=list" />
            <Stat icon={Trophy} label="Win rate" value={decided ? `${Math.round((sales.wins / decided) * 100)}%` : "—"} hint={!dealsQuery.data ? undefined : decided ? `${sales.wins} of ${decided} in ${CLOSED_DAYS} days` : "Nothing decided"} to={`/opportunities?closed=${CLOSED_DAYS}&view=list`} />
          </>
        )}
        {leadsQuery.isLoading ? <StatSkeletons n={1} /> : (
          <Stat icon={Target} label="Leads" value={leadsQuery.data ? leads.length : "—"} hint={leadsQuery.data ? `${people.fresh} this month` : undefined} to="/leads" />
        )}
        {followUps.isLoading ? <StatSkeletons n={1} /> : (
          <Stat icon={CalendarClock} label="Follow-ups due" value={followUps.data ? waiting : "—"} hint={!followUps.data ? undefined : overdue ? `${overdue} overdue` : "None overdue"} to="/follow-ups" loud={overdue > 0} />
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <History query={trendQuery} currency={sales.mixed ? null : sales.currency} months={months} onMonths={setMonths} />
        <DashboardCalendarWidget />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <div className="grid grid-cols-1 content-start gap-4 lg:grid-rows-[auto_1fr]">
          <Box title="Waiting for someone" hint="Each opens where it is put right" {...leadsBox} loading={leadsQuery.isLoading || dealsQuery.isLoading || followUps.isLoading}>
            <ToDo
              items={[
                { label: "Overdue follow-ups", n: overdue, to: "/follow-ups?show=overdue", look: "bad" },
                { label: "Follow-ups due today", n: followUps.data?.today.length ?? 0, to: "/follow-ups?show=today" },
                { label: "Hot leads going cold", n: people.cold.length, to: "/leads?need=contact", look: "bad" },
                { label: "Proposals without an answer", n: sales.unanswered, to: "/opportunities?proposal=waiting&view=list" },
                { label: `Deals unchanged for ${QUIET_DAYS} days`, n: sales.quiet, to: `/opportunities?quiet=${QUIET_DAYS}&view=list` },
                { label: "Leads without a next follow-up", n: people.stuck, to: "/leads?need=followup" },
              ]}
            />
          </Box>
          <Box title="Needs attention" hint="Hot leads nobody spoke to for more than 3 days" {...leadsBox}>
            <GoingCold leads={people.cold} />
          </Box>
        </div>
        <Box
          className="xl:col-span-2"
          title="Open deals by stage"
          hint={leftOut ?? "Where the pipeline stands today"}
          aside={<Segmented label="Count by" value={measure} segments={MEASURES} onChange={setMeasure} />}
          table={{ head: ["Stage", byValue ? "Value" : "Deals"], rows: stages.map((one) => [one.label, show(one.value)]) }}
          {...dealsBox}
        >
          {stages.length ? <Rows items={stages} format={show} /> : <NoData>No open deals. Add a lead and its first deal opens with it.</NoData>}
        </Box>
      </div>

      <Calls />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <Box title="Leads" hint="How far they have got" table={{ head: ["State", "Leads"], rows: people.groups.map((one) => [one.label, one.value]) }} {...leadsBox}>
          {leads.length ? <Split items={people.groups.map((one) => ({ label: one.label, value: one.value, look: one.look, to: `/leads?group=${one.key}` }))} /> : <NoData>No leads yet.</NoData>}
        </Box>
        <Box title="Where leads come from" hint="And how many of their deals were won" table={{ head: ["Source", "Leads"], rows: people.sources.map(([source, n]) => [labelOf(source), n]) }} {...leadsBox}>
          <Rows items={people.sources.map(([source, n]) => ({ label: labelOf(source), value: n, to: `/leads?source=${source}`, note: wonOf(deals, source) }))} />
        </Box>
        <Box title="Kinds of company" hint="Leads by segment" table={{ head: ["Segment", "Leads"], rows: people.segments.map(([segment, n]) => [segment === "none" ? "Not set" : labelOf(segment), n]) }} {...leadsBox}>
          <Rows items={people.segments.map(([segment, n]) => ({ label: segment === "none" ? "Not set" : labelOf(segment), value: n, to: `/leads?segment=${segment}` }))} />
        </Box>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Coming />
        <Team deals={sales.open} byValue={byValue} valueIn={inMain} format={show} hint={leftOut} />
      </div>
    </div>
  );
}

/** "3 of 5 decided deals won", or nothing while none is decided. */
function wonOf(deals: OpportunityWithLead[], source: string): string | undefined {
  const decided = deals.filter((deal) => deal.leads?.lead_source === source && !isOpen(deal));
  return decided.length ? `${decided.filter(isWon).length} of ${count(decided.length, "decided deal")} won` : undefined;
}

/** A chart that may still be on its way, or not come at all. */
function Box({ loading, error, retry, children, ...chart }: Omit<Parameters<typeof Chart>[0], "children"> & { loading?: boolean; error?: unknown; retry?: () => void; children: ReactNode }) {
  return (
    <Chart {...chart} table={loading || error ? undefined : chart.table}>
      {loading ? <BarsSkeleton /> : error ? <ErrorState error={error} what="this" onRetry={retry} className="py-6" /> : children}
    </Chart>
  );
}

function History({ query, currency, months, onMonths }: { query: { data?: TrendPoint[]; error: unknown; isLoading: boolean; isPlaceholderData: boolean; refetch: () => unknown }; currency: string | null; months: string; onMonths: (months: string) => void }) {
  const points = query.data ?? [];
  // Several currencies do not add up to an amount. The number of deals always means something.
  const format = (value: number) => (currency ? formatMoney(value, currency, { compact: true }) : plain(value));
  const won = points.map((one) => Number(currency ? one.won_value : one.won_count));
  const opened = points.map((one) => Number(currency ? one.opened_value : one.opened_count));
  const sum = won.reduce((all, one) => all + one, 0);
  return (
    <Box
      className="xl:col-span-2"
      title={currency ? "Won and opened" : "Deals won and opened"}
      hint={query.data ? `${currency ? formatMoney(sum, currency || DEFAULT_CURRENCY) : count(sum, "deal")} won in these ${points.length} months. A month opens its deals.` : "By month"}
      aside={<Segmented label="Range" value={months} segments={TREND_RANGES} onChange={onMonths} />}
      table={{ head: ["Month", "Won", "Opened"], rows: points.map((one, i) => [one.month, format(won[i]), format(opened[i])]) }}
      loading={query.isLoading}
      error={query.error && !query.data ? query.error : undefined}
      retry={() => void query.refetch()}
    >
      <div className={cn("flex min-h-64 flex-1 flex-col transition-opacity duration-200", query.isPlaceholderData && "opacity-40")}>
        {won.some(Boolean) || opened.some(Boolean) ? (
          <Columns
            items={points.map((one, i) => ({ label: one.label, full: monthTitle(one.month), value: won[i], note: `${one.won_count} won, ${one.opened_count} opened`, to: `/opportunities?opened=${one.month}&view=list` }))}
            beside={opened}
            names={["Won", "Opened"]}
            format={format}
          />
        ) : (
          <NoData>Nothing was opened or won in these months.</NoData>
        )}
      </div>
    </Box>
  );
}
const monthTitle = (month: string) => format(parseISO(`${month}-01`), "MMMM yyyy");

function GoingCold({ leads }: { leads: { id: string; companies?: { name?: string | null } | null }[] }) {
  if (!leads.length)
    return (
      <EmptyState icon={CheckCheck} title="Nothing is going cold" className="py-6">
        Every hot lead was spoken to lately.
      </EmptyState>
    );
  return (
    <div className="flex-1 space-y-2">
      {leads.slice(0, 5).map((lead, index) => {
        const name = lead.companies?.name ?? "Lead";
        return (
          <div key={lead.id} className={enter} style={stagger(index)}>
            <Link href={`/leads/${lead.id}`} className={cn("group flex items-center gap-2.5 rounded-xl border border-border/70 px-2.5 py-2", liftOnHover)}>
              <Avatar name={name} square className="h-7 w-7 text-[10px]" />
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{name}</span>
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden />
            </Link>
          </div>
        );
      })}
      {leads.length > 5 ? (
        <Button asChild variant="ghost" size="sm">
          <Link href="/leads?need=contact">All {leads.length}</Link>
        </Button>
      ) : null}
    </div>
  );
}

/** What the AI agents did on the phone. Not there at all for people and plans without them. */
function Calls() {
  const { data, isLoading } = useQuery({
    queryKey: ["voice-agents", "activity", CALL_DAYS],
    queryFn: () => apiFetch<CallActivity>(`/voice-agents/calls/activity?days=${CALL_DAYS}`),
    retry: false,
  });
  const { data: agents } = useQuery({ queryKey: ["voice-agents"], queryFn: () => apiFetch<VoiceAgent[]>("/voice-agents"), retry: false, enabled: Boolean(data) });
  if (isLoading)
    return (
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Box title="AI calls" loading className="xl:col-span-2">{null}</Box>
        <Box title="How they ended" loading>{null}</Box>
      </div>
    );
  if (!data) return null;
  if (!data.total)
    return (
      <section className={cn("flex flex-wrap items-center gap-4 p-4", cardShell, enter)}>
        <span className="grid h-10 w-10 place-items-center rounded-full bg-primary/10 text-primary"><PhoneCall className="h-5 w-5" aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">{agents?.length ? "Your AI agents made no calls in the last 30 days" : "Let an AI agent take your calls"}</h2>
          <p className="text-sm text-muted-foreground">They answer day and night, qualify leads, negotiate within your limits and book meetings.</p>
        </div>
        <Button asChild size="sm"><Link href="/voice-agents">{agents?.length ? "Open the agents" : "Set one up"}</Link></Button>
      </section>
    );

  const list = (more: string) => `/voice-agents?${more}`;
  const answered = data.by_status.completed ?? 0;
  const talked = (seconds: number) => (seconds >= 3600 ? `${plain(seconds / 3600)} h` : `${Math.round(seconds / 60)} min`);
  const change = data.total_before ? Math.round(((data.total - data.total_before) / data.total_before) * 100) : null;
  const statuses = (Object.keys(CALL_STATUS_LABEL) as CallStatus[]).filter((one) => data.by_status[one]);

  // Three hours at a time: finer than that, most fields of a small workspace stay empty.
  const hours = data.by_hour.map((one) => Math.floor(one.hour / 3) * 3);
  const slots = Array.from({ length: (Math.max(...hours) - Math.min(...hours)) / 3 + 1 }, (_, i) => Math.min(...hours) + i * 3);
  const through = (weekday: string, slot: string) => data.by_hour.filter((one) => String(one.weekday) === weekday && Math.floor(one.hour / 3) * 3 === Number(slot)).reduce((sum, one) => sum + one.completed, 0);

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
      <Chart
        className="lg:col-span-2"
        title="AI calls"
        hint={`${count(data.total, "call")} in ${data.days} days${change === null ? "" : `, ${change >= 0 ? "+" : ""}${change}% on the ${data.days} days before`}. ${talked(data.talk_seconds)} on the phone.${data.complete ? "" : " The oldest calls are left out."}`}
        table={{ head: ["Day", "Made", "Taken"], rows: data.by_day.map((one) => [one.date, one.outbound, one.inbound]) }}
      >
        <Columns
          items={data.by_day.map((one) => ({ label: format(parseISO(one.date), "d MMM"), full: format(parseISO(one.date), "EEEE, d MMMM"), value: one.outbound, to: one.outbound + one.inbound ? list(`day=${one.date}`) : undefined }))}
          beside={data.by_day.map((one) => one.inbound)}
          names={["Made", "Taken"]}
        />
      </Chart>
      <Chart title="How they ended" hint={`${Math.round((answered / data.total) * 100)}% got through`} table={{ head: ["Result", "Calls"], rows: statuses.map((one) => [CALL_STATUS_LABEL[one], data.by_status[one]!]) }}>
        <Split items={statuses.map((one) => ({ label: CALL_STATUS_LABEL[one], value: data.by_status[one]!, look: CALL_LOOK[one], to: list(`days=${data.days}&status=${one}`) }))} />
      </Chart>
      <Chart className="lg:col-span-2 xl:col-span-1" title="By agent" hint="Calls in these days" table={{ head: ["Agent", "Calls", "Got through", "Time"], rows: data.by_agent.map((one) => [nameOf(agents, one.voice_agent_id), one.calls, one.completed, talked(one.talk_seconds)]) }}>
        <Rows limit={5} items={data.by_agent.map((one) => ({ label: nameOf(agents, one.voice_agent_id), value: one.calls, note: `${Math.round((one.completed / one.calls) * 100)}% got through, ${talked(one.talk_seconds)} on the phone`, to: list(`days=${data.days}&agent=${one.voice_agent_id}`) }))} />
      </Chart>
      <Chart className="lg:col-span-2" title="When calls get through" hint="A good time to let your agents call" table={{ head: ["Day", ...slots.map(hourName)], rows: WEEKDAYS.map((day, i) => [day, ...slots.map((slot) => through(String(i), String(slot)))]) }}>
        <Heat rows={WEEKDAYS.map((label, i) => ({ id: String(i), label }))} columns={slots.map((slot) => ({ id: String(slot), label: hourName(slot) }))} value={through} name="got through" />
      </Chart>
    </div>
  );
}
const nameOf = (agents: VoiceAgent[] | undefined, id: string) => agents?.find((one) => one.id === id)?.name ?? "Another agent";
const hourName = (hour: number) => `${String(hour).padStart(2, "0")}–${String(hour + 3).padStart(2, "0")}`;

/** The follow-ups of the next two weeks, so that a full day is seen before it comes. */
function Coming() {
  const { data, isLoading, error, refetch } = useFollowUps();
  const days = useMemo(() => {
    const due = [...(data?.today ?? []), ...(data?.upcoming ?? [])].map((task) => format(parseISO(task.due_at), "yyyy-MM-dd"));
    return Array.from({ length: 14 }, (_, i) => {
      const day = addDays(new Date(), i);
      const key = format(day, "yyyy-MM-dd");
      const n = due.filter((one) => one === key).length;
      return { label: i ? format(day, "EEEEEE d") : "Today", full: format(day, "EEEE, d MMMM"), value: n, to: n ? `/follow-ups?day=${key}` : undefined };
    });
  }, [data]);
  return (
    <Box className="xl:col-span-2" title="Your next two weeks" hint="Follow-ups by the day they are due" table={{ head: ["Day", "Follow-ups"], rows: days.map((one) => [one.full, one.value]) }} loading={isLoading} error={error && !data ? error : undefined} retry={() => void refetch()}>
      {days.some((one) => one.value) ? <Columns items={days} /> : <NoData>Nothing is due in the next two weeks.</NoData>}
    </Box>
  );
}

/** Who holds how much. For admins, who see everybody's deals; for others, their open deals by age. */
function Team({ deals, byValue, valueIn, format: show, hint }: { deals: OpportunityWithLead[]; byValue: boolean; valueIn: (deals: OpportunityWithLead[]) => number; format: (value: number) => string; hint?: string }) {
  const { data: team } = useTeam();
  const rows = useMemo(() => {
    const held = new Map<string, OpportunityWithLead[]>();
    for (const deal of deals) held.set(deal.owner_id, [...(held.get(deal.owner_id) ?? []), deal]);
    return [...held].map(([owner, list]) => ({ owner, list, value: byValue ? valueIn(list) : list.length })).sort((a, b) => b.value - a.value);
    // valueIn is made anew each time, but only follows the deals.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deals, byValue]);
  if (team)
    return (
      <Chart title="Who holds what" hint={hint ?? "Open deals by owner"} table={{ head: ["Owner", byValue ? "Value" : "Deals"], rows: rows.map((one) => [team.find((who) => who.id === one.owner)?.full_name ?? "Someone who left", show(one.value)]) }}>
        <Rows limit={6} format={show} items={rows.map((one) => ({ label: team.find((who) => who.id === one.owner)?.full_name ?? "Someone who left", value: one.value, note: count(one.list.length, "deal"), to: `/opportunities?owner=${one.owner}` }))} />
      </Chart>
    );
  const chances = [
    { label: "Likely, 70% and more", test: (n: number) => n >= 70, look: "main" as const },
    { label: "Even, 40 to 69%", test: (n: number) => n >= 40 && n < 70, look: "soft" as const },
    { label: "Unlikely, under 40%", test: (n: number) => n < 40, look: "calm" as const },
  ];
  return (
    <Chart title="How likely they are" hint="Your open deals by their chance">
      <Split items={chances.map((one) => ({ label: one.label, look: one.look, value: deals.filter((deal) => one.test(deal.deal_probability)).length }))} />
    </Chart>
  );
}

const StatSkeletons = ({ n }: { n: number }) => (
  <>
    {Array.from({ length: n }, (_, i) => (
      <div key={i} className={cn("flex items-center gap-3 p-4", cardShell)} aria-busy aria-label="Loading">
        <Skeleton className="h-10 w-10 rounded-full" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-5 w-24" />
        </div>
      </div>
    ))}
  </>
);

const BarsSkeleton = () => (
  <div className="flex-1 space-y-4 py-1" aria-busy aria-label="Loading">
    {[70, 45, 85, 30].map((width) => (
      <div key={width} className="space-y-2">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-2 rounded-full" style={{ width: `${width}%` }} />
      </div>
    ))}
  </div>
);
