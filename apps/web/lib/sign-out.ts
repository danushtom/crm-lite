import type { QueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";

/** Ends the session here. A full page load, so that nothing of it stays in memory. */
export async function signOut(client: QueryClient, goTo = "/login") {
  // "local": an account that was just deleted has no session left that could be ended elsewhere.
  await createClient().auth.signOut({ scope: "local" });
  client.clear();
  window.location.assign(goTo);
}
