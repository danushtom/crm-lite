"use client";

import type { QueryClient, QueryKey } from "@tanstack/react-query";

/**
 * Changes what is on screen before the server has answered.
 *
 * `change` runs on every loaded query whose key begins with `prefix` and holds data. The
 * result puts everything back, for when the server says no:
 *
 *     onMutate: (id) => changeNow<Row[]>(qc, ["tags"], (rows) => rows.filter((r) => r.id !== id)),
 *
 * `useApiMutation` calls what `onMutate` returned when the write is refused.
 */
export async function changeNow<T>(
  client: QueryClient,
  prefix: QueryKey,
  change: (data: T) => T
): Promise<() => void> {
  // A refresh that is still running would bring the old state back.
  await client.cancelQueries({ queryKey: prefix });
  const before = client.getQueriesData<T>({ queryKey: prefix });
  for (const [key, data] of before) {
    if (data !== undefined) client.setQueryData<T>(key, change(data));
  }
  return () => {
    for (const [key, data] of before) client.setQueryData(key, data);
  };
}

type Row = { id: string };

/**
 * Takes rows out of every loaded list of a resource. The same prefix also holds single
 * records, which have no rows to take out.
 */
export function removeRowsNow(client: QueryClient, prefix: QueryKey, ids: string[]) {
  const gone = new Set(ids);
  return changeNow<unknown>(client, prefix, (data) =>
    Array.isArray(data) ? (data as Row[]).filter((row) => !gone.has(row.id)) : data
  );
}

/** Changes one record in every loaded list of a resource, and where it was loaded by itself. */
export function patchRowNow(client: QueryClient, prefix: QueryKey, id: string, patch: object) {
  return changeNow<unknown>(client, prefix, (data) => {
    if (Array.isArray(data)) return (data as Row[]).map((row) => (row?.id === id ? { ...row, ...patch } : row));
    return data && typeof data === "object" && (data as Row).id === id ? { ...data, ...patch } : data;
  });
}

/** Many changes made quickly: only the last one refreshes, so earlier answers cannot flicker. */
export function settleQuietly(client: QueryClient, mutationKey: QueryKey, keys: QueryKey[]) {
  if (client.isMutating({ mutationKey }) > 1) return;
  for (const queryKey of keys) client.invalidateQueries({ queryKey });
}
