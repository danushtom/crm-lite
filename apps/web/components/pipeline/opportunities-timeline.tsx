"use client";

import { Badge, Skeleton, cn, enter, liftOnHover, stagger } from "@dracara/ui";
import { format, isToday, isYesterday, parseISO } from "date-fns";
import Link from "next/link";
import { useMemo, type ReactNode } from "react";
import { Avatar } from "@/components/shared/avatar";
import { formatMoney } from "@/lib/money";
import type { OpportunityWithLead } from "@/lib/queries";
import { stageBadge, labelOf } from "@/lib/stages";
import { useShown } from "@/lib/use-shown";

function dayName(iso: string): string {
  const day = parseISO(iso);
  if (Number.isNaN(day.getTime())) return "Unknown day";
  if (isToday(day)) return "Today";
  if (isYesterday(day)) return "Yesterday";
  return format(day, "EEEE, d MMMM yyyy");
}

/** What changed last, day by day. More comes in while scrolling down. */
export function OpportunitiesTimeline({
  opportunities,
  isLoading,
  empty,
}: {
  opportunities: OpportunityWithLead[];
  isLoading: boolean;
  empty: ReactNode;
}) {
  const sorted = useMemo(
    () => [...opportunities].sort((a, b) => b.updated_at.localeCompare(a.updated_at)),
    [opportunities]
  );
  const [shown, end] = useShown(sorted);

  if (isLoading) {
    return (
      <div className="space-y-2" aria-busy aria-label="Loading">
        <Skeleton className="mb-3 h-4 w-32" />
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="flex items-center gap-3 rounded-xl border border-border/70 bg-card p-3">
            <Skeleton className="h-9 w-9 rounded-lg" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-1/3" />
              <Skeleton className="h-3 w-1/4" />
            </div>
            <Skeleton className="h-5 w-24 rounded-full" />
          </div>
        ))}
      </div>
    );
  }
  if (sorted.length === 0) return <div className="rounded-xl border border-border/70 bg-card">{empty}</div>;

  const days: { name: string; rows: { opp: OpportunityWithLead; index: number }[] }[] = [];
  shown.forEach((opp, index) => {
    const name = dayName(opp.updated_at);
    if (days.at(-1)?.name !== name) days.push({ name, rows: [] });
    days.at(-1)!.rows.push({ opp, index });
  });

  return (
    <div className="space-y-6">
      {days.map((day) => (
        <section key={day.name} aria-label={day.name}>
          <h2 className="mb-2 text-sm font-semibold text-foreground">{day.name}</h2>
          <ol className="relative space-y-2 border-l border-border pl-5">
            {day.rows.map(({ opp, index }) => {
              const company = opp.leads?.companies?.name ?? "Unknown company";
              return (
                <li key={opp.id} className={cn("relative", enter)} style={stagger(index)}>
                  <span
                    aria-hidden
                    className="absolute -left-[25px] top-1/2 h-2 w-2 -translate-y-1/2 rounded-full bg-primary ring-4 ring-[hsl(var(--canvas))]"
                  />
                  <Link
                    href={`/opportunities/${opp.id}`}
                    className={cn(
                      "flex flex-wrap items-center gap-3 rounded-xl border border-border/70 bg-card p-3 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/35",
                      liftOnHover
                    )}
                  >
                    <Avatar name={company} src={opp.leads?.companies?.logo_url} square className="h-9 w-9" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-foreground">
                        {opp.title || labelOf(opp.leads?.project_type ?? "opportunity")}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">{company}</span>
                    </span>
                    <span className="text-sm font-semibold tabular-nums">{formatMoney(opp.quoted_value, opp.currency)}</span>
                    <Badge className={`font-medium ${stageBadge(opp.stage)}`}>{labelOf(opp.stage)}</Badge>
                    <span className="w-16 text-right text-xs tabular-nums text-muted-foreground">
                      {format(parseISO(opp.updated_at), "h:mm a")}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ol>
        </section>
      ))}
      {end}
    </div>
  );
}
