"use client";

import type { LeadStage } from "@dracara/types";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Skeleton, cn, enter } from "@dracara/ui";
import { AlertTriangle, BarChart3 } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { KpiCard } from "@/components/shared/kpi-card";
import { EmptyState, ErrorState } from "@/components/shared/states";
import { CLOSED_DAYS, decidedLately, isOpen, valueOf } from "@/lib/figures";
import { count } from "@/lib/format";
import { addTo, formatTotals, mainCurrency, type CurrencyTotals } from "@/lib/money";
import { PIPELINE_STAGES } from "@/lib/pipeline-stages";
import { useAllOpportunities } from "@/lib/queries";
import { labelOf } from "@/lib/stages";

/** The order deals actually move through, so the funnel reads top to bottom. */
const FUNNEL: LeadStage[] = [
  "prospect",
  "contacting",
  "discovery_scheduled",
  "requirements_gathering",
  "solution_design",
  "proposal_sent",
  "negotiation",
  "won",
];

export default function ReportsPage() {
  const pursuits = useAllOpportunities();

  const { stages, sources, open } = useMemo(() => {
    const byStage = new Map<string, { count: number; totals: CurrencyTotals }>();
    const bySource = new Map<string, number>();
    for (const opp of pursuits.data ?? []) {
      const entry = byStage.get(opp.stage) ?? { count: 0, totals: {} };
      entry.count += 1;
      addTo(entry.totals, Number(opp.quoted_value), opp.currency);
      byStage.set(opp.stage, entry);
      // Read through the embedded lead: source is a property of the lead, not the deal.
      const source = opp.leads?.lead_source ?? "unknown";
      bySource.set(source, (bySource.get(source) ?? 0) + 1);
    }
    return {
      stages: byStage,
      sources: [...bySource].map(([source, n]) => ({ source, label: labelOf(source), count: n })).sort((a, b) => b.count - a.count),
      open: (pursuits.data ?? []).filter(isOpen),
    };
  }, [pursuits.data]);

  const funnel = FUNNEL.map((stage) => ({ stage, count: stages.get(stage)?.count ?? 0 }));
  const widest = Math.max(...funnel.map((row) => row.count), 1);

  const { wins, losses } = useMemo(() => decidedLately(pursuits.data ?? []), [pursuits.data]);
  const unanswered = pursuits.data?.filter((one) => one.awaiting_answer).length;
  const decided = wins + losses;
  // What is won or lost is no longer in the pipeline. The figure used to include it.
  const pipeline = valueOf(open);
  const mixed = Object.keys(pipeline).length > 1;

  const pursuitsFailed = pursuits.error && !pursuits.data ? pursuits.error : null;

  /** The states that the three cards below share. */
  const whenReady = (rows: number, content: ReactNode) =>
    pursuitsFailed ? (
      <ErrorState error={pursuitsFailed} what="this report" onRetry={() => void pursuits.refetch()} className="py-6" />
    ) : pursuits.isLoading ? (
      <div className="space-y-3" aria-busy aria-label="Loading">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="flex items-center gap-3">
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-6 flex-1 rounded-lg" />
          </div>
        ))}
      </div>
    ) : !pursuits.data?.length ? (
      <EmptyState icon={BarChart3} title="Nothing to report yet" className="py-6">
        This fills itself as opportunities come in.
      </EmptyState>
    ) : (
      content
    );

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Pipeline shape, conversion and where the work comes from.</p>

      {mixed ? (
        <div className={cn("flex gap-2 rounded-xl border border-amber-300/60 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200", enter)}>
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <p>Your pipeline is in more than one currency. Amounts are kept apart, never added together.</p>
        </div>
      ) : null}

      {pursuitsFailed ? null : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <KpiCard
            label="Pipeline"
            loading={pursuits.isLoading}
            value={pursuits.data ? formatTotals(pipeline) : "—"}
            hint={pursuits.data ? count(open.length, "open opportunity") : undefined}
          />
          <KpiCard
            label="Weighted forecast"
            loading={pursuits.isLoading}
            value={pursuits.data ? formatTotals(valueOf(open, true)) : "—"}
            hint="Pipeline × probability"
          />
          <KpiCard
            label={`Win rate, ${CLOSED_DAYS} days`}
            loading={pursuits.isLoading}
            value={decided ? `${Math.round((wins / decided) * 100)}%` : "—"}
            hint={decided ? `${wins} won · ${losses} lost` : "Nothing closed yet"}
          />
          <KpiCard
            label="Awaiting response"
            loading={pursuits.isLoading}
            value={String(unanswered ?? "—")}
            hint="Opportunities with a proposal and no answer"
          />
        </div>
      )}

      <Report
        title="Opportunities by stage"
        // It said that a stage much wider than the next is where deals stall, and showed the
        // difference as a loss. These are the deals in each stage today, not how many got through.
        description="How many stand at each stage today. Many in one place is worth a look."
      >
        {whenReady(
          8,
          <div className="space-y-1.5">
            {funnel.map((row) => (
              <Bar key={row.stage} label={labelOf(row.stage)} share={row.count / widest} value={String(row.count)} won={row.stage === "won"} to={`/opportunities?stage=${row.stage}`} />
            ))}
          </div>
        )}
      </Report>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Report title="Where deals come from" description="Opportunities by the source of the lead behind them.">
          {whenReady(
            5,
            <div className="space-y-1.5">
              {sources.map((row) => (
                <Bar key={row.label} label={row.label} share={row.count / sources[0].count} value={String(row.count)} to={`/opportunities?source=${row.source}`} />
              ))}
            </div>
          )}
        </Report>

        <Report title="Value by stage" description="What is quoted at each point in the pipeline.">
          {whenReady(
            6,
            (() => {
              const rows = PIPELINE_STAGES.map((stage) => ({ stage, totals: stages.get(stage)?.totals ?? {} })).filter(
                (row) => Object.keys(row.totals).length > 0
              );
              const all: CurrencyTotals = {};
              for (const row of rows) for (const [code, amount] of Object.entries(row.totals)) addTo(all, amount, code);
              const main = mainCurrency(all);
              const most = Math.max(...rows.map((row) => row.totals[main] ?? 0), 1);
              return rows.length ? (
                <div className="space-y-1.5">
                  {rows.map((row) => (
                    <Bar
                      key={row.stage}
                      label={labelOf(row.stage)}
                      share={(row.totals[main] ?? 0) / most}
                      value={formatTotals(row.totals)}
                      won={row.stage === "won" || row.stage === "delivery_transition"}
                      to={`/opportunities?stage=${row.stage}`}
                    />
                  ))}
                </div>
              ) : (
                <EmptyState title="No value recorded yet" className="py-6" />
              );
            })()
          )}
        </Report>
      </div>
    </div>
  );
}

function Report({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <Card className={enter}>
      <CardHeader className="pb-4">
        <CardTitle className="text-base font-semibold">{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

/** One bar, with its name before and its value after it. It grows to its length and opens its list. */
function Bar({ label, share, value, won, to }: { label: string; share: number; value: string; won?: boolean; to: string }) {
  const [grown, setGrown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setGrown(true), 30);
    return () => clearTimeout(timer);
  }, []);
  return (
    <Link href={to} className="group flex items-center gap-3 rounded-lg px-1 py-0.5 transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40">
      <span className="w-28 shrink-0 truncate text-xs text-muted-foreground transition-colors group-hover:text-foreground sm:w-44">
        {label}
      </span>
      <div className="h-5 flex-1">
        <div
          className={cn("h-full rounded-r-md transition-[width] duration-700 ease-out", won ? "bg-emerald-500" : "bg-[#2563eb]")}
          style={{ width: grown ? `${share > 0 ? Math.max(share * 100, 1) : 0}%` : 0 }}
        />
      </div>
      <span className="w-20 shrink-0 text-right text-xs font-medium tabular-nums">{value}</span>
    </Link>
  );
}
