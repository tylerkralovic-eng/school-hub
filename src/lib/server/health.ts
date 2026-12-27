import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import webpush from "web-push";
import { env } from "@/lib/env";
import { vapidKeys } from "@/lib/server/push";
import type { Database } from "@/lib/supabase/database.types";

type Db = SupabaseClient<Database>; // service-role client

export interface Problem { key: string; area: "scheduler" | "ai" | "gmail" | "pipeline"; message: string }
export interface Health { ok: boolean; checked_at: string; areas: Record<Problem["area"], boolean>; problems: Problem[]; lastTick: string | null }

const MIN = 60_000;
const AI_DOWN = /API key|AI service|isn't set up|rejected|overloaded|busy/i;

/** What's broken right now. Counts and categories only — no family content. */
export async function checkHealth(db: Db): Promise<Health> {
  const now = Date.now();
  const problems: Problem[] = [];
  const iso = (msAgo: number) => new Date(now - msAgo).toISOString();

  const [{ data: beat }, { data: aiFails }, { count: aiOk }, { data: conns }, { count: stuck }] = await Promise.all([
    db.from("ops_heartbeats").select("last_run_at").eq("job", "tick").maybeSingle(),
    db.from("source_documents").select("error").eq("status", "failed").gte("processed_at", iso(120 * MIN)).limit(50),
    db.from("source_documents").select("id", { count: "exact", head: true }).in("status", ["done", "needs_review", "ignored"]).gte("processed_at", iso(120 * MIN)),
    db.from("gmail_connections").select("id, status, last_error, last_success_at"),
    db.from("source_documents").select("id", { count: "exact", head: true }).in("status", ["pending", "processing"]).lt("created_at", iso(60 * MIN)),
  ]);

  // Scheduler: the 15-minute job should have run in the last 40 minutes.
  const lastTick = beat?.last_run_at ?? null;
  if (!lastTick || now - new Date(lastTick).getTime() > 40 * MIN) problems.push({ key: "scheduler", area: "scheduler", message: `Email sync job hasn't run since ${lastTick ? new Date(lastTick).toUTCString() : "ever"}.` });

  // AI: failures caused by the AI service or its key, with nothing succeeding.
  const down = (aiFails ?? []).filter((d) => AI_DOWN.test(d.error ?? ""));
  if (down.length && !aiOk) problems.push({ key: "ai", area: "ai", message: `AI reading is failing (${down.length} in 2h): ${down[0].error?.slice(0, 120)}` });
  else if ((aiFails?.length ?? 0) >= 5 && (aiFails!.length > (aiOk ?? 0))) problems.push({ key: "ai-errors", area: "ai", message: `More AI reads failing than working in the last 2h (${aiFails!.length} failed, ${aiOk ?? 0} ok).` });

  // Gmail: mailboxes needing a reconnect, or not syncing for a day.
  const expired = (conns ?? []).filter((c) => c.status === "error");
  if (expired.length) problems.push({ key: `gmail-reconnect-${expired.map((c) => c.id.slice(0, 8)).sort().join("-")}`, area: "gmail", message: `${expired.length} Gmail ${expired.length === 1 ? "mailbox needs" : "mailboxes need"} reconnecting.` });
  const stale = (conns ?? []).filter((c) => c.status === "connected" && c.last_success_at && now - new Date(c.last_success_at).getTime() > 24 * 60 * MIN);
  if (stale.length) problems.push({ key: "gmail-stale", area: "gmail", message: `${stale.length} connected Gmail ${stale.length === 1 ? "mailbox hasn't" : "mailboxes haven't"} synced in over a day.` });

  // Pipeline: documents stuck before processing.
  if ((stuck ?? 0) > 0) problems.push({ key: "stuck", area: "pipeline", message: `${stuck} document${stuck === 1 ? " is" : "s are"} stuck waiting to be read for over an hour.` });

  const areas = { scheduler: true, ai: true, gmail: true, pipeline: true };
  for (const p of problems) areas[p.area] = false;
  return { ok: problems.length === 0, checked_at: new Date(now).toISOString(), areas, problems, lastTick };
}

/** Records that a scheduled job ran. */
export async function heartbeat(db: Db, job: string, ok: boolean, result: unknown) {
  const now = new Date().toISOString();
  await db.from("ops_heartbeats").upsert({ job, last_run_at: now, ...(ok ? { last_ok_at: now } : {}), result: result as Database["public"]["Tables"]["ops_heartbeats"]["Insert"]["result"] });
}

/**
 * Pushes new problems (and their recovery) to admins' phones. Each problem
 * alerts once, then again only if it's still open 12 hours later.
 */
export async function alertAdmins(db: Db, health: Health): Promise<number> {
  const now = new Date();
  const { data: open } = await db.from("ops_alerts").select("*").is("resolved_at", null);
  const openMap = new Map((open ?? []).map((a) => [a.key, a]));
  const msgs: { title: string; body: string }[] = [];

  for (const p of health.problems) {
    const prev = openMap.get(p.key);
    const due = !prev?.last_sent_at || now.getTime() - new Date(prev.last_sent_at).getTime() > 12 * 3600_000;
    await db.from("ops_alerts").upsert({ key: p.key, message: p.message, last_seen_at: now.toISOString(), resolved_at: null, ...(prev ? {} : { first_at: now.toISOString() }), ...(due ? { last_sent_at: now.toISOString() } : {}) });
    if (due) msgs.push({ title: "Involved: something's wrong", body: p.message });
  }
  for (const a of open ?? []) {
    if (health.problems.some((p) => p.key === a.key)) continue;
    await db.from("ops_alerts").update({ resolved_at: now.toISOString() }).eq("key", a.key);
    if (a.last_sent_at) msgs.push({ title: "Involved: fixed", body: a.message });
  }
  if (!msgs.length) return 0;
  return pushToAdmins(db, msgs.length === 1 ? msgs[0] : { title: msgs[0].title, body: msgs.map((m) => m.body).join(" · ").slice(0, 300) });
}

async function pushToAdmins(db: Db, msg: { title: string; body: string }): Promise<number> {
  const { data: admins } = await db.from("app_admins").select("user_id");
  if (!admins?.length) return 0;
  const { data: subs } = await db.from("push_subscriptions").select("id, endpoint, p256dh, auth").in("user_id", admins.map((a) => a.user_id));
  if (!subs?.length) return 0;
  const keys = await vapidKeys(db);
  webpush.setVapidDetails(env.appUrl().startsWith("https://") ? env.appUrl() : "mailto:push@example.com", keys.publicKey, keys.privateKey);
  let sent = 0;
  for (const s of subs) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify({ ...msg, url: "/admin", tag: "ops" }), { TTL: 6 * 3600, urgency: "high" });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await db.from("push_subscriptions").delete().eq("id", s.id);
    }
  }
  return sent;
}

export async function isAdmin(db: Db, userId: string): Promise<boolean> {
  const { data } = await db.from("app_admins").select("user_id").eq("user_id", userId).maybeSingle();
  return Boolean(data);
}
