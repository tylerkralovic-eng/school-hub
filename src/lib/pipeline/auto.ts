/**
 * Auto-add: everything Involved reads goes straight onto the calendar / to-do
 * list. Only real exceptions stay "pending" for a parent to look at:
 *   - the AI flagged it (low confidence or something it wasn't sure about)
 *   - an event with no date
 * Same thing already saved → linked as another source (no duplicate), and the
 * saved item gets the better details (an exact time beats "all day"; the
 * earliest deadline wins).
 * A booked slot (sign-up confirmation) replaces the vague "conferences this
 * week" entries for that child and checks off the "sign up for…" to-dos.
 * Events that are already over → skipped quietly (past-due TASKS are kept: they're urgent).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { findDuplicate, type Comparable } from "@/lib/pipeline/dedupe";
import { isSignupTask, topicSimilarity } from "@/lib/pipeline/smart";
import type { Database } from "@/lib/supabase/database.types";
import { todayIn, zonedToUtc } from "@/lib/time";

type Db = SupabaseClient<Database>;
type Cand = Database["public"]["Tables"]["extraction_candidates"]["Row"];
type Existing = Comparable & { id: string; all_day: boolean; completed_at: string | null };
export interface AutoResult { added: number; merged: number; skipped: number; exceptions: number; appointments: { id: string; title: string; starts_at: string | null }[] }

const DAY = 86400_000;

export async function autoApply(db: Db, familyId: string, documentIds: string[]): Promise<AutoResult> {
  const out: AutoResult = { added: 0, merged: 0, skipped: 0, exceptions: 0, appointments: [] };
  if (!documentIds.length) return out;
  const [{ data: family }, { data: cands }, { data: docs }] = await Promise.all([
    db.from("families").select("timezone").eq("id", familyId).single(),
    db.from("extraction_candidates").select("*").eq("family_id", familyId).in("document_id", documentIds).eq("status", "pending").order("created_at").order("position"),
    db.from("source_documents").select("id, submitted_by").in("id", documentIds),
  ]);
  if (!family || !cands?.length) return out;
  const tz = family.timezone;
  const startToday = zonedToUtc(todayIn(tz), null, tz);
  const since = new Date(Date.now() - 120 * DAY).toISOString();
  const { data: existingRows } = await db
    .from("items")
    .select("id, kind, category, title, starts_at, ends_at, due_at, child_id, school_id, all_day, completed_at")
    .eq("family_id", familyId)
    .or(`starts_at.gte.${since},ends_at.gte.${since},due_at.gte.${since},and(starts_at.is.null,due_at.is.null)`)
    .limit(3000);
  const existing: Existing[] = existingRows ?? [];
  const submitter = new Map((docs ?? []).map((d) => [d.id, d.submitted_by]));

  for (const c of cands) {
    const reject = () => db.from("extraction_candidates").update({ status: "rejected" }).eq("id", c.id);

    // Already over → not worth a parent's attention.
    const end = c.ends_at ?? c.starts_at;
    if (c.kind === "event" && end && end < startToday) {
      await reject();
      out.skipped++;
      continue;
    }

    // Same thing already on the calendar (from this email, another email, or a photo) → link it.
    const dup = (c.duplicate_of && existing.some((e) => e.id === c.duplicate_of) ? c.duplicate_of : null) ?? findDuplicate(c, existing, tz);
    const target = dup ? existing.find((e) => e.id === dup) : undefined;
    // A booked slot for one child is more specific than a school-wide "conferences this week": keep both.
    const separate = target && c.kind === "event" && c.confirmed && c.child_id && target.child_id !== c.child_id;
    if (target && !separate) {
      await improve(db, target, c);
      await db.from("item_sources").upsert({ item_id: target.id, document_id: c.document_id, family_id: familyId, evidence: c.evidence });
      await db.from("extraction_candidates").update({ status: "approved", duplicate_of: target.id }).eq("id", c.id);
      if (c.confirmed) await afterBooked(db, familyId, target, existing);
      out.merged++;
      continue;
    }

    // Exceptions: leave for a parent (they show behind the bell).
    if (c.needs_review || (c.kind === "event" && !c.starts_at)) {
      if (c.kind === "event" && !c.starts_at && !c.review_reason) await db.from("extraction_candidates").update({ needs_review: true, review_reason: "No date found" }).eq("id", c.id);
      out.exceptions++;
      continue;
    }

    const { data: item, error } = await db
      .from("items")
      .insert({
        family_id: familyId,
        kind: c.kind,
        category: c.category,
        title: c.title.slice(0, 200),
        details: c.details,
        child_id: c.child_id,
        school_id: c.school_id,
        starts_at: c.starts_at,
        ends_at: c.ends_at,
        all_day: c.all_day,
        due_at: c.due_at,
        start_at: c.start_at,
        location: c.location,
        amount_cents: c.amount_cents,
        optional: c.optional,
        created_by: submitter.get(c.document_id) ?? null,
      })
      .select("id")
      .single();
    if (error || !item) {
      out.exceptions++;
      continue;
    }
    await db.from("item_sources").insert({ item_id: item.id, document_id: c.document_id, family_id: familyId, evidence: c.evidence });
    await db.from("extraction_candidates").update({ status: "approved" }).eq("id", c.id);
    const saved: Existing = { id: item.id, kind: c.kind, category: c.category, title: c.title, starts_at: c.starts_at, ends_at: c.ends_at, due_at: c.due_at, child_id: c.child_id, school_id: c.school_id, all_day: c.all_day, completed_at: null };
    existing.push(saved);
    if (c.confirmed) await afterBooked(db, familyId, saved, existing);
    if (c.category === "appointment") out.appointments.push({ id: item.id, title: c.title, starts_at: c.starts_at });
    out.added++;
  }

  // Documents with nothing left to look at are done.
  for (const id of documentIds) {
    const { count } = await db.from("extraction_candidates").select("id", { count: "exact", head: true }).eq("document_id", id).eq("status", "pending");
    if (!count) await db.from("source_documents").update({ status: "done" }).eq("id", id).eq("status", "needs_review");
  }
  return out;
}

/** The saved item takes the better details from a repeat: an exact time, a booked slot, an earlier deadline. */
async function improve(db: Db, target: Existing, c: Cand) {
  if (c.kind === "event" && target.kind === "event" && c.starts_at && (c.confirmed || (!c.all_day && target.all_day))) {
    const patch = {
      // A booking's title ("Conference – Adler") beats the vague one; otherwise keep the saved name.
      ...(c.confirmed ? { title: c.title.slice(0, 200) } : {}),
      starts_at: c.starts_at,
      ends_at: c.ends_at,
      all_day: c.all_day,
      ...(c.confirmed ? { category: "appointment" as const } : {}),
      ...(c.location ? { location: c.location } : {}),
    };
    await db.from("items").update(patch).eq("id", target.id);
    Object.assign(target, patch);
  } else if (c.kind === "task" && target.kind === "task" && c.due_at && (!target.due_at || c.due_at < target.due_at)) {
    await db.from("items").update({ due_at: c.due_at, start_at: c.start_at }).eq("id", target.id);
    target.due_at = c.due_at;
  }
}

/**
 * A slot was booked: check off "sign up for…" to-dos about it, and fold the
 * vague all-day entries about the same thing for that child into the booking.
 */
async function afterBooked(db: Db, familyId: string, booked: Existing, existing: Existing[]) {
  const when = booked.starts_at ? new Date(booked.starts_at).getTime() : Date.now();
  for (const e of [...existing]) {
    if (e.id === booked.id) continue;
    const sameKid = booked.child_id ? e.child_id === booked.child_id || (!e.child_id && e.kind === "task") : !e.child_id;
    if (!sameKid) continue;
    if (e.kind === "task" && !e.completed_at && isSignupTask(e.title) && topicSimilarity(e.title, booked.title) >= 0.5) {
      const now = new Date().toISOString();
      await db.from("items").update({ completed_at: now }).eq("id", e.id).eq("family_id", familyId);
      e.completed_at = now;
    } else if (e.kind === "event" && e.all_day && e.child_id && e.child_id === booked.child_id && e.starts_at && Math.abs(new Date(e.starts_at).getTime() - when) <= 10 * DAY && topicSimilarity(e.title, booked.title) >= 0.6) {
      // Keep where it came from, then remove the vague copy.
      const { data: srcs } = await db.from("item_sources").select("document_id, evidence").eq("item_id", e.id);
      if (srcs?.length) await db.from("item_sources").upsert(srcs.map((s) => ({ item_id: booked.id, document_id: s.document_id, family_id: familyId, evidence: s.evidence })));
      await db.from("items").delete().eq("id", e.id).eq("family_id", familyId);
      existing.splice(existing.indexOf(e), 1);
    }
  }
}

/** Scheduler: anything still pending that isn't a real exception gets added. */
export async function autoApplyAllPending(db: Db) {
  const { data } = await db.from("extraction_candidates").select("family_id, document_id").eq("status", "pending").eq("needs_review", false).limit(2000);
  const byFamily = new Map<string, Set<string>>();
  for (const r of data ?? []) byFamily.set(r.family_id, (byFamily.get(r.family_id) ?? new Set()).add(r.document_id));
  let added = 0;
  for (const [familyId, docs] of byFamily) added += (await autoApply(db, familyId, [...docs])).added;
  return { families: byFamily.size, added };
}
