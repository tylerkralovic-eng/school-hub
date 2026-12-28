"use client";
import { useState } from "react";
import { googleAddUrl } from "@/lib/calendar/feeds";
import { buttonClass } from "@/components/ui";

/** Add-to-calendar buttons for one calendar link, plus Share (from your own phone) and Copy. */
export function CalendarButtons({ icsUrl, name, account, share = false }: { icsUrl: string; name: string; account?: string | null; share?: boolean }) {
  const [msg, setMsg] = useState<string | null>(null);
  const google = googleAddUrl(icsUrl, account);
  const webcal = icsUrl.replace(/^https?:/, "webcal:");
  const copy = async (text: string, done: string) => {
    try { await navigator.clipboard.writeText(text); setMsg(done); } catch { setMsg("Couldn't copy. Press and hold the link instead."); }
    setTimeout(() => setMsg(null), 2500);
  };
  return (
    <div className="space-y-2">
      <a href={google} target="_blank" rel="noopener noreferrer" className={`${buttonClass.primary} w-full`}>Add to Google Calendar</a>
      {share && (
          <button
            type="button"
            className={`${buttonClass.secondary} w-full`}
            onClick={async () => {
              const text = `Here's the kids' school calendar from Involved (${name}). Google Calendar: ${google}\niPhone or Outlook: ${webcal}`;
              if (navigator.share) { try { await navigator.share({ title: `${name} calendar`, text }); return; } catch { return; } }
              await copy(text, "Copied. Paste it in a text or email.");
            }}
          >
            Send to someone
          </button>
        )}
      <div className="flex gap-2">
        <a href={webcal} className={`${buttonClass.secondary} flex-1 !min-h-10 !px-2 !py-2 text-[13px] whitespace-nowrap`}>iPhone / Outlook</a>
        <button type="button" className={`${buttonClass.secondary} flex-1 !min-h-10 !px-2 !py-2 text-[13px] whitespace-nowrap`} onClick={() => copy(icsUrl, "Link copied.")}>Copy link</button>
      </div>
      {msg && <p role="status" className="text-xs text-muted">{msg}</p>}
    </div>
  );
}
