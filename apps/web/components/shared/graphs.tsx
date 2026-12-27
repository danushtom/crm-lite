"use client";

import { TableIcon, TrendingDownIcon, TrendingUpIcon } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useId, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { Button, cardShell, cn, enter } from "@dracara/ui";
import Link from "next/link";
import { CountUp } from "@/components/shared/count";

// The charts of the dashboards. One colour carries the figures, grey stands beside it, and green,
// amber and red are only for states, with a word next to them. What has a `to` leads to its list.

export interface Item { label: string; value: number; to?: string; /** Said more quietly under the pointer. */ note?: string; /** The longer name for the pointer, where `label` is short. */ full?: string }

const whole = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 });
export const plain = (value: number) => whole.format(value);

/** A round number at or above the largest value, so that the lines fall on readable figures. */
export function top(most: number) {
  if (most <= 0) return 1;
  if (most <= 4) return 4;
  const size = 10 ** Math.floor(Math.log10(most));
  const end = ([1, 1.2, 1.5, 2, 3, 4, 5, 6, 8, 10].find((step) => step * size >= most) ?? 10) * size;
  // The line in the middle should not stand for half a person.
  return end < 100 && end % 2 === 1 ? end + 1 : end;
}

const FOCUS = "outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50";

/** Leads somewhere if there is somewhere to go, and is a plain part of the chart if not. */
function Part({ to, label, className, children, ...rest }: { to?: string; label: string; className?: string; children?: ReactNode; onPointerEnter?: () => void; onFocus?: () => void; onBlur?: () => void; style?: CSSProperties }) {
  if (to) return <Link href={to} aria-label={label} className={cn("cursor-pointer", FOCUS, className)} {...rest}>{children}</Link>;
  return <span role="img" aria-label={label} className={className} {...rest}>{children}</span>;
}

/** What is under the pointer, above the chart and never outside it. */
function Tip({ at, children }: { /** From 0 at the left to 1. */ at: number; children: ReactNode }) {
  return (
    <div role="status" className="pointer-events-none absolute -top-2 z-10 w-max max-w-56 animate-in rounded-lg border bg-popover text-popover-foreground px-2.5 py-1.5 text-xs shadow-md duration-100 fade-in-0 zoom-in-95" style={{ left: `${at * 100}%`, translate: `${-at * 100}% -100%` }}>{children}</div>
  );
}

/** A chart in its box, with the same figures as a table for those who would rather read them. */
export function Chart({ title, hint, aside, table, className, children }: { title: string; hint?: ReactNode; aside?: ReactNode; table?: { head: string[]; rows: (string | number)[][] }; className?: string; children: ReactNode }) {
  const [listed, setListed] = useState(false);
  return (
    <section aria-label={title} className={cn("flex min-w-0 flex-col p-4 text-sm", cardShell, enter, className)}>
      <div className="mb-3 flex min-h-7 flex-wrap items-start justify-between gap-2">
        <div className="min-w-[9rem] flex-1"><h2 className="font-semibold">{title}</h2>{hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}</div>
        <span className="flex shrink-0 items-center gap-1">{aside}{table && table.rows.length > 0 && <Button variant="ghost" size="icon" aria-pressed={listed} aria-label={listed ? "Show the chart" : "Show as a table"} title={listed ? "Show the chart" : "Show as a table"} onClick={() => setListed(!listed)} className={cn("h-7 w-7", listed ? "text-primary" : "text-muted-foreground")}><TableIcon className="h-4 w-4" /></Button>}</span>
      </div>
      <div key={String(listed)} className="flex min-w-0 flex-1 animate-in flex-col justify-end duration-200 fade-in-0">
        {listed && table ? (
          <div className="max-h-72 overflow-auto"><table className="w-full"><thead><tr className="border-b text-left text-xs text-muted-foreground">{table.head.map((one, i) => <th key={one} scope="col" className={cn("py-1.5 pr-3 font-medium last:pr-0", i > 0 && "text-right")}>{one}</th>)}</tr></thead><tbody className="divide-y">{table.rows.map((row, i) => <tr key={i}>{row.map((cell, at) => <td key={at} className={cn("py-1.5 pr-3 last:pr-0", at > 0 && "text-right tabular-nums")}>{cell}</td>)}</tr>)}</tbody></table></div>
        ) : children}
      </div>
    </section>
  );
}

export const NoData = ({ children = "Nothing to show yet." }: { children?: ReactNode }) => <p className="grid min-h-32 flex-1 place-items-center text-center text-muted-foreground">{children}</p>;

/** What the marks of a chart with more than one series stand for. */
export function Legend({ items }: { items: { label: string; look: string }[] }) {
  return <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">{items.map((one) => <li key={one.label} className="flex items-center gap-1.5"><span aria-hidden="true" className={cn("size-2.5 rounded-[3px]", one.look)} />{one.label}</li>)}</ul>;
}

/** The scale beside a chart. The longest label, unseen, makes it as wide as it has to be. */
function Axis({ low = 0, high, format }: { low?: number; high: number; format: (value: number) => string }) {
  const marks = [1, 0.5, 0].map((part) => ({ part, label: format(low + (high - low) * part) }));
  return (
    <div aria-hidden="true" className="relative shrink-0 text-right text-xs whitespace-nowrap text-muted-foreground tabular-nums">
      <span className="invisible grid h-0 justify-items-end overflow-hidden">{marks.map(({ part, label }) => <span key={part}>{label}</span>)}</span>
      {marks.map(({ part, label }) => <span key={part} className="absolute right-0 translate-y-1/2" style={{ bottom: `${part * 100}%` }}>{label}</span>)}
    </div>
  );
}
const Lines = () => <>{[1, 0.5, 0].map((part) => <span key={part} aria-hidden="true" className={cn("absolute inset-x-0 border-t", part > 0 && "border-dashed")} style={{ bottom: `${part * 100}%` }} />)}</>;
/** Where a chart is drawn. It grows with the box around it. */
const FIELD = "min-h-40 flex-1";

/** Upright bars, for something that goes on in time or has an order. `beside` puts a grey bar next to each. */
export function Columns({ items, beside, names, format = plain, axis = format }: { items: Item[]; beside?: number[]; names?: [string, string]; format?: (value: number) => string; axis?: (value: number) => string }) {
  const [at, setAt] = useState<number | null>(null);
  if (items.every((one, i) => !one.value && !beside?.[i])) return <NoData />;
  const most = top(Math.max(...items.map((one) => one.value), ...(beside ?? [])));
  const every = Math.ceil(items.length / 8);
  const shown = at === null ? undefined : items[at];
  const bar = (value: number, look: string, i: number) => <span className={cn("block w-full max-w-9 origin-bottom animate-in rounded-t-[4px] transition-colors duration-150 fade-in-0 slide-in-from-bottom-3", look)} style={{ height: `${(value / most) * 100}%`, minHeight: value > 0 ? 3 : 0, animationDuration: `${220 + Math.min(i, 14) * 25}ms` }} />;
  return (
    <figure className="flex flex-1 flex-col pt-1.5">
      {beside && names && <Legend items={[{ label: names[0], look: "bg-primary" }, { label: names[1], look: "bg-foreground/20" }]} />}
      <div className="flex min-w-0 flex-1 gap-2">
        <div className="flex flex-col pb-[22px]"><div className="flex flex-1"><Axis high={most} format={axis} /></div></div>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className={cn("relative", FIELD)} onPointerLeave={() => setAt(null)}>
            <Lines />
            <div className="absolute inset-0 flex">
              {items.map((one, i) => (
                <Part key={i} to={one.to} label={`${one.full ?? one.label}: ${format(one.value)}${beside ? `, ${names?.[1]} ${format(beside[i] ?? 0)}` : ""}`} onPointerEnter={() => setAt(i)} onFocus={() => setAt(i)} onBlur={() => setAt(null)} className={cn("flex h-full min-w-0 flex-1 items-end justify-center rounded-md transition-colors", at === i && "bg-muted/60")}>
                  <span className="flex h-full w-2/3 items-end justify-center gap-0.5">{bar(one.value, at === null || at === i ? "bg-primary" : "bg-primary/45", i)}{beside && bar(beside[i] ?? 0, "bg-foreground/20", i)}</span>
                </Part>
              ))}
            </div>
            {shown && at !== null && <Tip at={(at + 0.5) / items.length}><b className="block font-medium">{shown.full ?? shown.label}</b><span className="tabular-nums">{names ? `${names[0]}: ` : ""}{format(shown.value)}</span>{beside && <span className="block text-muted-foreground tabular-nums">{names?.[1]}: {format(beside[at] ?? 0)}</span>}{shown.note && <span className="block text-muted-foreground">{shown.note}</span>}</Tip>}
          </div>
          <div aria-hidden="true" className="mt-1.5 flex text-xs text-muted-foreground">{items.map((one, i) => <span key={i} className="relative h-4 flex-1">{i % every === 0 && <span className={cn("absolute left-1/2 -translate-x-1/2 whitespace-nowrap", every > 1 && (i / every) % 2 === 1 && "max-sm:hidden")}>{one.label}</span>}</span>)}</div>
        </div>
      </div>
    </figure>
  );
}

/** Lying bars with their names, for things to compare. The longest come first unless they have an order. */
export function Rows({ items, format = plain, most: given, of, limit, bad }: { items: Item[]; format?: (value: number) => string; /** The end of the scale, such as 100 percent. */ most?: number; /** For what fills up: the size of each. */ of?: number[]; limit?: number; /** What is not good shows in red. */ bad?: (value: number, i: number) => boolean }) {
  const [all, setAll] = useState(false);
  if (items.length === 0) return <NoData />;
  const most = given ?? Math.max(1, ...items.map((one) => one.value));
  const shown = limit && !all ? items.slice(0, limit) : items;
  return (
    <div className="flex-1">
      <ul className="grid gap-0.5">
        {shown.map((one, i) => {
          const wrong = bad?.(one.value, i);
          const inside = (
            <>
              <span className="flex items-baseline justify-between gap-3"><span className="min-w-0 truncate group-hover:text-primary">{one.full ?? one.label}</span><span className={cn("shrink-0 font-medium tabular-nums", wrong && "text-red-700 dark:text-red-300")}>{format(one.value)}{of && <span className="font-normal text-muted-foreground"> of {format(of[i] ?? 0)}</span>}</span></span>
              <span aria-hidden="true" className="mt-1 block h-2 overflow-hidden rounded-full bg-muted"><span className={cn("block h-full origin-left animate-in rounded-full transition-[width] duration-500 slide-in-from-left-4 fade-in-0", wrong ? "bg-red-500" : "bg-primary/80 group-hover:bg-primary")} style={{ width: `${Math.min(100, (one.value / (of ? of[i] || 1 : most)) * 100)}%` }} /></span>
              {one.note && <span className="mt-0.5 block text-xs text-muted-foreground">{one.note}</span>}
            </>
          );
          const look = cn("group -mx-1.5 block rounded-lg px-1.5 py-1.5", FOCUS);
          return <li key={i}>{one.to ? <Link href={one.to} className={cn(look, "transition-colors hover:bg-muted/60")}>{inside}</Link> : <div className={look}>{inside}</div>}</li>;
        })}
      </ul>
      {limit && items.length > limit && <Button variant="ghost" size="sm" className="mt-1" onClick={() => setAll(!all)}>{all ? "Fewer" : `All ${items.length}`}</Button>}
    </div>
  );
}

/** A line through time. `floor` draws a level that it should stay above. */
export function Line({ items, format = plain, low = 0, high, floor, floorName }: { items: (Omit<Item, "value"> & { value: number | null })[]; format?: (value: number) => string; low?: number; high?: number; floor?: number; floorName?: string }) {
  const [at, setAt] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const fade = useId();
  const known = items.flatMap((one, i) => (one.value === null ? [] : [{ i, value: one.value }]));
  if (known.length < 2) return <NoData>There is too little to draw a line yet.</NoData>;
  const most = high ?? top(Math.max(...known.map((one) => one.value)));
  const x = (i: number) => (i / Math.max(1, items.length - 1)) * 100;
  const y = (value: number) => 100 - ((value - low) / (most - low)) * 100;
  const path = known.map(({ i, value }, n) => `${n ? "L" : "M"}${x(i)},${y(value)}`).join("");
  const every = Math.ceil(items.length / 7);
  const move = (clientX: number) => {
    const { left, width } = box.current!.getBoundingClientRect();
    const near = ((clientX - left) / width) * (items.length - 1);
    setAt(known.reduce((best, one) => (Math.abs(one.i - near) < Math.abs(best - near) ? one.i : best), known[0]!.i));
  };
  const shown = at === null ? undefined : items[at];
  return (
    <figure className="flex min-w-0 flex-1 gap-2 pt-1.5">
      <div className="flex flex-col pb-[22px]"><div className="flex flex-1"><Axis low={low} high={most} format={format} /></div></div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div ref={box} className={cn("relative touch-pan-y", FIELD)} onPointerMove={(e) => move(e.clientX)} onPointerLeave={() => setAt(null)}>
          <Lines />
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible text-primary" aria-hidden="true">
            <defs><linearGradient id={fade} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="currentColor" stopOpacity="0.16" /><stop offset="1" stopColor="currentColor" stopOpacity="0" /></linearGradient></defs>
            <path d={`${path}L${x(known.at(-1)!.i)},100L${x(known[0]!.i)},100Z`} fill={`url(#${fade})`} className="animate-in duration-500 fade-in-0" />
            <path d={path} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" className="animate-in duration-500 fade-in-0" />
          </svg>
          {floor !== undefined && <span className="absolute inset-x-0 border-t border-red-400" style={{ top: `${y(floor)}%` }}><span className="absolute right-0 -translate-y-full bg-card/80 px-1 text-xs text-red-700 dark:text-red-300">{floorName}</span></span>}
          {items.map((one, i) => one.value !== null && <Part key={i} to={one.to} label={`${one.full ?? one.label}: ${format(one.value)}`} onFocus={() => setAt(i)} onBlur={() => setAt(null)} className="absolute inset-y-0 block -translate-x-1/2 rounded-md" style={{ left: `${x(i)}%`, width: `${100 / items.length}%` }} />)}
          {shown && at !== null && shown.value !== null && <><span aria-hidden="true" className="pointer-events-none absolute inset-y-0 border-l border-foreground/25" style={{ left: `${x(at)}%` }} /><span aria-hidden="true" className="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary ring-2 ring-card" style={{ left: `${x(at)}%`, top: `${y(shown.value)}%` }} /><Tip at={x(at) / 100}><b className="block font-medium">{shown.full ?? shown.label}</b><span className="tabular-nums">{format(shown.value)}</span>{shown.note && <span className="block text-muted-foreground">{shown.note}</span>}</Tip></>}
        </div>
        <div aria-hidden="true" className="relative mt-1.5 h-4 text-xs text-muted-foreground">{items.map((one, i) => i % every === 0 && <span key={i} className={cn("absolute whitespace-nowrap", i === 0 ? "" : x(i) > 94 ? "-translate-x-full" : "-translate-x-1/2")} style={{ left: `${x(i)}%` }}>{one.label}</span>)}</div>
      </div>
    </figure>
  );
}

/** How much goes on when: the darker a field, the more. */
export function Heat({ rows, columns, value, most, format = plain, to, name }: { rows: { id: string; label: string }[]; columns: { id: string; label: string }[]; value: (row: string, column: string) => number; /** What a full field stands for. */ most?: number; format?: (value: number) => string; to?: (row: string, column: string) => string; name: string }) {
  const [at, setAt] = useState<[number, number] | null>(null);
  const largest = most || Math.max(1, ...rows.flatMap((row) => columns.map((column) => value(row.id, column.id))));
  const seen = at && { row: rows[at[0]]!, column: columns[at[1]]! };
  return (
    <figure onPointerLeave={() => setAt(null)}>
      <div className="grid gap-[3px]" style={{ gridTemplateColumns: `auto repeat(${columns.length}, minmax(0, 1fr))` }}>
        <span />{columns.map((column) => <span key={column.id} aria-hidden="true" className="truncate pb-1 text-center text-xs text-muted-foreground">{column.label}</span>)}
        {rows.map((row, r) => [
          <span key={row.id} aria-hidden="true" className="flex items-center pr-2 text-xs whitespace-nowrap text-muted-foreground">{row.label}</span>,
          ...columns.map((column, c) => {
            const n = value(row.id, column.id);
            return <Part key={row.id + column.id} to={to?.(row.id, column.id)} label={`${row.label}, ${column.label}: ${format(n)} ${name}`} onPointerEnter={() => setAt([r, c])} onFocus={() => setAt([r, c])} onBlur={() => setAt(null)} className={cn("relative block h-7 rounded-[4px] bg-muted transition duration-150", at?.[0] === r && at[1] === c && "ring-2 ring-foreground/50")}><span className="absolute inset-0 animate-in rounded-[4px] bg-primary duration-300 fade-in-0" style={{ opacity: n ? 0.12 + 0.88 * Math.min(1, n / largest) : 0 }} /></Part>;
          }),
        ])}
      </div>
      <figcaption className="mt-2 flex min-h-4 items-center justify-between gap-3 text-xs text-muted-foreground">
        <span role="status">{seen ? <><b className="font-medium text-foreground">{seen.row.label}, {seen.column.label}</b>: {format(value(seen.row.id, seen.column.id))}{most ? ` of ${format(most)}` : ""} {name}</> : "Point at a field to see it."}</span>
        <span aria-hidden="true" className="flex items-center gap-1">Few{[0.12, 0.4, 0.7, 1].map((step) => <span key={step} className="size-2.5 rounded-[3px] bg-primary" style={{ opacity: step }} />)}Many</span>
      </figcaption>
    </figure>
  );
}

const STATES = { good: "bg-emerald-500", wait: "bg-amber-400", bad: "bg-red-500", calm: "bg-foreground/20", main: "bg-primary", soft: "bg-primary/45" };
export type Look = keyof typeof STATES;

/** What a whole is made of, as one bar with its parts named below. */
export function Split({ items, format = plain }: { items: (Item & { look: Look })[]; format?: (value: number) => string }) {
  const sum = items.reduce((all, one) => all + one.value, 0);
  if (sum === 0) return <NoData />;
  return (
    <div className="flex flex-1 flex-col justify-center gap-3">
      <div aria-hidden="true" className="flex h-3.5 gap-0.5 overflow-hidden rounded-full">{items.map((one) => one.value > 0 && <span key={one.label} className={cn("block h-full min-w-1 animate-in transition-[flex-grow] duration-500 fade-in-0 first:rounded-l-full last:rounded-r-full", STATES[one.look])} style={{ flexGrow: one.value, flexBasis: 0 }} />)}</div>
      <ul className="grid gap-0.5">{items.map((one) => { const inside = <><span aria-hidden="true" className={cn("size-2.5 shrink-0 rounded-[3px]", STATES[one.look])} /><span className="min-w-0 flex-1 truncate group-hover:text-primary">{one.label}</span><span className="font-medium tabular-nums">{format(one.value)}</span><span className="w-10 text-right text-xs text-muted-foreground tabular-nums">{Math.round((one.value / sum) * 100)}%</span></>; const look = cn("group -mx-1.5 flex items-center gap-2 rounded-lg px-1.5 py-1.5", FOCUS); return <li key={one.label}>{one.to ? <Link href={one.to} className={cn(look, "transition-colors hover:bg-muted/60")}>{inside}</Link> : <div className={look}>{inside}</div>}</li>; })}</ul>
    </div>
  );
}

/** A small line without figures, for beside a number. */
export function Spark({ values, className }: { values: number[]; className?: string }) {
  if (values.length < 2) return null;
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const path = values.map((value, i) => `${i ? "L" : "M"}${(i / (values.length - 1)) * 100},${26 - ((value - low) / (high - low || 1)) * 22}`).join("");
  return <svg viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true" className={cn("h-7 w-20 overflow-visible text-primary", className)}><path d={path} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" /></svg>;
}

/** A key figure that opens its list. `loud` is for what waits for someone. */
export function Stat({ icon: Icon, label, value, hint, to, loud, trend, spark }: { icon: LucideIcon; label: string; value: ReactNode; hint?: ReactNode; to?: string; loud?: boolean; /** Compared with before, as a percentage. */ trend?: { by: number; good: "up" | "down"; than: string }; spark?: number[] }) {
  const inside = (
    <>
      <span className={cn("grid size-10 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground transition-colors duration-200 group-hover:bg-primary/10 group-hover:text-primary", loud && "bg-primary/10 text-primary")}><Icon className="size-5" aria-hidden="true" /></span>
      <span className="min-w-0 flex-1"><span className="block truncate text-muted-foreground">{label}</span><span className="block truncate text-xl font-semibold tabular-nums">{typeof value === "number" ? <CountUp value={value} format={(n) => plain(Math.round(n))} /> : value}</span>
        {trend && trend.by !== 0 && Number.isFinite(trend.by) && <span className={cn("flex items-center gap-1 text-xs", (trend.by > 0) === (trend.good === "up") ? "text-emerald-700 dark:text-emerald-300" : "text-red-700 dark:text-red-300")}>{trend.by > 0 ? <TrendingUpIcon className="size-3.5" aria-hidden="true" /> : <TrendingDownIcon className="size-3.5" aria-hidden="true" />}{trend.by > 0 ? "+" : ""}{plain(trend.by)}% {trend.than}</span>}
        {hint && <span className="block truncate text-xs text-muted-foreground">{hint}</span>}
      </span>
      {spark && <Spark values={spark} className="shrink-0 max-sm:hidden" />}
    </>
  );
  const look = cn("group flex h-full items-center gap-3 p-4 text-sm", cardShell, enter);
  return to ? <Link href={to} className={cn(look, "transition duration-200 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md", FOCUS)}>{inside}</Link> : <div className={look}>{inside}</div>;
}

/** Things that wait for someone, each one click from where it is put right. */
export function ToDo({ items, done = "Nothing waits. Everything is in order." }: { items: { label: ReactNode; n: number; to: string; look?: "bad" | "wait" }[]; done?: string }) {
  const open = items.filter((one) => one.n > 0);
  if (open.length === 0) return <NoData>{done}</NoData>;
  return <ul className="flex-1 divide-y">{open.map((one, i) => <li key={i}><Link href={one.to} className={cn("group -mx-1.5 flex items-center gap-3 rounded-lg px-1.5 py-2.5 transition-colors hover:bg-muted/60", FOCUS)}><span className={cn("min-w-8 rounded-full px-2 py-0.5 text-center text-xs font-semibold tabular-nums", one.look === "bad" ? "bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-200" : "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200")}>{plain(one.n)}</span><span className="min-w-0 flex-1 group-hover:text-primary">{one.label}</span><span aria-hidden="true" className="text-muted-foreground transition-transform duration-150 group-hover:translate-x-0.5">→</span></Link></li>)}</ul>;
}
