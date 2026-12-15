"use client";

import { useOptimistic, useTransition } from "react";
import { setOptional, setPriority } from "@/app/actions/items";
import { Icon } from "@/components/Icon";

type Level = "priority" | "required" | "optional";

/** Priority / Must do / Optional — fix Involved's guess in one tap. */
export function ImportanceControl({ id, priority, optional, isTask }: { id: string; priority: boolean; optional: boolean; isTask: boolean }) {
  const current: Level = optional ? "optional" : priority ? "priority" : "required";
  const [level, setLevel] = useOptimistic(current);
  const [, start] = useTransition();
  const choose = (next: Level) =>
    start(async () => {
      setLevel(next);
      if (next === "optional") await setOptional(id, true);
      else {
        if (optional) await setOptional(id, false);
        if (isTask) await setPriority(id, next === "priority");
      }
    });
  const options: { key: Level; label: string }[] = [
    ...(isTask ? [{ key: "priority" as const, label: "Priority" }] : []),
    { key: "required", label: isTask ? "Must do" : "Important" },
    { key: "optional", label: "Optional" },
  ];
  return (
    <div role="radiogroup" aria-label="How important is this?" className={`grid gap-1 rounded-[14px] bg-mist p-1 ${isTask ? "grid-cols-3" : "grid-cols-2"}`}>
      {options.map((o) => (
        <button
          key={o.key}
          type="button"
          role="radio"
          aria-checked={level === o.key}
          onClick={() => choose(o.key)}
          className={`flex min-h-11 items-center justify-center gap-1.5 rounded-[11px] text-sm font-bold ${level === o.key ? "bg-surface text-forest shadow-sm" : "text-muted"}`}
        >
          {o.key === "priority" && <Icon name="star" filled={level === "priority"} className={`h-4 w-4 ${level === "priority" ? "text-amber-500" : ""}`} />}
          {o.label}
        </button>
      ))}
    </div>
  );
}
