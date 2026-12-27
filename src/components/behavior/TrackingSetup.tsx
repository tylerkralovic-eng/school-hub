"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { saveTracking, understandTracking } from "@/app/actions/behavior";
import { Mark } from "@/components/behavior/Mark";
import { VoicePrompt } from "@/components/onboarding/VoicePrompt";
import { buttonClass } from "@/components/ui";
import type { ParsedSystem } from "@/lib/behavior-ai";
import { POINT_MAX, POINT_MIN, RUBRIC, TIER_LABEL, clampPoints, countPointsMap, formatPoints } from "@/lib/behavior";

const light = (hex: string) => { const n = parseInt(hex.slice(1), 16); return ((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114 > 200; };

export function TrackingSetup({ kidNames, eyebrow, onSaved, onSkip, fill = true }: { kidNames: string[]; eyebrow?: string; onSaved?: () => void; onSkip?: () => void; fill?: boolean }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [systems, setSystems] = useState<ParsedSystem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [balanced, setBalanced] = useState(false);
  const names = kidNames.length > 1 ? `${kidNames.slice(0, -1).join(", ")} and ${kidNames.at(-1)}` : kidNames[0];
  const question = `How do ${names}'s ${kidNames.length > 1 ? "teachers" : "teacher"} let you know how the day went?`;
  const hint = `Colors, stars, a clip chart, tokens — say what's best and worst, like: “Ava gets a smiley face each day. Green is great, yellow is a warning, red means trouble. Pick-up is at 2:45.”`;

  const understand = (said: string) => start(async () => {
    setError(null);
    setText(said);
    const r = await understandTracking(said);
    if (r.error) setError(r.error);
    else {
      setSystems(r.systems!);
      // Not told what things are worth? The family rubric was applied — say so.
      setBalanced(r.systems!.some((x) => !x.points_stated));
    }
  });

  const save = () => start(async () => {
    const r = await saveTracking(systems!.map((s) => ({ child_id: s.child_id, name: s.name, kind: s.kind, levels: s.levels, count_max: s.count_max, count_unit: s.count_unit, check_in_time: s.check_in_time, count_points: s.count_points })), text);
    if (r.error) setError(r.error); else if (onSaved) onSaved(); else router.push("/points?setup=done");
  });

  const update = (i: number, patch: Partial<ParsedSystem>) => setSystems((ss) => ss!.map((s, j) => (j === i ? { ...s, ...patch } : s)));

  if (!systems)
    return <VoicePrompt eyebrow={eyebrow} question={question} hint={hint} onSubmit={understand} busy={pending} busyText="Working out the points…" error={error} minLength={10} skipLabel="We don't have one — skip" onSkip={onSkip} initial={text} fill={fill} />;

  return (
    <div className={`space-y-4 ${fill ? "px-6 pt-6" : ""}`}>
        <div className="space-y-3">
          <h1 className="text-[26px] font-bold leading-tight tracking-tight">Here&apos;s how I&apos;ll count it</h1>
          <p className="text-[16px] text-muted">Change anything that&apos;s off.</p>
          {balanced && (
            <div className="rounded-2xl rounded-tl-lg border border-brand-200 bg-brand-50 px-4 py-3 text-[15px] leading-relaxed" role="note">
              <p><b>I balanced the points</b> so {systems.length > 1 ? "everyone earns them the same way, whatever their school uses" : "they work like-for-like with any future charts"}:</p>
              <p className="mt-1 text-sm text-brand-900">Exceptional day {formatPoints(RUBRIC.exceptional)} · normal good day {formatPoints(RUBRIC.good)} · small slip {formatPoints(RUBRIC.slip)} · a few issues {formatPoints(RUBRIC.issues)} · rough day {formatPoints(RUBRIC.rough)}. Change any number below.</p>
            </div>
          )}
          {systems.map((s, i) => (
            <section key={s.child_id} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[16px] font-semibold">{s.child_name} · {s.name}</h2>
                <label className="flex items-center gap-1.5 text-sm text-slate-600">Ask at
                  <input type="time" value={s.check_in_time ?? "15:00"} onChange={(e) => update(i, { check_in_time: e.target.value })} className="rounded-lg border border-slate-200 px-2 py-1 text-sm" aria-label={`Check-in time for ${s.child_name}`} />
                </label>
              </div>
              {s.kind === "levels" ? (
                <ul className="divide-y divide-line">
                  {s.levels.map((l, j) => (
                    <li key={l.key} className="flex items-center gap-3 py-2">
                      <Mark shape={/star/i.test(s.name) ? "star" : "token"} fill={l.color} stroke={light(l.color) ? "#94a3b8" : l.color} size={26} />
                      <span className="min-w-0 flex-1 text-[15px]"><b>{l.label}</b>{l.meaning ? <span className="text-slate-500"> · {l.meaning}</span> : null}{s.tiers[l.key] && <span className="block text-xs text-brand-700">{TIER_LABEL[s.tiers[l.key]]}</span>}</span>
                      <label className="flex items-center gap-1 text-sm text-slate-600">
                        <input type="number" min={POINT_MIN} max={POINT_MAX} value={l.points} onChange={(e) => update(i, { levels: s.levels.map((x, k) => (k === j ? { ...x, points: clampPoints(Number(e.target.value)) } : x)) })} className={`w-16 rounded-lg border px-2 py-1 text-right ${l.points < 0 ? "border-rose-300 text-rose-700" : "border-slate-200"}`} aria-label={`Points for ${l.label}`} />pts
                      </label>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="space-y-2">
                  <p className="text-[15px]">Counts {s.count_unit ?? "points"} kept, 0–{s.count_max}. <b>{s.count_max} is best.</b></p>
                  <ul className="divide-y divide-line">
                    {Object.entries(countPointsMap(s.count_max ?? 3, s.count_points)).sort((a, b) => Number(b[0]) - Number(a[0])).map(([n, p]) => (
                      <li key={n} className="flex items-center gap-3 py-2">
                        <Mark shape="dots" fill="#0f766e" count={Number(n)} max={s.count_max} size={26} />
                        <span className="flex-1 text-[15px]"><b>{n}</b> {s.count_unit ?? "kept"}{s.tiers[n] && <span className="block text-xs text-brand-700">{TIER_LABEL[s.tiers[n]]}</span>}</span>
                        <label className="flex items-center gap-1 text-sm text-slate-600">
                          <input type="number" min={POINT_MIN} max={POINT_MAX} value={p} onChange={(e) => update(i, { count_points: { ...countPointsMap(s.count_max ?? 3, s.count_points), [n]: clampPoints(Number(e.target.value)) } })} className={`w-16 rounded-lg border px-2 py-1 text-right ${p < 0 ? "border-rose-300 text-rose-700" : "border-slate-200"}`} aria-label={`Points for ${n} ${s.count_unit ?? "kept"}`} />pts
                        </label>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          ))}
          {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
          <div className="flex gap-2">
            <button type="button" onClick={() => setSystems(null)} className={buttonClass.secondary}>Change</button>
            <button type="button" disabled={pending} onClick={save} className={`${buttonClass.primary} flex-1 !py-3.5 text-base`}>{pending ? "Saving…" : "Looks right — start tracking"}</button>
          </div>
        </div>
    </div>
  );
}
