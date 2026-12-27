import Link from "next/link";
import { resetSandbox } from "@/app/actions/data";
import { ConfirmButton } from "@/components/ActionForm";
import { BottomNav, TopNav } from "@/components/AppNav";
import { ChildFilterBar } from "@/components/ChildFilterBar";
import { BrandLogo } from "@/components/BrandLogo";
import { Icon } from "@/components/Icon";
import { redirect } from "next/navigation";
import { features } from "@/lib/env";
import { isSetupPending } from "@/lib/onboarding/setup";
import { requireFamily } from "@/lib/server/context";
import { getChildFilter } from "@/lib/server/filters";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireFamily();
  if (isSetupPending(ctx.family.context) && ctx.me.role === "owner") redirect("/onboarding");
  const selected = await getChildFilter(ctx);
  const { count } = await ctx.supabase
    .from("extraction_candidates")
    .select("id", { count: "exact", head: true })
    .eq("family_id", ctx.family.id)
    .eq("status", "pending");
  const schoolNames = Object.fromEntries(ctx.schools.map((s) => [s.id, s.short_name || s.name]));

  return (
    <>
      {features.aiIsStub() && (
        <div role="note" className="sticky top-0 z-40 truncate bg-amber-400 px-4 py-1.5 text-center text-xs font-semibold text-amber-950">
          TEST MODE · AI extraction is a stub — not reading your documents
        </div>
      )}
      {ctx.family.sandbox && (
        <div role="note" className="sticky top-0 z-40 flex items-center justify-center gap-3 bg-sky-600 px-4 py-1.5 text-xs font-semibold text-white">
          <span className="truncate">TEST FAMILY · separate from your real family</span>
          {ctx.me.role === "owner" && (
            <form action={resetSandbox}>
              <ConfirmButton message="Wipe this test family and its login, so you can sign up again as a brand-new user?" className="rounded-full bg-white/20 px-2.5 py-0.5 font-bold">Reset</ConfirmButton>
            </form>
          )}
        </div>
      )}
      <div className="mx-auto max-w-2xl pb-28 md:pb-12">
        <header className="flex items-center justify-between gap-3 px-5 pt-[max(12px,env(safe-area-inset-top))]">
          <Link href="/" aria-label="Involved — Today" className="flex min-h-11 min-w-0 items-center">
            <BrandLogo />
          </Link>
          <div className="flex items-center gap-1">
            <TopNav />
            <Link href="/add" aria-label="Snap or add school info" className="flex h-11 w-11 items-center justify-center rounded-full text-forest hover:bg-mist">
              <Icon name="camera" className="h-[22px] w-[22px]" />
            </Link>
            <Link href="/review" aria-label={count ? `${count} ${count === 1 ? "thing needs" : "things need"} a look` : "Nothing needs a look"} className="relative flex h-11 w-11 items-center justify-center rounded-full text-forest hover:bg-mist">
              <Icon name="bell" className="h-[22px] w-[22px]" />
              {!!count && <span className="absolute right-0.5 top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-danger px-1 text-[11px] font-bold text-white ring-2 ring-ivory">{count}</span>}
            </Link>
            <Link href="/settings" aria-label="Settings and profile" className="ml-1 flex h-11 w-11 items-center justify-center rounded-full">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-forest text-[14px] font-bold text-ivory">{ctx.me.display_name.slice(0, 1).toUpperCase()}</span>
            </Link>
          </div>
        </header>
        <ChildFilterBar kids={ctx.children} selected={selected} schoolNames={schoolNames} />
        <main className={`px-5 ${ctx.children.length < 2 ? "pt-4" : ""}`}>{children}</main>
      </div>
      <BottomNav />
    </>
  );
}
