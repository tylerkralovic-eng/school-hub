import { notFound } from "next/navigation";
import { AutoRefresh } from "@/components/AutoRefresh";
import { Card, PageTitle, SectionHeader } from "@/components/ui";
import { adminStats } from "@/lib/server/admin-stats";
import { requireFamily } from "@/lib/server/context";
import { checkHealth, isAdmin } from "@/lib/server/health";
import { createAdminClient } from "@/lib/supabase/admin";
import { receivedLabel } from "@/lib/time";

export const metadata = { title: "Monitor · Involved" };
export const dynamic = "force-dynamic";

const money = (n: number) => (n < 0.01 && n > 0 ? "<$0.01" : `$${n.toFixed(2)}`);
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "–");

/** Admin-only: is the system healthy, and how is the beta going? Counts only, no family content. */
export default async function AdminPage() {
  const ctx = await requireFamily();
  const db = createAdminClient();
  if (!(await isAdmin(db, ctx.userId))) notFound();
  const [health, s] = await Promise.all([checkHealth(db), adminStats(db)]);
  const tz = ctx.family.timezone;
  const beta = s.families.filter((f) => !f.sandbox);
  const AREA: Record<string, string> = { scheduler: "Email sync job", ai: "AI reading", gmail: "Gmail connections", pipeline: "Processing queue" };

  return (
    <div className="space-y-6 pb-8">
      <AutoRefresh seconds={60} />
      <PageTitle title="Monitor" subtitle={`Checked ${receivedLabel(health.checked_at, tz)} · refreshes every minute`} />

      <section aria-labelledby="health" className={`rounded-[16px] p-4 ${health.ok ? "bg-mist" : "bg-[#fbe4e7]"}`}>
        <h2 id="health" className="text-[20px] font-bold">{health.ok ? "All systems working" : `${health.problems.length} problem${health.problems.length === 1 ? "" : "s"}`}</h2>
        <ul className="mt-3 grid grid-cols-2 gap-2">
          {Object.entries(health.areas).map(([k, ok]) => (
            <li key={k} className="flex items-center gap-2 rounded-[12px] bg-surface px-3 py-2 text-sm font-bold">
              <span aria-hidden className={`h-2.5 w-2.5 rounded-full ${ok ? "bg-forest" : "bg-rose-600"}`} />
              {AREA[k]} <span className="sr-only">{ok ? "OK" : "problem"}</span>
            </li>
          ))}
        </ul>
        {health.problems.length > 0 && (
          <ul className="mt-3 space-y-1 text-[15px] font-semibold text-rose-800">
            {health.problems.map((p) => <li key={p.key}>• {p.message}</li>)}
          </ul>
        )}
        <p className="mt-3 text-[13px] font-medium text-muted">Last sync job: {health.lastTick ? receivedLabel(health.lastTick, tz) : "never"} · Problems push to your phone (once, then every 12h while they last).</p>
      </section>

      <section>
        <SectionHeader title="Beta at a glance" />
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat label="Families" value={beta.length} sub={`${s.sandboxCount} sandbox not counted`} />
          <Stat label="Active this week" value={s.funnel[4].n} sub={pct(s.funnel[4].n, beta.length)} />
          <Stat label="Email connected" value={s.funnel[2].n} sub={pct(s.funnel[2].n, beta.length)} />
          <Stat label="Push on" value={s.features.pushFamilies} sub={pct(s.features.pushFamilies, beta.length)} />
        </div>
      </section>

      <section>
        <SectionHeader title="Getting started (funnel)" />
        <Card className="space-y-2.5 p-4">
          {s.funnel.map((f) => (
            <div key={f.label}>
              <div className="flex justify-between text-sm font-bold"><span>{f.label}</span><span>{f.n} · {pct(f.n, s.funnel[0].n)}</span></div>
              <div className="mt-1 h-2 rounded-full bg-mist"><div className="h-2 rounded-full bg-forest" style={{ width: `${s.funnel[0].n ? (f.n / s.funnel[0].n) * 100 : 0}%` }} /></div>
            </div>
          ))}
        </Card>
      </section>

      <section>
        <SectionHeader title="Reading school info · last 7 days" />
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat label="Emails & photos read" value={s.pipeline.docs} />
          <Stat label="Failed" value={s.pipeline.failed} sub={pct(s.pipeline.failed, s.pipeline.docs)} bad={s.pipeline.failed > 0} />
          <Stat label="New items added" value={s.pipeline.added} />
          <Stat label="Duplicates caught" value={s.pipeline.merged} sub={`${pct(s.pipeline.merged, s.pipeline.added + s.pipeline.merged)} of finds`} />
          <Stat label="Left for a parent" value={s.pipeline.exceptions} />
          <Stat label="Skipped (past/other grade)" value={s.pipeline.skipped} />
          <Stat label="Not school-related" value={s.pipeline.ignored} />
          <Stat label="Sources" value={s.pipeline.channels.map(([c, n]) => `${c} ${n}`).join(" · ") || "–"} small />
        </div>
        {s.pipeline.errors.length > 0 && (
          <Card className="mt-2 divide-y divide-line">
            {s.pipeline.errors.map(([e, n]) => (
              <div key={e} className="flex justify-between gap-3 px-4 py-2.5 text-sm"><span className="min-w-0">{e}</span><span className="shrink-0 font-bold text-rose-600">{n}×</span></div>
            ))}
          </Card>
        )}
      </section>

      <section>
        <SectionHeader title="AI cost" />
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat label="Last 7 days" value={money(s.ai.cost7)} />
          <Stat label="Last 30 days" value={money(s.ai.cost30)} sub={`${s.ai.calls30} reads`} />
          <Stat label="Per family / month" value={money(s.ai.perFamilyMonth)} sub="vs $4.08/mo at $49/yr" bad={s.ai.perFamilyMonth > 1.5} />
          <Stat label="Model" value={s.ai.models.join(", ").replace(/claude-/g, "") || "–"} small />
        </div>
        <p className="mt-1 px-1 text-[13px] font-medium text-muted">Tracked from Dec 27 onward. List prices; prompt caching included.</p>
      </section>

      <section>
        <SectionHeader title="What people use · last 7 days" />
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat label="To-dos created" value={s.features.todosCreated} />
          <Stat label="To-dos checked off" value={s.features.todosDone} sub={pct(s.features.todosDone, s.features.todosCreated)} />
          <Stat label="Starred (30d)" value={s.features.starred} />
          <Stat label="Pick-up check-ins" value={s.features.checkins} />
          <Stat label="Appointments found" value={s.features.appointments} />
          <Stat label="Appointment plans" value={s.features.plans} />
          <Stat label="Appointment search on" value={s.features.apptScanFamilies} sub="families" />
          <Stat label="Optional asks spotted" value={s.features.optional} />
        </div>
      </section>

      <section>
        <SectionHeader title="Families" />
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="text-[12px] uppercase tracking-wide text-muted">
              <tr>{["Family", "Joined", "Last seen", "Parents/kids", "Gmail", "Read 7d", "Failed", "Items 7d", "Done 7d", "AI 30d"].map((h) => <th key={h} className="px-3 py-2 font-bold">{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-line">
              {[...s.families].sort((a, b) => (b.lastSeen ?? b.created_at).localeCompare(a.lastSeen ?? a.created_at)).slice(0, 50).map((f) => (
                <tr key={f.id} className={f.sandbox ? "text-muted" : ""}>
                  <td className="px-3 py-2 font-bold">{f.name}{f.sandbox && <span className="ml-1 rounded-full bg-mist px-1.5 text-[11px]">sandbox</span>}</td>
                  <td className="px-3 py-2">{receivedLabel(f.created_at, tz)}</td>
                  <td className="px-3 py-2">{f.lastSeen ? receivedLabel(f.lastSeen, tz) : "–"}</td>
                  <td className="px-3 py-2">{f.parents}/{f.kids}</td>
                  <td className={`px-3 py-2 font-bold ${f.gmail === "error" ? "text-rose-600" : ""}`}>{f.gmail === "ok" ? "OK" : f.gmail === "error" ? "Reconnect" : "–"}</td>
                  <td className="px-3 py-2">{f.docs7}</td>
                  <td className={`px-3 py-2 ${f.failed7 ? "font-bold text-rose-600" : ""}`}>{f.failed7}</td>
                  <td className="px-3 py-2">{f.items7}</td>
                  <td className="px-3 py-2">{f.done7}</td>
                  <td className="px-3 py-2">{money(f.cost30)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </section>

      {s.alerts.length > 0 && (
        <section>
          <SectionHeader title="Alert history" />
          <Card className="divide-y divide-line">
            {s.alerts.map((a) => (
              <div key={a.key} className="px-4 py-2.5 text-sm">
                <span className={`font-bold ${a.resolved_at ? "text-forest" : "text-rose-600"}`}>{a.resolved_at ? "Fixed" : "Open"}</span> · {a.message}
                <span className="block text-[12px] text-muted">Started {receivedLabel(a.first_at, tz)}{a.resolved_at ? ` · fixed ${receivedLabel(a.resolved_at, tz)}` : ""}</span>
              </div>
            ))}
          </Card>
        </section>
      )}
    </div>
  );
}

function Stat({ label, value, sub, bad = false, small = false }: { label: string; value: string | number; sub?: string; bad?: boolean; small?: boolean }) {
  return (
    <div className="rounded-[14px] border border-line bg-surface px-3 py-2.5">
      <div className="text-[12px] font-bold uppercase tracking-wide text-muted">{label}</div>
      <div className={`${small ? "text-[14px]" : "text-[24px]"} font-extrabold leading-tight ${bad ? "text-rose-600" : "text-ink"}`}>{value}</div>
      {sub && <div className="text-[12px] font-medium text-muted">{sub}</div>}
    </div>
  );
}
