import { NextResponse } from "next/server";
import { checkHealth } from "@/lib/server/health";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/**
 * Public status check for outside monitors: up/down per area, nothing else
 * (no counts, names or messages). 503 when something is wrong.
 */
export async function GET() {
  try {
    const h = await checkHealth(createAdminClient());
    return NextResponse.json({ ok: h.ok, areas: h.areas, checked_at: h.checked_at }, { status: h.ok ? 200 : 503, headers: { "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ ok: false, areas: { database: false } }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
