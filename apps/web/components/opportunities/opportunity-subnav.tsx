"use client";

import { TabBar, useActiveTab, type Tab } from "@/components/shared/tab-bar";
import { useOpportunity } from "@/lib/records";

export function OpportunitySubnav({ id }: { id: string }) {
  const { data } = useOpportunity(id);
  const base = `/opportunities/${id}`;
  const tabs: Tab[] = [
    { key: "overview", href: base, label: "Overview" },
    { key: "proposals", href: `${base}/proposals`, label: "Proposals", count: data?.proposals?.length },
    { key: "notes", href: `${base}/notes`, label: "Notes" },
    { key: "timeline", href: `${base}/timeline`, label: "Timeline" },
    { key: "reminders", href: `${base}/reminders`, label: "Reminders" },
  ];
  return <TabBar label="Opportunity" tabs={tabs} active={useActiveTab(tabs)} />;
}
