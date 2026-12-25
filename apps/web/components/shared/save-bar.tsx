"use client";

import { Button, cn } from "@dracara/ui";
import { useEffect } from "react";

/**
 * Comes up from below when a page has changes that are not saved yet, and goes when there are
 * none. While it is there, the browser asks before the page is closed.
 */
export function SaveBar({
  dirty,
  pending,
  onSave,
  onDiscard,
}: {
  dirty: boolean;
  pending: boolean;
  onSave: () => void;
  onDiscard: () => void;
}) {
  useEffect(() => {
    if (!dirty) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [dirty]);

  return (
    <div
      inert={!dirty}
      className={cn(
        "sticky bottom-4 z-20 mx-auto flex w-fit max-w-full items-center gap-3 rounded-full border border-border bg-card py-1.5 pl-4 pr-1.5 shadow-lg transition-[opacity,transform] duration-300 ease-out",
        !dirty && "pointer-events-none translate-y-6 opacity-0"
      )}
    >
      <span className="text-sm text-muted-foreground" role="status">{dirty ? "Not saved yet" : ""}</span>
      <span className="flex gap-1.5">
        <Button variant="ghost" size="sm" disabled={pending} onClick={onDiscard}>
          Discard
        </Button>
        <Button variant="navy" size="sm" pending={pending} onClick={onSave}>
          Save
        </Button>
      </span>
    </div>
  );
}
