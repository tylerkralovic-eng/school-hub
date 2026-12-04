import Link from "next/link";
import { QuickCheckIn } from "@/components/behavior/QuickCheckIn";
import { loadBehavior } from "@/lib/server/behavior";
import { quickKids } from "@/lib/server/checkin";
import { requireFamily } from "@/lib/server/context";

export const metadata = { title: "Check-in · School Hub" };

/** Where the pick-up notification lands: one tap logs everyone. */
export default async function CheckinPage() {
  const ctx = await requireFamily();
  const { systems, entries, today } = await loadBehavior(ctx, 3);
  const kids = quickKids(ctx, systems, entries, today);
  return (
    <div className="space-y-5 pt-4">
      <h1 className="px-1 text-[26px] font-semibold tracking-tight">How was school today?</h1>
      {kids.length ? (
        <div className="rounded-3xl bg-white p-5 ring-1 ring-slate-200/70">
          <QuickCheckIn kids={kids} day={today} big />
        </div>
      ) : (
        <p className="px-1 text-[16px] text-slate-600">Set up points first. <Link href="/points/setup" className="font-semibold text-indigo-600">Set up</Link></p>
      )}
      <Link href="/" className="block text-center text-[15px] font-semibold text-indigo-600">Home</Link>
    </div>
  );
}
