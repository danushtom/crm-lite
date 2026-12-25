"use client";

import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError } from "@/lib/api";

/**
 * Going back to a page shows what it had at once and refreshes it only when that is older than
 * half a minute. Without this, every click on the menu loaded everything again.
 */
function createClient(): QueryClient {
  const client: QueryClient = new QueryClient({
    mutationCache: new MutationCache({
      // Whatever was changed may show on any page, so every page asks again when it is opened
      // next. What is on screen right now is refreshed by the change itself. AI answers cost
      // money and are kept until someone asks for new ones.
      onSuccess: () =>
        void client.invalidateQueries({ refetchType: "none", predicate: (query) => query.queryKey[0] !== "ai" }),
    }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        // Asking again does not help when the answer was "no such thing" or "not allowed"; it
        // only kept people looking at a skeleton for seven seconds before they were told.
        retry: (failures, error) =>
          failures < 2 && !(error instanceof ApiError && error.status >= 400 && error.status < 500),
      },
    },
  });
  return client;
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(createClient);

  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
