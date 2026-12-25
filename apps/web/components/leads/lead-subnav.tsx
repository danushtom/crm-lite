"use client";

import { CONVERSATIONS } from "@/components/activities/activity-feed";
import { TabBar, useActiveTab, type Tab } from "@/components/shared/tab-bar";
import { useLead, useLeadTasks } from "@/lib/records";

/** The counts are real. They were the fixed numbers 1, 0, 1, 1 and 1 on every lead. */
export function LeadSubnav({ id }: { id: string }) {
  const { data } = useLead(id);
  const { data: tasks } = useLeadTasks(id);
  const base = `/leads/${id}`;
  const tabs: Tab[] = [
    { key: "overview", href: base, label: "Overview" },
    { key: "notes", href: `${base}/notes`, label: "Notes" },
    {
      key: "conversations",
      href: `${base}/conversations`,
      label: "Conversations",
      count: data?.activities?.filter((a) => CONVERSATIONS.includes(a.type)).length,
    },
    { key: "opportunities", href: `${base}/opportunities`, label: "Opportunities", count: data?.opportunities.length },
    { key: "timeline", href: `${base}/timeline`, label: "Timeline" },
    {
      key: "reminders",
      href: `${base}/reminders`,
      label: "Reminders",
      count: tasks?.filter((t) => t.status === "pending" || t.status === "snoozed").length,
    },
  ];
  return <TabBar label="Lead" tabs={tabs} active={useActiveTab(tabs)} />;
}
