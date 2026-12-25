"use client";

import type { MeetingRow } from "@dracara/types";
import { Badge, Button, Card, CardContent, Skeleton, cn, enter, stagger } from "@dracara/ui";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { addDays, endOfMonth, endOfWeek, format, isSameDay, parseISO, startOfMonth, startOfWeek } from "date-fns";
import { CalendarCheck, CalendarClock, Pencil, Video } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { MeetingDrawer } from "@/components/meetings/meeting-drawer";
import { MonthCalendar, type CalendarItem } from "@/components/shared/month-calendar";
import { EmptyState } from "@/components/shared/states";
import { apiListAll } from "@/lib/api";
import { count } from "@/lib/format";
import { labelOf } from "@/lib/stages";

const STATUS_TONE: Record<string, string> = {
  scheduled: "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300",
  completed: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300",
  cancelled: "bg-muted text-muted-foreground",
  rescheduled: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-200",
};

export default function CalendarPage() {
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const [selected, setSelected] = useState(() => new Date());

  // The weeks that the month shows. Loading every meeting there ever was took longer with
  // every month, and stopped at 4000.
  const from = startOfWeek(month).toISOString();
  const to = addDays(endOfWeek(endOfMonth(month)), 1).toISOString();
  const { data, isLoading, isPlaceholderData, error, refetch } = useQuery({
    queryKey: ["meetings", "month", from],
    queryFn: () => apiListAll<MeetingRow>(`/meetings?scheduled_from=${from}&scheduled_to=${to}`),
    placeholderData: keepPreviousData,
  });
  const loading = isLoading || isPlaceholderData;

  const meetings = useMemo(
    () => (data ?? []).map((m) => ({ ...m, at: parseISO(m.scheduled_at) })).filter((m) => !Number.isNaN(m.at.getTime())),
    [data]
  );
  const items = useMemo<CalendarItem[]>(
    () =>
      meetings.map((m) => ({
        id: m.id,
        at: m.at,
        title: m.title,
        kind: "meeting",
        done: m.status === "completed" || m.status === "cancelled",
      })),
    [meetings]
  );
  const today = meetings.filter((m) => isSameDay(m.at, selected)).sort((a, b) => a.at.getTime() - b.at.getTime());

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Every meeting across your deals. Connect Google Calendar in{" "}
        <Link href="/settings" className="underline underline-offset-4 hover:text-foreground">
          settings
        </Link>{" "}
        to see your other events here too.
      </p>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <MonthCalendar
          items={items}
          loading={loading}
          error={data ? null : error}
          onRetry={() => void refetch()}
          selected={selected}
          onSelect={(day) => {
            setSelected(day);
          }}
          onMonthChange={setMonth}
        />

        <Card>
          <CardContent className="space-y-3 p-4">
            <div key={format(selected, "yyyy-MM-dd")} className="animate-in fade-in duration-200">
              <h2 className="text-sm font-semibold">{format(selected, "EEEE, d MMMM")}</h2>
              {loading ? (
                <Skeleton className="mt-1.5 h-3 w-20" />
              ) : today.length ? (
                <p className="text-xs text-muted-foreground">{count(today.length, "meeting")}</p>
              ) : null}
            </div>

            {loading ? (
              <Skeleton className="h-24 w-full rounded-xl" />
            ) : today.length === 0 ? (
              <EmptyState icon={CalendarCheck} title="Nothing scheduled" className="py-6" />
            ) : (
              today.map((m, index) => (
                <div key={m.id} className={cn("rounded-xl border border-border/70 p-3", enter)} style={stagger(index)}>
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-medium leading-tight">{m.title}</p>
                    <Badge className={cn("shrink-0 text-[10px]", STATUS_TONE[m.status])}>{labelOf(m.status)}</Badge>
                  </div>
                  <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                    <CalendarClock className="h-3.5 w-3.5" aria-hidden />
                    {format(m.at, "HH:mm")} · {m.duration_minutes} min
                  </p>
                  <div className="mt-2.5 flex items-center gap-1.5">
                    {m.google_meet_link ? (
                      <Button variant="outline" size="sm" className="h-7" asChild>
                        <a href={m.google_meet_link} target="_blank" rel="noopener noreferrer">
                          <Video className="h-3.5 w-3.5" />
                          Join
                        </a>
                      </Button>
                    ) : null}
                    {m.lead_id ? (
                      <>
                        <Button variant="ghost" size="sm" className="h-7" asChild>
                          <Link href={`/leads/${m.lead_id}/reminders`}>Open lead</Link>
                        </Button>
                        {/* Reschedule or record the outcome without leaving the calendar --
                            previously the only way in was the lead's reminders sub-route. */}
                        <MeetingDrawer
                          leadId={m.lead_id}
                          meeting={m}
                          trigger={
                            <Button variant="ghost" size="icon" className="ml-auto h-7 w-7" aria-label={`Edit ${m.title}`}>
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                          }
                        />
                      </>
                    ) : (
                      <span className="text-xs text-muted-foreground">From your calendar, not linked to a lead</span>
                    )}
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
