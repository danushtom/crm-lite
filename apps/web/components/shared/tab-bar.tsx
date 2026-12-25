"use client";

import { cn } from "@dracara/ui";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Pop } from "@/components/shared/count";

export type Tab = {
  key: string;
  label: string;
  /** Left out while it is not known yet, so that no zero flashes up. */
  count?: number | null;
  /** For tabs that are pages of their own. Without it the tab only calls `onSelect`. */
  href?: string;
};

const tabClass = (active: boolean) =>
  cn(
    "relative z-10 inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
    active ? "text-foreground" : "text-muted-foreground hover:text-foreground"
  );

/**
 * The tabs of a record. The field behind the chosen one glides over as soon as it is clicked,
 * also when the page behind it still has to come.
 */
export function TabBar({
  label,
  tabs,
  active,
  onSelect,
}: {
  label: string;
  tabs: Tab[];
  active: string;
  onSelect?: (key: string) => void;
}) {
  const bar = useRef<HTMLElement>(null);
  const [mark, setMark] = useState<{ left: number; width: number } | null>(null);
  const [going, setGoing] = useState<string | null>(null);
  useEffect(() => setGoing(null), [active]);
  const current = going ?? active;

  useLayoutEffect(() => {
    const element = bar.current;
    if (!element) return;
    const place = () => {
      const tab = element.querySelector<HTMLElement>("[data-current=true]");
      if (tab) setMark({ left: tab.offsetLeft, width: tab.offsetWidth });
    };
    place();
    // Counts that arrive later, or another font, change how wide the tabs are.
    const watcher = new ResizeObserver(place);
    for (const tab of element.querySelectorAll("[data-current]")) watcher.observe(tab);
    return () => watcher.disconnect();
  }, [current, tabs.length]);

  // On a phone the bar scrolls sideways; the chosen tab must not be out of sight.
  useEffect(() => {
    const element = bar.current;
    if (element && mark) element.scrollTo({ left: mark.left - (element.clientWidth - mark.width) / 2, behavior: "smooth" });
  }, [mark]);

  return (
    <nav
      ref={bar}
      aria-label={label}
      className="relative flex max-w-full gap-0.5 overflow-x-auto rounded-full border border-border/70 bg-muted/50 p-1 [scrollbar-width:none] sm:w-fit"
    >
      {mark ? (
        <span
          aria-hidden
          className="absolute left-0 top-1 h-8 rounded-full bg-card shadow-sm ring-1 ring-border/60 transition-[transform,width] duration-300 ease-glide"
          style={{ width: mark.width, transform: `translateX(${mark.left}px)` }}
        />
      ) : null}
      {tabs.map((tab) => {
        const chosen = tab.key === current;
        const content = (
          <>
            {tab.label}
            {tab.count ? <Pop value={tab.count} className="text-xs font-normal text-muted-foreground" /> : null}
          </>
        );
        return tab.href ? (
          <Link
            key={tab.key}
            href={tab.href}
            data-current={chosen}
            aria-current={tab.key === active ? "page" : undefined}
            onNavigate={() => setGoing(tab.key)}
            className={tabClass(chosen)}
          >
            {content}
          </Link>
        ) : (
          <button
            key={tab.key}
            type="button"
            data-current={chosen}
            aria-pressed={chosen}
            onClick={() => onSelect?.(tab.key)}
            className={tabClass(chosen)}
          >
            {content}
          </button>
        );
      })}
    </nav>
  );
}

/** For tabs that are pages: the one whose address fits best. */
export function useActiveTab(tabs: Tab[]): string {
  const pathname = usePathname();
  const fitting = tabs.filter((tab) => tab.href && (pathname === tab.href || pathname.startsWith(`${tab.href}/`)));
  return fitting.sort((a, b) => (b.href?.length ?? 0) - (a.href?.length ?? 0))[0]?.key ?? tabs[0]?.key ?? "";
}
