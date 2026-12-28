"use client";

import type { LeadRow } from "@dracara/types";
import {
  Button,
  Input,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@dracara/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Target } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api";
import { LeadFromMessage } from "@/components/leads/lead-from-message";
import { labelClass, selectClass } from "@/components/shared/entity-drawer";
import { SearchSelect } from "@/components/shared/search-select";
import { useAllCompanies, useAllContacts } from "@/lib/queries";
import { describeError } from "@/lib/use-api-mutation";
import {
  CURRENCY_OPTIONS,
  LEAD_SOURCE_OPTIONS,
  LEAD_STAGE_OPTIONS,
  PROJECT_TYPE_OPTIONS,
  compactPayload,
  parseTags,
} from "@/lib/forms";

/** POST /leads returns the lead together with the pursuit it opened. */
type LeadCreated = { lead: LeadRow; opportunities: { id: string }[] };

const EMPTY_FORM = {
  company_id: "",
  primary_contact_id: "",
  project_type: "",
  lead_source: "",
  stage: "prospect",
  quoted_value: "",
  currency: "INR",
  deal_probability: "50",
  next_followup_date: "",
  tags: "",
};

export function AddLeadDrawer() {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const qc = useQueryClient();

  const set = <K extends keyof typeof EMPTY_FORM>(key: K, value: string) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const { data: companies = [] } = useAllCompanies(open);
  const { data: contacts = [] } = useAllContacts(open);

  // A lead's primary contact must belong to the selected company.
  const companyContacts = useMemo(
    () => contacts.filter((c) => c.company_id === form.company_id),
    [contacts, form.company_id]
  );

  const createLead = useMutation({
    mutationFn: () => {
      // The lead carries qualification data; stage and commercials belong to the pursuit
      // opened alongside it, which the API creates in the same call.
      const payload = compactPayload({
        company_id: form.company_id,
        primary_contact_id: form.primary_contact_id,
        project_type: form.project_type,
        lead_source: form.lead_source,
        next_followup_date: form.next_followup_date,
        tags: parseTags(form.tags),
      });
      const opportunity = compactPayload({
        stage: form.stage,
        currency: form.currency,
        quoted_value: form.quoted_value ? Number(form.quoted_value) : "",
        deal_probability: form.deal_probability ? Number(form.deal_probability) : "",
      });
      return apiFetch<LeadCreated>("/leads", {
        method: "POST",
        body: JSON.stringify({ ...payload, opportunity }),
      });
    },
    onSuccess: (created) => {
      // The lead's opportunity and intelligence rows are created by database triggers,
      // so the pipeline and dashboard views are stale too.
      qc.invalidateQueries({ queryKey: ["leads"] });
      qc.invalidateQueries({ queryKey: ["opportunities"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success("Lead created", {
        description: companies.find((c) => c.id === created.lead.company_id)?.name ?? undefined,
      });
      setForm(EMPTY_FORM);
      setOpen(false);
    },
    onError: (error: Error) =>
      toast.error("Could not create lead", { description: describeError(error) }),
  });

  const probability = Number(form.deal_probability);
  const probabilityInvalid =
    form.deal_probability !== "" && (Number.isNaN(probability) || probability < 0 || probability > 100);

  const canSubmit =
    Boolean(form.company_id && form.project_type && form.lead_source) &&
    !probabilityInvalid &&
    !createLead.isPending;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    createLead.mutate();
  };

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          size="sm"
          variant="navy"
          className="font-semibold"
        >
          <Plus className="h-3.5 w-3.5" />
          Add lead
        </Button>
      </SheetTrigger>

      <SheetContent
        side="right"
        className="w-full overflow-y-auto border-l border-border/60 sm:max-w-[540px]"
      >
        <SheetHeader className="border-b border-border/50 pb-4">
          <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-[#0B7FB3]/10 text-[#0B7FB3] dark:bg-[#0B7FB3]/25 dark:text-[#4FB8E3]">
            <Target className="h-5 w-5" />
          </div>
          <SheetTitle className="text-xl">Add a lead</SheetTitle>
          <SheetDescription>
            Creates the lead plus its pipeline card and CRM intelligence panel.
          </SheetDescription>
        </SheetHeader>

        <form onSubmit={handleSubmit} className="space-y-6 py-6">
          <LeadFromMessage companies={companies} contacts={contacts} onFill={(fields) => setForm((prev) => ({ ...prev, ...fields }))} />
          <div className="space-y-4">
            <div className="space-y-2">
              <label htmlFor="lead-company" className={labelClass}>
                Company <span className="text-destructive">*</span>
              </label>
              <SearchSelect
                id="lead-company"
                value={form.company_id}
                onChange={(id) => {
                  set("company_id", id);
                  set("primary_contact_id", "");
                }}
                options={companies.map((c) => ({ value: c.id, label: c.name, hint: c.industry }))}
                placeholder="Find a company"
                empty="No company with that name. Add it under Companies first."
              />
            </div>

            <div className="space-y-2">
              <label htmlFor="lead-contact" className={labelClass}>
                Primary Contact
              </label>
              <SearchSelect
                id="lead-contact"
                clearable
                value={form.primary_contact_id}
                onChange={(id) => set("primary_contact_id", id)}
                options={companyContacts.map((c) => ({ value: c.id, label: c.full_name, hint: c.role }))}
                disabled={!form.company_id || companyContacts.length === 0}
                placeholder={
                  !form.company_id
                    ? "Choose a company first"
                    : companyContacts.length === 0
                      ? "No contacts at this company"
                      : "Find a contact"
                }
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <label htmlFor="lead-project-type" className={labelClass}>
                  Project Type <span className="text-destructive">*</span>
                </label>
                <select
                  id="lead-project-type"
                  className={selectClass}
                  value={form.project_type}
                  onChange={(e) => set("project_type", e.target.value)}
                  required
                >
                  <option value="">Select type</option>
                  {PROJECT_TYPE_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                <label htmlFor="lead-source" className={labelClass}>
                  Source <span className="text-destructive">*</span>
                </label>
                <select
                  id="lead-source"
                  className={selectClass}
                  value={form.lead_source}
                  onChange={(e) => set("lead_source", e.target.value)}
                  required
                >
                  <option value="">Select source</option>
                  {LEAD_SOURCE_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-2">
              <label htmlFor="lead-stage" className={labelClass}>
                Stage
              </label>
              <select
                id="lead-stage"
                className={selectClass}
                value={form.stage}
                onChange={(e) => set("stage", e.target.value)}
              >
                {LEAD_STAGE_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-3 gap-4">
              <div className="col-span-2 space-y-2">
                <label htmlFor="lead-value" className={labelClass}>
                  Estimated Value
                </label>
                <Input
                  id="lead-value"
                  type="number"
                  min={0}
                  step="any"
                  inputMode="numeric"
                  placeholder="1500000"
                  value={form.quoted_value}
                  onChange={(e) => set("quoted_value", e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <label htmlFor="lead-currency" className={labelClass}>
                  Currency
                </label>
                <select
                  id="lead-currency"
                  className={selectClass}
                  value={form.currency}
                  onChange={(e) => set("currency", e.target.value)}
                >
                  {CURRENCY_OPTIONS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <label htmlFor="lead-probability" className={labelClass}>
                  Probability (%)
                </label>
                <Input
                  id="lead-probability"
                  type="number"
                  min={0}
                  max={100}
                  inputMode="numeric"
                  value={form.deal_probability}
                  onChange={(e) => set("deal_probability", e.target.value)}
                  aria-invalid={probabilityInvalid}
                />
                {probabilityInvalid ? (
                  <p className="text-xs text-destructive">Must be between 0 and 100.</p>
                ) : null}
              </div>
              <div className="space-y-2">
                <label htmlFor="lead-followup" className={labelClass}>
                  Next Follow-up
                </label>
                <Input
                  id="lead-followup"
                  type="date"
                  value={form.next_followup_date}
                  onChange={(e) => set("next_followup_date", e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-2">
              <label htmlFor="lead-tags" className={labelClass}>
                Tags
              </label>
              <Input
                id="lead-tags"
                placeholder="enterprise, inbound, q3"
                value={form.tags}
                onChange={(e) => set("tags", e.target.value)}
              />
              <p className="text-xs text-muted-foreground">Separate with commas.</p>
            </div>
          </div>

          <SheetFooter className="sticky -bottom-6 -mx-6 -mb-6 border-t border-border/50 bg-background/95 px-6 py-4 backdrop-blur">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="navy" pending={createLead.isPending} disabled={!canSubmit}>
              {createLead.isPending ? "Creating…" : "Create lead"}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
