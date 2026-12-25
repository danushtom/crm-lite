"use client";

import { Badge, cn, fieldLabel } from "@dracara/ui";
import { Briefcase, Users } from "lucide-react";
import type { ReactNode } from "react";
import type { CompanyListRow } from "@/app/(app)/companies/page";
import { Avatar } from "@/components/shared/avatar";
import { GalleryCard, GalleryGrid } from "@/components/shared/gallery";
import { count } from "@/lib/format";
import { formatTotals } from "@/lib/money";
import { relationBadge } from "@/lib/stages";

export function CompaniesGallery({
  companies,
  ...state
}: {
  companies: CompanyListRow[];
  loading?: boolean;
  error?: Error | null;
  onRetry?: () => void;
  empty: ReactNode;
}) {
  return (
    <GalleryGrid rows={companies} {...state}>
      {(company, index) => (
        <GalleryCard key={company.id} href={`/companies/${company.id}`} index={index}>
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 items-center gap-3">
              <Avatar name={company.name} square className="h-10 w-10 text-sm" />
              <div className="min-w-0">
                <h3 className="truncate font-semibold text-foreground">{company.name}</h3>
                <p className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Briefcase className="h-3 w-3 shrink-0" aria-hidden />
                  <span className="truncate">{company.industry || "Unspecified"}</span>
                </p>
              </div>
            </div>
            <Badge className={cn("shrink-0 px-2 py-0.5 text-[10px]", relationBadge(company.stage))}>{company.stage}</Badge>
          </div>

          <div className="my-4 grid grid-cols-2 gap-2">
            <div>
              <p className={fieldLabel}>Pipeline value</p>
              <p className="mt-1 text-sm font-semibold tabular-nums">
                {company.value > 0 ? formatTotals(company.totals) : "—"}
              </p>
            </div>
            <div>
              <p className={fieldLabel}>People</p>
              <p className="mt-1 flex items-center gap-1.5 text-sm font-semibold">
                <Users className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                {count(company.contactsCount, "contact")}
              </p>
            </div>
          </div>

          <div className="mt-auto flex items-center gap-2 border-t border-border/50 pt-3">
            {company.contactsCount ? <Avatar name={company.contactName} className="h-6 w-6 text-[9px]" /> : null}
            <p className="min-w-0 truncate text-xs text-muted-foreground">
              <span className="font-medium text-foreground">{company.contactName}</span>
              {company.contactRole ? ` · ${company.contactRole}` : null}
            </p>
          </div>
        </GalleryCard>
      )}
    </GalleryGrid>
  );
}
