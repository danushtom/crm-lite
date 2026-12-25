/**
 * How money is shown, everywhere.
 *
 * Eleven pages each had a formatter of their own, and they disagreed: some hardcoded USD, so a
 * workspace that works in rupees read "$1.9Cr"; some fell back to USD and some to INR. Sums
 * were taken across currencies, which gives a number that means nothing.
 */

/** What the API assumes when a pursuit does not say. */
export const DEFAULT_CURRENCY = "INR";

export type CurrencyTotals = Record<string, number>;

/** Lakhs and crores for rupees, thousands and millions for everything else. */
const localeFor = (currency: string) => (currency === "INR" ? "en-IN" : "en-US");

/** "₹13,81,369", or "₹13.8L" when compact. An em dash when there is no amount. */
export function formatMoney(
  amount: number | string | null | undefined,
  currency?: string | null,
  { compact = false }: { compact?: boolean } = {}
): string {
  if (amount === null || amount === undefined || amount === "") return "—";
  const value = Number(amount);
  if (!Number.isFinite(value)) return "—";
  const code = currency || DEFAULT_CURRENCY;
  try {
    return new Intl.NumberFormat(localeFor(code), {
      style: "currency",
      currency: code,
      notation: compact ? "compact" : "standard",
      maximumFractionDigits: compact ? 1 : 0,
    }).format(value);
  } catch {
    // A currency code that Intl does not know must not take the page down.
    return `${code} ${value.toLocaleString()}`;
  }
}

/** Adds an amount to the total of its own currency. */
export function addTo(totals: CurrencyTotals, amount: number | null | undefined, currency?: string | null) {
  if (!amount) return;
  const code = currency || DEFAULT_CURRENCY;
  totals[code] = (totals[code] ?? 0) + Number(amount);
}

/** "₹4.9Cr", or "₹4.9Cr + $12K" when there is more than one currency. Largest first. */
export function formatTotals(totals: CurrencyTotals, { compact = true }: { compact?: boolean } = {}): string {
  const entries = Object.entries(totals).filter(([, amount]) => amount > 0);
  if (entries.length === 0) return formatMoney(0, Object.keys(totals)[0], { compact });
  return entries
    .sort(([, a], [, b]) => b - a)
    .map(([currency, amount]) => formatMoney(amount, currency, { compact }))
    .join(" + ");
}

/** The currency most of the money is in, to compare and sort by. */
export function mainCurrency(totals: CurrencyTotals): string {
  return Object.entries(totals).sort(([, a], [, b]) => b - a)[0]?.[0] ?? DEFAULT_CURRENCY;
}
