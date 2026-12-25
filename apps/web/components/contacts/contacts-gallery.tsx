"use client";

import { Badge, cn } from "@dracara/ui";
import { Building2, Mail, Phone, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { ContactListRow } from "@/app/(app)/contacts/page";
import { Avatar } from "@/components/shared/avatar";
import { GalleryCard, GalleryGrid } from "@/components/shared/gallery";
import { relationBadge } from "@/lib/stages";

function Line({ icon: Icon, text, missing }: { icon: LucideIcon; text: string | null; missing: string }) {
  return (
    <p className={cn("flex items-center gap-2 text-sm", text ? "text-foreground" : "text-muted-foreground")}>
      <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="truncate">{text || missing}</span>
    </p>
  );
}

export function ContactsGallery({
  contacts,
  ...state
}: {
  contacts: ContactListRow[];
  loading?: boolean;
  error?: Error | null;
  onRetry?: () => void;
  empty: ReactNode;
}) {
  return (
    <GalleryGrid rows={contacts} {...state}>
      {(row, index) => (
        // The cards of leads and companies could be opened; these could not.
        <GalleryCard key={row.id} href={`/contacts/${row.id}`} index={index}>
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 items-center gap-3">
              <Avatar name={row.name} src={row.contact.avatar_url} className="h-10 w-10 text-sm" />
              <div className="min-w-0">
                <h3 className="truncate font-semibold text-foreground">{row.name}</h3>
                <p className="truncate text-xs text-muted-foreground">{row.role || "No role"}</p>
              </div>
            </div>
            <Badge className={cn("shrink-0 px-2 py-0.5 text-[10px]", relationBadge(row.stage))}>{row.stage}</Badge>
          </div>
          <div className="mt-4 space-y-2">
            <Line icon={Building2} text={row.company} missing="No company" />
            <Line icon={Mail} text={row.contact.email} missing="No email" />
            <Line icon={Phone} text={row.contact.phone} missing="No phone" />
          </div>
          {row.source ? (
            <p className="mt-auto pt-4 text-[11px] text-muted-foreground">
              From <span className="font-medium text-foreground">{row.source}</span>
            </p>
          ) : null}
        </GalleryCard>
      )}
    </GalleryGrid>
  );
}
