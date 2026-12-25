"use client";

import { Input } from "@dracara/ui";
import { LayoutGrid, List, Search, X } from "lucide-react";
import type { ReactNode } from "react";
import { Segmented } from "@/components/shared/segmented";
import { useView } from "@/lib/use-url-state";

/**
 * Search box with a clear affordance. Split out so Contacts, Companies and Leads share one
 * implementation instead of three near-copies (Leads previously had no search at all).
 */
export function ToolbarSearch({
  value,
  onChange,
  placeholder,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  label: string;
}) {
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") onChange("");
        }}
        placeholder={placeholder}
        aria-label={label}
        className="h-8 w-full rounded-full border-border/70 bg-card pl-8 pr-8 text-xs sm:w-64"
      />
      {value ? (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => onChange("")}
          className="absolute right-1.5 top-1/2 grid h-5 w-5 -translate-y-1/2 place-items-center rounded-full text-muted-foreground transition-colors animate-in fade-in zoom-in-50 hover:bg-muted hover:text-foreground"
        >
          <X className="h-3 w-3" />
        </button>
      ) : null}
    </div>
  );
}

export type ListView = "list" | "gallery";

const LIST_VIEWS = [
  { value: "list", label: "List", icon: List },
  { value: "gallery", label: "Gallery", icon: LayoutGrid },
] as const;

/** List or gallery, kept in `?view=` so it survives a refresh and can be shared. */
export function useListView() {
  const [view, setView] = useView<ListView>(["list", "gallery"], "list");
  return {
    view,
    switcher: <Segmented label="View" value={view} segments={[...LIST_VIEWS]} onChange={setView} />,
  };
}

/** Toolbar row: filters/search on the left, view switcher and primary action on the right. */
export function ListToolbar({ left, right }: { left?: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex flex-col gap-2.5 xl:flex-row xl:items-center xl:justify-between">
      <div className="flex flex-wrap items-center gap-2">{left}</div>
      <div className="flex flex-wrap items-center gap-2">{right}</div>
    </div>
  );
}
