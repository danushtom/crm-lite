/**
 * Shared style tokens.
 *
 * These exist because the same values were being retyped per page and drifting: the card shell
 * had three variants, and uppercase labels had six (`text-[10px] font-bold tracking-widest`,
 * `text-xs font-medium tracking-wide`, and so on). The Contacts pages are the design
 * reference; these constants are what those pages use.
 */

/** Container shell for a card. Matches the `Card` component default; use when styling a raw div. */
export const cardShell =
  "rounded-xl border border-border/70 bg-card shadow-[0_1px_3px_rgba(15,23,42,0.06)]";

/** Small-caps label above a value in a KPI or definition cell. */
export const fieldLabel =
  "text-[11px] font-semibold uppercase tracking-wide text-muted-foreground";

/** The smaller eyebrow above a page/hero title. */
export const eyebrowLabel =
  "text-[10px] font-semibold uppercase tracking-wide text-muted-foreground";

/** Table header row. */
export const tableHeadRow =
  "select-none border-b border-border/70 text-left text-[11px] font-semibold text-muted-foreground";

/** How something new comes in: a short rise out of nothing. */
export const enter = "animate-in fade-in slide-in-from-bottom-1 duration-300 fill-mode-both";

/**
 * Lets the parts of a list come in one after another. The delay stops growing after a dozen:
 * without that the hundredth row of a page took five seconds to appear.
 */
export const stagger = (index: number) => ({ animationDelay: `${Math.min(index, 12) * 25}ms` });

/** A card or row that can be opened: it lifts a little under the pointer. */
export const liftOnHover =
  "transition-[transform,box-shadow,border-color] duration-200 ease-out hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-md motion-reduce:transform-none";

/** Table body row, including the hover state and the entry animation. */
export const tableBodyRow = `group border-b border-border/50 last:border-b-0 transition-colors hover:bg-muted/40 ${enter}`;

/** Standard cell padding, used by both `th` and `td`. */
export const tableCell = "py-2.5 pr-4";

/** Brand colours. Navy for primary surfaces, teal-blue for links and accents. */
export const BRAND_NAVY = "#0A1128";
export const BRAND_ACCENT = "#0B7FB3";
