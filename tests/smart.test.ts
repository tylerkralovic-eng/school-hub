import { describe, expect, it } from "vitest";
import { gradeKey, gradesMentioned, isOtherGrades, isSignupTask, startAtFor, topicSimilarity } from "@/lib/pipeline/smart";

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
  it("starts a few days before the deadline", () => {
    const due = "2026-12-11T04:59:00.000Z";
    expect(startAtFor(due, 3)).toBe("2026-12-08T04:59:00.000Z");
    expect(startAtFor(due, null, "teacher_request")).toBe("2026-12-08T04:59:00.000Z");
    expect(startAtFor(due, null, "general")).toBe("2026-12-10T04:59:00.000Z");
    expect(startAtFor(null, 3)).toBeNull();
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
