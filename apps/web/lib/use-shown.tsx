"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Draws a long list a piece at a time, and the next piece when its end comes into view.
 * Returns the rows to draw, and an element to put after them.
 */
export function useShown<T>(rows: T[], step = 30): [T[], ReactNode] {
  const [limit, setLimit] = useState(step);
  const end = useRef<HTMLDivElement>(null);
  const more = rows.length > limit;

  useEffect(() => {
    if (!more || !end.current) return;
    const watcher = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setLimit((current) => current + step);
      },
      { rootMargin: "300px" }
    );
    watcher.observe(end.current);
    return () => watcher.disconnect();
    // `limit` belongs here: the end moves down with every piece, and may still be in view.
  }, [more, limit, step]);

  return [more ? rows.slice(0, limit) : rows, more ? <div ref={end} key="end" className="h-px" aria-hidden /> : null];
}
