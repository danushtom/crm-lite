"use client";

import type { LeadStage, OpportunityRow } from "@dracara/types";
import { Button, Input } from "@dracara/ui";
import { useQueryClient } from "@tanstack/react-query";
import { KanbanSquare, Pencil } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api";
import { CURRENCY_OPTIONS, LEAD_STAGE_OPTIONS, changedFields, compactPayload } from "@/lib/forms";
import { useOpportunity } from "@/lib/records";
import { useApiMutation } from "@/lib/use-api-mutation";
import { DrawerDelete, EntityDrawer, SelectField, TextField } from "@/components/shared/entity-drawer";

const STATUS_OPTIONS = [
  { value: "active", label: "Active" },
  { value: "won", label: "Won" },
  { value: "lost", label: "Lost" },
  { value: "on_hold", label: "On hold" },
];

const EMPTY = {
  title: "",
  stage: "prospect" as LeadStage | string,
  status: "active",
  quoted_value: "",
  currency: "INR",
  deal_probability: "50",
  timeline_weeks: "",
  tech_stack: "",
  score_override: "",
  score_override_reason: "",
};

type Form = typeof EMPTY;

function toForm(o: OpportunityRow): Form {
  return {
    title: o.title ?? "",
    stage: o.stage,
    status: o.status,
    quoted_value: o.quoted_value == null ? "" : String(o.quoted_value),
    currency: o.currency ?? "INR",
    deal_probability: String(o.deal_probability ?? 50),
    timeline_weeks: o.timeline_weeks == null ? "" : String(o.timeline_weeks),
    tech_stack: o.tech_stack ?? "",
    score_override: o.score_override == null ? "" : String(o.score_override),
    score_override_reason: o.score_override_reason ?? "",
  };
}

/**
 * Create or edit a pursuit.
 *
 * With `leadId` this opens a further pursuit against that lead — the retainer after the
 * build. With `opportunity` it edits an existing one. A lead may hold only one *active*
 * pursuit at a time; the API says so plainly if you try to open a second.
 */
export function OpportunityDrawer({
  opportunity: given,
  opportunityId,
  leadId,
  trigger,
}: {
  opportunity?: OpportunityRow;
  /**
   * Instead of `opportunity`, where only a summary of it is at hand. The drawer loads the rest,
   * above all its version: a summary has none, and saving one was always refused.
   */
  opportunityId?: string;
  leadId?: string;
  trigger?: React.ReactNode;
}) {
  const editing = Boolean(given || opportunityId);
  const qc = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const { data: loaded } = useOpportunity(open && !given ? opportunityId : null);
  const opportunity = given ?? loaded;
  const [form, setForm] = useState<Form>(opportunity ? toForm(opportunity) : EMPTY);

  useEffect(() => {
    if (open && opportunity) setForm(toForm(opportunity));
  }, [open, opportunity]);

  const set = <K extends keyof Form>(key: K, value: string) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["lead"] });
    qc.invalidateQueries({ queryKey: ["opportunities"] });
    qc.invalidateQueries({ queryKey: ["opportunity"] });
    qc.invalidateQueries({ queryKey: ["leads"] });
    qc.invalidateQueries({ queryKey: ["dashboard"] });
  };

  const probability = Number(form.deal_probability);
  const probabilityError =
    form.deal_probability !== "" && (Number.isNaN(probability) || probability < 0 || probability > 100)
      ? "Must be between 0 and 100."
      : null;

  const score = Number(form.score_override);
  const scoreError =
    form.score_override !== "" && (!Number.isInteger(score) || score < 0 || score > 100) ? "A whole number from 0 to 100." : null;
  const reasonMissing = form.score_override !== "" && !form.score_override_reason.trim();

  const save = useApiMutation({
    errorTitle: editing ? "Could not save opportunity" : "Could not open opportunity",
    mutationFn: () => {
      const fields = ({ status, score_override, score_override_reason, ...values }: Form) => ({
        ...values,
        title: values.title.trim(),
        quoted_value: values.quoted_value ? Number(values.quoted_value) : "",
        deal_probability: values.deal_probability ? Number(values.deal_probability) : "",
        timeline_weeks: values.timeline_weeks ? Number(values.timeline_weeks) : "",
        // A new one is always active.
        ...(editing
          ? {
              status,
              score_override: score_override === "" ? "" : Number(score_override),
              // Without a score of your own there is nothing to explain.
              score_override_reason: score_override === "" ? "" : score_override_reason.trim(),
            }
          : {}),
      });

      if (!editing) {
        return apiFetch<OpportunityRow>(`/leads/${leadId}/opportunities`, {
          method: "POST",
          body: JSON.stringify(compactPayload(fields(form))),
        });
      }
      return apiFetch<OpportunityRow>(`/opportunities/${opportunity!.id}`, {
        method: "PATCH",
        headers: { "If-Match": `"${opportunity!.version}"` },
        body: JSON.stringify(changedFields(fields(toForm(opportunity!)), fields(form))),
      });
    },
    onSuccess: (saved) => {
      invalidate();
      toast.success(editing ? "Opportunity updated" : "Opportunity opened", {
        description: saved.title,
      });
      setOpen(false);
    },
  });

  const remove = useApiMutation({
    errorTitle: "Could not delete opportunity",
    mutationFn: () =>
      apiFetch(`/opportunities/${opportunity!.id}`, {
        method: "DELETE",
        headers: { "If-Match": `"${opportunity!.version}"` },
      }),
    onSuccess: () => {
      invalidate();
      toast.success("Opportunity deleted", { description: "Restore it from Settings → Recently deleted." });
      // Its own page has nothing left to show.
      if (pathname.includes(opportunity!.id)) router.push("/opportunities");
      setOpen(false);
    },
  });

  const defaultTrigger = (
    <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Edit opportunity">
      <Pencil className="h-3.5 w-3.5" />
    </Button>
  );

  return (
    <EntityDrawer
      open={open}
      onOpenChange={setOpen}
      trigger={trigger ?? defaultTrigger}
      icon={KanbanSquare}
      title={editing ? "Edit opportunity" : "Open an opportunity"}
      description={
        editing
          ? "Stage, value and probability all feed the priority score, which is recalculated on save."
          : "A further pursuit against this lead — the retainer after the build. Only one may be active at a time."
      }
      submitLabel={editing ? "Save changes" : "Open opportunity"}
      pendingLabel={editing ? "Saving…" : "Opening…"}
      canSubmit={Boolean(form.title.trim() && form.deal_probability) && !probabilityError && !scoreError && !reasonMissing && (!editing || Boolean(opportunity))}
      isPending={save.isPending || remove.isPending}
      onSubmit={() => save.mutate()}
      destructiveAction={
        editing ? (
          <DrawerDelete pending={remove.isPending} onConfirm={() => remove.mutate()} />
        ) : undefined
      }
    >
      <TextField
        id="opp-title"
        label="Title"
        required
        placeholder="MVP build"
        value={form.title}
        onChange={(v) => set("title", v)}
      />

      <div className="grid grid-cols-2 gap-4">
        <SelectField
          id="opp-stage"
          label="Stage"
          value={String(form.stage)}
          onChange={(v) => set("stage", v)}
          options={LEAD_STAGE_OPTIONS}
        />
        {editing ? (
          <SelectField
            id="opp-status"
            label="Status"
            value={form.status}
            onChange={(v) => set("status", v)}
            options={STATUS_OPTIONS}
            hint="Closing frees the lead to open another."
          />
        ) : (
          <div />
        )}
      </div>

      <div className="grid grid-cols-3 gap-4">
        <div className="col-span-2">
          <TextField
            id="opp-value"
            label="Quoted value"
            type="number"
            min={0}
            step="any"
            inputMode="numeric"
            placeholder="1500000"
            value={form.quoted_value}
            onChange={(v) => set("quoted_value", v)}
          />
        </div>
        <SelectField
          id="opp-currency"
          label="Currency"
          value={form.currency}
          onChange={(v) => set("currency", v)}
          options={CURRENCY_OPTIONS.map((c) => ({ value: c, label: c }))}
        />
      </div>

      <div className="grid grid-cols-2 gap-4">
        <TextField
          id="opp-probability"
          label="Probability (%)"
          type="number"
          min={0}
          max={100}
          inputMode="numeric"
          value={form.deal_probability}
          onChange={(v) => set("deal_probability", v)}
          error={probabilityError}
        />
        <TextField
          id="opp-timeline"
          label="Timeline (weeks)"
          type="number"
          min={0}
          inputMode="numeric"
          placeholder="12"
          value={form.timeline_weeks}
          onChange={(v) => set("timeline_weeks", v)}
        />
      </div>

      <TextField
        id="opp-stack"
        label="Tech stack"
        placeholder="Next.js, FastAPI, Postgres"
        value={form.tech_stack}
        onChange={(v) => set("tech_stack", v)}
      />

      {editing ? (
        <div className="grid grid-cols-3 gap-4">
          <TextField
            id="opp-score"
            label="Your own score"
            type="number"
            min={0}
            max={100}
            inputMode="numeric"
            placeholder="Calculated"
            value={form.score_override}
            onChange={(v) => set("score_override", v)}
            error={scoreError}
            hint="Leave empty to have it calculated."
          />
          <div className="col-span-2">
            <TextField
              id="opp-score-reason"
              label="Why"
              placeholder="Their CEO called me himself"
              value={form.score_override_reason}
              onChange={(v) => set("score_override_reason", v)}
              required={form.score_override !== ""}
              hint={reasonMissing ? "Say why, so that others understand it." : "Shown with the score."}
            />
          </div>
        </div>
      ) : null}
    </EntityDrawer>
  );
}
