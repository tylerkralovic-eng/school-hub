import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { usageCost } from "@/lib/ai-pricing";
import type { Database } from "@/lib/supabase/database.types";

type Db = SupabaseClient<Database>; // service-role client
const DAY = 86400_000;

export interface FamilyRow {
  id: string; name: string; sandbox: boolean; created_at: string;
  parents: number; kids: number; gmail: "none" | "ok" | "error"; push: boolean; apptScan: boolean;
  lastSeen: string | null; docs7: number; failed7: number; items7: number; done7: number; checkins7: number; cost30: number;
}

/**
 * Everything the admin monitor shows, computed from the live tables. Counts
 * and statuses only: no email subjects, item titles or child names.
 */
export async function adminStats(db: Db) {
  const now = Date.now();
  const ago = (d: number) => new Date(now - d * DAY).toISOString();
  const [fams, members, kids, gmail, push, docs, items, cands, checkins, usage, plans, allItems, alerts] = await Promise.all([
    db.from("families").select("id, name, sandbox, created_at").order("created_at", { ascending: false }),
    db.from("family_members").select("family_id, last_seen_at"),
    db.from("children").select("family_id"),
    db.from("gmail_connections").select("family_id, status, scan_appointments"),
    db.from("push_subscriptions").select("family_id"),
    db.from("source_documents").select("family_id, status, channel, error, created_at").gte("created_at", ago(30)).limit(20000),
    db.from("items").select("family_id, kind, created_at, completed_at, priority, optional, category").gte("created_at", ago(30)).limit(50000),
    db.from("extraction_candidates").select("family_id, status, duplicate_of, needs_review, created_at").gte("created_at", ago(30)).limit(50000),
    db.from("behavior_entries").select("family_id, day").gte("day", ago(7).slice(0, 10)).limit(20000),
    db.from("ai_usage").select("family_id, model, input_tokens, output_tokens, cache_write_tokens, cache_read_tokens, created_at").gte("created_at", ago(30)).limit(50000),
    db.from("item_plans").select("family_id").limit(20000),
    db.from("items").select("family_id").limit(100000),
    db.from("ops_alerts").select("*").order("last_seen_at", { ascending: false }).limit(15),
  ]);
  const by = <T extends { family_id: string }>(rows: T[] | null, f: string, pred: (r: T) => boolean = () => true) => (rows ?? []).filter((r) => r.family_id === f && pred(r)).length;
  const in7 = (iso: string | null) => Boolean(iso) && iso! >= ago(7);

  const families: FamilyRow[] = (fams.data ?? []).map((f) => {
    const g = (gmail.data ?? []).filter((c) => c.family_id === f.id);
    const seen = (members.data ?? []).filter((m) => m.family_id === f.id).map((m) => m.last_seen_at).filter(Boolean).sort().pop() ?? null;
    return {
      id: f.id, name: f.name, sandbox: f.sandbox, created_at: f.created_at,
      parents: by(members.data, f.id), kids: by(kids.data, f.id),
      gmail: g.length === 0 ? "none" : g.some((c) => c.status === "error") ? "error" : "ok",
      push: by(push.data, f.id) > 0, apptScan: g.some((c) => c.scan_appointments),
      lastSeen: seen,
      docs7: by(docs.data, f.id, (d) => in7(d.created_at)),
      failed7: by(docs.data, f.id, (d) => d.status === "failed" && in7(d.created_at)),
      items7: by(items.data, f.id, (i) => in7(i.created_at)),
      done7: by(items.data, f.id, (i) => i.kind === "task" && in7(i.completed_at)),
      checkins7: by(checkins.data, f.id),
      cost30: (usage.data ?? []).filter((u) => u.family_id === f.id).reduce((s, u) => s + usageCost(u), 0),
    };
  });
  const beta = families.filter((f) => !f.sandbox);
  const hasItems = new Set((allItems.data ?? []).map((i) => i.family_id));
  const funnel = [
    { label: "Signed up", n: beta.length },
    { label: "Added kids", n: beta.filter((f) => f.kids > 0).length },
    { label: "Connected email", n: beta.filter((f) => f.gmail !== "none").length },
    { label: "Got their first item", n: beta.filter((f) => hasItems.has(f.id)).length },
    { label: "Active this week", n: beta.filter((f) => in7(f.lastSeen)).length },
  ];

  const betaIds = new Set(beta.map((f) => f.id));
  const d7 = (docs.data ?? []).filter((d) => betaIds.has(d.family_id) && in7(d.created_at));
  const c7 = (cands.data ?? []).filter((c) => betaIds.has(c.family_id) && in7(c.created_at));
  const i7 = (items.data ?? []).filter((i) => betaIds.has(i.family_id));
  const u30 = (usage.data ?? []).filter((u) => betaIds.has(u.family_id));
  const u7 = u30.filter((u) => in7(u.created_at));
  const cost30 = u30.reduce((s, u) => s + usageCost(u), 0);
  const costFamilies = new Set(u30.map((u) => u.family_id)).size;
  const errors = new Map<string, number>();
  for (const d of d7) if (d.status === "failed") errors.set((d.error ?? "Unknown").slice(0, 90), (errors.get((d.error ?? "Unknown").slice(0, 90)) ?? 0) + 1);
  const channels = new Map<string, number>();
  for (const d of d7) channels.set(d.channel, (channels.get(d.channel) ?? 0) + 1);

  return {
    families, funnel, alerts: alerts.data ?? [],
    sandboxCount: families.length - beta.length,
    pipeline: {
      docs: d7.length,
      failed: d7.filter((d) => d.status === "failed").length,
      ignored: d7.filter((d) => d.status === "ignored").length,
      added: c7.filter((c) => c.status === "approved" && !c.duplicate_of).length,
      merged: c7.filter((c) => c.status === "approved" && c.duplicate_of).length,
      exceptions: c7.filter((c) => c.status === "pending" && c.needs_review).length,
      skipped: c7.filter((c) => c.status === "rejected").length,
      channels: [...channels].sort((a, b) => b[1] - a[1]),
      errors: [...errors].sort((a, b) => b[1] - a[1]),
    },
    features: {
      todosCreated: i7.filter((i) => i.kind === "task" && in7(i.created_at)).length,
      todosDone: i7.filter((i) => i.kind === "task" && in7(i.completed_at)).length,
      starred: i7.filter((i) => i.priority).length,
      optional: i7.filter((i) => i.optional && in7(i.created_at)).length,
      appointments: i7.filter((i) => i.category === "appointment" && in7(i.created_at)).length,
      plans: (plans.data ?? []).filter((p) => betaIds.has(p.family_id)).length,
      checkins: (checkins.data ?? []).filter((c) => betaIds.has(c.family_id)).length,
      pushFamilies: beta.filter((f) => f.push).length,
      apptScanFamilies: beta.filter((f) => f.apptScan).length,
    },
    ai: {
      cost7: u7.reduce((s, u) => s + usageCost(u), 0),
      cost30,
      calls30: u30.length,
      perFamilyMonth: costFamilies ? cost30 / costFamilies : 0,
      models: [...new Set(u30.map((u) => u.model))],
    },
  };
}
