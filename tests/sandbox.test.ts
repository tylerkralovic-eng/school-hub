import { describe, expect, it } from "vitest";
import { dayPoints, isGoodDay } from "@/lib/behavior";
import { isSandboxEmail } from "@/lib/sandbox";

describe("sandbox emails", () => {
  it("only plus-addressed test emails", () => {
    expect(isSandboxEmail("tyler+test1@gmail.com")).toBe(true);
    expect(isSandboxEmail("a+demo@x.com")).toBe(true);
    expect(isSandboxEmail("a+news@x.com")).toBe(false);
    expect(isSandboxEmail("test@x.com")).toBe(false);
    expect(isSandboxEmail(null)).toBe(false);
  });
});

describe("day points: school × home + bonus", () => {
  it("keeps school points on a good evening", () => expect(dayPoints(3, true, 0)).toBe(3));
  it("not answered yet counts like good", () => expect(dayPoints(3, null)).toBe(3));
  it("a rough evening forfeits positive school points", () => expect(dayPoints(3, false, 0)).toBe(0));
  it("never softens a bad school day", () => expect(dayPoints(-2, false, 0)).toBe(-2));
  it("adds bonus", () => expect(dayPoints(3, false, 2)).toBe(2));
  it("home-only day", () => expect(dayPoints(null, true, 5)).toBe(5));
  it("rough evening spoils a star day for streaks", () => {
    const s = { kind: "levels", levels: [{ key: "w" }, { key: "g" }, { key: "y" }, { key: "r" }], count_max: null } as never;
    expect(isGoodDay(s, { level_key: "w", count: null })).toBe(true);
    expect(isGoodDay(s, { level_key: "w", count: null, home_ok: false })).toBe(false);
  });
});
