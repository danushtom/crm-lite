import { addDays, parseISO } from "date-fns";

/**
 * When a task that is put off for some days from today is due again.
 *
 * It keeps its time of day: a call at 09:00 that is put off until tomorrow is a call at 09:00
 * tomorrow. It used to take the time at which the button was clicked.
 */
export function snoozeUntil(due: string | null | undefined, days: number, now = new Date()): Date {
  const until = addDays(now, days);
  const before = due ? parseISO(due) : null;
  if (before && !Number.isNaN(before.getTime())) {
    until.setHours(before.getHours(), before.getMinutes(), 0, 0);
  }
  return until;
}
