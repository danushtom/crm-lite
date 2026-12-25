import { Suspense } from "react";
import { AuthFallback } from "@/components/auth/auth-shell";
import SetPasswordInner from "./set-password-inner";

export default function SetPasswordPage() {
  return (
    <Suspense fallback={<AuthFallback />}>
      <SetPasswordInner />
    </Suspense>
  );
}
