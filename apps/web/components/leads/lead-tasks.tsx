"use client";

import type { TaskRow } from "@dracara/types";
import { Button, Input, Skeleton, cn, enter, stagger } from "@dracara/ui";
import { useQueryClient } from "@tanstack/react-query";
import { format, isPast, parseISO } from "date-fns";
import { Check, ListChecks, Plus } from "lucide-react";
import { useState } from "react";
import { Section } from "@/components/shared/record";
import { EmptyState, ErrorState } from "@/components/shared/states";
import { apiFetch } from "@/lib/api";
import { changeNow, settleQuietly } from "@/lib/optimistic";
import { useLeadTasks } from "@/lib/records";
import { useApiMutation } from "@/lib/use-api-mutation";

const CHANGE = ["lead-task"];

export function LeadTasks({ leadId }: { leadId: string }) {
  const qc = useQueryClient();
  const { data, isLoading, error, refetch } = useLeadTasks(leadId);
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const key = ["tasks", leadId];
  const refresh = () => settleQuietly(qc, CHANGE, [key, ["dashboard-followups"], ["dashboard"]]);

  const create = useApiMutation({
    errorTitle: "Could not add the task",
    mutationKey: CHANGE,
    mutationFn: (task: { title: string; due_at: string }) =>
      apiFetch(`/leads/${leadId}/tasks`, { method: "POST", body: JSON.stringify(task) }),
    onMutate: async (task) => {
      const typed = { title, due };
      setTitle("");
      setDue("");
      const undo = await changeNow<TaskRow[]>(qc, key, (rows) => [
        ...rows,
        { ...task, id: `new-${Date.now()}`, lead_id: leadId, status: "pending", version: 0 } as TaskRow,
      ]);
      return () => {
        undo();
        setTitle(typed.title);
        setDue(typed.due);
      };
    },
    onSettled: refresh,
  });

  const mark = useApiMutation({
    errorTitle: "Could not change the task",
    mutationKey: CHANGE,
    mutationFn: ({ task, done }: { task: TaskRow; done: boolean }) =>
      apiFetch(`/tasks/${task.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: done ? "completed" : "pending" }),
      }),
    onMutate: ({ task, done }) =>
      changeNow<TaskRow[]>(qc, key, (rows) =>
        rows.map((row) => (row.id === task.id ? { ...row, status: done ? "completed" : "pending" } : row))
      ),
    onSettled: refresh,
  });

  // Open ones first, and those by the day they are due.
  const tasks = [...(data ?? [])].sort(
    (a, b) =>
      Number(a.status === "completed") - Number(b.status === "completed") || a.due_at.localeCompare(b.due_at)
  );

  return (
    <Section icon={ListChecks} title="Follow-up tasks">
      <form
        className="flex gap-1.5"
        onSubmit={(event) => {
          event.preventDefault();
          if (!title.trim() || !due) return;
          // <input type="date"> gives a local calendar date; the API stores an instant, so
          // anchor it at 09:00 local rather than implying midnight UTC.
          create.mutate({ title: title.trim(), due_at: new Date(`${due}T09:00`).toISOString() });
        }}
      >
        <Input
          placeholder="Add a task"
          aria-label="New task"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          className="h-8 min-w-0 flex-1 text-sm"
        />
        <Input
          type="date"
          aria-label="Due on"
          value={due}
          onChange={(event) => setDue(event.target.value)}
          className="h-8 w-[8.25rem] shrink-0 px-2 text-xs"
        />
        <Button type="submit" size="icon" className="h-8 w-8 shrink-0" aria-label="Add task" disabled={!title.trim() || !due}>
          <Plus className="h-4 w-4" />
        </Button>
      </form>

      <div className="mt-3">
        {isLoading ? (
          <div className="space-y-3 pt-1" aria-busy aria-label="Loading">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-center gap-2.5">
                <Skeleton className="h-5 w-5 rounded-full" />
                <Skeleton className="h-4 flex-1" />
              </div>
            ))}
          </div>
        ) : error && !data ? (
          <ErrorState error={error} what="the tasks" onRetry={() => void refetch()} className="py-4" />
        ) : tasks.length === 0 ? (
          <EmptyState title="No tasks yet" className="py-4" />
        ) : (
          <ul className="-mx-2">
            {tasks.map((task, index) => {
              const done = task.status === "completed";
              const saving = task.id.startsWith("new-");
              const late = !done && isPast(parseISO(task.due_at));
              return (
                <li key={task.id} className={cn("flex items-center gap-2.5 rounded-lg px-2 py-1.5 transition-colors hover:bg-muted/50", enter)} style={stagger(index)}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={done}
                    aria-label={task.title}
                    disabled={saving}
                    onClick={() => mark.mutate({ task, done: !done })}
                    className={cn(
                      "grid h-5 w-5 shrink-0 place-items-center rounded-full border transition-[background-color,border-color,transform] duration-200 active:scale-75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
                      done ? "border-emerald-500 bg-emerald-500 text-white" : "border-muted-foreground/40 hover:border-emerald-500"
                    )}
                  >
                    <Check className={cn("h-3 w-3 transition-transform duration-200", done ? "scale-100" : "scale-0")} strokeWidth={3} />
                  </button>
                  <span className={cn("min-w-0 flex-1 truncate text-sm transition-colors duration-200", done && "text-muted-foreground line-through")}>
                    {task.title}
                  </span>
                  <span className={cn("shrink-0 text-xs tabular-nums", late ? "font-medium text-destructive" : "text-muted-foreground")}>
                    {format(parseISO(task.due_at), "MMM d, HH:mm")}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Section>
  );
}
