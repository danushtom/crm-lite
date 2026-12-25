"use client";

import { parseISO } from "date-fns";
import { useMemo } from "react";
import { MeetingDrawer } from "@/components/meetings/meeting-drawer";
import { LeadTasks } from "@/components/leads/lead-tasks";
import { MonthCalendar, type CalendarItem } from "@/components/shared/month-calendar";
import { useLeadMeetings, useLeadTasks } from "@/lib/records";

/** The meetings and tasks of a lead, as a month and as a list. */
export function LeadSchedule({ leadId }: { leadId: string | undefined }) {
  const meetings = useLeadMeetings(leadId);
  const tasks = useLeadTasks(leadId);

  const items = useMemo<CalendarItem[]>(
    () => [
      ...(meetings.data ?? []).map((m) => ({
        id: m.id,
        at: parseISO(m.scheduled_at),
        title: m.title,
        kind: "meeting" as const,
        done: m.status === "completed" || m.status === "cancelled",
      })),
      ...(tasks.data ?? []).map((t) => ({
        id: t.id,
        at: parseISO(t.due_at),
        title: t.title,
        kind: "task" as const,
        done: t.status === "completed" || t.status === "cancelled",
      })),
    ],
    [meetings.data, tasks.data]
  );
  const failed = [meetings, tasks].find((q) => q.error && !q.data);

  return (
    <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <MonthCalendar
        items={items}
        loading={!leadId || meetings.isLoading || tasks.isLoading}
        error={failed?.error}
        onRetry={() => void failed?.refetch()}
        action={leadId ? <MeetingDrawer leadId={leadId} /> : null}
      />
      {leadId ? <LeadTasks leadId={leadId} /> : null}
    </div>
  );
}
