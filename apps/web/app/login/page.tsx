import { Suspense } from "react";
import { AuthFallback } from "@/components/auth/auth-shell";
import LoginInner from "./login-inner";

export default function LoginPage() {
  return (
    <Suspense fallback={<AuthFallback />}>
      <LoginInner />
    </Suspense>
  );
}
