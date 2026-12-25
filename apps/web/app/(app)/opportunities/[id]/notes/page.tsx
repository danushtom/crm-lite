"use client";

import { Card, CardContent, Skeleton } from "@dracara/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { TextareaField } from "@/components/shared/entity-drawer";
import { PageSection } from "@/components/shared/page-section";
import { SaveBar } from "@/components/shared/save-bar";
import { apiFetch } from "@/lib/api";
import { changedFields } from "@/lib/forms";
import { useOpportunity } from "@/lib/records";
import { useApiMutation } from "@/lib/use-api-mutation";

const FIELDS = [
  ["tech_stack", "Tech stack", "Such as Next.js, FastAPI and Postgres", 3],
  ["architecture_notes", "Architecture notes", "Constraints and decisions", 6],
  ["requirements_doc", "Requirements", "What has to be built", 10],
] as const;

export default function OpportunityNotesPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const { data: opp } = useOpportunity(id);
  const [typed, setTyped] = useState<Record<string, string>>({});

  const before = Object.fromEntries(FIELDS.map(([key]) => [key, opp?.[key] ?? ""]));
  const values = { ...before, ...typed };
  const changes = changedFields(before, values);

  const save = useApiMutation({
    errorTitle: "Could not save the notes",
    mutationFn: () =>
      apiFetch(`/opportunities/${id}`, {
        method: "PATCH",
        headers: { "If-Match": `"${opp!.version}"` },
        body: JSON.stringify(changes),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["opportunity", id] });
      setTyped({});
      toast.success("Notes saved");
    },
  });

  return (
    <PageSection title="Technical notes" description="What the people who build it need to know.">
      <Card>
        <CardContent className="space-y-5 p-5">
          {opp
            ? FIELDS.map(([key, label, placeholder, rows]) => (
                <TextareaField
                  key={key}
                  id={`notes-${key}`}
                  label={label}
                  placeholder={placeholder}
                  rows={rows}
                  value={values[key]}
                  onChange={(text) => setTyped((t) => ({ ...t, [key]: text }))}
                />
              ))
            : FIELDS.map(([key]) => (
                <div key={key} className="space-y-2">
                  <Skeleton className="h-4 w-28" />
                  <Skeleton className="h-28 w-full rounded-lg" />
                </div>
              ))}
        </CardContent>
      </Card>
      <SaveBar
        dirty={Object.keys(changes).length > 0}
        pending={save.isPending}
        onSave={() => save.mutate()}
        onDiscard={() => setTyped({})}
      />
    </PageSection>
  );
}
