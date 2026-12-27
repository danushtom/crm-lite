"use client";

import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
  Skeleton,
  cn,
} from "@dracara/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BarChart3,
  Briefcase,
  Building2,
  CalendarDays,
  ChevronsUpDown,
  FileText,
  KanbanSquare,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeft,
  PanelLeftClose,
  PhoneCall,
  Scale,
  Settings,
  Target,
  Users,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo } from "@/components/shared/logo";
import { PlanBanner } from "@/components/billing/plan-banner";
import { AppTopBar, GlobalSearch, pageTitle } from "@/components/layout/app-top-bar";
import { NotificationBell } from "@/components/layout/notification-bell";
import { RouteProgress } from "@/components/layout/route-progress";
import { Avatar } from "@/components/shared/avatar";
import { apiFetch } from "@/lib/api";
import { createClient } from "@/lib/supabase/client";

type MeResponse = {
  full_name?: string | null;
  organization_name: string;
  organization_id: string;
};

type NavItem = { href: string; label: string; icon: LucideIcon };

const nav: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/contacts", label: "Contacts", icon: UsersRound },
  { href: "/leads", label: "Leads", icon: Target },
  { href: "/opportunities", label: "Opportunities", icon: KanbanSquare },
  { href: "/companies", label: "Companies", icon: Briefcase },
  { href: "/follow-ups", label: "Follow-ups", icon: FileText },
  { href: "/calendar", label: "Calendar", icon: CalendarDays },
  { href: "/reports", label: "Reports", icon: BarChart3 },
  { href: "/agents", label: "Agents", icon: Users },
  { href: "/voice-agents", label: "AI Agents", icon: PhoneCall },
  { href: "/settings", label: "Settings", icon: Settings },
];

const COLLAPSED_KEY = "dracara-sidebar-collapsed";

const isAt = (path: string, href: string) => path === href || path.startsWith(`${href}/`);

/**
 * The menu itself, used by the sidebar and by the panel on phones.
 *
 * The highlight glides to an entry the moment it is clicked, not when the page has arrived.
 * Every entry is 40px high with 2px between them, which is what makes that a plain shift.
 */
function NavList({ narrow, onGo }: { narrow?: boolean; onGo?: () => void }) {
  const pathname = usePathname();
  const [going, setGoing] = useState<string | null>(null);
  useEffect(() => setGoing(null), [pathname]);

  const active = nav.findIndex(({ href }) => isAt(going ?? pathname, href));

  return (
    <nav aria-label="Main" className="relative flex flex-col gap-0.5">
      <span
        aria-hidden
        className={cn(
          "absolute inset-x-0 top-0 h-10 rounded-lg bg-accent transition-[transform,opacity] duration-300 ease-glide",
          active < 0 && "opacity-0"
        )}
        style={{ transform: `translateY(${Math.max(active, 0) * 42}px)` }}
      />
      {nav.map(({ href, label, icon: Icon }, index) => (
        <Link
          key={href}
          href={href}
          title={narrow ? label : undefined}
          aria-label={narrow ? label : undefined}
          aria-current={isAt(pathname, href) ? "page" : undefined}
          onNavigate={() => {
            setGoing(href);
            onGo?.();
          }}
          className={cn(
            "group relative flex h-10 items-center gap-3 overflow-hidden whitespace-nowrap rounded-lg px-3 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
            index === active ? "text-accent-foreground" : "text-muted-foreground hover:bg-muted/70 hover:text-foreground"
          )}
        >
          <Icon
            aria-hidden
            className={cn(
              "h-[18px] w-[18px] shrink-0 transition-[transform,color] duration-200 group-hover:scale-110 group-active:scale-95",
              index === active && "text-primary"
            )}
          />
          <span className={cn("transition-opacity duration-200", narrow && "opacity-0")}>{label}</span>
        </Link>
      ))}
    </nav>
  );
}

export function AppShell({
  children,
  user,
}: {
  children: React.ReactNode;
  user: { email: string; id: string };
}) {
  const pathname = usePathname();
  const router = useRouter();
  const qc = useQueryClient();
  const [collapsed, setCollapsed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const { data: me, isError: meFailed } = useQuery({
    queryKey: ["me"],
    queryFn: () => apiFetch<MeResponse>("/auth/me"),
  });

  useEffect(() => {
    try {
      if (localStorage.getItem(COLLAPSED_KEY) === "1") setCollapsed(true);
    } catch {
      /* Blocked storage: the sidebar is simply open. */
    }
  }, []);

  function toggleCollapsed() {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem(COLLAPSED_KEY, next ? "1" : "0");
    } catch {
      /* ignore */
    }
  }

  async function signOut() {
    setLeaving(true);
    const supabase = createClient();
    await supabase.auth.signOut();
    // Lists are kept for a while now. The next person at this screen must not see them.
    qc.clear();
    router.push("/login");
    router.refresh();
  }

  const displayName =
    me?.full_name?.trim() ||
    (user.email?.split("@")[0]?.replace(/\./g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) ?? "User");

  const account = (narrow: boolean) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Account: ${displayName}`}
          className="flex w-full items-center gap-3 overflow-hidden whitespace-nowrap rounded-xl p-1.5 text-left transition-colors hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 data-[state=open]:bg-muted/70"
        >
          <Avatar name={displayName} className="h-9 w-9 text-xs" />
          <span className={cn("min-w-0 flex-1 transition-opacity duration-200", narrow && "opacity-0")}>
            <span className="block truncate text-sm font-semibold text-foreground">{displayName}</span>
            <span className="block truncate text-xs text-muted-foreground">{user.email}</span>
          </span>
          {narrow ? null : <ChevronsUpDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top" className="w-56">
        <DropdownMenuItem onSelect={() => router.push("/settings")}>
          <Settings className="h-4 w-4" /> Settings
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => router.push("/agents")}>
          <Users className="h-4 w-4" /> Team members
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => router.push("/legal/terms")}>
          <Scale className="h-4 w-4" /> Terms and privacy
        </DropdownMenuItem>
        <DropdownMenuItem disabled={leaving} onSelect={() => void signOut()}>
          <LogOut className="h-4 w-4" /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const workspace = (narrow: boolean) => (
    <Link
      href="/settings"
      title={me?.organization_name ?? "Workspace settings"}
      className="flex h-10 items-center gap-2.5 overflow-hidden whitespace-nowrap rounded-lg border border-border/70 px-3 text-sm font-medium text-foreground transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
    >
      <Building2 className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className={cn("min-w-0 flex-1 truncate transition-opacity duration-200", narrow && "opacity-0")}>
        {me ? me.organization_name : meFailed ? "Workspace" : <Skeleton className="h-4 w-24" />}
      </span>
    </Link>
  );

  return (
    <div className="flex min-h-screen bg-[hsl(var(--canvas))]">
      <RouteProgress />
      <aside
        className={cn(
          "sticky top-0 hidden h-screen shrink-0 flex-col overflow-hidden border-r border-border bg-card transition-[width] duration-300 ease-glide md:flex",
          collapsed ? "w-[68px]" : "w-60"
        )}
      >
        <div className="flex h-14 shrink-0 items-center gap-2 overflow-hidden border-b border-border px-3">
          {collapsed ? null : (
            <Link href="/dashboard" className="flex min-w-0 flex-1 items-center gap-2.5 whitespace-nowrap pl-1.5 animate-in fade-in duration-300">
              <Logo className="h-8 w-8 shrink-0" />
              <span>
                <span className="block text-[15px] font-semibold leading-tight tracking-tight text-[#0A1128] dark:text-foreground">
                  CRM Lite
                </span>
                <span className="block text-[11px] font-medium text-muted-foreground">by Dracara</span>
              </span>
            </Link>
          )}
          <Button
            variant="ghost"
            size="icon"
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            className={cn("h-9 w-9 text-muted-foreground", collapsed && "mx-auto")}
            onClick={toggleCollapsed}
          >
            {collapsed ? <PanelLeft className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </Button>
        </div>

        <div className="shrink-0 p-3 pb-0">{workspace(collapsed)}</div>
        <div className="flex-1 overflow-y-auto overflow-x-hidden p-3">
          <NavList narrow={collapsed} />
        </div>

        {/* A "Cloud Storage - 90% / 1.8 GB of 2 GB used" meter used to sit here above an
            "Upgrade Storage" button. All three numbers were literals: nothing measures
            storage, there is no quota endpoint, and there are no plan tiers to upgrade to,
            so the button had no handler either. A usage meter that invents its own reading
            is worse than no meter, and a paywall CTA for a product with no billing is worse
            still. Removed until there is something real to show. */}

        <div className="shrink-0 border-t border-border p-2.5">{account(collapsed)}</div>
      </aside>

      <div className="flex min-h-screen min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 space-y-2 border-b border-border bg-card/95 px-4 py-2 backdrop-blur md:hidden">
          <div className="flex h-10 items-center gap-2">
            <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
              <SheetTrigger asChild>
                <Button variant="ghost" size="icon" className="-ml-2" aria-label="Open menu">
                  <Menu className="h-5 w-5" />
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="flex w-72 flex-col gap-3 p-3">
                <SheetTitle className="flex items-center gap-2.5 px-2 pt-2 text-base"><Logo className="h-7 w-7" /> CRM Lite</SheetTitle>
                <SheetDescription className="sr-only">Go to a part of the app</SheetDescription>
                {workspace(false)}
                <div className="flex-1 overflow-y-auto">
                  <NavList onGo={() => setMenuOpen(false)} />
                </div>
                <div className="border-t border-border pt-2">{account(false)}</div>
              </SheetContent>
            </Sheet>
            <span className="min-w-0 flex-1 truncate text-lg font-semibold tracking-tight">{pageTitle(pathname)}</span>
            <NotificationBell />
          </div>
          <GlobalSearch />
        </header>

        <div className="sticky top-0 z-20 hidden md:block">
          <AppTopBar />
        </div>

        <PlanBanner />

        <main className="flex-1 px-4 pb-5 pt-4 lg:px-6 lg:pb-6">{children}</main>
      </div>
    </div>
  );
}
