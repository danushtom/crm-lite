"use client";

import { cn } from "@dracara/ui";
import { useState } from "react";
import { initials } from "@/lib/format";

/** Quiet tints, so that the same person or company is recognised from page to page. */
const TINTS = [
  "bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200",
  "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200",
  "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200",
  "bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-200",
  "bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-200",
  "bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-100",
];

function tint(name: string): string {
  let sum = 0;
  for (const letter of name) sum = (sum * 31 + letter.charCodeAt(0)) % 9973;
  return TINTS[sum % TINTS.length];
}

/**
 * Initials circle used in every people/company row. The contacts list, companies list and both
 * galleries each inlined this span with slightly different sizes and dark-mode colours.
 */
export function Avatar({
  name,
  src,
  className,
  square,
}: {
  name: string;
  /** A photo. The initials stand in when there is none, or when it cannot be loaded. */
  src?: string | null;
  className?: string;
  /** Companies use a rounded square rather than a circle, to read as an org not a person. */
  square?: boolean;
}) {
  const [broken, setBroken] = useState<string | null>(null);
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden text-[11px] font-semibold",
        tint(name),
        square ? "rounded-lg" : "rounded-full",
        className
      )}
    >
      {src && src !== broken ? (
        // eslint-disable-next-line @next/next/no-img-element -- addresses are whatever people entered
        <img src={src} alt="" className="h-full w-full object-cover" onError={() => setBroken(src)} />
      ) : (
        initials(name)
      )}
    </span>
  );
}
