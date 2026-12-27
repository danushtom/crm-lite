"use client";

import type { PhoneNumber } from "@dracara/types";
import { Button } from "@dracara/ui";
import { useQueryClient } from "@tanstack/react-query";
import { Phone, Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { EntityDrawer, TextField } from "@/components/shared/entity-drawer";
import { apiFetch } from "@/lib/api";
import { useApiMutation } from "@/lib/use-api-mutation";

const EMPTY = { number: "", sid: "", token: "" };

/** Connects a number of the customer's own Twilio account. */
export function ConnectNumberDrawer() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const connect = useApiMutation({
    errorTitle: "Could not connect this number",
    mutationFn: () =>
      apiFetch<PhoneNumber>("/voice-agents/phone-numbers", {
        method: "POST",
        body: JSON.stringify({
          e164_number: form.number.trim(),
          twilio_account_sid: form.sid.trim() || null,
          twilio_auth_token: form.token.trim() || null,
        }),
      }),
    onSuccess: (number) => {
      qc.invalidateQueries({ queryKey: ["voice-agents", "phone-numbers"] });
      toast.success(`${number.e164_number} is connected`, { description: "Now give it to one of your agents." });
      setOpen(false);
    },
  });
  return (
    <EntityDrawer
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        // The token is not kept anywhere, not even here.
        setForm(EMPTY);
      }}
      trigger={<Button variant="outline" size="sm"><Plus className="h-3.5 w-3.5" /> Connect a number</Button>}
      icon={Phone}
      title="Connect a phone number"
      description="From your own Twilio account"
      submitLabel="Connect"
      pendingLabel="Connecting…"
      canSubmit={Boolean(form.number.trim()) && Boolean(form.sid.trim()) === Boolean(form.token.trim())}
      isPending={connect.isPending}
      onSubmit={() => connect.mutate()}
    >
      <TextField id="number" label="Phone number" type="tel" value={form.number} onChange={(number) => setForm({ ...form, number })} placeholder="+14155550100" required hint="With its country code, as Twilio shows it." />
      <TextField id="twilio-sid" label="Account SID" value={form.sid} onChange={(sid) => setForm({ ...form, sid })} placeholder="AC…" hint="On the first page of your Twilio console." />
      <TextField id="twilio-token" label="Auth token" type="password" value={form.token} onChange={(token) => setForm({ ...form, token })} hint="Next to it. We pass it on to our phone service, which needs it to use the number, and don't keep it." />
      <p className="text-xs text-muted-foreground">
        Calls to this number then come to your agent instead of where they went before. Twilio bills you for the line itself.
      </p>
    </EntityDrawer>
  );
}
