"use client";

import { useOptimistic, useTransition } from "react";
import { setChildFilter } from "@/app/actions/prefs";
import { ChildAvatar } from "@/components/ui";
import type { Child } from "@/lib/types";

export function ChildFilterBar({ kids, selected, schoolNames }: { kids: Child[]; selected: string | null; schoolNames: Record<string, string> }) {
  const [optimistic, setOptimistic] = useOptimistic(selected ?? "all");
  const [, start] = useTransition();
  if (kids.length < 2) return null;

  const choose = (id: string) =>
    start(async () => {
      setOptimistic(id);
      await setChildFilter(id);
    });

  return (
    <div role="radiogroup" aria-label="Filter by child" className="no-scrollbar flex gap-2 overflow-x-auto px-5 py-3">
      <button type="button" role="radio" aria-checked={optimistic === "all"} onClick={() => choose("all")}
        className={`flex min-h-10 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-bold transition-colors ${optimistic === "all" ? "border-forest bg-forest text-ivory" : "border-line bg-surface text-muted"}`}>
        All
      </button>
      {kids.map((child) => {
        const active = optimistic === child.id;
        return (
          <button key={child.id} type="button" role="radio" aria-checked={active} onClick={() => choose(child.id)}
            className={`flex min-h-10 shrink-0 items-center gap-2 rounded-full border py-1 pl-1.5 pr-4 text-sm transition-colors ${active ? "border-forest bg-mist" : "border-line bg-surface"}`}>
            <ChildAvatar child={child} size="h-6 w-6 text-[11px]" />
            <span className="font-bold text-ink">{child.first_name}</span>
            {child.school_id && schoolNames[child.school_id] && <span className="hidden text-xs font-medium text-muted sm:inline">{schoolNames[child.school_id]}</span>}
          </button>
        );
      })}
    </div>
  );
}
