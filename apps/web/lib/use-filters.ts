"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useMemo } from "react";
import type { Filter } from "@/lib/figures";
import { writeParams } from "@/lib/use-url-state";

/**
 * Narrows a list by what the address says, such as `?stage=negotiation&owner=…`.
 *
 * The bars and numbers of the dashboard lead to such addresses, so what they open can be kept,
 * shared and reloaded. Whatever the list does not know is left alone.
 */
export function useFilters<Row>(filters: Filter<Row>[], name: (id: string) => string | undefined = () => undefined) {
  const params = useSearchParams();
  const active = useMemo(
    () => filters.flatMap((filter) => { const value = params.get(filter.key); return value ? [{ filter, value }] : []; }),
    [filters, params]
  );
  const keep = useCallback(
    <R extends Row>(rows: R[]): R[] => {
      if (!active.length) return rows;
      const now = new Date();
      return rows.filter((row) => active.every(({ filter, value }) => filter.test(row, value, now)));
    },
    [active]
  );
  return {
    keep,
    chips: active.map(({ filter, value }) => ({ key: filter.key, label: filter.say(value, name), clear: () => writeParams({ [filter.key]: null }, "push") })),
    clear: () => writeParams(Object.fromEntries(active.map(({ filter }) => [filter.key, null])), "push"),
  };
}
