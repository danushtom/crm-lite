"use client";

import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Skeleton } from "@dracara/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Field, selectClass } from "@/components/shared/entity-drawer";
import { ErrorState } from "@/components/shared/states";
import { apiFetch } from "@/lib/api";
import { hourLabel } from "@/lib/consent";
import { useApiMutation } from "@/lib/use-api-mutation";

type CallRules = {
  hours_start: number;
  hours_end: number;
  retention_days: number | null;
  calls_in_limit: number | null;
  calls_out_limit: number | null;
};

const KEEP = "keep";
const RETENTION = [30, 90, 180, 365, 730];
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** When AI agents may call, and how long recordings are kept. Admins change it, others read it. */
export function CallRulesCard() {
  const qc = useQueryClient();
  const queryKey = ["call-rules"];
  const { data: me } = useQuery({ queryKey: ["me"], queryFn: () => apiFetch<{ grants_full_access: boolean }>("/auth/me") });
  const { data: rules, error, refetch } = useQuery({ queryKey, queryFn: () => apiFetch<CallRules>("/organizations/me/call-rules") });
  const [draft, setDraft] = useState<CallRules | null>(null);
  useEffect(() => {
    if (rules) setDraft(rules);
  }, [rules]);
  const save = useApiMutation({
    errorTitle: "Could not save the rules",
    mutationFn: () => apiFetch<CallRules>("/organizations/me/call-rules", { method: "PATCH", body: JSON.stringify(draft) }),
    onSuccess: (saved) => {
      qc.setQueryData(queryKey, saved);
      toast.success("Rules for AI calls saved");
    },
  });
  const admin = Boolean(me?.grants_full_access);
  const dirty = Boolean(rules && draft) && JSON.stringify(rules) !== JSON.stringify(draft);
  const shorter = Boolean(rules && draft?.retention_days) && (rules!.retention_days === null || draft!.retention_days! < rules!.retention_days);

  return (
    <Card id="ai-calls">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          AI calls {rules && rules.retention_days === null ? <Badge variant="outline">Recordings never deleted</Badge> : null}
        </CardTitle>
        <CardDescription>
          Hours count where the phone rings, not where you are. Calls are billed by the minute, so a limit also caps what they cost. Laws on recordings ask you to delete them when you no longer need them.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && !rules ? (
          <ErrorState error={error} what="the rules for AI calls" onRetry={() => void refetch()} className="py-4" />
        ) : !draft ? (
          <Skeleton className="h-16 w-full" />
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Field label="Call from" htmlFor="call-from">
                <select id="call-from" className={selectClass} disabled={!admin} value={draft.hours_start} onChange={(e) => {
                  const start = Number(e.target.value);
                  setDraft({ ...draft, hours_start: start, hours_end: Math.max(draft.hours_end, start + 1) });
                }}>
                  {range(8, 20).map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
                </select>
              </Field>
              <Field label="Until" htmlFor="call-until">
                <select id="call-until" className={selectClass} disabled={!admin} value={draft.hours_end} onChange={(e) => setDraft({ ...draft, hours_end: Number(e.target.value) })}>
                  {range(draft.hours_start + 1, 21).map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
                </select>
              </Field>
              <Field label="Keep recordings" htmlFor="call-keep">
                <select id="call-keep" className={selectClass} disabled={!admin} value={draft.retention_days ?? KEEP} onChange={(e) => setDraft({ ...draft, retention_days: e.target.value === KEEP ? null : Number(e.target.value) })}>
                  {[...new Set([...RETENTION, ...(rules?.retention_days ? [rules.retention_days] : [])])].sort((a, b) => a - b).map((d) => <option key={d} value={d}>{d} days</option>)}
                  <option value={KEEP}>Without a limit</option>
                </select>
              </Field>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              {(
                [
                  ["calls_in_limit", "Incoming calls a month", "Above it, calls go to the agent's handoff number, or are turned away."],
                  ["calls_out_limit", "Outgoing calls a month", "Above it, agents stop calling until next month."],
                ] as const
              ).map(([key, label, hint]) => (
                <Field key={key} label={label} htmlFor={key} hint={hint}>
                  <Input
                    id={key}
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={1000000}
                    placeholder="No limit"
                    disabled={!admin}
                    value={draft[key] ?? ""}
                    onChange={(e) => {
                      const n = Number.parseInt(e.target.value, 10);
                      setDraft({ ...draft, [key]: Number.isFinite(n) ? Math.min(1000000, Math.max(0, n)) : null });
                    }}
                  />
                </Field>
              ))}
            </div>
            {dirty && shorter ? (
              <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 animate-in fade-in slide-in-from-top-1 duration-200 dark:border-amber-900 dark:bg-amber-950/20 dark:text-amber-200">
                Recordings and transcripts older than {draft.retention_days} days are deleted next night, and can&rsquo;t be brought back. Summaries stay.
              </p>
            ) : null}
            {admin ? (
              <div className="flex justify-end border-t border-border/50 pt-4">
                <Button variant="navy" size="sm" pending={save.isPending} disabled={!dirty} onClick={() => save.mutate()}>Save changes</Button>
              </div>
            ) : <p className="text-xs text-muted-foreground">Only an admin can change these.</p>}
          </>
        )}
      </CardContent>
    </Card>
  );
}
