"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

/** Quick pages come up before this, and a line that only flashes is worse than none. */
const PATIENCE = 150;
/** A navigation that was called off must not leave the line running for ever. */
const GIVE_UP = 10_000;

/**
 * A thin line at the top of the window while the next page is on its way.
 *
 * Every page is checked on the server before it opens. Until that answered, a click on a link
 * looked as if it had done nothing.
 */
export function RouteProgress() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setBusy(false);
    let show: ReturnType<typeof setTimeout> | undefined;
    let stop: ReturnType<typeof setTimeout> | undefined;
    const clicked = (event: MouseEvent) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!link || link.target === "_blank" || link.hasAttribute("download")) return;
      const to = new URL(link.href, window.location.href);
      if (to.origin !== window.location.origin) return;
      if (to.pathname === window.location.pathname && to.search === window.location.search) return;
      clearTimeout(show);
      clearTimeout(stop);
      show = setTimeout(() => setBusy(true), PATIENCE);
      stop = setTimeout(() => setBusy(false), GIVE_UP);
    };
    document.addEventListener("click", clicked, true);
    return () => {
      document.removeEventListener("click", clicked, true);
      clearTimeout(show);
      clearTimeout(stop);
    };
  }, [pathname, search]);

  if (!busy) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-0.5 overflow-hidden" role="progressbar" aria-label="Loading page">
      <div className="route-progress h-full w-full rounded-full bg-primary" />
    </div>
  );
}
