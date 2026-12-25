"use client";

import { cn } from "@dracara/ui";
import { useEffect, useRef, useState } from "react";

/**
 * A value in a table that becomes a field when it is used. Enter or leaving it saves, Escape
 * takes it back.
 *
 * It follows the value it is given. The plain `defaultValue` inputs that stood here kept
 * showing what was typed even when the server had refused it.
 */
export function InlineEdit({
  value,
  label,
  placeholder,
  type = "text",
  maxLength,
  onSave,
  className,
}: {
  value: string | null | undefined;
  /** Read out by screen readers, such as "Role of Priya Nair". */
  label: string;
  placeholder: string;
  type?: "text" | "email";
  maxLength?: number;
  /** Null when the field was emptied: the API refuses an empty text. */
  onSave: (value: string | null) => void;
  className?: string;
}) {
  const saved = value ?? "";
  const [draft, setDraft] = useState(saved);
  const input = useRef<HTMLInputElement>(null);
  const cancelled = useRef(false);

  useEffect(() => setDraft(saved), [saved]);

  return (
    <input
      ref={input}
      type={type}
      value={draft}
      aria-label={label}
      placeholder={placeholder}
      maxLength={maxLength}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") input.current?.blur();
        if (e.key === "Escape") {
          cancelled.current = true;
          input.current?.blur();
        }
      }}
      onBlur={() => {
        const next = draft.trim();
        if (cancelled.current || next === saved.trim()) {
          cancelled.current = false;
          setDraft(saved);
          return;
        }
        if (!input.current?.checkValidity()) {
          input.current?.reportValidity();
          setDraft(saved);
          return;
        }
        onSave(next || null);
        // Until the change shows, which is at once, and again if the server refuses it.
        setDraft(saved);
      }}
      className={cn(
        "-mx-2 w-full min-w-28 truncate rounded-md border border-transparent bg-transparent px-2 py-1 text-[13px] text-muted-foreground outline-none transition-[border-color,background-color,box-shadow] duration-150 placeholder:text-muted-foreground/50 hover:border-border hover:bg-card focus:border-ring focus:bg-card focus:text-foreground focus:ring-[3px] focus:ring-ring/20",
        className
      )}
    />
  );
}
