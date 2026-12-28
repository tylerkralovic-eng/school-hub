/** Which items a calendar link shows. Pure, so it can be tested without a database. */
export interface FeedFilter {
  child_ids: string[] | null; // null = everyone
  include_todos: boolean;
  include_appointments: boolean;
}
export interface FeedItem {
  kind: string;
  category: string;
  child_id: string | null;
  school_id: string | null;
}

export const EVERYTHING: FeedFilter = { child_ids: null, include_todos: true, include_appointments: true };

export function inFeed(item: FeedItem, f: FeedFilter, kidSchools: Map<string, string | null>): boolean {
  if (item.kind === "task" && !f.include_todos) return false;
  if (item.category === "appointment" && !f.include_appointments) return false;
  if (!f.child_ids) return true;
  if (item.child_id) return f.child_ids.includes(item.child_id);
  // A school's dates (closures, early release) go to whoever has a chosen kid at that school.
  if (item.school_id) return f.child_ids.some((k) => kidSchools.get(k) === item.school_id);
  // Family-wide (no kid, no school): only if it isn't an appointment for a grown-up.
  return item.category !== "appointment";
}

/** Opens the "add this calendar" page in Google Calendar, in the chosen Google account if given. */
export function googleAddUrl(icsUrl: string, account?: string | null): string {
  const cid = encodeURIComponent(icsUrl.replace(/^https?:/, "webcal:"));
  const who = account ? `&authuser=${encodeURIComponent(account)}` : "";
  return `https://calendar.google.com/calendar/render?cid=${cid}${who}`;
}

export function describeFeed(f: FeedFilter, kids: { id: string; first_name: string }[]): string {
  const who = !f.child_ids ? "Everyone" : kids.filter((k) => f.child_ids!.includes(k.id)).map((k) => k.first_name).join(" & ") || "No kids";
  const what = [f.include_todos ? "to-dos" : null, f.include_appointments ? "appointments" : null].filter(Boolean);
  return `${who} · events${what.length ? `, ${what.join(", ")}` : " only"}`;
}
