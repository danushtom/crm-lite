"use client";

import type { CallListResult, ContactRow, VoiceAgent, WaitingCall } from "@dracara/types";
import { Badge, Button, Card, CardContent, ConfirmDialog, Input, Skeleton, cn, enter } from "@dracara/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ListPlus, Search, X } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Avatar } from "@/components/shared/avatar";
import { EntityDrawer, TextareaField } from "@/components/shared/entity-drawer";
import { apiFetch, apiListAll, apiPage } from "@/lib/api";
import { consentState } from "@/lib/consent";
import { formatDateTime } from "@/lib/format";
import { useApiMutation } from "@/lib/use-api-mutation";

const STATUS: Record<WaitingCall["status"], string> = {
  waiting: "Waiting", calling: "Calling now", done: "Called", skipped: "Not reached", cancelled: "Taken off",
};

/** People this agent rings one after another, and what became of them. */
export function CallList({ agent }: { agent: VoiceAgent }) {
  const qc = useQueryClient();
  const [clearing, setClearing] = useState(false);
  const key = ["voice-agents", agent.id, "call-list"];
  const { data, isLoading } = useQuery({
    queryKey: key,
    queryFn: () => apiPage<WaitingCall>(`/voice-agents/${agent.id}/call-list?limit=50`),
    refetchInterval: 30_000,
  });
  const rows = data?.items ?? [];
  const waiting = rows.filter((r) => r.status === "waiting").length;

  const takeOff = useApiMutation({
    errorTitle: "Could not take them off the list",
    mutationFn: (entry: string | null) =>
      apiFetch(`/voice-agents/${agent.id}/call-list${entry ? `?entry_id=${entry}` : ""}`, { method: "DELETE" }),
    onMutate: (entry: string | null) => {
      const before = qc.getQueryData<typeof data>(key);
      qc.setQueryData<typeof data>(key, (page) =>
        page && { ...page, items: page.items.map((r) => (r.status === "waiting" && (!entry || r.id === entry) ? { ...r, status: "cancelled" as const } : r)) }
      );
      return () => qc.setQueryData(key, before);
    },
    onSettled: () => {
      setClearing(false);
      qc.invalidateQueries({ queryKey: key });
    },
  });

  return (
    <Card>
      <CardContent className="space-y-3 py-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold">Call list</h3>
            <p className="text-xs text-muted-foreground">
              People it rings one after another, at a good hour where they are. It tries three times. Whoever asks for a call on your form comes first.
            </p>
          </div>
          <div className="flex gap-2">
            {waiting > 1 && agent.can_control ? <Button variant="ghost" size="sm" onClick={() => setClearing(true)}>Clear the list</Button> : null}
            {agent.can_control && agent.direction !== "inbound" ? <CallListDrawer agent={agent} /> : null}
          </div>
        </div>
        {isLoading ? (
          <Skeleton className="h-16 w-full" />
        ) : rows.length === 0 ? (
          <p className="text-xs text-muted-foreground">Nobody is waiting for a call.</p>
        ) : (
          <ul className="divide-y divide-border/60 rounded-xl border border-border/60">
            {rows.map((r) => (
              <li key={r.id} className={cn("flex items-center gap-3 px-3 py-2 text-sm", enter)}>
                <Avatar name={r.contact_name || "?"} className="h-7 w-7 text-[10px]" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{r.contact_name}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {r.detail ?? (r.reason === "form" ? "Asked for a call on your form" : r.note ?? "From a list")}
                    {r.status === "waiting" && new Date(r.due_at) > new Date() ? ` · not before ${formatDateTime(r.due_at)}` : ""}
                  </span>
                </span>
                <Badge variant={r.status === "waiting" || r.status === "calling" ? "secondary" : "outline"}>{STATUS[r.status]}</Badge>
                {r.status === "waiting" && agent.can_control ? (
                  <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground" aria-label={`Take ${r.contact_name} off the list`} onClick={() => takeOff.mutate(r.id)}>
                    <X className="h-3.5 w-3.5" />
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        <ConfirmDialog
          open={clearing}
          onOpenChange={setClearing}
          title="Clear the call list?"
          description={`${waiting} people won't be called. You can add them again.`}
          action="Clear the list"
          pending={takeOff.isPending}
          onConfirm={() => takeOff.mutate(null)}
        />
      </CardContent>
    </Card>
  );
}

function CallListDrawer({ agent }: { agent: VoiceAgent }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [term, setTerm] = useState("");
  const [note, setNote] = useState("");
  const { data: contacts, isLoading } = useQuery({
    queryKey: ["contacts", "all"],
    queryFn: () => apiListAll<ContactRow>("/contacts"),
    enabled: open,
  });
  const callable = useMemo(() => (contacts ?? []).filter((c) => c.phone && consentState(c) === "agreed"), [contacts]);
  const shown = callable.filter((c) => c.full_name.toLowerCase().includes(term.trim().toLowerCase()));
  const all = shown.length > 0 && shown.every((c) => chosen.has(c.id));

  const add = useApiMutation({
    errorTitle: "Could not make this list",
    mutationFn: () =>
      apiFetch<CallListResult>(`/voice-agents/${agent.id}/call-list`, {
        method: "POST",
        body: JSON.stringify({ contact_ids: [...chosen], note: note.trim() || null }),
      }),
    onSuccess: ({ added, skipped }) => {
      qc.invalidateQueries({ queryKey: ["voice-agents", agent.id, "call-list"] });
      toast.success(`${added} ${added === 1 ? "person" : "people"} on the list`, {
        description: skipped.length ? `Left out: ${skipped.slice(0, 3).map((s) => `${s.full_name} (${s.reason.toLowerCase()})`).join(", ")}${skipped.length > 3 ? ` and ${skipped.length - 3} more` : ""}.` : undefined,
      });
      setOpen(false);
    },
  });

  return (
    <EntityDrawer
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setChosen(new Set());
          setTerm("");
          setNote("");
        }
      }}
      trigger={<Button variant="outline" size="sm"><ListPlus className="h-3.5 w-3.5" /> Call several people</Button>}
      icon={ListPlus}
      title="Call several people"
      description={`${agent.persona_name || agent.name} rings them one after another`}
      submitLabel={chosen.size ? `Call ${chosen.size} ${chosen.size === 1 ? "person" : "people"}` : "Call them"}
      pendingLabel="Adding…"
      canSubmit={chosen.size > 0 && chosen.size <= 200}
      isPending={add.isPending}
      onSubmit={() => add.mutate()}
    >
      <TextareaField
        id="call-list-note"
        label="Why you are calling"
        rows={3}
        value={note}
        onChange={setNote}
        placeholder="They looked at a web shop last spring. Is the project on again?"
        hint="The agent is told, for each of these calls."
      />
      <div className="space-y-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input aria-label="Search contacts" placeholder="Search contacts…" className="pl-9" value={term} onChange={(e) => setTerm(e.target.value)} />
        </div>
        {isLoading ? (
          <Skeleton className="h-40 w-full" />
        ) : callable.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nobody can be called yet. A contact needs a phone number and a note on how they agreed to AI calls.
          </p>
        ) : (
          <>
            <label className="flex items-center gap-2 px-1 text-xs text-muted-foreground">
              <input
                type="checkbox"
                className="h-4 w-4 accent-[hsl(var(--primary))]"
                checked={all}
                onChange={() => {
                  const next = new Set(chosen);
                  for (const c of shown) if (all) next.delete(c.id); else next.add(c.id);
                  setChosen(next);
                }}
              />
              Everyone here who agreed to AI calls ({shown.length})
            </label>
            <ul className="max-h-80 divide-y divide-border/60 overflow-y-auto rounded-xl border border-border/60">
              {shown.map((c) => (
                <li key={c.id}>
                  <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-muted/40">
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-[hsl(var(--primary))]"
                      checked={chosen.has(c.id)}
                      onChange={() => {
                        const next = new Set(chosen);
                        if (!next.delete(c.id)) next.add(c.id);
                        setChosen(next);
                      }}
                    />
                    <Avatar name={c.full_name} className="h-7 w-7 text-[10px]" />
                    <span className="min-w-0 flex-1 truncate font-medium">{c.full_name}</span>
                    <span className="text-xs tabular-nums text-muted-foreground">{c.phone}</span>
                  </label>
                </li>
              ))}
            </ul>
            {chosen.size > 200 ? <p className="text-xs text-destructive">Choose up to 200 people at a time.</p> : null}
          </>
        )}
      </div>
    </EntityDrawer>
  );
}
