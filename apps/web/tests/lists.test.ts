import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { count, formatDate, parseDate } from "@/lib/format";
import { changeNow, patchRowNow, removeRowsNow } from "@/lib/optimistic";
import { snoozeUntil } from "@/lib/snooze";

const contacts = [
  { id: "a", role: "CTO" },
  { id: "b", role: null },
];

describe("changes shown before the server answers", () => {
  it("reach every list and the single record, and can be taken back", async () => {
    const client = new QueryClient();
    client.setQueryData(["contacts", "all"], contacts);
    client.setQueryData(["contacts", "a"], contacts[0]);
    client.setQueryData(["companies", "all"], contacts);

    const undo = await patchRowNow(client, ["contacts"], "a", { role: "CEO" });
    expect(client.getQueryData(["contacts", "all"])).toEqual([{ id: "a", role: "CEO" }, contacts[1]]);
    expect(client.getQueryData(["contacts", "a"])).toEqual({ id: "a", role: "CEO" });
    expect(client.getQueryData(["companies", "all"])).toBe(contacts);

    undo();
    expect(client.getQueryData(["contacts", "all"])).toEqual(contacts);
    expect(client.getQueryData(["contacts", "a"])).toEqual(contacts[0]);
  });

  it("take rows out of lists and leave single records alone", async () => {
    const client = new QueryClient();
    client.setQueryData(["contacts", "all"], contacts);
    client.setQueryData(["contacts", "a"], contacts[0]);
    await removeRowsNow(client, ["contacts"], ["a"]);
    expect(client.getQueryData(["contacts", "all"])).toEqual([contacts[1]]);
    expect(client.getQueryData(["contacts", "a"])).toEqual(contacts[0]);
  });

  it("do not invent data that was never loaded", async () => {
    const client = new QueryClient();
    const undo = await changeNow<number[]>(client, ["nothing"], (rows) => [...rows, 1]);
    undo();
    expect(client.getQueryData(["nothing"])).toBeUndefined();
  });
});

describe("snoozing", () => {
  it("keeps the time of day of the task", () => {
    const now = new Date(2026, 11, 25, 16, 42);
    const until = snoozeUntil(new Date(2026, 11, 20, 9, 30).toISOString(), 1, now);
    expect([until.getDate(), until.getHours(), until.getMinutes()]).toEqual([26, 9, 30]);
  });

  it("works for a task that was never due", () => {
    const now = new Date(2026, 11, 25, 16, 42);
    expect(snoozeUntil(null, 7, now).getTime()).toBe(new Date(2027, 0, 1, 16, 42).getTime());
  });
});

describe("dates and counts", () => {
  it("reads a bare day as that day, wherever the reader is", () => {
    const day = parseDate("2026-03-12");
    expect([day.getFullYear(), day.getMonth(), day.getDate(), day.getHours()]).toEqual([2026, 2, 12, 0]);
    expect(formatDate("not a date")).toBe("—");
  });

  it("knows its plurals", () => {
    expect(count(1, "company")).toBe("1 company");
    expect(count(2, "company")).toBe("2 companies");
    expect(count(0, "lead")).toBe("0 leads");
    expect(count(3, "day")).toBe("3 days");
  });
});
