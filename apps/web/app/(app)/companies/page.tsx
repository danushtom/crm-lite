"use client";

import { Badge, Button, Skeleton } from "@dracara/ui";
import type { LeadWithOpportunities } from "@dracara/types";
import { Building2, Linkedin } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";
import { CompaniesGallery } from "@/components/companies/companies-gallery";
import { CompanyDrawer } from "@/components/companies/company-drawer";
import { Avatar } from "@/components/shared/avatar";
import { DeleteOnlyBulkActions, useRowSelection } from "@/components/shared/bulk-actions";
import { DataTable, type Column } from "@/components/shared/data-table";
import { SortMenu } from "@/components/shared/gallery";
import { ListToolbar, ToolbarSearch, useListView } from "@/components/shared/list-toolbar";
import { EmptyState } from "@/components/shared/states";
import { StatsStrip } from "@/components/shared/stats-strip";
import { TablePagination } from "@/components/shared/table-pagination";
import { count } from "@/lib/format";
import { leadCurrency, leadStage, leadValue } from "@/lib/leads";
import { addTo, formatTotals, mainCurrency, type CurrencyTotals } from "@/lib/money";
import { useAllCompanies, useAllContacts, useAllLeads, type ContactWithCompany } from "@/lib/queries";
import { relationBadge, relationStage, type RelationStage } from "@/lib/stages";
import { compareValues, usePagination, useSort } from "@/lib/use-table-controls";
import { useSearchText } from "@/lib/use-url-state";

type CompanySortKey = "name" | "stage" | "contactsCount" | "value" | "contactRole";

const SORT_OPTIONS: { key: CompanySortKey; label: string }[] = [
  { key: "name", label: "Company" },
  { key: "stage", label: "Stage" },
  { key: "contactsCount", label: "Contacts" },
  { key: "value", label: "Pipeline value" },
  { key: "contactRole", label: "Position" },
];

export type CompanyListRow = {
  id: string;
  name: string;
  stage: RelationStage;
  totals: CurrencyTotals;
  /** The amount in the company's main currency, to sort by. */
  value: number;
  contactName: string;
  contactRole: string | null;
  contactsCount: number;
  industry: string | null;
  website: string | null;
  linkedinUrl: string | null;
};

const COLUMNS: Column<CompanyListRow, CompanySortKey>[] = [
  {
    key: "name",
    header: "Company",
    sortKey: "name",
    skeleton: (
      <div className="flex items-center gap-2.5">
        <Skeleton className="h-8 w-8 rounded-lg" />
        <Skeleton className="h-4 w-32" />
      </div>
    ),
    cell: (c) => (
      <Link
        href={`/companies/${c.id}`}
        className="flex items-center gap-2.5 text-[13px] font-semibold text-foreground underline-offset-2 hover:underline"
      >
        <Avatar name={c.name} square />
        {c.name}
      </Link>
    ),
  },
  {
    key: "stage",
    header: "Stage",
    sortKey: "stage",
    skeleton: <Skeleton className="h-5 w-20 rounded-full" />,
    cell: (c) => <Badge className={`font-medium ${relationBadge(c.stage)}`}>{c.stage}</Badge>,
  },
  {
    key: "contacts",
    header: "Contacts",
    sortKey: "contactsCount",
    skeleton: (
      <div className="flex items-center gap-2.5">
        <Skeleton className="h-8 w-8 rounded-full" />
        <div className="space-y-1.5">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-2 w-12" />
        </div>
      </div>
    ),
    cell: (c) =>
      c.contactsCount ? (
        <div className="flex items-center gap-2.5">
          <Avatar name={c.contactName} />
          <div className="leading-tight">
            <p className="text-[13px] font-semibold text-foreground">{c.contactName}</p>
            <p className="text-[11px] text-muted-foreground">{count(c.contactsCount, "contact")}</p>
          </div>
        </div>
      ) : (
        <span className="text-muted-foreground">No contact</span>
      ),
  },
  {
    key: "value",
    header: "Pipeline value",
    sortKey: "value",
    skeletonWidth: "w-16",
    className: "font-medium tabular-nums text-foreground",
    cell: (c) => (c.value > 0 ? formatTotals(c.totals) : "—"),
  },
  {
    key: "position",
    header: "Position",
    sortKey: "contactRole",
    skeletonWidth: "w-28",
    className: "text-muted-foreground",
    cell: (c) => c.contactRole ?? "—",
  },
  {
    key: "links",
    header: "Links",
    skeletonWidth: "w-12",
    // Real links only. This column used to render href="#" with the company name in it, which
    // looked like a LinkedIn profile and went nowhere.
    cell: (c) =>
      c.linkedinUrl || c.website ? (
        <div className="flex items-center gap-2">
          {c.linkedinUrl ? (
            <a
              href={c.linkedinUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`${c.name} on LinkedIn`}
              className="text-muted-foreground transition-colors hover:text-[#0B7FB3]"
            >
              <Linkedin className="h-3.5 w-3.5" />
            </a>
          ) : null}
          {c.website ? (
            <a href={c.website} target="_blank" rel="noopener noreferrer" className="text-xs text-[#0B7FB3] hover:underline">
              Website
            </a>
          ) : null}
        </div>
      ) : (
        <span className="text-xs text-muted-foreground">—</span>
      ),
  },
];

/** Puts rows that belong to one company together. */
function byCompany<Row extends { company_id: string }>(rows: Row[]): Map<string, Row[]> {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const group = groups.get(row.company_id);
    if (group) group.push(row);
    else groups.set(row.company_id, [row]);
  }
  return groups;
}

export default function CompaniesPage() {
  const { view, switcher } = useListView();
  const [searchQuery, setSearchQuery] = useSearchText();
  const { sortKey, sortDirection, toggleSort } = useSort<CompanySortKey>("name", "asc");

  const companies = useAllCompanies();
  const leads = useAllLeads();
  const contacts = useAllContacts();
  const isLoading = companies.isLoading || leads.isLoading || contacts.isLoading;
  // Not an error while there is an earlier answer to show: a failed refresh must not empty the page.
  const error = [companies, leads, contacts].find((q) => q.error && !q.data)?.error ?? null;
  const retry = () => {
    for (const query of [companies, leads, contacts]) if (query.error) void query.refetch();
  };

  const rows = useMemo<CompanyListRow[]>(() => {
    const leadsOf = byCompany<LeadWithOpportunities>(leads.data ?? []);
    const contactsOf = byCompany<ContactWithCompany>(contacts.data ?? []);

    return (companies.data ?? []).map((company) => {
      const companyLeads = leadsOf.get(company.id) ?? [];
      const companyContacts = contactsOf.get(company.id) ?? [];
      const primary = companyContacts.find((c) => c.is_primary) ?? companyContacts[0];
      // A company with no leads is worth nothing yet -- it is not worth a number derived from
      // the length of its name, which is what this used to display.
      const totals: CurrencyTotals = {};
      for (const lead of companyLeads) addTo(totals, leadValue(lead), leadCurrency(lead));

      return {
        id: company.id,
        name: company.name,
        stage: relationStage(companyLeads[0] ? leadStage(companyLeads[0]) : null),
        totals,
        value: totals[mainCurrency(totals)] ?? 0,
        contactName: primary?.full_name ?? "No contact",
        contactRole: primary?.role ?? null,
        contactsCount: companyContacts.length,
        industry: company.industry,
        website: company.website ?? null,
        linkedinUrl: company.linkedin_url ?? null,
      };
    });
  }, [companies.data, contacts.data, leads.data]);

  const shown = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const found = q
      ? rows.filter((r) => [r.name, r.industry ?? "", r.contactName, r.stage].some((text) => text.toLowerCase().includes(q)))
      : [...rows];
    return found.sort((a, b) => compareValues(a[sortKey], b[sortKey], sortDirection));
  }, [rows, searchQuery, sortKey, sortDirection]);

  const pagination = usePagination(shown);
  const selectableIds = useMemo(() => shown.map((r) => r.id), [shown]);
  const selection = useRowSelection(selectableIds);

  const summary = useMemo(() => {
    // Real distribution across the companies in view. These four figures used to be
    // generated from a hash of the row count, which made them stable enough to look like
    // data and meant nothing at all.
    const total: CurrencyTotals = {};
    const byIndustry = new Map<string, { totals: CurrencyTotals; count: number }>();
    for (const row of rows) {
      const key = row.industry?.trim() || "Unspecified";
      const entry = byIndustry.get(key) ?? { totals: {}, count: 0 };
      for (const [currency, amount] of Object.entries(row.totals)) {
        addTo(entry.totals, amount, currency);
        addTo(total, amount, currency);
      }
      entry.count += 1;
      byIndustry.set(key, entry);
    }
    const main = mainCurrency(total);
    // Shares only make sense within one currency, so with several there are none.
    const single = Object.keys(total).length <= 1;
    return {
      total,
      wonCount: rows.filter((r) => r.stage === "Won").length,
      lostCount: rows.filter((r) => r.stage === "Lost").length,
      industries: [...byIndustry.entries()]
        .map(([name, entry]) => ({
          name,
          ...entry,
          pct: single && total[main] ? Math.round(((entry.totals[main] ?? 0) / total[main]) * 100) : null,
        }))
        .sort((a, b) => (b.totals[main] ?? 0) - (a.totals[main] ?? 0))
        .slice(0, 4),
    };
  }, [rows]);

  const empty = searchQuery.trim() ? (
    <EmptyState
      icon={Building2}
      title={`No company matches “${searchQuery.trim()}”`}
      action={
        <Button variant="outline" size="sm" onClick={() => setSearchQuery("")}>
          Clear search
        </Button>
      }
    />
  ) : (
    <EmptyState icon={Building2} title="No companies yet">
      Add the first one, or import a list you already have.
    </EmptyState>
  );

  return (
    <div className="space-y-3">
      <ListToolbar
        left={
          <ToolbarSearch
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Search companies…"
            label="Search companies"
          />
        }
        right={
          <>
            {view === "gallery" ? (
              <SortMenu options={SORT_OPTIONS} sortKey={sortKey} direction={sortDirection} onSort={toggleSort} />
            ) : null}
            {switcher}
            <CompanyDrawer />
          </>
        }
      />

      {/* This was labelled "Cust. Acquisition Cost" over summary.average, which is the mean
          pipeline value per company -- not an acquisition cost, which nothing here measures.
          The rose badge beside it rendered the count of lost companies as a percentage,
          floored at 1 so it was never zero. Same component and same shape as Leads and
          Contacts now. */}
      <StatsStrip
        loading={isLoading}
        headlineLabel="Total pipeline value"
        headline={formatTotals(summary.total)}
        headlineSuffix={`across ${count(rows.length, "company")}`}
        badge={
          summary.wonCount > 0
            ? { text: `${summary.wonCount} won`, tone: "positive" }
            : summary.lostCount > 0
              ? { text: `${summary.lostCount} lost`, tone: "negative" }
              : undefined
        }
        emphasisLabel="Highest value"
        tiles={summary.industries.map((industry, index) => ({
          label: industry.name,
          value: formatTotals(industry.totals),
          hint: `${count(industry.count, "company")}${industry.pct === null ? "" : ` · ${industry.pct}% of pipeline`}`,
          emphasis: index === 0,
        }))}
      />

      {view === "gallery" ? (
        <CompaniesGallery companies={pagination.pageRows} loading={isLoading} error={error} onRetry={retry} empty={empty} />
      ) : (
        <DataTable
          rows={pagination.pageRows}
          columns={COLUMNS}
          isLoading={isLoading}
          error={error}
          onRetry={retry}
          emptyMessage={empty}
          sortKey={sortKey}
          sortDirection={sortDirection}
          onSort={toggleSort}
          selection={selection}
          selectionNoun="companies"
          rowLabel={(c) => c.name}
        />
      )}

      {view === "list" ? <DeleteOnlyBulkActions kind="companies" noun="company" selection={selection} /> : null}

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
