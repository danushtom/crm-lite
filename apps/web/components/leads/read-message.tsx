"use client";

/**
 * What a customer wrote, sorted: what they want, what to do next, and what it says about the deal.
 *
 * Nothing is kept by reading it. The rep decides about each thing: the task, the notes and the
 * entry on the timeline are saved one by one, by the same requests as if they had typed them.
 */

import { Badge, Button, cn } from "@dracara/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ListPlus, MessageSquareText, NotebookPen, Sparkles } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Section } from "@/components/shared/record";
import { ApiError, apiFetch } from "@/lib/api";
import type { LeadBundle } from "@/lib/records";

const INTENTS = {
  buying: "Wants to go on",
  question: "Has a question",
  objection: "Has doubts",
  postpone: "Not now",
  decline: "Says no",
  complaint: "Complains",
  other: "Something else",
} as const;
const MOODS = { good: "Friendly", neutral: "Neutral", doubtful: "Doubtful", upset: "Upset" } as const;
const NOTES = {
  pain_points: "Pain points",
  budget_hints: "Budget",
  decision_makers: "Who decides",
  tech_stack: "Tech stack",
  competitors_involved: "Competitors",
  objections_raised: "Objections",
} as const;
type Note = keyof typeof NOTES;

export type MessageRead = {
  summary: string;
  intent: keyof typeof INTENTS;
  mood: keyof typeof MOODS;
  asks: string[];
  next_step: string;
  next_in_days: number;
  learned: Record<Note, string>;
  sender: { name: string; role: string; email: string; phone: string; company: string; website: string };
  project_type: string;
};

const field =
  "w-full rounded-lg border border-input bg-background px-3 py-2 text-sm leading-relaxed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40";
const say = (error: unknown, otherwise: string) => toast.error(error instanceof ApiError ? error.message : otherwise);

/** Whether AI is set up on the server. */
export const useAiStatus = () =>
  useQuery({
    queryKey: ["ai", "status"],
    queryFn: () => apiFetch<{ configured: boolean }>("/ai/status"),
    staleTime: 5 * 60 * 1000,
  }).data?.configured ?? false;

/** Lets the AI read a message. With a lead it is told whose it is. */
export function useReadMessage(leadId?: string) {
  return useMutation({
    mutationFn: (text: string) =>
      apiFetch<MessageRead>("/ai/read-message", { method: "POST", body: JSON.stringify({ text, lead_id: leadId }) }),
    onError: (error) => say(error, "Could not read the message. Please try again."),
  });
}

/** Nine in the morning on the day that is so many days ahead. */
export function morningIn(days: number, now = new Date()) {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 9);
  // A task for this morning would be late at once.
  return day > now ? day : new Date(now.getTime() + 60 * 60 * 1000);
}

/** What was noted before, with the new words below it unless they are there already. */
export function addTo(before: string | null | undefined, words: string) {
  const old = before?.trim() ?? "";
  if (!old) return words;
  return old.toLowerCase().includes(words.toLowerCase()) ? old : `${old}\n${words}`;
}

export function ReadMessage({ leadId }: { leadId: string }) {
  const qc = useQueryClient();
  const ready = useAiStatus();
  const read = useReadMessage(leadId);
  const [text, setText] = useState("");
  const [done, setDone] = useState<string[]>([]);
  const found = read.data;
  const mark = (what: string) => setDone((all) => [...all, what]);

  const addTask = useMutation({
    mutationFn: ({ next_step, next_in_days }: MessageRead) =>
      apiFetch(`/leads/${leadId}/tasks`, {
        method: "POST",
        body: JSON.stringify({ title: next_step.slice(0, 200), due_at: morningIn(next_in_days).toISOString() }),
      }),
    onSuccess: () => {
      for (const key of [["tasks", leadId], ["dashboard-followups"], ["dashboard"]]) void qc.invalidateQueries({ queryKey: key });
      mark("task");
    },
    onError: (error) => say(error, "Could not add the task. Please try again."),
  });

  const keepNote = useMutation({
    mutationFn: ({ note, words }: { note: Note; words: string }) => {
      const saved = qc.getQueryData<LeadBundle>(["lead", leadId])?.lead_intelligence;
      return apiFetch(`/leads/${leadId}/intelligence`, {
        method: "PATCH",
        headers: saved ? { "If-Match": `"${saved.version}"` } : undefined,
        body: JSON.stringify({ [note]: addTo(saved?.[note], words) }),
      });
    },
    // One after the other, so that each knows the version that the last one made.
    scope: { id: `notes-${leadId}` },
    onSuccess: async (_saved, { note }) => {
      await qc.invalidateQueries({ queryKey: ["lead", leadId] });
      mark(note);
    },
    onError: (error) => say(error, "Could not save the note. Please try again."),
  });

  const log = useMutation({
    mutationFn: () =>
      apiFetch(`/leads/${leadId}/activities`, {
        method: "POST",
        body: JSON.stringify({ type: "email", description: `They wrote: ${text.trim()}`.slice(0, 2000), outcome: found && INTENTS[found.intent] }),
      }),
    onSuccess: () => {
      for (const key of [["activities", leadId], ["lead", leadId], ["leads"]]) void qc.invalidateQueries({ queryKey: key });
      mark("log");
    },
    onError: (error) => say(error, "Could not log it. Please try again."),
  });

  if (!ready) return null;
  const learned = (Object.keys(NOTES) as Note[]).filter((note) => found?.learned[note]);

  return (
    <Section icon={MessageSquareText} title="Did they write to you?">
      <div className="space-y-3">
        <textarea
          aria-label="Their message"
          className={field}
          rows={found ? 3 : 4}
          value={text}
          maxLength={20000}
          onChange={(e) => {
            setText(e.target.value);
            if (found) read.reset();
          }}
          placeholder="Paste their email or chat. You see what they want, what to do next and what is worth noting."
        />
        {found && (
          <div className="space-y-3 text-sm animate-in fade-in-0 slide-in-from-top-1 duration-200" aria-live="polite">
            <div className="flex flex-wrap gap-1.5">
              <Badge variant="secondary">{INTENTS[found.intent]}</Badge>
              <Badge variant="outline" className={cn(found.mood === "upset" && "border-red-300 text-red-700", found.mood === "doubtful" && "border-amber-300 text-amber-800")}>
                {MOODS[found.mood]}
              </Badge>
            </div>
            <p className="leading-relaxed">{found.summary}</p>
            {found.asks.length > 0 && (
              <ul className="list-disc space-y-0.5 pl-4">
                {found.asks.map((one) => (
                  <li key={one}>{one}</li>
                ))}
              </ul>
            )}
            {found.next_step && (
              <Keep
                icon={<ListPlus className="h-3.5 w-3.5" />}
                label="Next step"
                text={`${found.next_step}, ${found.next_in_days === 0 ? "today" : found.next_in_days === 1 ? "tomorrow" : `in ${found.next_in_days} days`}`}
                action="Add the task"
                done={done.includes("task")}
                busy={addTask.isPending}
                onKeep={() => addTask.mutate(found)}
              />
            )}
            {learned.map((note) => (
              <Keep
                key={note}
                icon={<NotebookPen className="h-3.5 w-3.5" />}
                label={NOTES[note]}
                text={found.learned[note]}
                action="Note it"
                done={done.includes(note)}
                busy={keepNote.isPending && keepNote.variables.note === note}
                onKeep={() => keepNote.mutate({ note, words: found.learned[note] })}
              />
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {found ? (
            <Button size="sm" variant="outline" disabled={log.isPending || done.includes("log")} onClick={() => log.mutate()}>
              {done.includes("log") && <Check className="h-3.5 w-3.5" />}
              {done.includes("log") ? "On the timeline" : "Put it on the timeline"}
            </Button>
          ) : (
            <Button
              size="sm"
              variant="outline"
              disabled={read.isPending || !text.trim()}
              onClick={() => {
                setDone([]);
                read.mutate(text.trim());
              }}
            >
              <Sparkles className="h-3.5 w-3.5" />
              {read.isPending ? "Reading…" : "Read it"}
            </Button>
          )}
        </div>
      </div>
    </Section>
  );
}

/** One thing worth keeping, with the button that keeps it. */
function Keep(props: { icon: React.ReactNode; label: string; text: string; action: string; done: boolean; busy: boolean; onKeep: () => void }) {
  return (
    <div className="flex items-start gap-3 rounded-lg border bg-muted/30 px-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="text-xs text-muted-foreground">{props.label}</p>
        <p className="break-words">{props.text}</p>
      </div>
      <Button size="sm" variant="ghost" className="shrink-0" disabled={props.done || props.busy} onClick={props.onKeep}>
        {props.done ? <Check className="h-3.5 w-3.5" /> : props.icon}
        {props.done ? "Done" : props.action}
      </Button>
    </div>
  );
}
