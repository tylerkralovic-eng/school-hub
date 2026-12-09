import "server-only";
import { goodDayKey, hasSchool, type Entry, type TrackingSystem } from "@/lib/behavior";
import type { HomeKid } from "@/components/behavior/HomeCheck";
import type { QuickKid } from "@/components/behavior/QuickCheckIn";
import { clientChoices, shapeOf } from "@/lib/server/behavior";
import type { FamilyContext } from "@/lib/server/context";

/** Kids with a tracking system, shaped for the one-tap check-in. */
export function quickKids(ctx: FamilyContext, systems: (TrackingSystem & { id: string })[], entries: Entry[], day: string): QuickKid[] {
  return ctx.children.flatMap((c) => {
    const s = systems.find((x) => x.child_id === c.id);
    if (!s) return [];
    const e = entries.find((x) => x.child_id === c.id && x.day === day && hasSchool(x));
    const current = e ? (s.kind === "count" ? String(e.count) : e.level_key) : null;
    return [{ id: c.id, name: c.first_name, shape: shapeOf(s), max: s.count_max, choices: clientChoices(s), good: goodDayKey(s), current }];
  });
}

/** Kids with a tracking system, shaped for the evening home check + bonus. */
export function homeKids(ctx: FamilyContext, systems: (TrackingSystem & { id: string })[], entries: Entry[], day: string): HomeKid[] {
  return ctx.children.flatMap((c) => {
    if (!systems.some((x) => x.child_id === c.id)) return [];
    const e = entries.find((x) => x.child_id === c.id && x.day === day);
    return [{ id: c.id, name: c.first_name, homeOk: e?.home_ok ?? null, bonus: e?.bonus ?? 0 }];
  });
}
