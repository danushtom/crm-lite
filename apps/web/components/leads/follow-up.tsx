"use client";

/**
 * A follow-up to a lead, drafted from their notes and the last contact.
 *
 * It is only ever a draft in this browser: the rep changes it, sends it from their own mail or
 * WhatsApp, and can put it on the timeline with one click. Nothing goes out by itself.
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Input } from "@dracara/ui";
import { Check, Copy, Mail, MessageCircle, Send, Sparkles } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Section } from "@/components/shared/record";
import { SearchSelect } from "@/components/shared/search-select";
import { Segmented } from "@/components/shared/segmented";
import { ApiError, apiFetch } from "@/lib/api";

type Channel = "email" | "whatsapp";
type Goal = "next_step" | "after_meeting" | "after_proposal" | "wake_up";
type Draft = { subject: string; body: string; resting_on: string[]; ask_first: string[] };

const GOALS: { value: Goal; label: string }[] = [
  { value: "next_step", label: "Move to the next step" },
  { value: "after_meeting", label: "After a meeting or call" },
  { value: "after_proposal", label: "Ask about the proposal" },
  { value: "wake_up", label: "They have gone quiet" },
];

const field =
  "w-full rounded-lg border border-input bg-background px-3 py-2 text-sm leading-relaxed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40";

/** Where the message goes on from here: the rep's own mail program, or WhatsApp. */
function sendLink(channel: Channel, draft: Draft, email?: string | null, phone?: string | null) {
  if (channel === "email") {
    // Without an address the mail program asks for one.
    return `mailto:${encodeURIComponent(email ?? "")}?subject=${encodeURIComponent(draft.subject)}&body=${encodeURIComponent(draft.body)}`;
  }
  const digits = phone?.replace(/\D/g, "").replace(/^0+/, "");
  return digits && digits.length > 9 ? `https://wa.me/${digits}?text=${encodeURIComponent(draft.body)}` : null;
}

export function FollowUp({ leadId, email, phone }: { leadId: string; email?: string | null; phone?: string | null }) {
  const qc = useQueryClient();
  const [channel, setChannel] = useState<Channel>("email");
  const [goal, setGoal] = useState<Goal>("next_step");
  const [wish, setWish] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [copied, setCopied] = useState(false);

  const { data: status } = useQuery({
    queryKey: ["ai", "status"],
    queryFn: () => apiFetch<{ configured: boolean }>("/ai/status"),
    staleTime: 5 * 60 * 1000,
  });

  const write = useMutation({
    mutationFn: () =>
      apiFetch<Draft>(`/ai/leads/${leadId}/follow-up`, {
        method: "POST",
        body: JSON.stringify({ channel, goal, wish: wish.trim() }),
      }),
    onSuccess: (made) => {
      setDraft(made);
      setCopied(false);
    },
    onError: (err) =>
      toast.error(err instanceof ApiError ? err.message : "Could not write the follow-up. Please try again."),
  });

  const log = useMutation({
    mutationFn: () =>
      apiFetch(`/leads/${leadId}/activities`, {
        method: "POST",
        body: JSON.stringify({
          type: "email",
          description: `${channel === "whatsapp" ? "WhatsApp: " : draft?.subject ? `${draft.subject}: ` : ""}${draft?.body ?? ""}`.slice(0, 2000),
        }),
      }),
    onSuccess: () => {
      for (const key of [["activities", leadId], ["lead", leadId], ["leads"]]) void qc.invalidateQueries({ queryKey: key });
      toast.success("On the timeline");
      setDraft(null);
      setWish("");
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : "Could not log it. Please try again."),
  });

  if (!status?.configured) return null;
  const change = (next: Partial<Draft>) => {
    setCopied(false);
    setDraft((old) => old && { ...old, ...next });
  };
  const link = draft && sendLink(channel, draft, email, phone);

  return (
    <Section icon={Send} title="Follow up">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            label="How"
            value={channel}
            segments={[
              { value: "email", label: "Email", icon: Mail },
              { value: "whatsapp", label: "WhatsApp", icon: MessageCircle },
            ]}
            onChange={(next) => {
              setChannel(next);
              setDraft(null);
            }}
          />
          <div className="min-w-44 flex-1">
            <label htmlFor="follow-up-goal" className="sr-only">
              What it is for
            </label>
            <SearchSelect
              id="follow-up-goal"
              value={goal}
              onChange={(next) => next && setGoal(next as Goal)}
              options={GOALS}
              placeholder="What it is for"
            />
          </div>
        </div>
        <Input
          aria-label="What it should say"
          value={wish}
          maxLength={1000}
          onChange={(e) => setWish(e.target.value)}
          placeholder="Anything it should say? You can leave this empty."
          onKeyDown={(e) => {
            if (e.key === "Enter" && !write.isPending) write.mutate();
          }}
        />

        {draft && (
          <div className="space-y-2 animate-in fade-in-0 slide-in-from-top-1 duration-200" aria-live="polite">
            {channel === "email" && (
              <input
                aria-label="Subject"
                className={field}
                value={draft.subject}
                maxLength={200}
                onChange={(e) => change({ subject: e.target.value })}
              />
            )}
            <textarea
              aria-label="Message"
              className={field}
              rows={channel === "email" ? 9 : 5}
              value={draft.body}
              maxLength={4000}
              onChange={(e) => change({ body: e.target.value })}
            />
            {draft.ask_first.length > 0 && (
              <div className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950">
                <p className="font-medium">Find out first</p>
                <ul className="list-disc pl-4">
                  {draft.ask_first.map((one) => (
                    <li key={one}>{one}</li>
                  ))}
                </ul>
              </div>
            )}
            {draft.resting_on.length > 0 && (
              <p className="text-xs text-muted-foreground">It rests on: {draft.resting_on.join("; ")}</p>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant={draft ? "outline" : "default"} disabled={write.isPending} onClick={() => write.mutate()}>
            <Sparkles className="h-3.5 w-3.5" />
            {write.isPending ? "Writing…" : draft ? "Write another" : "Write a draft"}
          </Button>
          {draft && (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  navigator.clipboard
                    .writeText(channel === "email" && draft.subject ? `${draft.subject}\n\n${draft.body}` : draft.body)
                    .then(() => setCopied(true), () => toast.error("Could not copy it. Mark the text and copy it yourself."))
                }
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? "Copied" : "Copy"}
              </Button>
              {link && (
                <Button size="sm" variant="outline" asChild>
                  <a href={link} {...(channel === "whatsapp" && { target: "_blank", rel: "noreferrer" })}>
                    {channel === "email" ? "Open in your mail" : "Open in WhatsApp"}
                  </a>
                </Button>
              )}
              <Button size="sm" variant="ghost" disabled={log.isPending || !draft.body.trim()} onClick={() => log.mutate()}>
                I sent it, log it
              </Button>
            </>
          )}
        </div>
        {!draft && (
          <p className="text-xs text-muted-foreground">
            Written from the last calls, emails and meetings. You read it and send it yourself.
          </p>
        )}
      </div>
    </Section>
  );
}
