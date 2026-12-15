/**
 * When a to-do needs attention. A to-do goes on the list as soon as it's known
 * (start_at: up to 30 days before its deadline; undated ones stay until done)
 * and turns urgent a few days before the deadline, sooner for things you have
 * to buy. Starred ("priority") to-dos are always urgent; optional ones never are.
 * Pure functions.
 */
import { defaultPrepDays } from "@/lib/pipeline/smart";
import { addDays, isValidDate, zonedToUtc } from "@/lib/time";

export interface TaskTiming { due_at: string | null; start_at?: string | null; category?: string | null; priority?: boolean | null; optional?: boolean | null }

const DAY = 86400_000;

/** Time to act: starred, overdue, or the deadline is within its heads-up days (at least 2). */
export function isTaskNow(t: TaskTiming, now: Date, startToday: string): boolean {
  if (t.priority) return true;
  if (t.optional) return false;
  if (!t.due_at) return false;
  if (t.due_at < startToday) return true;
  const days = Math.max(2, defaultPrepDays(t.category) + 1);
  return t.due_at < new Date(new Date(startToday).getTime() + (days + 1) * DAY).toISOString();
}

/** On the to-do list now (vs. waiting until 30 days before its deadline). */
export function isTaskVisible(t: TaskTiming, now: Date): boolean {
  return !t.start_at || t.start_at <= now.toISOString();
}

/** Starred first, then overdue/soonest deadline, undated last. */
export function taskOrder(a: TaskTiming, b: TaskTiming): number {
  if (Boolean(a.priority) !== Boolean(b.priority)) return a.priority ? -1 : 1;
  if (!a.due_at || !b.due_at) return a.due_at ? -1 : b.due_at ? 1 : 0;
  return a.due_at.localeCompare(b.due_at);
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
