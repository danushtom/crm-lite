"use client";

import {
  Card,
  CardContent,
  Skeleton,
  cn,
  stagger,
  tableBodyRow,
  tableCell,
  tableHeadRow,
} from "@dracara/ui";
import type { ReactNode } from "react";
import { RowCheckbox, SelectPageCheckbox, type RowSelection } from "@/components/shared/bulk-actions";
import { SortHeader } from "@/components/shared/sort-header";
import { ErrorState } from "@/components/shared/states";
import type { SortDirection } from "@/lib/use-table-controls";

export type Column<Row, Key extends string = string> = {
  /** Stable React key for the column. */
  key: string;
  header: ReactNode;
  /**
   * Set to make the header a sort control; the value is handed back to `onSort`. Omit for
   * columns that cannot be ordered (actions, derived links) -- kept separate from `key` so an
   * actions column does not have to be cast into the sort-key union.
   */
  sortKey?: Key;
  cell: (row: Row) => ReactNode;
  /** Extra classes for this column's `td`. */
  className?: string;
  /** Skeleton width while loading, e.g. "w-32". */
  skeletonWidth?: string;
  /** What stands in for a cell while loading, where a line of text would not look like it. */
  skeleton?: ReactNode;
};

/**
 * The app's one table. Before this, Contacts, Companies, Leads, Opportunities, Agents and the
 * voice-agent call log each had their own header/row/loading treatment -- different paddings,
 * different border opacities, and only Contacts had working sort or a skeleton state.
 *
 * Rows are expected to be already sorted and paged by the caller (these pages load the full
 * collection via `apiListAll`); this component owns presentation and the sort affordance only.
 */
export function DataTable<Row extends { id: string }, Key extends string = string>({
  rows,
  columns,
  isLoading,
  error,
  onRetry,
  emptyMessage = "Nothing here yet.",
  sortKey,
  sortDirection,
  onSort,
  selection,
  selectionNoun = "rows",
  rowLabel,
  minWidth = "min-w-[920px]",
  skeletonRows = 5,
}: {
  rows: Row[];
  columns: Column<Row, Key>[];
  isLoading?: boolean;
  error?: Error | null;
  onRetry?: () => void;
  /** Text, or an `EmptyState` with something to do. */
  emptyMessage?: ReactNode;
  sortKey?: Key;
  sortDirection?: SortDirection;
  onSort?: (key: Key) => void;
  /** Adds a column of checkboxes. */
  selection?: RowSelection;
  selectionNoun?: string;
  /** Names a row for its checkbox. */
  rowLabel?: (row: Row) => string;
  minWidth?: string;
  skeletonRows?: number;
}) {
  const head = (
    <thead>
      <tr className={tableHeadRow}>
        {selection ? (
          <th className="w-8 py-2.5">
            <SelectPageCheckbox selection={selection} pageIds={rows.map((r) => r.id)} label={selectionNoun} />
          </th>
        ) : null}
        {columns.map((col) => {
          const key = col.sortKey;
          if (!key || !onSort) {
            return (
              <th key={col.key} className={tableCell}>
                {col.header}
              </th>
            );
          }
          return (
            <SortHeader key={col.key} active={sortKey === key} direction={sortDirection} onSort={() => onSort(key)}>
              {col.header}
            </SortHeader>
          );
        })}
      </tr>
    </thead>
  );

  return (
    <Card>
      {/* "relative" keeps the hidden texts for screen readers inside; without it they made the whole page wider on a phone. */}
      <CardContent className="relative overflow-x-auto px-3 py-2">
        {error ? (
          <ErrorState error={error} onRetry={onRetry} what="this list" />
        ) : isLoading ? (
          <table className={cn("w-full border-collapse text-sm", minWidth)} aria-busy>
            {head}
            <tbody>
              {Array.from({ length: skeletonRows }).map((_, i) => (
                <tr key={i} className="border-b border-border/50 last:border-b-0">
                  {selection ? (
                    <td className="w-8 py-2.5">
                      <Skeleton className="h-3.5 w-3.5 rounded" />
                    </td>
                  ) : null}
                  {columns.map((col) => (
                    <td key={col.key} className={tableCell}>
                      {col.skeleton ?? <Skeleton className={cn("h-4", col.skeletonWidth ?? "w-24")} />}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ) : rows.length === 0 ? (
          typeof emptyMessage === "string" ? (
            <p className="py-6 text-center text-sm text-muted-foreground">{emptyMessage}</p>
          ) : (
            emptyMessage
          )
        ) : (
          <table className={cn("w-full border-collapse text-sm", minWidth)}>
            {head}
            <tbody>
              {rows.map((row, index) => (
                <tr
                  key={row.id}
                  className={cn(tableBodyRow, selection?.isSelected(row.id) && "bg-accent/40 hover:bg-accent/60")}
                  style={stagger(index)}
                >
                  {selection ? (
                    <td className="w-8 py-2.5">
                      <RowCheckbox selection={selection} id={row.id} label={rowLabel?.(row) ?? "row"} />
                    </td>
                  ) : null}
                  {columns.map((col) => (
                    <td key={col.key} className={cn(tableCell, col.className)}>
                      {col.cell(row)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </CardContent>
    </Card>
  );
}
