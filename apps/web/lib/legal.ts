import { apiPublic } from "@/lib/api";

/** What applies on this deployment, as `GET /legal` returns it. The texts are Markdown. */
export type LegalDocuments = {
  published: boolean;
  /** False in production while there are no terms: nobody should sign up without them. */
  signup_open: boolean;
  version: string | null;
  name: string | null;
  address: string | null;
  email: string | null;
  officer: string | null;
  terms: string | null;
  privacy: string | null;
  processing: string | null;
};

export type TermsStatus = { must_agree: boolean; version: string | null; changed: boolean };

export const legalQuery = {
  queryKey: ["legal"],
  queryFn: () => apiPublic<LegalDocuments>("/legal"),
  staleTime: 5 * 60_000,
};

export const LEGAL_PAGES = [
  { slug: "terms", title: "Terms" },
  { slug: "privacy", title: "Privacy policy" },
  { slug: "processing", title: "Data processing agreement" },
  { slug: "contact", title: "Contact" },
] as const;

export type LegalSlug = (typeof LEGAL_PAGES)[number]["slug"];

/** `2. Your account` -> `2-your-account`, for links to a part of a text. */
export const anchorOf = (title: string) =>
  title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

/** The parts of a text, for the list beside it. */
export const partsOf = (markdown: string) =>
  [...markdown.matchAll(/^## (.+)$/gm)].map((match) => ({ title: match[1]!, anchor: anchorOf(match[1]!) }));

/** `2026-12-25` as a local date. `new Date(text)` reads it as UTC, which is the day before in America. */
export function versionDate(version: string): string {
  const [year = 0, month = 1, day = 1] = version.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(undefined, { dateStyle: "long" });
}
