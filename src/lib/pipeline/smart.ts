/**
 * Small judgment calls that make auto-add feel smart. Pure functions.
 *  - Grade filtering: "Holiday Shop – 4th & 5th grade" isn't for a 1st grader.
 *  - Lead time: "gift card due Friday" goes on the to-do list the moment it arrives.
 *  - Optional: a donation drive is a nice-to-do, not a deadline.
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

/** Days of heads-up a to-do needs before its deadline (it turns urgent then). */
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

/** A to-do goes on the list as soon as it's known, up to this many days ahead of its deadline. */
export const TODO_WINDOW_DAYS = 30;

/** When a to-do should start showing on the list: up to 30 days before the deadline (so right away for anything sooner). */
export function startAtFor(dueAt: string | null): string | null {
  if (!dueAt) return null;
  return new Date(new Date(dueAt).getTime() - TODO_WINDOW_DAYS * 86400_000).toISOString();
}

const OPTIONAL_WORDS = /\b(optional|voluntary|donat(e|es|ion|ions|ing)|drive|fundraiser|fundraising|wish ?list|spirit (night|week|day)|if you(?:'d| would)? like|if you can|if you're able|welcome to)\b/i;

/** Voluntary asks: donation drives, fundraisers, wish lists, "if you'd like". Never appointments or money owed. */
export function looksOptional(it: { title: string; details?: string | null; category?: string | null }): boolean {
  if (it.category === "appointment" || it.category === "closure" || it.category === "early_dismissal" || it.category === "permission_form") return false;
  return OPTIONAL_WORDS.test(it.title) || /\b(optional|voluntary|participation is voluntary)\b/i.test(it.details ?? "");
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
export function appointmentsOnly<T extends { kind: string; category: string; confirmed: boolean; optional?: boolean; starts_at: string | null; details: string | null; evidence: string | null }>(items: T[]): T[] {
  return items
    // The AI already decided it's a family booking; a dated event is enough. (Requiring
    // category "appointment" or confirmed dropped real bookings it labeled "general".)
    .filter((d) => d.kind === "event" && d.starts_at)
    .map((d) => ({ ...d, category: "appointment", confirmed: true, optional: false, details: null, evidence: null }));
}
