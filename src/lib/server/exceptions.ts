import "server-only";
import { autoApply } from "@/lib/pipeline/auto";
import type { FamilyContext } from "@/lib/server/context";

/** Pending items that really need a parent. Anything pending that isn't flagged gets auto-added first. */
export async function loadExceptions(ctx: FamilyContext) {
  const { data: plain } = await ctx.supabase.from("extraction_candidates").select("document_id").eq("family_id", ctx.family.id).eq("status", "pending").eq("needs_review", false).limit(500);
  const docs = [...new Set((plain ?? []).map((p) => p.document_id))];
  if (docs.length) await autoApply(ctx.supabase, ctx.family.id, docs);
  const { data } = await ctx.supabase
    .from("extraction_candidates")
    .select("id, kind, category, title, details, starts_at, due_at, all_day, child_id, school_id, review_reason, document_id, source_documents(id, batch_id, channel, title, sender, received_at, origin_ref, origin_account, storage_path, image_paths)")
    .eq("family_id", ctx.family.id)
    .eq("status", "pending")
    .order("created_at", { ascending: false })
    .limit(100);
  return data ?? [];
}

export async function exceptionCount(ctx: Pick<FamilyContext, "supabase" | "family">) {
  const { count } = await ctx.supabase.from("extraction_candidates").select("id", { count: "exact", head: true }).eq("family_id", ctx.family.id).eq("status", "pending");
  return count ?? 0;
}
