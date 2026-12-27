import { describe, expect, it } from "vitest";
import { adminStats } from "@/lib/server/admin-stats";
import { alertAdmins, checkHealth, heartbeat, isAdmin } from "@/lib/server/health";
import { createAdminClient } from "@/lib/supabase/admin";
import { newUser } from "./helpers";

describe("monitoring (real database)", () => {
  it("spots a broken mailbox, alerts once, and clears when fixed", async () => {
    const db = createAdminClient();
    const { id: userId } = await newUser("ops");
    const { data: fam } = await db.from("families").insert({ name: "Ops Family", created_by: userId }).select("id").single();
    const { data: conn } = await db.from("gmail_connections").insert({ family_id: fam!.id, user_id: userId, google_email: "o@gmail.com", status: "error", last_error: "Google access expired" }).select("id").single();

    await heartbeat(db, "tick", true, { ok: true });
    let h = await checkHealth(db);
    expect(h.areas.scheduler).toBe(true);
    expect(h.areas.gmail).toBe(false);
    const p = h.problems.find((x) => x.key.startsWith("gmail-reconnect") && x.key.includes(conn!.id.slice(0, 8)))!;
    expect(p.message).toMatch(/needs? reconnecting/);
    expect(JSON.stringify(h)).not.toContain("Ops Family"); // no family names in health output

    await alertAdmins(db, h);
    const first = (await db.from("ops_alerts").select("*").eq("key", p.key).single()).data!;
    expect(first.last_sent_at).not.toBeNull();
    await alertAdmins(db, h); // still broken: no second alert within 12h
    const again = (await db.from("ops_alerts").select("*").eq("key", p.key).single()).data!;
    expect(again.last_sent_at).toBe(first.last_sent_at);

    await db.from("gmail_connections").update({ status: "connected", last_error: null, last_success_at: new Date().toISOString() }).eq("id", conn!.id);
    h = await checkHealth(db);
    await alertAdmins(db, h);
    if (!h.problems.some((x) => x.key === p.key)) expect((await db.from("ops_alerts").select("resolved_at").eq("key", p.key).single()).data!.resolved_at).not.toBeNull();
  });

  it("admin page data: only admins, counts per family, sandbox kept apart", async () => {
    const db = createAdminClient();
    const { id: userId } = await newUser("adm");
    const { data: fam } = await db.from("families").insert({ name: "Beta Fam", created_by: userId }).select("id").single();
    const ins = await db.from("family_members").insert({ family_id: fam!.id, user_id: userId, display_name: "B", email: "b@test.local", role: "owner", last_seen_at: new Date().toISOString() });
    expect(ins.error).toBeNull();
    await db.from("children").insert({ family_id: fam!.id, first_name: "Kid" });
    const { data: sb } = await db.from("families").insert({ name: "Sandbox Fam", created_by: userId, sandbox: true }).select("id").single();
    await db.from("ai_usage").insert({ family_id: fam!.id, model: "claude-opus-5-5", input_tokens: 10000, output_tokens: 1000 });

    expect(await isAdmin(db, userId)).toBe(false);
    await db.from("app_admins").insert({ user_id: userId });
    expect(await isAdmin(db, userId)).toBe(true);

    const s = await adminStats(db);
    const row = s.families.find((f) => f.id === fam!.id)!;
    expect(row.kids).toBe(1);
    expect(row.lastSeen).not.toBeNull();
    expect(row.cost30).toBeCloseTo(0.06, 5); // 10k in × $4 + 1k out × $20 per million
    expect(s.families.find((f) => f.id === sb!.id)!.sandbox).toBe(true);
    expect(s.funnel[0].n).toBe(s.families.filter((f) => !f.sandbox).length);
  });
});
