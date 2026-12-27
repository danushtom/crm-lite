"use client";

import { Button } from "@dracara/ui";
import type { OAuthAuthorizationDetails } from "@supabase/supabase-js";
import { Check, X } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { AuthLink, AuthShell, MissingEnvNotice, authButtonClass } from "@/components/auth/auth-shell";
import { TWO_STEPS, goesTo, safeToOpen } from "@/lib/ai-apps";
import { apiFetch } from "@/lib/api";
import { hasSupabaseEnv } from "@/lib/auth";
import { createClient } from "@/lib/supabase/client";

const CAN = [
  "See the companies, contacts, leads, deals, tasks, meetings and calls that you can see",
  "Add and change leads, deals, contacts, tasks and notes in your name",
];
const CANT = ["Delete anything, make calls, invite people or change the plan through the CRM"];

export default function ConsentInner() {
  const id = useSearchParams().get("authorization_id");
  const [asked, setAsked] = useState<OAuthAuthorizationDetails | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<"yes" | "no" | null>(null);

  useEffect(() => {
    if (!hasSupabaseEnv()) return;
    if (!id) {
      setProblem("This link is not complete. Start again from the app that you want to connect.");
      return;
    }
    let gone = false;
    void (async () => {
      try {
        // Whether an admin lets this person bring an app at all. Better said here than after a yes.
        await apiFetch("/ai/apps/check", { method: "POST" });
        const { data: factors } = await createClient().auth.mfa.listFactors();
        if (factors?.all.some((one) => one.status === "verified")) {
          if (!gone) setProblem(TWO_STEPS);
          return;
        }
        const { data, error } = await createClient().auth.oauth.getAuthorizationDetails(id);
        if (gone) return;
        if (error || !data) {
          setProblem("This request has run out. Start again from the app that you want to connect.");
        } else if ("authorization_id" in data) {
          setAsked(data);
        } else {
          // They said yes to this app before.
          leave(data.redirect_url);
        }
      } catch (error) {
        if (!gone) setProblem(error instanceof Error ? error.message : "That did not work.");
      }
    })();
    return () => {
      gone = true;
    };
  }, [id]);

  function leave(to: string) {
    if (safeToOpen(to)) window.location.assign(to);
    else setProblem("The app gave an address that is not safe to open, so nothing was connected.");
  }

  async function decide(yes: boolean) {
    if (!asked) return;
    setBusy(yes ? "yes" : "no");
    const { oauth } = createClient().auth;
    const answer = yes ? oauth.approveAuthorization : oauth.denyAuthorization;
    const { data, error } = await answer.call(oauth, asked.authorization_id, { skipBrowserRedirect: true });
    if (error || !data) {
      setBusy(null);
      setAsked(null);
      setProblem("This request has run out. Start again from the app that you want to connect.");
      return;
    }
    leave(data.redirect_url);
  }

  if (!hasSupabaseEnv()) return <AuthShell title="Connect an AI app"><MissingEnvNotice /></AuthShell>;
  if (problem) {
    return (
      <AuthShell title="Not connected" footer={<AuthLink href="/settings">Go to your settings</AuthLink>}>
        <p role="alert" className="text-sm">{problem}</p>
      </AuthShell>
    );
  }
  if (!asked) {
    return <AuthShell title="Connect an AI app"><p role="status" className="animate-pulse text-sm text-muted-foreground">Looking up who is asking…</p></AuthShell>;
  }
  const to = goesTo(asked.redirect_uri);
  return (
    <AuthShell
      title={`Connect ${asked.client.name || "this app"}?`}
      description={<>It would work in the CRM for you, {asked.user.email}.</>}
    >
      <div className="space-y-5 text-sm">
        <ul className="space-y-2.5">
          {CAN.map((line) => (
            <li key={line} className="flex gap-2.5"><Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden /> {line}</li>
          ))}
          {CANT.map((line) => (
            <li key={line} className="flex gap-2.5 text-muted-foreground"><X className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> <span><span className="sr-only">Not: </span>{line}</span></li>
          ))}
        </ul>
        <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-950">
          <p>The app chose its name itself. The answer goes to <b className="break-words">{to?.name ?? asked.redirect_uri}</b>. Only go on if you started this yourself and know that app.</p>
          <p>It gets a key to your CRM data that is good until you disconnect it, and what it reads goes to the company behind it.</p>
        </div>
        <div className="grid gap-2">
          <Button className={authButtonClass} disabled={busy !== null || !to} onClick={() => void decide(true)}>{busy === "yes" ? "Connecting…" : "Connect"}</Button>
          <Button variant="outline" className="h-10 w-full" disabled={busy !== null} onClick={() => void decide(false)}>No, don&apos;t</Button>
        </div>
      </div>
    </AuthShell>
  );
}
