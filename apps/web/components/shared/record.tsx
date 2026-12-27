"use client";

import { Badge, Card, CardContent, CardHeader, CardTitle, Skeleton, cn, enter, eyebrowLabel } from "@dracara/ui";
import { scoreTier } from "@dracara/types";
import { ChevronLeft, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Avatar } from "@/components/shared/avatar";

/** Parts that the pages of contacts, companies, leads and opportunities are made of. */

export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="group inline-flex items-center gap-1 rounded-md text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
    >
      <ChevronLeft className="h-3.5 w-3.5 transition-transform duration-200 group-hover:-translate-x-0.5" />
      {children}
    </Link>
  );
}

export function RecordHero({
  kind,
  title,
  avatar,
  badges,
  meta,
  actions,
}: {
  /** What this is, such as "Lead". */
  kind: string;
  title: string;
  avatar: { name: string; src?: string | null; person?: boolean };
  badges?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <Card className={enter}>
      <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:p-5">
        <Avatar name={avatar.name} src={avatar.src} square={!avatar.person} className="h-14 w-14 text-lg" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
            <div className="min-w-0">
              <p className={eyebrowLabel}>{kind}</p>
              <h2 className="mt-0.5 break-words text-xl font-semibold tracking-tight text-foreground">{title}</h2>
            </div>
            {badges ? <div className="flex flex-wrap items-center gap-1.5">{badges}</div> : null}
          </div>
          {meta ? (
            <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">{meta}</div>
          ) : null}
          {actions ? (
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border/50 pt-3">{actions}</div>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}

export function RecordHeroSkeleton({ actions, person }: { actions?: boolean; person?: boolean }) {
  return (
    <Card aria-busy aria-label="Loading">
      <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:p-5">
        <Skeleton className={cn("h-14 w-14 shrink-0", person ? "rounded-full" : "rounded-lg")} />
        <div className="flex-1 space-y-2.5">
          <Skeleton className="h-3 w-16" />
          <Skeleton className="h-6 w-56" />
          <Skeleton className="h-4 w-72 max-w-full" />
          {actions ? (
            <div className="flex gap-2 pt-3">
              <Skeleton className="h-8 w-24 rounded-full" />
              <Skeleton className="h-8 w-24 rounded-full" />
            </div>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}

/** One item in the line below the title. */
export function Meta({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <Icon className="h-4 w-4 shrink-0 opacity-70" aria-hidden />
      <span className="truncate">{children}</span>
    </span>
  );
}

const TIER: Record<string, string> = {
  Hot: "bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-200",
  Warm: "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200",
  Cold: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200",
};

/** `reason` is why somebody set this score themselves. */
export function ScoreBadge({ score, reason }: { score: number; reason?: string | null }) {
  const tier = scoreTier(score);
  return (
    <Badge className={cn("font-semibold", TIER[tier])} title={reason ? `Set by hand: ${reason}` : undefined}>
      {`${tier} · ${score}`}
      {reason ? <span className="ml-1 font-normal">set by hand</span> : null}
    </Badge>
  );
}

/** A card with a heading, for one subject of a record. */
export function Section({
  icon: Icon,
  title,
  description,
  action,
  className,
  children,
}: {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Card className={cn("flex flex-col", enter, className)}>
      <CardHeader className="flex min-h-14 flex-row flex-wrap items-center justify-between gap-2 space-y-0 border-b border-border/50 px-4 py-2.5">
        <div>
          <CardTitle className="flex items-center gap-2 text-sm font-semibold">
            {Icon ? <Icon className="h-4 w-4 text-muted-foreground" aria-hidden /> : null}
            {title}
          </CardTitle>
          {description ? <p className="mt-0.5 text-xs text-muted-foreground">{description}</p> : null}
        </div>
        {action}
      </CardHeader>
      <CardContent className="flex-1 p-4">{children}</CardContent>
    </Card>
  );
}

/** Names and values, one below the other. A missing value is a dash. */
export function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="space-y-2.5 text-sm">
      {items.map(([name, value]) => (
        <div key={name} className="flex items-baseline justify-between gap-4">
          <dt className="shrink-0 text-muted-foreground">{name}</dt>
          <dd className="min-w-0 break-words text-right font-medium text-foreground">{value || "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A bar for a chance between 0 and 100. It grows to its length. */
export function Chance({ value }: { value: number }) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
      <div
        className={cn(
          "h-full rounded-full transition-[width] duration-700 ease-out",
          value >= 70 ? "bg-emerald-500" : value >= 40 ? "bg-amber-500" : "bg-rose-500"
        )}
        style={{ width: `${Math.min(100, Math.max(0, value))}%` }}
      />
    </div>
  );
}
