import { describe, expect, it } from "vitest";
import { gradeKey, gradesMentioned, isOtherGrades, isSignupTask, looksOptional, startAtFor, topicSimilarity } from "@/lib/pipeline/smart";
import { isTaskNow, isTaskVisible, taskOrder } from "@/lib/tasks";

describe("grade filtering", () => {
  it("reads grade names", () => {
    expect(gradeKey("1")).toBe("1");
    expect(gradeKey("1st")).toBe("1");
    expect(gradeKey("First grade")).toBe("1");
    expect(gradeKey("Pre-K")).toBe("prek");
    expect(gradeKey("K")).toBe("k");
    expect(gradeKey("Kindergarten")).toBe("k");
    expect(gradeKey(null)).toBeNull();
  });
  it("finds grades in titles", () => {
    expect([...gradesMentioned("Holiday Shop – 2nd & 3rd grade")].sort()).toEqual(["2", "3"]);
    expect([...gradesMentioned("Holiday Shop – 4th and 5th graders")].sort()).toEqual(["4", "5"]);
    expect([...gradesMentioned("Everley's shopping day (K & 1st grade)")].sort()).toEqual(["1", "k"]);
    expect([...gradesMentioned("Field trip for grades 3-5")].sort()).toEqual(["3", "4", "5"]);
    expect(gradesMentioned("Holiday Shop makeup days").size).toBe(0);
  });
  it("skips only other grades' items", () => {
    const kids = ["1", "Pre-K"];
    expect(isOtherGrades("Holiday Shop – 2nd & 3rd grade", kids)).toBe(true);
    expect(isOtherGrades("Holiday Shop – 4th & 5th grade", kids)).toBe(true);
    expect(isOtherGrades("Holiday Shop – K & 1st grade", kids)).toBe(false);
    expect(isOtherGrades("Holiday Shop makeup days", kids)).toBe(false);
    expect(isOtherGrades("Holiday Shop – 2nd & 3rd grade", ["1", null])).toBe(false); // unknown grade: keep
  });
});

describe("to-do lead time", () => {
  it("goes on the list as soon as it arrives, up to 30 days ahead", () => {
    const due = "2026-12-11T04:59:00.000Z";
    expect(startAtFor(due)).toBe("2026-11-11T04:59:00.000Z");
    expect(startAtFor(due)).toBe("2026-11-11T04:59:00.000Z");
    expect(startAtFor(null)).toBeNull();
    // Gift card due Friday, heard about Monday → on the list Monday, not Thursday.
    const monday = new Date("2026-12-07T15:00:00Z");
    expect(isTaskVisible({ due_at: due, start_at: startAtFor(due) }, monday)).toBe(true);
    expect(isTaskVisible({ due_at: null, start_at: null }, monday)).toBe(true); // undated: until done
    expect(isTaskVisible({ due_at: "2027-03-15T04:59:00Z", start_at: startAtFor("2027-03-15T04:59:00Z") }, monday)).toBe(false);
  });

  it("turns urgent a few days out; stars always, optional never", () => {
    const startToday = "2026-12-07T05:00:00.000Z";
    const now = new Date("2026-12-07T15:00:00Z");
    const friday = "2026-12-11T04:59:00.000Z"; // end of Thursday Dec 10 local
    expect(isTaskNow({ due_at: friday, category: "teacher_request" }, now, startToday)).toBe(true); // buy something: 4 days
    expect(isTaskNow({ due_at: friday, category: "general" }, now, startToday)).toBe(false);
    expect(isTaskNow({ due_at: friday, category: "general", priority: true }, now, startToday)).toBe(true);
    expect(isTaskNow({ due_at: null, priority: true }, now, startToday)).toBe(true);
    expect(isTaskNow({ due_at: "2026-12-06T05:00:00Z", optional: true }, now, startToday)).toBe(false);
  });

  it("sorts starred first, then soonest, undated last", () => {
    const list = [{ due_at: null }, { due_at: "2026-12-20" }, { due_at: "2026-12-10" }, { due_at: "2026-12-30", priority: true }];
    expect(list.sort(taskOrder).map((t) => t.due_at)).toEqual(["2026-12-30", "2026-12-10", "2026-12-20", null]);
  });
});

describe("optional vs must-do", () => {
  it("spots voluntary asks", () => {
    expect(looksOptional({ title: "Angel Tree & Toy Drive donations due" })).toBe(true);
    expect(looksOptional({ title: "Frey Pawliday Drive for sheltered animals" })).toBe(true);
    expect(looksOptional({ title: "Optional: donate items for Christmas party" })).toBe(true);
    expect(looksOptional({ title: "Send gift card for Mrs. Parrish's group gift" })).toBe(false);
    expect(looksOptional({ title: "Sign Safe Rider form in Edulog app", category: "permission_form" })).toBe(false);
    expect(looksOptional({ title: "Dentist – Adler", category: "appointment" })).toBe(false);
  });
});

describe("sign-ups", () => {
  it("matches a sign-up to-do with the booked slot", () => {
    expect(isSignupTask("Sign up for parent-teacher conference slot")).toBe(true);
    expect(isSignupTask("Send gift card")).toBe(false);
    expect(topicSimilarity("Sign up for parent-teacher conference", "Parent-teacher conference – Adler (by phone)")).toBeGreaterThanOrEqual(0.5);
    expect(topicSimilarity("Sign up to volunteer at book fair", "Parent-teacher conference – Adler")).toBeLessThan(0.5);
  });
});
