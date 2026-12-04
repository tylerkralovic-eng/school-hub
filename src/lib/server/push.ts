import "server-only";
import webpush from "web-push";
import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptSecret, encryptSecret } from "@/lib/integrations/crypto";
import { env } from "@/lib/env";
import type { Database } from "@/lib/supabase/database.types";

type Db = SupabaseClient<Database>; // service-role client

/** VAPID keys are generated once by the app and kept server-side (private key encrypted). */
export async function vapidKeys(db: Db): Promise<{ publicKey: string; privateKey: string }> {
  const read = async () => {
    const { data } = await db.from("app_secrets").select("key, value").in("key", ["vapid_public", "vapid_private"]);
    const pub = data?.find((r) => r.key === "vapid_public")?.value;
    const priv = data?.find((r) => r.key === "vapid_private")?.value;
    return pub && priv ? { publicKey: pub, privateKey: decryptSecret(priv) } : null;
  };
  const have = await read();
  if (have) return have;
  const k = webpush.generateVAPIDKeys();
  // Insert both or neither wins a race; re-read so every caller uses the stored pair.
  await db.from("app_secrets").upsert([{ key: "vapid_public", value: k.publicKey }, { key: "vapid_private", value: encryptSecret(k.privateKey) }], { onConflict: "key", ignoreDuplicates: true });
  return (await read()) ?? k;
}

export interface PushMessage { title: string; body: string; url: string; tag?: string }

/** Sends to every device of every parent in the family. Drops subscriptions the browser revoked. */
export async function pushToFamily(db: Db, familyId: string, msg: PushMessage): Promise<number> {
  const { data: subs } = await db.from("push_subscriptions").select("id, endpoint, p256dh, auth").eq("family_id", familyId);
  if (!subs?.length) return 0;
  const keys = await vapidKeys(db);
  webpush.setVapidDetails(env.appUrl().startsWith("https://") ? env.appUrl() : "mailto:push@example.com", keys.publicKey, keys.privateKey);
  let sent = 0;
  for (const s of subs) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(msg), { TTL: 3600, urgency: "high" });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await db.from("push_subscriptions").delete().eq("id", s.id);
      else console.error("push failed", code);
    }
  }
  return sent;
}
