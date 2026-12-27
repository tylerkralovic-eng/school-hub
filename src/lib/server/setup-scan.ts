import "server-only";
import { decryptSecret } from "@/lib/integrations/crypto";
import { discoverSchoolSenders } from "@/lib/integrations/discover-ai";
import { GmailAuthError, GmailProvider, accessTokenFor } from "@/lib/integrations/gmail";
import { syncConnection } from "@/lib/integrations/gmail-sync";
import { normalizePattern } from "@/lib/integrations/rules";
import { PLATFORMS } from "@/lib/platforms";
import { createAdminClient } from "@/lib/supabase/admin";

const FREE_MAIL = ["@gmail.com", "@yahoo.com", "@outlook.com", "@hotmail.com", "@icloud.com", "@aol.com"];
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * During setup, as soon as the kids are known: find who sends this parent school mail
 * (From + Subject only), save those senders, and read the last month of it — so the app
 * is already full when setup ends. Runs in the background; progress is in audit_events.
 */
export async function scanInboxForSetup(familyId: string, userId: string): Promise<void> {
  const db = createAdminClient();
  const { data: conn } = await db.from("gmail_connections").select("*").eq("family_id", familyId).eq("user_id", userId).maybeSingle();
  if (!conn || conn.status !== "connected") return;
  await db.from("audit_events").insert({ family_id: familyId, user_id: userId, action: "onboarding.inbox_scan", metadata: { phase: "started" } });
  try {
    const [{ data: kids }, { data: schools }, { data: existing }] = await Promise.all([
      db.from("children").select("id, first_name, school_id").eq("family_id", familyId),
      db.from("schools").select("id, name").eq("family_id", familyId),
      db.from("sender_rules").select("pattern").eq("family_id", familyId),
    ]);
    const { data: secret } = await db.from("integration_secrets").select("ciphertext").eq("kind", "gmail").eq("owner_ref", conn.id).single();
    if (!secret) throw new GmailAuthError("missing token");
    const provider = new GmailProvider(await accessTokenFor(decryptSecret(secret.ciphertext)));
    const found = await discoverSchoolSenders(provider, {
      kids: (kids ?? []).map((k) => ({ first_name: k.first_name, school: schools?.find((s) => s.id === k.school_id)?.name ?? null })),
      existingPatterns: (existing ?? []).map((r) => r.pattern),
    });
    const rows = found.suggestions.flatMap((s) => {
      const pattern = normalizePattern(s.pattern);
      if (!pattern || FREE_MAIL.includes(pattern)) return [];
      const child = kids?.find((k) => s.child_name && same(k.first_name, s.child_name));
      return [{ family_id: familyId, pattern, platform_key: PLATFORMS.some((p) => p.key === s.platform_key) ? s.platform_key : null, child_id: child?.id ?? null, school_id: child?.school_id ?? null }];
    });
    if (rows.length) await db.from("sender_rules").upsert(rows, { onConflict: "family_id,pattern", ignoreDuplicates: true });
    for (const key of [...new Set(rows.map((r) => r.platform_key).filter(Boolean) as string[])])
      await db.from("family_platforms").upsert({ family_id: familyId, platform_key: key, notification_channels: ["email"] }, { onConflict: "family_id,platform_key", ignoreDuplicates: true });
    const { data: fresh } = await db.from("gmail_connections").select("*").eq("id", conn.id).single(); // picks up the appointments choice
    const res = await syncConnection(db, fresh ?? conn, provider, { max: 60, concurrency: 5, apptDays: 60 }); // fits in one 5-minute run with the sender search
    await db.from("audit_events").insert({ family_id: familyId, user_id: userId, action: "onboarding.inbox_scan", metadata: { phase: "done", senders: rows.length, scanned: found.scanned, read: res.created, status: res.status } });
  } catch (e) {
    const auth = e instanceof GmailAuthError;
    if (auth) await db.from("gmail_connections").update({ status: "error", last_error: "Google access expired or was revoked. Reconnect Gmail." }).eq("id", conn.id);
    console.error("setup inbox scan failed", e instanceof Error ? e.message : e);
    await db.from("audit_events").insert({ family_id: familyId, user_id: userId, action: "onboarding.inbox_scan", metadata: { phase: "failed", reason: auth ? "google_access" : "error" } });
  }
}

/** Live numbers for the "You're live" screen. */
export async function setupProgress(familyId: string) {
  const db = createAdminClient();
  const [{ count: emails }, { count: items }, { data: scan }] = await Promise.all([
    db.from("source_documents").select("id", { count: "exact", head: true }).eq("family_id", familyId).eq("channel", "gmail"),
    db.from("items").select("id", { count: "exact", head: true }).eq("family_id", familyId),
    db.from("audit_events").select("metadata").eq("family_id", familyId).eq("action", "onboarding.inbox_scan").order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const phase = (scan?.metadata as { phase?: string } | null)?.phase ?? null;
  return { emails: emails ?? 0, items: items ?? 0, scanning: phase === "started", phase };
}
