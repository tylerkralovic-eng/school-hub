"use server";

import { redirect } from "next/navigation";
import { isSandboxEmail } from "@/lib/sandbox";
import { getUser, requireFamily } from "@/lib/server/context";
import { createAdminClient } from "@/lib/supabase/admin";

async function removeFamilyFiles(familyId: string) {
  const db = createAdminClient();
  // Objects live at {family}/{document}/{file}; list folders then files.
  const { data: folders } = await db.storage.from("documents").list(familyId, { limit: 1000 });
  for (const f of folders ?? []) {
    const { data: files } = await db.storage.from("documents").list(`${familyId}/${f.name}`, { limit: 100 });
    const paths = (files ?? []).map((x) => `${familyId}/${f.name}/${x.name}`);
    if (paths.length) await db.storage.from("documents").remove(paths);
  }
}

/** Owner-only: permanently deletes the family workspace, all its data and files. */
export async function deleteFamily(form: FormData) {
  const ctx = await requireFamily();
  if (ctx.me.role !== "owner") return;
  if (String(form.get("confirm") ?? "").trim().toLowerCase() !== ctx.family.name.trim().toLowerCase()) redirect("/settings/data?error=confirm");
  const db = createAdminClient();
  const { data: conns } = await db.from("gmail_connections").select("id").eq("family_id", ctx.family.id);
  // Revoking Google tokens is best-effort; rows are deleted by cascade.
  for (const c of conns ?? []) await db.from("integration_secrets").delete().eq("kind", "gmail").eq("owner_ref", c.id);
  await removeFamilyFiles(ctx.family.id);
  await db.from("families").delete().eq("id", ctx.family.id);
  console.info("family deleted", ctx.family.id);
  redirect("/onboarding");
}

/**
 * Test accounts only (a +test / +sandbox / +demo email): wipe the test family AND the login,
 * sign out, and land on sign-up, so the next run is a brand-new user every time.
 * Works mid-setup too. Never touches a real family. Google access is not revoked on purpose:
 * revoking would also cut off the same Gmail account's real connection.
 */
export async function resetSandbox() {
  const { supabase, user } = await getUser();
  if (!user) redirect("/login");
  if (!isSandboxEmail(user.email)) redirect("/settings/data?error=sandbox");
  const db = createAdminClient();
  const { data: m } = await db.from("family_members").select("family_id, role, families(sandbox)").eq("user_id", user.id).maybeSingle();
  if (m) {
    if (!m.families?.sandbox) redirect("/settings/data?error=sandbox");
    const { data: conns } = await db.from("gmail_connections").select("id").eq("family_id", m.family_id);
    for (const c of conns ?? []) await db.from("integration_secrets").delete().eq("kind", "gmail").eq("owner_ref", c.id);
    if (m.role === "owner") {
      await removeFamilyFiles(m.family_id);
      await db.from("families").delete().eq("id", m.family_id).eq("sandbox", true);
    }
  }
  await db.auth.admin.deleteUser(user.id);
  await supabase.auth.signOut();
  console.info("sandbox reset", m?.family_id ?? "no family");
  // Made with "Start a test run with Google"? Go back there; otherwise to the email sign-up.
  if (user.user_metadata?.signup === "google") redirect("/signup?test=1&reset=1");
  redirect(`/signup?reset=1&email=${encodeURIComponent(user.email ?? "")}`);
}

/** Deletes the signed-in user's login. Owners with other members must delete the family or leave it to others first. */
export async function deleteAccount() {
  const ctx = await requireFamily();
  if (ctx.me.role === "owner" && ctx.members.length > 1) redirect("/settings/data?error=owner");
  const db = createAdminClient();
  if (ctx.me.role === "owner") {
    await removeFamilyFiles(ctx.family.id);
    await db.from("families").delete().eq("id", ctx.family.id);
  }
  await db.auth.admin.deleteUser(ctx.userId);
  await ctx.supabase.auth.signOut();
  redirect("/login");
}
