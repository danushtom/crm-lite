"use client";

import type { NegotiationRules, PriceItem } from "@dracara/types";
import { Button, Input, cn, enter } from "@dracara/ui";
import { Handshake, Plus, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { Field, selectClass } from "@/components/shared/entity-drawer";
import { Switch } from "@/components/shared/switch";

export const NO_RULES: NegotiationRules = { enabled: false, currency: "USD", items: [], quote_discount_percent: 0, may_give: [], may_ask: [] };

const CURRENCIES = ["USD", "EUR", "GBP", "INR", "AUD", "CAD", "SGD", "AED"];
const NEW_ITEM: PriceItem = { name: "", list_price: "", lowest_price: "", includes: "" };

/** Prices, and how far the agent may go. What is wrong with them, or null. */
export function rulesProblem(rules: NegotiationRules): string | null {
  for (const item of rules.items) {
    if (!item.name.trim()) return "Give every price a name.";
    if (!(Number(item.list_price) > 0) || !(Number(item.lowest_price) > 0)) return `Enter both prices of ${item.name}.`;
    if (Number(item.lowest_price) > Number(item.list_price)) return `The lowest price of ${item.name} is above its list price.`;
  }
  const names = rules.items.map((i) => i.name.trim().toLowerCase());
  if (new Set(names).size < names.length) return "Two prices have the same name.";
  if (rules.enabled && !rules.items.length && !rules.quote_discount_percent) return "Add a price, or a discount on your proposals.";
  return null;
}

export function NegotiationEditor({ value, onChange, admin }: { value: NegotiationRules; onChange: (rules: NegotiationRules) => void; admin: boolean }) {
  const set = (changes: Partial<NegotiationRules>) => onChange({ ...value, ...changes });
  const setItem = (index: number, changes: Partial<PriceItem>) =>
    set({ items: value.items.map((item, i) => (i === index ? { ...item, ...changes } : item)) });
  const problem = rulesProblem(value);

  return (
    <fieldset disabled={!admin} className="space-y-6">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[hsl(var(--primary))]/10">
          <Handshake className="h-4 w-4 text-[hsl(var(--primary))]" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold">Let it negotiate</h3>
          <p className="text-xs text-muted-foreground">
            It starts at the list price and comes down in small steps, for something in return. It never goes below your lowest price, and it isn&rsquo;t told
            that price, so nobody can talk it out of it. Beyond that, you decide: you get a task with their offer.
          </p>
        </div>
        <Switch on={value.enabled} onChange={(enabled) => set({ enabled })} label="Let it negotiate" disabled={!admin} />
      </div>

      <div className={cn("space-y-6 transition-opacity duration-200", !value.enabled && "opacity-60")}>
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h4 className="text-sm font-medium">Your prices</h4>
            <select aria-label="Currency" className={cn(selectClass, "h-8 w-24 py-0")} value={value.currency} onChange={(e) => set({ currency: e.target.value })}>
              {[...new Set([...CURRENCIES, value.currency])].map((c) => <option key={c}>{c}</option>)}
            </select>
          </div>
          {value.items.map((item, i) => (
            <div key={i} className={cn("grid grid-cols-2 gap-3 rounded-xl border border-border/60 p-3 sm:grid-cols-[minmax(0,2fr)_1fr_1fr_auto]", enter)}>
              <Labelled label="What it is for" className="col-span-2 sm:col-span-1">
                <Input placeholder="Website build" value={item.name} maxLength={120} onChange={(e) => setItem(i, { name: e.target.value })} />
              </Labelled>
              <Labelled label="List price">
                <Input type="number" min={0} step="any" inputMode="decimal" value={item.list_price} onChange={(e) => setItem(i, { list_price: e.target.value })} />
              </Labelled>
              <Labelled label="Lowest price">
                <Input type="number" min={0} step="any" inputMode="decimal" value={item.lowest_price} onChange={(e) => setItem(i, { lowest_price: e.target.value })} />
              </Labelled>
              <Button type="button" variant="ghost" size="icon" className="self-end text-muted-foreground hover:text-destructive" aria-label={`Remove ${item.name || "this price"}`} onClick={() => set({ items: value.items.filter((_, x) => x !== i) })}>
                <Trash2 className="h-4 w-4" />
              </Button>
              <Input aria-label="What they get" placeholder="What they get for it" className="col-span-2 sm:col-span-4" value={item.includes} maxLength={300} onChange={(e) => setItem(i, { includes: e.target.value })} />
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" disabled={!admin || value.items.length >= 20} onClick={() => set({ items: [...value.items, NEW_ITEM] })}>
            <Plus className="h-3.5 w-3.5" /> Add a price
          </Button>
        </section>

        <Field label="Discount on a proposal you already sent" htmlFor="quote-discount" hint="How many percent it may go below the value of the deal in your CRM. 0 means it doesn't.">
          <Input id="quote-discount" type="number" inputMode="numeric" min={0} max={50} className="w-28" value={value.quote_discount_percent} onChange={(e) => set({ quote_discount_percent: Math.min(50, Math.max(0, Number.parseInt(e.target.value, 10) || 0)) })} />
        </Field>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Lines id="may-ask" label="What it asks for in return" placeholder={"Half of it up front\nA decision this week"} value={value.may_ask} onChange={(may_ask) => set({ may_ask })} />
          <Lines id="may-give" label="What it can give instead of a discount" placeholder={"Two more weeks of support\nPayment in three parts"} value={value.may_give} onChange={(may_give) => set({ may_give })} />
        </div>
      </div>

      {problem ? <p className="text-xs text-destructive">{problem}</p> : null}
      {admin ? null : <p className="text-xs text-muted-foreground">Only an admin can change prices.</p>}
    </fieldset>
  );
}

function Labelled({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <label className={cn("space-y-1 text-xs text-muted-foreground", className)}>
      {label}
      {children}
    </label>
  );
}

function Lines({ id, label, placeholder, value, onChange }: { id: string; label: string; placeholder: string; value: string[]; onChange: (lines: string[]) => void }) {
  return (
    <Field label={label} htmlFor={id} hint="One on each line, up to ten.">
      <textarea
        id={id}
        rows={3}
        placeholder={placeholder}
        className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(var(--ring))] disabled:opacity-60"
        value={value.join("\n")}
        onChange={(e) => onChange(e.target.value.split("\n").slice(0, 10).map((l) => l.slice(0, 200)))}
      />
    </Field>
  );
}

/** Without the empty lines that typing leaves behind. */
export const tidyRules = (rules: NegotiationRules): NegotiationRules => ({
  ...rules,
  items: rules.items.map((i) => ({ ...i, name: i.name.trim(), includes: i.includes.trim() })),
  may_give: rules.may_give.map((l) => l.trim()).filter(Boolean),
  may_ask: rules.may_ask.map((l) => l.trim()).filter(Boolean),
});
