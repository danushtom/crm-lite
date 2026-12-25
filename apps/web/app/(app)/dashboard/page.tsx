"use client";

import type { LeadStage } from "@dracara/types";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Skeleton,
  cn,
  enter,
  fieldLabel,
  liftOnHover,
  stagger,
} from "@dracara/ui";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ArrowUpRight, CheckCheck, LineChart, Wallet } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { DashboardCalendarWidget } from "@/components/dashboard/dashboard-calendar-widget";
import { DealsAtRisk } from "@/components/dashboard/deals-at-risk";
import { Avatar } from "@/components/shared/avatar";
import { CountUp } from "@/components/shared/count";
import { KpiCard } from "@/components/shared/kpi-card";
import { Segmented } from "@/components/shared/segmented";
import { EmptyState, ErrorState } from "@/components/shared/states";
import { apiFetch } from "@/lib/api";
import { count } from "@/lib/format";
import { leadStage } from "@/lib/leads";
import { DEFAULT_CURRENCY, formatMoney, formatTotals, type CurrencyTotals } from "@/lib/money";
import { PIPELINE_STAGES } from "@/lib/pipeline-stages";
import { useAllLeads } from "@/lib/queries";
import { labelOf } from "@/lib/stages";

type DashboardPayload = {
  pipeline_total: number;
  weighted_forecast: number;
  pipeline_by_currency?: CurrencyTotals;
  /** The totals above then add different currencies and mean nothing. */
  mixed_currency?: boolean;
  followups_today_count: number;
  overdue_tasks_count: number;
  proposals_pending_response: number;
  hot_leads_needing_action: string[];
  stage_values: Record<string, number>;
  win_loss_ratio_30d?: { wins: number; losses: number };
};

type TrendPoint = {
  month: string;
  label: string;
  won_value: number;
  won_count: number;
  opened_value: number;
  opened_count: number;
};

/**
 * Ranges the revenue chart offers.
 *
 * These replace a 1D/1W/1M/6M/1Y/ALL row that had no click handler at all and permanently
 * highlighted 1Y while the chart always drew six months. The endpoint aggregates by calendar
 * month and accepts 1-24, so sub-month ranges are not offered -- they could not be honoured.
 */
const TREND_RANGES = [
  { value: "3", label: "3M" },
  { value: "6", label: "6M" },
  { value: "12", label: "1Y" },
  { value: "24", label: "2Y" },
];

/**
 * The two lead breakdowns this card can show.
 *
 * A third tab, "Qualification", used to sit alongside these. Nothing in the schema records a
 * qualification state distinct from pipeline stage, so it is dropped rather than reintroduced
 * as another view of the same numbers under a different name.
 */
const LEAD_VIEWS = [
  { value: "status" as const, label: "Status" },
  { value: "sources" as const, label: "Sources" },
];

/** Every stage belongs to exactly one of these; a lead without a pursuit counts as open. */
const LEAD_GROUPS: { label: string; stages: (LeadStage | null)[]; color: string }[] = [
  { label: "Open", stages: [null, "prospect", "contacting"], color: "bg-slate-400" },
  {
    label: "In progress",
    stages: [
      "discovery_scheduled",
      "requirements_gathering",
      "solution_design",
      "proposal_sent",
      "negotiation",
      "on_hold",
      "followup_later",
    ],
    color: "bg-sky-500",
  },
  { label: "Won", stages: ["won", "delivery_transition"], color: "bg-emerald-500" },
  { label: "Lost", stages: ["lost"], color: "bg-rose-400" },
];

const SEGMENTS = [
  { key: "sme", label: "SMEs" },
  { key: "startup", label: "Startups" },
  { key: "enterprise", label: "Enterprises" },
];

const tooltipStyle = {
  borderRadius: 12,
  border: "1px solid hsl(var(--border))",
  background: "hsl(var(--popover))",
  color: "hsl(var(--popover-foreground))",
  fontSize: 12,
  boxShadow: "0 8px 24px -12px rgba(15,23,42,0.25)",
};
const axisTick = { fontSize: 11, fill: "hsl(var(--muted-foreground))" };

/** How many overdue tasks the person has been told about, so that they are told once. */
let toldOverdue = 0;

export default function DashboardPage() {
  const router = useRouter();
  const [leadView, setLeadView] = useState<"status" | "sources">("status");
  const [months, setMonths] = useState("6");

  const summary = useQuery({ queryKey: ["dashboard"], queryFn: () => apiFetch<DashboardPayload>("/dashboard") });
  const leadsQuery = useAllLeads();
  // Real monthly history. This used to be generated from pipeline_total by a formula, so it
  // moved plausibly while describing nothing that had actually happened.
  const trendQuery = useQuery({
    queryKey: ["dashboard", "trend", Number(months)],
    queryFn: () => apiFetch<TrendPoint[]>(`/dashboard/trend?months=${months}`),
    // The old range stays, faded, until the new one is here.
    placeholderData: keepPreviousData,
  });

  const dash = summary.data;
  const trend = useMemo(() => trendQuery.data ?? [], [trendQuery.data]);
  const leads = useMemo(() => leadsQuery.data ?? [], [leadsQuery.data]);

  const overdue = dash?.overdue_tasks_count ?? 0;
  useEffect(() => {
    if (overdue > toldOverdue) {
      toast.warning(`${count(overdue, "follow-up")} overdue`, {
        id: "overdue-toast",
        action: { label: "Show", onClick: () => router.push("/follow-ups") },
      });
    }
    toldOverdue = overdue;
  }, [overdue, router]);

  const breakdown = useMemo(() => {
    const groupOf = new Map(LEAD_GROUPS.flatMap((group) => group.stages.map((stage) => [stage, group.label] as const)));
    const groups = new Map<string, number>();
    const sources = new Map<string, number>();
    const segments = new Map<string, number>();
    const names = new Map<string, string>();
    for (const lead of leads) {
      const group = groupOf.get(leadStage(lead)) ?? "Open";
      groups.set(group, (groups.get(group) ?? 0) + 1);
      sources.set(lead.lead_source, (sources.get(lead.lead_source) ?? 0) + 1);
      const segment = lead.companies?.segment;
      if (segment) segments.set(segment, (segments.get(segment) ?? 0) + 1);
      // So the attention list can name a lead rather than show a uuid.
      if (lead.companies?.name) names.set(lead.id, lead.companies.name);
    }
    return {
      groups: LEAD_GROUPS.map((group) => ({ ...group, count: groups.get(group.label) ?? 0 })),
      sources: [...sources].map(([source, n]) => ({ label: labelOf(source), count: n })).sort((a, b) => b.count - a.count),
      segments: SEGMENTS.map(({ key, label }) => ({ label, count: segments.get(key) ?? 0 })),
      names,
    };
  }, [leads]);

  const wins = dash?.win_loss_ratio_30d?.wins ?? 0;
  const losses = dash?.win_loss_ratio_30d?.losses ?? 0;
  const mixed = Boolean(dash?.mixed_currency);
  const byCurrency = dash?.pipeline_by_currency ?? (dash?.pipeline_total ? { [DEFAULT_CURRENCY]: dash.pipeline_total } : {});
  /** The one currency everything is in. With several, amounts are shown without a symbol. */
  const currency = mixed ? null : (Object.keys(byCurrency)[0] ?? DEFAULT_CURRENCY);
  const amount = (value: number, compact = false) =>
    currency
      ? formatMoney(value, currency, { compact })
      : new Intl.NumberFormat(undefined, { notation: compact ? "compact" : "standard", maximumFractionDigits: compact ? 1 : 0 }).format(value);

  const revenueSeries = trend.map((t) => ({ m: t.label, won: Number(t.won_value), opened: Number(t.opened_value) }));
  const hasTrendData = revenueSeries.some((p) => p.won > 0 || p.opened > 0);
  const wonInWindow = trend.reduce((sum, point) => sum + Number(point.won_value), 0);

  /**
   * Month-over-month change from the real series.
   *
   * Every delta chip on this page used to be a string literal -- "+24 vs last week",
   * "+8 vs last week", "+22%" -- shown identically whether the number had gone up, down or
   * nowhere. A dashboard that reports growth on an empty workspace is worse than one that
   * reports nothing, so these return null when there is no prior month to compare against.
   */
  const changeBetweenLastTwoMonths = (pick: (point: TrendPoint) => number) => {
    if (trend.length < 2) return null;
    const current = pick(trend[trend.length - 1]);
    const previous = pick(trend[trend.length - 2]);
    if (previous === 0) return current === 0 ? null : { label: "New this month", positive: true };
    const pct = Math.round(((current - previous) / previous) * 100);
    if (pct === 0) return { label: "Flat vs last month", positive: true };
    return { label: `${pct > 0 ? "+" : ""}${pct}% vs last month`, positive: pct > 0 };
  };
  const wonDelta = changeBetweenLastTwoMonths((p) => Number(p.won_value));

  const stages = PIPELINE_STAGES.filter((stage) => dash?.stage_values?.[stage]).map((stage) => ({
    stage: labelOf(stage),
    value: Number(dash!.stage_values[stage]),
  }));

  const dashFailed = summary.error && !dash ? summary.error : null;
  const leadsFailed = leadsQuery.error && !leadsQuery.data ? leadsQuery.error : null;
  const retryDash = () => void summary.refetch();
  const retryLeads = () => void leadsQuery.refetch();

  return (
    <div className="space-y-4">
      {/* Above the KPI row on purpose: this is the only thing on the dashboard that asks the
          reader to do something today. It renders nothing when nothing is at risk. */}
      <DealsAtRisk />

      {dashFailed ? (
        <Card>
          <ErrorState error={dashFailed} what="the figures" onRetry={retryDash} className="py-8" />
        </Card>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Leads"
          loading={leadsQuery.isLoading}
          value={leadsFailed ? "—" : <CountUp value={leads.length} format={(n) => Math.round(n).toLocaleString()} />}
          delta={changeBetweenLastTwoMonths((p) => Number(p.opened_count))}
          hint="Every lead in the workspace"
        />
        <KpiCard
          label="Pipeline"
          loading={summary.isLoading}
          value={dash ? formatTotals(byCurrency) : "—"}
          hint={mixed ? "Kept apart by currency" : "Value of every visible lead"}
        />
        <KpiCard
          label="Conversion rate"
          loading={summary.isLoading}
          value={wins + losses > 0 ? `${Math.round((wins / (wins + losses)) * 1000) / 10}%` : "—"}
          hint={
            !dash
              ? undefined
              : wins + losses > 0
                ? `${wins} won · ${losses} lost in the last 30 days`
                : "Nothing has closed in the last 30 days"
          }
        />
        {/* This was called "Forecast margin". Forecast divided by pipeline is no margin: it is
            how likely the average amount in the pipeline is to be won. */}
        <KpiCard
          label="Average win chance"
          loading={summary.isLoading}
          value={
            dash && !mixed && dash.pipeline_total > 0
              ? `${Math.round((dash.weighted_forecast / dash.pipeline_total) * 100)}%`
              : "—"
          }
          hint={
            mixed
              ? "Not available across several currencies"
              : dash && dash.pipeline_total > 0
                ? `${formatMoney(dash.weighted_forecast, currency, { compact: true })} expected`
                : undefined
          }
        />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card className={cn("xl:col-span-2", enter)}>
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4 space-y-0 pb-2">
            <div>
              <CardTitle className="text-base font-semibold">Won revenue</CardTitle>
              {trendQuery.isLoading ? (
                <Skeleton className="mt-2 h-8 w-40" />
              ) : (
                <div className="mt-1 flex flex-wrap items-baseline gap-2">
                  {/* The real total of what closed in this window. This used to read
                      `pipeline_total / 100`, falling back to the literal 32209 on an empty
                      workspace -- a number with no basis in anything, in a currency the
                      workspace may not even use. */}
                  <span className="text-3xl font-semibold tabular-nums tracking-tight">
                    {trendQuery.data ? <CountUp value={wonInWindow} format={(n) => amount(Math.round(n))} /> : "—"}
                  </span>
                  {wonDelta ? (
                    <span className={cn("text-sm font-medium", wonDelta.positive ? "text-emerald-600" : "text-rose-600")}>
                      {wonDelta.label}
                    </span>
                  ) : null}
                </div>
              )}
              <CardDescription className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-0.5 w-4 rounded bg-[#2563eb]" aria-hidden /> Won
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-4 border-t-2 border-dashed border-slate-400" aria-hidden /> Opened
                </span>
                {mixed ? <span>Adds up amounts in different currencies</span> : null}
              </CardDescription>
            </div>
            <Segmented label="Range" value={months} segments={TREND_RANGES} onChange={setMonths} />
          </CardHeader>
          <CardContent
            className={cn("h-72 pt-2 transition-opacity duration-200", trendQuery.isPlaceholderData && "opacity-40")}
          >
            {trendQuery.isLoading ? (
              <ChartSkeleton />
            ) : trendQuery.error && !trendQuery.data ? (
              <ErrorState error={trendQuery.error} what="the history" onRetry={() => void trendQuery.refetch()} />
            ) : !hasTrendData ? (
              <EmptyState icon={LineChart} title="No history to chart">
                Nothing was opened or won in these months.
              </EmptyState>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={revenueSeries} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="revFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#2563eb" stopOpacity={0.22} />
                      <stop offset="100%" stopColor="#2563eb" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="hsl(var(--border))" vertical={false} />
                  <XAxis dataKey="m" tick={axisTick} axisLine={false} tickLine={false} />
                  <YAxis tick={axisTick} axisLine={false} tickLine={false} width={64} tickFormatter={(v) => amount(Number(v), true)} />
                  <Tooltip
                    formatter={(v: number, name) => [amount(Number(v)), name === "won" ? "Won" : "Opened"]}
                    contentStyle={tooltipStyle}
                    cursor={{ stroke: "hsl(var(--border))" }}
                  />
                  <Area type="monotone" dataKey="opened" stroke="#94a3b8" strokeWidth={2} fill="none" strokeDasharray="4 3" animationDuration={500} />
                  <Area type="monotone" dataKey="won" stroke="#2563eb" strokeWidth={2} fill="url(#revFill)" animationDuration={500} activeDot={{ r: 4, strokeWidth: 2, stroke: "hsl(var(--card))" }} />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <DashboardCalendarWidget />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Panel
          title="Leads"
          description="Where they stand and where they came from"
          action={<Segmented label="Leads by" value={leadView} segments={LEAD_VIEWS} onChange={setLeadView} />}
        >
          {leadsFailed ? (
            <ErrorState error={leadsFailed} what="the leads" onRetry={retryLeads} className="py-4" />
          ) : leadsQuery.isLoading ? (
            <BarsSkeleton rows={4} />
          ) : (
            <Shares
              key={leadView}
              total={leads.length}
              rows={leadView === "status" ? breakdown.groups : breakdown.sources}
              empty="No leads yet."
            />
          )}
        </Panel>

        {/* This was called "Retention mix". Nothing here measures who stayed. */}
        <Panel title="Company segments" description="Leads by the kind of company">
          {leadsFailed ? (
            <ErrorState error={leadsFailed} what="the leads" onRetry={retryLeads} className="py-4" />
          ) : leadsQuery.isLoading ? (
            <BarsSkeleton rows={3} />
          ) : (
            <Shares total={leads.length} rows={breakdown.segments} empty="No lead has a company with a segment yet." />
          )}
        </Panel>

        {/* A "Top locations" card used to sit here with India 42% / Singapore 18% /
            Australia 14% hardcoded and captioned "Illustrative regional split". There is no
            country or region column anywhere in the schema, so it could not be made real; a
            panel of invented percentages next to real ones teaches people to distrust both. */}
        <Panel title="Needs attention" description="Hot leads without contact in the last 3 days">
          {dashFailed ? (
            <ErrorState error={dashFailed} what="this" onRetry={retryDash} className="py-4" />
          ) : !dash ? (
            <BarsSkeleton rows={3} />
          ) : dash.hot_leads_needing_action.length === 0 ? (
            <EmptyState icon={CheckCheck} title="Nothing is going cold" className="py-4">
              Every hot lead has been touched recently.
            </EmptyState>
          ) : (
            <div className="space-y-2">
              {dash.hot_leads_needing_action.slice(0, 5).map((leadId, index) => {
                const name = breakdown.names.get(leadId) ?? "Lead";
                return (
                  <div key={leadId} className={enter} style={stagger(index)}>
                    <Link
                      href={`/leads/${leadId}`}
                      className={cn("group flex items-center gap-2.5 rounded-xl border border-border/70 px-2.5 py-2", liftOnHover)}
                    >
                      <Avatar name={name} square className="h-7 w-7 text-[10px]" />
                      <span className="min-w-0 flex-1 truncate text-sm font-medium">{name}</span>
                      <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                    </Link>
                  </div>
                );
              })}
              {dash.hot_leads_needing_action.length > 5 ? (
                <Link href="/leads" className="block pt-1 text-xs text-muted-foreground hover:text-foreground">
                  and {dash.hot_leads_needing_action.length - 5} more
                </Link>
              ) : null}
            </div>
          )}
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel
          title="Pipeline by stage"
          description={mixed ? "Adds up amounts in different currencies" : "Value of the leads in each stage"}
          className="h-64"
        >
          {dashFailed ? (
            <ErrorState error={dashFailed} what="the pipeline" onRetry={retryDash} />
          ) : !dash ? (
            <ChartSkeleton />
          ) : stages.length === 0 ? (
            <EmptyState icon={Wallet} title="No pipeline yet">
              Give a lead a value and it shows up here.
            </EmptyState>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stages} layout="vertical" margin={{ left: 0, right: 16 }} barCategoryGap={4}>
                <CartesianGrid stroke="hsl(var(--border))" horizontal={false} />
                <XAxis type="number" tick={axisTick} axisLine={false} tickLine={false} tickFormatter={(v) => amount(Number(v), true)} />
                <YAxis type="category" dataKey="stage" width={136} tick={axisTick} axisLine={false} tickLine={false} interval={0} />
                <Tooltip formatter={(v: number) => [amount(Number(v)), "Value"]} contentStyle={tooltipStyle} cursor={{ fill: "hsl(var(--muted))", opacity: 0.6 }} />
                <Bar dataKey="value" fill="#2563eb" radius={[0, 4, 4, 0]} maxBarSize={18} animationDuration={500} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </Panel>

        <Panel title="To do" description="Follow-ups and proposals">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Figure label="Follow-ups today" value={dash?.followups_today_count} href="/follow-ups" loading={summary.isLoading} />
            <Figure label="Overdue" value={dash?.overdue_tasks_count} href="/follow-ups" loading={summary.isLoading} alarming />
            <Figure label="Proposals pending" value={dash?.proposals_pending_response} href="/opportunities" loading={summary.isLoading} />
            <Figure label="Hot leads going cold" value={dash?.hot_leads_needing_action.length} href="/leads" loading={summary.isLoading} />
          </div>
        </Panel>
      </div>
    </div>
  );
}

function Panel({
  title,
  description,
  action,
  className,
  children,
}: {
  title: string;
  description: string;
  action?: ReactNode;
  /** For the content, such as the height a chart needs. */
  className?: string;
  children: ReactNode;
}) {
  return (
    <Card className={enter}>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0 pb-3">
        <div>
          <CardTitle className="text-base font-semibold">{title}</CardTitle>
          <CardDescription className="mt-0.5">{description}</CardDescription>
        </div>
        {action}
      </CardHeader>
      <CardContent className={className}>{children}</CardContent>
    </Card>
  );
}

/** Each row's share of the total, as a bar that grows to its length. */
function Shares({
  rows,
  total,
  empty,
}: {
  rows: { label: string; count: number; color?: string }[];
  total: number;
  empty: string;
}) {
  const [grown, setGrown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setGrown(true), 30);
    return () => clearTimeout(timer);
  }, []);
  if (!rows.some((row) => row.count > 0)) return <p className="py-4 text-sm text-muted-foreground">{empty}</p>;
  return (
    <div className="space-y-3">
      {rows.map((row) => {
        const share = total ? (row.count / total) * 100 : 0;
        return (
          <div key={row.label}>
            <div className="mb-1 flex items-center justify-between text-xs">
              <span className="font-medium">{row.label}</span>
              <span className="tabular-nums text-muted-foreground">
                {row.count} · {Math.round(share)}%
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-muted">
              <div
                className={cn("h-full rounded-full transition-[width] duration-700 ease-out", row.color ?? "bg-[#2563eb]")}
                style={{ width: grown ? `${share}%` : 0 }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Figure({
  label,
  value,
  href,
  loading,
  alarming,
}: {
  label: string;
  value: number | undefined;
  href: string;
  loading: boolean;
  alarming?: boolean;
}) {
  return (
    <Link href={href} className={cn("rounded-xl border border-border/70 p-4 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/35", liftOnHover)}>
      <p className={fieldLabel}>{label}</p>
      {loading ? (
        <Skeleton className="mt-2 h-7 w-10" />
      ) : (
        <p className={cn("mt-1 text-2xl font-semibold tabular-nums", alarming && value ? "text-rose-600" : "text-foreground")}>
          {value === undefined ? "—" : <CountUp value={value} format={(n) => String(Math.round(n))} />}
        </p>
      )}
    </Link>
  );
}

function BarsSkeleton({ rows }: { rows: number }) {
  return (
    <div className="space-y-4" aria-busy aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="space-y-2">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-2 w-full rounded-full" />
        </div>
      ))}
    </div>
  );
}

function ChartSkeleton() {
  return (
    <div className="flex h-full items-end gap-3 pb-6" aria-busy aria-label="Loading">
      {[45, 62, 38, 74, 55, 88, 66, 80].map((height, i) => (
        <Skeleton key={i} className="flex-1 rounded-t-lg" style={{ height: `${height}%` }} />
      ))}
    </div>
  );
}
