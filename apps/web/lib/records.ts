"use client";

import type {
  ActivityRow,
  CompanyRow,
  ContactRow,
  LeadIntelligenceRow,
  LeadRow,
  MeetingRow,
  OpportunityRow,
  OpportunitySummaryRow,
  ProposalRow,
  TaskRow,
} from "@dracara/types";
import { useQuery } from "@tanstack/react-query";
import { apiFetch, apiListAll } from "@/lib/api";

/**
 * Single records, each under one name and with one request.
 *
 * The header, the tabs and the page of a record all ask for it. Two of them used the same name
 * for different requests, one with the recent activity and one without, so which one was shown
 * depended on the page the reader came from.
 */

export type LeadBundle = {
  lead: LeadRow;
  lead_intelligence: LeadIntelligenceRow | null;
  opportunities: OpportunitySummaryRow[];
  /** The latest fifty. */
  activities?: ActivityRow[];
};

export type OpportunityBundle = OpportunityRow & { proposals?: ProposalRow[] };

export const useLead = (id: string | null | undefined) =>
  useQuery({
    queryKey: ["lead", id],
    queryFn: () => apiFetch<LeadBundle>(`/leads/${id}?include_related=true`),
    enabled: Boolean(id),
  });

/** The pursuit a lead is judged by: the active one, else the most recent. */
export function pursuitOf(bundle: LeadBundle | undefined): OpportunitySummaryRow | null {
  const pursuits = bundle?.opportunities ?? [];
  return pursuits.find((o) => o.status === "active") ?? pursuits[0] ?? null;
}

export const useOpportunity = (id: string | null | undefined) =>
  useQuery({
    queryKey: ["opportunity", id],
    queryFn: () => apiFetch<OpportunityBundle>(`/opportunities/${id}`),
    enabled: Boolean(id),
  });

export const useCompany = (id: string | null | undefined) =>
  useQuery({
    queryKey: ["companies", id],
    queryFn: () => apiFetch<CompanyRow>(`/companies/${id}`),
    enabled: Boolean(id),
  });

export const useContact = (id: string | null | undefined) =>
  useQuery({
    queryKey: ["contacts", id],
    queryFn: () => apiFetch<ContactRow>(`/contacts/${id}`),
    enabled: Boolean(id),
  });

export const useActivities = (leadId: string | null | undefined) =>
  useQuery({
    queryKey: ["activities", leadId],
    queryFn: () => apiListAll<ActivityRow>(`/leads/${leadId}/activities`),
    enabled: Boolean(leadId),
  });

export const useLeadTasks = (leadId: string | null | undefined) =>
  useQuery({
    queryKey: ["tasks", leadId],
    queryFn: () => apiListAll<TaskRow>(`/leads/${leadId}/tasks`),
    enabled: Boolean(leadId),
  });

export const useLeadMeetings = (leadId: string | null | undefined) =>
  useQuery({
    queryKey: ["meetings", leadId],
    queryFn: () => apiListAll<MeetingRow>(`/leads/${leadId}/meetings`),
    enabled: Boolean(leadId),
  });
