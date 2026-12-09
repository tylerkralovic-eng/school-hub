import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { weekday } from "@/lib/behavior";
import { pushToFamily } from "@/lib/server/push";
import type { Database } from "@/lib/supabase/database.types";
import { addDays, todayIn, utcToZoned, zonedToUtc } from "@/lib/time";

type Db = SupabaseClient<Database>;

/**
 * Pick-up reminder: on school days at the family's check-in time (3:00 PM by
 * default), one push to each parent's phone — unless every kid is already logged
 * or school is closed today. Sent at most once per family per day.
 */
export async function sendCheckinReminders(db: Db, now = new Date()) {
  const { data: systems } = await db.from("tracking_systems").select("family_id, child_id");
  const families = [...new Set((systems ?? []).map((s) => s.family_id))];
  let sent = 0;
  for (const familyId of families) {
    const [{ data: fam }, { data: settings }] = await Promise.all([
      db.from("families").select("timezone").eq("id", familyId).single(),
      db.from("checkin_settings").select("time, enabled").eq("family_id", familyId).maybeSingle(),
    ]);
    if (!fam || settings?.enabled === false) continue;
    const tz = fam.timezone;
    const today = todayIn(tz, now);
    if (weekday(today) % 6 === 0) continue;
    const time = (settings?.time ?? "15:00").slice(0, 5);
    const local = utcToZoned(now, tz).time;
    const [h, m] = time.split(":").map(Number);
    const until = `${String(Math.min(23, h + 2)).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
    if (local < time || local > until) continue; // only within 2h after the reminder time
    const { data: already } = await db.from("checkin_sent").select("day").eq("family_id", familyId).eq("day", today).maybeSingle();
    if (already) continue;
    const kids = (systems ?? []).filter((s) => s.family_id === familyId).map((s) => s.child_id);
    const { data: logged } = await db.from("behavior_entries").select("child_id").eq("family_id", familyId).eq("day", today).or("level_key.not.is.null,count.not.is.null");
    if (kids.every((k) => logged?.some((l) => l.child_id === k))) continue;
    const { count: closed } = await db.from("items").select("id", { count: "exact", head: true }).eq("family_id", familyId).eq("category", "closure").lte("starts_at", zonedToUtc(addDays(today, 1), null, tz)).or(`ends_at.gte.${zonedToUtc(today, null, tz)},starts_at.gte.${zonedToUtc(today, null, tz)}`);
    if (closed) continue;
    // Claim the day first so overlapping runs never double-send.
    const claim = await db.from("checkin_sent").insert({ family_id: familyId, day: today });
    if (claim.error) continue;
    const { data: names } = await db.from("children").select("first_name").in("id", kids);
    const who = (names ?? []).map((n) => n.first_name).join(" & ");
    sent += await pushToFamily(db, familyId, { title: "How was school today?", body: `Tap to log ${who}'s day.`, url: "/checkin", tag: `checkin-${today}` });
  }
  return { sent };
}
