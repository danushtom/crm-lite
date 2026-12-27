"use client";

import {
  Badge,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
  Skeleton,
  cn,
  fieldLabel,
} from "@dracara/ui";
import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { apiFetch } from "@/lib/api";
import { formatDateTime, formatDuration } from "@/lib/format";
import { CALL_STATUS_LABEL, CALL_STATUS_TONE } from "@/lib/calls";
import type { Call, CallOffer } from "@dracara/types";

/**
 * Read-only call detail: transcript, recording, summary and the agent's suggested next action.
 *
 * `GET /voice-agents/calls/{id}` returns all of this and had no caller in the frontend at all --
 * the call log showed six columns and there was no way to open one. Fetched only while open so
 * the log does not turn into one request per row.
 */
export function CallDetailDrawer({ callId, trigger }: { callId: string; trigger: ReactNode }) {
  const [open, setOpen] = useState(false);

  const { data: call, isLoading, error } = useQuery({
    queryKey: ["voice-agents", "call", callId],
    queryFn: () => apiFetch<Call>(`/voice-agents/calls/${callId}`),
    enabled: open,
    retry: false,
  });

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>{trigger}</SheetTrigger>
      <SheetContent
        side="right"
        className="flex w-full flex-col overflow-y-auto border-l border-border/60 sm:max-w-[600px]"
      >
        <SheetHeader className="border-b border-border/50 pb-4">
          <SheetTitle className="text-xl">Call detail</SheetTitle>
          <SheetDescription>
            {call ? `${call.from_number} → ${call.to_number}` : error ? "" : "One moment…"}
          </SheetDescription>
        </SheetHeader>

        {error ? (
          <p className="py-6 text-sm text-destructive">{(error as Error).message}</p>
        ) : isLoading || !call ? (
          <div className="space-y-3 py-6">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-4 w-64" />
            <Skeleton className="h-32 w-full" />
          </div>
        ) : (
          <div className="space-y-5 py-6">
            <div className="grid grid-cols-2 gap-x-4 gap-y-3">
              <Detail label="Status">
                <Badge
                  className={cn(
                    "h-5 px-2 text-[10px] font-semibold",
                    CALL_STATUS_TONE[call.status]
                  )}
                >
                  {CALL_STATUS_LABEL[call.status] ?? call.status}
                </Badge>
              </Detail>
              <Detail label="Direction">
                <span className="capitalize">{call.direction}</span>
              </Detail>
              <Detail label="Started">{formatDateTime(call.started_at)}</Detail>
              <Detail label="Duration">{formatDuration(call.duration_seconds)}</Detail>
              <Detail label="Outcome">{call.outcome ?? "—"}</Detail>
              <Detail label="Ended">{formatDateTime(call.ended_at)}</Detail>
            </div>

            {call.recording_url ? (
              <section className="space-y-2">
                <p className={fieldLabel}>Recording</p>
                {/* eslint-disable-next-line jsx-a11y/media-has-caption -- a phone recording has
                    no caption track; the transcript below is the accessible equivalent. */}
                <audio controls src={call.recording_url} className="w-full" />
              </section>
            ) : null}

            {call.summary ? (
              <section className="space-y-1.5">
                <p className={fieldLabel}>Summary</p>
                <p className="text-sm text-foreground">{call.summary}</p>
              </section>
            ) : null}

            {call.offers?.length ? <Offers offers={call.offers} /> : null}

            {call.suggested_next_action ? (
              <section className="space-y-1.5 rounded-lg border border-border/60 bg-muted/20 p-3">
                <p className={fieldLabel}>Suggested next action</p>
                <p className="text-sm text-foreground">{call.suggested_next_action}</p>
              </section>
            ) : null}

            <section className="space-y-1.5">
              <p className={fieldLabel}>Transcript</p>
              {call.transcript ? (
                <pre className="max-h-[420px] overflow-y-auto whitespace-pre-wrap rounded-lg border border-border/60 bg-muted/20 p-3 font-sans text-sm leading-relaxed text-foreground">
                  {call.transcript}
                </pre>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {call.content_deleted_at
                    ? `Recording and transcript were deleted on ${formatDateTime(call.content_deleted_at)}, as your workspace only keeps them for so long.`
                    : "No transcript yet. It arrives from the voice platform once the call ends."}
                </p>
              )}
            </section>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

const money = (amount: string | null, currency: string) =>
  amount === null
    ? "—"
    : Number(amount).toLocaleString("en-US", { style: "currency", currency, maximumFractionDigits: Number(amount) % 1 ? 2 : 0 });

const RESULT = {
  countered: ["Offered", "bg-muted text-muted-foreground"],
  agreed: ["Agreed", "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300"],
  referred: ["Yours to decide", "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300"],
} as const;

/** How the price was talked about, round by round. */
function Offers({ offers }: { offers: CallOffer[] }) {
  return (
    <section className="space-y-1.5">
      <p className={fieldLabel}>Price</p>
      <ol className="divide-y divide-border/60 rounded-lg border border-border/60">
        {offers.map((o, i) => (
          <li key={i} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
            <span className="min-w-0 flex-1">
              <span className="font-medium">{o.item}</span>
              <span className="text-muted-foreground"> · list price {money(o.list_price, o.currency)}</span>
              {o.in_return ? <span className="block text-xs text-muted-foreground">For it: {o.in_return}</span> : null}
            </span>
            <span className="tabular-nums text-muted-foreground">
              {o.their_offer && o.result !== "agreed" ? `They said ${money(o.their_offer, o.currency)}` : ""}
            </span>
            <span className="font-semibold tabular-nums">{money(o.our_offer, o.currency)}</span>
            <Badge className={cn("h-5 px-2 text-[10px] font-semibold", RESULT[o.result][1])}>{RESULT[o.result][0]}</Badge>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <p className={fieldLabel}>{label}</p>
      <div className="text-sm text-foreground">{children}</div>
    </div>
  );
}
