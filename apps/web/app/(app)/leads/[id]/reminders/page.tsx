"use client";

import { useParams } from "next/navigation";
import { LeadSchedule } from "@/components/meetings/lead-schedule";

export default function RemindersPage() {
  const { id } = useParams<{ id: string }>();
  return <LeadSchedule leadId={id} />;
}
