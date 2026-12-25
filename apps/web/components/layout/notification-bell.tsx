"use client";

import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Skeleton,
  cn,
} from "@dracara/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNow, parseISO } from "date-fns";
import { Bell, BellOff } from "lucide-react";
import { EmptyState, ErrorState } from "@/components/shared/states";
import { Pop } from "@/components/shared/count";
import { apiFetch, apiList } from "@/lib/api";
import { changeNow } from "@/lib/optimistic";
import { useApiMutation } from "@/lib/use-api-mutation";

type NotificationRow = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  read_at: string | null;
  created_at: string;
};

type Unread = { unread: number };

function relative(iso: string): string {
  try {
    return formatDistanceToNow(parseISO(iso), { addSuffix: true });
  } catch {
    return "";
  }
}

export function NotificationBell() {
  const qc = useQueryClient();

  const {
    data: notifications = [],
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: ["notifications", "list"],
    queryFn: () => apiList<NotificationRow>("/notifications?limit=20"),
    refetchInterval: 60_000,
    // The bell is chrome on every page — a failure here must not surface as a page error.
    retry: 1,
  });

  // The badge counts every unread notification, not just the twenty in the dropdown. The
  // endpoint is a cheap count query and was previously unused, so the badge quietly capped at
  // whatever happened to be in the first page.
  const { data: unreadCount } = useQuery({
    queryKey: ["notifications", "unread-count"],
    queryFn: () => apiFetch<Unread>("/notifications/unread-count"),
    refetchInterval: 60_000,
    retry: 1,
  });

  const unread = unreadCount?.unread ?? notifications.filter((n) => !n.read_at).length;

  /** Marks one, or all of them, as read on screen, and says how to take that back. */
  async function readNow(id?: string) {
    const now = new Date().toISOString();
    const list = await changeNow<NotificationRow[]>(qc, ["notifications", "list"], (rows) =>
      rows.map((n) => (!n.read_at && (!id || n.id === id) ? { ...n, read_at: now } : n))
    );
    const count = await changeNow<Unread>(qc, ["notifications", "unread-count"], (data) => ({
      unread: id ? Math.max(0, data.unread - 1) : 0,
    }));
    return () => {
      list();
      count();
    };
  }

  const refresh = () => qc.invalidateQueries({ queryKey: ["notifications"] });

  const markRead = useApiMutation({
    mutationFn: (id: string) =>
      apiFetch(`/notifications/${id}`, { method: "PATCH", body: JSON.stringify({ read: true }) }),
    onMutate: (id) => readNow(id),
    onSettled: refresh,
    errorTitle: "Could not update the notification",
  });

  const markAllRead = useApiMutation({
    mutationFn: () => apiFetch("/notifications/read-all", { method: "POST", body: "{}" }),
    onMutate: () => readNow(),
    onSettled: refresh,
    errorTitle: "Could not update the notifications",
  });

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative h-9 w-9 shrink-0 text-muted-foreground"
          aria-label={unread ? `Notifications (${unread} unread)` : "Notifications"}
        >
          <Bell className="h-[18px] w-[18px]" />
          {unread > 0 ? (
            <span className="absolute right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold leading-none text-white ring-2 ring-card animate-in zoom-in-50 duration-200">
              <Pop value={unread > 9 ? "9+" : unread} />
            </span>
          ) : null}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80 p-0">
        <div className="flex h-11 items-center justify-between px-3">
          <DropdownMenuLabel className="p-0 text-sm">Notifications</DropdownMenuLabel>
          {unread > 0 ? (
            <Button variant="ghost" size="sm" className="h-7 px-2.5 text-xs" onClick={() => markAllRead.mutate()}>
              Mark all read
            </Button>
          ) : null}
        </div>
        <DropdownMenuSeparator className="mx-0 my-0" />
        <div className="max-h-96 overflow-y-auto p-1">
          {isLoading ? (
            Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="space-y-1.5 px-2.5 py-2.5">
                <Skeleton className="h-4 w-48" />
                <Skeleton className="h-3 w-60" />
              </div>
            ))
          ) : error && notifications.length === 0 ? (
            <ErrorState error={error} what="your notifications" onRetry={() => void refetch()} className="py-6" />
          ) : notifications.length === 0 ? (
            <EmptyState icon={BellOff} title="You’re all caught up" className="py-8" />
          ) : (
            notifications.map((n) => (
              <DropdownMenuItem
                key={n.id}
                // The menu stays open: people read several in a row.
                onSelect={(event) => {
                  event.preventDefault();
                  if (!n.read_at) markRead.mutate(n.id);
                }}
                className="items-start gap-2.5 px-2.5 py-2.5"
              >
                <span
                  aria-hidden
                  className={cn(
                    "mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary transition-[transform,opacity] duration-200",
                    n.read_at && "scale-0 opacity-0"
                  )}
                />
                <span className="min-w-0 flex-1">
                  <span className={cn("block truncate text-sm", n.read_at ? "text-muted-foreground" : "font-semibold")}>
                    {n.title}
                  </span>
                  {n.body ? <span className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{n.body}</span> : null}
                  <span className="mt-1 block text-[11px] text-muted-foreground">{relative(n.created_at)}</span>
                </span>
              </DropdownMenuItem>
            ))
          )}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
