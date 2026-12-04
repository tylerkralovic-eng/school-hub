"use server";

import { z } from "zod";
import { requireFamily } from "@/lib/server/context";
import { vapidKeys } from "@/lib/server/push";
import { createAdminClient } from "@/lib/supabase/admin";

export async function pushPublicKey(): Promise<string> {
  await requireFamily();
  return (await vapidKeys(createAdminClient())).publicKey;
}

const Sub = z.object({ endpoint: z.string().url().max(1000).startsWith("https://"), keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }) });

export async function savePushSubscription(raw: unknown): Promise<{ ok: boolean }> {
  const ctx = await requireFamily();
  const sub = Sub.safeParse(raw);
  if (!sub.success) return { ok: false };
  // The endpoint is unique per device; if it moved accounts, replace it (service role: may belong to another user).
  await createAdminClient().from("push_subscriptions").delete().eq("endpoint", sub.data.endpoint);
  const { error } = await ctx.supabase.from("push_subscriptions").insert({ family_id: ctx.family.id, user_id: ctx.userId, endpoint: sub.data.endpoint, p256dh: sub.data.keys.p256dh, auth: sub.data.keys.auth });
  return { ok: !error };
}

export async function removePushSubscription(endpoint: string) {
  const ctx = await requireFamily();
  await ctx.supabase.from("push_subscriptions").delete().eq("endpoint", endpoint).eq("user_id", ctx.userId);
}
