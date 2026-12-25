import { AppShell } from "@/components/layout/app-shell";
import { TermsGate } from "@/components/legal/terms-gate";
import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  return (
    <TermsGate email={user.email ?? ""}>
      <AppShell user={{ email: user.email ?? "", id: user.id }}>{children}</AppShell>
    </TermsGate>
  );
}
