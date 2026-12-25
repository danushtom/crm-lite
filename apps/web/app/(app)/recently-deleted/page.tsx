"use client";

import { Badge, Button, Card, CardContent, Skeleton, cn, enter, stagger } from "@dracara/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArchiveRestore } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { toast } from "sonner";
import { BackLink } from "@/components/shared/record";
import { EmptyState, ErrorState } from "@/components/shared/states";
import { TabBar } from "@/components/shared/tab-bar";
import { apiFetch, apiPage, type Page } from "@/lib/api";
import { changeNow } from "@/lib/optimistic";
import { useApiMutation } from "@/lib/use-api-mutation";
import { writeParams } from "@/lib/use-url-state";

type Kind = "leads" | "opportunities" | "contacts" | "companies";

type DeletedRecord = {
  id: string;
  label: string;
  detail: string | null;
  deleted_at: string;
  deleted_by_name: string | null;
  blocked_by: "company" | "contact" | "lead" | null;
};

const TABS: { kind: Kind; label: string; singular: string }[] = [
  { kind: "leads", label: "Leads", singular: "lead" },
  { kind: "opportunities", label: "Opportunities", singular: "opportunity" },
  { kind: "contacts", label: "Contacts", singular: "contact" },
  { kind: "companies", label: "Companies", singular: "company" },
];

/** Which tab holds the parent a blocked record is waiting on. */
const PARENT_TAB: Record<NonNullable<DeletedRecord["blocked_by"]>, Kind> = {
  company: "companies",
  contact: "contacts",
  lead: "leads",
};

const PAGE_SIZE = 50;

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

export default function RecentlyDeletedPage() {
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full" />}>
      <RecentlyDeleted />
    </Suspense>
  );
}

function RecentlyDeleted() {
  const params = useSearchParams();
  const kind = (TABS.find((t) => t.kind === params.get("kind"))?.kind ?? "leads") as Kind;
  const tab = TABS.find((t) => t.kind === kind)!;
  const [page, setPage] = useState(0);
  const qc = useQueryClient();

  const key = ["recently-deleted", kind, page];
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: key,
    queryFn: () => apiPage<DeletedRecord>(`/recently-deleted?kind=${kind}&limit=${PAGE_SIZE}&offset=${page * PAGE_SIZE}`),
  });

  const restore = useApiMutation({
    mutationFn: (record: DeletedRecord) =>
      apiFetch(`/recently-deleted/${kind}/${record.id}/restore`, { method: "POST" }),
    onMutate: (record) =>
      changeNow<Page<DeletedRecord>>(qc, key, (shown) => ({
        ...shown,
        items: shown.items.filter((r) => r.id !== record.id),
      })),
    onSuccess: (_data, record) => void toast.success(`Restored ${record.label}`),
    onSettled: () => {
      // The record reappears in its own lists, and anything waiting on it may now be restorable.
      qc.invalidateQueries({ queryKey: ["recently-deleted"] });
      qc.invalidateQueries({ queryKey: [kind] });
    },
    errorTitle: "Could not restore",
  });

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <BackLink href="/settings">Settings</BackLink>
        <p className="text-sm text-muted-foreground">
          Deleted records are kept and can be restored here. You see what you would have been allowed to delete.
        </p>
      </div>

      <TabBar
        label="Record type"
        tabs={TABS.map((t) => ({ key: t.kind, label: t.label }))}
        active={kind}
        onSelect={(next) => {
          setPage(0);
          writeParams({ kind: next }, "replace");
        }}
      />

      {isLoading ? (
        <Card className="divide-y divide-border/60" aria-busy aria-label="Loading">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center justify-between px-4 py-3">
              <div className="space-y-2">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-3 w-56" />
              </div>
              <Skeleton className="h-8 w-24 rounded-full" />
            </div>
          ))}
        </Card>
      ) : error && !data ? (
        <Card>
          <ErrorState error={error} what={`deleted ${tab.label.toLowerCase()}`} onRetry={() => void refetch()} />
        </Card>
      ) : !data?.items.length ? (
        <Card>
          <EmptyState icon={ArchiveRestore} title={page === 0 ? `No deleted ${tab.label.toLowerCase()}` : "No more"} />
        </Card>
      ) : (
        <Card>
          <CardContent className="p-0">
            <ul className="divide-y divide-border/60">
              {data.items.map((record, index) => {
                return (
                  <li key={record.id} className={cn("flex flex-wrap items-center gap-3 px-4 py-3", enter)} style={stagger(index)}>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{record.label}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {[record.detail, `Deleted ${when(record.deleted_at)}`, record.deleted_by_name ? `by ${record.deleted_by_name}` : null]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                    {record.blocked_by ? (
                      <Link
                        href={`/recently-deleted?kind=${PARENT_TAB[record.blocked_by]}`}
                        onClick={() => setPage(0)}
                        className="text-xs"
                        title={`Its ${record.blocked_by} is deleted too. Restore that first.`}
                      >
                        <Badge variant="secondary">Restore its {record.blocked_by} first</Badge>
                      </Link>
                    ) : (
                      <Button size="sm" variant="outline" onClick={() => restore.mutate(record)}>
                        <ArchiveRestore className="h-3.5 w-3.5" />
                        Restore
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      )}

      {data && (page > 0 || data.page.has_more) ? (
        <div className="flex justify-between">
          <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
            Newer
          </Button>
          <Button variant="outline" size="sm" disabled={!data.page.has_more} onClick={() => setPage((p) => p + 1)}>
            Older
          </Button>
        </div>
      ) : null}
    </div>
  );
}
