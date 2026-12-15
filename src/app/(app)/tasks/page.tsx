import Link from "next/link";
import { AssignSelect } from "@/components/AssignSelect";
import { WhoChips } from "@/components/ItemCard";
import { QuickAddTask } from "@/components/QuickAddTask";
import { PriorityStar } from "@/components/PriorityStar";
import { TaskToggle } from "@/components/TaskToggle";
import { todoWhen } from "@/components/TodoRow";
import { Card, EmptyState, PageTitle } from "@/components/ui";
import { requireFamily } from "@/lib/server/context";
import { getChildFilter } from "@/lib/server/filters";
import { ITEM_SELECT, childOrFilter, type ItemView } from "@/lib/server/items";
import { whoOptions } from "@/lib/server/itemform";
import { fmt, todayIn, zonedToUtc } from "@/lib/time";
import { isTaskNow, isTaskVisible, REPEAT_LABELS, taskOrder, type Repeat } from "@/lib/tasks";
import { CATEGORY_LABELS } from "@/lib/types";

export const metadata = { title: "To-do · Involved" };

export default async function TasksPage({ searchParams }: { searchParams: Promise<{ view?: string; mine?: string }> }) {
  const sp = await searchParams;
  const ctx = await requireFamily();
  const tz = ctx.family.timezone;
  const childId = await getChildFilter(ctx);
  const done = sp.view === "done";
  const mine = sp.mine === "1";

  let q = ctx.supabase.from("items").select(ITEM_SELECT).eq("family_id", ctx.family.id).eq("kind", "task");
  q = done ? q.not("completed_at", "is", null).order("completed_at", { ascending: false }).limit(50) : q.is("completed_at", null).order("due_at", { ascending: true, nullsFirst: false }).limit(200);
  if (childId) q = q.or(childOrFilter(ctx, childId));
  if (mine) q = q.or(`assignee_id.eq.${ctx.userId},assignee_id.is.null`);
  const { data } = await q;
  const tasks = ((data ?? []) as ItemView[]).sort(done ? () => 0 : taskOrder);

  const now = new Date();
  const startToday = zonedToUtc(todayIn(tz), null, tz);
  // Starred and due-soon first; then everything else that's open (due within 30 days, or undated);
  // optional asks on their own; anything due more than a month out waits under "Later".
  const nowItems = tasks.filter((t) => isTaskVisible(t, now) && isTaskNow(t, now, startToday));
  const listItems = tasks.filter((t) => isTaskVisible(t, now) && !t.optional && !nowItems.includes(t));
  const optionalItems = tasks.filter((t) => isTaskVisible(t, now) && t.optional && !nowItems.includes(t));
  const laterItems = tasks.filter((t) => !isTaskVisible(t, now));
  const groups = done
    ? [{ label: "Completed", items: tasks, collapsed: false }]
    : [
        { label: "Needs action", items: nowItems, collapsed: false },
        { label: "On the list", items: listItems, collapsed: false },
        { label: "If you want to", items: optionalItems, collapsed: optionalItems.length > 3 },
        { label: "Later", items: laterItems, collapsed: true },
      ];
  const members = ctx.members.map((m) => ({ id: m.user_id, name: m.display_name }));
  const link = (p: { view?: string; mine?: string }) => {
    const u = new URLSearchParams();
    const v = { view: done ? "done" : undefined, mine: mine ? "1" : undefined, ...p };
    Object.entries(v).forEach(([k, val]) => val && u.set(k, val));
    return `/tasks${u.size ? `?${u}` : ""}`;
  };

  return (
    <div className="space-y-5 pb-4">
      <PageTitle title="To-do" subtitle={done ? "Recently completed" : nowItems.length ? `${nowItems.length} to do now` : "Nothing needs doing right now."} />
      <div className="flex gap-2">
        <nav aria-label="Task view" className="grid flex-1 grid-cols-2 gap-1 rounded-xl bg-slate-200/70 p-1">
          <Link href={link({ view: undefined })} aria-current={!done ? "page" : undefined} className={`rounded-lg py-1.5 text-center text-sm font-medium ${!done ? "bg-white" : "text-slate-600"}`}>Open</Link>
          <Link href={link({ view: "done" })} aria-current={done ? "page" : undefined} className={`rounded-lg py-1.5 text-center text-sm font-medium ${done ? "bg-white" : "text-slate-600"}`}>Done</Link>
        </nav>
        {ctx.members.length > 1 && (
          <Link href={link({ mine: mine ? undefined : "1" })} aria-pressed={mine} className={`rounded-xl border px-3 py-1.5 text-sm font-medium ${mine ? "border-brand-600 bg-brand-600 text-white" : "border-slate-200 bg-white text-slate-700"}`}>Mine</Link>
        )}
      </div>
      {!done && <QuickAddTask whoOptions={whoOptions(ctx)} />}

      {tasks.length === 0 ? (
        <EmptyState icon="task" title={done ? "Nothing completed yet" : "All caught up"} body={done ? "Completed tasks show here." : "No open school tasks. New ones appear when you add documents or messages."} />
      ) : (
        groups.filter((g) => g.items.length).map((g) => {
          const list = (
            <Card className="divide-y divide-line">
              {g.items.map((t) => {
                const due = todoWhen(t, tz, now);
                return (
                  <div key={t.id} className="flex items-start gap-3 px-4 py-3">
                    <div className="pt-0.5"><TaskToggle id={t.id} title={t.title} done={Boolean(t.completed_at)} /></div>
                    <div className="min-w-0 flex-1">
                      <Link href={`/items/${t.id}?back=/tasks`} className={`block text-[15px] font-medium leading-snug ${t.completed_at ? "text-slate-500 line-through" : ""}`}>{t.title}</Link>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                        {done ? (
                          <span className="text-slate-500">Done {fmt(t.completed_at!, tz, { month: "short", day: "numeric" })}{t.completed_by ? ` by ${ctx.members.find((m) => m.user_id === t.completed_by)?.display_name ?? "someone"}` : ""}</span>
                        ) : (
                          due && <span className={due.urgent ? "font-semibold text-rose-600" : "text-slate-500"}>{due.label}</span>
                        )}
                        <WhoChips item={t} ctx={ctx} />
                        {t.repeat && <span className="rounded-full bg-mist px-2 py-0.5 font-medium text-forest">{REPEAT_LABELS[t.repeat as Repeat]}</span>}
                        {t.optional && <span className="rounded-full border border-dashed border-line px-2 py-0.5 font-medium text-muted">Optional</span>}
                        {t.category !== "general" && <span className="rounded-full bg-slate-100 px-2 py-0.5 font-medium text-slate-600">{CATEGORY_LABELS[t.category]}{t.amount_cents != null ? ` $${(t.amount_cents / 100).toFixed(2)}` : ""}</span>}
                      </div>
                    </div>
                    {!done && !t.optional && <div className="pt-0.5"><PriorityStar id={t.id} title={t.title} on={Boolean(t.priority)} /></div>}
                    {!done && ctx.members.length > 1 && <AssignSelect id={t.id} title={t.title} value={t.assignee_id} members={members} />}
                  </div>
                );
              })}
            </Card>
          );
          return g.collapsed ? (
            <details key={g.label} className="group">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-1 text-[20px] font-bold [&::-webkit-details-marker]:hidden">
                {g.label} <span className="text-sm font-bold text-forest">{g.items.length} · <span className="group-open:hidden">Show</span><span className="hidden group-open:inline">Hide</span></span>
              </summary>
              <div className="mt-2">{list}</div>
            </details>
          ) : (
            <section key={g.label}>
              <h2 className="mb-2 px-1 text-[20px] font-bold leading-[26px]">{g.label}</h2>
              {list}
            </section>
          );
        })
      )}
    </div>
  );
}
