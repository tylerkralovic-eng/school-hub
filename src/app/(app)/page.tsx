import Link from "next/link";
import { Mark } from "@/components/behavior/Mark";
import { QuickCheckIn } from "@/components/behavior/QuickCheckIn";
import { EnablePush } from "@/components/EnablePush";
import { Icon } from "@/components/Icon";
import { QuickQuestion } from "@/components/QuickQuestion";
import { SyncOnOpen } from "@/components/SyncOnOpen";
import { TodoRow } from "@/components/TodoRow";
import { EmptyState, KindIcon, buttonClass } from "@/components/ui";
import { choiceFor, schoolWeek, weekday } from "@/lib/behavior";
import { loadBehavior, shapeOf } from "@/lib/server/behavior";
import { homeKids, quickKids } from "@/lib/server/checkin";
import { HomeCheck } from "@/components/behavior/HomeCheck";
import { requireFamily } from "@/lib/server/context";
import { getChildFilter } from "@/lib/server/filters";
import { nextGap } from "@/lib/server/gaps";
import { ITEM_SELECT, childOrFilter, type ItemView } from "@/lib/server/items";
import { MEETING_SERIES } from "@/lib/server/meeting";
import { isTaskNow, isTaskVisible, taskOrder } from "@/lib/tasks";
import { addDays, fmt, fmtTime, todayIn, utcToZoned, zonedToUtc } from "@/lib/time";

export const metadata = { title: "Today · Involved" };
export const maxDuration = 300;

const time12 = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};

/** Today: what needs you first, the to-do list, then today and the coming week. */
export default async function HomePage() {
  const ctx = await requireFamily();
  const childId = await getChildFilter(ctx);
  const tz = ctx.family.timezone;
  const now = new Date();
  const today = todayIn(tz, now);
  const startToday = zonedToUtc(today, null, tz);
  const startTomorrow = zonedToUtc(addDays(today, 1), null, tz);
  const in7 = zonedToUtc(addDays(today, 7), null, tz);
  const in8 = zonedToUtc(addDays(today, 8), null, tz);

  const base = () => {
    const q = ctx.supabase.from("items").select(ITEM_SELECT).eq("family_id", ctx.family.id);
    return childId ? q.or(childOrFilter(ctx, childId)) : q;
  };
  const newFamily = Date.now() - new Date(ctx.family.created_at).getTime() < 14 * 86400_000;
  const [tasksRes, eventsRes, docsRes, gap, behavior, checkinRes] = await Promise.all([
    base().eq("kind", "task").is("completed_at", null).order("due_at", { ascending: true, nullsFirst: false }).limit(200),
    base().not("starts_at", "is", null).lt("starts_at", in8).or(`starts_at.gte.${startToday},ends_at.gte.${startToday}`).order("starts_at").limit(60),
    ctx.supabase.from("source_documents").select("id", { count: "exact", head: true }).eq("family_id", ctx.family.id),
    newFamily ? nextGap(ctx) : Promise.resolve(null),
    loadBehavior(ctx, 10),
    ctx.supabase.from("checkin_settings").select("time, enabled").eq("family_id", ctx.family.id).maybeSingle(),
  ]);
  const tasks = (tasksRes.data ?? []) as ItemView[];
  const events = (eventsRes.data ?? []) as ItemView[];

  // The to-do list: everything open that's due within 30 days, or has no date, until it's done.
  // Optional asks (drives, dress-up days) drop off quietly once their date has passed.
  const yesterday = zonedToUtc(addDays(today, -1), null, tz);
  const visible = tasks.filter((t) => isTaskVisible(t, now) && !(t.optional && t.due_at && t.due_at < yesterday)).sort(taskOrder);
  // Needs action: starred, overdue, or due within its heads-up days. Never optional ones.
  const urgent = visible.filter((t) => !t.optional && (isTaskNow(t, now, startToday) || (t.category === "payment" && t.due_at && t.due_at < in7)));
  const todo = visible.filter((t) => !t.optional && !urgent.includes(t));
  const optional = visible.filter((t) => t.optional);
  const alerts = events.filter((e) => e.starts_at! < zonedToUtc(addDays(today, 2), null, tz) && (e.category === "closure" || e.category === "early_dismissal"));
  const meeting = events.find((e) => e.series === MEETING_SERIES && e.starts_at! < zonedToUtc(addDays(today, 2), null, tz) && e.starts_at! >= now.toISOString());
  // Appointments nobody has planned yet (who's going / who has the other kids).
  const upcomingAppts = events.filter((e) => e.category === "appointment" && e.starts_at! >= now.toISOString());
  const { data: planned } = upcomingAppts.length ? await ctx.supabase.from("item_plans").select("item_id").in("item_id", upcomingAppts.map((e) => e.id)) : { data: [] };
  const toPlan = upcomingAppts.filter((e) => !(planned ?? []).some((p) => p.item_id === e.id));
  const todays = events.filter((e) => e.starts_at! < startTomorrow && !alerts.includes(e) && e !== meeting);

  // Coming up: next 7 days, one line each.
  const coming = [
    ...events.filter((e) => e.starts_at! >= startTomorrow && !alerts.includes(e) && e !== meeting).map((e) => ({ id: e.id, at: e.starts_at!, title: e.title, due: false, item: e })),
  ].sort((a, b) => a.at.localeCompare(b.at));

  // Pick-up check-in: on school days after the check-in time, until everyone's logged.
  const kids = quickKids(ctx, behavior.systems, behavior.entries, today).filter((k) => !childId || k.id === childId);
  const checkinTime = (checkinRes.data?.time ?? "15:00").slice(0, 5);
  const schoolDay = weekday(today) % 6 !== 0;
  const showCheckIn = kids.length > 0 && schoolDay && utcToZoned(now, tz).time >= checkinTime && kids.some((k) => !k.current);
  // Evening: was home good too? (after 5 PM, until everyone's answered)
  const home = homeKids(ctx, behavior.systems, behavior.entries, today).filter((k) => !childId || k.id === childId);
  const showHome = !showCheckIn && home.length > 0 && utcToZoned(now, tz).time >= "17:00" && home.some((k) => k.homeOk === null);

  const isEmpty = (docsRes.count ?? 0) === 0 && !tasks.length && !events.length;
  const dateHeader = (d: string) => (d === addDays(today, 1) ? "Tomorrow" : fmt(zonedToUtc(d, "12:00", tz), tz, { weekday: "long", month: "short", day: "numeric" }));
  const comingDays = new Map<string, typeof coming>();
  for (const r of coming.slice(0, 10)) {
    const d = utcToZoned(r.at, tz).date;
    comingDays.set(d, [...(comingDays.get(d) ?? []), r]);
  }
  const needCount = urgent.length + alerts.length + toPlan.length;
  const status = needCount === 0 ? "You're all caught up." : needCount === 1 ? "One thing needs you." : `${needCount} things need you.`;
  const who = (item: Pick<ItemView, "child_id" | "school_id">) => kidsFor(item, ctx).map((k) => k.first_name).join(" & ");
  const meta = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" · ");
  const week = schoolWeek(today);

  return (
    <div className="space-y-6 pb-6">
      <SyncOnOpen />
      <div className="px-1 pt-1">
        <h1 className="text-[28px] font-extrabold leading-[34px] tracking-tight text-ink">Today</h1>
        {!isEmpty && <p className="mt-1 text-[15px] font-semibold text-muted">{status}</p>}
      </div>

      {needCount > 0 && (
        <section aria-labelledby="needs" className="rounded-[16px] bg-forest p-2 text-ivory">
          <h2 id="needs" className="flex items-center gap-2 px-3 pt-2 pb-1 text-[13px] font-bold uppercase tracking-[0.08em] text-lime">
            Needs action · {needCount}
          </h2>
          <ul>
            {alerts.map((a) => (
              <li key={a.id}>
                <Link href={`/items/${a.id}?back=/`} className="flex min-h-14 items-center gap-3 rounded-[12px] px-3 py-2.5 hover:bg-white/5">
                  <Icon name="alert" className="h-5 w-5 shrink-0 text-lime" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[16px] font-bold leading-[22px]">{a.title}</span>
                    <span className="block text-[13px] font-medium leading-[18px] text-sage">{meta(who(a), a.starts_at! < startTomorrow ? "Today" : "Tomorrow", !a.all_day && fmtTime(a.starts_at!, tz))}</span>
                  </span>
                  <Icon name="chevronRight" className="h-4 w-4 shrink-0 text-sage" />
                </Link>
              </li>
            ))}
            {toPlan.map((a) => (
              <li key={a.id}>
                <Link href={`/items/${a.id}#plan`} className="flex min-h-14 items-center gap-3 rounded-[12px] px-3 py-2.5 hover:bg-white/5">
                  <Icon name="calendar" className="h-5 w-5 shrink-0 text-lime" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[16px] font-bold leading-[22px]">{a.title}</span>
                    <span className="block text-[13px] font-medium leading-[18px] text-sage">{meta(who(a), fmt(a.starts_at!, tz, { weekday: "short" }), !a.all_day && fmtTime(a.starts_at!, tz))}</span>
                  </span>
                  <span className="shrink-0 rounded-[12px] bg-lime px-3 py-2 text-[14px] font-bold text-ink">Plan</span>
                </Link>
              </li>
            ))}
            {urgent.slice(0, 6).map((t) => (
              <li key={t.id}>
                <TodoRow t={t} tz={tz} now={now} who={who(t)} onDark />
              </li>
            ))}
            {urgent.length > 6 && (
              <li><Link href="/tasks" className="flex min-h-11 items-center px-3 text-sm font-bold text-lime">{urgent.length - 6} more to-dos</Link></li>
            )}
          </ul>
        </section>
      )}

      {showCheckIn && (
        <section aria-labelledby="checkin" className="rounded-[16px] border border-line bg-surface p-4">
          <h2 id="checkin" className="mb-3 text-[20px] font-bold leading-[26px]">How was school today?</h2>
          <QuickCheckIn kids={kids} day={today} />
        </section>
      )}

      {showHome && (
        <section aria-labelledby="homecheck" className="rounded-[16px] border border-line bg-surface p-4">
          <h2 id="homecheck" className="mb-3 text-[20px] font-bold leading-[26px]">How was home tonight?</h2>
          <HomeCheck kids={home} day={today} />
        </section>
      )}

      {meeting && (
        <Link href="/meeting" className="flex min-h-14 items-center gap-3 rounded-[16px] border border-line bg-surface px-4 py-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] bg-mist text-forest"><Icon name="heart" className="h-[18px] w-[18px]" /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-[16px] font-bold leading-[22px]">Family Five</span>
            <span className="block text-[13px] font-medium leading-[18px] text-muted">{meta(meeting.starts_at! < startTomorrow ? "Tonight" : "Tomorrow", fmtTime(meeting.starts_at!, tz))}</span>
          </span>
          <span className="shrink-0 text-sm font-bold text-forest">Open deck</span>
        </Link>
      )}

      {gap && <QuickQuestion gap={gap} />}

      {!isEmpty && (
        <section aria-labelledby="todo">
          <div className="mb-2 flex items-baseline justify-between px-1">
            <h2 id="todo" className="text-[20px] font-bold leading-[26px]">To-do</h2>
            <Link href="/tasks" className="text-sm font-bold text-forest">{todo.length + optional.length > 0 ? "All to-dos" : "Add a to-do"}</Link>
          </div>
          {todo.length === 0 ? (
            <p className="px-1 text-[15px] font-medium text-muted">{urgent.length ? "Nothing else on the list." : "Nothing on the list. Nice."}</p>
          ) : (
            <ul className="divide-y divide-line rounded-[16px] border border-line bg-surface px-1">
              {todo.slice(0, 8).map((t) => (
                <li key={t.id}><TodoRow t={t} tz={tz} now={now} who={who(t)} /></li>
              ))}
              {todo.length > 8 && (
                <li><Link href="/tasks" className="flex min-h-11 items-center px-3 text-sm font-bold text-forest">{todo.length - 8} more</Link></li>
              )}
            </ul>
          )}
          {optional.length > 0 && (
            <details className="group mt-3">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between rounded-[12px] px-1 [&::-webkit-details-marker]:hidden">
                <span>
                  <span className="block text-[15px] font-bold text-ink">If you want to · {optional.length}</span>
                  <span className="block text-[13px] font-medium text-muted">Drives, dress-up days and other optional asks</span>
                </span>
                <span className="text-sm font-bold text-forest"><span className="group-open:hidden">Show</span><span className="hidden group-open:inline">Hide</span></span>
              </summary>
              <ul className="mt-2 divide-y divide-line rounded-[16px] border border-dashed border-line bg-surface px-1">
                {optional.map((t) => (
                  <li key={t.id}><TodoRow t={t} tz={tz} now={now} who={who(t)} /></li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}

      {isEmpty ? (
        <EmptyState icon="mail" title="Nothing here yet" body="Connect your email and school updates will show up here on their own. You can also snap a calendar or flyer." action={<Link href="/connections" className={buttonClass.primary}>Connect email</Link>} />
      ) : (
        <>
          {todays.length > 0 && (
            <section aria-labelledby="today">
              <h2 id="today" className="mb-2 px-1 text-[20px] font-bold leading-[26px]">On the calendar today</h2>
              <ul className="divide-y divide-line rounded-[16px] border border-line bg-surface">
                {todays.map((e) => (
                  <li key={e.id}>
                    <Row href={`/items/${e.id}?back=/`} item={e} title={e.title} sub={meta(who(e), e.all_day ? "All day" : fmtTime(e.starts_at!, tz))} />
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section aria-labelledby="coming">
            <div className="mb-2 flex items-baseline justify-between px-1">
              <h2 id="coming" className="text-[20px] font-bold leading-[26px]">Coming up</h2>
              <Link href="/calendar" className="text-sm font-bold text-forest">Calendar</Link>
            </div>
            {coming.length === 0 ? (
              <p className="px-1 text-[15px] font-medium text-muted">A quiet week ahead.</p>
            ) : (
              <div className="space-y-4">
                {[...comingDays].map(([d, rows]) => (
                  <div key={d}>
                    <h3 className="mb-1.5 px-1 text-[13px] font-bold leading-[18px] text-muted">{dateHeader(d)}</h3>
                    <ul className="divide-y divide-line rounded-[16px] border border-line bg-surface">
                      {rows.map((r) => (
                        <li key={r.id + (r.due ? "d" : "")}>
                          <Row href={`/items/${r.id}?back=/`} item={r.item} title={r.title} sub={meta(who(r.item), r.item.all_day ? "All day" : fmtTime(r.at, tz), r.item.optional && "Optional")} />
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
                {coming.length > 10 && (
                  <Link href="/calendar" className="flex min-h-11 items-center px-1 text-sm font-bold text-forest">{coming.length - 10} more this week</Link>
                )}
              </div>
            )}
          </section>

          {kids.length > 0 && <EnablePush time={time12(checkinTime)} />}

          {kids.length > 0 && !showCheckIn && (
            <section aria-labelledby="week">
              <div className="mb-2 flex items-baseline justify-between px-1">
                <h2 id="week" className="text-[20px] font-bold leading-[26px]">This week</h2>
                <Link href="/points" className="text-sm font-bold text-forest">Points</Link>
              </div>
              <div className="space-y-2.5 rounded-[16px] border border-line bg-surface px-4 py-3.5">
                {kids.map((k) => {
                  const s = behavior.systems.find((x) => x.child_id === k.id)!;
                  return (
                    <div key={k.id} className="flex items-center gap-3">
                      <span className="w-16 shrink-0 truncate text-[15px] font-bold">{k.name}</span>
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
            </section>
          )}
        </>
      )}
    </div>
  );
}

type Ctx = Awaited<ReturnType<typeof requireFamily>>;

function kidsFor(item: Pick<ItemView, "child_id" | "school_id">, ctx: Ctx) {
  return item.child_id ? ctx.children.filter((c) => c.id === item.child_id) : item.school_id ? ctx.children.filter((c) => c.school_id === item.school_id) : [];
}

/** One line per thing: icon, title, child · time, and a way into the details. */
function Row({ href, item, title, sub }: { href: string; item: Pick<ItemView, "kind">; title: string; sub: string }) {
  return (
    <Link href={href} className="flex min-h-14 items-center gap-3 px-4 py-3">
      <KindIcon kind={item.kind} small />
      <span className="min-w-0 flex-1">
        <span className="block text-[16px] font-bold leading-[22px] text-ink">{title}</span>
        {sub && <span className="block text-[13px] font-medium leading-[18px] text-muted">{sub}</span>}
      </span>
      <Icon name="chevronRight" className="h-4 w-4 shrink-0 text-slate-400" />
    </Link>
  );
}
