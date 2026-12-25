"use client";

import {
  Button,
  Input,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
  cn,
  fieldFocus,
} from "@dracara/ui";
import { Trash2, type LucideIcon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { SearchSelect } from "@/components/shared/search-select";

/**
 * Shared chrome for the create/edit side panels.
 *
 * The first two drawers copied the same Sheet scaffolding, label styling, footer and pending
 * state between them; a third would have made that a pattern by accident. Everything specific
 * to a resource lives in the form passed as children.
 */

export const selectClass = cn(
  "flex h-9 w-full cursor-pointer rounded-lg border border-input bg-card px-3 py-1 text-sm shadow-sm",
  fieldFocus
);

export const textareaClass = cn(
  "flex w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground",
  fieldFocus
);

export const labelClass = "text-sm font-medium text-foreground";

export function Field({
  label,
  htmlFor,
  required,
  hint,
  error,
  children,
}: {
  label: string;
  htmlFor?: string;
  required?: boolean;
  hint?: string;
  error?: string | null;
  children: ReactNode;
}) {
  return (
    <div className="space-y-2">
      <label htmlFor={htmlFor} className={labelClass}>
        {label}
        {required ? <span className="ml-1 text-destructive">*</span> : null}
      </label>
      {children}
      {error ? (
        <p className="text-xs text-destructive animate-in fade-in slide-in-from-top-1 duration-200">{error}</p>
      ) : hint ? (
        <p className="text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

export function TextField({
  label,
  id,
  value,
  onChange,
  required,
  hint,
  error,
  ...rest
}: {
  label: string;
  id: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  hint?: string;
  error?: string | null;
} & Omit<React.ComponentProps<typeof Input>, "value" | "onChange" | "id">) {
  return (
    <Field label={label} htmlFor={id} required={required} hint={hint} error={error}>
      <Input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={Boolean(error)}
        {...rest}
      />
    </Field>
  );
}

export function TextareaField({
  label,
  id,
  value,
  onChange,
  required,
  hint,
  error,
  rows = 6,
  ...rest
}: {
  label: string;
  id: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  hint?: string;
  error?: string | null;
  rows?: number;
} & Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange" | "id" | "rows">) {
  return (
    <Field label={label} htmlFor={id} required={required} hint={hint} error={error}>
      <textarea
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={rows}
        aria-invalid={Boolean(error)}
        className={textareaClass}
        {...rest}
      />
    </Field>
  );
}

/** A `SelectField` to type in, for companies, contacts and whatever else grows. */
export function SearchField({
  label,
  required,
  hint,
  ...select
}: { label: string; required?: boolean; hint?: string } & React.ComponentProps<typeof SearchSelect>) {
  return (
    <Field label={label} htmlFor={select.id} required={required} hint={hint}>
      <SearchSelect {...select} />
    </Field>
  );
}

export function SelectField<T extends string>({
  label,
  id,
  value,
  onChange,
  options,
  placeholder,
  required,
  disabled,
  hint,
}: {
  label: string;
  id: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: T; label: string }[];
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  hint?: string;
}) {
  return (
    <Field label={label} htmlFor={id} required={required} hint={hint}>
      <select
        id={id}
        className={selectClass}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required={required}
        disabled={disabled}
      >
        {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

/** For the footer of a drawer. The first click asks, the second one deletes. */
export function DrawerDelete({ pending, onConfirm }: { pending: boolean; onConfirm: () => void }) {
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    if (!asked) return;
    const timer = setTimeout(() => setAsked(false), 4000);
    return () => clearTimeout(timer);
  }, [asked]);
  return (
    <Button
      type="button"
      variant={asked ? "destructive" : "ghost"}
      pending={pending}
      className={cn(!asked && "text-destructive hover:bg-destructive/10 hover:text-destructive")}
      onClick={() => {
        if (asked) onConfirm();
        setAsked(!asked);
      }}
    >
      {pending ? null : <Trash2 className="h-4 w-4" />}
      {asked ? "Yes, delete" : "Delete"}
    </Button>
  );
}

export function EntityDrawer({
  trigger,
  title,
  description,
  icon: Icon,
  submitLabel,
  pendingLabel,
  onSubmit,
  canSubmit,
  isPending,
  onOpenChange,
  open,
  destructiveAction,
  submitVariant = "navy",
  children,
}: {
  /** Leave out when something else opens the drawer, and pass `open` instead. */
  trigger?: ReactNode;
  title: string;
  description?: string;
  icon: LucideIcon;
  submitLabel: string;
  pendingLabel?: string;
  onSubmit: () => void;
  canSubmit: boolean;
  isPending: boolean;
  /** Controlled mode; omit to let the drawer manage its own open state. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Rendered on the left of the footer — a delete action, typically. */
  destructiveAction?: ReactNode;
  /** "destructive" for panels whose whole point is to delete something. */
  submitVariant?: "navy" | "destructive";
  children: ReactNode;
}) {
  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = open !== undefined;
  const isOpen = isControlled ? open : internalOpen;

  const setOpen = (next: boolean) => {
    if (!isControlled) setInternalOpen(next);
    onOpenChange?.(next);
  };

  return (
    <Sheet open={isOpen} onOpenChange={setOpen}>
      {trigger ? <SheetTrigger asChild>{trigger}</SheetTrigger> : null}
      <SheetContent
        side="right"
        className="flex w-full flex-col overflow-y-auto border-l border-border/60 sm:max-w-[540px]"
      >
        <SheetHeader className="border-b border-border/50 pb-4">
          {/* Brand accent, not the indigo this was built with -- indigo appears nowhere else
              in the design and made every drawer look like a different product. */}
          <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-[#0B7FB3]/10 text-[#0B7FB3] dark:bg-[#0B7FB3]/20 dark:text-[#4FB8E3]">
            <Icon className="h-5 w-5" />
          </div>
          <SheetTitle className="text-xl">{title}</SheetTitle>
          {description ? <SheetDescription>{description}</SheetDescription> : null}
        </SheetHeader>

        <form
          className="flex flex-1 flex-col"
          onSubmit={(e) => {
            e.preventDefault();
            if (canSubmit && !isPending) onSubmit();
          }}
        >
          <div className="flex-1 space-y-4 py-6">{children}</div>

          <SheetFooter
            className={cn(
              // Always in reach, however long the form is.
              "sticky -bottom-6 -mx-6 -mb-6 border-t border-border/50 bg-background/95 px-6 py-4 backdrop-blur",
              destructiveAction && "sm:justify-between"
            )}
          >
            {destructiveAction ?? null}
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant={submitVariant} pending={isPending} disabled={!canSubmit}>
                {isPending ? (pendingLabel ?? "Saving…") : submitLabel}
              </Button>
            </div>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
