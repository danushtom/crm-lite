"use client";

import type { ActivityRow, ActivityType } from "@dracara/types";
import { Badge, Skeleton, cn, enter, stagger } from "@dracara/ui";
import { formatDistanceToNow, parseISO } from "date-fns";
import {
  ArrowRightLeft,
  CalendarDays,
  Check,
  FileText,
  FileUp,
  ListPlus,
  Mail,
  NotebookPen,
  Phone,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { ErrorState } from "@/components/shared/states";
import { formatDateTime } from "@/lib/format";
import { labelOf } from "@/lib/stages";
import { useShown } from "@/lib/use-shown";

const KINDS: Record<ActivityType, { icon: LucideIcon; tone: string }> = {
  call: { icon: Phone, tone: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-200" },
  email: { icon: Mail, tone: "bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-200" },
  meeting: { icon: CalendarDays, tone: "bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-200" },
  note: { icon: NotebookPen, tone: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200" },
  stage_change: { icon: ArrowRightLeft, tone: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200" },
  proposal_sent: { icon: FileText, tone: "bg-fuchsia-100 text-fuchsia-700 dark:bg-fuchsia-900/40 dark:text-fuchsia-200" },
  task_created: { icon: ListPlus, tone: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200" },
  task_completed: { icon: Check, tone: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-200" },
  document_uploaded: { icon: FileUp, tone: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200" },
};

/** What counts as talking to somebody. */
export const CONVERSATIONS: ActivityType[] = ["call", "email", "meeting"];

function when(iso: string): string {
  const date = parseISO(iso);
  return Number.isNaN(date.getTime()) ? "" : formatDistanceToNow(date, { addSuffix: true });
}

/** What happened with a lead, newest first. More is drawn while scrolling down. */
export function ActivityFeed({
  activities,
  loading,
  error,
  onRetry,
  empty,
  compact,
}: {
  activities: ActivityRow[];
  loading?: boolean;
  error?: Error | null;
  onRetry?: () => void;
  empty: ReactNode;
  /** Two lines per entry at most, for a card beside others. */
  compact?: boolean;
}) {
  const [shown, end] = useShown(activities);

  if (loading) {
    return (
      <div className="space-y-5" aria-busy aria-label="Loading">
        {Array.from({ length: compact ? 4 : 6 }).map((_, i) => (
          <div key={i} className="flex gap-3">
            <Skeleton className="h-8 w-8 shrink-0 rounded-full" />
            <div className="flex-1 space-y-2 pt-1">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-4 w-4/5" />
            </div>
          </div>
        ))}
      </div>
    );
  }
  if (error) return <ErrorState error={error} what="what happened" onRetry={onRetry} />;
  if (activities.length === 0) return <>{empty}</>;

  return (
    <>
      <ol className="relative">
        {shown.map((activity, index) => {
          const { icon: Icon, tone } = KINDS[activity.type] ?? KINDS.note;
          const last = index === activities.length - 1;
          return (
            <li key={activity.id} className={cn("relative flex gap-3", last ? "" : "pb-5", enter)} style={stagger(index)}>
              {last ? null : <span aria-hidden className="absolute bottom-0 left-4 top-8 w-px bg-border" />}
              <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-full", tone)}>
                <Icon className="h-3.5 w-3.5" aria-hidden />
              </span>
              <div className="min-w-0 flex-1 pt-0.5">
                <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                  <span className="font-medium text-foreground">{labelOf(activity.type)}</span>
                  <time dateTime={activity.performed_at} title={formatDateTime(activity.performed_at)}>
                    {when(activity.performed_at)}
                  </time>
                  {activity.outcome ? (
                    <Badge variant="outline" className="px-2 text-[10px] font-medium">
                      {activity.outcome}
                    </Badge>
                  ) : null}
                </div>
                <p className={cn("mt-1 whitespace-pre-wrap break-words text-sm text-foreground", compact && "line-clamp-2")}>
                  {activity.description}
                </p>
              </div>
            </li>
          );
        })}
      </ol>
      {end}
    </>
  );
}
