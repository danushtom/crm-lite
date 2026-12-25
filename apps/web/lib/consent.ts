/** How a contact agreed to AI calls. The values are fixed by the database. */
export const CONSENT_SOURCES = [
  { value: "written", label: "In writing (email, letter, chat)" },
  { value: "web_form", label: "On a web form" },
  { value: "contract", label: "In a contract" },
  { value: "verbal", label: "In a conversation" },
  { value: "other", label: "In another way" },
] as const;

export type ConsentSource = (typeof CONSENT_SOURCES)[number]["value"];

type Consent = {
  ai_call_consent: boolean;
  ai_call_consent_source?: ConsentSource | null;
  ai_call_opted_out_at?: string | null;
};

/** Where a contact stands. Nobody is called without a consent that can be shown to exist. */
export function consentState(contact: Consent): "agreed" | "unproven" | "refused" | "none" {
  if (contact.ai_call_consent) return contact.ai_call_consent_source ? "agreed" : "unproven";
  return contact.ai_call_opted_out_at ? "refused" : "none";
}

export const consentSourceLabel = (source: ConsentSource | null | undefined) =>
  CONSENT_SOURCES.find((s) => s.value === source)?.label;

/** What still has to be filled in before a consent can be saved, or null. */
export function consentProblem(form: { agreed: boolean; source: string; note: string }, refusedBefore: boolean): string | null {
  if (!form.agreed) return null;
  if (!form.source) return "Say how they agreed.";
  if (refusedBefore && !form.note.trim()) return "They asked not to be called again. Note when and how they agreed since then.";
  return null;
}

/** `9` -> `9:00`, for the calling hours. */
export const hourLabel = (hour: number) => `${hour}:00`;
