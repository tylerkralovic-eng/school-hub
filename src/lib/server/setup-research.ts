import "server-only";
import { researchSchool } from "@/lib/onboarding/ai";
import type { SchoolResearch } from "@/lib/onboarding/types";
import { createAdminClient } from "@/lib/supabase/admin";
import { todayIn } from "@/lib/time";

/** Looks up one school online (official site, calendar, email domain). 8 lookups per user per day. */
export async function researchForUser(userId: string, school: string, town: string | null, grade: string | null, timezone: string): Promise<SchoolResearch> {
  const db = createAdminClient();
  const since = new Date(Date.now() - 86400_000).toISOString();
  const { count } = await db.from("audit_events").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("action", "onboarding.research").gte("created_at", since);
  if ((count ?? 0) >= 8) return { query: school, found: false, official_name: null, town, district: null, website: null, calendar_url: null, email_domains: [], platforms: [], events: [], note: "Lookup limit reached for today." };
  await db.from("audit_events").insert({ user_id: userId, action: "onboarding.research", target: school.slice(0, 120) });
  let tz = "America/New_York";
  try { new Intl.DateTimeFormat("en-US", { timeZone: timezone }); tz = timezone; } catch {}
  return researchSchool({ school: school.slice(0, 160), town: town?.slice(0, 80) ?? null, grade: grade?.slice(0, 30) ?? null, today: todayIn(tz) });
}
