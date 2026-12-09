import { describe, expect, it } from "vitest";
import { autoApply } from "@/lib/pipeline/auto";
import { createAdminClient } from "@/lib/supabase/admin";
import { addDays, todayIn, zonedToUtc } from "@/lib/time";
import { newUser } from "./helpers";

describe("auto-add (real database)", () => {
  it("adds clear items, links duplicates, skips past events, flags only exceptions", async () => {
    const db = createAdminClient();
    const { id: userId } = await newUser("auto");
    const { data: fam } = await db.from("families").insert({ name: "Auto", timezone: "America/Chicago", created_by: userId }).select("id").single();
    const familyId = fam!.id;
    const tz = "America/Chicago";
    const today = todayIn(tz);
    const at = (d: number, t: string | null) => zonedToUtc(addDays(today, d), t, tz);
    const { data: existing } = await db.from("items").insert({ family_id: familyId, kind: "event", category: "activity", title: "Pajama Day", starts_at: at(3, null), all_day: true }).select("id").single();
    const { data: doc } = await db.from("source_documents").insert({ family_id: familyId, channel: "gmail", content_hash: `h-${Math.random()}`, status: "needs_review", text_content: "x" }).select("id").single();
    expect(doc).not.toBeNull();
    const base = { family_id: familyId, document_id: doc!.id, category: "general" as const, all_day: false, needs_review: false, review_reason: null, starts_at: null, due_at: null };
    const ins = await db.from("extraction_candidates").insert([
      { ...base, position: 0, kind: "event", title: "Book fair", starts_at: at(5, "08:00") },
      { ...base, position: 1, kind: "event", category: "activity", title: "PJ day", starts_at: at(3, null), all_day: true },
      { ...base, position: 2, kind: "event", title: "Harvest party", starts_at: at(-10, "13:00") },
      { ...base, position: 3, kind: "task", category: "payment", title: "Lunch balance", due_at: at(-2, "23:59") },
      { ...base, position: 4, kind: "event", title: "Spring concert", starts_at: at(20, "18:00"), needs_review: true, review_reason: "The AI wasn't confident about this one" },
      { ...base, position: 5, kind: "event", title: "Science night" },
    ]);
    expect(ins.error).toBeNull();
    const r = await autoApply(db, familyId, [doc!.id]);
    expect(r).toEqual({ added: 2, merged: 1, skipped: 1, exceptions: 2, appointments: [] });
    const { data: items } = await db.from("items").select("title").eq("family_id", familyId);
    expect(items!.map((i) => i.title).sort()).toEqual(["Book fair", "Lunch balance", "Pajama Day"]);
    const { count: srcs } = await db.from("item_sources").select("item_id", { count: "exact", head: true }).eq("item_id", existing!.id);
    expect(srcs).toBe(1);
    const { data: pending } = await db.from("extraction_candidates").select("title, review_reason").eq("document_id", doc!.id).eq("status", "pending").order("position");
    expect(pending).toEqual([{ title: "Spring concert", review_reason: "The AI wasn't confident about this one" }, { title: "Science night", review_reason: "No date found" }]);
  });

  it("a booked slot replaces the vague entries and checks off the sign-up to-do; repeated asks become one to-do", async () => {
    const db = createAdminClient();
    const { id: userId } = await newUser("booked");
    const tz = "America/New_York";
    const { data: fam } = await db.from("families").insert({ name: "Booked", timezone: tz, created_by: userId }).select("id").single();
    const familyId = fam!.id;
    const { data: kid } = await db.from("children").insert({ family_id: familyId, first_name: "Adler", color: "teal" }).select("id").single();
    const today = todayIn(tz);
    const at = (d: number, t: string | null) => zonedToUtc(addDays(today, d), t, tz);
    const { data: vague } = await db.from("items").insert({ family_id: familyId, kind: "event", category: "general", title: "Parent-teacher conferences", child_id: kid!.id, starts_at: at(4, null), ends_at: at(8, null), all_day: true }).select("id").single();
    const { data: signup } = await db.from("items").insert({ family_id: familyId, kind: "task", category: "teacher_request", title: "Sign up for parent-teacher conference", child_id: kid!.id }).select("id").single();
    const { data: gift } = await db.from("items").insert({ family_id: familyId, kind: "task", category: "teacher_request", title: "Optional gift card for Mrs. Parrish's group wreath gift", due_at: at(9, "23:59") }).select("id").single();
    const { data: doc } = await db.from("source_documents").insert({ family_id: familyId, channel: "gmail", content_hash: `h-${Math.random()}`, status: "needs_review", text_content: "x" }).select("id").single();
    const base = { family_id: familyId, document_id: doc!.id, all_day: false, needs_review: false, review_reason: null, starts_at: null, due_at: null, start_at: null, child_id: null, confirmed: false, duplicate_of: null };
    const ins = await db.from("extraction_candidates").insert([
      { ...base, position: 0, kind: "event", category: "appointment", title: "Parent-teacher conference – Adler (by phone)", child_id: kid!.id, starts_at: at(5, "07:15"), confirmed: true, duplicate_of: vague!.id },
      { ...base, position: 1, kind: "task", category: "supplies", title: "Send gift card for Mrs. Parrish group gift", due_at: at(6, "23:59"), start_at: at(3, "23:59") },
    ]);
    expect(ins.error).toBeNull();
    const r = await autoApply(db, familyId, [doc!.id]);
    expect(r.merged).toBe(2);
    const { data: conf } = await db.from("items").select("title, all_day, starts_at, category").eq("id", vague!.id).single();
    expect(conf).toEqual({ title: "Parent-teacher conference – Adler (by phone)", all_day: false, starts_at: expect.any(String), category: "appointment" });
    expect(new Date(conf!.starts_at!).toISOString()).toBe(new Date(at(5, "07:15")).toISOString());
    const { data: task } = await db.from("items").select("completed_at").eq("id", signup!.id).single();
    expect(task!.completed_at).not.toBeNull();
    const { data: g } = await db.from("items").select("due_at, start_at").eq("id", gift!.id).single();
    expect(new Date(g!.due_at!).toISOString()).toBe(new Date(at(6, "23:59")).toISOString());
    expect(g!.start_at).not.toBeNull();
    const { count } = await db.from("items").select("id", { count: "exact", head: true }).eq("family_id", familyId);
    expect(count).toBe(3);
  });
});
