"use client";

import { Input, cn } from "@dracara/ui";
import { notifyManager, useQueryClient } from "@tanstack/react-query";
import { RefreshCw, Search } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useState, useSyncExternalStore } from "react";
import { ExportButton } from "@/components/layout/export-button";
import { ImportButton } from "@/components/layout/import-button";
import { NotificationBell } from "@/components/layout/notification-bell";

const TITLE_MAP: { prefix: string; title: string }[] = [
  { prefix: "/dashboard", title: "Dashboard" },
  { prefix: "/opportunities", title: "Opportunities" },
  { prefix: "/pipeline", title: "Opportunities" },
  { prefix: "/companies", title: "Companies" },
  { prefix: "/contacts", title: "Contacts" },
  { prefix: "/follow-ups", title: "Follow-ups" },
  { prefix: "/calendar", title: "Calendar" },
  { prefix: "/voice-agents", title: "AI Agents" },
  { prefix: "/agents", title: "User management" },
  { prefix: "/reports", title: "Reports" },
  { prefix: "/settings", title: "Settings" },
  { prefix: "/import", title: "Import" },
  { prefix: "/recently-deleted", title: "Recently deleted" },
  { prefix: "/leads", title: "Leads" },
];

export function pageTitle(pathname: string): string {
  const hit = TITLE_MAP.find((t) => pathname === t.prefix || pathname.startsWith(t.prefix + "/"));
  return hit?.title ?? "CRM Lite";
}

/** List pages that read `?q=`, and what each one searches. */
const SEARCHABLE_LISTS: Record<string, string> = {
  "/contacts": "contacts",
  "/leads": "leads",
  "/opportunities": "opportunities",
  "/companies": "companies",
};

/**
 * Searches the list you are on, and contacts from everywhere else. There is no search across
 * everything, so the box says what it does search instead of promising all three.
 */
export function GlobalSearch({ className }: { className?: string }) {
  const pathname = usePathname();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const target = Object.keys(SEARCHABLE_LISTS).find((p) => pathname.startsWith(p)) ?? "/contacts";
  const label = `Search ${SEARCHABLE_LISTS[target]}`;

  // The list has a search box of its own, right below this one.
  if (pathname === target) return null;

  return (
    <form
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        const term = query.trim();
        if (!term) return;
        router.push(`${target}?q=${encodeURIComponent(term)}`);
        setQuery("");
      }}
      className={cn("relative", className)}
    >
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={`${label}…`}
        aria-label={label}
        enterKeyHint="search"
        className="h-9 rounded-full bg-muted/40 pl-9 shadow-none focus-visible:bg-card"
      />
    </form>
  );
}

/**
 * When what is on screen was loaded, and a way to load it again.
 *
 * This used to be the time at which the page was opened, set once, whatever was loaded after.
 */
function Freshness() {
  const client = useQueryClient();
  const cache = client.getQueryCache();

  const subscribe = useCallback(
    (changed: () => void) => cache.subscribe(notifyManager.batchCalls(changed)),
    [cache]
  );
  /** "1" or "0" for loading, then the time of the oldest data in use. Text, so it compares. */
  const state = useSyncExternalStore(
    subscribe,
    () => {
      const used = cache.findAll({ type: "active" }).filter((q) => q.queryKey[0] !== "notifications");
      const loading = used.some((q) => q.state.fetchStatus === "fetching");
      const times = used.map((q) => q.state.dataUpdatedAt).filter(Boolean);
      // To the minute, which is all that is shown: anything finer would only redraw.
      return `${loading ? 1 : 0}:${times.length ? Math.floor(Math.min(...times) / 60_000) : 0}`;
    },
    () => "0:0"
  );
  const [loading, minute] = state.split(":").map(Number);

  return (
    <button
      type="button"
      title="Load again"
      aria-label="Load again"
      onClick={() => void client.refetchQueries({ type: "active" })}
      className="inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
    >
      <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} aria-hidden />
      <span className="hidden tabular-nums xl:inline">
        {loading
          ? "Updating…"
          : minute
            ? `Updated ${new Date(minute * 60_000).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}`
            : "Refresh"}
      </span>
    </button>
  );
}

export function AppTopBar() {
  const title = pageTitle(usePathname());

  return (
    <header className="border-b border-border bg-card/90 backdrop-blur-md">
      <div className="flex h-14 items-center gap-3 px-4 lg:px-6">
        <h1 key={title} className="min-w-0 flex-1 truncate text-xl font-semibold tracking-tight text-foreground animate-in fade-in slide-in-from-left-1 duration-300">
          {title}
        </h1>
        <Freshness />
        <GlobalSearch className="w-52 lg:w-72" />
        <ImportButton />
        <ExportButton />
        <NotificationBell />
      </div>
    </header>
  );
}
