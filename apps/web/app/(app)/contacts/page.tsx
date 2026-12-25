"use client";

import type { ContactRow, LeadWithOpportunities } from "@dracara/types";
import {
  Badge,
  Button,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Skeleton,
} from "@dracara/ui";
import { useQueryClient } from "@tanstack/react-query";
import { Mail, MoreHorizontal, Phone, Trash2, UsersRound } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { LogActivityDrawer } from "@/components/activities/log-activity-drawer";
import { ContactDrawer } from "@/components/contacts/contact-drawer";
import { ContactsGallery } from "@/components/contacts/contacts-gallery";
import { Avatar } from "@/components/shared/avatar";
import { DeleteOnlyBulkActions, useRowSelection } from "@/components/shared/bulk-actions";
import { DataTable, type Column } from "@/components/shared/data-table";
import { SortMenu } from "@/components/shared/gallery";
import { InlineEdit } from "@/components/shared/inline-edit";
import { ListToolbar, ToolbarSearch, useListView } from "@/components/shared/list-toolbar";
import { Segmented } from "@/components/shared/segmented";
import { EmptyState } from "@/components/shared/states";
import { StatsStrip } from "@/components/shared/stats-strip";
import { TablePagination } from "@/components/shared/table-pagination";
import { apiFetch } from "@/lib/api";
import { channelTone, contactChannel, hasAttribution } from "@/lib/attribution";
import { count } from "@/lib/format";
import { leadCurrency, leadStage, leadValue } from "@/lib/leads";
import { addTo, formatTotals, type CurrencyTotals } from "@/lib/money";
import { patchRowNow, removeRowsNow } from "@/lib/optimistic";
import { useAllContacts, useAllLeads, type ContactWithCompany } from "@/lib/queries";
import { RELATION_STAGES, relationBadge, relationStage, labelOf, type RelationStage } from "@/lib/stages";
import { useApiMutation } from "@/lib/use-api-mutation";
import { compareValues, usePagination, useSort } from "@/lib/use-table-controls";
import { useSearchText } from "@/lib/use-url-state";

type ContactSortKey = "name" | "company" | "role" | "stage" | "source";

const SORT_OPTIONS: { key: ContactSortKey; label: string }[] = [
  { key: "name", label: "Name" },
  { key: "company", label: "Company" },
  { key: "role", label: "Role" },
  { key: "stage", label: "Stage" },
  { key: "source", label: "Source" },
];

const STAGE_FILTERS = [
  { value: "all" as const, label: "All" },
  ...RELATION_STAGES.map((stage) => ({ value: stage, label: stage })),
];

export type ContactListRow = {
  id: string;
  contact: ContactWithCompany;
  name: string;
  company: string | null;
  role: string | null;
  stage: RelationStage;
  source: string | null;
  /**
   * The lead a contact's activity should attach to: the one they are the primary contact on,
   * otherwise any lead at their company. Activities belong to leads, not contacts, so without
   * one there is nothing to log against.
   */
  lead: LeadWithOpportunities | null;
};

type Edit = { contact: ContactWithCompany; patch: Partial<Pick<ContactRow, "role" | "email">> };

export default function ContactsPage() {
  const qc = useQueryClient();
  const { view, switcher } = useListView();
  const [searchQuery, setSearchQuery] = useSearchText();
  const [stageFilter, setStageFilter] = useState<RelationStage | "all">("all");
  const { sortKey, sortDirection, toggleSort } = useSort<ContactSortKey>("name", "asc");
  const [deleting, setDeleting] = useState<ContactListRow | null>(null);
  const [calling, setCalling] = useState<ContactListRow | null>(null);

  const { data: contacts = [], isLoading, error, refetch } = useAllContacts();
  const { data: leads = [] } = useAllLeads();

  const rows = useMemo<ContactListRow[]>(() => {
    // Looked up once per lead. This used to be worked out again for every contact, twice per
    // comparison while sorting by stage, which froze the page with a few thousand contacts.
    const asPrimary = new Map<string, LeadWithOpportunities>();
    const atCompany = new Map<string, LeadWithOpportunities>();
    for (const lead of leads) {
      if (lead.primary_contact_id && !asPrimary.has(lead.primary_contact_id)) asPrimary.set(lead.primary_contact_id, lead);
      if (!atCompany.has(lead.company_id)) atCompany.set(lead.company_id, lead);
    }
    return contacts.map((contact) => {
      const lead = asPrimary.get(contact.id) ?? atCompany.get(contact.company_id) ?? null;
      return {
        id: contact.id,
        contact,
        name: contact.full_name || "Unknown",
        company: contact.companies?.name ?? null,
        role: contact.role,
        stage: relationStage(lead ? leadStage(lead) : null),
        source: contact.source ? labelOf(contact.source) : null,
        lead,
      };
    });
  }, [contacts, leads]);

  const shown = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows
      .filter(
        (r) =>
          (stageFilter === "all" || r.stage === stageFilter) &&
          (!q || [r.name, r.company, r.role, r.contact.email].some((text) => (text ?? "").toLowerCase().includes(q)))
      )
      .sort((a, b) => compareValues(a[sortKey], b[sortKey], sortDirection));
  }, [rows, stageFilter, searchQuery, sortKey, sortDirection]);

  const pagination = usePagination(shown);
  const selectableIds = useMemo(() => shown.map((r) => r.id), [shown]);
  const selection = useRowSelection(selectableIds);

  const { mutate: save } = useApiMutation({
    errorTitle: "Could not save the contact",
    mutationFn: ({ contact, patch }: Edit) =>
      apiFetch<ContactRow>(`/contacts/${contact.id}`, {
        method: "PATCH",
        // Refused when somebody else changed the contact in the meantime, instead of
        // overwriting what they wrote.
        headers: { "If-Match": `"${contact.version}"` },
        body: JSON.stringify(patch),
      }),
    onMutate: ({ contact, patch }) => patchRowNow(qc, ["contacts"], contact.id, patch),
    // The next edit of the same contact needs its new version, and may come before the refresh.
    onSuccess: (saved) => patchRowNow(qc, ["contacts"], saved.id, { version: saved.version }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["contacts"] }),
  });

  const { mutate: remove } = useApiMutation({
    errorTitle: "Could not delete the contact",
    mutationFn: (row: ContactListRow) => apiFetch(`/contacts/${row.id}`, { method: "DELETE" }),
    onMutate: (row) => removeRowsNow(qc, ["contacts"], [row.id]),
    onSuccess: (_data, row) =>
      void toast.success(`${row.name} deleted`, { description: "You can bring it back from Recently deleted." }),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["contacts"] });
      qc.invalidateQueries({ queryKey: ["recently-deleted"] });
    },
  });

  const columns: Column<ContactListRow, ContactSortKey>[] = [
    {
      key: "name",
      header: "Name",
      sortKey: "name",
      skeleton: (
        <div className="flex items-center gap-2.5">
          <Skeleton className="h-8 w-8 rounded-full" />
          <Skeleton className="h-4 w-32" />
        </div>
      ),
      cell: (row) => (
        <Link
          href={`/contacts/${row.id}`}
          className="flex items-center gap-2.5 text-[13px] font-semibold text-foreground underline-offset-2 hover:underline"
        >
          <Avatar name={row.name} src={row.contact.avatar_url} />
          {row.name}
        </Link>
      ),
    },
    {
      key: "company",
      header: "Company",
      sortKey: "company",
      skeletonWidth: "w-28",
      cell: (row) =>
        row.company ? (
          <Link
            href={`/companies/${row.contact.company_id}`}
            className="text-[13px] font-medium text-foreground underline-offset-2 hover:underline"
          >
            {row.company}
          </Link>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      key: "role",
      header: "Role",
      sortKey: "role",
      cell: (row) => (
        <InlineEdit
          value={row.role}
          label={`Role of ${row.name}`}
          placeholder="Add a role"
          maxLength={120}
          onSave={(role) => save({ contact: row.contact, patch: { role } })}
        />
      ),
    },
    {
      key: "stage",
      header: "Stage",
      sortKey: "stage",
      skeleton: <Skeleton className="h-5 w-20 rounded-full" />,
      cell: (row) => <Badge className={`font-medium ${relationBadge(row.stage)}`}>{row.stage}</Badge>,
    },
    {
      key: "source",
      header: "Source",
      sortKey: "source",
      skeletonWidth: "w-20",
      className: "text-[13px] text-muted-foreground",
      cell: (row) => row.source ?? "—",
    },
    {
      key: "email",
      header: "Email",
      skeletonWidth: "w-36",
      cell: (row) => (
        <InlineEdit
          type="email"
          value={row.contact.email}
          label={`Email of ${row.name}`}
          placeholder="Add an email"
          onSave={(email) => save({ contact: row.contact, patch: { email } })}
          className="min-w-44"
        />
      ),
    },
    {
      key: "actions",
      header: <span className="sr-only">Actions</span>,
      className: "w-10 text-right",
      skeleton: <Skeleton className="ml-auto h-7 w-7 rounded-full" />,
      cell: (row) => (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label={`Actions for ${row.name}`}
              className="inline-flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 active:scale-90 data-[state=open]:bg-muted data-[state=open]:opacity-100 md:opacity-0 md:group-hover:opacity-100"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuItem
              disabled={!row.contact.email}
              onSelect={() => {
                window.location.href = `mailto:${row.contact.email}`;
              }}
            >
              <Mail className="h-3.5 w-3.5" />
              Send email
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={!row.lead}
              title={row.lead ? undefined : "A call is logged against a lead; this contact has none."}
              onSelect={() => setCalling(row)}
            >
              <Phone className="h-3.5 w-3.5" />
              Log call
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="text-destructive focus:bg-destructive/10 focus:text-destructive"
              onSelect={() => setDeleting(row)}
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ),
    },
  ];

  const summary = useMemo(() => {
    // Grouped by acquisition channel -- where each contact actually came from. Grouping on the
    // raw `source` enum put everything in one "unspecified" bucket, because source is optional
    // and almost never set by hand; grouping on raw utm_source scatters one channel across
    // four cards, since the same Meta click arrives as facebook / fb / ig / instagram. See
    // lib/attribution.ts, which mirrors the server-side mapping.
    const byChannel = new Map<string, { count: number; totals: CurrencyTotals; campaigns: Set<string> }>();
    let attributed = 0;
    for (const { contact, lead } of rows) {
      if (hasAttribution(contact)) attributed += 1;
      const channel = contactChannel(contact);
      const entry = byChannel.get(channel) ?? { count: 0, totals: {}, campaigns: new Set<string>() };
      entry.count += 1;
      // Only count a deal's value once, against the contact actually leading it.
      if (lead?.primary_contact_id === contact.id) addTo(entry.totals, leadValue(lead), leadCurrency(lead));
      if (contact.utm_campaign) entry.campaigns.add(contact.utm_campaign);
      byChannel.set(channel, entry);
    }
    return {
      attributed,
      companies: new Set(rows.map((r) => r.contact.company_id)).size,
      channels: [...byChannel.entries()]
        .map(([name, entry]) => ({ name, ...entry, pct: Math.round((entry.count / rows.length) * 100) }))
        // Ordered by headcount, which is the question this card answers: where most contacts
        // came from. Sorting by value instead pushed a one-contact channel that happened to sit
        // on a large deal to the front and dropped a channel with twice the contacts off the
        // end of the four tiles entirely.
        .sort((a, b) => b.count - a.count)
        .slice(0, 4),
    };
  }, [rows]);

  const isFiltered = stageFilter !== "all" || searchQuery.trim() !== "";
  const empty = isFiltered ? (
    <EmptyState
      icon={UsersRound}
      title="No contact matches"
      action={
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setStageFilter("all");
            setSearchQuery("");
          }}
        >
          Show all contacts
        </Button>
      }
    />
  ) : (
    <EmptyState icon={UsersRound} title="No contacts yet">
      Add the first one, or import a list you already have.
    </EmptyState>
  );
  const problem = contacts.length ? null : error;

  return (
    <div className="space-y-3">
      <ListToolbar
        left={
          <>
            <ToolbarSearch
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder="Name, company, role or email…"
              label="Search contacts"
            />
            <Segmented label="Stage" value={stageFilter} segments={STAGE_FILTERS} onChange={setStageFilter} />
          </>
        }
        right={
          <>
            {view === "gallery" ? (
              <SortMenu options={SORT_OPTIONS} sortKey={sortKey} direction={sortDirection} onSort={toggleSort} />
            ) : null}
            {switcher}
            <ContactDrawer />
          </>
        }
      />

      {/* This headline read "Cust. Acquisition Cost -- $462.72 average, -4%", all three
          numbers literals. Nothing measures acquisition cost. What the page can answer
          truthfully is where these contacts came from, which is the same question one card
          over from the pipeline value on Leads. */}
      <StatsStrip
        loading={isLoading}
        headlineLabel="Contacts"
        headline={String(rows.length)}
        headlineSuffix={`across ${count(summary.companies, "company")}`}
        badge={summary.attributed > 0 ? { text: `${summary.attributed} attributed`, tone: "positive" } : undefined}
        emphasisLabel="Most contacts"
        tiles={summary.channels.map((channel, index) => ({
          label: channel.name,
          value: String(channel.count),
          tone: channelTone(channel.name),
          hint: [
            `${channel.pct}% of contacts`,
            Object.keys(channel.totals).length ? formatTotals(channel.totals) : null,
            channel.campaigns.size ? count(channel.campaigns.size, "campaign") : null,
          ]
            .filter(Boolean)
            .join(" · "),
          emphasis: index === 0,
        }))}
      />

      {view === "gallery" ? (
        <ContactsGallery
          contacts={pagination.pageRows}
          loading={isLoading}
          error={problem}
          onRetry={() => void refetch()}
          empty={empty}
        />
      ) : (
        <DataTable
          rows={pagination.pageRows}
          columns={columns}
          isLoading={isLoading}
          error={problem}
          onRetry={() => void refetch()}
          emptyMessage={empty}
          sortKey={sortKey}
          sortDirection={sortDirection}
          onSort={toggleSort}
          selection={selection}
          selectionNoun="contacts"
          rowLabel={(row) => row.name}
          minWidth="min-w-[1020px]"
        />
      )}

      {view === "list" ? <DeleteOnlyBulkActions kind="contacts" noun="contact" selection={selection} /> : null}

      <TablePagination
        page={pagination.page}
        pageCount={pagination.pageCount}
        pageSize={pagination.pageSize}
        total={pagination.total}
        onPageChange={pagination.setPage}
        onPageSizeChange={pagination.setPageSize}
      />

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Delete ${deleting?.name ?? "this contact"}?`}
        description="They disappear from every list. You can bring them back from Recently deleted."
        action="Delete contact"
        onConfirm={() => {
          if (deleting) remove(deleting);
          setDeleting(null);
        }}
      />
      {/* Outside the menu that opens it: inside, it was thrown away as soon as the menu closed. */}
      {calling?.lead ? (
        <LogActivityDrawer
          key={calling.id}
          leadId={calling.lead.id}
          type="call"
          title="Log a call"
          open
          onOpenChange={(open) => !open && setCalling(null)}
        />
      ) : null}
    </div>
  );
}
