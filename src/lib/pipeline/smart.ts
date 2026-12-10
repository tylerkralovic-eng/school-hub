/**
 * Small judgment calls that make auto-add feel smart. Pure functions.
 *  - Grade filtering: "Holiday Shop – 4th & 5th grade" isn't for a 1st grader.
 *  - Lead time: "gift card due Friday" should show up a few days earlier.
 *  - Sign-ups: a booked slot closes the "sign up for…" to-dos about the same thing.
 */
import { similarity } from "@/lib/pipeline/dedupe";

const WORD_GRADE: Record<string, string> = {
  first: "1", second: "2", third: "3", fourth: "4", fifth: "5", sixth: "6", seventh: "7", eighth: "8", ninth: "9", tenth: "10", eleventh: "11", twelfth: "12",
};

/** "1", "1st", "First grade" → "1"; "K"/"Kindergarten" → "k"; "Pre-K"/"PreK 4"/"VPK" → "prek"; unknown → null. */
export function gradeKey(grade: string | null | undefined): string | null {
  if (!grade) return null;
  const g = grade.trim().toLowerCase();
  if (/\b(pre-?k|prek|vpk|pre-?kindergarten|preschool|pre-?school|tk|transitional)\b/.test(g)) return "prek";
  if (/^(k|kg|kinder|kindergarten)\b/.test(g)) return "k";
  const n = g.match(/\b(\d{1,2})(?:st|nd|rd|th)?\b/);
  if (n && Number(n[1]) >= 1 && Number(n[1]) <= 12) return String(Number(n[1]));
  for (const [w, k] of Object.entries(WORD_GRADE)) if (new RegExp(`\\b${w}\\b`).test(g)) return k;
  return null;
}

/** Grades a title/text is specifically about ("2nd & 3rd grade", "grades 3–5", "K & 1st grade"). Empty = not grade specific. */
export function gradesMentioned(text: string): Set<string> {
  const out = new Set<string>();
  const t = text.toLowerCase().replace(/–|—/g, "-");
  // A run of grade tokens followed by "grade(s)" / "graders".
  const token = String.raw`(?:pre-?k|k|kindergarten|\d{1,2}(?:st|nd|rd|th)?|first|second|third|fourth|fifth|sixth|seventh|eighth)`;
  const run = new RegExp(String.raw`((?:\b${token}\b[\s,&/+-]*(?:and\s+|or\s+)?)+)grade(?:s|rs)?\b`, "g");
  for (const m of t.matchAll(run)) {
    for (const part of m[1].split(/[\s,&/+]+|-(?!k)|\band\b|\bor\b/)) {
      const k = part ? gradeKey(part) : null;
      if (k) out.add(k);
    }
  }
  // "grades 3-5", "grade 2"
  for (const m of t.matchAll(/\bgrades?\s+(\d{1,2})(?:\s*(?:-|to|through)\s*(\d{1,2}))?/g)) {
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    for (let i = a; i <= Math.min(b, 12); i++) out.add(String(i));
  }
  // "kindergarten" on its own (e.g. "Kindergarten roundup") is grade specific.
  if (/\bkindergarten\b/.test(t) && !/\bpre-?kindergarten\b/.test(t)) out.add("k");
  return out;
}

/** True when the text is only for grades none of the children are in. Unknown child grades → never filter. */
export function isOtherGrades(text: string, childGrades: (string | null)[]): boolean {
  const mentioned = gradesMentioned(text);
  if (!mentioned.size || !childGrades.length) return false;
  const mine = childGrades.map(gradeKey);
  if (mine.some((g) => g === null)) return false;
  return !mine.some((g) => mentioned.has(g!));
}

/** Days of heads-up for a to-do when the source didn't say. */
export function defaultPrepDays(category: string | null | undefined): number {
  switch (category) {
    case "payment":
    case "teacher_request":
      return 3;
    case "supplies":
    case "permission_form":
      return 2;
    default:
      return 1;
  }
}

/** When a to-do should start showing: deadline minus prep days (whole days). */
export function startAtFor(dueAt: string | null, prepDays: number | null | undefined, category?: string | null): string | null {
  if (!dueAt) return null;
  const days = Math.max(0, Math.min(14, Math.round(prepDays ?? defaultPrepDays(category))));
  return new Date(new Date(dueAt).getTime() - days * 86400_000).toISOString();
}

const SIGNUP = /\b(sign[- ]?ups?|signing up|register|registration|book(?:ing)?|schedule|reserve|rsvp|slot|choose|pick)\b/gi;

/** Is this a "go sign up / book a time" to-do? */
export function isSignupTask(title: string): boolean {
  return new RegExp(SIGNUP.source, "i").test(title);
}

/** How alike two titles are once the sign-up words are taken out ("Sign up for conference" ≈ "Conference – Adler"). */
export function topicSimilarity(a: string, b: string): number {
  const strip = (s: string) => s.replace(SIGNUP, " ").replace(/\((?:by phone|in person|virtual)[^)]*\)/gi, " ");
  return similarity(strip(a), strip(b));
}

/**
 * Items from the opt-in appointment search: keep only booked appointments,
 * and drop free text (details, quotes) so no medical detail is stored.
 */
export function appointmentsOnly<T extends { kind: string; category: string; confirmed: boolean; starts_at: string | null; details: string | null; evidence: string | null }>(items: T[]): T[] {
  return items
    // The AI already decided it's a family booking; a dated event is enough. (Requiring
    // category "appointment" or confirmed dropped real bookings it labeled "general".)
    .filter((d) => d.kind === "event" && d.starts_at)
    .map((d) => ({ ...d, category: "appointment", confirmed: true, details: null, evidence: null }));
}
