"use client";

import { Button, Card, CardContent } from "@dracara/ui";
import { MessageSquare } from "lucide-react";
import { useParams } from "next/navigation";
import { useMemo } from "react";
import { ActivityFeed, CONVERSATIONS } from "@/components/activities/activity-feed";
import { LogActivityDrawer } from "@/components/activities/log-activity-drawer";
import { PageSection } from "@/components/shared/page-section";
import { EmptyState } from "@/components/shared/states";
import { useActivities } from "@/lib/records";

/** The calls, emails and meetings of a lead. This page used to say "none yet" whatever was logged. */
export default function ConversationsPage() {
  const { id } = useParams<{ id: string }>();
  const { data, isLoading, error, refetch } = useActivities(id);
  const talks = useMemo(() => (data ?? []).filter((a) => CONVERSATIONS.includes(a.type)), [data]);

  return (
    <PageSection
      title="Conversations"
      description="Calls, emails and meetings with this lead."
      action={
        <div className="flex gap-2">
          <LogActivityDrawer leadId={id} type="email" title="Log an email" trigger={<Button variant="outline" size="sm">Log email</Button>} />
          <LogActivityDrawer leadId={id} type="call" title="Log a call" trigger={<Button variant="navy" size="sm">Log call</Button>} />
        </div>
      }
    >
      <Card>
        <CardContent className="p-5">
          <ActivityFeed
            activities={talks}
            loading={isLoading}
            error={data ? null : error}
            onRetry={() => void refetch()}
            empty={
              <EmptyState icon={MessageSquare} title="No conversations yet">
                Log a call or an email and it shows up here.
              </EmptyState>
            }
          />
        </CardContent>
      </Card>
    </PageSection>
  );
}
