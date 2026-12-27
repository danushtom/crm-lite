"use client";

import type { AgentController, VoiceAgent } from "@dracara/types";
import { Badge, Button, cn, enter } from "@dracara/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import Link from "next/link";
import type { AgentSummary } from "@/components/agents/agent-drawer";
import { Avatar } from "@/components/shared/avatar";
import { SearchSelect } from "@/components/shared/search-select";
import { apiFetch, apiList } from "@/lib/api";
import { useBilling } from "@/lib/billing";
import { useApiMutation } from "@/lib/use-api-mutation";

/** The faces of whoever controls an agent, for a card. */
export function ControllerFaces({ people }: { people: AgentController[] }) {
  if (!people.length) return <span className="text-muted-foreground">Admins only</span>;
  const names = people.map((p) => p.full_name || "Someone").join(", ");
  return (
    <span className="flex items-center" title={names}>
      {people.slice(0, 4).map((p) => (
        <Avatar key={p.id} name={p.full_name || "?"} src={p.avatar_url} className="-ml-1 h-6 w-6 text-[9px] ring-2 ring-card first:ml-0.5" />
      ))}
      <span className="sr-only">{names}</span>
      {people.length > 4 ? <span className="ml-1 text-muted-foreground">+{people.length - 4}</span> : null}
    </span>
  );
}

/** Who controls this agent. An admin shares it, everyone else sees with whom it is shared. */
export function AgentPeople({ agent, admin }: { agent: VoiceAgent; admin: boolean }) {
  const qc = useQueryClient();
  const { data: billing } = useBilling();
  const { data: team = [] } = useQuery({
    queryKey: ["agents"],
    queryFn: () => apiList<AgentSummary>("/agents"),
    enabled: admin,
  });

  const share = useApiMutation({
    errorTitle: "Could not change who controls this agent",
    mutationFn: (people: AgentController[]) =>
      apiFetch<VoiceAgent>(`/voice-agents/${agent.id}/controllers`, {
        method: "PUT",
        body: JSON.stringify({ user_ids: people.map((p) => p.id) }),
      }),
    onMutate: (people: AgentController[]) => {
      const before = qc.getQueryData<VoiceAgent>(["voice-agents", agent.id]);
      qc.setQueryData<VoiceAgent>(["voice-agents", agent.id], (a) => (a ? { ...a, controllers: people } : a));
      return () => qc.setQueryData(["voice-agents", agent.id], before);
    },
    onSuccess: (saved) => {
      qc.setQueryData(["voice-agents", agent.id], saved);
      qc.invalidateQueries({ queryKey: ["voice-agents"], exact: true });
    },
  });

  const chosen = new Set(agent.controllers.map((c) => c.id));
  const everyoneHasAi = billing?.access === "trial";

  return (
    <div className="space-y-3">
      <div>
        <h3 className="text-sm font-semibold">Who controls it</h3>
        <p className="text-xs text-muted-foreground">
          They change its script, give it documents, call with it and see its calls. Admins always can. Nobody else sees this agent.
        </p>
      </div>
      {agent.controllers.length ? (
        <ul className="space-y-1.5">
          {agent.controllers.map((c) => (
            <li key={c.id} className={cn("flex items-center gap-2.5 rounded-xl border border-border/60 px-3 py-2", enter)}>
              <Avatar name={c.full_name || "?"} src={c.avatar_url} className="h-7 w-7 text-[10px]" />
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{c.full_name || "Invitation pending"}</span>
              {c.has_ai_seat || everyoneHasAi ? null : (
                <Badge variant="outline" title="They see the agent, but can't change it or call with it until an admin gives them an AI seat.">
                  No AI seat
                </Badge>
              )}
              {admin ? (
                <Button
                  variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground"
                  aria-label={`Stop sharing with ${c.full_name}`}
                  onClick={() => share.mutate(agent.controllers.filter((x) => x.id !== c.id))}
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {admin ? (
        <>
          <SearchSelect
            id="share-agent"
            value=""
            onChange={(id) => {
              const person = team.find((p) => p.id === id);
              if (!person) return;
              share.mutate([
                ...agent.controllers,
                { id, full_name: person.full_name || person.email, avatar_url: person.avatar_url ?? null, has_ai_seat: Boolean(person.has_ai_seat) },
              ]);
            }}
            placeholder="Share with someone…"
            empty="Nobody else to share it with"
            options={team
              .filter((p) => p.is_active && !chosen.has(p.id))
              .map((p) => ({ value: p.id, label: p.full_name || p.email, hint: p.has_ai_seat || everyoneHasAi ? p.role_name : "No AI seat" }))}
          />
          {agent.controllers.some((c) => !c.has_ai_seat) && !everyoneHasAi ? (
            <p className="text-xs text-muted-foreground">
              Give someone an AI seat under <Link href="/agents" className="font-medium text-foreground underline underline-offset-2">User management</Link>.
            </p>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
