"use client";

import { cn, tableCell } from "@dracara/ui";
import { ArrowUp, ChevronsUpDown } from "lucide-react";
import type { ReactNode } from "react";
import type { SortDirection } from "@/lib/use-table-controls";

/**
 * A column heading that sorts. The click used to sit on the `<th>` itself, which a keyboard
 * cannot reach; it is a button now, and an arrow that turns says which way the column runs.
 */
export function SortHeader({
  children,
  active,
  direction,
  onSort,
  className,
}: {
  children: ReactNode;
  active: boolean;
  direction?: SortDirection;
  onSort: () => void;
  className?: string;
}) {
  return (
    <th
      className={cn(tableCell, className)}
      aria-sort={active ? (direction === "asc" ? "ascending" : "descending") : "none"}
    >
      <button
        type="button"
        onClick={onSort}
        className={cn(
          "group/sort -mx-1.5 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
          active && "text-foreground"
        )}
      >
        {children}
        {active ? (
          <ArrowUp className={cn("h-3 w-3 transition-transform duration-200", direction === "desc" && "rotate-180")} />
        ) : (
          <ChevronsUpDown className="h-3 w-3 opacity-40 transition-opacity group-hover/sort:opacity-100" />
        )}
      </button>
    </th>
  );
}
