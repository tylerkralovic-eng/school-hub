import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { Child, Family, FamilyMember, School } from "@/lib/types";

/** Signed-in user (verified with the auth server), or null. */
export const getUser = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  return { supabase, user: data.user };
});

export interface FamilyContext {
  supabase: Awaited<ReturnType<typeof createClient>>;
  userId: string;
  email: string;
  family: Family;
  me: FamilyMember;
  members: FamilyMember[];
  children: Child[];
  schools: School[];
  /** Gmail addresses this user connected (to offer "Open in Gmail" only for their own mail). */
  myEmails: string[];
}

/**
 * Loads the current user's family workspace. Redirects to /login when signed
 * out and to /onboarding when the user has no family yet. Cached per request.
 */
export const requireFamily = cache(async (): Promise<FamilyContext> => {
  const { supabase, user } = await getUser();
  if (!user) redirect("/login");

  const { data: membership } = await supabase
    .from("family_members")
    .select("*, families(*)")
    .eq("user_id", user.id)
    .maybeSingle();
  if (!membership || !membership.families) redirect("/onboarding");

  const familyId = membership.family_id;
  const [members, children, schools, mine] = await Promise.all([
    supabase.from("family_members").select("*").eq("family_id", familyId).order("created_at"),
    supabase.from("children").select("*").eq("family_id", familyId).order("created_at"),
    supabase.from("schools").select("*").eq("family_id", familyId).order("created_at"),
    supabase.from("gmail_connections").select("google_email").eq("family_id", familyId).eq("user_id", user.id),
  ]);

  // "Last seen" for the admin monitor: at most one write an hour per parent.
  if (!membership.last_seen_at || Date.now() - new Date(membership.last_seen_at).getTime() > 3600_000) {
    void createAdminClient().from("family_members").update({ last_seen_at: new Date().toISOString() }).eq("family_id", familyId).eq("user_id", user.id).then(() => null);
  }

  const { families, ...me } = membership;
  return {
    supabase,
    userId: user.id,
    email: user.email ?? "",
    family: families as Family,
    me: me as FamilyMember,
    members: members.data ?? [],
    children: children.data ?? [],
    schools: schools.data ?? [],
    myEmails: (mine.data ?? []).map((m) => m.google_email.toLowerCase()),
  };
});

/** Records a security-relevant action. Never throws (auditing must not break UX). */
export async function audit(ctx: Pick<FamilyContext, "supabase" | "family" | "userId">, action: string, target?: string, metadata: Record<string, unknown> = {}) {
  try {
    await ctx.supabase.from("audit_events").insert({
      family_id: ctx.family.id,
      user_id: ctx.userId,
      action,
      target: target ?? null,
      metadata: metadata as never,
    });
  } catch {
    // ignore
  }
}
