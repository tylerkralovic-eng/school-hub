"use server";

import { createHash, randomBytes } from "node:crypto";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { env, features } from "@/lib/env";
import { syncConnection } from "@/lib/integrations/gmail-sync";
import { aiUnderstand, hasAi } from "@/lib/onboarding/ai";
import { parseFamily } from "@/lib/onboarding/parse";
import { isSetupPending } from "@/lib/onboarding/setup";
import type { KidDraft } from "@/lib/onboarding/types";
import { PLATFORMS } from "@/lib/platforms";
import { isSandboxEmail } from "@/lib/sandbox";
import { getUser } from "@/lib/server/context";
import { escapeHtml, sendEmail } from "@/lib/server/email";
import { importSchoolEvents } from "@/lib/server/school-import";
import { scanInboxForSetup } from "@/lib/server/setup-scan";
import { createAdminClient } from "@/lib/supabase/admin";
import { CHILD_COLORS } from "@/lib/types";

/**
 * Voice setup, in four steps:
 *   1. beginSetup: an empty family is made right away (marked setup_pending) so Gmail can be
 *      approved first — Google's callback needs a family to attach the mailbox to.
 *   2. understandFamily → saveFamily: one spoken answer becomes kids + schools.
 *   3. points (actions/behavior.ts, unchanged).
 *   4. finishSetup: school calendars, school senders found in the inbox, invite; then live.
 * While setup_pending is set, the app sends the parent back here (see (app)/layout).
 */

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const schoolKey = (s: string) => s.trim().toLowerCase();

/** Signed-in user with no family yet, or whose family is still being set up. */
async function setupUser() {
  const { supabase, user } = await getUser();
  if (!user) redirect("/login");
  const { data } = await supabase.from("family_members").select("family_id, role, families(id, name, timezone, context)").eq("user_id", user.id).maybeSingle();
  if (data && !isSetupPending(data.families?.context)) redirect("/");
  return { supabase, user, member: data };
}

async function pendingFamily() {
  const s = await setupUser();
  if (!s.member?.families || s.member.role !== "owner") redirect("/onboarding");
  return { ...s, family: s.member.families };
}

/** Step 1: make the (empty) family so email can be connected before anything else. */
export async function beginSetup(timezone: string): Promise<{ error?: string }> {
  const { supabase, user, member } = await setupUser();
  if (member) return {};
  let tz = "America/New_York";
  try { new Intl.DateTimeFormat("en-US", { timeZone: timezone }); tz = timezone; } catch {}
  const local = (user.email ?? "").split("@")[0].split(/[+._-]/)[0] || "Parent";
  const name = local.charAt(0).toUpperCase() + local.slice(1, 30);
  const { data: familyId, error } = await supabase.rpc("create_family", { p_name: "Our family", p_timezone: tz, p_display_name: name });
  if (error || !familyId) return { error: "Couldn't get started. Please try again." };
  const db = createAdminClient();
  await db.from("families").update({ context: { setup_pending: true }, ...(isSandboxEmail(user.email) ? { sandbox: true } : {}) }).eq("id", familyId);
  await db.from("audit_events").insert({ family_id: familyId, user_id: user.id, action: "onboarding.started" });
  return {};
}

export interface FamilyDraft { me: string | null; people: { name: string; relation: string | null }[]; kids: KidDraft[] }

const FAMILY_Q = "Tell me about your family: your name, your kids, what grade they're in, and where they go to school.";

/** Step 2a: understand one spoken answer about the family (nothing saved yet). */
export async function understandFamily(answer: string): Promise<{ draft?: FamilyDraft; error?: string }> {
  await pendingFamily();
  const a = answer.trim().slice(0, 3000);
  if (a.length < 3) return { error: "I didn't catch that — tap the mic and try again." };
  const ai = hasAi() ? await aiUnderstand(FAMILY_Q, a, []) : null;
  const basic = parseFamily(a);
  const draft: FamilyDraft = ai?.kids.length
    ? {
        me: ai.me?.slice(0, 40) ?? basic.me,
        people: [
          ...(ai.partner_name ? [{ name: ai.partner_name.slice(0, 40), relation: "partner" }] : []),
          ...ai.other_adults.slice(0, 5).map((o) => ({ name: o.name.slice(0, 40), relation: o.relation?.slice(0, 30) ?? null })),
        ],
        kids: ai.kids.slice(0, 8).map((k) => ({ first_name: k.first_name.slice(0, 40), grade: k.grade?.slice(0, 30) ?? null, school: k.school?.slice(0, 160) ?? null, town: k.town?.slice(0, 80) ?? null })),
      }
    : { me: basic.me, people: basic.partner ? [{ name: basic.partner, relation: "partner" }] : [], kids: basic.kids };
  if (!draft.kids.length) return { error: "I didn't hear any kids' names. Try something like “Ava is in 2nd grade at Lincoln Elementary.”" };
  return { draft };
}

const FamilyPlan = z.object({
  me: z.string().trim().min(1).max(40),
  kids: z.array(z.object({ first_name: z.string().trim().min(1).max(40), grade: z.string().trim().max(30).nullable(), school: z.string().trim().max(160).nullable(), town: z.string().trim().max(80).nullable() })).min(1).max(8),
});

/** Step 2b: save the confirmed family. Safe to call again (replaces what's there). */
export async function saveFamily(plan: z.infer<typeof FamilyPlan>): Promise<{ error?: string; schools?: { key: string; id: string }[] }> {
  const { supabase, user, family } = await pendingFamily();
  const parsed = FamilyPlan.safeParse(plan);
  if (!parsed.success) return { error: "Each child needs a first name." };
  const p = parsed.data;
  await supabase.from("children").delete().eq("family_id", family.id);
  await supabase.from("schools").delete().eq("family_id", family.id);
  await supabase.from("families").update({ name: `${p.me}'s family` }).eq("id", family.id);
  await supabase.from("family_members").update({ display_name: p.me }).eq("family_id", family.id).eq("user_id", user.id);

  const schools: { key: string; id: string }[] = [];
  for (const k of p.kids) {
    if (!k.school || schools.some((s) => s.key === schoolKey(k.school!))) continue;
    const { data } = await supabase.from("schools").insert({ family_id: family.id, name: k.school, town: k.town || null }).select("id").single();
    if (data) schools.push({ key: schoolKey(k.school), id: data.id });
  }
  const { error } = await supabase.from("children").insert(p.kids.map((k, i) => ({
    family_id: family.id,
    first_name: k.first_name,
    grade: k.grade || null,
    school_id: k.school ? schools.find((s) => s.key === schoolKey(k.school!))?.id ?? null : null,
    color: CHILD_COLORS[i % CHILD_COLORS.length],
  })));
  if (error) return { error: "Couldn't save your kids. Please try again." };
  // Start reading school email now, while the parent answers the rest.
  after(() => scanInboxForSetup(family.id, user.id));
  return { schools };
}

const Research = z.object({
  school_id: z.string().uuid(),
  found: z.boolean(),
  official_name: z.string().max(160).nullable(),
  town: z.string().max(80).nullable(),
  website: z.string().url().max(300).nullable().catch(null),
  calendar_url: z.string().url().max(500).nullable().catch(null),
  email_domains: z.array(z.string().regex(/^[a-z0-9.-]+\.[a-z]{2,}$/)).max(5).catch([]),
  platforms: z.array(z.string()).max(10).catch([]),
  events: z.array(z.object({ title: z.string().max(200), date: z.string(), end_date: z.string().nullable(), category: z.enum(["closure", "early_dismissal", "activity", "general"]), evidence: z.string().max(400) })).max(60).catch([]),
});

export interface SetupResult { added: number; gmail: string | null; invites: { name: string | null; email: string; link: string; sent: boolean }[] }

/** Step 4: school calendars + school senders from the inbox + invite, then the family goes live. */
export async function finishSetup(input: { research: z.input<typeof Research>[]; people: { name: string | null; email: string }[] }): Promise<{ error?: string; result?: SetupResult }> {
  const { supabase, user, family } = await pendingFamily();
  const db = createAdminClient();
  const [{ data: kids }, { data: schools }, { data: conn }] = await Promise.all([
    supabase.from("children").select("id, first_name, school_id").eq("family_id", family.id),
    supabase.from("schools").select("id, name").eq("family_id", family.id),
    db.from("gmail_connections").select("*").eq("family_id", family.id).eq("user_id", user.id).maybeSingle(),
  ]);
  if (!kids?.length) return { error: "Add at least one child first." };
  const rules: { family_id: string; pattern: string; platform_key: string | null; child_id: string | null; school_id: string | null }[] = [];

  // School websites → official name, calendar dates, school email domains.
  let added = 0;
  for (const raw of input.research.slice(0, 8)) {
    const r = Research.safeParse(raw);
    const school = r.success ? schools?.find((s) => s.id === r.data.school_id) : null;
    if (!r.success || !school || !r.data.found) continue;
    const name = r.data.official_name?.trim() || school.name;
    await supabase.from("schools").update({
      name,
      short_name: !same(name, school.name) ? school.name.slice(0, 60) : null,
      town: r.data.town,
      website: r.data.website,
      calendar_url: r.data.calendar_url,
    }).eq("id", school.id);
    for (const d of r.data.email_domains) rules.push({ family_id: family.id, pattern: `@${d}`, platform_key: null, child_id: null, school_id: school.id });
    for (const key of r.data.platforms) {
      const cat = PLATFORMS.find((c) => c.key === key);
      if (!cat) continue;
      await supabase.from("family_platforms").upsert({ family_id: family.id, platform_key: key, notification_channels: cat.typicalChannels }, { onConflict: "family_id,platform_key", ignoreDuplicates: true });
      for (const sender of cat.suggestedSenders) rules.push({ family_id: family.id, pattern: sender, platform_key: key, child_id: null, school_id: null });
    }
    if (r.data.events.length) {
      const res = await importSchoolEvents(supabase, { familyId: family.id, userId: user.id, timezone: family.timezone, schoolId: school.id, schoolName: name }, r.data.events, { website: r.data.website, calendar_url: r.data.calendar_url });
      added += res.added;
    }
  }

  const seen = new Set<string>();
  const uniqueRules = rules.filter((r) => !seen.has(r.pattern.toLowerCase()) && seen.add(r.pattern.toLowerCase()));
  if (uniqueRules.length) await supabase.from("sender_rules").upsert(uniqueRules, { onConflict: "family_id,pattern", ignoreDuplicates: true });
  for (const key of [...new Set(uniqueRules.map((r) => r.platform_key).filter(Boolean) as string[])])
    await supabase.from("family_platforms").upsert({ family_id: family.id, platform_key: key, notification_channels: ["email"] }, { onConflict: "family_id,platform_key", ignoreDuplicates: true });

  // Invite the other grown-ups.
  const invites: { name: string | null; email: string; link: string; sent: boolean }[] = [];
  const { data: meRow } = await supabase.from("family_members").select("display_name").eq("family_id", family.id).eq("user_id", user.id).single();
  const who = meRow?.display_name ?? "Your family";
  for (const person of input.people.slice(0, 6)) {
    const email = z.string().trim().toLowerCase().email().safeParse(person.email);
    if (!email.success || email.data === (user.email ?? "").toLowerCase() || invites.some((i) => i.email === email.data)) continue;
    const token = randomBytes(24).toString("base64url");
    const { error } = await supabase.from("family_invites").insert({ family_id: family.id, email: email.data, token_hash: createHash("sha256").update(token).digest("hex"), invited_by: user.id });
    if (error) continue;
    const link = `${env.appUrl()}/invite/${token}`;
    const name = person.name?.trim().slice(0, 40) || null;
    const sent = features.email()
      ? await sendEmail(email.data, `${who} invited you to ${family.name} on Involved`, `${name ? `Hi ${name}, ` : ""}${who} set up Involved to keep track of the kids' school stuff and invited you.\n\nJoin: ${link}\n\nThis link expires in 7 days.`, `<p>${name ? `Hi ${escapeHtml(name)}, ` : ""}${escapeHtml(who)} set up Involved to keep track of the kids' school stuff and invited you.</p><p><a href="${link}">Join ${escapeHtml(family.name)}</a></p><p>This link expires in 7 days.</p>`)
      : false;
    invites.push({ name, email: email.data, link, sent });
  }

  await db.from("families").update({ context: { onboarded_at: new Date().toISOString(), setup: "voice" } }).eq("id", family.id);
  await db.from("audit_events").insert({ family_id: family.id, user_id: user.id, action: "onboarding.completed", metadata: { kids: kids.length, schools: schools?.length ?? 0, events: added, school_rules: uniqueRules.length, gmail: Boolean(conn), invites: invites.length } });

  // Once the setup scan is done, read again so the school email domains found online are covered too.
  if (conn) after(async () => {
    for (let i = 0; i < 40; i++) {
      const { data: last } = await db.from("audit_events").select("metadata").eq("family_id", family.id).eq("action", "onboarding.inbox_scan").order("created_at", { ascending: false }).limit(1).maybeSingle();
      if ((last?.metadata as { phase?: string } | null)?.phase !== "started") break;
      await new Promise((ok) => setTimeout(ok, 5000));
    }
    const { data: fresh } = await db.from("gmail_connections").select("*").eq("id", conn.id).single();
    if (fresh?.status === "connected") try { await syncConnection(db, fresh, undefined, { max: 30 }); } catch (e) { console.error("setup follow-up sync failed", e instanceof Error ? e.message : e); }
  });
  return { result: { added, gmail: conn?.status === "connected" ? conn.google_email : null, invites } };
}
