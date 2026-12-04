"use client";

import { useOptimistic, useTransition } from "react";
import { toggleTask } from "@/app/actions/items";
import { Icon } from "@/components/Icon";

export function TaskToggle({ id, title, done, onDark = false }: { id: string; title: string; done: boolean; onDark?: boolean }) {
  const [optimistic, setOptimistic] = useOptimistic(done);
  const [, start] = useTransition();
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={optimistic}
      aria-label={optimistic ? `Mark "${title}" as not done` : `Mark "${title}" as done`}
      onClick={() =>
        start(async () => {
          setOptimistic(!optimistic);
          await toggleTask(id, !optimistic);
        })
      }
      className="-m-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-transform active:scale-90"
    >
      <span className={`flex h-7 w-7 items-center justify-center rounded-full border-2 ${
        optimistic
          ? onDark ? "border-lime bg-lime text-ink" : "border-forest bg-forest text-ivory"
          : onDark ? "border-sage text-transparent hover:text-sage" : "border-slate-300 bg-surface text-transparent hover:border-forest hover:text-sage"
      }`}>
        <Icon name="check" className="h-4 w-4" strokeWidth={3} />
      </span>
    </button>
  );
}
