/**
 * When a to-do needs attention. A to-do "starts" a few days before its deadline
 * (start_at, set from how much prep it needs); until then it waits under Later.
 * Pure functions.
 */
import { addDays, isValidDate, zonedToUtc } from "@/lib/time";

export interface TaskTiming { due_at: string | null; start_at?: string | null; category?: string | null }

/** Time to act: overdue, its start date has come, or (no start date) due within 3 days. */
export function isTaskNow(t: TaskTiming, now: Date, startToday: string): boolean {
  if (!t.due_at) return false;
  if (t.due_at < startToday) return true;
  if (t.start_at) return t.start_at <= now.toISOString();
  return t.due_at < new Date(now.getTime() + 3 * 86400_000).toISOString();
}

export const REPEATS = ["daily", "weekdays", "weekly", "biweekly", "monthly"] as const;
export type Repeat = (typeof REPEATS)[number];
export const REPEAT_LABELS: Record<Repeat, string> = { daily: "Every day", weekdays: "Every school day (Mon–Fri)", weekly: "Every week", biweekly: "Every 2 weeks", monthly: "Every month" };

/** Next deadline after `iso` for a repeating to-do (keeps the time of day in the family's zone). */
export function nextOccurrence(dateLocal: string, repeat: Repeat): string {
  if (!isValidDate(dateLocal)) return dateLocal;
  switch (repeat) {
    case "daily":
      return addDays(dateLocal, 1);
    case "weekdays": {
      let d = addDays(dateLocal, 1);
      while ([0, 6].includes(new Date(`${d}T12:00:00Z`).getUTCDay())) d = addDays(d, 1);
      return d;
    }
    case "weekly":
      return addDays(dateLocal, 7);
    case "biweekly":
      return addDays(dateLocal, 14);
    case "monthly": {
      const [y, m, day] = dateLocal.split("-").map(Number);
      const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      const nm = m === 12 ? 1 : m + 1;
      const ny = m === 12 ? y + 1 : y;
      return `${ny}-${String(nm).padStart(2, "0")}-${String(Math.min(day, last)).padStart(2, "0")}`;
    }
  }
}

export { zonedToUtc };
