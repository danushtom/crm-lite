"use client";

import type { VoiceAgent } from "@dracara/types";
import { Button, Input } from "@dracara/ui";
import { useState } from "react";
import { Field } from "@/components/shared/entity-drawer";

/** How many calls it may take and make, and whose phone it passes people on to. */
export function AgentLimits({ agent, admin, pending, onSave }: { agent: VoiceAgent; admin: boolean; pending: boolean; onSave: (changes: Partial<VoiceAgent>) => void }) {
  const saved = { limit: agent.monthly_call_limit?.toString() ?? "", handoff: agent.handoff_number ?? "" };
  const [draft, setDraft] = useState(saved);
  const dirty = draft.limit !== saved.limit || draft.handoff.trim() !== saved.handoff;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({
          monthly_call_limit: draft.limit === "" ? null : Number.parseInt(draft.limit, 10),
          handoff_number: draft.handoff.trim() || null,
        });
      }}
    >
      <h3 className="text-sm font-semibold">Limits</h3>
      <Field label="Calls a month" htmlFor="agent-limit" hint="Incoming and outgoing together. The limits of your workspace, under Settings, count as well.">
        <Input id="agent-limit" type="number" inputMode="numeric" min={0} max={1000000} placeholder="No limit" disabled={!admin} value={draft.limit} onChange={(e) => setDraft({ ...draft, limit: e.target.value })} />
      </Field>
      <Field label="Hand over to" htmlFor="agent-handoff" hint="The phone of a colleague, for callers who ask for a person, and for calls above the limit. Without one, the agent offers a call back.">
        <Input id="agent-handoff" type="tel" inputMode="tel" placeholder="+14155550100" disabled={!admin} value={draft.handoff} onChange={(e) => setDraft({ ...draft, handoff: e.target.value })} />
      </Field>
      {admin ? (
        <div className="flex justify-end">
          <Button type="submit" variant="navy" size="sm" pending={pending} disabled={!dirty}>Save limits</Button>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">Only an admin can change these.</p>
      )}
    </form>
  );
}
