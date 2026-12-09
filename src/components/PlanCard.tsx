"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { askHelper, savePlan, saveWorkEmail, sendWorkInvite } from "@/app/actions/plan";
import { Icon } from "@/components/Icon";
import { buttonClass, inputClass } from "@/components/ui";

interface Person { ref: string; name: string; kind: "member" | "child" | "helper"; workEmail?: string | null; phone?: string | null; email?: string | null }
interface Request { helperRef: string; status: "pending" | "yes" | "no" }

/**
 * Appointment plan: who's going, who has the other kids, and the one-tap
 * follow-ups (work-calendar invite, "can you watch the kids?" to a helper).
 */
export function PlanCard({ itemId, people, going: initialGoing, coverage: initialCoverage, requests, canEmail, inviteSentAt, meRef }: {
  itemId: string;
  people: Person[];
  going: string[];
  coverage: string | null;
  requests: Request[];
  canEmail: boolean;
  inviteSentAt: string | null;
  meRef: string;
}) {
  const [going, setGoing] = useState(initialGoing);
  const [coverage, setCoverage] = useState(initialCoverage);
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null);
  const [pending, start] = useTransition();
  const [editingWork, setEditingWork] = useState<string | null>(null);
  const [workEmail, setWorkEmail] = useState("");

  const members = people.filter((p) => p.kind === "member");
  const kids = people.filter((p) => p.kind === "child");
  const helpers = people.filter((p) => p.kind === "helper");
  const kidsHome = kids.filter((k) => !going.includes(k.ref));
  const adultsFree = members.filter((m) => !going.includes(m.ref));

  const save = (g: string[], c: string | null) => {
    setGoing(g);
    setCoverage(c);
    start(async () => {
      const r = await savePlan(itemId, g, c);
      if (r.error) setMsg({ text: r.error, error: true });
    });
  };
  const toggleGoing = (ref: string) => {
    const g = going.includes(ref) ? going.filter((x) => x !== ref) : [...going, ref];
    save(g, coverage && g.includes(coverage) ? null : coverage);
  };

  const invite = (m: Person) =>
    start(async () => {
      const r = await sendWorkInvite(itemId, m.ref.slice(7));
      setMsg(r.error ? { text: r.error, error: true } : { text: `Invite sent to ${r.sentTo}. Accept it to put it on your work calendar.` });
    });

  const ask = (h: Person) =>
    start(async () => {
      setCoverage(h.ref);
      const r = await askHelper(itemId, h.ref.slice(7));
      if (r.error || !r.text) return setMsg({ text: r.error ?? "Couldn't ask.", error: true });
      if (r.phone) {
        // Text it from your own phone: opens Messages with the note filled in.
        window.location.href = `sms:${r.phone}${/iPhone|iPad|Mac/.test(navigator.userAgent) ? "&" : "?"}body=${encodeURIComponent(r.text)}`;
        setMsg({ text: `Opening Messages to ask ${h.name}…${r.emailed ? " (Also emailed.)" : ""}` });
      } else if (r.emailed) setMsg({ text: `Emailed ${h.name}. You'll get a notification when they answer.` });
      else if (navigator.share) {
        await navigator.share({ text: r.text }).catch(() => {});
        setMsg({ text: `Sent to ${h.name}? You'll get a notification when they answer.` });
      } else {
        await navigator.clipboard?.writeText(r.text).catch(() => {});
        setMsg({ text: `Copied the message for ${h.name} — paste it in a text.` });
      }
    });

  const saveWork = (m: Person) =>
    start(async () => {
      const r = await saveWorkEmail(m.ref.slice(7), workEmail);
      if (r.error) return setMsg({ text: r.error, error: true });
      setEditingWork(null);
      setMsg({ text: "Work email saved." });
    });

  const chip = (on: boolean) => `flex min-h-11 items-center gap-2 rounded-full border px-4 text-[15px] font-bold transition-colors ${on ? "border-forest bg-forest text-ivory" : "border-line bg-surface text-ink"}`;
  const requestFor = (ref: string) => requests.find((r) => r.helperRef === ref);
  const involvedAdults = members.filter((m) => going.includes(m.ref) || coverage === m.ref);

  return (
    <section id="plan" aria-labelledby="plan-h" className="scroll-mt-24 space-y-5 rounded-2xl border border-line bg-surface p-4">
      <h2 id="plan-h" className="text-[20px] font-bold leading-[26px]">Plan it</h2>

      <div>
        <p className="mb-2 text-[13px] font-bold text-muted">Who&apos;s going?</p>
        <div className="flex flex-wrap gap-2">
          {[...kids, ...members].map((p) => (
            <button key={p.ref} type="button" aria-pressed={going.includes(p.ref)} onClick={() => toggleGoing(p.ref)} className={chip(going.includes(p.ref))}>
              {going.includes(p.ref) && <Icon name="check" className="h-4 w-4" strokeWidth={2.6} />}
              {p.name}
            </button>
          ))}
        </div>
      </div>

      {going.length > 0 && kidsHome.length > 0 && (
        <div>
          <p className="mb-2 text-[13px] font-bold text-muted">Who has {kidsHome.map((k) => k.name).join(" & ")}?</p>
          <div className="flex flex-wrap gap-2">
            {adultsFree.map((m) => (
              <button key={m.ref} type="button" aria-pressed={coverage === m.ref} onClick={() => save(going, coverage === m.ref ? null : m.ref)} className={chip(coverage === m.ref)}>
                {coverage === m.ref && <Icon name="check" className="h-4 w-4" strokeWidth={2.6} />}
                {m.ref === meRef ? `Me (${m.name})` : m.name}
              </button>
            ))}
            {helpers.map((h) => {
              const r = requestFor(h.ref);
              return (
                <button key={h.ref} type="button" disabled={pending} onClick={() => ask(h)} className={chip(coverage === h.ref)}>
                  {r?.status === "yes" ? <Icon name="check" className="h-4 w-4" strokeWidth={2.6} /> : null}
                  {r ? `${h.name}${r.status === "pending" ? " · asked" : r.status === "yes" ? " · yes" : " · can't"}` : `Ask ${h.name}`}
                </button>
              );
            })}
            <Link href="/settings#helpers" className="flex min-h-11 items-center rounded-full border border-dashed border-slate-300 px-4 text-[15px] font-bold text-forest">
              <Icon name="plus" className="mr-1 h-4 w-4" />Helper
            </Link>
          </div>
        </div>
      )}

      {involvedAdults.length > 0 && (
        <div className="space-y-2 border-t border-line pt-4">
          <p className="text-[13px] font-bold text-muted">Put it on a work calendar</p>
          {involvedAdults.map((m) =>
            editingWork === m.ref || !m.workEmail ? (
              editingWork === m.ref ? (
                <form key={m.ref} onSubmit={(e) => { e.preventDefault(); saveWork(m); }} className="flex gap-2">
                  <label htmlFor={`we-${m.ref}`} className="sr-only">{m.name}&apos;s work email</label>
                  <input id={`we-${m.ref}`} type="email" value={workEmail} onChange={(e) => setWorkEmail(e.target.value)} placeholder={`${m.name}'s work email`} className={inputClass} autoFocus />
                  <button className={buttonClass.primary} disabled={pending}>Save</button>
                </form>
              ) : (
                <button key={m.ref} type="button" onClick={() => { setEditingWork(m.ref); setWorkEmail(""); }} className="flex min-h-11 w-full items-center justify-between rounded-[12px] border border-line px-3 text-left text-[15px] font-bold text-forest">
                  Add {m.name}&apos;s work email <Icon name="chevronRight" className="h-4 w-4" />
                </button>
              )
            ) : (
              <div key={m.ref} className="flex flex-wrap items-center gap-2">
                {canEmail ? (
                  <button type="button" disabled={pending} onClick={() => invite(m)} className={`${buttonClass.secondary} flex-1`}>
                    <Icon name="mail" className="h-4 w-4" /> {inviteSentAt ? "Resend" : "Send"} invite to {m.name}&apos;s work email
                  </button>
                ) : (
                  <a href={`/api/plan/${itemId}?member=${m.ref.slice(7)}`} className={`${buttonClass.secondary} flex-1`}>
                    <Icon name="calendar" className="h-4 w-4" /> Download invite for {m.name}
                  </a>
                )}
                <button type="button" onClick={() => { setEditingWork(m.ref); setWorkEmail(m.workEmail ?? ""); }} className="min-h-11 px-2 text-sm font-bold text-muted">Change</button>
              </div>
            ),
          )}
          {!canEmail && <p className="text-[13px] text-muted">Open the downloaded invite on your work computer to add it.</p>}
        </div>
      )}

      {msg && <p role="status" className={`rounded-[12px] px-3 py-2 text-[15px] font-medium ${msg.error ? "bg-rose-50 text-danger" : "bg-mist text-forest"}`}>{msg.text}</p>}
    </section>
  );
}
