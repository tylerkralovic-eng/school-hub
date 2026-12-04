import Link from "next/link";
import { addException, skipException } from "@/app/actions/exceptions";
import { Icon } from "@/components/Icon";
import { ChildAvatar } from "@/components/ui";
import { requireFamily } from "@/lib/server/context";
import { loadExceptions } from "@/lib/server/exceptions";
import { inboxLink } from "@/lib/server/items";
import { fmt, fmtTime } from "@/lib/time";

export const metadata = { title: "Needs a look · School Hub" };
export const maxDuration = 300;

/** The few things School Hub couldn't add on its own. Everything else is already on the calendar. */
export default async function ExceptionsPage() {
  const ctx = await requireFamily();
  const tz = ctx.family.timezone;
  const list = await loadExceptions(ctx);

  return (
    <div className="space-y-4 pb-4">
      <h1 className="px-1 pt-2 text-2xl font-semibold tracking-tight">Needs a look</h1>
      {list.length === 0 ? (
        <div className="rounded-3xl bg-white p-8 text-center">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-700"><Icon name="check" className="h-6 w-6" /></span>
          <p className="mt-3 text-lg font-semibold">All clear</p>
          <p className="mt-1 text-sm text-slate-500">Everything new is on your calendar.</p>
          <Link href="/" className="mt-4 inline-block text-sm font-semibold text-indigo-600">Back to Home</Link>
        </div>
      ) : (
        list.map((c) => {
          const doc = c.source_documents as { id: string; batch_id: string; channel: string; title: string | null; sender: string | null; received_at: string; origin_ref: string | null; origin_account: string | null } | null;
          const when = c.starts_at ?? c.due_at;
          const kid = ctx.children.find((k) => k.id === c.child_id);
          const gmail = inboxLink(doc, ctx.myEmails);
          const noDate = c.kind === "event" && !c.starts_at;
          return (
            <article key={c.id} className="rounded-3xl bg-white p-4 ring-1 ring-slate-200/70">
              <div className="flex items-start gap-3">
                {kid && <ChildAvatar child={kid} size="h-8 w-8 text-xs" />}
                <div className="min-w-0 flex-1">
                  <h2 className="text-[17px] font-semibold leading-snug">{c.title}</h2>
                  <p className="mt-0.5 text-[15px] text-slate-600">
                    {when ? `${fmt(when, tz, { weekday: "short", month: "short", day: "numeric" })}${!c.all_day && c.kind === "event" ? ` · ${fmtTime(when, tz)}` : ""}` : "No date"}
                  </p>
                  {c.review_reason && <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">{c.review_reason}</p>}
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {noDate ? (
                  <Link href={`/review/${doc?.batch_id}`} className="flex-1 rounded-xl bg-indigo-600 px-4 py-2.5 text-center text-[15px] font-semibold text-white">Add a date</Link>
                ) : (
                  <form action={addException} className="flex-1">
                    <input type="hidden" name="id" value={c.id} />
                    <button className="w-full rounded-xl bg-indigo-600 px-4 py-2.5 text-[15px] font-semibold text-white">Add it</button>
                  </form>
                )}
                <form action={skipException}>
                  <input type="hidden" name="id" value={c.id} />
                  <button className="rounded-xl border border-slate-200 px-4 py-2.5 text-[15px] font-semibold text-slate-700">Skip</button>
                </form>
                {gmail ? (
                  <a href={gmail} target="_blank" rel="noopener noreferrer" className="rounded-xl border border-slate-200 px-4 py-2.5 text-[15px] font-semibold text-slate-700">Gmail</a>
                ) : doc ? (
                  <Link href={`/documents/${doc.id}`} className="rounded-xl border border-slate-200 px-4 py-2.5 text-[15px] font-semibold text-slate-700">{doc.channel === "gmail" ? "Email" : "Original"}</Link>
                ) : null}
              </div>
            </article>
          );
        })
      )}
    </div>
  );
}
