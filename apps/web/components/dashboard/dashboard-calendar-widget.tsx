"use client";

import type { MeetingRow } from "@dracara/types";
import { Button, Card, Skeleton, cn, enter, stagger } from "@dracara/ui";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { addDays, addMinutes, format, isSameDay, isToday, parseISO, startOfWeek } from "date-fns";
import { CalendarCheck, ChevronLeft, ChevronRight, Video } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { EmptyState, ErrorState } from "@/components/shared/states";
import { apiListAll } from "@/lib/api";

/**
 * One week of meetings.
 *
 * It asks for the week it shows. Before, the dashboard read the twelve oldest meetings of the
 * workspace straight from the database, so after the twelfth no new one ever appeared here.
 * Made-up attendees ("+7") and an "On Slack" button that did nothing are gone as well: the API
 * knows of neither.
 */
export function DashboardCalendarWidget() {
  const [selected, setSelected] = useState(() => new Date());
  const weekStart = useMemo(() => startOfWeek(selected, { weekStartsOn: 0 }), [selected]);
  const from = weekStart.toISOString();
  const to = addDays(weekStart, 7).toISOString();

  const { data, isLoading, isPlaceholderData, error, refetch } = useQuery({
    queryKey: ["meetings", "week", from],
    queryFn: () => apiListAll<MeetingRow>(`/meetings?scheduled_from=${from}&scheduled_to=${to}`),
    placeholderData: keepPreviousData,
  });

  const meetings = useMemo(
    () =>
      (data ?? [])
        .filter((m) => m.status !== "cancelled")
        .map((m) => ({ ...m, start: parseISO(m.scheduled_at) }))
        .sort((a, b) => a.start.getTime() - b.start.getTime()),
    [data]
  );
  const today = meetings.filter((m) => isSameDay(m.start, selected));
  const waiting = isLoading || isPlaceholderData;

  return (
    <Card className="flex min-h-[380px] flex-col">
      <div className="flex items-center justify-between gap-2 px-4 pt-4">
        <h2 className="text-base font-semibold tracking-tight">{format(selected, "MMMM yyyy")}</h2>
        <div className="flex items-center">
          {isToday(selected) ? null : (
            <Button variant="ghost" size="sm" className="h-7 animate-in fade-in" onClick={() => setSelected(new Date())}>
              Today
            </Button>
          )}
          <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Previous week" onClick={() => setSelected(addDays(selected, -7))}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Next week" onClick={() => setSelected(addDays(selected, 7))}>
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <div className="relative mx-3 mt-3 grid grid-cols-7">
        <span
          aria-hidden
          className="absolute inset-y-0 left-0 w-[14.2857%] px-0.5 transition-transform duration-300 ease-glide"
          style={{ transform: `translateX(${selected.getDay() * 100}%)` }}
        >
          <span className="block h-full rounded-xl bg-accent" />
        </span>
        {Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)).map((day) => {
          const chosen = isSameDay(day, selected);
          const busy = !isPlaceholderData && meetings.some((m) => isSameDay(m.start, day));
          return (
            <button
              key={day.toISOString()}
              type="button"
              aria-pressed={chosen}
              aria-label={`${format(day, "EEEE, d MMMM")}${busy ? ", has meetings" : ""}`}
              onClick={() => setSelected(day)}
              className="relative flex flex-col items-center gap-0.5 rounded-xl py-1.5 transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              <span className="text-[11px] text-muted-foreground">{format(day, "EEEEE")}</span>
              <span
                className={cn(
                  "text-sm font-semibold tabular-nums transition-colors",
                  chosen ? "text-accent-foreground" : isToday(day) ? "text-primary" : "text-foreground"
                )}
              >
                {format(day, "d")}
              </span>
              <span className={cn("h-1 w-1 rounded-full bg-primary transition-opacity", !busy && "opacity-0")} aria-hidden />
            </button>
          );
        })}
      </div>

      <div className="flex-1 space-y-2 overflow-y-auto p-4" aria-busy={waiting || undefined}>
        {error && !data ? (
          <ErrorState error={error} what="your meetings" onRetry={() => void refetch()} className="py-6" />
        ) : waiting ? (
          [0, 1].map((i) => (
            <div key={i} className="flex gap-3">
              <Skeleton className="mt-1 h-4 w-12" />
              <Skeleton className="h-14 flex-1 rounded-xl" />
            </div>
          ))
        ) : today.length === 0 ? (
          <EmptyState icon={CalendarCheck} title={isToday(selected) ? "Nothing scheduled today" : "Nothing scheduled this day"} className="py-8" />
        ) : (
          today.map((m, index) => (
            <div key={m.id} className={cn("flex gap-3", enter)} style={stagger(index)}>
              <span className="w-12 shrink-0 pt-2.5 text-right text-xs tabular-nums text-muted-foreground">{format(m.start, "HH:mm")}</span>
              <div className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-xl border border-border/70 px-3 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{m.title}</p>
                  <p className="text-xs text-muted-foreground">
                    until {format(addMinutes(m.start, m.duration_minutes ?? 30), "HH:mm")}
                  </p>
                </div>
                {m.google_meet_link ? (
                  <Button asChild variant="outline" size="sm" className="h-7 gap-1.5 px-2.5">
                    <a href={m.google_meet_link} target="_blank" rel="noopener noreferrer">
                      <Video className="h-3.5 w-3.5" /> Join
                    </a>
                  </Button>
                ) : null}
              </div>
            </div>
          ))
        )}
      </div>
      <Link href="/calendar" className="border-t border-border/60 px-4 py-2.5 text-center text-xs font-medium text-muted-foreground transition-colors hover:text-foreground">
        Open the calendar
      </Link>
    </Card>
  );
}
