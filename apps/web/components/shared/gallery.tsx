"use client";

import {
  Button,
  Card,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Skeleton,
  cn,
  enter,
  liftOnHover,
  stagger,
} from "@dracara/ui";
import { ArrowUp, Check, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { ErrorState } from "@/components/shared/states";
import type { SortDirection } from "@/lib/use-table-controls";

/** The grid that the galleries share: loading, failing, empty and filled. */
export function GalleryGrid<Row extends { id: string }>({
  rows,
  loading,
  error,
  onRetry,
  empty,
  children,
}: {
  rows: Row[];
  loading?: boolean;
  error?: Error | null;
  onRetry?: () => void;
  empty: ReactNode;
  children: (row: Row, index: number) => ReactNode;
}) {
  if (error) return <Card><ErrorState error={error} onRetry={onRetry} what="this list" /></Card>;
  if (!loading && rows.length === 0) return <Card>{empty}</Card>;
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4" aria-busy={loading || undefined}>
      {loading
        ? Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="space-y-4 rounded-xl border border-border/70 bg-card p-4">
              <div className="flex items-center gap-3">
                <Skeleton className="h-10 w-10 rounded-full" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-3/5" />
                  <Skeleton className="h-3 w-2/5" />
                </div>
              </div>
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          ))
        : rows.map(children)}
    </div>
  );
}

/** One card in it. The whole card opens the record. */
export function GalleryCard({ href, index, children }: { href: string; index: number; children: ReactNode }) {
  return (
    <div className={enter} style={stagger(index)}>
      <Link
        href={href}
        className={cn(
          "flex h-full flex-col rounded-xl border border-border/70 bg-card p-4 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/35",
          liftOnHover
        )}
      >
        {children}
      </Link>
    </div>
  );
}

/** Sorting where there are no column headings to click. */
export function SortMenu<Key extends string>({
  options,
  sortKey,
  direction,
  onSort,
}: {
  options: { key: Key; label: string }[];
  sortKey: Key;
  direction: SortDirection;
  onSort: (key: Key) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1.5 border-border/70">
          <SlidersHorizontal className="h-3.5 w-3.5" />
          Sort: {options.find((o) => o.key === sortKey)?.label}
          <ArrowUp className={cn("h-3 w-3 transition-transform duration-200", direction === "desc" && "rotate-180")} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        {options.map((option) => (
          <DropdownMenuItem
            key={option.key}
            // Stays open, so that choosing the same one again can turn the order round.
            onSelect={(event) => {
              event.preventDefault();
              onSort(option.key);
            }}
          >
            <Check className={cn("h-3.5 w-3.5", option.key !== sortKey && "opacity-0")} />
            {option.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
