import "server-only";
import type { User } from "@supabase/supabase-js";
import { encryptSecret } from "@/lib/integrations/crypto";
import { isSandboxEmail } from "@/lib/sandbox";
import { createAdminClient } from "@/lib/supabase/admin";
import type { createClient } from "@/lib/supabase/server";

type Supa = Awaited<ReturnType<typeof createClient>>;

/** An empty family, marked mid-setup, so email can be connected before anything else. */
export async function createPendingFamily(supabase: Supa, user: Pick<User, "id" | "email">, timezone: string, firstName?: string | null): Promise<string | null> {
  let tz = "America/New_York";
  try { new Intl.DateTimeFormat("en-US", { timeZone: timezone }); tz = timezone; } catch {}
  const local = (user.email ?? "").split("@")[0].split(/[+._-]/)[0] || "Parent";
  const name = firstName?.trim() || local.charAt(0).toUpperCase() + local.slice(1, 30);
  const { data: familyId, error } = await supabase.rpc("create_family", { p_name: "Our family", p_timezone: tz, p_display_name: name });
  if (error || !familyId) return null;
  const db = createAdminClient();
  await db.from("families").update({ context: { setup_pending: true }, ...(isSandboxEmail(user.email) ? { sandbox: true } : {}) }).eq("id", familyId);
  await db.from("audit_events").insert({ family_id: familyId, user_id: user.id, action: "onboarding.started" });
  return familyId;
}

/** Stores (or refreshes) a parent's Gmail connection. The token is encrypted; users can't read the secrets table. */
export async function saveGmailConnection(familyId: string, userId: string, googleEmail: string, refreshToken: string): Promise<boolean> {
  const db = createAdminClient();
  const { data: conn, error } = await db
    .from("gmail_connections")
    .upsert({ family_id: familyId, user_id: userId, google_email: googleEmail, status: "connected", last_error: null }, { onConflict: "family_id,user_id" })
    .select("id")
    .single();
  if (error || !conn) return false;
  await db.from("integration_secrets").upsert({ family_id: familyId, kind: "gmail", owner_ref: conn.id, ciphertext: encryptSecret(refreshToken), updated_at: new Date().toISOString() }, { onConflict: "kind,owner_ref" });
  await db.from("audit_events").insert({ family_id: familyId, user_id: userId, action: "gmail.connected", target: googleEmail });
  return true;
}
