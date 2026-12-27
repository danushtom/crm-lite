"use client";

import type { BillingOverview, CallUsage } from "@dracara/types";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@dracara/ui";
import { useQuery } from "@tanstack/react-query";
import { PhoneIncoming, PhoneOutgoing } from "lucide-react";
import Link from "next/link";
import { CountUp } from "@/components/shared/count";
import { apiFetch } from "@/lib/api";
import { dollars } from "@/lib/billing";

type Limits = { calls_in_limit: number | null; calls_out_limit: number | null };

/** What the agents' calls cost this month. They come on top of the plan, by the minute. */
export function CallsCard({ billing }: { billing: BillingOverview }) {
  const { data: limits } = useQuery({ queryKey: ["call-rules"], queryFn: () => apiFetch<Limits>("/organizations/me/call-rules") });
  const calls = billing.calls;
  if (!calls) return null;
  const trial = billing.access === "trial";
  const total = calls.incoming.cents + calls.outgoing.cents;
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <CardTitle className="text-base">Calls this month</CardTitle>
          <CardDescription>
            {trial
              ? `${calls.trial_minutes} minutes are free during the trial. After that, a minute costs ${dollars(calls.cents_per_minute)}.`
              : `${dollars(calls.cents_per_minute)} for every started minute, on top of your plan. Calls nobody answers are free, and the phone line is billed by your Twilio account.`}
          </CardDescription>
        </div>
        {trial ? null : (
          <p className="text-2xl font-semibold tabular-nums">
            <CountUp value={total} format={dollars} />
          </p>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Direction icon={PhoneIncoming} label="Incoming" usage={calls.incoming} limit={limits?.calls_in_limit ?? null} trial={trial} />
          <Direction icon={PhoneOutgoing} label="Outgoing" usage={calls.outgoing} limit={limits?.calls_out_limit ?? null} trial={trial} />
        </div>
        <p className="text-xs text-muted-foreground">
          Set how many calls your agents may take and make in a month under{" "}
          <Link href="/settings#ai-calls" className="font-medium text-foreground underline underline-offset-2">Settings, AI calls</Link>, or for one agent in its own
          settings.
        </p>
      </CardContent>
    </Card>
  );
}

function Direction({ icon: Icon, label, usage, limit, trial }: { icon: typeof PhoneIncoming; label: string; usage: CallUsage; limit: number | null; trial: boolean }) {
  const share = limit ? Math.min(100, (usage.calls / limit) * 100) : 0;
  return (
    <div className="space-y-2 rounded-xl border border-border/60 p-4">
      <div className="flex items-center gap-2 text-sm font-medium">
        <Icon className="h-4 w-4 text-muted-foreground" aria-hidden />
        {label}
        <span className="ml-auto tabular-nums">{trial ? "Free" : dollars(usage.cents)}</span>
      </div>
      <p className="text-sm text-muted-foreground tabular-nums">
        {usage.calls} {usage.calls === 1 ? "call" : "calls"}
        {limit === null ? "" : ` of ${limit}`}, {usage.minutes} {usage.minutes === 1 ? "minute" : "minutes"}
      </p>
      {limit === null ? null : (
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
          <div
            className={share >= 100 ? "h-full rounded-full bg-amber-500 transition-[width] duration-700 ease-out" : "h-full rounded-full bg-[hsl(var(--primary))] transition-[width] duration-700 ease-out"}
            style={{ width: `${share}%` }}
          />
        </div>
      )}
    </div>
  );
}
