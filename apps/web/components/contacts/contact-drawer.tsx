"use client";

import type { ContactRow } from "@dracara/types";
import { Button } from "@dracara/ui";
import { useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, UserPlus } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api";
import { LEAD_SOURCE_OPTIONS, changedFields, compactPayload } from "@/lib/forms";
import { useAllCompanies } from "@/lib/queries";
import { CONSENT_SOURCES, consentProblem } from "@/lib/consent";
import { formatDate } from "@/lib/format";
import { timezoneLabel, timezoneOptions } from "@/lib/timezones";
import { useApiMutation } from "@/lib/use-api-mutation";
import { DrawerDelete, EntityDrawer, SearchField, SelectField, TextField } from "@/components/shared/entity-drawer";

const EMPTY = {
  full_name: "",
  email: "",
  phone: "",
  linkedin_url: "",
  company_id: "",
  role: "",
  source: "",
};

type Form = typeof EMPTY;

function toForm(contact: ContactRow): Form {
  return {
    full_name: contact.full_name ?? "",
    email: contact.email ?? "",
    phone: contact.phone ?? "",
    linkedin_url: contact.linkedin_url ?? "",
    company_id: contact.company_id ?? "",
    role: contact.role ?? "",
    source: contact.source ?? "",
  };
}

const toConsent = (contact?: ContactRow) => ({
  agreed: contact?.ai_call_consent ?? false,
  source: contact?.ai_call_consent_source ?? "",
  note: contact?.ai_call_consent_note ?? "",
  timezone: contact?.timezone ?? "",
});

/**
 * Create or edit a contact.
 *
 * Pass `contact` to edit; omit it to create. Optional fields are omitted rather than sent as
 * empty strings — the API validates strictly, and `source: ""` is not a valid enum value.
 */
export function ContactDrawer({ contact }: { contact?: ContactRow }) {
  const editing = Boolean(contact);
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<Form>(contact ? toForm(contact) : EMPTY);
  const [consent, setConsent] = useState(toConsent(contact));

  useEffect(() => {
    if (open && contact) {
      setForm(toForm(contact));
      setConsent(toConsent(contact));
    }
  }, [open, contact]);

  const set = <K extends keyof Form>(key: K, value: string) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const { data: companies = [] } = useAllCompanies(open);

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["contacts"] });
    qc.invalidateQueries({ queryKey: ["leads"] });
  };

  const router = useRouter();
  const pathname = usePathname();

  const save = useApiMutation({
    errorTitle: editing ? "Could not save contact" : "Could not create contact",
    mutationFn: () => {
      if (!editing) {
        return apiFetch<ContactRow>("/contacts", {
          method: "POST",
          body: JSON.stringify(compactPayload(form)),
        });
      }
      // company_id is fixed once a contact exists; moving someone between companies would
      // silently rewrite which leads can see them.
      const { company_id: _ignored, ...editable } = changedFields(toForm(contact!), form);
      // Only sent when actually toggled -- otherwise an unrelated edit (e.g. a role change)
      // would re-stamp the consent timestamp/recorder every time, implying re-consent that
      // never happened.
      const before = toConsent(contact);
      const changes: Record<string, unknown> = { ...editable };
      if (consent.agreed !== before.agreed) changes.ai_call_consent = consent.agreed;
      if (consent.agreed) {
        const starts = !before.agreed;
        if (starts || consent.source !== before.source) changes.ai_call_consent_source = consent.source;
        if (starts || consent.note !== before.note) changes.ai_call_consent_note = consent.note.trim() || null;
      }
      if (consent.timezone !== before.timezone) changes.timezone = consent.timezone || null;
      return apiFetch<ContactRow>(`/contacts/${contact!.id}`, {
        method: "PATCH",
        headers: { "If-Match": `"${contact!.version}"` },
        body: JSON.stringify(changes),
      });
    },
    onSuccess: (saved) => {
      invalidate();
      toast.success(editing ? "Contact updated" : "Contact created", {
        description: saved.full_name,
      });
      if (!editing) setForm(EMPTY);
      setOpen(false);
    },
  });

  const remove = useApiMutation({
    errorTitle: "Could not delete contact",
    mutationFn: () =>
      apiFetch(`/contacts/${contact!.id}`, {
        method: "DELETE",
        headers: { "If-Match": `"${contact!.version}"` },
      }),
    onSuccess: () => {
      invalidate();
      toast.success("Contact deleted", { description: "Restore it from Settings → Recently deleted." });
      // Its own page has nothing left to show.
      if (pathname.includes(contact!.id)) router.push("/contacts");
      setOpen(false);
    },
  });

  const refusedAt = contact?.ai_call_opted_out_at ?? null;
  const missing = consentProblem(consent, Boolean(refusedAt));

  const trigger = editing ? (
    <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs">
      <Pencil className="h-3.5 w-3.5" />
      Edit
    </Button>
  ) : (
    <Button
      size="sm"
      variant="navy"
      className="font-semibold"
    >
      <Plus className="h-3.5 w-3.5" />
      Add contact
    </Button>
  );

  return (
    <EntityDrawer
      open={open}
      onOpenChange={setOpen}
      trigger={trigger}
      icon={editing ? Pencil : UserPlus}
      title={editing ? "Edit contact" : "Add a contact"}
      description={
        editing
          ? "A contact who is the primary contact on a lead cannot be deleted until that lead is reassigned."
          : "People at the companies you work with."
      }
      submitLabel={editing ? "Save changes" : "Create contact"}
      pendingLabel={editing ? "Saving…" : "Creating…"}
      canSubmit={Boolean(form.full_name.trim() && form.company_id) && !missing}
      isPending={save.isPending || remove.isPending}
      onSubmit={() => save.mutate()}
      destructiveAction={
        editing ? (
          <DrawerDelete pending={remove.isPending} onConfirm={() => remove.mutate()} />
        ) : undefined
      }
    >
      <TextField
        id="contact-name"
        label="Full name"
        required
        placeholder="Jane Doe"
        value={form.full_name}
        onChange={(v) => set("full_name", v)}
      />

      <SearchField
        id="contact-company"
        label="Company"
        required
        placeholder="Find a company"
        empty="No company with that name. Add it under Companies first."
        value={form.company_id}
        onChange={(v) => set("company_id", v)}
        options={companies.map((c) => ({ value: c.id, label: c.name, hint: c.industry }))}
        disabled={editing}
        hint={editing ? "A contact stays with the company they were created against." : undefined}
      />

      <div className="grid grid-cols-2 gap-4">
        <TextField
          id="contact-email"
          label="Email"
          type="email"
          placeholder="jane@example.com"
          value={form.email}
          onChange={(v) => set("email", v)}
        />
        <TextField
          id="contact-phone"
          label="Phone"
          placeholder="+91 99887 76655"
          value={form.phone}
          onChange={(v) => set("phone", v)}
        />
      </div>

      <TextField
        id="contact-role"
        label="Role"
        placeholder="CTO / Founder"
        value={form.role}
        onChange={(v) => set("role", v)}
      />

      <SelectField
        id="contact-source"
        label="Source"
        placeholder="Not set"
        value={form.source}
        onChange={(v) => set("source", v)}
        options={LEAD_SOURCE_OPTIONS}
      />

      <TextField
        id="contact-linkedin"
        label="LinkedIn"
        placeholder="https://linkedin.com/in/jane-doe"
        value={form.linkedin_url}
        onChange={(v) => set("linkedin_url", v)}
      />

      {editing ? (
        <fieldset className="space-y-4 rounded-xl border border-border/70 p-4">
          <legend className="px-1 text-sm font-medium">Calls by an AI agent</legend>
          {refusedAt && !contact?.ai_call_consent ? (
            <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/20 dark:text-amber-200">
              They asked on {formatDate(refusedAt)} not to be called again. Only change this if they agreed since then.
            </p>
          ) : null}
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 accent-[#0A1128]"
              checked={consent.agreed}
              onChange={(e) => setConsent({ ...consent, agreed: e.target.checked })}
            />
            <span>
              They agreed to be called by an AI
              <span className="block text-muted-foreground">
                Without it they are never called. You have to be able to prove it.
              </span>
            </span>
          </label>
          {consent.agreed ? (
            <div className="space-y-4 animate-in fade-in slide-in-from-top-1 duration-200">
              <SelectField
                id="contact-consent-source"
                label="How did they agree?"
                required
                placeholder="Choose"
                value={consent.source}
                onChange={(source) => setConsent({ ...consent, source })}
                options={[...CONSENT_SOURCES]}
              />
              <TextField
                id="contact-consent-note"
                label="Where is the proof?"
                required={Boolean(refusedAt)}
                maxLength={500}
                placeholder="Email of 3 December, form on /demo"
                value={consent.note}
                onChange={(note) => setConsent({ ...consent, note })}
                error={consent.source ? missing : null}
              />
            </div>
          ) : null}
          <SearchField
            id="contact-timezone"
            label="Their time zone"
            placeholder="As their phone number says"
            value={consent.timezone}
            onChange={(timezone) => setConsent({ ...consent, timezone })}
            options={[
              { value: "", label: "As their phone number says" },
              ...timezoneOptions(consent.timezone).map((zone) => ({ value: zone, label: timezoneLabel(zone) })),
            ]}
            hint="Decides when an AI agent may call. Set it when they live somewhere else than their number."
          />
        </fieldset>
      ) : null}
    </EntityDrawer>
  );
}
