"use client";

import { useState, useTransition } from "react";
import { addBonus, logHome } from "@/app/actions/behavior";

export interface HomeKid { id: string; name: string; homeOk: boolean | null; bonus: number }

/**
 * Evening check: was home good too? A star day takes a good day at school AND
 * at home — a rough evening forfeits the day's school points. Bonus points for
 * going above and beyond.
 */
export function HomeCheck({ kids, day }: { kids: HomeKid[]; day: string }) {
  const [state, setState] = useState(() => Object.fromEntries(kids.map((k) => [k.id, { homeOk: k.homeOk, bonus: k.bonus }])));
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const setHome = (id: string, ok: boolean) =>
    start(async () => {
      setError(null);
      const next = state[id].homeOk === ok ? null : ok; // tap again to undo
      const r = await logHome(id, next, day);
      if (r.error) setError(r.error);
      else setState((s) => ({ ...s, [id]: { ...s[id], homeOk: next } }));
    });

  const bonus = (id: string, n: number) =>
    start(async () => {
      setError(null);
      const r = await addBonus(id, n, day);
      if (r.error) setError(r.error);
      else setState((s) => ({ ...s, [id]: { ...s[id], bonus: r.bonus ?? s[id].bonus } }));
    });

  return (
    <div className="space-y-3">
      {kids.map((k) => {
        const st = state[k.id];
        return (
          <div key={k.id} className="space-y-2">
            <div className="flex items-center gap-3">
              <span className="w-16 shrink-0 truncate text-[15px] font-semibold">{k.name}</span>
              <div className="grid flex-1 grid-cols-2 gap-1.5" role="radiogroup" aria-label={`${k.name} at home`}>
                {([true, false] as const).map((ok) => {
                  const on = st.homeOk === ok;
                  return (
                    <button
                      key={String(ok)}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      aria-label={`${k.name} at home: ${ok ? "Good" : "Rough"}`}
                      disabled={pending}
                      onClick={() => setHome(k.id, ok)}
                      className={`h-11 rounded-2xl border-2 text-[15px] font-semibold transition ${on ? (ok ? "border-brand-600 bg-brand-50 text-forest" : "border-rose-400 bg-rose-50 text-rose-700") : "border-transparent bg-slate-50 text-slate-600"}`}
                    >
                      {ok ? "Good 🏡" : "Rough"}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="flex items-center gap-1.5 pl-[76px]">
              <span className="mr-auto text-[13px] font-medium text-muted">{st.bonus ? `${st.bonus > 0 ? "+" : ""}${st.bonus} bonus` : "Bonus"}</span>
              {[1, 2, 5].map((n) => (
                <button key={n} type="button" disabled={pending} onClick={() => bonus(k.id, n)} aria-label={`Give ${k.name} ${n} bonus point${n > 1 ? "s" : ""}`} className="h-9 min-w-11 rounded-full bg-lime/60 px-3 text-sm font-bold text-forest active:scale-95 disabled:opacity-60">
                  +{n}
                </button>
              ))}
              {st.bonus > 0 && (
                <button type="button" disabled={pending} onClick={() => bonus(k.id, -1)} aria-label={`Take back one of ${k.name}'s bonus points`} className="h-9 min-w-9 rounded-full bg-slate-100 px-2 text-sm font-bold text-slate-600 disabled:opacity-60">−1</button>
              )}
            </div>
          </div>
        );
      })}
      <p className="text-[13px] text-muted">A star day takes a good day at school and at home. A rough evening means no school points today.</p>
      {error && <p className="text-sm text-rose-600">{error}</p>}
    </div>
  );
}
