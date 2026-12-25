"use client";

/**
 * "Draft with AI" on the proposals page.
 *
 * Deliberately not a one-click "generate and save". The backend writes the draft as a new
 * proposal version, and this shows the founder what it wrote before they go and edit it — a
 * proposal is a commercial document with a price in it, and the product claim is "3x faster to a
 * first draft", not "proposals nobody read".
 *
 * Hidden entirely when AI is not configured, so the button never sits there returning a 501.
 */

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Badge, Button, Sheet, SheetContent, SheetDescription, SheetTitle } from "@dracara/ui";
import { Check, Copy, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { ApiError, apiFetch } from "@/lib/api";

type AiStatus = { enabled: boolean; configured: boolean; detail: string };

type DraftResponse = {
  proposal_id: string;
  version: number;
  title: string;
  markdown: string;
  tokens_used: number;
};

export function DraftWithAiButton({ opportunityId }: { opportunityId: string }) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<DraftResponse | null>(null);
  const [copied, setCopied] = useState(false);

  const { data: status } = useQuery({
    queryKey: ["ai", "status"],
    queryFn: () => apiFetch<AiStatus>("/ai/status"),
    // The deployment's configuration does not change between page views.
    staleTime: 5 * 60 * 1000,
  });

  const mutation = useMutation({
    mutationFn: () =>
      apiFetch<DraftResponse>(`/ai/proposals/${opportunityId}/draft`, {
        method: "POST",
        body: JSON.stringify({}),
      }),
    onSuccess: (data) => {
      setDraft(data);
      // The draft is a real proposal version, so the list behind this panel is now stale.
      void queryClient.invalidateQueries({ queryKey: ["opportunity", opportunityId] });
      toast.success(`Draft saved as version ${data.version}`);
    },
    onError: (err) => {
      toast.error(
        err instanceof ApiError ? err.message : "Could not draft this proposal. Please try again.",
      );
    },
  });

  if (!status?.configured) return null;

  const copy = async () => {
    if (!draft) return;
    await navigator.clipboard.writeText(draft.markdown);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => mutation.mutate()}
        pending={mutation.isPending}
      >
        {mutation.isPending ? null : <Sparkles className="h-3.5 w-3.5 text-[#0B7FB3]" />}
        {mutation.isPending ? "Drafting…" : "Draft with AI"}
      </Button>

      <Sheet open={draft !== null} onOpenChange={(open) => !open && setDraft(null)}>
        {draft ? (
          <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-2xl">
            <div className="flex items-start justify-between gap-4 border-b border-border py-4 pl-5 pr-14">
              <div>
                <SheetTitle className="text-sm font-semibold">{draft.title}</SheetTitle>
                <div className="mt-1 flex items-center gap-2">
                  <Badge variant="secondary" className="text-[11px]">
                    Version {draft.version} · draft
                  </Badge>
                  <span className="text-[11px] text-muted-foreground">
                    {draft.tokens_used.toLocaleString()} tokens
                  </span>
                </div>
              </div>
              <Button variant="outline" size="sm" onClick={() => void copy()}>
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? "Copied" : "Copy"}
              </Button>
            </div>

            <div className="border-b border-border bg-muted/40 px-5 py-2.5">
              <SheetDescription className="text-xs leading-relaxed">
                A first draft, saved as a new version. Anything in{" "}
                <code className="rounded bg-muted px-1">[CONFIRM: …]</code> is a gap the AI would
                not guess at — fill those in before this goes anywhere near a client.
              </SheetDescription>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              <pre className="whitespace-pre-wrap break-words font-sans text-sm leading-relaxed text-foreground">
                {draft.markdown}
              </pre>
            </div>
          </SheetContent>
        ) : null}
      </Sheet>
    </>
  );
}
