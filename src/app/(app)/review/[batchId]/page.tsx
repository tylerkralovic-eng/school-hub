import Link from "next/link";
import { notFound } from "next/navigation";
import { deleteDocument, retryDocument } from "@/app/actions/ingest";
import { ConfirmButton } from "@/components/ActionForm";
import { AutoRefresh } from "@/components/AutoRefresh";
import { Icon } from "@/components/Icon";
import { ReviewForm } from "@/components/ReviewForm";
import { loadReview } from "@/lib/server/review";
import { Card, Notice, PageTitle, buttonClass } from "@/components/ui";
import { SubmitButton } from "@/components/forms";
import { requireFamily } from "@/lib/server/context";
import { fmt } from "@/lib/time";
import { CHANNEL_LABELS } from "@/lib/types";

export const metadata = { title: "Review · Involved" };
export const maxDuration = 300;

export default async function ReviewPage({ params, searchParams }: { params: Promise<{ batchId: string }>; searchParams: Promise<{ saved?: string; merged?: string; skipped?: string; repeat?: string }> }) {
  const { batchId } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(batchId)) notFound();
  const ctx = await requireFamily();
  const tz = ctx.family.timezone;

  const { data: docs } = await ctx.supabase.from("source_documents").select("*").eq("family_id", ctx.family.id).eq("batch_id", batchId).order("created_at");
  if (!docs?.length) notFound();
  const candidates = await loadReview(ctx, docs.map((d) => d.id));
  const { data: links } = await ctx.supabase.from("item_sources").select("item:items(id, title, kind, starts_at, due_at, all_day)").in("document_id", docs.map((d) => d.id));
  const added = [...new Map((links ?? []).flatMap((l) => (l.item ? [[l.item.id, l.item] as const] : []))).values()].sort((a, b) => (a.starts_at ?? a.due_at ?? "z").localeCompare(b.starts_at ?? b.due_at ?? "z"));

  const busy = docs.some((d) => d.status === "processing" || d.status === "pending");
  const whoOptions = [
    ...ctx.children.map((c) => ({ value: c.id, label: c.first_name })),
    ...ctx.schools.map((s) => ({ value: `school:${s.id}`, label: `Everyone at ${s.short_name || s.name}` })),
  ];

  const saved = sp.saved !== undefined;

  return (
    <div className="space-y-5 pb-4">
      {busy && <AutoRefresh seconds={3} />}
      <PageTitle title={busy ? "Reading…" : added.length ? `Added ${added.length} ${added.length === 1 ? "thing" : "things"}` : saved ? "Saved" : "Done"} />

      {saved && (
        <Notice tone="ok" title={`${sp.saved} added${Number(sp.merged) ? `, ${sp.merged} linked to existing items` : ""}`}>
          {Number(sp.skipped) ? `${sp.skipped} skipped. ` : ""}
          <span className="mt-2 flex gap-3">
            <Link href="/calendar" className="font-semibold underline">Open calendar</Link>
            <Link href="/tasks" className="font-semibold underline">Tasks</Link>
            <Link href="/add" className="font-semibold underline">Add more</Link>
          </span>
        </Notice>
      )}
      {sp.repeat && <Notice tone="info">You&apos;ve added this exact file or message before, so it wasn&apos;t processed again.</Notice>}

      <div className="space-y-2">
        {docs.map((d) => (
          <Card key={d.id} className="p-3.5">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
                <Icon name={d.mime_type?.startsWith("image/") ? "image" : d.mime_type === "application/pdf" ? "file" : "text"} className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-semibold">{d.title || CHANNEL_LABELS[d.channel]}</p>
                <p className="text-xs text-slate-500">
                  {CHANNEL_LABELS[d.channel]}{d.sender ? ` · ${d.sender}` : ""} · {fmt(d.received_at, tz, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
                </p>
                {d.status === "processing" || d.status === "pending" ? (
                  <p className="mt-2 flex items-center gap-2 text-sm text-brand-700"><span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-brand-600 border-t-transparent" />Reading…</p>
                ) : d.status === "failed" ? (
                  <div className="mt-2 space-y-2">
                    <p className="text-sm text-rose-700">{d.error}</p>
                    <form action={retryDocument}><input type="hidden" name="id" value={d.id} /><SubmitButton variant="secondary" pendingText="Retrying…" className="!py-1.5 text-sm">Retry</SubmitButton></form>
                  </div>
                ) : (
                  d.ai_summary && <p className="mt-1.5 text-sm text-slate-600">{d.ai_summary}</p>
                )}
                {d.status === "ignored" && <p className="mt-1 text-xs text-slate-500">Doesn&apos;t look school-related — nothing to add.</p>}
              </div>
            </div>
            <div className="mt-2 flex gap-4 pl-[52px] text-sm">
              <Link href={`/documents/${d.id}`} className="font-medium text-brand-600">View original</Link>
              <form action={deleteDocument}>
                <input type="hidden" name="id" value={d.id} />
                <input type="hidden" name="back" value="/add" />
                <ConfirmButton message="Delete this original and the things it added?" className="font-medium text-slate-500">Delete</ConfirmButton>
              </form>
            </div>
          </Card>
        ))}
      </div>

      {added.length > 0 && (
        <Card className="divide-y divide-line">
          {added.map((it) => {
            const when = it.starts_at ?? it.due_at;
            return (
              <Link key={it.id} href={`/items/${it.id}`} className="flex items-center gap-3 px-4 py-3">
                <Icon name="check" className="h-5 w-5 shrink-0 text-emerald-600" />
                <span className="min-w-0 flex-1 truncate text-[15px] font-medium">{it.kind === "task" ? `Due: ${it.title}` : it.title}</span>
                {when && <span className="shrink-0 text-sm text-slate-500">{fmt(when, tz, { month: "short", day: "numeric" })}</span>}
              </Link>
            );
          })}
        </Card>
      )}
      {candidates.length > 0 && <h2 className="px-1 pt-2 text-[17px] font-semibold">These need a look</h2>}

      {candidates.length > 0 ? (
        <ReviewForm batchId={batchId} candidates={candidates} whoOptions={whoOptions} />
      ) : (
        !busy && !saved && !added.length && docs.every((d) => d.status !== "failed") && (
          <Notice tone="info" title="Nothing to review">
            No dates or to-dos were found{docs.some((d) => d.status === "done") ? " (or they've already been reviewed)" : ""}.{" "}
            <Link href="/add" className="font-semibold underline">Add something else</Link>
          </Notice>
        )
      )}
      {saved && candidates.length === 0 && <Link href="/" className={`${buttonClass.secondary} w-full`}>Back to home</Link>}
    </div>
  );
}
