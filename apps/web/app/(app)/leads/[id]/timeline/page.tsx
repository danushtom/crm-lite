"use client";

import type { ActivityRow, ActivityType } from "@dracara/types";
import { Button, Card, CardContent, Input } from "@dracara/ui";
import { useQueryClient } from "@tanstack/react-query";
import { CalendarDays, History, Mail, NotebookPen, Phone } from "lucide-react";
import { useParams } from "next/navigation";
import { useState } from "react";
import { ActivityFeed } from "@/components/activities/activity-feed";
import { PageSection } from "@/components/shared/page-section";
import { Segmented } from "@/components/shared/segmented";
import { EmptyState } from "@/components/shared/states";
import { apiFetch } from "@/lib/api";
import { changeNow } from "@/lib/optimistic";
import { useActivities } from "@/lib/records";
import { useApiMutation } from "@/lib/use-api-mutation";

type Kind = Extract<ActivityType, "note" | "call" | "email" | "meeting">;

const KINDS = [
  { value: "note" as Kind, label: "Note", icon: NotebookPen },
  { value: "call" as Kind, label: "Call", icon: Phone },
  { value: "email" as Kind, label: "Email", icon: Mail },
  { value: "meeting" as Kind, label: "Meeting", icon: CalendarDays },
];

export default function TimelinePage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const { data, isLoading, error, refetch } = useActivities(id);
  const [description, setDescription] = useState("");
  const [type, setType] = useState<Kind>("note");

  const create = useApiMutation({
    errorTitle: "Could not log this",
    mutationFn: (entry: { type: Kind; description: string }) =>
      apiFetch<ActivityRow>(`/leads/${id}/activities`, { method: "POST", body: JSON.stringify(entry) }),
    onMutate: async (entry) => {
      setDescription("");
      const undo = await changeNow<ActivityRow[]>(qc, ["activities", id], (rows) => [
        {
          id: `new-${Date.now()}`,
          lead_id: id,
          outcome: null,
          performed_by: "",
          performed_at: new Date().toISOString(),
          metadata: null,
          ...entry,
        },
        ...rows,
      ]);
      // What was typed must not be lost when it could not be saved.
      return () => {
        undo();
        setDescription((typed) => typed || entry.description);
      };
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["activities", id] });
      void qc.invalidateQueries({ queryKey: ["lead", id] });
    },
  });

  return (
    <PageSection title="Timeline" description="Everything that happened with this lead, newest first.">
      <Card>
        <CardContent className="p-4">
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (description.trim()) create.mutate({ type, description: description.trim() });
            }}
          >
            <Segmented label="Kind" value={type} segments={KINDS} onChange={setType} />
            <Input
              className="h-9 min-w-52 flex-1"
              placeholder="What happened?"
              aria-label="What happened?"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
            <Button type="submit" variant="navy" size="sm" disabled={!description.trim()}>
              Log
            </Button>
          </form>
        </CardContent>
      </Card>
      <Card>
        <CardContent className="p-5">
          <ActivityFeed
            activities={data ?? []}
            loading={isLoading}
            error={data ? null : error}
            onRetry={() => void refetch()}
            empty={<EmptyState icon={History} title="Nothing logged yet" />}
          />
        </CardContent>
      </Card>
    </PageSection>
  );
}
