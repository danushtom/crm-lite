"use client";

import { Button, type ButtonProps } from "@dracara/ui";
import { useQueryClient } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api";
import { useApiMutation } from "@/lib/use-api-mutation";

/** Opens a first opportunity against a lead that has none. */
export function OpenPursuitButton({ leadId, children, ...props }: { leadId: string } & ButtonProps) {
  const qc = useQueryClient();
  const open = useApiMutation({
    errorTitle: "Could not open an opportunity",
    mutationFn: () =>
      apiFetch(`/leads/${leadId}/opportunities`, {
        method: "POST",
        body: JSON.stringify({ title: "New pursuit" }),
      }),
    onSuccess: async () => {
      toast.success("Opportunity opened");
      for (const key of ["lead", "leads", "lead-opportunities", "opportunities", "dashboard"]) {
        void qc.invalidateQueries({ queryKey: [key] });
      }
    },
  });
  return (
    <Button size="sm" pending={open.isPending} onClick={() => open.mutate()} {...props}>
      {open.isPending ? null : <Sparkles className="h-3.5 w-3.5" />}
      {children ?? "Open an opportunity"}
    </Button>
  );
}
