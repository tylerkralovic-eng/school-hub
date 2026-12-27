import { describe, expect, it } from "vitest";
import { parseFamily, parseInvite, parseKids, parseMe, parsePlatforms, parseSchool } from "@/lib/onboarding/parse";

describe("built-in answer understanding", () => {
  it("names", () => {
    expect(parseMe("hi, I'm tyler")).toBe("Tyler");
    expect(parseMe("Morgan")).toBe("Morgan");
  });
  it("kids", () => {
    expect(parseKids("Everley and Adler").map((k) => k.first_name)).toEqual(["Everley", "Adler"]);
    expect(parseKids("my kids are everley, adler & june").map((k) => k.first_name)).toEqual(["Everley", "Adler", "June"]);
  });
  it("schools", () => {
    expect(parseSchool("Maple Elementary, 2nd grade, Marietta GA")).toEqual({ school: "Maple Elementary", grade: "2nd grade", town: "Marietta GA" });
    expect(parseSchool("She goes to Little Oaks Preschool in Kennesaw, pre-k")).toMatchObject({ school: "Little Oaks Preschool", grade: "Pre-K", town: "Kennesaw" });
    expect(parseSchool("__none__").school).toBeNull();
  });
  it("platforms with kids and channels", () => {
    const r = parsePlatforms("Remind for Adler, CTLS texts and emails for Everley, Kambu for photos", ["Everley", "Adler"]);
    const remind = r.platforms.find((p) => p.key === "remind")!;
    expect(remind.child_names).toEqual(["Adler"]);
    const ctls = r.platforms.find((p) => p.key === "ctls")!;
    expect(ctls.child_names).toEqual(["Everley"]);
    expect(ctls.channels.sort()).toEqual(["email", "sms"]);
    expect(r.platforms.map((p) => p.key)).toContain("kambu");
    expect(r.channels).toEqual(["email", "sms"]);
  });
  it("invite", () => {
    expect(parseInvite("Morgan, Morgan.K@Email.com")).toEqual({ name: "Morgan", email: "morgan.k@email.com" });
    expect(parseInvite("__none__")).toBeNull();
  });
});

describe("one spoken family answer", () => {
  it("parent, partner, kids, grades and schools", () => {
    expect(parseFamily("I'm Sam. Ava's in 2nd grade at Lincoln Elementary, and Leo's in pre-K at Little Oaks. My husband Chris helps too.")).toEqual({
      me: "Sam", partner: "Chris",
      kids: [
        { first_name: "Ava", grade: "2nd grade", school: "Lincoln Elementary", town: null },
        { first_name: "Leo", grade: "Pre-K", school: "Little Oaks", town: null },
      ],
    });
  });
  it("run-on dictation with spelled-out grades", () => {
    const r = parseFamily("My name is Tyler, my kids are Everley who is in first grade at Frey Elementary and Adler who's in pre-k at Sunbrook Academy");
    expect(r.me).toBe("Tyler");
    expect(r.kids.map((k) => [k.first_name, k.grade, k.school])).toEqual([["Everley", "1st grade", "Frey Elementary"], ["Adler", "Pre-K", "Sunbrook Academy"]]);
  });
  it("towns and daycare", () => {
    const r = parseFamily("I'm Morgan and my wife is Jess. We have Max in kindergarten at Oak Grove Elementary in Marietta and Ruby goes to Little Sprouts daycare");
    expect(r.partner).toBe("Jess");
    expect(r.kids[0]).toEqual({ first_name: "Max", grade: "Kindergarten", school: "Oak Grove Elementary", town: "Marietta" });
    expect(r.kids[1].first_name).toBe("Ruby");
    expect(r.kids[1].school).toMatch(/Little Sprouts/);
  });
  it("terse answers: a lone first name is the parent", () => {
    const r = parseFamily("Tyler. Everley 1st grade Frey Elementary. Adler pre-k Sunbrook.");
    expect(r.me).toBe("Tyler");
    expect(r.kids.map((k) => k.first_name)).toEqual(["Everley", "Adler"]);
  });
});
