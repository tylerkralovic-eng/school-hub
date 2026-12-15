"use client";

import { useOptimistic, useTransition } from "react";
import { setPriority } from "@/app/actions/items";
import { Icon } from "@/components/Icon";

/** One tap to star a to-do as important (top of the list, and in "Needs action"). */
export function PriorityStar({ id, title, on, onDark = false }: { id: string; title: string; on: boolean; onDark?: boolean }) {
  const [optimistic, setOptimistic] = useOptimistic(on);
  const [, start] = useTransition();
  const color = optimistic ? (onDark ? "text-lime" : "text-amber-500") : onDark ? "text-sage/70 hover:text-lime" : "text-slate-300 hover:text-amber-500";
  return (
    <button
      type="button"
      aria-pressed={optimistic}
      aria-label={optimistic ? `Remove priority from "${title}"` : `Mark "${title}" as a priority`}
      onClick={() =>
        start(async () => {
          setOptimistic(!optimistic);
          await setPriority(id, !optimistic);
        })
      }
      className={`-m-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-transform active:scale-90 ${color}`}
    >
      <Icon name="star" filled={optimistic} className="h-[22px] w-[22px]" strokeWidth={2} />
    </button>
  );
}
