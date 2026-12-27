import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { syncAllGmail } from "@/lib/integrations/gmail-sync";
import { autoApplyAllPending } from "@/lib/pipeline/auto";
import { retryFailedDocuments } from "@/lib/pipeline/process";
import { sendCheckinReminders } from "@/lib/server/checkin-job";
import { alertAdmins, checkHealth, heartbeat } from "@/lib/server/health";
import { createAdminClient } from "@/lib/supabase/admin";

export const maxDuration = 300;

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/**
 * Every-15-minutes job (called by the database scheduler): new school email
 * the pick-up reminder, and another try for anything the AI failed on. Accepts the scheduler's token or the cron secret.
 */
export async function GET(req: Request) {
  const got = req.headers.get("authorization") ?? "";
  const db = createAdminClient();
  const { data: tok } = await db.from("app_secrets").select("value").eq("key", "tick_token").maybeSingle();
  const ok = (tok?.value && same(got, `Bearer ${tok.value}`)) || (env.cronSecret() && same(got, `Bearer ${env.cronSecret()}`));
  if (!ok) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const result: Record<string, unknown> = {};
  for (const [name, job] of [
    ["checkins", () => sendCheckinReminders(db)],
    ["gmail", () => syncAllGmail(db)],
    ["pending", () => autoApplyAllPending(db)],
    ["retry", () => retryFailedDocuments(db)],
  ] as const) {
    try {
      result[name] = await job();
    } catch (e) {
      console.error(`tick ${name} failed`, e);
      result[name] = { error: true };
    }
  }
  await heartbeat(db, "tick", !Object.values(result).some((r) => (r as { error?: boolean })?.error), result).catch(() => null);
  // Anything broken → push to the admins' phones (once, then every 12h while it lasts).
  try {
    result.alerts = await alertAdmins(db, await checkHealth(db));
  } catch (e) {
    console.error("tick health failed", e);
  }
  return NextResponse.json(result);
}
export const POST = GET;
