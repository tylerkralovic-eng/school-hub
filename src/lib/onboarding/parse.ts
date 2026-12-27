/**
 * Built-in understanding of onboarding answers — works without AI (and is the
 * fallback when AI is unavailable). Deliberately conservative.
 */
import { PLATFORM_ALIASES, PLATFORMS } from "@/lib/platforms";
import type { InviteDraft, KidDraft, PlatformDraft } from "@/lib/onboarding/types";

const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

export function parseMe(answer: string): string | null {
  const cleaned = answer.trim().replace(/^(hi|hey|hello)[,!.\s]+/i, "").replace(/^(i'?m|i am|it'?s|my name is|call me|this is)\s+/i, "");
  const word = cleaned.split(/[\s,.!]+/)[0];
  return word && /^[\p{L}'-]{1,30}$/u.test(word) ? cap(word) : null;
}

const NOT_NAMES = new Set(["and", "my", "kids", "are", "is", "the", "we", "have", "two", "three", "one", "son", "daughter", "both", "plus", "our", "a", "an", "with", "child", "children"]);

export function parseKids(answer: string): KidDraft[] {
  const parts = answer.replace(/\(.*?\)/g, "").split(/,|&|\band\b|\bplus\b|\n|;/i);
  const kids: KidDraft[] = [];
  for (const part of parts) {
    const words = part.trim().split(/\s+/).filter((w) => /^[\p{L}'-]+$/u.test(w) && !NOT_NAMES.has(w.toLowerCase()));
    const name = words.find((w) => /^\p{Lu}/u.test(w)) ?? words[0];
    if (name && name.length <= 30 && !kids.some((k) => k.first_name.toLowerCase() === name.toLowerCase()))
      kids.push({ first_name: cap(name), grade: null, school: null, town: null });
  }
  return kids.slice(0, 8);
}

const GRADE_RE = /\b(pre-?k(?:indergarten)?|pk|kindergarten|k|(\d{1,2})(?:st|nd|rd|th)?\s*grade|grade\s*(\d{1,2}))\b/i;
const STAGE_RE = /\b(preschool|daycare|toddler|infant)\b/i;

export function parseSchool(answer: string): { school: string | null; grade: string | null; town: string | null } {
  if (answer === "__none__") return { school: null, grade: null, town: null };
  let rest = answer.trim();
  let grade: string | null = null;
  const g = rest.match(GRADE_RE);
  if (g) {
    const n = g[2] ?? g[3];
    grade = n ? `${n}${({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[Number(n)] ?? "th"} grade` : /pre|pk/i.test(g[1]) ? "Pre-K" : "Kindergarten";
    rest = rest.replace(g[0], " ");
  } else {
    const st = rest.match(STAGE_RE);
    if (st) grade = cap(st[1].toLowerCase()); // keep the word: it's often part of the school name
  }
  rest = rest.replace(/\b(she|he|they)\s+(goes|go|attends|attend|is|are)\s+(to|at|in)\b/gi, " ").replace(/\b(goes to|attends|is at|at|in the)\b/gi, " ");
  // "School name, Town ST" → split off town after the last comma if it looks like a place
  const segments = rest.split(/,|\bin\b/i).map((x) => x.trim()).filter(Boolean);
  let town: string | null = null;
  if (segments.length > 1) {
    const last = segments[segments.length - 1];
    if (!/school|academy|elementary|middle|high|preschool|daycare|montessori/i.test(last)) {
      town = last;
      segments.pop();
    }
  }
  const school = segments.join(", ").replace(/\s{2,}/g, " ").replace(/^[\s.,-]+|[\s.,-]+$/g, "");
  return { school: school || null, grade, town };
}

export function parsePlatforms(answer: string, kidNames: string[]): { platforms: PlatformDraft[]; channels: string[] } {
  const text = ` ${answer.toLowerCase()} `;
  const platforms: PlatformDraft[] = [];
  for (const [key, aliases] of Object.entries(PLATFORM_ALIASES)) {
    const idx = aliases.map((a) => text.indexOf(a)).filter((i) => i >= 0);
    if (key === "google_classroom" && !text.includes("google")) continue;
    if (!idx.length) continue;
    // Kids mentioned in the same clause as the platform
    const clause = answer.split(/[,;.]|\band\b(?=\s+[A-Z])/).find((c) => aliases.some((a) => c.toLowerCase().includes(a))) ?? "";
    const kids = kidNames.filter((n) => new RegExp(`\\b${n}\\b`, "i").test(clause));
    const p = PLATFORMS.find((x) => x.key === key)!;
    const ch: string[] = [];
    if (/\btext|sms\b/i.test(clause)) ch.push("sms");
    if (/e-?mail/i.test(clause)) ch.push("email");
    if (/push|notification|app\b/i.test(clause)) ch.push("push");
    platforms.push({ key, child_names: kids, channels: ch.length ? ch : [...p.typicalChannels] });
  }
  const channels: string[] = [];
  if (/\bemails?\b|e-mail|\bemail\b/.test(text)) channels.push("email");
  if (/\btexts?\b|\bsms\b/.test(text)) channels.push("sms");
  return { platforms, channels };
}

export function parseInvite(answer: string): InviteDraft | null {
  if (answer === "__none__") return null;
  const email = answer.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/)?.[0];
  if (!email) return null;
  const name = answer.replace(email, " ").replace(/[,<>()]/g, " ").trim().split(/\s+/).filter((w) => /^\p{L}/u.test(w) && !/^(my|is|at|and|email|wife|husband|partner)$/i.test(w))[0];
  return { name: name ? cap(name) : null, email: email.toLowerCase() };
}

const SCHOOL_WORD = /\b(school|elementary|academy|middle|high|preschool|pre-?school|daycare|montessori|learning|center|prep|primary|day school|charter)\b/i;
const NOT_KID = new Set(["I", "I'm", "My", "Me", "We", "Our", "Pre", "Pre-K", "K", "Kindergarten", "Grade", "Mrs", "Mr", "Ms", "Miss", "Dr", "The", "She", "He", "They", "And", "Plus", "Also", "Both", "Hi", "Hey", "So", "Then", "Oh", "Um", "Ok", "Okay", "Yes", "Just", "Elementary", "School"]);

/**
 * Built-in understanding of one spoken "tell me about your family" answer:
 * "I'm Sam. Ava's in 2nd grade at Lincoln Elementary, and Leo's in pre-K at Little Oaks. My husband Chris helps too."
 */
export function parseFamily(answer: string): { me: string | null; partner: string | null; kids: KidDraft[] } {
  const ORD: Record<string, string> = { first: "1st", second: "2nd", third: "3rd", fourth: "4th", fifth: "5th", sixth: "6th", seventh: "7th", eighth: "8th" };
  const text = answer.replace(/\s+/g, " ").trim().replace(/\b(first|second|third|fourth|fifth|sixth|seventh|eighth)(?=\s+grade)/gi, (w) => ORD[w.toLowerCase()]);
  let me = text.match(/\b(?:i'?m|i am|my name is|this is|call me)\s+([\p{Lu}][\p{L}'-]+)/iu)?.[1] ?? null;
  const partner = text.match(/\b(?:wife|husband|partner|spouse|fianc[eé]e?)(?:'s name is| is| named|,)?\s+([\p{Lu}][\p{L}'-]+)/u)?.[1] ?? null;
  const skip = new Set([me, partner].filter(Boolean).map((x) => x!.toLowerCase()));
  const kids: KidDraft[] = [];
  const clauses = text.split(/[.;!?]\s*|,\s*(?:and\s+)?(?=[\p{Lu}])|\s+and\s+(?=[\p{Lu}][\p{L}'-]+(?:'s|\s+is|\s+who|\s+goes|\s+in|\s+at|\s*,|\s+\())/u);
  for (const [i, raw] of clauses.entries()) {
    const clause = raw.trim();
    if (!clause || /\b(wife|husband|partner|spouse|helps|i'?m|my name)\b/i.test(clause) && !GRADE_RE.test(clause) && !SCHOOL_WORD.test(clause)) continue;
    const names = [...clause.matchAll(/\b([\p{Lu}][\p{L}'-]+?)(?:'s)?\b/gu)].map((m) => m[1]).filter((w) => !NOT_KID.has(w) && !skip.has(w.toLowerCase()));
    const name = names[0];
    if (!name) continue;
    const hasInfo = GRADE_RE.test(clause) || SCHOOL_WORD.test(clause) || STAGE_RE.test(clause) || /\b(goes to|attends|at)\b/i.test(clause);
    // A lone name up front with nothing about school is the parent ("Tyler. Everley 1st grade…").
    if (!hasInfo && i === 0 && !me && names.length === 1 && clause.split(/\s+/).length <= 2) { me = name; skip.add(name.toLowerCase()); continue; }
    if (!hasInfo && !/^\s*(?:my\s+)?(?:kids?|children|son|daughter)/i.test(clause) && names.length > 1) continue;
    // Everything after the name describes the child.
    const after = clause.slice(clause.indexOf(name) + name.length).replace(/^'s\b/, " is").replace(/^\s*who(?:'s| is)?\b/i, " is").replace(/^\s*(is|are)\s+(in|at)\b/i, " ").replace(/^\s*(is|are)\b/i, " ");
    const info = hasInfo ? parseSchool(after.replace(/\b(?:she|he|they)'?s\b/gi, " ")) : { school: null, grade: null, town: null };
    const school = info.school && SCHOOL_WORD.test(info.school) || info.school && /^[\p{Lu}]/u.test(info.school) ? info.school.replace(/^(in|at|the)\s+/i, "") : null;
    if (kids.some((k) => k.first_name.toLowerCase() === name.toLowerCase())) continue;
    kids.push({ first_name: cap(name), grade: info.grade, school, town: info.town });
  }
  return { me: me ? cap(me) : null, partner: partner ? cap(partner) : null, kids: kids.slice(0, 8) };
}
