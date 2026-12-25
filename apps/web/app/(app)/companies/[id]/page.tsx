"use client";

import type { ContactRow, LeadWithOpportunities } from "@dracara/types";
import { Badge, Button, Card, Skeleton } from "@dracara/ui";
import { useQuery } from "@tanstack/react-query";
import { Briefcase, Building2, Globe, Layers, Linkedin, MapPin, Trophy, Users, Wallet } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo } from "react";
import { CompanyDrawer } from "@/components/companies/company-drawer";
import { CompanyResearchPanel } from "@/components/companies/company-research-panel";
import { Avatar } from "@/components/shared/avatar";
import { CountUp } from "@/components/shared/count";
import { DataTable, type Column } from "@/components/shared/data-table";
import { KpiCard } from "@/components/shared/kpi-card";
import { PageSection } from "@/components/shared/page-section";
import { BackLink, Meta, RecordHero, RecordHeroSkeleton } from "@/components/shared/record";
import { EmptyState, ErrorState } from "@/components/shared/states";
import { apiListAll } from "@/lib/api";
import { externalHref, formatDate } from "@/lib/format";
import { leadCurrency, leadStage, leadValue } from "@/lib/leads";
import { addTo, formatMoney, formatTotals, type CurrencyTotals } from "@/lib/money";
import { useAllLeads } from "@/lib/queries";
import { useCompany } from "@/lib/records";
import { relationStage, stageBadge, labelOf } from "@/lib/stages";

const CONTACT_COLUMNS: Column<ContactRow>[] = [
  {
    key: "name",
    header: "Name",
    skeleton: (
      <div className="flex items-center gap-2.5">
        <Skeleton className="h-8 w-8 rounded-full" />
        <Skeleton className="h-4 w-32" />
      </div>
    ),
    cell: (contact) => (
      <div className="flex items-center gap-2.5">
        <Link
          href={`/contacts/${contact.id}`}
          className="flex items-center gap-2.5 text-[13px] font-semibold text-foreground underline-offset-2 hover:underline"
        >
          <Avatar name={contact.full_name} src={contact.avatar_url} />
          {contact.full_name || "Unknown"}
        </Link>
        {contact.is_primary ? (
          <Badge variant="secondary" className="text-[10px]">
            Primary
          </Badge>
        ) : null}
      </div>
    ),
  },
  { key: "role", header: "Role", className: "text-muted-foreground", cell: (contact) => contact.role || "—" },
  {
    key: "email",
    header: "Email",
    skeletonWidth: "w-48",
    className: "text-muted-foreground",
    cell: (contact) =>
      contact.email ? (
        <a href={`mailto:${contact.email}`} className="hover:text-foreground hover:underline">
          {contact.email}
        </a>
      ) : (
        "—"
      ),
  },
  {
    key: "phone",
    header: "Phone",
    className: "tabular-nums text-muted-foreground",
    cell: (contact) =>
      contact.phone ? (
        <a href={`tel:${contact.phone.replace(/\s/g, "")}`} className="hover:text-foreground hover:underline">
          {contact.phone}
        </a>
      ) : (
        "—"
      ),
  },
];

const LEAD_COLUMNS: Column<LeadWithOpportunities>[] = [
  {
    key: "type",
    header: "Project",
    cell: (lead) => (
      <Link href={`/leads/${lead.id}`} className="text-[13px] font-semibold text-foreground underline-offset-2 hover:underline">
        {labelOf(lead.project_type)}
      </Link>
    ),
  },
  {
    key: "stage",
    header: "Stage",
    skeleton: <Skeleton className="h-5 w-24 rounded-full" />,
    cell: (lead) => <Badge className={`font-medium ${stageBadge(leadStage(lead))}`}>{labelOf(leadStage(lead))}</Badge>,
  },
  { key: "source", header: "Source", className: "text-muted-foreground", cell: (lead) => labelOf(lead.lead_source) },
  {
    key: "value",
    header: "Value",
    skeletonWidth: "w-20",
    className: "font-medium tabular-nums",
    cell: (lead) => (leadValue(lead) ? formatMoney(leadValue(lead), leadCurrency(lead)) : "—"),
  },
  {
    key: "followup",
    header: "Next follow-up",
    skeletonWidth: "w-24",
    className: "text-muted-foreground",
    cell: (lead) => formatDate(lead.next_followup_date),
  },
];

const whole = (n: number) => String(Math.round(n));

/**
 * A company, its people and its deals.
 *
 * This route did not exist. The companies gallery linked every card at `/companies/{id}` and
 * every one of those cards 404ed, and the list view had no way into a company at all -- so the
 * only thing you could do with a company was edit its fields in a drawer.
 */
export default function CompanyDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { data: company, error, refetch } = useCompany(id);
  const contacts = useQuery({
    queryKey: ["contacts", "by-company", id],
    queryFn: () => apiListAll<ContactRow>(`/contacts?company_id=${id}`),
  });
  const leadsQuery = useAllLeads();
  const leads = useMemo(() => (leadsQuery.data ?? []).filter((lead) => lead.company_id === id), [leadsQuery.data, id]);

  const { open, won } = useMemo(() => {
    const totals: CurrencyTotals = {};
    let wonCount = 0;
    for (const lead of leads) {
      const stage = relationStage(leadStage(lead));
      if (stage === "Won") wonCount += 1;
      // A lead with no pursuit yet has no stage at all, so it counts as open.
      else if (stage !== "Lost") addTo(totals, leadValue(lead), leadCurrency(lead));
    }
    return { open: totals, won: wonCount };
  }, [leads]);

  return (
    <div className="space-y-4 pb-8">
      <BackLink href="/companies">All companies</BackLink>

      {error && !company ? (
        <Card>
          <ErrorState error={error} what="this company" onRetry={() => void refetch()} />
        </Card>
      ) : (
        <>
          {company ? (
            <RecordHero
              kind="Company"
              title={company.name}
              avatar={{ name: company.name, src: company.logo_url }}
              badges={company.segment ? <Badge variant="secondary">{labelOf(company.segment)}</Badge> : null}
              meta={
                <>
                  {company.industry ? <Meta icon={Building2}>{company.industry}</Meta> : null}
                  {company.location ? <Meta icon={MapPin}>{company.location}</Meta> : null}
                  {company.size ? <Meta icon={Users}>{company.size} people</Meta> : null}
                </>
              }
              actions={
                <>
                  <CompanyDrawer company={company} />
                  {company.website ? (
                    <Button variant="outline" size="sm" asChild>
                      <a href={externalHref(company.website)} target="_blank" rel="noopener noreferrer">
                        <Globe className="h-3.5 w-3.5" /> Website
                      </a>
                    </Button>
                  ) : null}
                  {company.linkedin_url ? (
                    <Button variant="outline" size="sm" asChild>
                      <a href={externalHref(company.linkedin_url)} target="_blank" rel="noopener noreferrer">
                        <Linkedin className="h-3.5 w-3.5" /> LinkedIn
                      </a>
                    </Button>
                  ) : null}
                </>
              }
            />
          ) : (
            <RecordHeroSkeleton actions />
          )}

          {/* Renders nothing unless web research is configured (EXA_API_KEY). */}
          <CompanyResearchPanel companyId={id} />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard label="Contacts" icon={Users} loading={contacts.isLoading} value={<CountUp value={contacts.data?.length ?? 0} format={whole} />} />
            <KpiCard label="Leads" icon={Briefcase} loading={leadsQuery.isLoading} value={<CountUp value={leads.length} format={whole} />} />
            <KpiCard
              label="Open value"
              icon={Wallet}
              loading={leadsQuery.isLoading}
              value={Object.keys(open).length ? formatTotals(open) : "—"}
              hint="Without won and lost"
            />
            <KpiCard label="Won" icon={Trophy} loading={leadsQuery.isLoading} value={<CountUp value={won} format={whole} />} />
          </div>

          <PageSection title="People" description="Everyone on record at this company.">
            <DataTable
              rows={contacts.data ?? []}
              columns={CONTACT_COLUMNS}
              isLoading={contacts.isLoading}
              error={contacts.data ? null : contacts.error}
              onRetry={() => void contacts.refetch()}
              emptyMessage={<EmptyState icon={Users} title="Nobody here yet" className="py-6" />}
              minWidth="min-w-[720px]"
              skeletonRows={3}
            />
          </PageSection>

          <PageSection title="Deals" description="Every lead opened against this company.">
            <DataTable
              rows={leads}
              columns={LEAD_COLUMNS}
              isLoading={leadsQuery.isLoading}
              error={leadsQuery.data ? null : leadsQuery.error}
              onRetry={() => void leadsQuery.refetch()}
              emptyMessage={<EmptyState icon={Layers} title="No leads yet" className="py-6" />}
              minWidth="min-w-[720px]"
              skeletonRows={3}
            />
          </PageSection>
        </>
      )}
    </div>
  );
}
