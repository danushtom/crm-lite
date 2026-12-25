"use client";

import { useParams } from "next/navigation";
import { LeadSchedule } from "@/components/meetings/lead-schedule";
import { useOpportunity } from "@/lib/records";

export default function OpportunityRemindersPage() {
  const { id } = useParams<{ id: string }>();
  const { data: opp } = useOpportunity(id);
  return <LeadSchedule leadId={opp?.lead_id} />;
}
