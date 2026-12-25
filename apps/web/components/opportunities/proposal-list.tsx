"use client";

import type { ProposalDocStatus, ProposalRow } from "@dracara/types";
import { Badge, Button, cn, enter, stagger } from "@dracara/ui";
import { ExternalLink, FileText, Pencil } from "lucide-react";
import { ProposalDrawer } from "@/components/opportunities/proposal-drawer";
import { externalHref, formatDate } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { labelOf } from "@/lib/stages";

const STATUS: Record<ProposalDocStatus, string> = {
  draft: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
  sent: "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300",
  under_review: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-200",
  accepted: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300",
  rejected: "bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300",
};

export function ProposalList({
  opportunityId,
  proposals,
  currency,
}: {
  opportunityId: string;
  proposals: ProposalRow[];
  currency: string;
}) {
  return (
    <ul className="space-y-2">
      {proposals.map((p, index) => {
        const links = (
          [
            ["Document", p.file_url],
            ["Figma", p.figma_url],
            ["GitHub", p.github_url],
            ["Loom", p.loom_url],
          ] as const
        ).filter(([, url]) => url);
        return (
          <li
            key={p.id}
            className={cn("flex flex-wrap items-center gap-3 rounded-xl border border-border/70 bg-card p-3 transition-[border-color,box-shadow] duration-200 hover:border-primary/30 hover:shadow-md", enter)}
            style={stagger(index)}
          >
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-[#0B7FB3]/10 text-[#0B7FB3]">
              <FileText className="h-5 w-5" aria-hidden />
            </span>
            <div className="min-w-0 flex-1 basis-48">
              <p className="truncate text-sm font-semibold">
                v{p.version} · {p.title}
              </p>
              {/* A proposal without a price says so. It used to read "$0". */}
              <p className="mt-0.5 text-xs text-muted-foreground">
                {formatDate(p.created_at)} · {p.quoted_price == null ? "No price yet" : formatMoney(p.quoted_price, currency)}
              </p>
            </div>
            <Badge className={cn("font-medium", STATUS[p.status])}>{labelOf(p.status)}</Badge>
            <div className="flex items-center gap-1">
              {links.map(([name, url]) => (
                <Button key={name} variant="ghost" size="sm" asChild>
                  <a href={externalHref(url!)} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="h-3.5 w-3.5" />
                    {name}
                  </a>
                </Button>
              ))}
              <ProposalDrawer
                opportunityId={opportunityId}
                proposal={p}
                trigger={
                  <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Edit ${p.title}`}>
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                }
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
