import { describe, expect, it } from "vitest";
import { GET } from "@/app/api/calendar/[token]/route";
import { EVERYTHING, describeFeed, googleAddUrl, inFeed } from "@/lib/calendar/feeds";
import { createAdminClient } from "@/lib/supabase/admin";
import { newUser } from "./helpers";

const kidSchools = new Map([["ev", "frey"], ["ad", "sun"]]);
const it_ = (o: Partial<{ kind: string; category: string; child_id: string | null; school_id: string | null }>) => ({ kind: "event", category: "general", child_id: null, school_id: null, ...o });

describe("what each calendar shows", () => {
  const grandparents = { child_ids: ["ev"], include_todos: false, include_appointments: false };
  it("family calendar shows everything", () => {
    for (const i of [it_({}), it_({ kind: "task" }), it_({ category: "appointment" }), it_({ child_id: "ad" })]) expect(inFeed(i, EVERYTHING, kidSchools)).toBe(true);
  });
  it("one kid: their dates and their school's days off, not the other kid's", () => {
    expect(inFeed(it_({ child_id: "ev" }), grandparents, kidSchools)).toBe(true);
    expect(inFeed(it_({ child_id: "ad" }), grandparents, kidSchools)).toBe(false);
    expect(inFeed(it_({ school_id: "frey", category: "closure" }), grandparents, kidSchools)).toBe(true);
    expect(inFeed(it_({ school_id: "sun", category: "closure" }), grandparents, kidSchools)).toBe(false);
    expect(inFeed(it_({}), grandparents, kidSchools)).toBe(true); // family-wide event
  });
  it("to-dos and appointments can be left out", () => {
    expect(inFeed(it_({ kind: "task", child_id: "ev" }), grandparents, kidSchools)).toBe(false);
    expect(inFeed(it_({ category: "appointment", child_id: "ev" }), grandparents, kidSchools)).toBe(false);
    // A grown-up's appointment never goes to a kid-filtered calendar.
    expect(inFeed(it_({ category: "appointment" }), { ...grandparents, include_appointments: true }, kidSchools)).toBe(false);
  });
  it("Google button opens the add page, in the chosen account", () => {
    const u = googleAddUrl("https://app.example/api/calendar/abc.ics", "me@work.com");
    expect(u).toBe("https://calendar.google.com/calendar/render?cid=webcal%3A%2F%2Fapp.example%2Fapi%2Fcalendar%2Fabc.ics&authuser=me%40work.com");
    expect(googleAddUrl("https://app.example/x.ics")).not.toContain("authuser");
    expect(describeFeed(grandparents, [{ id: "ev", first_name: "Everley" }, { id: "ad", first_name: "Adler" }])).toBe("Everley · events only");
  });
});

describe("calendar links (real database)", () => {
  it("each link serves only its own dates; unknown links are 404", async () => {
    const u = await newUser("cal");
    const fam = (await u.client.rpc("create_family", { p_name: "Cal", p_timezone: "America/New_York", p_display_name: "P" })).data!;
    const db = createAdminClient();
    const ev = (await db.from("children").insert({ family_id: fam, first_name: "Everley" }).select("id").single()).data!.id;
    const ad = (await db.from("children").insert({ family_id: fam, first_name: "Adler" }).select("id").single()).data!.id;
    const soon = (d: number) => new Date(Date.now() + d * 86400_000).toISOString();
    const ins = await db.from("items").insert([
      { family_id: fam, kind: "event", category: "general", title: "Ev field trip", child_id: ev, starts_at: soon(3) },
      { family_id: fam, kind: "event", category: "general", title: "Adler picture day", child_id: ad, starts_at: soon(4) },
      { family_id: fam, kind: "task", category: "permission_form", title: "Ev permission slip", child_id: ev, due_at: soon(2) },
      { family_id: fam, kind: "event", category: "appointment", title: "Ev dentist", child_id: ev, starts_at: soon(5) },
    ]);
    expect(ins.error).toBeNull();
    const feed = (await u.client.from("calendar_feeds").insert({ family_id: fam, name: "Grandma", child_ids: [ev], include_todos: false, include_appointments: false }).select("*").single()).data!;
    const get = async (t: string) => GET(new Request("http://x/"), { params: Promise.resolve({ token: `${t}.ics` }) });
    const ics = await (await get(feed.token)).text();
    expect(ics).toContain("X-WR-CALNAME:Cal · Grandma");
    expect(ics).toContain("Ev field trip");
    for (const hidden of ["Adler picture day", "Ev permission slip", "Ev dentist"]) expect(ics).not.toContain(hidden);
    const { data: fam2 } = await db.from("families").select("calendar_token").eq("id", fam).single();
    const all = await (await get(fam2!.calendar_token)).text();
    for (const shown of ["Ev field trip", "Adler picture day", "Ev permission slip", "Ev dentist"]) expect(all).toContain(shown);
    expect((await db.from("calendar_feeds").select("last_fetched_at").eq("id", feed.id).single()).data!.last_fetched_at).not.toBeNull();
    expect((await get("0".repeat(48))).status).toBe(404);
    // Another family can't see or add to these calendars.
    const other = await newUser("cal2");
    expect((await other.client.from("calendar_feeds").select("id").eq("family_id", fam)).data).toHaveLength(0);
    expect((await other.client.from("calendar_feeds").insert({ family_id: fam, name: "Sneaky" })).error).not.toBeNull();
  });
});
