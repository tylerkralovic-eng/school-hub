/**
 * Auto-add: everything School Hub reads goes straight onto the calendar / to-do
 * list. Only real exceptions stay "pending" for a parent to look at:
 *   - the AI flagged it (low confidence or something it wasn't sure about)
 *   - an event with no date
 * Same thing already saved → linked as another source (no duplicate).
 * Events that are already over → skipped quietly (past-due TASKS are kept: they're urgent).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { findDuplicate, type Comparable } from "@/lib/pipeline/dedupe";
import type { Database } from "@/lib/supabase/database.types";
import { todayIn, zonedToUtc } from "@/lib/time";

type Db = SupabaseClient<Database>;
export interface AutoResult { added: number; merged: number; skipped: number; exceptions: number }

export async function autoApply(db: Db, familyId: string, documentIds: string[]): Promise<AutoResult> {
  const out: AutoResult = { added: 0, merged: 0, skipped: 0, exceptions: 0 };
  if (!documentIds.length) return out;
  const [{ data: family }, { data: cands }, { data: docs }] = await Promise.all([
    db.from("families").select("timezone").eq("id", familyId).single(),
    db.from("extraction_candidates").select("*").eq("family_id", familyId).in("document_id", documentIds).eq("status", "pending").order("created_at").order("position"),
    db.from("source_documents").select("id, submitted_by").in("id", documentIds),
  ]);
  if (!family || !cands?.length) return out;
  const tz = family.timezone;
  const startToday = zonedToUtc(todayIn(tz), null, tz);
  const since = new Date(Date.now() - 120 * 86400_000).toISOString();
  const { data: existingRows } = await db
    .from("items")
    .select("id, kind, category, title, starts_at, ends_at, due_at, child_id, school_id")
    .eq("family_id", familyId)
    .or(`starts_at.gte.${since},ends_at.gte.${since},due_at.gte.${since},and(starts_at.is.null,due_at.is.null)`)
    .limit(3000);
  const existing: (Comparable & { id: string })[] = existingRows ?? [];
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
    if (dup) {
      await db.from("item_sources").upsert({ item_id: dup, document_id: c.document_id, family_id: familyId, evidence: c.evidence });
      await db.from("extraction_candidates").update({ status: "approved", duplicate_of: dup }).eq("id", c.id);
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
        location: c.location,
        amount_cents: c.amount_cents,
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
    existing.push({ id: item.id, kind: c.kind, category: c.category, title: c.title, starts_at: c.starts_at, ends_at: c.ends_at, due_at: c.due_at, child_id: c.child_id, school_id: c.school_id });
    out.added++;
  }

  // Documents with nothing left to look at are done.
  for (const id of documentIds) {
    const { count } = await db.from("extraction_candidates").select("id", { count: "exact", head: true }).eq("document_id", id).eq("status", "pending");
    if (!count) await db.from("source_documents").update({ status: "done" }).eq("id", id).eq("status", "needs_review");
  }
  return out;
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
