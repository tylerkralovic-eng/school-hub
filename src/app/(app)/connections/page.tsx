import Link from "next/link";
import { addSenderRule, createIngestToken, deleteSenderRule, disconnectGmail, getConnectStatus, setAppointmentScan, removePlatform, revokeIngestToken, savePlatform, syncGmailNow, unlinkPhone } from "@/app/actions/connections";
import { createCalendarFeed, deleteCalendarFeed, resetCalendarFeed, rotateCalendarToken } from "@/app/actions/family";
import { CalendarButtons } from "@/components/CalendarButtons";
import { describeFeed } from "@/lib/calendar/feeds";
import { ActionForm, ConfirmButton } from "@/components/ActionForm";
import { ConnectSteps } from "@/components/ConnectSteps";
import { Icon } from "@/components/Icon";
import { SubmitButton } from "@/components/forms";
import { Card, ChildChip, Notice, PageTitle, SectionHeader, inputClass } from "@/components/ui";
import { env, features } from "@/lib/env";
import { PLATFORMS } from "@/lib/platforms";
import { requireFamily } from "@/lib/server/context";
import { platformCoverage } from "@/lib/server/coverage";
import { receivedLabel } from "@/lib/time";

export const metadata = { title: "Connect · Involved" };
export const maxDuration = 300;

const GMAIL_MSG: Record<string, { tone: "ok" | "warn" | "error"; text: string }> = {
  connected: { tone: "ok", text: "Gmail is connected. New school emails will show up for review on their own." },
  denied: { tone: "warn", text: "Gmail access wasn't granted. You can try again any time." },
  state_mismatch: { tone: "error", text: "The Google sign-in couldn't be verified. Please try again." },
  scope_missing: { tone: "warn", text: "Please allow Involved to read email when Google asks — otherwise school emails can't be found." },
  not_configured: { tone: "warn", text: "Gmail isn't switched on for this Involved yet." },
  error: { tone: "error", text: "Couldn't connect Gmail. Please try again." },
};

const CH_LABEL: Record<string, string> = { email: "Email", sms: "Text", push: "Push", app: "In app only" };

export default async function ConnectionsPage({ searchParams }: { searchParams: Promise<{ gmail?: string }> }) {
  const sp = await searchParams;
  const ctx = await requireFamily();
  const tz = ctx.family.timezone;
  const [status, gmail, rules, phones, tokens, platforms, lastByPlatform, feeds] = await Promise.all([
    getConnectStatus(),
    ctx.supabase.from("gmail_connections").select("*").eq("family_id", ctx.family.id),
    ctx.supabase.from("sender_rules").select("*").eq("family_id", ctx.family.id).order("created_at"),
    ctx.supabase.from("member_phones").select("*").eq("family_id", ctx.family.id).not("verified_at", "is", null),
    ctx.supabase.from("ingest_tokens").select("*").eq("user_id", ctx.userId),
    ctx.supabase.from("family_platforms").select("*").eq("family_id", ctx.family.id),
    ctx.supabase.from("source_documents").select("platform_key, received_at").eq("family_id", ctx.family.id).not("platform_key", "is", null).order("received_at", { ascending: false }).limit(200),
    ctx.supabase.from("calendar_feeds").select("*").eq("family_id", ctx.family.id).order("created_at"),
  ]);
  const conns = gmail.data ?? [];
  const anyGmail = conns.some((c) => c.status === "connected");
  const anyPhone = (phones.data ?? []).length > 0;
  const used = PLATFORMS.filter((p) => platforms.data?.some((x) => x.platform_key === p.key));
  const unused = PLATFORMS.filter((p) => !used.includes(p));
  const whoOpts = [...ctx.children.map((c) => ({ value: c.id, label: c.first_name })), ...ctx.schools.map((s) => ({ value: `school:${s.id}`, label: s.short_name || s.name }))];
  const memberName = (id: string) => ctx.members.find((m) => m.user_id === id)?.display_name ?? "Parent";
  const unavailable = [!features.sms() && "texting Involved", !features.gmail() && "reading Gmail", !features.ai() && "reading documents with AI"].filter(Boolean) as string[];

  return (
    <div className="space-y-7 pb-6">
      <PageTitle title="Connect" subtitle="A few taps and school info starts flowing in on its own." />
      {sp.gmail && GMAIL_MSG[sp.gmail] && <Notice tone={GMAIL_MSG[sp.gmail].tone}>{GMAIL_MSG[sp.gmail].text}</Notice>}

      <ConnectSteps initial={status} />

      <Link href="/add" className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4">
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-50 text-brand-600"><Icon name="camera" className="h-5 w-5" /></span>
        <span className="flex-1">
          <span className="block text-[16px] font-semibold">Snap, upload or say it</span>
          <span className="text-sm text-slate-500">Paper calendars, flyers, screenshots from any app.</span>
        </span>
        <Icon name="chevronRight" className="h-5 w-5 text-slate-400" />
      </Link>

      {used.length > 0 && (
        <section>
          <SectionHeader title="Your school apps" />
          <Card className="divide-y divide-line">
            {used.map((p) => {
              const fp = platforms.data!.find((x) => x.platform_key === p.key)!;
              const cov = platformCoverage({ channels: fp.notification_channels, gmailConnected: anyGmail, hasSenderRule: (rules.data ?? []).some((r) => r.platform_key === p.key), smsReady: features.sms(), phoneLinked: anyPhone });
              const tip = cov.level === "auto" ? "Arrives automatically by email" : fp.notification_channels.includes("email") && features.gmail() ? "Connect Gmail above to get these automatically" : fp.notification_channels.includes("sms") && features.sms() ? "Forward its texts to Involved" : "Screenshot important posts and share them";
              return (
                <div key={p.key} className="flex items-center gap-3 px-4 py-3">
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${cov.level === "auto" ? "bg-emerald-500" : "bg-amber-400"}`} />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{p.name} <span className="font-normal text-slate-500">{fp.child_ids.map((id) => ctx.children.find((c) => c.id === id)?.first_name).filter(Boolean).join(", ")}</span></p>
                    <p className="text-sm text-slate-500">{tip}</p>
                  </div>
                </div>
              );
            })}
          </Card>
          <p className="mt-2 px-1 text-xs text-slate-500">Involved never asks for these apps&apos; passwords and has no direct connection to them — it sees what reaches you by email, text or screenshot.</p>
        </section>
      )}

      {unavailable.length > 0 && <p className="px-1 text-xs text-slate-400">Coming soon to your Involved: {unavailable.join(", ")}.</p>}

      {features.gmail() && conns.length > 0 && (
        <section id="appointments" className="scroll-mt-20">
          <SectionHeader title="Appointments from email" />
          <Card className="space-y-3 p-4 text-sm text-slate-600">
            <p>Also catch doctor, dentist, lesson and other booking emails, not just school ones. Involved only searches for confirmations and reminders, keeps who, when and where, and never stores the email or any medical details.</p>
            {conns.map((c) => {
              const mine = c.user_id === ctx.userId;
              return (
                <div key={c.id} className="flex items-center gap-3 rounded-xl bg-slate-50 px-3 py-2.5">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-slate-800">{c.google_email}</span>
                    <span className="block text-xs">{c.scan_appointments ? "On: looking for appointments" : mine ? "Off" : `Off. ${memberName(c.user_id)} can turn this on`}</span>
                  </span>
                  {mine && (
                    <form action={setAppointmentScan}>
                      <input type="hidden" name="id" value={c.id} />
                      <input type="hidden" name="on" value={c.scan_appointments ? "0" : "1"} />
                      <SubmitButton variant={c.scan_appointments ? "secondary" : "primary"} pendingText={c.scan_appointments ? "Turning off…" : "Looking…"} className="!px-3 !py-1.5 text-sm">{c.scan_appointments ? "Turn off" : "Turn on"}</SubmitButton>
                    </form>
                  )}
                </div>
              );
            })}
          </Card>
        </section>
      )}

      <section id="calendar" className="scroll-mt-20">
        <SectionHeader title="Calendars" />
        <div className="space-y-3">
          <Card className="space-y-3 p-4">
            <div>
              <p className="text-[16px] font-semibold text-ink">Our family calendar</p>
              <p className="text-sm text-muted">Everything: every kid, events, to-dos and appointments.</p>
            </div>
            <CalendarButtons icsUrl={status.icsUrl} name="Family" />
            {ctx.me.role === "owner" && <form action={rotateCalendarToken}><ConfirmButton message="Make a new link for the family calendar? The old one stops working everywhere it was added." className="text-xs font-semibold text-muted">Reset link</ConfirmButton></form>}
          </Card>

          {(feeds.data ?? []).map((f) => {
            const url = `${env.appUrl()}/api/calendar/${f.token}.ics`;
            return (
              <Card key={f.id} className="space-y-3 p-4">
                <div>
                  <p className="text-[16px] font-semibold text-ink">{f.name}</p>
                  <p className="text-sm text-muted">{describeFeed(f, ctx.children)}{f.google_account ? ` · opens in ${f.google_account}` : ""}</p>
                  <p className="text-xs text-muted">{f.last_fetched_at ? `Calendar app last checked ${receivedLabel(f.last_fetched_at, tz)}` : "Not added to a calendar yet"}</p>
                </div>
                <CalendarButtons icsUrl={url} name={f.name} account={f.google_account} share />
                <div className="flex gap-4">
                  <form action={resetCalendarFeed}><input type="hidden" name="id" value={f.id} /><ConfirmButton message={`Make a new link for “${f.name}”? The old one stops working, so it has to be added again.`} className="text-xs font-semibold text-muted">Reset link</ConfirmButton></form>
                  <form action={deleteCalendarFeed}><input type="hidden" name="id" value={f.id} /><ConfirmButton message={`Remove “${f.name}”? Its dates disappear from that calendar within a day.`} className="text-xs font-semibold text-rose-600">Remove</ConfirmButton></form>
                </div>
              </Card>
            );
          })}

          <details className="group rounded-[16px] border border-line bg-surface">
            <summary className="flex cursor-pointer list-none items-center justify-between p-4 text-[16px] font-semibold text-forest">
              <span>+ Add another calendar<span className="block text-sm font-normal text-muted">For work, grandparents, a sitter…</span></span>
            </summary>
            <div className="border-t border-line p-4">
              <ActionForm action={createCalendarFeed} submitLabel="Make this calendar" pendingText="Making it…" resetOnSuccess className="space-y-4">
                <label className="block">
                  <span className="text-sm font-medium text-ink">Name</span>
                  <input name="name" required maxLength={60} placeholder="Work, Grandma & Grandpa…" className={inputClass} />
                </label>
                {ctx.children.length > 1 && (
                  <fieldset>
                    <legend className="text-sm font-medium text-ink">Which kids</legend>
                    <div className="mt-1 flex flex-wrap gap-x-5 gap-y-2">
                      {ctx.children.map((c) => (
                        <label key={c.id} className="flex items-center gap-2 text-[15px]"><input type="checkbox" name="kid" value={c.id} defaultChecked className="h-5 w-5 accent-forest" />{c.first_name}</label>
                      ))}
                    </div>
                  </fieldset>
                )}
                <fieldset className="space-y-2">
                  <legend className="text-sm font-medium text-ink">Show</legend>
                  <label className="flex items-center gap-2 text-[15px]"><input type="checkbox" checked disabled className="h-5 w-5 accent-forest" />School events and days off</label>
                  <label className="flex items-center gap-2 text-[15px]"><input type="checkbox" name="todos" value="1" defaultChecked className="h-5 w-5 accent-forest" />To-do due dates</label>
                  <label className="flex items-center gap-2 text-[15px]"><input type="checkbox" name="appointments" value="1" defaultChecked className="h-5 w-5 accent-forest" />Appointments (doctor, dentist…)</label>
                </fieldset>
                <label className="block">
                  <span className="text-sm font-medium text-ink">Google account to add it to <span className="font-normal text-muted">(optional)</span></span>
                  <input name="google_account" type="email" autoComplete="off" placeholder="you@work.com" className={inputClass} />
                  <span className="mt-1 block text-xs text-muted">If you&apos;re signed in to more than one Google account (like work), the button opens this one. For someone else&apos;s calendar, leave it blank and use Send to someone.</span>
                </label>
                <p className="text-xs text-muted">Nothing is sent to anyone. You get buttons to add it yourself or send it from your phone.</p>
              </ActionForm>
            </div>
          </details>
          <p className="px-1 text-xs text-muted">Each calendar has its own private link: anyone with it can see those dates, so only share it with people you trust. Google Calendar checks for changes a few times a day; iPhone about every hour.</p>
        </div>
      </section>

      <details className="group rounded-2xl border border-slate-200 bg-white">
        <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3.5 text-[15px] font-semibold [&::-webkit-details-marker]:hidden">
          Advanced settings <Icon name="chevronDown" className="h-4 w-4 text-slate-400 transition-transform group-open:rotate-180" />
        </summary>
        <div className="space-y-6 border-t border-slate-100 px-4 py-4 text-sm text-slate-600">
          {/* Gmail details */}
          {features.gmail() && (
            <section className="space-y-2">
              <h3 className="font-semibold text-slate-900">Gmail accounts</h3>
              {conns.length === 0 && <p>None connected.</p>}
              {conns.map((c) => (
                <div key={c.id} className="rounded-xl bg-slate-50 p-3">
                  <p className="font-medium text-slate-800">{c.google_email} <span className="font-normal text-slate-500">· {memberName(c.user_id)}</span></p>
                  <p className="text-xs">{c.last_success_at ? `Last checked ${receivedLabel(c.last_success_at, tz)}` : "Not checked yet"} · {c.messages_seen} school emails read</p>
                  {c.last_error && <p className="text-xs font-medium text-rose-700">{c.last_error}</p>}
                  {c.user_id === ctx.userId && <form action={disconnectGmail} className="mt-1"><input type="hidden" name="id" value={c.id} /><ConfirmButton message="Disconnect Gmail? Involved will stop reading new emails." className="text-xs font-semibold text-rose-600">Disconnect</ConfirmButton></form>}
                </div>
              ))}
              {conns.length > 0 && <form action={syncGmailNow}><SubmitButton variant="secondary" pendingText="Checking…" className="!py-1.5 text-sm"><Icon name="refresh" className="h-4 w-4" />Check email now</SubmitButton></form>}
            </section>
          )}

          <section className="space-y-2">
            <h3 className="font-semibold text-slate-900">School email senders ({rules.data?.length ?? 0})</h3>
            <p className="text-xs">Only email from these addresses or domains is read. Setup adds your schools&apos; domains automatically.</p>
            <ul className="divide-y divide-line">
              {(rules.data ?? []).map((r) => (
                <li key={r.id} className="flex items-center gap-2 py-2">
                  <span className="min-w-0 flex-1 truncate font-medium text-slate-800">{r.pattern}</span>
                  {r.platform_key && <span className="text-xs text-slate-500">{PLATFORMS.find((p) => p.key === r.platform_key)?.name}</span>}
                  {r.child_id && ctx.children.find((c) => c.id === r.child_id) && <ChildChip child={ctx.children.find((c) => c.id === r.child_id)!} />}
                  <form action={deleteSenderRule}><input type="hidden" name="id" value={r.id} /><button aria-label={`Remove ${r.pattern}`} className="p-1 text-slate-400"><Icon name="x" className="h-4 w-4" /></button></form>
                </li>
              ))}
            </ul>
            <ActionForm action={addSenderRule} submitLabel="Add sender" resetOnSuccess className="space-y-2">
              <input name="pattern" required placeholder="teacher@school.org or @district.org" aria-label="Sender email or domain" className={inputClass} />
              <div className="grid grid-cols-2 gap-2">
                <select name="platform" aria-label="Platform" className={`${inputClass} text-sm`}><option value="">App (optional)</option>{PLATFORMS.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}</select>
                <select name="who" aria-label="For" className={`${inputClass} text-sm`}><option value="">For: figure it out</option>{whoOpts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
              </div>
            </ActionForm>
          </section>

          <section className="space-y-2">
            <h3 className="font-semibold text-slate-900">School apps</h3>
            {[...used, ...unused].map((p) => {
              const fp = platforms.data?.find((x) => x.platform_key === p.key);
              const lastSeen = lastByPlatform.data?.find((d) => d.platform_key === p.key)?.received_at;
              return (
                <details key={p.key} className="rounded-xl border border-slate-100 px-3 py-2">
                  <summary className="flex cursor-pointer list-none items-center justify-between [&::-webkit-details-marker]:hidden">
                    <span><b className="text-slate-800">{p.name}</b> <span className="text-xs text-slate-500">{fp ? `· ${fp.notification_channels.map((c) => CH_LABEL[c]).join(", ")}` : "· not used"}</span></span>
                    <Icon name="edit" className="h-3.5 w-3.5 text-slate-400" />
                  </summary>
                  <p className="mt-1 text-xs">{p.purpose}. {p.directIntegrationNote}{lastSeen ? ` Last update ${receivedLabel(lastSeen, tz)}.` : ""}</p>
                  <ActionForm action={savePlatform} className="mt-2 space-y-2">
                    <input type="hidden" name="platform" value={p.key} />
                    <fieldset><legend className="text-xs font-medium">For</legend><div className="mt-1 flex flex-wrap gap-3">{ctx.children.map((c) => <label key={c.id} className="flex items-center gap-1.5"><input type="checkbox" name="child" value={c.id} defaultChecked={fp?.child_ids.includes(c.id)} className="h-4 w-4 accent-brand-600" />{c.first_name}</label>)}</div></fieldset>
                    <fieldset><legend className="text-xs font-medium">It notifies us by</legend><div className="mt-1 flex flex-wrap gap-3">{["email", "sms", "push", "app"].map((ch) => <label key={ch} className="flex items-center gap-1.5"><input type="checkbox" name="channel" value={ch} defaultChecked={fp ? fp.notification_channels.includes(ch) : p.typicalChannels.includes(ch as "email")} className="h-4 w-4 accent-brand-600" />{CH_LABEL[ch]}</label>)}</div></fieldset>
                  </ActionForm>
                  {fp && <form action={removePlatform} className="mt-1"><input type="hidden" name="platform" value={p.key} /><button className="text-xs font-semibold text-slate-500">We don&apos;t use this</button></form>}
                </details>
              );
            })}
          </section>

          {features.sms() && (phones.data ?? []).some((p) => p.user_id === ctx.userId) && (
            <section className="space-y-2">
              <h3 className="font-semibold text-slate-900">Linked phone</h3>
              {(phones.data ?? []).filter((p) => p.user_id === ctx.userId).map((p) => (
                <div key={p.id} className="flex items-center justify-between"><span>{p.phone_e164}</span><form action={unlinkPhone}><input type="hidden" name="id" value={p.id} /><button className="text-xs font-semibold text-rose-600">Unlink</button></form></div>
              ))}
            </section>
          )}

          <section className="space-y-2">
            <h3 className="font-semibold text-slate-900">Share from other apps</h3>
            <p><b>Android:</b> in Chrome, menu → Install app. Involved then appears when you tap Share.</p>
            <p><b>iPhone:</b> use an Apple Shortcut with a personal key (setup guide in the docs). Not yet tested on a real iPhone.</p>
            <ul className="divide-y divide-line">
              {(tokens.data ?? []).map((t) => (
                <li key={t.id} className="flex items-center justify-between py-2">
                  <span>{t.label} <span className="text-xs text-slate-500">· {t.last_used_at ? `used ${receivedLabel(t.last_used_at, tz)}` : "never used"}</span></span>
                  <form action={revokeIngestToken}><input type="hidden" name="id" value={t.id} /><button className="text-xs font-semibold text-rose-600">Revoke</button></form>
                </li>
              ))}
            </ul>
            <ActionForm action={createIngestToken} submitLabel="Create Shortcut key" className="space-y-2">
              <input name="label" placeholder="Name, e.g. Tyler's iPhone" aria-label="Key name" className={inputClass} />
            </ActionForm>
            <p className="text-xs">Shortcut action: POST {env.appUrl()}/api/ingest with header Authorization: Bearer &lt;key&gt; and form field files.</p>
          </section>

          <p className="text-xs text-slate-400">Outlook / Microsoft 365: planned.</p>
        </div>
      </details>
    </div>
  );
}
