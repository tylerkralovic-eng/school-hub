import { notFound } from "next/navigation";
import { answerHelper } from "@/app/actions/answer";
import { BrandLogo } from "@/components/BrandLogo";
import { buttonClass } from "@/components/ui";
import { joinNames, kidsAtHome, type PlanPeople } from "@/lib/plan";
import { createAdminClient } from "@/lib/supabase/admin";
import { fmt, fmtTime } from "@/lib/time";

export const metadata = { title: "Can you help? · Involved", robots: { index: false } };
export const dynamic = "force-dynamic";

/**
 * Private page for a helper (grandparent, sitter). Shows only what they need:
 * who asked, which kids, when. No medical or school details.
 */
export default async function AnswerPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[0-9a-f]{36}$/.test(token)) notFound();
  const db = createAdminClient();
  const { data: req } = await db.from("helper_requests").select("status, family_id, item_id, created_by, helper:helpers(name)").eq("token", token).maybeSingle();
  if (!req) notFound();
  const [{ data: item }, { data: fam }, { data: kids }, { data: plan }, { data: asker }] = await Promise.all([
    db.from("items").select("starts_at, ends_at, all_day").eq("id", req.item_id).single(),
    db.from("families").select("timezone").eq("id", req.family_id).single(),
    db.from("children").select("id, first_name").eq("family_id", req.family_id).order("created_at"),
    db.from("item_plans").select("going").eq("item_id", req.item_id).maybeSingle(),
    req.created_by ? db.from("family_members").select("display_name").eq("family_id", req.family_id).eq("user_id", req.created_by).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  if (!item?.starts_at || !fam) notFound();
  const tz = fam.timezone;
  const p: PlanPeople = { members: [], children: kids ?? [], helpers: [] };
  const home = kidsAtHome(plan?.going ?? [], p);
  const helperName = (req.helper as { name: string } | null)?.name ?? "there";
  const day = fmt(item.starts_at, tz, { weekday: "long", month: "long", day: "numeric" });
  const time = item.all_day ? "all day" : `${fmtTime(item.starts_at, tz)}${item.ends_at ? ` – ${fmtTime(item.ends_at, tz)}` : ""}`;

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col px-5 py-8">
      <BrandLogo />
      <div className="mt-10 rounded-2xl border border-line bg-surface p-5">
        <p className="text-[15px] font-semibold text-muted">Hi {helperName}!</p>
        <h1 className="mt-1 text-[28px] font-extrabold leading-[34px] text-ink">Can you watch {home.length ? joinNames(home) : "the kids"}?</h1>
        <p className="mt-3 text-[17px] font-bold">{day}</p>
        <p className="text-[15px] font-medium text-muted">{time}</p>
        {asker?.display_name && <p className="mt-3 text-[15px] text-muted">Asked by {asker.display_name}</p>}
      </div>
      {req.status === "pending" ? (
        <form action={answerHelper} className="mt-5 grid grid-cols-2 gap-3">
          <input type="hidden" name="token" value={token} />
          <button name="answer" value="yes" className={buttonClass.primary}>Yes, I can</button>
          <button name="answer" value="no" className={buttonClass.secondary}>Can&apos;t this time</button>
        </form>
      ) : (
        <div className="mt-5 space-y-3">
          <p role="status" className="rounded-2xl bg-mist p-4 text-[16px] font-bold text-forest">{req.status === "yes" ? "Thank you! They've been told you're coming." : "Thanks for letting them know."}</p>
          <form action={answerHelper}>
            <input type="hidden" name="token" value={token} />
            <button name="answer" value={req.status === "yes" ? "no" : "yes"} className="min-h-11 text-sm font-bold text-forest">{req.status === "yes" ? "Actually, I can't" : "Actually, I can"}</button>
          </form>
        </div>
      )}
    </main>
  );
}
