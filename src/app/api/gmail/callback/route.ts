import { randomInt, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { GMAIL_SCOPES, exchangeCode } from "@/lib/integrations/gmail";
import { isSetupPending } from "@/lib/onboarding/setup";
import { getUser } from "@/lib/server/context";
import { createPendingFamily, saveGmailConnection } from "@/lib/server/setup-family";
import { createAdminClient } from "@/lib/supabase/admin";

/** Google sends parents back here, both for "connect Gmail" and for "Continue with Google". */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const jar = await cookies();
  const mode = jar.get("sh_gmail_next")?.value ?? "";
  const signin = mode === "signin" || mode === "signin-test";
  let meta: { tz?: string; next?: string } = {};
  try { meta = JSON.parse(jar.get("sh_gmail_meta")?.value ?? "{}"); } catch {}
  const home = signin ? (mode === "signin-test" ? "/signup?test=1&" : "/login?") : mode === "onboarding" ? "/onboarding?" : "/connections?";
  const { supabase, user } = await getUser();

  const finish = async (path: string, failure?: string) => {
    // Keep a record of failed connects (reason only) so a broken step can be diagnosed.
    if (failure) await createAdminClient().from("audit_events").insert({ user_id: user?.id ?? null, action: "gmail.connect_failed", target: failure, metadata: { mode: mode || "connect" } });
    const res = NextResponse.redirect(new URL(path, url.origin));
    for (const name of ["sh_gmail_state", "sh_gmail_next", "sh_gmail_meta"]) res.cookies.delete({ name, path: "/api/gmail" });
    return res;
  };
  const fail = (q: string) => finish(`${home}${signin ? "google" : "gmail"}=${q}`, q);

  const expected = jar.get("sh_gmail_state")?.value ?? "";
  const got = url.searchParams.get("state") ?? "";
  if (!expected || expected.length !== got.length || !timingSafeEqual(Buffer.from(expected), Buffer.from(got))) return fail("state_mismatch");
  if (url.searchParams.get("error")) return fail("denied");
  const code = url.searchParams.get("code");
  if (!code) return fail("error");

  let tokens;
  try {
    tokens = await exchangeCode(code);
  } catch (e) {
    console.error("gmail code exchange failed", e instanceof Error ? e.message : e);
    return fail("error");
  }
  const canRead = tokens.scopes.includes(GMAIL_SCOPES[2]);

  // ---- Connect Gmail for a signed-in parent
  if (!signin) {
    if (!user) return finish("/login");
    const { data: membership } = await supabase.from("family_members").select("family_id").eq("user_id", user.id).maybeSingle();
    if (!membership) return fail("error");
    if (!canRead) return fail("scope_missing");
    if (!(await saveGmailConnection(membership.family_id, user.id, tokens.email, tokens.refreshToken))) return fail("error");
    return finish(`${home}gmail=connected`);
  }

  // ---- Continue with Google: sign in (or sign up), then connect Gmail in the same step
  if (!tokens.email || !tokens.emailVerified) return fail("unverified");
  const db = createAdminClient();
  const [local, domain] = tokens.email.split("@");
  // Test runs get their own throwaway login (mail to you+testNNNN@ still reaches the real inbox).
  let accountEmail = mode === "signin-test" ? `${local.split("+")[0]}+test${randomInt(1000, 9999)}@${domain}` : tokens.email;
  let isNew = true;
  if (mode === "signin") {
    // Their existing login, the way Gmail sees addresses (first.last@ = firstlast@).
    const { data: existing } = await db.rpc("login_for_email", { p_email: tokens.email });
    if (existing?.[0]?.email) { accountEmail = existing[0].email; isNew = false; }
  }
  if (isNew) {
    const created = await db.auth.admin.createUser({ email: accountEmail, email_confirm: true, user_metadata: { signup: "google" } });
    if (created.error && !/already|registered|exists/i.test(created.error.message)) return fail("error");
    if (created.error) isNew = false;
  }
  const link = await db.auth.admin.generateLink({ type: "magiclink", email: accountEmail });
  const tokenHash = link.data?.properties?.hashed_token;
  if (link.error || !tokenHash) return fail("error");
  if (user) await supabase.auth.signOut();
  const { data: session, error: otpErr } = await supabase.auth.verifyOtp({ type: "email", token_hash: tokenHash });
  const me = session?.user;
  if (otpErr || !me) return fail("error");
  await db.from("audit_events").insert({ user_id: me.id, action: "auth.google_signin", metadata: { new: isNew, test: mode === "signin-test" } });

  const { data: m } = await supabase.from("family_members").select("family_id, families(context)").eq("user_id", me.id).maybeSingle();
  let familyId = m?.family_id ?? null;
  const settingUp = !m || isSetupPending(m.families?.context);
  if (!familyId) familyId = await createPendingFamily(supabase, me, meta.tz ?? "", tokens.name);
  if (!familyId) return fail("error");
  // Returning parents get their Gmail refreshed too (fixes an expired connection on the spot).
  const connected = canRead && (await saveGmailConnection(familyId, me.id, tokens.email, tokens.refreshToken));
  if (settingUp) return finish(`/onboarding?gmail=${connected ? "connected" : canRead ? "error" : "scope_missing"}`);
  return finish(meta.next && meta.next !== "/login" ? meta.next : "/");
}
