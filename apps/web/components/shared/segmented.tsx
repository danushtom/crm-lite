"use client";

import { cn } from "@dracara/ui";
import type { LucideIcon } from "lucide-react";

export type Segment<T extends string> = { value: T; label: string; icon?: LucideIcon };

/**
 * A choice between a few views. The marked field glides to what was chosen instead of jumping,
 * so the eye sees what changed. All segments are equally wide, which is what makes that a plain
 * shift by whole steps.
 */
export function Segmented<T extends string>({
  label,
  value,
  segments,
  onChange,
  className,
}: {
  /** Read out by screen readers, such as "View". */
  label: string;
  value: T;
  segments: Segment<T>[];
  onChange: (value: T) => void;
  className?: string;
}) {
  const index = Math.max(0, segments.findIndex((s) => s.value === value));
  return (
    <div
      role="group"
      aria-label={label}
      className={cn("relative inline-grid h-8 rounded-full border border-border/70 bg-muted/50 p-0.5", className)}
      style={{ gridTemplateColumns: `repeat(${segments.length}, minmax(0, 1fr))` }}
    >
      <span
        aria-hidden
        className="absolute inset-y-0.5 left-0.5 rounded-full bg-card shadow-sm ring-1 ring-border/60 transition-transform duration-300 ease-glide"
        style={{ width: `calc((100% - 4px) / ${segments.length})`, transform: `translateX(${index * 100}%)` }}
      />
      {segments.map(({ value: own, label: name, icon: Icon }) => (
        <button
          key={own}
          type="button"
          aria-pressed={own === value}
          onClick={() => onChange(own)}
          className={cn(
            "relative z-10 inline-flex items-center justify-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
            own === value ? "text-foreground" : "text-muted-foreground hover:text-foreground"
          )}
        >
          {Icon ? <Icon className="h-3.5 w-3.5" aria-hidden /> : null}
          {name}
        </button>
      ))}
    </div>
  );
}
