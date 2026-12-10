/** Sender-rule helpers (pure). Rules are an email address or "@domain". */
export interface Rule {
  pattern: string;
  platform_key: string | null;
  child_id: string | null;
  school_id: string | null;
}

export function normalizePattern(input: string): string | null {
  const s = input.trim().toLowerCase();
  if (/^@[a-z0-9.-]+\.[a-z]{2,}$/.test(s)) return s;
  if (/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(s)) return s;
  if (/^[a-z0-9.-]+\.[a-z]{2,}$/.test(s)) return "@" + s;
  return null;
}

/** Extracts the bare address from a From header: "Ms Lopez <lopez@school.org>" → lopez@school.org */
export function senderAddress(from: string): string {
  const m = from.match(/<([^>]+)>/);
  return (m ? m[1] : from).trim().toLowerCase();
}

export function matchRule(from: string, rules: Rule[]): Rule | null {
  const addr = senderAddress(from);
  const exact = rules.find((r) => !r.pattern.startsWith("@") && r.pattern === addr);
  if (exact) return exact;
  return rules.find((r) => r.pattern.startsWith("@") && (addr.endsWith(r.pattern) || addr.endsWith("." + r.pattern.slice(1)))) ?? null;
}

/** Gmail search query covering all rules. */
export function gmailQuery(rules: Rule[], newerThanDays: number): string | null {
  if (!rules.length) return null;
  const froms = rules.map((r) => (r.pattern.startsWith("@") ? r.pattern.slice(1) : r.pattern));
  return `from:(${froms.join(" OR ")}) newer_than:${newerThanDays}d -in:chats`;
}

/* ---------- Appointment scan (opt-in per mailbox) ---------- */

/** Marks documents found by the appointment search (source_documents.platform_key). */
export const APPOINTMENT_SCAN = "appointment_scan";

const BOOKING_SENDERS = ["zocdoc.com", "mychart", "calendly.com", "acuityscheduling.com", "solutionreach.com", "lighthouse360.com", "nexhealth.com", "localmed.com", "weavehelp.com", "mindbodyonline.com", "vagaro.com", "squareup.com", "signupgenius.com", "healow.com", "phreesia.com", "phorest.me", "flexdental.co", "booker.com", "glossgenius.com", "schedulicity.com", "styleseat.com", "fresha.com", "joinblvd.com", "jane.app", "simplepractice.com", "patientpop.com", "doctolib", "opencare.com", "setmore.com", "appointy.com"];

/** Gmail search for booking confirmations and reminders — not the whole inbox. */
export function appointmentQuery(newerThanDays: number): string {
  const subjects = ["appointment", "appt", "\"your visit\"", "\"upcoming visit\"", "\"is confirmed\"", "\"booking confirmed\"", "\"has been scheduled\"", "\"you're scheduled\"", "\"you are scheduled\"", "\"see you on\"", "booking", "booked", "reservation", "\"appointment reminder\"", "\"reminder from\"", "\"confirm your\"", "\"confirmed for\""];
  return `newer_than:${newerThanDays}d -in:chats -category:promotions -category:social (subject:(${subjects.join(" OR ")}) OR from:(${BOOKING_SENDERS.join(" OR ")}))`;
}

const APPT_WORDS = /\b(appointment|appt|visit|check-?up|cleaning|exam|session|lesson|consult(ation)?|booking|booked|scheduled|signed up|evaluation|tryout|haircut)\b/i;
const WHEN = /\b\d{1,2}:\d{2}\b|\b\d{1,2}\s?(am|pm|a\.m\.|p\.m\.)\b/i;
const NOT_FAMILY = /\b(order|shipped|shipping|delivery|tracking number|webinar|flight|boarding pass|check-in for your flight|invoice|receipt|newsletter|% off|sale ends|limited time|job interview|zoom meeting)\b/i;

/** Cheap pre-check before any AI reads it: booking words + a clock time, and no obvious junk. */
export function looksLikeAppointment(m: { subject: string; text: string }): boolean {
  const head = `${m.subject}\n${m.text.slice(0, 4000)}`;
  if (NOT_FAMILY.test(m.subject)) return false;
  return APPT_WORDS.test(head) && WHEN.test(head);
}
