"use client";

import { Button, Skeleton } from "@dracara/ui";
import { formatDistanceToNow, parseISO } from "date-fns";
import { Clock, FileText, Percent, Plus, RefreshCcw, Terminal, Wallet } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ProposalDrawer } from "@/components/opportunities/proposal-drawer";
import { ProposalList } from "@/components/opportunities/proposal-list";
import { KpiCard } from "@/components/shared/kpi-card";
import { Chance, Section } from "@/components/shared/record";
import { EmptyState } from "@/components/shared/states";
import { count, formatDate } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { useOpportunity } from "@/lib/records";

export default function OpportunityOverview() {
  const { id } = useParams<{ id: string }>();
  const { data: opp } = useOpportunity(id);
  const proposals = opp?.proposals ?? [];
  const notes = [
    ["Tech stack", opp?.tech_stack],
    ["Architecture", opp?.architecture_notes],
    ["Requirements", opp?.requirements_doc],
  ] as const;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Quoted value"
          icon={Wallet}
          loading={!opp}
          value={opp?.quoted_value == null ? "No price yet" : formatMoney(opp.quoted_value, opp.currency)}
        />
        <KpiCard
          label="Win probability"
          icon={Percent}
          loading={!opp}
          value={`${opp?.deal_probability ?? 0}%`}
          hint={<Chance value={opp?.deal_probability ?? 0} />}
        />
        <KpiCard
          label="Estimated time"
          icon={Clock}
          loading={!opp}
          value={opp?.timeline_weeks ? count(opp.timeline_weeks, "week") : "Not set"}
        />
        {/* "Next step: Review Proposal v1" stood here, also for deals without a proposal. */}
        <KpiCard
          label="Last change"
          icon={RefreshCcw}
          loading={!opp}
          value={opp ? formatDate(opp.updated_at) : ""}
          hint={opp ? formatDistanceToNow(parseISO(opp.updated_at), { addSuffix: true }) : undefined}
        />
      </div>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        <Section
          icon={FileText}
          title="Proposals"
          action={
            <ProposalDrawer
              opportunityId={id}
              trigger={
                <Button size="sm" variant="ghost">
                  <Plus className="h-3.5 w-3.5" />
                  New version
                </Button>
              }
            />
          }
        >
          {!opp ? (
            <Skeleton className="h-16 w-full rounded-xl" />
          ) : proposals.length === 0 ? (
            <EmptyState title="No proposal yet" className="py-6" />
          ) : (
            <ProposalList opportunityId={id} proposals={proposals} currency={opp.currency} />
          )}
        </Section>

        <Section
          icon={Terminal}
          title="Technical notes"
          action={
            <Button size="sm" variant="ghost" asChild>
              <Link href={`/opportunities/${id}/notes`}>Edit</Link>
            </Button>
          }
        >
          {!opp ? (
            <div className="space-y-3">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-4/5" />
            </div>
          ) : notes.every(([, text]) => !text?.trim()) ? (
            <EmptyState title="Nothing written down yet" className="py-6" />
          ) : (
            <dl className="space-y-4 text-sm">
              {notes
                .filter(([, text]) => text?.trim())
                .map(([label, text]) => (
                  <div key={label}>
                    <dt className="text-xs text-muted-foreground">{label}</dt>
                    <dd className="mt-0.5 whitespace-pre-wrap leading-relaxed">{text}</dd>
                  </div>
                ))}
            </dl>
          )}
        </Section>
      </div>
    </div>
  );
}
