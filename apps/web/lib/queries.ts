"use client";

import type { CompanyRow, ContactRow, LeadRow, LeadWithOpportunities, OpportunityRow } from "@dracara/types";
import { useQuery } from "@tanstack/react-query";
import { apiListAll } from "@/lib/api";

/**
 * The lists that several pages need.
 *
 * Each page used to load `/leads`, `/contacts` and `/companies` under a name of its own, so
 * going from Leads to Contacts fetched everything again and showed a skeleton in between.
 * Under one name the second page has its data the moment it opens.
 */

export type ContactWithCompany = ContactRow & { companies?: { name?: string | null } | null };

export const useAllLeads = () =>
  useQuery({ queryKey: ["leads", "all"], queryFn: () => apiListAll<LeadWithOpportunities>("/leads") });

/** Pass false while the list is not needed yet, as for a form that is still closed. */
export const useAllContacts = (enabled = true) =>
  useQuery({ queryKey: ["contacts", "all"], queryFn: () => apiListAll<ContactWithCompany>("/contacts"), enabled });

export const useAllCompanies = (enabled = true) =>
  useQuery({ queryKey: ["companies", "all"], queryFn: () => apiListAll<CompanyRow>("/companies"), enabled });

export type OpportunityWithLead = OpportunityRow & {
  leads?:
    | (LeadRow & { companies?: { name?: string | null; logo_url?: string | null } | null })
    | null;
};

/** The board, the list, the timeline and the reports all draw from this one. */
export const ALL_OPPORTUNITIES = ["opportunities", "all"] as const;

export const useAllOpportunities = () =>
  useQuery({ queryKey: ALL_OPPORTUNITIES, queryFn: () => apiListAll<OpportunityWithLead>("/opportunities") });
