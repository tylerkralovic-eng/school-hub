"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { resetSandbox } from "@/app/actions/data";
import { ConfirmButton } from "@/components/ActionForm";
import { beginSetup, finishSetup, saveFamily, understandFamily, type SetupResult } from "@/app/actions/onboarding";
import { TrackingSetup } from "@/components/behavior/TrackingSetup";
import { BrandMark } from "@/components/BrandLogo";
import { GoogleG } from "@/components/GoogleButton";
import { Icon } from "@/components/Icon";
import { VoicePrompt } from "@/components/onboarding/VoicePrompt";
import { buttonClass, inputClass } from "@/components/ui";
import type { KidDraft, SchoolResearch } from "@/lib/onboarding/types";

type Stage = "email" | "family" | "confirm" | "people" | "points" | "finishing" | "live";
type Person = { name: string; email: string; relation: string | null };

/** School lookups go through a route so they run alongside everything else (server actions queue up). */
async function research(school: string, town: string | null, grade: string | null): Promise<SchoolResearch | null> {
  const res = await fetch("/api/setup/research", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ school, town, grade, tz: tz() }) });
  return res.ok ? res.json() : null;
}
type Lookup = { school: string; status: "pending" | "done"; result?: SchoolResearch; promise: Promise<SchoolResearch | null> };

const key = (s: string) => s.trim().toLowerCase();
const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export function VoiceSetup(props: {
  start: "email" | "family" | "points";
  gmailReady: boolean;
  gmailEmail: string | null;
  gmailNote: string | null;
  kidNames: string[];
  sandbox: boolean;
}) {
  const router = useRouter();
  const [stage, setStage] = useState<Stage>(props.start);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  const [me, setMe] = useState("");
  const [people, setPeople] = useState<Person[]>([]);
  const [appointments, setAppointments] = useState(true);
  const [kids, setKids] = useState<KidDraft[]>([]);
  const [progress, setProgress] = useState<{ emails: number; items: number; scanning: boolean } | null>(null);
  const [kidNames, setKidNames] = useState(props.kidNames);
  const [lookups, setLookups] = useState<Record<string, Lookup>>({});
  const schoolIds = useRef<{ key: string; id: string }[]>([]);
  const [result, setResult] = useState<SetupResult | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  /** Look schools up while the parent keeps going (the answer is usually ready by the end). */
  function lookUp(list: KidDraft[]) {
    setLookups((prev) => {
      const next = { ...prev };
      for (const k of list) {
        if (!k.school || next[key(k.school)]) continue;
        const school = k.school;
        const promise = research(school, k.town, k.grade).catch(() => null);
        next[key(school)] = { school, status: "pending", promise };
        promise.then((r) => setLookups((cur) => (cur[key(school)] ? { ...cur, [key(school)]: { ...cur[key(school)], status: "done", result: r ?? undefined } } : cur)));
      }
      return next;
    });
  }

  async function start(withEmail: boolean) {
    setBusy(true);
    setError(null);
    const r = await beginSetup(tz());
    if (r.error) { setError(r.error); setBusy(false); return; }
    if (withEmail) window.location.href = "/api/gmail/connect?next=onboarding";
    else { setStage("family"); setBusy(false); }
  }

  async function heard(text: string) {
    setSaid(text);
    setBusy(true);
    setError(null);
    const r = await understandFamily(text);
    setBusy(false);
    if (r.error || !r.draft) { setError(r.error ?? "Sorry, I didn't catch that."); return; }
    setMe(r.draft.me ?? "");
    setPeople((cur) => cur.length ? cur : r.draft!.people.map((x) => ({ name: x.name, email: "", relation: x.relation })));
    setKids(r.draft.kids);
    lookUp(r.draft.kids);
    setStage("confirm");
  }

  async function confirmFamily() {
    const clean = kids.map((k) => ({ ...k, first_name: k.first_name.trim(), school: k.school?.trim() || null, grade: k.grade?.trim() || null })).filter((k) => k.first_name);
    if (!me.trim()) { setError("What should we call you?"); return; }
    if (!clean.length) { setError("Add at least one child."); return; }
    setBusy(true);
    setError(null);
    const r = await saveFamily({ me: me.trim(), kids: clean, ...(props.gmailEmail ? { appointments } : {}) });
    setBusy(false);
    if (r.error) { setError(r.error); return; }
    schoolIds.current = r.schools ?? [];
    lookUp(clean); // schools typed in on this screen
    setKidNames(clean.map((k) => k.first_name));
    if (!people.length) setPeople([{ name: "", email: "", relation: null }]);
    setStage("people");
  }

  async function finish() {
    setStage("finishing");
    setError(null);
    const research: (SchoolResearch & { school_id: string })[] = [];
    for (const s of schoolIds.current) {
      const l = lookups[s.key];
      const r = l ? (l.result ?? (await Promise.race([l.promise, new Promise<null>((ok) => setTimeout(() => ok(null), 45_000))]))) : null;
      if (r?.found) research.push({ ...r, school_id: s.id });
    }
    const invitees = people.filter((x) => x.email.trim()).map((x) => ({ name: x.name.trim() || null, email: x.email.trim() }));
    const r = await finishSetup({ research, people: invitees }).catch(() => ({ error: "Something went wrong finishing up. Please try again." }) as { error: string; result?: SetupResult });
    if (r.error || !r.result) { setError(r.error ?? "Please try again."); setStage("points"); return; }
    setResult(r.result);
    setStage("live");
  }

  const step = stage === "points" ? 3 : stage === "people" ? 2 : 1;

  // While the inbox is read (it started when the kids were saved), show it filling up.
  useEffect(() => {
    if (stage !== "live" || !result?.gmail) return;
    let stop = false;
    const tick = async () => {
      const r = await fetch("/api/setup/progress", { cache: "no-store" }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
      if (!stop && r) setProgress(r);
    };
    tick();
    const t = setInterval(tick, 4000);
    return () => { stop = true; clearInterval(t); };
  }, [stage, result?.gmail]);

  async function confirmPeople() {
    const missing = people.find((x) => x.name.trim() && !x.email.trim());
    if (missing) { setError(`Add ${missing.name.trim()}'s email, or remove them.`); return; }
    const bad = people.find((x) => x.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x.email.trim()));
    if (bad) { setError(`${bad.email.trim()} doesn't look like an email address.`); return; }
    setError(null);
    setStage("points");
  }

  const header = (
    <header className="flex items-center gap-3 px-6 pt-[max(env(safe-area-inset-top),16px)]">
      <BrandMark size={30} title="Involved" />
      {props.sandbox && (
        <form action={resetSandbox}>
          <ConfirmButton message="Wipe this test account so you can sign up again as a brand-new user?" className="rounded-full bg-sky-600 px-2.5 py-1 text-xs font-bold text-white">Test · Start over</ConfirmButton>
        </form>
      )}
      {(stage === "family" || stage === "confirm" || stage === "people" || stage === "points") && (
        <div className="flex flex-1 justify-end gap-1.5" aria-label={`Step ${step} of 3`}>
          {[1, 2, 3].map((i) => <span key={i} className={`h-1.5 w-8 rounded-full ${i <= step ? "bg-forest" : "bg-mist"}`} />)}
        </div>
      )}
    </header>
  );

  if (stage === "email")
    return (
      <div className="mx-auto flex min-h-dvh max-w-md flex-col">
        {header}
        <div className="flex flex-1 flex-col px-6 pb-[max(env(safe-area-inset-bottom),24px)] pt-10">
          <h1 className="text-[32px] font-bold leading-tight tracking-tight">Let&apos;s set up your family</h1>
          <p className="mt-3 text-[18px] leading-relaxed text-muted">About a minute. Mostly you just talk.</p>

          <div className="mt-8 rounded-3xl bg-surface p-5 shadow-sm ring-1 ring-line">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-mist text-forest"><Icon name="mail" className="h-6 w-6" /></div>
            <h2 className="mt-4 text-[20px] font-bold">First, your school emails</h2>
            <p className="mt-1.5 text-[16px] leading-relaxed text-muted">Involved reads mail from schools and school apps, and only those, so it can fill in your calendar and to-dos. You approve it with Google, and you can turn it off any time.</p>
            <p className="mt-3 rounded-xl bg-mist/70 px-3 py-2 text-[15px] leading-snug text-forest"><b>On Google&apos;s screen,</b> tick the box that lets Involved read your email. Without it, nothing can come in.</p>
          </div>
          {props.gmailNote && <p role="alert" className="mt-4 rounded-xl bg-amber-50 px-3 py-2 text-[15px] text-amber-900">{props.gmailNote}</p>}
          {error && <p role="alert" className="mt-4 rounded-xl bg-rose-50 px-3 py-2 text-[15px] text-rose-800">{error}</p>}

          <div className="mt-auto space-y-3 pt-8">
            {props.gmailReady && (
              <button type="button" disabled={busy} onClick={() => start(true)} className={`${buttonClass.primary} w-full !py-4 text-[17px]`}>
                {busy ? "One moment…" : <><GoogleG />Approve with Google</>}
              </button>
            )}
            <button type="button" disabled={busy} onClick={() => start(false)} className={`${props.gmailReady ? buttonClass.secondary : buttonClass.primary} w-full !py-3.5 text-base`}>
              {props.gmailReady ? "Skip for now" : "Continue"}
            </button>
            <p className="text-center text-xs text-muted"><Link href="/onboarding/form" className="underline">Prefer a form?</Link></p>
          </div>
        </div>
      </div>
    );

  if (stage === "family")
    return (
      <div className="mx-auto max-w-md">
        {header}
        {props.gmailEmail && <p className="mx-6 mt-4 inline-flex items-center gap-1.5 rounded-full bg-mist px-3 py-1 text-sm font-semibold text-forest"><Icon name="check" className="h-4 w-4" strokeWidth={3} />Email connected · {props.gmailEmail}</p>}
        <VoicePrompt
          question="Tell me about your family."
          hint="Your name, your kids, their grades, and where they go to school. Like: “I'm Sam. Ava's in 2nd grade at Lincoln Elementary, and Leo's in pre-K at Little Oaks. My husband Chris helps too.”"
          onSubmit={heard}
          busy={busy}
          busyText="Listening back…"
          error={error}
          initial={said}
        />
      </div>
    );

  if (stage === "confirm")
    return (
      <div className="mx-auto max-w-md pb-36">
        {header}
        <div className="px-6 pt-6">
          <h1 className="text-[28px] font-bold leading-tight tracking-tight">Here&apos;s what I heard</h1>
          <p className="mt-1 text-[16px] text-muted">Fix anything that&apos;s off.</p>

          <label className="mt-6 block text-sm font-bold text-muted" htmlFor="me">Your name</label>
          <input id="me" value={me} onChange={(e) => setMe(e.target.value)} className={`${inputClass} mt-1`} autoComplete="given-name" />

          <div className="mt-5 space-y-3">
            {kids.map((k, i) => {
              const l = k.school ? lookups[key(k.school)] : undefined;
              const set = (patch: Partial<KidDraft>) => setKids(kids.map((x, j) => (j === i ? { ...x, ...patch } : x)));
              return (
                <section key={i} className="rounded-2xl bg-surface p-4 ring-1 ring-line">
                  <div className="flex items-center gap-2">
                    <input aria-label="Child's first name" value={k.first_name} onChange={(e) => set({ first_name: e.target.value })} className="min-w-0 flex-1 bg-transparent text-[20px] font-bold outline-none" />
                    <button type="button" onClick={() => setKids(kids.filter((_, j) => j !== i))} aria-label={`Remove ${k.first_name}`} className="rounded-full p-2 text-muted hover:bg-mist"><Icon name="x" className="h-4 w-4" /></button>
                  </div>
                  <div className="mt-2 grid grid-cols-[1fr_2fr] gap-2">
                    <input aria-label={`${k.first_name}'s grade`} placeholder="Grade" value={k.grade ?? ""} onChange={(e) => set({ grade: e.target.value })} className={inputClass} />
                    <input aria-label={`${k.first_name}'s school`} placeholder="School" value={k.school ?? ""} onChange={(e) => set({ school: e.target.value })} className={inputClass} />
                  </div>
                  {l && (
                    <p className="mt-2 flex items-center gap-1.5 text-sm text-muted">
                      {l.status === "pending" ? <><span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-mist border-t-forest" aria-hidden="true" />Looking up {l.school}&apos;s calendar…</>
                        : l.result?.found ? <><Icon name="check" className="h-4 w-4 text-forest" strokeWidth={3} />Found {l.result.official_name ?? l.school}{l.result.town ? `, ${l.result.town}` : ""}{l.result.events.length ? ` · ${l.result.events.length} dates` : ""}</>
                        : <>Couldn&apos;t find it online. That&apos;s OK.</>}
                    </p>
                  )}
                </section>
              );
            })}
            <button type="button" onClick={() => setKids([...kids, { first_name: "", grade: null, school: null, town: null }])} className="flex w-full items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-line py-3 text-[15px] font-semibold text-muted">
              <Icon name="plus" className="h-4 w-4" />Add a child
            </button>
          </div>

          {props.gmailEmail && (
            <label className="mt-6 flex items-start gap-3 rounded-2xl bg-surface p-4 ring-1 ring-line">
              <input type="checkbox" checked={appointments} onChange={(e) => setAppointments(e.target.checked)} className="mt-1 h-5 w-5 shrink-0 accent-forest" />
              <span className="text-[16px] leading-snug">
                <b>Add appointments from my email too</b>
                <span className="mt-0.5 block text-sm text-muted">Doctor, dentist, haircuts and other bookings. Only the time and who it&apos;s for are kept, never medical details.</span>
              </span>
            </label>
          )}
          {error && <p role="alert" className="mt-4 rounded-xl bg-rose-50 px-3 py-2 text-[15px] text-rose-800">{error}</p>}
        </div>

        <div className="fixed inset-x-0 bottom-0 border-t border-line bg-ivory/95 px-6 pb-[max(env(safe-area-inset-bottom),12px)] pt-3 backdrop-blur">
          <div className="mx-auto flex max-w-md gap-2">
            <button type="button" disabled={busy} onClick={() => { setError(null); setStage("family"); }} className={buttonClass.secondary}>Redo</button>
            <button type="button" disabled={busy} onClick={confirmFamily} className={`${buttonClass.primary} flex-1 !py-3.5 text-base`}>{busy ? "Saving…" : "Yes, that's us"}</button>
          </div>
        </div>
      </div>
    );

  if (stage === "people")
    return (
      <div className="mx-auto max-w-md pb-36">
        {header}
        <div className="px-6 pt-6">
          <h1 className="text-[28px] font-bold leading-tight tracking-tight">Who else should get updates?</h1>
          <p className="mt-2 text-[16px] leading-relaxed text-muted">The other parent, a grandparent, a sitter. Each person gets their own login and sees the same calendar and to-dos.</p>
          <div className="mt-6 space-y-3">
            {people.map((x, i) => {
              const set = (patch: Partial<Person>) => setPeople(people.map((y, j) => (j === i ? { ...y, ...patch } : y)));
              return (
                <section key={i} className="rounded-2xl bg-surface p-4 ring-1 ring-line">
                  <div className="flex items-center gap-2">
                    <input aria-label={`Person ${i + 1} name`} placeholder="Name" value={x.name} onChange={(e) => set({ name: e.target.value })} autoComplete="off" className="min-w-0 flex-1 bg-transparent text-[19px] font-bold outline-none placeholder:font-normal placeholder:text-muted/60" />
                    {x.relation && <span className="rounded-full bg-mist px-2 py-0.5 text-xs font-semibold text-forest">{x.relation}</span>}
                    <button type="button" onClick={() => setPeople(people.filter((_, j) => j !== i))} aria-label={`Remove ${x.name || "person"}`} className="rounded-full p-2 text-muted hover:bg-mist"><Icon name="x" className="h-4 w-4" /></button>
                  </div>
                  <input aria-label={`${x.name.trim() || `Person ${i + 1}`}'s email`} type="email" inputMode="email" autoComplete="off" placeholder="Email" value={x.email} onChange={(e) => set({ email: e.target.value })} className={`${inputClass} mt-2`} />
                </section>
              );
            })}
            <button type="button" onClick={() => setPeople([...people, { name: "", email: "", relation: null }])} className="flex w-full items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-line py-3 text-[15px] font-semibold text-muted">
              <Icon name="plus" className="h-4 w-4" />Add someone
            </button>
          </div>
          <p className="mt-4 text-sm text-muted">They get an email with a link to join once you finish. Nothing is sent until then.</p>
          {error && <p role="alert" className="mt-4 rounded-xl bg-rose-50 px-3 py-2 text-[15px] text-rose-800">{error}</p>}
        </div>
        <div className="fixed inset-x-0 bottom-0 border-t border-line bg-ivory/95 px-6 pb-[max(env(safe-area-inset-bottom),12px)] pt-3 backdrop-blur">
          <div className="mx-auto flex max-w-md gap-2">
            <button type="button" onClick={() => { setError(null); setPeople([]); setStage("points"); }} className={buttonClass.secondary}>Just me</button>
            <button type="button" onClick={confirmPeople} className={`${buttonClass.primary} flex-1 !py-3.5 text-base`}>{people.some((x) => x.email.trim()) ? "Invite them" : "Continue"}</button>
          </div>
        </div>
      </div>
    );

  if (stage === "points")
    return (
      <div className="mx-auto max-w-md">
        {header}
        {error && <p role="alert" className="mx-6 mt-4 rounded-xl bg-rose-50 px-3 py-2 text-[15px] text-rose-800">{error}</p>}
        <div className="pb-6">
          <TrackingSetup kidNames={kidNames} eyebrow="Last one" onSaved={finish} onSkip={finish} />
        </div>
      </div>
    );

  if (stage === "finishing") {
    const pending = Object.values(lookups).filter((l) => l.status === "pending");
    return (
      <div className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-6 text-center">
        <span className="h-12 w-12 animate-spin rounded-full border-4 border-mist border-t-forest" aria-hidden="true" />
        <h1 className="mt-6 text-[26px] font-bold tracking-tight">Setting everything up…</h1>
        <ul className="mt-4 space-y-1.5 text-[16px] text-muted">
          {pending.map((l) => <li key={l.school}>Adding {l.school}&apos;s calendar</li>)}
          {props.gmailEmail && <li>Finding your school emails</li>}
        </ul>
      </div>
    );
  }

  // live
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col px-6 pb-[max(env(safe-area-inset-bottom),24px)] pt-16">
      <div className="relative flex h-20 w-20 items-center justify-center rounded-full bg-forest text-lime shadow-xl">
        <span className="absolute inset-0 animate-ping rounded-full bg-lime/30" aria-hidden="true" />
        <Icon name="check" className="h-10 w-10" strokeWidth={3} />
      </div>
      <h1 className="mt-6 text-[34px] font-bold tracking-tight">You&apos;re live!</h1>
      <ul className="mt-5 space-y-3 text-[17px] leading-snug">
        {result?.gmail ? (
          <li className="flex gap-3">
            <Icon name="mail" className="mt-0.5 h-5 w-5 shrink-0 text-forest" />
            <span>
              Reading <b>{result.gmail}</b>.{" "}
              {progress ? <>{progress.emails} school {progress.emails === 1 ? "email" : "emails"} read{progress.items ? `, ${progress.items} things added` : ""}.</> : null}
              {progress?.scanning !== false && <span className="mt-1 flex items-center gap-2 text-[15px] text-muted"><span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-mist border-t-forest" aria-hidden="true" />Still going. Open the app any time; it keeps filling in.</span>}
            </span>
          </li>
        ) : (
          <li className="flex gap-3"><Icon name="mail" className="mt-0.5 h-5 w-5 shrink-0 text-muted" /><span>Connect your email any time in Family → Email, or snap a flyer with the camera.</span></li>
        )}
        {!!result?.added && <li className="flex gap-3"><Icon name="calendar" className="mt-0.5 h-5 w-5 shrink-0 text-forest" /><span>{result.added} school dates are already on your calendar.</span></li>}
        {result?.invites.map((inv) => (
          <li key={inv.email} className="flex gap-3">
            <Icon name="family" className="mt-0.5 h-5 w-5 shrink-0 text-forest" />
            <span className="min-w-0 flex-1">
              {inv.sent ? <>Invite emailed to <b>{inv.name ?? inv.email}</b>.</> : <>Send <b>{inv.name ?? inv.email}</b> their link:</>}
              <button type="button" onClick={async () => {
                if (navigator.share) { try { await navigator.share({ title: "Join our Involved", url: inv.link }); return; } catch {} }
                await navigator.clipboard?.writeText(inv.link); setCopied(inv.email);
              }} className="ml-2 text-[15px] font-semibold text-forest underline">{copied === inv.email ? "Copied" : "Share link"}</button>
              <input readOnly value={inv.link} aria-label={`Invitation link for ${inv.name ?? inv.email}`} onFocus={(e) => e.currentTarget.select()} className="mt-1 block w-full rounded-lg bg-mist/60 px-2 py-1 text-xs text-muted" />
            </span>
          </li>
        ))}
      </ul>
      <button type="button" onClick={() => router.push("/?welcome=1")} className={`${buttonClass.primary} mt-auto w-full !py-4 text-[17px]`}>Open Involved</button>
    </div>
  );
}
