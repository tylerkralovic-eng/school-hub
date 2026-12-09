import { NextResponse, type NextRequest } from "next/server";
import { requireFamily } from "@/lib/server/context";
import { fromAddress } from "@/lib/server/email";
import { buildInvite, joinNames, kidsAtHome, memberRef, whoseAppointment } from "@/lib/plan";

/** Download a calendar invite for a parent (fallback when email sending isn't set up). */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireFamily();
  const memberId = req.nextUrl.searchParams.get("member") ?? ctx.userId;
  const member = ctx.members.find((m) => m.user_id === memberId);
  const { data: item } = await ctx.supabase.from("items").select("id, starts_at, ends_at, child_id").eq("id", id).eq("family_id", ctx.family.id).maybeSingle();
  if (!item?.starts_at || !member) return new NextResponse("Not found", { status: 404 });
  const [{ data: plan }, { data: helpers }] = await Promise.all([
    ctx.supabase.from("item_plans").select("going, coverage").eq("item_id", id).maybeSingle(),
    ctx.supabase.from("helpers").select("id, name").eq("family_id", ctx.family.id),
  ]);
  const p = { members: ctx.members, children: ctx.children, helpers: helpers ?? [] };
  const going = plan?.going ?? [];
  const whose = whoseAppointment(going, p, ctx.children.find((c) => c.id === item.child_id)?.first_name);
  const home = kidsAtHome(going, p);
  const summary = plan?.coverage === memberRef(memberId) ? `Home with ${home.length ? joinNames(home) : "the kids"} (${whose})` : whose.charAt(0).toUpperCase() + whose.slice(1);
  const ics = buildInvite({ uid: `plan-${item.id}-${memberId}@involved`, summary, description: "Added from Involved.", startsAt: item.starts_at, endsAt: item.ends_at, organizerEmail: fromAddress(), organizerName: "Involved", attendeeEmail: member.work_email ?? member.email, attendeeName: member.display_name }).replace("METHOD:REQUEST", "METHOD:PUBLISH");
  return new NextResponse(ics, { headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": `attachment; filename="appointment.ics"`, "Cache-Control": "no-store" } });
}
