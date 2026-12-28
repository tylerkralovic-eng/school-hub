import { NextResponse } from "next/server";
import { EVERYTHING, inFeed, type FeedFilter } from "@/lib/calendar/feeds";
import { buildIcs } from "@/lib/reminders/ics";
import { createAdminClient } from "@/lib/supabase/admin";
import { env } from "@/lib/env";

/**
 * Private calendar subscription feed. The unguessable token in the URL is the
 * credential (standard for calendar subscriptions); parents can rotate or remove it.
 * The family's own link shows everything; extra calendars (work, grandparents) show what they're set to.
 */
export async function GET(_: Request, { params }: { params: Promise<{ token: string }> }) {
  const token = (await params).token.replace(/\.ics$/, "");
  if (!/^[a-f0-9]{48}$/.test(token)) return new NextResponse("Not found", { status: 404 });
  const db = createAdminClient();
  let familyId: string;
  let calName: string | null = null;
  let filter: FeedFilter = EVERYTHING;
  const { data: main } = await db.from("families").select("id").eq("calendar_token", token).maybeSingle();
  if (main) familyId = main.id;
  else {
    const { data: feed } = await db.from("calendar_feeds").select("*").eq("token", token).maybeSingle();
    if (!feed) return new NextResponse("Not found", { status: 404 });
    familyId = feed.family_id;
    calName = feed.name;
    filter = feed;
    // "Picked up" shows in Involved, so a parent can tell the calendar app found it.
    if (!feed.last_fetched_at || Date.now() - new Date(feed.last_fetched_at).getTime() > 3600_000) {
      await db.from("calendar_feeds").update({ last_fetched_at: new Date().toISOString() }).eq("id", feed.id);
    }
  }
  const { data: family } = await db.from("families").select("id, name, timezone").eq("id", familyId).single();
  if (!family) return new NextResponse("Not found", { status: 404 });

  const since = new Date(Date.now() - 60 * 86400_000).toISOString();
  const [{ data: items }, { data: kids }] = await Promise.all([
    db.from("items").select("id, kind, category, title, details, location, starts_at, ends_at, all_day, due_at, completed_at, updated_at, child_id, school_id").eq("family_id", family.id).or(`starts_at.gte.${since},ends_at.gte.${since},due_at.gte.${since}`).limit(2000),
    db.from("children").select("id, first_name, school_id").eq("family_id", family.id),
  ]);
  const name = new Map((kids ?? []).map((k) => [k.id, k.first_name]));
  const kidSchools = new Map((kids ?? []).map((k) => [k.id, k.school_id]));
  const shown = (items ?? []).filter((i) => inFeed(i, filter, kidSchools));
  const title = calName ? `${family.name} · ${calName}` : family.name;
  const body = buildIcs(title, family.timezone, shown.map((i) => ({ ...i, childName: i.child_id ? name.get(i.child_id) ?? null : null })), new URL(env.appUrl()).host);
  return new NextResponse(body, {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "private, max-age=900", "Content-Disposition": 'inline; filename="involved.ics"' },
  });
}
