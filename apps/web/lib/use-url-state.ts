"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Writes to the address without asking the server for the page again. Next.js keeps
 * `useSearchParams` in step with it, so views and searches change at once.
 */
export function writeParams(changes: Record<string, string | null>, how: "push" | "replace") {
  const params = new URLSearchParams(window.location.search);
  for (const [name, value] of Object.entries(changes)) {
    if (value) params.set(name, value);
    else params.delete(name);
  }
  const search = params.toString();
  const url = `${window.location.pathname}${search ? `?${search}` : ""}`;
  if (how === "push") window.history.pushState(null, "", url);
  else window.history.replaceState(null, "", url);
}

/** Which view a page shows, such as "list" or "gallery". It survives a reload and can be shared. */
export function useView<T extends string>(views: readonly T[], fallback: T): [T, (view: T) => void] {
  const found = useSearchParams().get("view") as T | null;
  const view = found && views.includes(found) ? found : fallback;
  const set = useCallback((next: T) => writeParams({ view: next }, "push"), []);
  return [view, set];
}

/**
 * The search text of a list, kept in `?q=`.
 *
 * It used to be read once, when the page opened. Searching from the top bar while already on
 * the list changed the address and nothing else.
 */
export function useSearchText(): [string, (text: string) => void] {
  const pathname = usePathname();
  const inAddress = useSearchParams().get("q") ?? "";
  const [text, setText] = useState(inAddress);
  /** What this hook put into the address itself, to tell it from a change made elsewhere. */
  const written = useRef(inAddress);

  useEffect(() => {
    if (inAddress === written.current) return;
    written.current = inAddress;
    setText(inAddress);
  }, [inAddress]);

  useEffect(() => {
    if (text === written.current) return;
    const timer = setTimeout(() => {
      // The person may have left the page within that moment.
      if (window.location.pathname !== pathname) return;
      written.current = text;
      writeParams({ q: text }, "replace");
    }, 250);
    return () => clearTimeout(timer);
  }, [text, pathname]);

  return [text, setText];
}
