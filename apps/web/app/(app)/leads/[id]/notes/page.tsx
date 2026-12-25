"use client";

import type { LeadIntelligenceRow } from "@dracara/types";
import { Card, CardContent, Skeleton } from "@dracara/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Field, TextareaField } from "@/components/shared/entity-drawer";
import { PageSection } from "@/components/shared/page-section";
import { SaveBar } from "@/components/shared/save-bar";
import { Segmented } from "@/components/shared/segmented";
import { apiFetch } from "@/lib/api";
import { changedFields } from "@/lib/forms";
import { useLead } from "@/lib/records";
import { useApiMutation } from "@/lib/use-api-mutation";

const FIELDS = [
  ["pain_points", "Pain points", "What hurts today?"],
  ["budget_hints", "Budget hints", "What did they say about money?"],
  ["decision_makers", "Decision makers", "Who says yes, and who can say no?"],
  ["tech_stack", "Tech stack", "What do they run on?"],
  ["competitors_involved", "Competitors involved", "Who else are they talking to?"],
  ["objections_raised", "Objections raised", "What made them hesitate?"],
  ["strategic_notes", "Strategic notes", "Anything else worth knowing"],
] as const;

const CHANNELS = [
  { value: "email", label: "Email" },
  { value: "linkedin", label: "LinkedIn" },
  { value: "phone", label: "Phone" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "call", label: "Call" },
];

export default function IntelligencePage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const { data } = useLead(id);
  const saved = data?.lead_intelligence;
  /** Only what was typed. Everything else keeps following what the server has. */
  const [typed, setTyped] = useState<Record<string, string>>({});

  const before = Object.fromEntries(
    [...FIELDS.map(([key]) => key), "comm_preference"].map((key) => [
      key,
      String(saved?.[key as keyof LeadIntelligenceRow] ?? ""),
    ])
  );
  const values = { ...before, ...typed };
  const changes = changedFields(before, values);

  const save = useApiMutation({
    errorTitle: "Could not save the notes",
    mutationFn: () =>
      apiFetch(`/leads/${id}/intelligence`, {
        method: "PATCH",
        headers: saved ? { "If-Match": `"${saved.version}"` } : undefined,
        body: JSON.stringify(changes),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["lead", id] });
      setTyped({});
      toast.success("Notes saved");
    },
  });

  return (
    <PageSection title="Notes and intelligence" description="What the team knows about this lead.">
      <Card>
        <CardContent className="space-y-6 p-5">
          {!data ? (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2" aria-busy aria-label="Loading">
              {FIELDS.map(([key]) => (
                <div key={key} className="space-y-2">
                  <Skeleton className="h-4 w-28" />
                  <Skeleton className="h-24 w-full rounded-lg" />
                </div>
              ))}
            </div>
          ) : (
            <>
              <Field label="Prefers to be reached by">
                <div className="overflow-x-auto pb-1">
                  <Segmented
                    label="Prefers to be reached by"
                    value={values.comm_preference}
                    segments={CHANNELS}
                    onChange={(channel) => setTyped((t) => ({ ...t, comm_preference: channel }))}
                  />
                </div>
              </Field>
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                {FIELDS.map(([key, label, placeholder]) => (
                  <TextareaField
                    key={key}
                    id={`intelligence-${key}`}
                    label={label}
                    placeholder={placeholder}
                    rows={4}
                    value={values[key]}
                    onChange={(text) => setTyped((t) => ({ ...t, [key]: text }))}
                  />
                ))}
              </div>
            </>
          )}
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
