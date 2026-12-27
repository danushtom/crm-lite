"use client";

import { Badge, Button, Skeleton } from "@dracara/ui";
import { Sparkles, Target } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { AskAiDrawer } from "@/components/ai/ask-ai-drawer";
import { AddLeadDrawer } from "@/components/leads/add-lead-drawer";
import { LeadBulkActions } from "@/components/leads/lead-bulk-actions";
import { LeadsGallery } from "@/components/leads/leads-gallery";
import { useRowSelection } from "@/components/shared/bulk-actions";
import { DataTable, type Column } from "@/components/shared/data-table";
import { FilterChips } from "@/components/shared/filter-chips";
import { SortMenu } from "@/components/shared/gallery";
import { ListToolbar, ToolbarSearch, useListView } from "@/components/shared/list-toolbar";
import { EmptyState } from "@/components/shared/states";
import { StatsStrip } from "@/components/shared/stats-strip";
import { TablePagination } from "@/components/shared/table-pagination";
import { LEAD_FILTERS } from "@/lib/figures";
import { count, parseDate } from "@/lib/format";
import { leadCurrency, leadScore, leadStage, leadValue } from "@/lib/leads";
import { addTo, formatMoney, formatTotals, mainCurrency, type CurrencyTotals } from "@/lib/money";
import { useAllContacts, useAllLeads } from "@/lib/queries";
import { stageBadge, labelOf } from "@/lib/stages";
import { compareValues, usePagination, useSort } from "@/lib/use-table-controls";
import { useFilters } from "@/lib/use-filters";
import { useSearchText } from "@/lib/use-url-state";

type LeadSortKey = "projectType" | "stage" | "score" | "value" | "source" | "nextFollowup";

const SORT_OPTIONS: { key: LeadSortKey; label: string }[] = [
  { key: "projectType", label: "Project" },
  { key: "stage", label: "Stage" },
  { key: "score", label: "Score" },
  { key: "value", label: "Value" },
  { key: "source", label: "Source" },
  { key: "nextFollowup", label: "Next follow-up" },
];

export type LeadListRow = {
  id: string;
  projectType: string;
  companyName: string;
  contactName: string;
  /** Display label, e.g. "Proposal sent". */
  stage: string;
  /** The raw `lead_stage` value, used for the badge colour. */
  rawStage: string | null;
  value: number;
  currency: string;
  source: string;
  score: number;
  /** Raw ISO date or null, never a pre-formatted string. */
  nextFollowup: string | null;
};

const COLUMNS: Column<LeadListRow, LeadSortKey>[] = [
  {
    key: "project",
    header: "Project",
    sortKey: "projectType",
    skeleton: (
      <div className="space-y-1.5">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-3 w-24" />
      </div>
    ),
    cell: (lead) => (
      <div className="leading-tight">
        <Link
          href={`/leads/${lead.id}`}
          className="text-[13px] font-semibold text-foreground underline-offset-2 hover:underline"
        >
          {lead.projectType} at {lead.companyName}
        </Link>
        <p className="mt-0.5 text-[11px] text-muted-foreground">{lead.contactName}</p>
      </div>
    ),
  },
  {
    key: "stage",
    header: "Stage",
    sortKey: "stage",
    skeleton: <Skeleton className="h-5 w-20 rounded-full" />,
    cell: (lead) => <Badge className={`font-medium ${stageBadge(lead.rawStage)}`}>{lead.stage}</Badge>,
  },
  {
    key: "score",
    header: "Score",
    sortKey: "score",
    skeleton: <Skeleton className="h-5 w-9 rounded-full" />,
    cell: (lead) => (
      <Badge
        variant="outline"
        className={
          lead.score >= 80 ? "border-orange-500 text-orange-600 dark:border-orange-400 dark:text-orange-400" : ""
        }
      >
        {lead.score}
      </Badge>
    ),
  },
  {
    key: "value",
    header: "Value",
    sortKey: "value",
    skeletonWidth: "w-16",
    className: "font-medium tabular-nums text-foreground",
    cell: (lead) => (lead.value > 0 ? formatMoney(lead.value, lead.currency, { compact: true }) : "—"),
  },
  {
    key: "source",
    header: "Source",
    sortKey: "source",
    skeletonWidth: "w-20",
    className: "text-muted-foreground",
    cell: (lead) => lead.source,
  },
  {
    key: "followup",
    header: "Next follow-up",
    sortKey: "nextFollowup",
    skeletonWidth: "w-16",
    className: "text-muted-foreground",
    cell: (lead) =>
      lead.nextFollowup
        ? parseDate(lead.nextFollowup).toLocaleDateString(undefined, { month: "short", day: "numeric" })
        : "Not set",
  },
];

export default function LeadsPage() {
  const { view, switcher } = useListView();
  const [showAi, setShowAi] = useState(false);
  const [searchQuery, setSearchQuery] = useSearchText();
  const { sortKey, sortDirection, toggleSort } = useSort<LeadSortKey>("score", "desc");
  const { data: everyLead = [], isLoading, error, refetch } = useAllLeads();
  const filters = useFilters(LEAD_FILTERS);
  const { keep } = filters;
  const leads = useMemo(() => keep(everyLead), [keep, everyLead]);
  // The page only waits for the leads; the names of the contacts fill in when they come.
  const { data: contacts = [] } = useAllContacts();

  const rows = useMemo<LeadListRow[]>(() => {
    const names = new Map(contacts.map((contact) => [contact.id, contact.full_name]));
    return leads.map((lead) => {
      const stage = leadStage(lead);
      return {
        id: lead.id,
        projectType: labelOf(lead.project_type),
        companyName: lead.companies?.name ?? "Unknown company",
        contactName: (lead.primary_contact_id && names.get(lead.primary_contact_id)) || "No contact",
        stage: labelOf(stage),
        rawStage: stage,
        value: leadValue(lead),
        currency: leadCurrency(lead),
        source: labelOf(lead.lead_source),
        score: leadScore(lead),
        nextFollowup: lead.next_followup_date ?? null,
      };
    });
  }, [leads, contacts]);

  const shown = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const found = q
      ? rows.filter((r) =>
          [r.projectType, r.companyName, r.contactName, r.stage, r.source].some((text) => text.toLowerCase().includes(q))
        )
      : [...rows];
    return found.sort((a, b) => compareValues(a[sortKey], b[sortKey], sortDirection));
  }, [rows, searchQuery, sortKey, sortDirection]);

  const pagination = usePagination(shown);
  const selectableIds = useMemo(() => shown.map((r) => r.id), [shown]);
  const selection = useRowSelection(selectableIds);

  const summary = useMemo(() => {
    const total: CurrencyTotals = {};
    // Value and score per source. The score shown on each tile used to be
    // `80 + (globalAverage % 15)` -- the same number on all four tiles regardless of source,
    // which is why every card read "Avg score 85". It is now that source's own average.
    const bySource = new Map<string, { value: CurrencyTotals; scoreTotal: number; count: number }>();
    for (const row of rows) {
      addTo(total, row.value, row.currency);
      const entry = bySource.get(row.source) ?? { value: {}, scoreTotal: 0, count: 0 };
      addTo(entry.value, row.value, row.currency);
      entry.scoreTotal += row.score;
      entry.count += 1;
      bySource.set(row.source, entry);
    }
    // Sources are ranked by the currency most of the pipeline is in. Adding up different
    // currencies would rank them by a number that means nothing.
    const main = mainCurrency(total);
    return {
      total,
      hotCount: rows.filter((r) => r.score >= 80).length,
      sources: [...bySource.entries()]
        .map(([name, entry]) => ({ name, ...entry, avgScore: Math.round(entry.scoreTotal / entry.count) }))
        .sort((a, b) => (b.value[main] ?? 0) - (a.value[main] ?? 0))
        .slice(0, 4),
    };
  }, [rows]);

  const problem = everyLead.length ? null : error;
  const empty = filters.chips.length && !leads.length ? (
    <EmptyState
      icon={Target}
      title="No lead fits this"
      action={
        <Button variant="outline" size="sm" onClick={filters.clear}>
          Show all leads
        </Button>
      }
    />
  ) : searchQuery.trim() ? (
    <EmptyState
      icon={Target}
      title={`No lead matches “${searchQuery.trim()}”`}
      action={
        <Button variant="outline" size="sm" onClick={() => setSearchQuery("")}>
          Clear search
        </Button>
      }
    />
  ) : (
    <EmptyState icon={Target} title="No leads yet">
      Add the first one, or import a list you already have.
    </EmptyState>
  );

  return (
    <div className="space-y-3">
      <AskAiDrawer open={showAi} onOpenChange={setShowAi} />
      <ListToolbar
        left={
          <>
            <ToolbarSearch value={searchQuery} onChange={setSearchQuery} placeholder="Search leads…" label="Search leads" />
            <Button type="button" size="sm" variant="outline" onClick={() => setShowAi(true)} className="gap-1.5 border-border/70">
              <Sparkles className="h-3.5 w-3.5 text-[#0B7FB3]" />
              Ask AI
            </Button>
          </>
        }
        right={
          <>
            {view === "gallery" ? (
              <SortMenu options={SORT_OPTIONS} sortKey={sortKey} direction={sortDirection} onSort={toggleSort} />
            ) : null}
            {switcher}
            <AddLeadDrawer />
          </>
        }
      />
      <FilterChips chips={filters.chips} onClear={filters.clear} found={isLoading ? undefined : count(leads.length, "lead")} />

      <StatsStrip
        loading={isLoading}
        headlineLabel="Total pipeline value"
        headline={formatTotals(summary.total)}
        headlineSuffix={`across ${count(rows.length, "lead")}`}
        badge={summary.hotCount > 0 ? { text: `${summary.hotCount} hot`, tone: "positive" } : undefined}
        emphasisLabel="Highest value"
        tiles={summary.sources.map((source, index) => ({
          label: source.name,
          value: formatTotals(source.value),
          hint: (
            <>
              {count(source.count, "lead")} · avg score{" "}
              <span className="font-semibold text-foreground">{source.avgScore}</span>
            </>
          ),
          emphasis: index === 0,
        }))}
      />

      {view === "gallery" ? (
        <LeadsGallery leads={pagination.pageRows} loading={isLoading} error={problem} onRetry={() => void refetch()} empty={empty} />
      ) : (
        <DataTable
          rows={pagination.pageRows}
          columns={COLUMNS}
          isLoading={isLoading}
          error={problem}
          onRetry={() => void refetch()}
          emptyMessage={empty}
          sortKey={sortKey}
          sortDirection={sortDirection}
          onSort={toggleSort}
          selection={selection}
          selectionNoun="leads"
          rowLabel={(lead) => `${lead.projectType} at ${lead.companyName}`}
        />
      )}

      {view === "list" ? <LeadBulkActions selection={selection} /> : null}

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
