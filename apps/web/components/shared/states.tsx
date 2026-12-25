"use client";

import { Button, cn, enter } from "@dracara/ui";
import { CloudOff, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { describeError } from "@/lib/use-api-mutation";
import { ApiError } from "@/lib/api";

/** What a list or panel shows when there is nothing in it, and what to do about that. */
export function EmptyState({
  icon: Icon,
  title,
  children,
  action,
  className,
}: {
  icon?: LucideIcon;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center gap-2 px-4 py-10 text-center", enter, className)}>
      {Icon ? (
        <span className="mb-1 grid h-11 w-11 place-items-center rounded-full bg-muted text-muted-foreground">
          <Icon className="h-5 w-5" aria-hidden />
        </span>
      ) : null}
      <p className="text-sm font-medium text-foreground">{title}</p>
      {children ? <p className="max-w-sm text-sm text-muted-foreground">{children}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

/**
 * What is shown when something could not be loaded.
 *
 * Several pages had no such state: a lead that does not exist, or an API that is down, left
 * their loading skeleton on screen for good.
 */
export function ErrorState({
  error,
  onRetry,
  what = "this",
  className,
}: {
  error: unknown;
  onRetry?: () => void;
  /** Completes "Could not load …", such as "this lead". */
  what?: string;
  className?: string;
}) {
  const missing = error instanceof ApiError && error.status === 404;
  return (
    <div role="alert" className={cn("flex flex-col items-center gap-2 px-4 py-10 text-center", enter, className)}>
      <span className="mb-1 grid h-11 w-11 place-items-center rounded-full bg-destructive/10 text-destructive">
        <CloudOff className="h-5 w-5" aria-hidden />
      </span>
      <p className="text-sm font-medium text-foreground">
        {missing ? "This does not exist any more, or you can't see it." : `Could not load ${what}.`}
      </p>
      {missing ? null : <p className="max-w-md text-sm text-muted-foreground">{describeError(error)}</p>}
      {onRetry && !missing ? (
        <Button variant="outline" size="sm" className="mt-2" onClick={onRetry}>
          Try again
        </Button>
      ) : null}
    </div>
  );
}
