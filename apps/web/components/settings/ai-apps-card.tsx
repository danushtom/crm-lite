"use client";

import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, ConfirmDialog, Skeleton, cn, enter } from "@dracara/ui";
import type { OAuthGrant } from "@supabase/supabase-js";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, Check, Copy } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api";
import { TWO_STEPS } from "@/lib/ai-apps";
import { formatDate } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";

const GUIDES: { id: string; label: string; steps: (address: string) => ReactNode[] }[] = [
  {
    id: "claude",
    label: "Claude",
    steps: (address) => [
      <>In Claude, open Settings, then Connectors, and add a custom one with this address:<Copyable value={address} label="address" /></>,
      <>Claude opens this CRM. Sign in, look at what it may do, and connect it.</>,
      <>In a chat, turn the connector on and ask, such as &ldquo;Which deals need a follow-up this week?&rdquo;</>,
    ],
  },
  {
    id: "code",
    label: "Claude Code",
    steps: (address) => [
      <>Run this in a terminal:<Copyable value={`claude mcp add --transport http crm-lite ${address}`} label="command" /></>,
      <>Type <code className="rounded bg-muted px-1 py-0.5 text-xs">/mcp</code> in Claude Code, choose crm-lite and sign in.</>,
    ],
  },
  {
    id: "other",
    label: "Another app",
    steps: (address) => [
      <>Add an MCP server over HTTP with this address:<Copyable value={address} label="address" /></>,
      <>The app finds out by itself where to sign you in, if it can register itself (OAuth 2.1).</>,
    ],
  },
];

/** AI apps of one's own, such as Claude, that work in the CRM over MCP. Not there where the server
 *  has it switched off. */
export function AiAppsCard() {
  const client = useQueryClient();
  const [guide, setGuide] = useState("claude");
  const [ending, setEnding] = useState<OAuthGrant | null>(null);
  const [busy, setBusy] = useState(false);
  const { data: status } = useQuery({
    queryKey: ["ai-status"],
    queryFn: () => apiFetch<{ apps_address?: string | null }>("/ai/status"),
    staleTime: 5 * 60_000,
  });
  const address = status?.apps_address;
  const grants = useQuery({
    queryKey: ["ai-apps"],
    enabled: !!address,
    retry: false,
    queryFn: async () => {
      const { data, error } = await createClient().auth.oauth.listGrants();
      if (error) throw error;
      return data ?? [];
    },
  });
  const secondStep = useQuery({
    queryKey: ["mfa-factors"],
    enabled: !!address,
    queryFn: async () => !!(await createClient().auth.mfa.listFactors()).data?.all.some((one) => one.status === "verified"),
  }).data;
  if (!address) return null;

  async function disconnect(grant: OAuthGrant) {
    setBusy(true);
    const { error } = await createClient().auth.oauth.revokeGrant({ clientId: grant.client.id });
    setBusy(false);
    setEnding(null);
    if (error) {
      toast.error(`Could not disconnect ${grant.client.name}`, { description: error.message });
      return;
    }
    client.setQueryData<OAuthGrant[]>(["ai-apps"], (old) => old?.filter((one) => one.client.id !== grant.client.id));
    toast.success(`${grant.client.name} is disconnected`, { description: "It can't get new access. What it has now ends within the hour." });
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div>
          <CardTitle className="text-base">AI apps</CardTitle>
          <CardDescription>
            Let Claude or another AI app work in the CRM for you, with your access. An admin decides who may: it takes an AI seat.
          </CardDescription>
        </div>
        <Bot className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
      </CardHeader>
      <CardContent className="space-y-5 text-sm">
        {secondStep ? <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-950">{TWO_STEPS}</p> : null}
        <div>
          <div role="tablist" aria-label="App" className="mb-3 flex flex-wrap gap-1.5">
            {GUIDES.map((one) => (
              <Button key={one.id} role="tab" aria-selected={guide === one.id} size="sm" variant={guide === one.id ? "default" : "outline"} onClick={() => setGuide(one.id)}>
                {one.label}
              </Button>
            ))}
          </div>
          <ol key={guide} className={cn("space-y-3", enter)}>
            {GUIDES.find((one) => one.id === guide)!.steps(address).map((step, i) => (
              <li key={i} className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-2.5">
                <span className="grid h-6 w-6 place-items-center rounded-full bg-muted text-xs font-medium">{i + 1}</span>
                <div className="space-y-2 pt-0.5">{step}</div>
              </li>
            ))}
          </ol>
        </div>
        <div className="border-t border-border pt-4">
          <h3 className="mb-2 font-medium">Connected</h3>
          {grants.isPending ? (
            <Skeleton className="h-9 w-full" />
          ) : grants.isError ? (
            <p className="text-muted-foreground">The list can&apos;t be loaded at the moment.</p>
          ) : grants.data.length === 0 ? (
            <p className="text-muted-foreground">No app is connected.</p>
          ) : (
            <ul className="divide-y divide-border">
              {grants.data.map((grant) => (
                <li key={grant.client.id} className="flex items-center justify-between gap-3 py-2">
                  <span className="min-w-0"><span className="block truncate font-medium">{grant.client.name || "An app without a name"}</span><span className="text-xs text-muted-foreground">Since {formatDate(grant.granted_at)}</span></span>
                  <Button variant="outline" size="sm" onClick={() => setEnding(grant)}>Disconnect</Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </CardContent>
      <ConfirmDialog
        open={!!ending}
        onOpenChange={(open) => { if (!open) setEnding(null); }}
        title={`Disconnect ${ending?.client.name ?? "this app"}?`}
        description="What it did in the CRM stays as it is. You can connect it again later."
        action="Disconnect"
        pending={busy}
        onConfirm={() => { if (ending) void disconnect(ending); }}
      />
    </Card>
  );
}

function Copyable({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 py-1 pl-3 pr-1">
      <code className="min-w-0 flex-1 break-all text-xs">{value}</code>
      <Button
        variant="ghost" size="icon" className="h-8 w-8 shrink-0" aria-label={`Copy the ${label}`}
        onClick={() => void navigator.clipboard.writeText(value).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }, () => toast.error("Could not copy it"))}
      >
        {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
      </Button>
    </span>
  );
}
