"use client";

import type { BillingOverview, PlanId, PlanInfo } from "@dracara/types";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Skeleton,
  cn,
  liftOnHover,
} from "@dracara/ui";
import { useQueryClient } from "@tanstack/react-query";
import { Check, ExternalLink, Loader2 } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { toast } from "sonner";
import { BackLink } from "@/components/shared/record";
import { ErrorState } from "@/components/shared/states";
import { apiFetch } from "@/lib/api";
import { CallsCard } from "@/components/billing/calls-card";
import { Stepper } from "@/components/shared/stepper";
import { BILLING_QUERY_KEY, FEATURE_LABELS, dollars, useBilling } from "@/lib/billing";
import { useApiMutation } from "@/lib/use-api-mutation";
import { planLabel, statusLabel } from "@/components/billing/plan-labels";

const formatDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—";

export default function BillingPage() {
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full" />}>
      <BillingInner />
    </Suspense>
  );
}

function BillingInner() {
  const qc = useQueryClient();
  const params = useSearchParams();
  const { data: loaded, error, refetch } = useBilling();
  // The banner above asks for the plan too, and often has it before this page wakes up. The first
  // drawing still has to look like the server's, or React throws it away and starts again.
  const [awake, setAwake] = useState(false);
  useEffect(() => setAwake(true), []);
  const data = awake ? loaded : undefined;
  const returnedFromCheckout = params.get("checkout") === "success";

  // The subscription is recorded by Dodo's webhook, which can land a few seconds after the
  // customer is redirected back here. Poll briefly so the page catches up on its own.
  const [awaitingWebhook, setAwaitingWebhook] = useState(returnedFromCheckout);
  useEffect(() => {
    if (!awaitingWebhook) return;
    if (data?.has_subscription) {
      setAwaitingWebhook(false);
      toast.success("You're subscribed. Thank you!");
      return;
    }
    let tries = 0;
    const timer = window.setInterval(() => {
      tries += 1;
      qc.invalidateQueries({ queryKey: BILLING_QUERY_KEY });
      if (tries >= 10) setAwaitingWebhook(false);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [awaitingWebhook, data?.has_subscription, qc]);

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <BackLink href="/settings">Settings</BackLink>
        <h2 className="text-lg font-semibold tracking-tight">Plan &amp; billing</h2>
        <p className="text-sm text-muted-foreground">
          Everyone who signs in has a seat, and the people you choose have AI on top. Billed monthly. Payments are processed by Dodo Payments, which
          also handles sales tax and invoices.
        </p>
      </div>

      {error && !data ? (
        <Card>
          <ErrorState error={error} what="your plan" onRetry={() => void refetch()} />
        </Card>
      ) : !data ? (
        <div className="space-y-4" aria-busy aria-label="Loading">
          <Skeleton className="h-40 w-full rounded-xl" />
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-56 w-full rounded-xl" />
            ))}
          </div>
        </div>
      ) : (
        <>
          {awaitingWebhook ? (
            <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/50 px-4 py-3 text-sm">
              <Loader2 className="h-4 w-4 animate-spin" /> Confirming your payment…
            </div>
          ) : null}
          <CurrentPlanCard billing={data} />
          {data.features.includes("voice_agents") ? <CallsCard billing={data} /> : null}
          {!data.configured ? (
            <Card>
              <CardContent className="py-5 text-sm text-muted-foreground">
                Billing is not configured on this server yet (DODO_PAYMENTS_API_KEY and
                DODO_PAYMENTS_WEBHOOK_SECRET on the API).
              </CardContent>
            </Card>
          ) : (
            <PlanPicker billing={data} />
          )}
        </>
      )}
    </div>
  );
}

function CurrentPlanCard({ billing }: { billing: BillingOverview }) {
  const openPortal = useApiMutation({
    mutationFn: () => apiFetch<{ url: string }>("/billing/portal", { method: "POST" }),
    onSuccess: ({ url }) => {
      window.location.href = url;
    },
    errorTitle: "Could not open the billing portal",
  });

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <CardDescription>Current plan</CardDescription>
          <CardTitle className="flex items-center gap-2 text-lg">
            {planLabel(billing)}
            <Badge variant={billing.access === "read_only" ? "destructive" : "secondary"}>
              {statusLabel(billing.status)}
            </Badge>
          </CardTitle>
        </div>
        {billing.can_manage && billing.has_subscription ? (
          <Button variant="outline" size="sm" onClick={() => openPortal.mutate()} pending={openPortal.isPending}>
            {openPortal.isPending ? null : <ExternalLink className="h-3.5 w-3.5" />}
            Invoices &amp; payment method
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="grid grid-cols-1 gap-6 sm:grid-cols-3">
        <div className="space-y-4">
          <Seats label="People" used={billing.seats_used} limit={billing.seat_limit} />
          {billing.access === "paid" && billing.ai_seat_limit > 0 ? (
            <Seats label="With AI" used={billing.ai_seats_used} limit={billing.ai_seat_limit} href="/agents" />
          ) : null}
        </div>
        <div className="space-y-2">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {billing.access === "trial" ? "Trial ends" : billing.cancel_at_period_end ? "Access ends" : "Renews"}
          </p>
          <p className="text-sm font-medium">
            {billing.access === "trial"
              ? formatDate(billing.trial_ends_at)
              : billing.access === "paid"
                ? formatDate(billing.current_period_end)
                : "—"}
          </p>
        </div>
        <div className="space-y-2">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Included</p>
          <ul className="space-y-1 text-sm">
            <li className="flex gap-1.5">
              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Core CRM
            </li>
            {billing.features.map((f) => (
              <li key={f} className="flex gap-1.5">
                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {FEATURE_LABELS[f]}
              </li>
            ))}
          </ul>
        </div>
      </CardContent>
    </Card>
  );
}

function Seats({ label, used, limit, href }: { label: string; used: number; limit: number; href?: string }) {
  const share = limit ? Math.min(100, (used / limit) * 100) : 100;
  return (
    <div className="space-y-2">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="flex items-baseline gap-1 text-sm">
        <span className="text-lg font-semibold tabular-nums">{used}</span>
        <span className="text-muted-foreground">of {limit} in use</span>
        {href ? (
          <Link href={href} className="ml-auto text-xs font-medium underline underline-offset-2">Choose who</Link>
        ) : null}
      </p>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
        <div
          className={cn("h-full rounded-full transition-[width] duration-700 ease-out", share >= 100 ? "bg-amber-500" : "bg-[hsl(var(--primary))]")}
          style={{ width: `${share}%` }}
        />
      </div>
    </div>
  );
}

function PlanPicker({ billing }: { billing: BillingOverview }) {
  const qc = useQueryClient();
  const minSeats = Math.max(1, billing.seats_used);
  const [seats, setSeats] = useState(() => Math.max(minSeats, billing.seats ?? minSeats));
  const minAi = Math.max(1, billing.has_subscription ? billing.ai_seats_used : 1);
  const [aiSeats, setAiSeats] = useState(() => Math.max(minAi, billing.ai_seats ?? 1));
  // More people with AI than people makes no sense, whichever of the two was changed last.
  const withAi = Math.min(Math.max(minAi, aiSeats), Math.max(minSeats, seats));
  const choice = (plan: PlanId) => JSON.stringify({ plan, seats: Math.max(minSeats, seats), ai_seats: plan === "starter" ? 0 : withAi });

  const checkout = useApiMutation({
    mutationFn: (plan: PlanId) =>
      apiFetch<{ checkout_url: string }>("/billing/checkout", {
        method: "POST",
        body: choice(plan),
      }),
    onSuccess: ({ checkout_url }) => {
      window.location.href = checkout_url;
    },
    errorTitle: "Could not start checkout",
  });

  const changePlan = useApiMutation({
    mutationFn: (plan: PlanId) =>
      apiFetch<{ accepted: boolean }>("/billing/change-plan", {
        method: "POST",
        body: choice(plan),
      }),
    onSuccess: () => {
      toast.success("Plan change requested", { description: "Your plan updates here within a few seconds." });
      window.setTimeout(() => qc.invalidateQueries({ queryKey: BILLING_QUERY_KEY }), 4000);
    },
    errorTitle: "Could not change plan",
  });

  const pending = checkout.isPending || changePlan.isPending;
  const isCurrent = (plan: PlanInfo) =>
    billing.has_subscription &&
    billing.plan === plan.id &&
    billing.seats === seats &&
    (plan.ai_seat_usd === 0 || billing.ai_seats === withAi);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold">{billing.has_subscription ? "Change plan or people" : "Choose a plan"}</h2>
          <p className="text-sm text-muted-foreground">
            {billing.has_subscription
              ? "Changes are prorated immediately against your saved payment method."
              : billing.access === "trial"
                ? `Subscribe now and you still keep the ${billing.trial_days_left} trial day${billing.trial_days_left === 1 ? "" : "s"} you have left.`
                : "Pick a plan to unlock your workspace again. Your data is all still here."}
          </p>
        </div>
        {billing.can_manage ? (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <Stepper id="seats" label="People" value={seats} onChange={setSeats} min={minSeats} max={1000} />
            <Stepper id="ai-seats" label="With AI" value={withAi} onChange={setAiSeats} min={minAi} max={Math.max(minSeats, seats)} />
          </div>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {billing.plans.map((plan) => {
          const current = isCurrent(plan);
          const onPlan = billing.has_subscription && billing.plan === plan.id;
          return (
            <Card key={plan.id} className={cn("flex flex-col", liftOnHover, onPlan && "border-[hsl(var(--primary))] ring-1 ring-[hsl(var(--primary))]")}>
              <CardHeader className="space-y-2">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-base">{plan.name}</CardTitle>
                  {onPlan ? <Badge>Current</Badge> : plan.id === "growth" ? <Badge variant="secondary">Popular</Badge> : null}
                </div>
                <p>
                  <span className="text-2xl font-semibold tabular-nums">${plan.price_per_seat_usd + plan.ai_seat_usd}</span>
                  <span className="text-sm text-muted-foreground">
                    {plan.ai_seat_usd > 0 ? " / person with AI / month" : " / person / month"}
                  </span>
                </p>
                {plan.ai_seat_usd > 0 ? (
                  <p className="text-xs text-muted-foreground">Everyone else ${plan.price_per_seat_usd}</p>
                ) : null}
                <CardDescription>{plan.description}</CardDescription>
              </CardHeader>
              <CardContent className="mt-auto space-y-3">
                <p className="text-sm text-muted-foreground tabular-nums">
                  {plan.ai_seat_usd > 0
                    ? `${withAi} with AI, ${seats - withAi} without`
                    : `${seats} ${seats === 1 ? "person" : "people"}`}
                  {": "}
                  <span className="font-medium text-foreground">
                    ${(plan.price_per_seat_usd * seats + plan.ai_seat_usd * withAi).toLocaleString()}
                  </span>{" "}
                  / month
                  {plan.features.includes("voice_agents") && billing.calls ? `, and ${dollars(billing.calls.cents_per_minute)} for a minute of calls` : ""}
                </p>
                {billing.can_manage ? (
                  <Button
                    className="w-full"
                    variant={onPlan ? "outline" : "default"}
                    pending={pending && (checkout.variables ?? changePlan.variables) === plan.id}
                    disabled={pending || current || !plan.available}
                    onClick={() => (billing.has_subscription ? changePlan : checkout).mutate(plan.id)}
                  >
                    {!plan.available
                      ? "Unavailable"
                      : current
                        ? "Current plan"
                        : billing.has_subscription
                          ? onPlan
                            ? "Save changes"
                            : `Switch to ${plan.name}`
                          : `Choose ${plan.name}`}
                  </Button>
                ) : null}
              </CardContent>
            </Card>
          );
        })}
      </div>
      {!billing.can_manage ? (
        <p className="text-sm text-muted-foreground">Only a workspace admin can change the plan.</p>
      ) : null}
    </section>
  );
}
