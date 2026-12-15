import Link from "next/link";
import { PriorityStar } from "@/components/PriorityStar";
import { TaskToggle } from "@/components/TaskToggle";
import { dueLabel } from "@/lib/time";

export interface TodoLike { id: string; title: string; due_at: string | null; completed_at: string | null; priority?: boolean | null; optional?: boolean | null }

/** "Due Fri" for a real deadline; "By Fri" for an optional ask (lenient, never red). */
export function todoWhen(t: TodoLike, tz: string, now: Date): { label: string; urgent: boolean } | null {
  if (!t.due_at) return null;
  const d = dueLabel(t.due_at, tz, now);
  if (t.optional) return { label: d.tone === "overdue" ? "Date passed" : d.label.replace(/^Due/, "By"), urgent: false };
  return { label: d.label, urgent: d.tone !== "later" };
}

/** One to-do: check it off, open it, star it. */
export function TodoRow({ t, tz, now, who, back = "/", onDark = false }: { t: TodoLike; tz: string; now: Date; who?: string; back?: string; onDark?: boolean }) {
  const when = todoWhen(t, tz, now);
  const subTone = onDark ? (when?.urgent ? "text-[#f2b8c0]" : "text-sage") : when?.urgent ? "text-rose-600" : "text-muted";
  const sub = [who, when?.label, t.optional && !onDark ? "Optional" : null].filter(Boolean).join(" · ");
  return (
    <div className={`flex min-h-14 items-center gap-3 px-3 py-2.5 ${onDark ? "rounded-[12px]" : ""}`}>
      <TaskToggle id={t.id} title={t.title} done={Boolean(t.completed_at)} onDark={onDark} />
      <Link href={`/items/${t.id}?back=${encodeURIComponent(back)}`} className="min-w-0 flex-1">
        <span className={`block text-[16px] font-bold leading-[22px] ${onDark ? "" : t.optional ? "text-ink/80" : "text-ink"}`}>{t.title}</span>
        {sub && <span className={`block text-[13px] font-medium leading-[18px] ${subTone}`}>{sub}</span>}
      </Link>
      {!t.optional && <PriorityStar id={t.id} title={t.title} on={Boolean(t.priority)} onDark={onDark} />}
    </div>
  );
}
