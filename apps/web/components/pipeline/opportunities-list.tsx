"use client";

import { Badge, Skeleton } from "@dracara/ui";
import Link from "next/link";
import { useMemo, type ReactNode } from "react";
import { Avatar } from "@/components/shared/avatar";
import { DataTable, type Column } from "@/components/shared/data-table";
import { TablePagination } from "@/components/shared/table-pagination";
import { formatDate } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import type { OpportunityWithLead } from "@/lib/queries";
import { stageBadge, labelOf } from "@/lib/stages";
import { compareValues, usePagination, useSort } from "@/lib/use-table-controls";

type SortKey = "title" | "company" | "stage" | "value" | "updated";

type Row = {
  id: string;
  title: string;
  company: string;
  stage: string;
  rawStage: string;
  value: number | null;
  currency: string;
  updated: string;
};

const COLUMNS: Column<Row, SortKey>[] = [
  {
    key: "title",
    header: "Name",
    sortKey: "title",
    skeletonWidth: "w-48",
    cell: (row) => (
      <Link href={`/opportunities/${row.id}`} className="text-[13px] font-semibold text-foreground underline-offset-2 hover:underline">
        {row.title}
      </Link>
    ),
  },
  {
    key: "company",
    header: "Company",
    sortKey: "company",
    skeletonWidth: "w-32",
    cell: (row) => (
      <span className="flex items-center gap-2.5">
        <Avatar name={row.company} square className="h-7 w-7 text-[10px]" />
        <span className="text-[13px] text-foreground">{row.company}</span>
      </span>
    ),
  },
  {
    key: "stage",
    header: "Stage",
    sortKey: "stage",
    skeleton: <Skeleton className="h-5 w-24 rounded-full" />,
    cell: (row) => <Badge className={`font-medium ${stageBadge(row.rawStage)}`}>{row.stage}</Badge>,
  },
  {
    key: "value",
    header: "Value",
    sortKey: "value",
    skeletonWidth: "w-20",
    className: "font-medium tabular-nums text-foreground",
    cell: (row) => formatMoney(row.value, row.currency),
  },
  {
    key: "updated",
    header: "Last updated",
    sortKey: "updated",
    skeletonWidth: "w-20",
    className: "text-muted-foreground",
    cell: (row) => formatDate(row.updated),
  },
];

export function OpportunitiesList({
  opportunities,
  isLoading,
  empty,
}: {
  opportunities: OpportunityWithLead[];
  isLoading: boolean;
  empty: ReactNode;
}) {
  const { sortKey, sortDirection, toggleSort } = useSort<SortKey>("updated", "desc");
  const rows = useMemo<Row[]>(
    () =>
      opportunities
        .map((opp) => ({
          id: opp.id,
          title: opp.title || labelOf(opp.leads?.project_type ?? "opportunity"),
          company: opp.leads?.companies?.name ?? "Unknown company",
          stage: labelOf(opp.stage),
          rawStage: opp.stage,
          value: opp.quoted_value == null ? null : Number(opp.quoted_value),
          currency: opp.currency,
          updated: opp.updated_at,
        }))
        .sort((a, b) => compareValues(a[sortKey], b[sortKey], sortDirection)),
    [opportunities, sortKey, sortDirection]
  );
  const pagination = usePagination(rows, 25);

  return (
    <div className="space-y-3">
      <DataTable
        rows={pagination.pageRows}
        columns={COLUMNS}
        isLoading={isLoading}
        skeletonRows={8}
        emptyMessage={empty}
        sortKey={sortKey}
        sortDirection={sortDirection}
        onSort={toggleSort}
        minWidth="min-w-[760px]"
      />
      <TablePagination
        page={pagination.page}
        pageCount={pagination.pageCount}
        pageSize={pagination.pageSize}
        total={pagination.total}
        onPageChange={pagination.setPage}
        onPageSizeChange={pagination.setPageSize}
      />
    </div>
  );
}
