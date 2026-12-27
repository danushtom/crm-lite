"use client";

import { Button } from "@dracara/ui";
import { X } from "lucide-react";

/** What a list is narrowed to, each with a way out. Nothing at all when it shows everything. */
export function FilterChips({ chips, onClear, found }: { chips: { key: string; label: string; clear: () => void }[]; onClear: () => void; /** Such as "12 leads". */ found?: string }) {
  if (!chips.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 animate-in fade-in slide-in-from-top-1 duration-200" role="group" aria-label="Shown now">
      {chips.map((chip) => (
        <span key={chip.key} className="inline-flex h-8 items-center gap-1 rounded-full border border-primary/25 bg-primary/10 pl-3 pr-1 text-xs font-medium text-foreground">
          {chip.label}
          <button
            type="button"
            onClick={chip.clear}
            aria-label={`Remove “${chip.label}”`}
            className="grid h-6 w-6 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-primary/15 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
          >
            <X className="h-3 w-3" aria-hidden />
          </button>
        </span>
      ))}
      {chips.length > 1 ? (
        <Button type="button" variant="ghost" size="sm" onClick={onClear}>
          Clear all
        </Button>
      ) : null}
      {found ? <span className="text-xs text-muted-foreground" role="status">{found}</span> : null}
    </div>
  );
}
