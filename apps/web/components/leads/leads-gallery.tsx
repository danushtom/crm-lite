"use client";

import { Badge, cn, fieldLabel } from "@dracara/ui";
import { formatDistanceToNow } from "date-fns";
import { Building, Calendar, Target, User } from "lucide-react";
import type { ReactNode } from "react";
import type { LeadListRow } from "@/app/(app)/leads/page";
import { GalleryCard, GalleryGrid } from "@/components/shared/gallery";
import { parseDate } from "@/lib/format";
import { formatMoney } from "@/lib/money";
import { stageBadge } from "@/lib/stages";

export function LeadsGallery({
  leads,
  ...state
}: {
  leads: LeadListRow[];
  loading?: boolean;
  error?: Error | null;
  onRetry?: () => void;
  empty: ReactNode;
}) {
  return (
    <GalleryGrid rows={leads} {...state}>
      {(lead, index) => (
        <GalleryCard key={lead.id} href={`/leads/${lead.id}`} index={index}>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="truncate font-semibold text-foreground">{lead.projectType}</h3>
              <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                <Building className="h-3 w-3 shrink-0" aria-hidden /> <span className="truncate">{lead.companyName}</span>
              </p>
            </div>
            <Badge className={cn("shrink-0 px-2 py-0.5 text-[10px]", stageBadge(lead.rawStage))}>{lead.stage}</Badge>
          </div>

          <div className="my-4 grid grid-cols-2 gap-2">
            <div>
              <p className={fieldLabel}>Score</p>
              <p className="mt-1 flex items-center gap-1.5 text-sm font-semibold tabular-nums">
                <Target
                  aria-hidden
                  className={cn(
                    "h-3.5 w-3.5",
                    lead.score >= 80 ? "text-emerald-500" : lead.score >= 50 ? "text-amber-500" : "text-muted-foreground"
                  )}
                />
                {lead.score}
              </p>
            </div>
            <div>
              <p className={fieldLabel}>Value</p>
              <p className="mt-1 text-sm font-semibold tabular-nums">
                {lead.value > 0 ? formatMoney(lead.value, lead.currency, { compact: true }) : "—"}
              </p>
            </div>
          </div>

          <div className="mt-auto flex items-center justify-between gap-2 border-t border-border/50 pt-3 text-xs text-muted-foreground">
            <span className="flex min-w-0 items-center gap-1">
              <User className="h-3.5 w-3.5 shrink-0" aria-hidden /> <span className="truncate">{lead.contactName}</span>
            </span>
            <span className="flex shrink-0 items-center gap-1 text-[11px]">
              <Calendar className="h-3 w-3" aria-hidden />
              {lead.nextFollowup
                ? formatDistanceToNow(parseDate(lead.nextFollowup), { addSuffix: true })
                : "No follow-up"}
            </span>
          </div>
        </GalleryCard>
      )}
    </GalleryGrid>
  );
}
