"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionState } from "@/components/forms";
import { audit, requireFamily, type FamilyContext } from "@/lib/server/context";
import { escapeHtml, fromAddress, sendEmail } from "@/lib/server/email";
import { env, features } from "@/lib/env";
import { EMAIL_RE, buildInvite, helperAsk, joinNames, kidsAtHome, memberRef, nameOf, whoseAppointment, type PlanPeople } from "@/lib/plan";
import { fmt, fmtTime } from "@/lib/time";

async function people(ctx: FamilyContext): Promise<PlanPeople> {
  const { data: helpers } = await ctx.supabase.from("helpers").select("id, name").eq("family_id", ctx.family.id).order("created_at");
  return { members: ctx.members, children: ctx.children, helpers: helpers ?? [] };
}

async function loadItem(ctx: FamilyContext, itemId: string) {
  const { data } = await ctx.supabase.from("items").select("id, title, starts_at, ends_at, all_day, child_id, location").eq("id", itemId).eq("family_id", ctx.family.id).maybeSingle();
  return data;
}

const refRe = /^(member|child|helper):[0-9a-f-]{36}$/;

/** Who's going and who has the other kids. */
export async function savePlan(itemId: string, going: string[], coverage: string | null): Promise<{ error?: string }> {
  const ctx = await requireFamily();
  if (!(await loadItem(ctx, itemId))) return { error: "Not found." };
  const p = await people(ctx);
  const valid = (r: string) => refRe.test(r) && nameOf(r, p) !== null;
  const g = [...new Set(going.filter((r) => valid(r) && !r.startsWith("helper:")))].slice(0, 20);
  const c = coverage && valid(coverage) && !coverage.startsWith("child:") ? coverage : null;
  const { error } = await ctx.supabase.from("item_plans").upsert({ item_id: itemId, family_id: ctx.family.id, going: g, coverage: c, updated_by: ctx.userId, updated_at: new Date().toISOString() });
  if (error) return { error: "Couldn't save. Please try again." };
  revalidatePath(`/items/${itemId}`);
  revalidatePath("/");
  return {};
}

/** A parent's work email (for calendar invites). Each parent sets their own; owners can set anyone's. */
export async function saveWorkEmail(memberId: string, email: string): Promise<{ error?: string }> {
  const ctx = await requireFamily();
  const e = email.trim().toLowerCase();
  if (e && !EMAIL_RE.test(e)) return { error: "That doesn't look like an email address." };
  if (memberId !== ctx.userId && ctx.me.role !== "owner") return { error: "Only they can change their work email." };
  const { error } = await ctx.supabase.from("family_members").update({ work_email: e || null }).eq("family_id", ctx.family.id).eq("user_id", memberId);
  if (error) return { error: "Couldn't save." };
  revalidatePath("/", "layout");
  return {};
}

/**
 * Emails a calendar invite to a parent's work address: "Home with the kids (Everley's appointment)"
 * or "Everley's appointment" if they're going. Without email set up, the page offers the .ics instead.
 */
export async function sendWorkInvite(itemId: string, memberId: string): Promise<{ error?: string; sentTo?: string }> {
  const ctx = await requireFamily();
  const item = await loadItem(ctx, itemId);
  const member = ctx.members.find((m) => m.user_id === memberId);
  if (!item || !item.starts_at || !member) return { error: "Not found." };
  if (!member.work_email) return { error: "Add a work email first." };
  if (!features.email()) return { error: "Email sending isn't set up yet — use “Download invite” instead." };
  const p = await people(ctx);
  const { data: plan } = await ctx.supabase.from("item_plans").select("going, coverage").eq("item_id", itemId).maybeSingle();
  const going = plan?.going ?? [];
  const whose = whoseAppointment(going, p, ctx.children.find((c) => c.id === item.child_id)?.first_name);
  const covering = plan?.coverage === memberRef(memberId);
  const home = kidsAtHome(going, p);
  const summary = covering ? `Home with ${home.length ? joinNames(home) : "the kids"} (${whose})` : whose.charAt(0).toUpperCase() + whose.slice(1);
  const tz = ctx.family.timezone;
  const when = `${fmt(item.starts_at, tz, { weekday: "long", month: "long", day: "numeric" })}${item.all_day ? "" : ` at ${fmtTime(item.starts_at, tz)}`}`;
  const ics = buildInvite({
    uid: `plan-${item.id}-${memberId}@involved`,
    summary,
    description: `Added from Involved by ${ctx.me.display_name}.`,
    startsAt: item.starts_at,
    endsAt: item.ends_at,
    organizerEmail: fromAddress(),
    organizerName: "Involved",
    attendeeEmail: member.work_email,
    attendeeName: member.display_name,
  });
  const ok = await sendEmail(member.work_email, summary, `${summary}\n${when}\n\nAccept the invite to put it on your work calendar.`, `<p><b>${escapeHtml(summary)}</b><br>${escapeHtml(when)}</p><p>Accept the invite to put it on your work calendar.</p>`, { icalEvent: { method: "REQUEST", content: ics } });
  if (!ok) return { error: "Couldn't send the invite. Try “Download invite”." };
  await ctx.supabase.from("item_plans").upsert({ item_id: itemId, family_id: ctx.family.id, going, coverage: plan?.coverage ?? null, work_invite_sent_at: new Date().toISOString(), updated_by: ctx.userId });
  await audit(ctx, "plan.work_invite", itemId);
  revalidatePath(`/items/${itemId}`);
  return { sentTo: member.work_email };
}

/**
 * Asks a helper (grandparent, sitter) to watch the kids. Returns the message and
 * private answer link so the parent can text it from their own phone; also emails
 * it when the helper has an email and email is set up.
 */
export async function askHelper(itemId: string, helperId: string): Promise<{ error?: string; text?: string; phone?: string | null; emailed?: boolean }> {
  const ctx = await requireFamily();
  const item = await loadItem(ctx, itemId);
  const { data: helper } = await ctx.supabase.from("helpers").select("*").eq("id", helperId).eq("family_id", ctx.family.id).maybeSingle();
  if (!item || !item.starts_at || !helper) return { error: "Not found." };
  const p = await people(ctx);
  const { data: plan } = await ctx.supabase.from("item_plans").select("going").eq("item_id", itemId).maybeSingle();
  const going = plan?.going ?? [];
  const { data: req, error } = await ctx.supabase.from("helper_requests").insert({ family_id: ctx.family.id, item_id: itemId, helper_id: helperId, created_by: ctx.userId }).select("token").single();
  if (error || !req) return { error: "Couldn't create the request." };
  await ctx.supabase.from("item_plans").upsert({ item_id: itemId, family_id: ctx.family.id, going, coverage: `helper:${helperId}`, updated_by: ctx.userId, updated_at: new Date().toISOString() });
  const tz = ctx.family.timezone;
  const when = `${fmt(item.starts_at, tz, { weekday: "long", month: "short", day: "numeric" })}${item.all_day ? "" : ` at ${fmtTime(item.starts_at, tz)}`}`;
  const link = `${env.appUrl()}/answer/${req.token}`;
  const text = helperAsk({ from: ctx.me.display_name, helper: helper.name, kids: kidsAtHome(going, p), when, link });
  let emailed = false;
  if (helper.email && features.email()) {
    emailed = await sendEmail(helper.email, `${ctx.me.display_name}: can you watch the kids ${when}?`, text, `<p>${escapeHtml(text).replace(escapeHtml(link), `<a href="${link}">${escapeHtml(link)}</a>`)}</p>`);
  }
  await audit(ctx, "plan.helper_asked", itemId);
  revalidatePath(`/items/${itemId}`);
  return { text, phone: helper.phone, emailed };
}

const helperSchema = z.object({
  name: z.string().trim().min(1, "Add a name").max(60),
  relation: z.string().trim().max(40).optional(),
  email: z.string().trim().max(200).optional().refine((v) => !v || EMAIL_RE.test(v), "Check the email address"),
  phone: z.string().trim().max(30).optional(),
});

export async function saveHelper(_: ActionState, form: FormData): Promise<ActionState> {
  const ctx = await requireFamily();
  const parsed = helperSchema.safeParse(Object.fromEntries(["name", "relation", "email", "phone"].map((k) => [k, (form.get(k) as string | null) || undefined])));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const row = { name: parsed.data.name, relation: parsed.data.relation || null, email: parsed.data.email?.toLowerCase() || null, phone: parsed.data.phone || null };
  const id = form.get("id") ? String(form.get("id")) : null;
  const { error } = id
    ? await ctx.supabase.from("helpers").update(row).eq("id", id).eq("family_id", ctx.family.id)
    : await ctx.supabase.from("helpers").insert({ ...row, family_id: ctx.family.id });
  if (error) return { error: "Couldn't save." };
  revalidatePath("/", "layout");
  return { ok: "Saved" };
}

export async function deleteHelper(form: FormData) {
  const ctx = await requireFamily();
  await ctx.supabase.from("helpers").delete().eq("id", String(form.get("id"))).eq("family_id", ctx.family.id);
  revalidatePath("/", "layout");
}
