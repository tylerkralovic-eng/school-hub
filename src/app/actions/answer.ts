"use server";

import { revalidatePath } from "next/cache";
import { pushToFamily } from "@/lib/server/push";
import { createAdminClient } from "@/lib/supabase/admin";

/** A helper answers "Can you watch the kids?" from their private link. No account needed. */
export async function answerHelper(form: FormData) {
  const token = String(form.get("token") ?? "");
  const yes = form.get("answer") === "yes";
  if (!/^[0-9a-f]{36}$/.test(token)) return;
  const db = createAdminClient();
  const { data: req } = await db.from("helper_requests").select("id, family_id, item_id, status, helper:helpers(name)").eq("token", token).maybeSingle();
  if (!req) return;
  await db.from("helper_requests").update({ status: yes ? "yes" : "no", responded_at: new Date().toISOString() }).eq("id", req.id);
  const name = (req.helper as { name: string } | null)?.name ?? "Your helper";
  if (req.status !== (yes ? "yes" : "no")) {
    await pushToFamily(db, req.family_id, { title: yes ? `${name} can watch the kids` : `${name} can't make it`, body: yes ? "You're covered. Tap to see the plan." : "Tap to ask someone else.", url: `/items/${req.item_id}#plan`, tag: `help-${req.id}` }).catch(() => 0);
  }
  revalidatePath(`/answer/${token}`);
}
