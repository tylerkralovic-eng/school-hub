/**
 * Appointment planning: who's going, who has the other kids, and the calendar
 * invite a parent can accept at work. Pure functions.
 */
import { esc, fold, utc } from "@/lib/reminders/ics";

export interface PlanPeople {
  members: { user_id: string; display_name: string }[];
  children: { id: string; first_name: string }[];
  helpers: { id: string; name: string }[];
}

export const memberRef = (id: string) => `member:${id}`;
export const childRef = (id: string) => `child:${id}`;
export const helperRef = (id: string) => `helper:${id}`;

export function nameOf(ref: string, p: PlanPeople): string | null {
  const [kind, id] = ref.split(":");
  if (kind === "member") return p.members.find((m) => m.user_id === id)?.display_name ?? null;
  if (kind === "child") return p.children.find((c) => c.id === id)?.first_name ?? null;
  if (kind === "helper") return p.helpers.find((h) => h.id === id)?.name ?? null;
  return null;
}

/** "Everley & Adler", "Everley, Adler & Rowan" */
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} & ${names[names.length - 1]}`;
}

/** Kids who are NOT going (they need someone). */
export function kidsAtHome(going: string[], p: PlanPeople): string[] {
  return p.children.filter((c) => !going.includes(childRef(c.id))).map((c) => c.first_name);
}

/** Whose appointment it is, without medical detail: "Everley's appointment" / "Morgan's appointment". */
export function whoseAppointment(going: string[], p: PlanPeople, fallbackChild?: string | null): string {
  const kids = going.filter((r) => r.startsWith("child:")).map((r) => nameOf(r, p)).filter(Boolean) as string[];
  if (kids.length) return `${joinNames(kids)}'s appointment`;
  if (fallbackChild) return `${fallbackChild}'s appointment`;
  const adults = going.filter((r) => r.startsWith("member:")).map((r) => nameOf(r, p)).filter(Boolean) as string[];
  return adults.length ? `${joinNames(adults)}'s appointment` : "an appointment";
}

export interface InviteInput {
  uid: string;
  summary: string;
  description: string;
  startsAt: string; // ISO
  endsAt: string | null; // ISO; default +1h
  organizerEmail: string;
  organizerName: string;
  attendeeEmail: string;
  attendeeName: string;
  sequence?: number;
}

/** iCalendar REQUEST: lands in a work calendar as an invite you can accept. */
export function buildInvite(i: InviteInput): string {
  const end = i.endsAt && i.endsAt > i.startsAt ? i.endsAt : new Date(new Date(i.startsAt).getTime() + 3600_000).toISOString();
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Involved//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:REQUEST",
    "BEGIN:VEVENT",
    `UID:${i.uid}`,
    `DTSTAMP:${utc(new Date().toISOString())}`,
    `SEQUENCE:${i.sequence ?? 0}`,
    `DTSTART:${utc(new Date(i.startsAt).toISOString())}`,
    `DTEND:${utc(new Date(end).toISOString())}`,
    `SUMMARY:${esc(i.summary)}`,
    `DESCRIPTION:${esc(i.description)}`,
    `ORGANIZER;CN=${esc(i.organizerName)}:mailto:${i.organizerEmail}`,
    `ATTENDEE;CN=${esc(i.attendeeName)};ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:${i.attendeeEmail}`,
    "TRANSP:OPAQUE",
    "STATUS:CONFIRMED",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ];
  return lines.map(fold).join("\r\n");
}

/** The text a parent sends a helper (by text message or email). */
export function helperAsk(p: { from: string; helper: string; kids: string[]; when: string; link: string }): string {
  const kids = p.kids.length ? joinNames(p.kids) : "the kids";
  return `Hi ${p.helper}! Could you watch ${kids} ${p.when}? Tap to answer: ${p.link} — ${p.from}`;
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
