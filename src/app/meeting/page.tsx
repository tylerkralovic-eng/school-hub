import Link from "next/link";
import { kidHex } from "@/lib/kid-colors";
import { BrandLandscape, BrandMark } from "@/components/BrandLogo";
import { Star } from "@/components/behavior/Mark";
import { DeckViewer } from "@/components/meeting/DeckViewer";
import { MeetingControls } from "@/components/meeting/MeetingControls";
import { formatPoints } from "@/lib/behavior";
import { DAY_NAMES, nextMeetingDate } from "@/lib/meeting/schedule";
import { VALUES } from "@/lib/meeting/values";
import { requireFamily, type FamilyContext } from "@/lib/server/context";
import { loadDeck, type Deck, type KidWeek } from "@/lib/server/meeting";
import { fmt, fmtTime, todayIn, zonedToUtc } from "@/lib/time";
import { CATEGORY_LABELS } from "@/lib/types";

export const metadata = { title: "Family Five · Involved" };

const hexOf = (c: { color: string }) => kidHex(c);
const time12 = (t: string) => {
  const [h, m] = t.slice(0, 5).split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};

/* ---------- slide building blocks (sized in container units so they scale) ---------- */

function Slide({ children, className = "", label }: { children: React.ReactNode; className?: string; label: string }) {
  return (
    <section aria-label={label} className={`deck-slide @container relative aspect-video w-full overflow-hidden rounded-2xl ring-1 ring-line ${className}`}>
      <div className="absolute inset-0 flex flex-col p-[4.5cqw]">{children}</div>
    </section>
  );
}

function Head({ kicker, title, color = "#183d32" }: { kicker: string; title: string; color?: string }) {
  return (
    <header className="mb-[2.5cqw]">
      <p className="text-[1.6cqw] font-bold uppercase tracking-[0.14em]" style={{ color }}>{kicker}</p>
      <h2 className="mt-[0.4cqw] text-[4.4cqw] font-bold leading-[1.05] tracking-tight text-slate-900">{title}</h2>
    </header>
  );
}

function DayMark({ k, d, small }: { k: KidWeek; d: KidWeek["days"][number]; small?: boolean }) {
  if (small) return <span className="flex h-[4.4cqw] items-center justify-center [&>*]:origin-center [&>*]:scale-[0.55]"><DayMark k={k} d={d} /></span>;
  if (k.shape === "dots") {
    const max = k.countMax ?? 3;
    return (
      <span className="flex h-[8cqw] items-center justify-center gap-[0.7cqw]" role="img" aria-label={`${d.label}`}>
        {Array.from({ length: max }, (_, i) => (
          <span key={i} className="h-[2.4cqw] w-[2.4cqw] rounded-full" style={{ background: d.count != null && i < d.count ? d.color : "#e5ebdd" }} />
        ))}
      </span>
    );
  }
  if (k.shape === "star")
    return (
      <span className={`flex h-[8cqw] items-center justify-center [&_svg]:h-[7.5cqw] [&_svg]:w-[7.5cqw] ${d.color ? "" : "opacity-30"}`}>
        <Star fill={d.color ?? "#f8fafc"} stroke={d.stroke ?? "#94a3b8"} label={d.label} />
      </span>
    );
  return (
    <span className="flex h-[8cqw] items-center justify-center">
      <span role="img" aria-label={d.label} className="h-[6cqw] w-[6cqw] rounded-full" style={{ background: d.color ?? "transparent", border: d.color ? `0.4cqw solid ${d.stroke ?? d.color}` : "0.4cqw dashed #bfc8ba" }} />
    </span>
  );
}

function Bar({ pct, done, color }: { pct: number; done: boolean; color: string }) {
  return (
    <div className="h-[1.3cqw] overflow-hidden rounded-full bg-slate-200/80">
      <div className="h-full rounded-full" style={{ width: `${Math.max(pct, 2)}%`, background: done ? "#2f6b4c" : color }} />
    </div>
  );
}

function whoFor(item: { child_id: string | null; school_id: string | null }, ctx: FamilyContext) {
  const child = ctx.children.find((c) => c.id === item.child_id);
  if (child) return [child];
  if (item.school_id) return ctx.children.filter((c) => c.school_id === item.school_id);
  return [];
}

/* ---------- slides ---------- */

type NextItem = Deck["nextWeek"][number]["items"][number];

/** The three things next week that matter most: no-school days, appointments, things due, then timed events. */
function topThree(deck: Deck) {
  const seen = new Set<string>();
  const flat: (NextItem & { day: string })[] = [];
  for (const d of deck.nextWeek)
    for (const it of d.items) {
      const key = it.id + (it.isDue ? "d" : "");
      if (seen.has(key)) continue; // multi-day events: once, on their first day
      seen.add(key);
      flat.push({ ...it, day: d.day });
    }
  const rank = (it: NextItem) =>
    it.category === "closure" || it.category === "early_dismissal" ? 0 : it.category === "appointment" ? 1 : it.isDue ? 2 : !it.all_day ? 3 : 4;
  const top = [...flat].sort((a, b) => rank(a) - rank(b) || a.day.localeCompare(b.day)).slice(0, 3).sort((a, b) => a.day.localeCompare(b.day));
  return { top, more: flat.length - top.length };
}

function buildSlides(deck: Deck, ctx: FamilyContext, extras: boolean) {
  const tz = ctx.family.timezone;
  const dayName = (d: string, o: Intl.DateTimeFormatOptions) => fmt(zonedToUtc(d, "12:00", tz), tz, o);
  const slides: { title: string; node: React.ReactNode }[] = [];
  const when = dayName(deck.date, { weekday: "long", month: "long", day: "numeric" });
  const kids = deck.kids.slice(0, 4);

  // 1 · Wins — every kid's week on one slide.
  if (kids.length) {
    slides.push({
      title: "Wins",
      node: (
        <Slide label="Wins" className="bg-forest text-ivory ring-brand-700">
          <div className="flex items-center justify-between">
            <p className="text-[1.6cqw] font-bold uppercase tracking-[0.16em] text-lime">1 · Wins of the week</p>
            <span className="flex items-center gap-[0.6cqw]"><BrandMark tone="dark" className="h-[2.8cqw] w-[2.8cqw]" /><span className="text-[1.8cqw] font-bold tracking-tight">Family Five<span className="text-lime">.</span></span></span>
          </div>
          <h2 className="mt-[0.4cqw] text-[4.4cqw] font-bold leading-none tracking-tight">{when}</h2>
          <div className={`mt-[2.4cqw] grid flex-1 gap-[1.4cqw] ${kids.length > 2 ? "grid-rows-4" : "grid-rows-2"}`}>
            {kids.map((k) => {
              const color = hexOf(k.child);
              return (
                <div key={k.child.id} className="flex min-h-0 items-center gap-[2cqw] rounded-[1.8cqw] bg-white px-[2.2cqw] py-[1cqw] text-slate-900">
                  <div className="w-[16cqw] shrink-0">
                    <p className="truncate text-[2.8cqw] font-bold leading-tight" style={{ color }}>{k.child.first_name}</p>
                    <p className="text-[1.5cqw] font-semibold text-slate-500">{formatPoints(k.points)} pts · {k.goodDays}/{k.logged || 5} good</p>
                  </div>
                  <div className="flex shrink-0 gap-[0.6cqw]">
                    {k.days.map((d) => (
                      <div key={d.day} className="w-[5.2cqw] text-center">
                        <p className="text-[1.1cqw] font-bold uppercase text-slate-400">{dayName(d.day, { weekday: "narrow" })}</p>
                        <DayMark k={k} d={d} small />
                      </div>
                    ))}
                  </div>
                  <p className="min-w-0 flex-1 text-[2cqw] font-semibold leading-snug" style={{ color }}>{k.shoutout}</p>
                </div>
              );
            })}
          </div>
        </Slide>
      ),
    });

    // 2 · Prizes — the part the kids love.
    slides.push({
      title: "Prizes",
      node: (
        <Slide label="Prizes" className="bg-amber-50">
          <Head kicker="2 · Prizes" title="What did we earn? What's next?" color="#93651c" />
          <div className={`grid flex-1 gap-[2cqw] ${kids.length > 1 ? "grid-cols-2" : "grid-cols-1"}`}>
            {kids.map((k) => {
              const color = hexOf(k.child);
              return (
                <div key={k.child.id} className="rounded-[1.8cqw] bg-white p-[2cqw] ring-1 ring-amber-200/70">
                  <p className="text-[2.6cqw] font-bold" style={{ color }}>{k.child.first_name}</p>
                  {k.prizes.length === 0 ? (
                    <p className="mt-[1cqw] text-[1.9cqw] text-slate-600">No prize yet — pick one together tonight!</p>
                  ) : (
                    <ul className="mt-[1cqw] space-y-[1.4cqw]">
                      {k.prizes.slice(0, 3).map((p, i) => (
                        <li key={i}>
                          <div className="mb-[0.5cqw] flex items-baseline justify-between gap-[1cqw] text-[1.8cqw]">
                            <span className="min-w-0 truncate font-semibold text-slate-800"><span className="font-medium text-slate-500">{p.horizon === "week" ? "This week" : "Big prize"}:</span> {p.title}</span>
                            <span className={`shrink-0 font-bold ${p.done ? "text-emerald-600" : "text-slate-600"}`}>{p.done ? "Earned! 🎉" : `${p.pts}/${p.goal}`}</span>
                          </div>
                          <Bar pct={p.pct} done={p.done} color={color} />
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        </Slide>
      ),
    });
  }

  // 3 · This week — just the top three.
  const { top, more } = topThree(deck);
  slides.push({
    title: "This week",
    node: (
      <Slide label="This week" className="bg-white">
        <Head kicker={`${kids.length ? 3 : 1} · This week`} title="Three things to know" color="#376cba" />
        {top.length === 0 ? (
          <p className="text-[2.6cqw] font-medium text-slate-500">A quiet week — nothing special on the calendar. 🌿</p>
        ) : (
          <ol className="grid flex-1 grid-cols-3 gap-[2cqw]">
            {top.map((it) => {
              const who = whoFor(it, ctx);
              const alert = it.category === "closure" || it.category === "early_dismissal";
              return (
                <li key={it.id + (it.isDue ? "d" : "")} className={`flex flex-col rounded-[1.8cqw] p-[2.2cqw] ring-1 ${alert ? "bg-rose-50 ring-rose-200" : it.isDue ? "bg-amber-50 ring-amber-200" : "bg-sky-50/70 ring-sky-100"}`}>
                  <p className="text-[1.6cqw] font-bold uppercase tracking-wider text-slate-500">{dayName(it.day, { weekday: "long" })}</p>
                  <p className="text-[1.6cqw] font-semibold text-slate-500">
                    {it.isDue ? "Due" : !it.all_day && it.starts_at ? fmtTime(it.starts_at, tz) : CATEGORY_LABELS[it.category]}
                  </p>
                  <p className="mt-[1cqw] line-clamp-4 text-[2.6cqw] font-bold leading-snug text-slate-900">{it.title}</p>
                  {who.length > 0 && (
                    <p className="mt-auto flex flex-wrap gap-[0.8cqw] pt-[1cqw] text-[1.6cqw] font-semibold">
                      {who.map((c) => <span key={c.id} className="rounded-full px-[1cqw] py-[0.2cqw] text-white" style={{ background: hexOf(c) }}>{c.first_name}</span>)}
                    </p>
                  )}
                </li>
              );
            })}
          </ol>
        )}
        {more > 0 && <p className="mt-[1.4cqw] text-[1.7cqw] font-medium text-slate-500">+{more} more on the calendar</p>}
      </Slide>
    ),
  });

  // 4 · Value of the week.
  slides.push({
    title: "Value of the week",
    node: (
      <Slide label="Value of the week" className="bg-mist ring-line">
        <p className="text-[1.6cqw] font-bold uppercase tracking-[0.14em] text-forest">{kids.length ? 4 : 2} · Value of the week</p>
        <h2 className="mt-[0.4cqw] text-[7cqw] font-bold leading-none tracking-tight text-ink">{deck.value.name}</h2>
        <p className="mt-[1.6cqw] max-w-[80%] text-[3cqw] font-medium leading-snug text-forest">{deck.value.kid}</p>
        <div className="mt-auto grid grid-cols-2 gap-[2cqw]">
          <div className="rounded-[1.8cqw] bg-white p-[2.2cqw] ring-1 ring-line">
            <p className="text-[1.5cqw] font-bold uppercase tracking-wider text-forest">Let&apos;s talk</p>
            <p className="mt-[0.6cqw] text-[2.3cqw] font-semibold leading-snug text-slate-900">{deck.value.ask}</p>
          </div>
          <div className="rounded-[1.8cqw] bg-forest p-[2.2cqw] text-ivory">
            <p className="text-[1.5cqw] font-bold uppercase tracking-wider text-lime">This week, let&apos;s try</p>
            <p className="mt-[0.6cqw] text-[2.3cqw] font-semibold leading-snug">{deck.value.try}</p>
          </div>
        </div>
      </Slide>
    ),
  });

  // 5 · One fun thing.
  slides.push({
    title: "One fun thing",
    node: (
      <Slide label="One fun thing" className="bg-forest text-ivory ring-brand-700">
        <BrandLandscape className="absolute inset-x-0 bottom-0 h-[38%] w-full opacity-60" />
        <p className="text-[1.6cqw] font-bold uppercase tracking-[0.14em] text-lime">{kids.length ? 5 : 3} · One fun thing</p>
        <h2 className="mt-[0.4cqw] text-[6cqw] font-bold leading-none tracking-tight">What should we do together this week?</h2>
        <p className="relative mt-[2cqw] text-[2.4cqw] font-medium">Everyone gets one idea. Then vote! 🎉</p>
        <p className="relative mt-auto text-[1.9cqw] text-sage">
          {deck.settings ? `Next Family Five: ${DAY_NAMES[deck.settings.day]} at ${time12(deck.settings.time)}` : "Same time next week?"}
        </p>
      </Slide>
    ),
  });

  if (!extras) return slides;

  // Optional extras: the full week grid and dates further out.

  const busiest = Math.max(1, ...deck.nextWeek.map((d) => d.items.length));
  slides.push({
    title: "Next week",
    node: (
      <Slide label="Next week" className="bg-white">
        <Head kicker="Next week" title={`${dayName(deck.nextWeek[0].day, { month: "short", day: "numeric" })} – ${dayName(deck.nextWeek[6].day, { month: "short", day: "numeric" })}`} color="#376cba" />
        <div className="grid flex-1 grid-cols-7 gap-[1cqw]">
          {deck.nextWeek.map((d) => {
            const shown = d.items.slice(0, busiest > 5 ? 4 : 5);
            const weekend = [0, 6].includes(new Date(`${d.day}T12:00:00Z`).getUTCDay());
            return (
              <div key={d.day} className={`flex min-w-0 flex-col rounded-[1.4cqw] p-[1cqw] ring-1 ${weekend ? "bg-slate-50 ring-slate-200/60" : "bg-sky-50/60 ring-sky-100"}`}>
                <p className="text-[1.4cqw] font-bold uppercase text-slate-500">{dayName(d.day, { weekday: "short" })}</p>
                <p className="text-[2.6cqw] font-bold leading-tight text-slate-900">{Number(d.day.slice(8))}</p>
                <ul className="mt-[0.6cqw] space-y-[0.6cqw]">
                  {shown.map((it) => {
                    const who = whoFor(it, ctx);
                    const tone = it.category === "closure" || it.category === "early_dismissal" ? "bg-rose-100 text-rose-900" : it.isDue ? "bg-amber-100 text-amber-900" : "bg-white text-slate-800";
                    return (
                      <li key={it.id + (it.isDue ? "d" : "")} className={`rounded-[0.8cqw] px-[0.7cqw] py-[0.5cqw] text-[1.3cqw] leading-snug ring-1 ring-slate-200/60 ${tone}`}>
                        <span className="line-clamp-3 font-medium">{it.isDue ? `Due: ${it.title}` : it.title}</span>
                        <span className="mt-[0.2cqw] flex items-center gap-[0.4cqw] text-[1.1cqw] text-slate-500">
                          {!it.isDue && !it.all_day && it.starts_at && <span>{fmtTime(it.starts_at, tz)}</span>}
                          {who.map((c) => <span key={c.id} className="inline-block h-[1cqw] w-[1cqw] rounded-full" style={{ background: hexOf(c) }} title={c.first_name} />)}
                        </span>
                      </li>
                    );
                  })}
                  {d.items.length > shown.length && <li className="text-[1.2cqw] font-medium text-slate-500">+{d.items.length - shown.length} more</li>}
                </ul>
              </div>
            );
          })}
        </div>
        {ctx.children.length > 1 && (
          <p className="mt-[1.2cqw] flex gap-[2cqw] text-[1.4cqw] text-slate-600">
            {ctx.children.map((c) => <span key={c.id} className="flex items-center gap-[0.5cqw]"><span className="inline-block h-[1.2cqw] w-[1.2cqw] rounded-full" style={{ background: hexOf(c) }} />{c.first_name}</span>)}
            <span>· no dot = whole family</span>
          </p>
        )}
      </Slide>
    ),
  });

  slides.push({
    title: "Coming up",
    node: (
      <Slide label="Coming up" className="bg-white">
        <Head kicker="Coming up" title="Important dates ahead" color="#a83240" />
        {deck.comingUp.length === 0 ? (
          <p className="text-[2.2cqw] text-slate-500">Nothing big on the calendar for the next month.</p>
        ) : (
          <ul className={`grid gap-x-[3cqw] gap-y-[1.2cqw] ${deck.comingUp.length > 4 ? "grid-cols-2" : "grid-cols-1"}`}>
            {deck.comingUp.map((it) => (
              <li key={it.id + (it.isDue ? "d" : "")} className="flex items-center gap-[1.6cqw]">
                <span className="w-[7cqw] shrink-0 rounded-[1.2cqw] bg-rose-50 py-[0.6cqw] text-center ring-1 ring-rose-100">
                  <span className="block text-[1.3cqw] font-bold uppercase text-rose-600">{dayName(it.when, { month: "short" })}</span>
                  <span className="block text-[2.6cqw] font-bold leading-tight text-slate-900">{Number(it.when.slice(8))}</span>
                </span>
                <span className="min-w-0">
                  <span className="line-clamp-2 text-[2cqw] font-semibold leading-snug text-slate-900">{it.isDue ? `Due: ${it.title}` : it.title}</span>
                  <span className="block text-[1.5cqw] text-slate-500">
                    {dayName(it.when, { weekday: "long" })}
                    {it.category !== "general" ? ` · ${CATEGORY_LABELS[it.category]}` : ""}
                    {whoFor(it, ctx).length ? ` · ${whoFor(it, ctx).map((c) => c.first_name).join(" & ")}` : ""}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Slide>
    ),
  });

  return slides;
}

function Stat({ big, label, sub }: { big: string; label: string; sub?: string }) {
  return (
    <div className="rounded-[1.6cqw] bg-slate-50 px-[2cqw] py-[1.4cqw] ring-1 ring-slate-200/70">
      <p className="text-[4cqw] font-bold leading-none text-slate-900">{big}</p>
      <p className="mt-[0.5cqw] text-[1.6cqw] font-medium text-slate-600">{label}</p>
      {sub && <p className="text-[1.4cqw] text-slate-500">{sub}</p>}
    </div>
  );
}

export default async function MeetingPage({ searchParams }: { searchParams: Promise<{ date?: string; saved?: string; error?: string; extras?: string }> }) {
  const sp = await searchParams;
  const ctx = await requireFamily();
  const deck = await loadDeck(ctx, sp.date);
  const extras = sp.extras === "1";
  const slides = buildSlides(deck, ctx, extras);
  const title = `Family Five · ${fmt(zonedToUtc(deck.date, "12:00", ctx.family.timezone), ctx.family.timezone, { weekday: "short", month: "short", day: "numeric" })}`;

  return (
    <main className="min-h-dvh bg-ivory pb-16">
      <DeckViewer slides={slides.map((s) => s.node)} titles={slides.map((s) => s.title)} title={title} settingsHref="#meeting-settings" />
      <p className="mx-auto mt-3 max-w-5xl px-4 text-sm font-medium text-brand-600 print:hidden">
        <Link href={`/meeting?date=${deck.date}${extras ? "" : "&extras=1"}`}>{extras ? "Back to the five" : "+ Add the full week grid and dates ahead"}</Link>
      </p>
      <MeetingControls
        date={deck.date}
        isCurrent={deck.date === nextMeetingDate(todayIn(ctx.family.timezone), deck.settings?.day ?? 0)}
        settings={deck.settings}
        valueKey={deck.value.key}
        values={VALUES.map((v) => ({ key: v.key, name: v.name }))}
        untracked={deck.untrackedKids.map((c) => c.first_name)}
        saved={sp.saved === "1"}
        error={sp.error === "settings"}
      />
    </main>
  );
}
