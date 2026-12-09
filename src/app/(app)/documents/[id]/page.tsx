import { notFound } from "next/navigation";
import { deleteDocument } from "@/app/actions/ingest";
import { ConfirmButton } from "@/components/ActionForm";
import { Card, PageTitle, buttonClass } from "@/components/ui";
import { platformName } from "@/lib/platforms";
import { requireFamily } from "@/lib/server/context";
import { inboxLink, itemsOnlyFrom } from "@/lib/server/items";
import { fmt } from "@/lib/time";
import { CHANNEL_LABELS } from "@/lib/types";

export const metadata = { title: "Original · Involved" };

/** Shows the preserved original: image/PDF via a short-lived signed URL, or the message text. */
export default async function DocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requireFamily();
  const { data: doc } = await ctx.supabase.from("source_documents").select("*").eq("id", id).eq("family_id", ctx.family.id).maybeSingle();
  if (!doc) notFound();
  const signed = doc.storage_path ? (await ctx.supabase.storage.from("documents").createSignedUrl(doc.storage_path, 300)).data?.signedUrl : null;
  const tz = ctx.family.timezone;
  const onlyHere = await itemsOnlyFrom(ctx.supabase, ctx.family.id, doc.id);
  const images = (doc.image_paths ?? []).length
    ? ((await ctx.supabase.storage.from("documents").createSignedUrls(doc.image_paths, 300)).data ?? []).flatMap((x, i) => (x.signedUrl ? [{ url: x.signedUrl, pdf: doc.image_paths[i].endsWith(".pdf") }] : []))
    : [];

  return (
    <div className="space-y-5 pb-6">
      <PageTitle title={doc.title || "Original"} subtitle={`${CHANNEL_LABELS[doc.channel]}${doc.platform_key ? ` · ${platformName(doc.platform_key)}` : ""}${doc.sender ? ` · ${doc.sender}` : ""} · received ${fmt(doc.received_at, tz, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })}`} />
      {doc.ai_summary && <p className="px-1 text-sm text-slate-600">{doc.ai_summary}</p>}
      {inboxLink(doc, ctx.myEmails) && <a href={inboxLink(doc, ctx.myEmails)!} target="_blank" rel="noopener noreferrer" className={`${buttonClass.primary} w-full`}>Open in Gmail ({doc.origin_account})</a>}
      {signed && doc.mime_type?.startsWith("image/") && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={signed} alt={doc.title ?? "Original document"} className="w-full rounded-2xl border border-slate-200 bg-white" />
      )}
      {signed && doc.mime_type === "application/pdf" && (
        <a href={signed} target="_blank" rel="noopener noreferrer" className={`${buttonClass.secondary} w-full`}>Open PDF</a>
      )}
      {images.map((im, i) =>
        im.pdf ? (
          <a key={i} href={im.url} target="_blank" rel="noopener noreferrer" className={`${buttonClass.secondary} w-full`}>Open attached PDF</a>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={i} src={im.url} alt={`Image ${i + 1} from this email`} className="w-full rounded-2xl border border-slate-200 bg-white" />
        ),
      )}
      {doc.storage_path && !signed && <p className="text-sm text-rose-700">The original file is no longer available.</p>}
      {doc.text_content && (
        <Card className="p-4">
          <pre className="whitespace-pre-wrap break-words font-sans text-sm leading-relaxed text-slate-800">{doc.text_content}</pre>
        </Card>
      )}
      {!doc.storage_path && !doc.text_content && <p className="text-sm text-slate-500">The original content was removed by your retention setting.</p>}
      <form action={deleteDocument} className="space-y-3">
        <input type="hidden" name="id" value={doc.id} />
        <input type="hidden" name="back" value="/add" />
        {onlyHere.length > 0 && (
          <label className="flex min-h-11 items-center gap-3 rounded-[12px] border border-line bg-surface px-3 text-[15px]">
            <input type="checkbox" name="keepItems" value="1" className="h-5 w-5 accent-[#183d32]" />
            Keep the {onlyHere.length} {onlyHere.length === 1 ? "thing" : "things"} it added
          </label>
        )}
        <ConfirmButton message={onlyHere.length ? `Delete this original and the ${onlyHere.length} ${onlyHere.length === 1 ? "thing" : "things"} it added (unless you ticked Keep)?` : "Delete this original?"} className={`${buttonClass.danger} w-full`}>
          {onlyHere.length ? `Delete original and its ${onlyHere.length} ${onlyHere.length === 1 ? "entry" : "entries"}` : "Delete original"}
        </ConfirmButton>
      </form>
    </div>
  );
}
