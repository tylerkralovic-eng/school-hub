import { NextResponse } from "next/server";
import { getUser } from "@/lib/server/context";
import { setupProgress } from "@/lib/server/setup-scan";

/** How far the first inbox read has got (for the live counter at the end of setup). */
export async function GET() {
  const { supabase, user } = await getUser();
  if (!user) return NextResponse.json({ error: "Sign in" }, { status: 401 });
  const { data: m } = await supabase.from("family_members").select("family_id").eq("user_id", user.id).maybeSingle();
  if (!m) return NextResponse.json({ emails: 0, items: 0, scanning: false, phase: null });
  return NextResponse.json(await setupProgress(m.family_id), { headers: { "cache-control": "no-store" } });
}
