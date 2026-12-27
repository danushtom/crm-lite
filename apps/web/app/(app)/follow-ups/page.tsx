"use client";

import type { TaskRow } from "@dracara/types";
import {
  Badge,
  Button,
  Card,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Skeleton,
  cn,
  enter,
  stagger,
} from "@dracara/ui";
import { useQueryClient } from "@tanstack/react-query";
import { addDays, format, parseISO } from "date-fns";
import { Check, CheckCheck, ChevronDown, Clock, Pencil } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Pop } from "@/components/shared/count";
import { FilterChips } from "@/components/shared/filter-chips";
import { PageSection } from "@/components/shared/page-section";
import { EmptyState, ErrorState } from "@/components/shared/states";
import { TaskDrawer } from "@/components/tasks/task-drawer";
import { apiFetch } from "@/lib/api";
import { humanizeEnum } from "@/lib/forms";
import { changeNow, settleQuietly } from "@/lib/optimistic";
import { FOLLOW_UPS, useFollowUps, type FollowUpQueues } from "@/lib/queries";
import { snoozeUntil } from "@/lib/snooze";
import { useApiMutation } from "@/lib/use-api-mutation";
import { writeParams } from "@/lib/use-url-state";

type QueueName = keyof FollowUpQueues;

const QUEUE = [...FOLLOW_UPS];
const CHANGE = ["follow-up"];

/** Renders an instant in the viewer's local zone, which is what the API intends. */
function safeDate(value: string | null | undefined): string {
  if (!value) return "—";
  try {
    return format(parseISO(value), "MMM d, yyyy · HH:mm");
  } catch {
    return value;
  }
}

/** How long each one-click snooze pushes a task out. */
const SNOOZE_OPTIONS = [
  { days: 1, label: "Tomorrow" },
  { days: 3, label: "In 3 days" },
  { days: 7, label: "Next week" },
];

const SECTIONS: { key: QueueName; title: string; description: string; tone?: string; empty: string }[] = [
  {
    key: "overdue",
    title: "Overdue",
    description: "Past their due date and still open. Work these first.",
    tone: "bg-destructive/10 text-destructive",
    empty: "Nothing is overdue",
  },
  { key: "today", title: "Today", description: "Due before the end of your day.", empty: "Nothing left for today" },
  { key: "upcoming", title: "Upcoming", description: "Due within the next 14 days.", empty: "Nothing in the next 14 days" },
];

const without = (queues: FollowUpQueues, id: string): FollowUpQueues => ({
  overdue: queues.overdue.filter((t) => t.id !== id),
  today: queues.today.filter((t) => t.id !== id),
  upcoming: queues.upcoming.filter((t) => t.id !== id),
});

export default function FollowUpsPage() {
  const qc = useQueryClient();

  const { data: all, error, refetch } = useFollowUps();

  // The dashboard leads to one queue (`?show=overdue`) or to one day of it (`?day=2026-12-30`).
  const params = useSearchParams();
  const only = SECTIONS.find((section) => section.key === params.get("show"));
  const day = /^\d{4}-\d{2}-\d{2}$/.test(params.get("day") ?? "") ? params.get("day") : null;
  const ofDay = (tasks: TaskRow[]) => (day ? tasks.filter((t) => format(parseISO(t.due_at), "yyyy-MM-dd") === day) : tasks);
  const data = all && { overdue: ofDay(all.overdue), today: ofDay(all.today), upcoming: ofDay(all.upcoming) };
  const sections = SECTIONS.filter((section) => (!only || section === only) && (!day || !data || data[section.key].length > 0));
  const chips = [
    ...(only ? [{ key: "show", label: only.title, clear: () => writeParams({ show: null }, "push") }] : []),
    ...(day ? [{ key: "day", label: `Due ${format(parseISO(day), "EEEE, d MMMM")}`, clear: () => writeParams({ day: null }, "push") }] : []),
  ];

  const refresh = () => settleQuietly(qc, CHANGE, [QUEUE, ["dashboard"], ["tasks"]]);

  const patch = (task: Pick<TaskRow, "id" | "version">, body: object) =>
    apiFetch<TaskRow>(`/tasks/${task.id}`, {
      method: "PATCH",
      // Send the version we rendered: two people working the same queue would otherwise
      // silently overwrite each other's outcome.
      headers: { "If-Match": `"${task.version}"` },
      body: JSON.stringify(body),
    });

  const reopen = useApiMutation({
    errorTitle: "Could not reopen the task",
    mutationKey: CHANGE,
    mutationFn: (task: TaskRow) => patch(task, { status: "pending" }),
    onSettled: refresh,
  });

  const complete = useApiMutation({
    errorTitle: "Could not complete the task",
    mutationKey: CHANGE,
    mutationFn: (task: TaskRow) => patch(task, { status: "completed" }),
    onMutate: (task) => changeNow<FollowUpQueues>(qc, QUEUE, (queues) => without(queues, task.id)),
    onSuccess: (saved, task) =>
      void toast.success("Task completed", {
        description: task.title,
        action: { label: "Undo", onClick: () => reopen.mutate(saved) },
      }),
    onSettled: refresh,
  });

  const snooze = useApiMutation({
    errorTitle: "Could not snooze the task",
    mutationKey: CHANGE,
    mutationFn: ({ task, until }: { task: TaskRow; until: Date }) =>
      patch(task, { status: "snoozed", snoozed_to: until.toISOString(), due_at: until.toISOString() }),
    onMutate: ({ task, until }) =>
      changeNow<FollowUpQueues>(qc, QUEUE, (queues) => {
        const rest = without(queues, task.id);
        const moved: TaskRow = { ...task, status: "snoozed", due_at: until.toISOString() };
        return { ...rest, upcoming: [...rest.upcoming, moved].sort((a, b) => (a.due_at ?? "").localeCompare(b.due_at ?? "")) };
      }),
    onSuccess: (_saved, { until }) => void toast.success(`Snoozed until ${format(until, "EEEE, d MMMM, HH:mm")}`),
    onSettled: refresh,
  });

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">
        The tasks you own, sorted by when they are due in your own time zone.
      </p>
      <FilterChips chips={chips} onClear={() => writeParams({ show: null, day: null }, "push")} />

      {error && !data ? (
        <Card>
          <ErrorState error={error} what="your follow-ups" onRetry={() => void refetch()} />
        </Card>
      ) : sections.length === 0 ? (
        <Card>
          <EmptyState icon={CheckCheck} title="Nothing is due on this day" />
        </Card>
      ) : (
        sections.map(({ key, title, description, tone, empty }) => (
          <PageSection
            key={key}
            title={title}
            description={description}
            action={
              data ? (
                <Badge variant="secondary" className={cn("h-6 px-2.5 text-xs font-semibold", data[key].length ? tone : undefined)}>
                  <Pop value={data[key].length} />
                </Badge>
              ) : null
            }
          >
            {!data ? (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3" aria-busy aria-label="Loading">
                {[0, 1].map((i) => (
                  <Card key={i} className="space-y-3 p-4">
                    <Skeleton className="h-4 w-3/5" />
                    <Skeleton className="h-3 w-4/5" />
                    <div className="flex justify-between">
                      <Skeleton className="h-3 w-28" />
                      <Skeleton className="h-6 w-36 rounded-full" />
                    </div>
                  </Card>
                ))}
              </div>
            ) : data[key].length === 0 ? (
              <Card>
                <EmptyState icon={CheckCheck} title={empty} className="py-6" />
              </Card>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
                {data[key].map((task, index) => (
                  <TaskCard
                    key={task.id}
                    task={task}
                    index={index}
                    onComplete={() => complete.mutate(task)}
                    onSnooze={(days) => snooze.mutate({ task, until: snoozeUntil(task.due_at, days) })}
                  />
                ))}
              </div>
            )}
          </PageSection>
        ))
      )}
    </div>
  );
}

/** Long enough to see where the card went, short enough not to wait for it. */
const LEAVING = 180;

function TaskCard({
  task,
  index,
  onComplete,
  onSnooze,
}: {
  task: TaskRow;
  index: number;
  onComplete: () => void;
  onSnooze: (days: number) => void;
}) {
  const [leaving, setLeaving] = useState<"done" | "later" | null>(null);

  const leave = (how: "done" | "later", then: () => void) => {
    if (leaving) return;
    setLeaving(how);
    setTimeout(() => {
      then();
      // Only matters when the card stays, as when it is snoozed within its own queue.
      setLeaving(null);
    }, LEAVING);
  };

  return (
    <div className={enter} style={stagger(index)}>
      <Card
        className={cn(
          "flex h-full flex-col gap-2.5 p-4 transition-[opacity,transform,border-color,box-shadow] duration-200 ease-out hover:border-primary/30 hover:shadow-md",
          leaving === "done" && "scale-95 opacity-0",
          leaving === "later" && "translate-y-3 opacity-0"
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <p className="text-sm font-semibold leading-snug">{task.title || "Task"}</p>
          {/* Every task here is open; only one that was put off says something new. */}
          {task.status === "pending" ? null : (
            <Badge variant="outline" className="shrink-0 text-[10px]">
              {humanizeEnum(task.status)}
            </Badge>
          )}
        </div>
        {task.notes ? <p className="line-clamp-2 text-xs text-muted-foreground">{task.notes}</p> : null}

        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-1">
          <p className="text-xs text-muted-foreground">
            Due {safeDate(task.due_at)}
            {/* The queues never linked anywhere, so a task told you what to do but not
                who it was about. */}
            {task.lead_id ? (
              <>
                {" · "}
                <Link href={`/leads/${task.lead_id}`} className="font-medium text-[#0B7FB3] hover:underline">
                  Open lead
                </Link>
              </>
            ) : null}
          </p>

          <div className="flex shrink-0 items-center gap-1">
            <TaskDrawer
              task={task}
              trigger={
                <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Edit ${task.title}`}>
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
              }
            />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="ghost" className="gap-1">
                  <Clock className="h-3.5 w-3.5" />
                  Snooze
                  <ChevronDown className="h-3 w-3" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {SNOOZE_OPTIONS.map((option) => (
                  <DropdownMenuItem key={option.days} onSelect={() => leave("later", () => onSnooze(option.days))}>
                    {option.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              size="sm"
              variant="outline"
              className={cn("gap-1.5", leaving === "done" && "border-emerald-500 bg-emerald-500 text-white")}
              onClick={() => leave("done", onComplete)}
            >
              <Check className="h-3.5 w-3.5" />
              Complete
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
