"use server";

import { revalidatePath } from "next/cache";
import { autoApply } from "@/lib/pipeline/auto";
import { audit, requireFamily } from "@/lib/server/context";

/** "Add it": the parent vouches for a flagged item — add it (or link it if it's already saved). */
export async function addException(form: FormData) {
  const ctx = await requireFamily();
  const id = String(form.get("id") ?? "");
  const { data: c } = await ctx.supabase.from("extraction_candidates").select("id, document_id, kind, starts_at").eq("id", id).eq("family_id", ctx.family.id).eq("status", "pending").maybeSingle();
  if (!c || (c.kind === "event" && !c.starts_at)) return;
  await ctx.supabase.from("extraction_candidates").update({ needs_review: false }).eq("id", c.id);
  await autoApply(ctx.supabase, ctx.family.id, [c.document_id]);
  await audit(ctx, "exception.added", c.id);
  revalidatePath("/", "layout");
}

export async function skipException(form: FormData) {
  const ctx = await requireFamily();
  const id = String(form.get("id") ?? "");
  const { data: c } = await ctx.supabase.from("extraction_candidates").update({ status: "rejected" }).eq("id", id).eq("family_id", ctx.family.id).eq("status", "pending").select("document_id").maybeSingle();
  if (c) {
    const { count } = await ctx.supabase.from("extraction_candidates").select("id", { count: "exact", head: true }).eq("document_id", c.document_id).eq("status", "pending");
    if (!count) await ctx.supabase.from("source_documents").update({ status: "done" }).eq("id", c.document_id).eq("status", "needs_review");
  }
  revalidatePath("/", "layout");
}
