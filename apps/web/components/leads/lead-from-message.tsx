"use client";

/**
 * Starts a new lead from what somebody wrote, such as an email with a signature.
 *
 * It fills in the form of the drawer around it. A company or contact that isn't there yet is only
 * added when the rep says so.
 */

import type { CompanyRow, ContactRow } from "@dracara/types";
import { Button } from "@dracara/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { MessageSquareText, Plus, Sparkles } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { compactPayload } from "@/lib/forms";
import { apiFetch } from "@/lib/api";
import { describeError } from "@/lib/use-api-mutation";
import { type MessageRead, useAiStatus, useReadMessage } from "./read-message";

type Sender = MessageRead["sender"];
type Fill = Partial<Record<"company_id" | "primary_contact_id" | "project_type", string>>;

/** A name without what companies put behind it, so that "Acme Pvt. Ltd." is "Acme". */
const bare = (name: string) =>
  name
    .toLowerCase()
    .replace(/\b(pvt|private|ltd|limited|llp|inc|gmbh|llc|co|company|technologies|solutions)\b\.?/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** Whom the message is from, as far as they are in the lists already. */
export function matchSender(sender: Sender, companies: Pick<CompanyRow, "id" | "name">[], contacts: Pick<ContactRow, "id" | "company_id" | "full_name" | "email">[]) {
  const email = sender.email.trim().toLowerCase();
  const byEmail = email ? contacts.find((one) => one.email?.toLowerCase() === email) : undefined;
  const name = bare(sender.company);
  const company = byEmail ? companies.find((one) => one.id === byEmail.company_id) : name ? companies.find((one) => bare(one.name) === name) : undefined;
  const contact = byEmail ?? contacts.find((one) => company && one.company_id === company.id && one.full_name.toLowerCase() === sender.name.trim().toLowerCase());
  return { company, contact };
}

export function LeadFromMessage({ companies, contacts, onFill }: { companies: CompanyRow[]; contacts: ContactRow[]; onFill: (fields: Fill) => void }) {
  const qc = useQueryClient();
  const ready = useAiStatus();
  const read = useReadMessage();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const sender = read.data?.sender;
  const known = sender && matchSender(sender, companies, contacts);

  const add = useMutation({
    mutationFn: async () => {
      if (!sender) return {};
      const company =
        known?.company ??
        (await apiFetch<CompanyRow>("/companies", { method: "POST", body: JSON.stringify(compactPayload({ name: sender.company, website: sender.website })) }));
      const contact =
        known?.contact ??
        (sender.name
          ? await apiFetch<ContactRow>("/contacts", {
              method: "POST",
              body: JSON.stringify(compactPayload({ company_id: company.id, full_name: sender.name, role: sender.role, email: sender.email, phone: sender.phone })),
            })
          : undefined);
      return { company_id: company.id, primary_contact_id: contact?.id ?? "" };
    },
    onSuccess: async (fields) => {
      await Promise.all([qc.invalidateQueries({ queryKey: ["companies"] }), qc.invalidateQueries({ queryKey: ["contacts"] })]);
      onFill(fields);
      toast.success("Added and filled in");
    },
    onError: (error: Error) => {
      // The company may be there by now, even if the contact did not work.
      void qc.invalidateQueries({ queryKey: ["companies"] });
      toast.error("Could not add them", { description: describeError(error) });
    },
  });

  if (!ready) return null;
  if (!open) {
    return (
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        <MessageSquareText className="h-3.5 w-3.5" />
        Start from a message
      </Button>
    );
  }

  const missing = sender && [!known?.company && sender.company, !known?.contact && sender.name].filter(Boolean);
  return (
    <div className="space-y-3 rounded-lg border border-dashed p-4 text-sm animate-in fade-in-0 slide-in-from-top-1 duration-200">
      <textarea
        aria-label="Their message"
        className="w-full rounded-lg border border-input bg-background px-3 py-2 leading-relaxed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
        rows={5}
        maxLength={20000}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          if (read.data) read.reset();
        }}
        placeholder="Paste their email or chat, with the signature if there is one."
      />
      {read.data ? (
        <div className="space-y-2" aria-live="polite">
          <p>{read.data.summary}</p>
          {missing && missing.length > 0 ? (
            sender.company || known?.company ? (
              <div className="flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-amber-950">
                <span className="min-w-0 flex-1">
                  {missing.join(" and ")} {missing.length === 1 ? "is" : "are"} not in your lists yet.
                </span>
                <Button type="button" size="sm" variant="outline" disabled={add.isPending} onClick={() => add.mutate()}>
                  <Plus className="h-3.5 w-3.5" />
                  {add.isPending ? "Adding…" : missing.length === 1 ? "Add it" : "Add both"}
                </Button>
              </div>
            ) : (
              <p className="text-muted-foreground">It doesn&apos;t say which company they are from. Choose it below.</p>
            )
          ) : (
            <p className="text-muted-foreground">{known?.company ? `${known.company.name}${known.contact ? ` and ${known.contact.full_name} are` : " is"} chosen below.` : "It doesn't say who wrote it."}</p>
          )}
        </div>
      ) : (
        <Button
          type="button"
          size="sm"
          disabled={read.isPending || !text.trim()}
          onClick={() =>
            read.mutate(text.trim(), {
              onSuccess: (found) => {
                const { company, contact } = matchSender(found.sender, companies, contacts);
                onFill({
                  ...(found.project_type && { project_type: found.project_type }),
                  ...(company && { company_id: company.id, primary_contact_id: contact?.id ?? "" }),
                });
              },
            })
          }
        >
          <Sparkles className="h-3.5 w-3.5" />
          {read.isPending ? "Reading…" : "Fill in the form"}
        </Button>
      )}
    </div>
  );
}
