import { describe, expect, it } from "vitest";
import { clusterSame, findDuplicate, sameThingScore, similarity } from "@/lib/pipeline/dedupe";
import { zonedToUtc } from "@/lib/time";

const tz = "America/New_York";
const ev = (id: string, title: string, date: string, extra: Record<string, unknown> = {}) => ({ id, kind: "event", category: "general", title, starts_at: zonedToUtc(date, null, tz), ends_at: null, due_at: null, child_id: null, school_id: "s1", ...extra });

describe("smarter duplicates", () => {
  it("understands school-calendar synonyms", () => {
    expect(similarity("Thanksgiving Break", "No School - Thanksgiving Holiday")).toBeGreaterThanOrEqual(0.5);
    expect(similarity("Early Release 12:30", "Early dismissal")).toBeGreaterThanOrEqual(0.5);
    expect(similarity("PJ Day", "Pajama Day!")).toBe(1);
    expect(similarity("Book fair", "Picture day")).toBe(0);
  });

  it("matches the email and the photo of the same event", () => {
    const fromEmail = ev("a", "Winter Concert (grades K-2)", "2026-12-14", { category: "activity" });
    const fromPhoto = ev("b", "Winter Performance – K-2", "2026-12-14", { category: "activity" });
    expect(findDuplicate(fromPhoto, [fromEmail], tz)).toBe("a");
  });

  it("treats overlapping closures as the same day off, even with different titles", () => {
    const week = ev("w", "Thanksgiving Break", "2026-11-23", { category: "closure", ends_at: zonedToUtc("2026-11-27", null, tz), all_day: true });
    const note = ev("n", "No school Wednesday", "2026-11-25", { category: "closure" });
    expect(sameThingScore(week, note, tz)).toBeGreaterThan(0);
  });

  it("keeps different things apart", () => {
    expect(sameThingScore(ev("a", "Picture day", "2026-12-01"), ev("b", "Picture day", "2026-12-08"), tz)).toBe(0); // different days
    expect(sameThingScore(ev("a", "Field trip", "2026-12-01", { child_id: "e" }), ev("b", "Field trip", "2026-12-01", { child_id: "a" }), tz)).toBe(0); // different kids
    const task = { id: "t", kind: "task", category: "payment", title: "Field trip fee", starts_at: null, due_at: zonedToUtc("2026-12-01", "23:59", tz), child_id: null, school_id: "s1" };
    expect(sameThingScore(ev("a", "Field trip", "2026-12-01"), task, tz)).toBe(0); // to-do vs event
  });

  it("clusters several sources into one", () => {
    const groups = clusterSame([
      ev("1", "Early Release", "2026-12-09", { category: "early_dismissal" }),
      ev("2", "Early dismissal 12:30", "2026-12-09", { category: "early_dismissal" }),
      ev("3", "Half day", "2026-12-09", { category: "early_dismissal" }),
      ev("4", "Book Fair", "2026-12-09"),
    ], tz);
    expect(groups[0].map((x) => x.id).sort()).toEqual(["1", "2", "3"]);
    expect(groups).toHaveLength(2);
  });
});

describe("the same party, told five ways (Dec 2026)", () => {
  const kid = { child_id: "everley", school_id: "frey", category: "activity" };
  const at = (d: string, t: string | null) => zonedToUtc(d, t, tz);
  const weekly = { id: "w", kind: "event", title: "1st Grade Holiday Party", starts_at: at("2026-12-16", "08:15"), ends_at: at("2026-12-16", "09:15"), all_day: false, due_at: null, ...kid };
  const chatAllDay = { id: "c1", kind: "event", title: "Class Christmas party – Mrs. Parrish's class", starts_at: at("2026-12-16", null), ends_at: null, all_day: true, due_at: null, ...kid };
  const chatTimed = { id: "c2", kind: "event", title: "Class party", starts_at: at("2026-12-16", "08:15"), ends_at: at("2026-12-16", "09:15"), all_day: false, due_at: null, ...kid };

  it("matches the group-chat repeats to the weekly-update party", () => {
    expect(findDuplicate(chatAllDay, [weekly], tz)).toBe("w");
    expect(findDuplicate(chatTimed, [weekly], tz)).toBe("w");
  });

  it("Pre-K: book exchange & Christmas party = Christmas PJ party at the same time", () => {
    const a = { id: "a", kind: "event", title: "Class book exchange & Christmas party", starts_at: at("2026-12-18", "11:30"), ends_at: null, all_day: false, due_at: null, child_id: "adler", school_id: "sun", category: "activity" };
    const b = { id: "b", kind: "event", title: "Christmas PJ party (brunch)", starts_at: at("2026-12-18", "11:30"), ends_at: at("2026-12-18", "12:15"), all_day: false, due_at: null, child_id: "adler", school_id: "sun", category: "activity" };
    expect(findDuplicate(b, [a], tz)).toBe("a");
  });

  it("but not a different kid's party, another school's, or one at night", () => {
    expect(findDuplicate({ ...chatTimed, child_id: "adler", school_id: "sun" }, [weekly], tz)).toBeNull();
    expect(findDuplicate({ ...chatTimed, child_id: null, school_id: "sun" }, [weekly], tz)).toBeNull();
    expect(findDuplicate({ ...chatTimed, title: "PTA holiday party", starts_at: at("2026-12-16", "18:30"), ends_at: null }, [weekly], tz)).toBeNull();
    expect(similarity("Holiday party", "Winter holiday – no school")).toBe(0);
  });

  it("gift card asks in different words are one to-do", () => {
    const t = (id: string, title: string, due: string | null) => ({ id, kind: "task", category: "teacher_request", title, starts_at: null, ends_at: null, due_at: due ? at(due, "23:59") : null, child_id: "everley", school_id: "frey" });
    const first = t("g", "Send gift card for Mrs. Parrish's group gift", "2026-12-10");
    expect(findDuplicate(t("x", "Contribute to class gift card collection", null), [first], tz)).toBe("g");
    expect(findDuplicate(t("y", "Send gift card contribution (or Venmo/Zelle Allie)", "2026-12-11"), [first], tz)).toBe("g");
    expect(findDuplicate(t("z", "Sign up to contribute to class holiday party", null), [first], tz)).toBeNull();
    expect(findDuplicate(t("s", "Sign up for conference", null), [t("p", "Sign up to bring party supplies", null)], tz)).toBeNull();
  });
});
