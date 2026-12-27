import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthFallback } from "@/components/auth/auth-shell";
import ConsentInner from "./consent-inner";

export const metadata: Metadata = { title: "Connect an AI app", robots: { index: false } };

/** Supabase sends people here when an AI app wants to work for them. The middleware has asked them to
 *  sign in, and for their second step, before they see it. */
export default function ConsentPage() {
  return (
    <Suspense fallback={<AuthFallback />}>
      <ConsentInner />
    </Suspense>
  );
}
