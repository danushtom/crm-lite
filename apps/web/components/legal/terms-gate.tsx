"use client";

import { Button } from "@dracara/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { AuthShell, authButtonClass } from "@/components/auth/auth-shell";
import { AgreeBox } from "@/components/legal/agree-box";
import { DeleteAccount, DownloadOwnData } from "@/components/settings/your-data-card";
import { apiFetch } from "@/lib/api";
import type { TermsStatus } from "@/lib/legal";
import { signOut } from "@/lib/sign-out";
import { useApiMutation } from "@/lib/use-api-mutation";

/**
 * Stands in front of the app until someone has agreed to the current terms: people who were here
 * before there were any, people who came by invitation, and everyone when the terms change.
 *
 * The app shows while this is still loading, and stays when it cannot be loaded: a hiccup here
 * must not lock a whole company out of its work.
 */
export function TermsGate({ email, children }: { email: string; children: ReactNode }) {
  const qc = useQueryClient();
  const [yes, setYes] = useState(false);
  const [no, setNo] = useState(false);
  const { data } = useQuery({
    queryKey: ["terms-status"],
    queryFn: () => apiFetch<TermsStatus>("/legal/status"),
    staleTime: 60 * 60_000,
    retry: 1,
  });
  const agree = useApiMutation({
    errorTitle: "Could not save that",
    mutationFn: () => apiFetch("/legal/agree", { method: "POST", body: JSON.stringify({ version: data?.version }) }),
    onSuccess: () => qc.setQueryData<TermsStatus>(["terms-status"], (old) => old && { ...old, must_agree: false }),
  });

  if (!data?.must_agree) return <>{children}</>;
  return (
    <AuthShell
      title={data.changed ? "Our terms have changed" : "Before you go on"}
      description={<>You are signed in as <span className="font-medium text-foreground">{email}</span>.</>}
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          agree.mutate();
        }}
      >
        <AgreeBox checked={yes} onChange={setYes} />
        <Button type="submit" className={authButtonClass} disabled={!yes} pending={agree.isPending}>Continue</Button>
        <div className="flex justify-center gap-6 text-sm text-muted-foreground">
          <button type="button" aria-expanded={no} className="underline-offset-4 hover:underline" onClick={() => setNo(!no)}>I don&rsquo;t agree</button>
          <button type="button" className="underline-offset-4 hover:underline" onClick={() => void signOut(qc)}>Sign out</button>
        </div>
      </form>
      {no ? (
        <div className="mt-4 space-y-3 rounded-xl border border-border/70 p-4 text-center text-sm animate-in fade-in slide-in-from-top-1 duration-200">
          <p>Then you can&rsquo;t go on using the service. Your data is still yours.</p>
          <div className="flex flex-wrap justify-center gap-2">
            <DownloadOwnData />
            <DeleteAccount />
          </div>
        </div>
      ) : null}
    </AuthShell>
  );
}
