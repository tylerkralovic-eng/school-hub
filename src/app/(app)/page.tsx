import Link from "next/link";
import { Mark } from "@/components/behavior/Mark";
import { QuickCheckIn } from "@/components/behavior/QuickCheckIn";
import { EnablePush } from "@/components/EnablePush";
import { Icon } from "@/components/Icon";
import { QuickQuestion } from "@/components/QuickQuestion";
import { SyncOnOpen } from "@/components/SyncOnOpen";
import { TaskToggle } from "@/components/TaskToggle";
import { EmptyState, buttonClass, colorOf } from "@/components/ui";
import { choiceFor, schoolWeek, weekday } from "@/lib/behavior";
import { loadBehavior, shapeOf } from "@/lib/server/behavior";
import { quickKids } from "@/lib/server/checkin";
import { requireFamily } from "@/lib/server/context";
import { getChildFilter } from "@/lib/server/filters";
import { nextGap } from "@/lib/server/gaps";
import { ITEM_SELECT, childOrFilter, type ItemView } from "@/lib/server/items";
import { MEETING_SERIES } from "@/lib/server/meeting";
import { addDays, dueLabel, fmt, fmtTime, todayIn, utcToZoned, zonedToUtc } from "@/lib/time";

export const metadata = { title: "Home · School Hub" };
export const maxDuration = 300;

const time12 = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};

const Section = ({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) => (
  <section>
    <div className="mb-2 flex items-baseline justify-between px-1">
      <h2 className="text-[13px] font-semibold uppercase tracking-wider text-slate-500">{title}</h2>
      {action}
    </div>
    {children}
  </section>
);

/** Home: what needs you, today, and what's coming. Everything else lives in its tab. */
export default async function HomePage() {
  const ctx = await requireFamily();
  const childId = await getChildFilter(ctx);
  const tz = ctx.family.timezone;
  const now = new Date();
  const today = todayIn(tz, now);
  const startToday = zonedToUtc(today, null, tz);
  const startTomorrow = zonedToUtc(addDays(today, 1), null, tz);
  const in3 = zonedToUtc(addDays(today, 3), null, tz);
  const in7 = zonedToUtc(addDays(today, 7), null, tz);
  const in8 = zonedToUtc(addDays(today, 8), null, tz);

  const base = () => {
    const q = ctx.supabase.from("items").select(ITEM_SELECT).eq("family_id", ctx.family.id);
    return childId ? q.or(childOrFilter(ctx, childId)) : q;
  };
  const newFamily = Date.now() - new Date(ctx.family.created_at).getTime() < 14 * 86400_000;
  const [tasksRes, eventsRes, docsRes, gap, behavior, checkinRes] = await Promise.all([
    base().eq("kind", "task").is("completed_at", null).not("due_at", "is", null).lt("due_at", in8).order("due_at").limit(40),
    base().not("starts_at", "is", null).lt("starts_at", in8).or(`starts_at.gte.${startToday},ends_at.gte.${startToday}`).order("starts_at").limit(60),
    ctx.supabase.from("source_documents").select("id", { count: "exact", head: true }).eq("family_id", ctx.family.id),
    newFamily ? nextGap(ctx) : Promise.resolve(null),
    loadBehavior(ctx, 10),
    ctx.supabase.from("checkin_settings").select("time, enabled").eq("family_id", ctx.family.id).maybeSingle(),
  ]);
  const tasks = (tasksRes.data ?? []) as ItemView[];
  const events = (eventsRes.data ?? []) as ItemView[];

  // Urgent: past due, due in the next 3 days, payments due this week, closures today/tomorrow.
  const urgent = tasks.filter((t) => t.due_at! < in3 || (t.category === "payment" && t.due_at! < in7));
  const alerts = events.filter((e) => e.starts_at! < zonedToUtc(addDays(today, 2), null, tz) && (e.category === "closure" || e.category === "early_dismissal"));
  const meeting = events.find((e) => e.series === MEETING_SERIES && e.starts_at! < zonedToUtc(addDays(today, 2), null, tz) && e.starts_at! >= now.toISOString());
  const todays = events.filter((e) => e.starts_at! < startTomorrow && !alerts.includes(e) && e !== meeting);

  // Coming up: next 7 days, one line each.
  const coming = [
    ...events.filter((e) => e.starts_at! >= startTomorrow && !alerts.includes(e) && e !== meeting).map((e) => ({ id: e.id, at: e.starts_at!, title: e.title, due: false, item: e })),
    ...tasks.filter((t) => !urgent.includes(t) && t.due_at! >= startTomorrow).map((t) => ({ id: t.id, at: t.due_at!, title: t.title, due: true, item: t })),
  ].sort((a, b) => a.at.localeCompare(b.at));

  // Pick-up check-in: on school days after the check-in time, until everyone's logged.
  const kids = quickKids(ctx, behavior.systems, behavior.entries, today).filter((k) => !childId || k.id === childId);
  const checkinTime = (checkinRes.data?.time ?? "15:00").slice(0, 5);
  const schoolDay = weekday(today) % 6 !== 0;
  const showCheckIn = kids.length > 0 && schoolDay && utcToZoned(now, tz).time >= checkinTime && kids.some((k) => !k.current);

  const hour = Number(utcToZoned(now, tz).time.slice(0, 2));
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const isEmpty = (docsRes.count ?? 0) === 0 && !tasks.length && !events.length;
  const dayLabel = (iso: string) => {
    const d = utcToZoned(iso, tz).date;
    return d === addDays(today, 1) ? "Tomorrow" : fmt(iso, tz, { weekday: "short" });
  };
  const week = schoolWeek(today);

  return (
    <div className="space-y-6 pb-6">
      <SyncOnOpen />
      <h1 className="px-1 pt-2 text-[26px] font-semibold tracking-tight">{greeting}, {ctx.me.display_name}</h1>

      {alerts.map((a) => (
        <Link key={a.id} href={`/items/${a.id}?back=/`} className="flex items-center gap-3 rounded-2xl bg-rose-600 px-4 py-3.5 text-white">
          <Icon name="alert" className="h-5 w-5 shrink-0" />
          <span className="flex-1 text-[15px] font-semibold">{a.starts_at! < startTomorrow ? "Today" : "Tomorrow"}: {a.title}</span>
        </Link>
      ))}

      {showCheckIn && (
        <section className="rounded-3xl bg-white p-4 ring-1 ring-slate-200/70">
          <h2 className="mb-3 text-[17px] font-semibold">How was school today?</h2>
          <QuickCheckIn kids={kids} day={today} />
        </section>
      )}

      {meeting && (
        <Link href="/meeting" className="flex items-center gap-3 rounded-2xl bg-emerald-600 px-4 py-3.5 text-white">
          <Icon name="sparkle" className="h-5 w-5 shrink-0" />
          <span className="flex-1 text-[15px] font-semibold">Family meeting {meeting.starts_at! < startTomorrow ? "tonight" : "tomorrow"} {fmtTime(meeting.starts_at!, tz)}</span>
          <Icon name="chevronRight" className="h-5 w-5" />
        </Link>
      )}

      {gap && <QuickQuestion gap={gap} />}

      {isEmpty ? (
        <EmptyState icon="camera" title="Let's fill your hub" body="Connect your email or snap a school calendar." action={<Link href="/connections" className={buttonClass.primary}>Get connected</Link>} />
      ) : (
        <>
          {urgent.length > 0 && (
            <Section title="Needs you">
              <ul className="divide-y divide-slate-100 rounded-3xl bg-white ring-1 ring-slate-200/70">
                {urgent.slice(0, 5).map((t) => {
                  const due = dueLabel(t.due_at!, tz, now);
                  return (
                    <li key={t.id} className="flex items-center gap-3 px-4 py-3">
                      <TaskToggle id={t.id} title={t.title} done={false} />
                      <Link href={`/items/${t.id}?back=/`} className="min-w-0 flex-1 truncate text-[16px] font-medium">{t.title}</Link>
                      <span className={`shrink-0 text-sm font-semibold ${due.tone === "overdue" ? "text-rose-600" : "text-amber-700"}`}>{due.label}</span>
                    </li>
                  );
                })}
                {urgent.length > 5 && (
                  <li><Link href="/tasks" className="block px-4 py-3 text-sm font-semibold text-indigo-600">{urgent.length - 5} more</Link></li>
                )}
              </ul>
            </Section>
          )}

          <Section title="Today">
            {todays.length === 0 ? (
              <p className="px-1 text-[16px] text-slate-500">Nothing on the calendar.</p>
            ) : (
              <ul className="divide-y divide-slate-100 rounded-3xl bg-white ring-1 ring-slate-200/70">
                {todays.map((e) => (
                  <li key={e.id}>
                    <Link href={`/items/${e.id}?back=/`} className="flex items-center gap-3 px-4 py-3">
                      <span className="w-[68px] shrink-0 text-sm font-semibold text-slate-500">{e.all_day ? "All day" : fmtTime(e.starts_at!, tz)}</span>
                      <span className="min-w-0 flex-1 truncate text-[16px] font-medium">{e.title}</span>
                      <KidDot item={e} ctx={ctx} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title="Coming up" action={<Link href="/calendar" className="text-sm font-semibold text-indigo-600">Calendar</Link>}>
            {coming.length === 0 ? (
              <p className="px-1 text-[16px] text-slate-500">A quiet week ahead.</p>
            ) : (
              <ul className="divide-y divide-slate-100 rounded-3xl bg-white ring-1 ring-slate-200/70">
                {coming.slice(0, 8).map((r) => (
                  <li key={r.id + (r.due ? "d" : "")}>
                    <Link href={`/items/${r.id}?back=/`} className="flex items-center gap-3 px-4 py-3">
                      <span className="w-[68px] shrink-0 text-sm font-semibold text-slate-500">{dayLabel(r.at)}</span>
                      <span className="min-w-0 flex-1 truncate text-[16px] font-medium">{r.due ? `Due: ${r.title}` : r.title}</span>
                      <KidDot item={r.item} ctx={ctx} />
                    </Link>
                  </li>
                ))}
                {coming.length > 8 && (
                  <li><Link href="/calendar" className="block px-4 py-3 text-sm font-semibold text-indigo-600">{coming.length - 8} more this week</Link></li>
                )}
              </ul>
            )}
          </Section>

          {kids.length > 0 && <EnablePush time={time12(checkinTime)} />}

          {kids.length > 0 && !showCheckIn && (
            <Section title="This week" action={<Link href="/points" className="text-sm font-semibold text-indigo-600">Points</Link>}>
              <div className="space-y-2 rounded-3xl bg-white px-4 py-3 ring-1 ring-slate-200/70">
                {kids.map((k) => {
                  const s = behavior.systems.find((x) => x.child_id === k.id)!;
                  return (
                    <div key={k.id} className="flex items-center gap-3">
                      <span className="w-16 shrink-0 text-[15px] font-semibold">{k.name}</span>
                      <div className="flex flex-1 justify-between">
                        {week.map((d) => {
                          const e = behavior.entries.find((x) => x.child_id === k.id && x.day === d);
                          const c = e ? choiceFor(s, e) : undefined;
                          return <Mark key={d} shape={shapeOf(s)} fill={c?.color} stroke={c?.stroke} count={shapeOf(s) === "dots" ? e?.count ?? null : undefined} max={s.count_max} size={22} label={`${d}: ${c?.label ?? "not logged"}`} />;
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </Section>
          )}
        </>
      )}
    </div>
  );
}

function KidDot({ item, ctx }: { item: Pick<ItemView, "child_id" | "school_id" | "category">; ctx: Awaited<ReturnType<typeof requireFamily>> }) {
  const kids = item.child_id ? ctx.children.filter((c) => c.id === item.child_id) : item.school_id ? ctx.children.filter((c) => c.school_id === item.school_id) : [];
  if (!kids.length || ctx.children.length < 2) return null;
  return (
    <span className="flex shrink-0 gap-1" aria-label={kids.map((k) => k.first_name).join(", ")}>
      {kids.map((k) => <span key={k.id} className={`h-2.5 w-2.5 rounded-full ${colorOf(k).dot}`} />)}
    </span>
  );
}

