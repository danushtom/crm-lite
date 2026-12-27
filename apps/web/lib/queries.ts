"use client";

import type { CompanyRow, ContactRow, LeadRow, LeadWithOpportunities, OpportunityRow, TaskRow } from "@dracara/types";
import { useQuery } from "@tanstack/react-query";
import { apiFetch, apiListAll } from "@/lib/api";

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
    | (LeadRow & { companies?: { name?: string | null; logo_url?: string | null; segment?: string | null } | null })
    | null;
  /** A proposal was sent and nobody has accepted or declined it. */
  awaiting_answer?: boolean;
};

/** The board, the list, the timeline and the reports all draw from this one. */
export const ALL_OPPORTUNITIES = ["opportunities", "all"] as const;

export const useAllOpportunities = () =>
  useQuery({ queryKey: ALL_OPPORTUNITIES, queryFn: () => apiListAll<OpportunityWithLead>("/opportunities") });

export type FollowUpQueues = Record<"overdue" | "today" | "upcoming", TaskRow[]>;
export const FOLLOW_UPS = ["dashboard-followups"] as const;

/** Your own open follow-ups, cut by the days of your own time zone. */
export const useFollowUps = () =>
  useQuery({
    queryKey: FOLLOW_UPS,
    queryFn: async () => {
      const queues = await apiFetch<FollowUpQueues>("/dashboard/follow-ups");
      // "Today" also holds what was completed or cancelled today. Both pages are for what is left.
      return { ...queues, today: queues.today.filter((t) => t.status === "pending" || t.status === "snoozed") };
    },
  });

export type Me = { id: string; full_name?: string | null; grants_full_access: boolean };
export const useMe = () => useQuery({ queryKey: ["me"], queryFn: () => apiFetch<Me>("/auth/me") });

export type TeamMember = { id: string; full_name: string; avatar_url?: string | null; is_active: boolean };

/** Everyone in the workspace. Only admins may ask for it. */
export const useTeam = (enabled = true) => {
  const { data: me } = useMe();
  return useQuery({
    queryKey: ["team", "names"],
    queryFn: () => apiListAll<TeamMember>("/agents"),
    enabled: enabled && Boolean(me?.grants_full_access),
  });
};
