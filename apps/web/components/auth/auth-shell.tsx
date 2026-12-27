import { Card, CardContent, CardDescription, CardHeader, CardTitle, Skeleton } from "@dracara/ui";
import Link from "next/link";
import type { ReactNode } from "react";

/** The centred card every signed-out screen (sign in, sign up, reset, invite) shares. */
export function AuthShell({
  title,
  description,
  children,
  footer,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="grid min-h-screen grid-rows-[1fr_auto] items-center justify-items-center gap-4 bg-[hsl(var(--canvas))] p-4">
      <Card className="w-full max-w-md rounded-2xl shadow-[0_8px_40px_-16px_rgba(15,23,42,0.18)] animate-in fade-in slide-in-from-bottom-2 duration-500">
        <CardHeader className="space-y-1">
          <p className="flex items-center gap-2.5 pb-2 text-sm font-semibold text-foreground"><Logo className="h-8 w-8" /> CRM Lite <span className="font-normal text-muted-foreground">by Dracara</span></p>
          {title ? <CardTitle className="text-2xl font-semibold tracking-tight">{title}</CardTitle> : null}
          {description ? <CardDescription>{description}</CardDescription> : null}
        </CardHeader>
        <CardContent>
          {children}
          {footer ? <div className="mt-6 text-center text-sm text-muted-foreground">{footer}</div> : null}
        </CardContent>
      </Card>
      <nav aria-label="Legal" className="flex gap-4 text-xs text-muted-foreground">
        <Link href="/legal/terms" className="underline-offset-4 hover:text-foreground hover:underline">Terms</Link>
        <Link href="/legal/privacy" className="underline-offset-4 hover:text-foreground hover:underline">Privacy</Link>
        <Link href="/legal/contact" className="underline-offset-4 hover:text-foreground hover:underline">Contact</Link>
      </nav>
    </div>
  );
}

export const authButtonClass =
  "h-10 w-full bg-[#0A1128] font-semibold text-white hover:bg-[#1a2a53] hover:shadow-md";

/** Stands where the form will be, for the moment it takes to read the address. */
export function AuthFallback() {
  return (
    <AuthShell title="">
      <div className="space-y-5" aria-busy aria-label="Loading">
        <Skeleton className="h-7 w-32" />
        <Skeleton className="h-9 w-full rounded-lg" />
        <Skeleton className="h-9 w-full rounded-lg" />
        <Skeleton className="h-10 w-full rounded-full" />
      </div>
    </AuthShell>
  );
}

export function AuthLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="font-medium text-foreground underline underline-offset-4 hover:opacity-80">
      {children}
    </Link>
  );
}

export function MissingEnvNotice() {
  return (
    <p className="text-sm text-muted-foreground">
      Configure <code className="rounded bg-muted px-1 py-0.5 text-xs">NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
      <code className="rounded bg-muted px-1 py-0.5 text-xs">NEXT_PUBLIC_SUPABASE_ANON_KEY</code> in{" "}
      <code className="rounded bg-muted px-1 py-0.5 text-xs">apps/web/.env.local</code>.
    </p>
  );
}

export function Field({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        {hint}
      </div>
      {children}
    </div>
  );
}import { Logo } from "@/components/shared/logo";

