"use client";

import { useState, useTransition } from "react";
import { logDays } from "@/app/actions/behavior";
import { Mark, type MarkShape } from "@/components/behavior/Mark";
import type { ChoiceView } from "@/components/behavior/CheckIn";

export interface QuickKid { id: string; name: string; shape: MarkShape; max: number | null; choices: ChoiceView[]; good: string; current: string | null }

/**
 * Pick-up check-in for every kid at once. Each kid starts on a normal good day,
 * so one tap saves everyone; tap a kid's mark only when their day was different.
 */
export function QuickCheckIn({ kids, day, big = false }: { kids: QuickKid[]; day: string; big?: boolean }) {
  const [picks, setPicks] = useState<Record<string, string>>(() => Object.fromEntries(kids.map((k) => [k.id, k.current ?? k.good])));
  const [saved, setSaved] = useState(kids.every((k) => k.current));
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const allGood = kids.every((k) => picks[k.id] === k.good);

  const save = () =>
    start(async () => {
      setError(null);
      const r = await logDays(kids.map((k) => ({ childId: k.id, value: picks[k.id] })), day);
      if (r.error) setError(r.error);
      else setSaved(true);
    });

  const size = big ? 30 : 24;
  return (
    <div className="space-y-3">
      {kids.map((k) => (
        <div key={k.id} className="flex items-center gap-3">
          <span className={`${big ? "w-[72px] text-lg" : "w-16 text-[15px]"} shrink-0 truncate font-semibold`}>{k.name}</span>
          <div className="grid min-w-0 flex-1 auto-cols-fr grid-flow-col gap-1.5" role="radiogroup" aria-label={`${k.name}'s day`}>
            {k.choices.map((c) => {
              const on = picks[k.id] === c.key;
              return (
                <button
                  key={c.key}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  aria-label={`${k.name}: ${c.label}`}
                  onClick={() => { setPicks((p) => ({ ...p, [k.id]: c.key })); setSaved(false); }}
                  className={`flex h-12 min-w-0 items-center justify-center rounded-2xl border-2 px-1 transition ${on ? "border-indigo-600 bg-indigo-50" : "border-transparent bg-slate-50 opacity-60"}`}
                >
                  <Mark shape={k.shape} fill={c.color} stroke={c.stroke} count={k.shape === "dots" ? Number(c.key) : undefined} max={k.max} size={size} label={c.label} />
                </button>
              );
            })}
          </div>
        </div>
      ))}
      {saved ? (
        <p className="flex h-12 items-center justify-center rounded-2xl bg-emerald-50 text-[15px] font-semibold text-emerald-700" role="status">Saved ✓</p>
      ) : (
        <button type="button" disabled={pending} onClick={save} className={`w-full rounded-2xl bg-indigo-600 font-semibold text-white active:scale-[0.99] disabled:opacity-60 ${big ? "h-16 text-lg" : "h-12 text-[15px]"}`}>
          {pending ? "Saving…" : allGood ? (kids.length > 1 ? "All good days ✓" : "Good day ✓") : "Save"}
        </button>
      )}
      {error && <p className="text-sm text-rose-600">{error}</p>}
    </div>
  );
}
