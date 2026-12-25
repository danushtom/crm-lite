"use client";

import { cn, fieldFocus } from "@dracara/ui";
import { Check, ChevronsUpDown } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";

export type SearchOption = { value: string; label: string; hint?: string | null };

/** More than this is not read by anybody; typing narrows it down. */
const SHOWN = 60;

/**
 * A dropdown to type in, for lists that grow with the workspace. A plain select of six hundred
 * companies can only be scrolled.
 */
export function SearchSelect({
  id,
  value,
  onChange,
  options,
  placeholder,
  empty = "Nothing found",
  disabled,
  clearable,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  options: SearchOption[];
  placeholder: string;
  /** What to say when nothing matches. */
  empty?: string;
  disabled?: boolean;
  /** Emptying the field takes the choice away. Otherwise what was chosen comes back. */
  clearable?: boolean;
}) {
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  /** Null while nothing was typed: then the field shows what is chosen, and the list everything. */
  const [text, setText] = useState<string | null>(null);
  const [at, setAt] = useState(0);

  const chosen = options.find((option) => option.value === value);
  const found = useMemo(() => {
    const words = (text ?? "").toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return options;
    return options.filter((option) => {
      const own = `${option.label} ${option.hint ?? ""}`.toLowerCase();
      return words.every((word) => own.includes(word));
    });
  }, [options, text]);
  const shown = found.slice(0, SHOWN);

  useEffect(() => {
    if (open) list.current?.querySelector("[data-at=true]")?.scrollIntoView({ block: "nearest" });
  }, [open, at]);

  const show = () => {
    if (open || disabled) return;
    setAt(Math.max(0, options.slice(0, SHOWN).findIndex((option) => option.value === value)));
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    setText(null);
  };
  const choose = (option: SearchOption) => {
    onChange(option.value);
    close();
  };

  return (
    <div className="relative">
      <input
        ref={input}
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && shown[at] ? `${listId}-${at}` : undefined}
        autoComplete="off"
        disabled={disabled}
        placeholder={chosen ? chosen.label : placeholder}
        value={text ?? chosen?.label ?? ""}
        onFocus={(event) => event.target.select()}
        onClick={show}
        onChange={(event) => {
          setText(event.target.value);
          setAt(0);
          setOpen(true);
        }}
        onBlur={() => {
          if (clearable && text === "") onChange("");
          close();
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            if (!open) show();
            else setAt((now) => Math.min(Math.max(now + (event.key === "ArrowDown" ? 1 : -1), 0), shown.length - 1));
          } else if (event.key === "Enter" && open) {
            // Chooses, instead of sending the form.
            event.preventDefault();
            if (shown[at]) choose(shown[at]);
          } else if (event.key === "Escape" && open) {
            // Only the list. The panel around it stays open: see SheetContent.
            close();
          }
        }}
        className={cn(
          "h-9 w-full truncate rounded-lg border border-input bg-card py-1 pl-3 pr-9 text-sm shadow-sm placeholder:text-muted-foreground",
          fieldFocus
        )}
      />
      <ChevronsUpDown aria-hidden className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
      {open ? (
        <ul
          ref={list}
          id={listId}
          role="listbox"
          // The field must keep the focus, or it would close the list before the click arrives.
          onMouseDown={(event) => event.preventDefault()}
          className="absolute inset-x-0 top-full z-50 mt-1 max-h-64 overflow-y-auto rounded-xl border border-border/70 bg-popover p-1.5 text-popover-foreground shadow-lg animate-in fade-in slide-in-from-top-1 duration-150"
        >
          {shown.map((option, index) => (
            <li
              key={option.value}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={option.value === value}
              data-at={index === at}
              onMouseMove={() => setAt(index)}
              onClick={() => choose(option)}
              className={cn("flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm", index === at && "bg-accent")}
            >
              <Check aria-hidden className={cn("h-3.5 w-3.5 shrink-0 text-primary", option.value !== value && "opacity-0")} />
              <span className="min-w-0 flex-1 truncate">{option.label}</span>
              {option.hint ? <span className="shrink-0 text-xs text-muted-foreground">{option.hint}</span> : null}
            </li>
          ))}
          {found.length === 0 ? <li className="px-2 py-3 text-center text-sm text-muted-foreground">{empty}</li> : null}
          {found.length > SHOWN ? (
            <li className="px-2 py-1.5 text-center text-xs text-muted-foreground">
              {found.length - SHOWN} more. Type to find one.
            </li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}
