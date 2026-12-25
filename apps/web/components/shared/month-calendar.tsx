"use client";

import { Button, Card, Skeleton, cn } from "@dracara/ui";
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  isToday,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { ErrorState } from "@/components/shared/states";

export type CalendarItem = {
  id: string;
  at: Date;
  title: string;
  kind: "meeting" | "task";
  /** Over, completed or cancelled: shown, but struck through. */
  done?: boolean;
};

const TONE = {
  meeting: "bg-[#0B7FB3]/10 text-[#096892] dark:bg-[#0B7FB3]/25 dark:text-[#7CCBEC]",
  task: "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200",
};

const dayKey = (day: Date) => format(day, "yyyy-MM-dd");

/**
 * A month of meetings and tasks. Three pages had a copy of this each, and none of them could
 * say that it was still loading or had failed.
 */
export function MonthCalendar({
  items,
  loading,
  error,
  onRetry,
  selected,
  onSelect,
  onMonthChange,
  action,
}: {
  items: CalendarItem[];
  loading?: boolean;
  error?: Error | null;
  onRetry?: () => void;
  /** With these, days can be chosen, to show more about one beside the calendar. */
  selected?: Date;
  onSelect?: (day: Date) => void;
  onMonthChange?: (month: Date) => void;
  action?: ReactNode;
}) {
  const [month, setMonth] = useState(() => startOfMonth(selected ?? new Date()));
  /** Which way the last step went, so that the new month comes in from there. */
  const [step, setStep] = useState(0);

  const go = (to: Date) => {
    const next = startOfMonth(to);
    setStep(Math.sign(next.getTime() - month.getTime()));
    setMonth(next);
    onMonthChange?.(next);
  };

  const byDay = useMemo(() => {
    const map = new Map<string, CalendarItem[]>();
    for (const item of [...items].sort((a, b) => a.at.getTime() - b.at.getTime())) {
      const key = dayKey(item.at);
      const day = map.get(key);
      if (day) day.push(item);
      else map.set(key, [item]);
    }
    return map;
  }, [items]);

  const days = eachDayOfInterval({ start: startOfWeek(month), end: endOfWeek(endOfMonth(month)) });

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-1 border-b border-border/50 px-3 py-2">
        <h2 key={month.getTime()} className="min-w-36 pl-1 text-sm font-semibold animate-in fade-in duration-300" aria-live="polite">
          {format(month, "MMMM yyyy")}
        </h2>
        <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Previous month" onClick={() => go(addMonths(month, -1))}>
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Next month" onClick={() => go(addMonths(month, 1))}>
          <ChevronRight className="h-4 w-4" />
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="h-7"
          onClick={() => {
            go(new Date());
            onSelect?.(new Date());
          }}
        >
          Today
        </Button>
        {action ? <div className="ml-auto">{action}</div> : null}
      </div>

      {error ? (
        <ErrorState error={error} what="the calendar" onRetry={onRetry} />
      ) : (
        <div className="p-2">
          <div className="grid grid-cols-7 text-center text-[11px] font-medium text-muted-foreground" aria-hidden>
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => (
              <div key={day} className="py-1.5">
                {day}
              </div>
            ))}
          </div>
          <div
            key={month.getTime()}
            aria-busy={loading || undefined}
            className={cn(
              "grid grid-cols-7 gap-1 animate-in fade-in duration-300",
              step > 0 && "slide-in-from-right-3",
              step < 0 && "slide-in-from-left-3"
            )}
          >
            {days.map((day) => {
              const own = byDay.get(dayKey(day)) ?? [];
              const chosen = Boolean(selected && isSameDay(day, selected));
              const Day = onSelect ? "button" : "div";
              return (
                <Day
                  key={dayKey(day)}
                  {...(onSelect
                    ? {
                        type: "button" as const,
                        onClick: () => onSelect(day),
                        "aria-pressed": chosen,
                        "aria-label": `${format(day, "EEEE, d MMMM")}, ${own.length || "no"} ${own.length === 1 ? "entry" : "entries"}`,
                      }
                    : {})}
                  className={cn(
                    "flex min-h-16 min-w-0 flex-col items-stretch gap-1 rounded-xl border border-transparent p-1 text-left transition-[background-color,border-color] duration-150 sm:min-h-24 sm:p-1.5",
                    onSelect && "hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
                    !isSameMonth(day, month) && "opacity-40",
                    chosen && "border-primary/40 bg-accent/50"
                  )}
                >
                  <span
                    className={cn(
                      "grid h-6 w-6 place-items-center rounded-full text-xs font-medium tabular-nums",
                      isToday(day) && "bg-primary text-primary-foreground"
                    )}
                  >
                    {format(day, "d")}
                  </span>
                  {loading && isSameMonth(day, month) && day.getDate() % 4 === 1 ? <Skeleton className="h-4 w-full" /> : null}
                  {/* On a phone there is no room for words: a dot for each. */}
                  <span className="flex flex-wrap gap-0.5 sm:hidden">
                    {own.slice(0, 4).map((item) => (
                      <span key={item.id} className={cn("h-1.5 w-1.5 rounded-full", item.kind === "meeting" ? "bg-[#0B7FB3]" : "bg-amber-500")} />
                    ))}
                  </span>
                  {own.slice(0, 3).map((item) => (
                    <span
                      key={item.id}
                      title={`${format(item.at, "HH:mm")} ${item.title}`}
                      className={cn(
                        "hidden truncate rounded-md px-1.5 py-0.5 text-[11px] sm:block",
                        TONE[item.kind],
                        item.done && "line-through opacity-60"
                      )}
                    >
                      <span className="tabular-nums opacity-75">{format(item.at, "HH:mm")}</span> {item.title}
                    </span>
                  ))}
                  {own.length > 3 ? (
                    <span className="hidden px-1.5 text-[11px] text-muted-foreground sm:block">{own.length - 3} more</span>
                  ) : null}
                </Day>
              );
            })}
          </div>
        </div>
      )}
    </Card>
  );
}
