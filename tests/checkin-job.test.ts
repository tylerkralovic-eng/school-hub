import { describe, expect, it } from "vitest";
import { sendCheckinReminders } from "@/lib/server/checkin-job";
import { createAdminClient } from "@/lib/supabase/admin";
import { newUser } from "./helpers";

describe("pick-up reminder job (real database)", () => {
  it("fires once on a school day after the check-in time, never twice, never when everyone's logged", async () => {
    const db = createAdminClient();
    const { id: userId } = await newUser("checkin");
    const { data: fam } = await db.from("families").insert({ name: "Pickup", timezone: "America/Chicago", created_by: userId }).select("id").single();
    const familyId = fam!.id;
    const { data: kid } = await db.from("children").insert({ family_id: familyId, first_name: "Everley" }).select("id").single();
    await db.from("tracking_systems").insert({ family_id: familyId, child_id: kid!.id, name: "Stars", kind: "levels", levels: [{ key: "white", label: "White", color: "#fff", meaning: "", points: 1 }] });
    // Wednesday 3:10 PM in Chicago (CST = UTC-6)
    const wed = new Date("2026-12-09T21:10:00Z");
    await sendCheckinReminders(db, wed);
    const { data: sent } = await db.from("checkin_sent").select("day").eq("family_id", familyId);
    expect(sent).toEqual([{ day: "2026-12-09" }]);
    await sendCheckinReminders(db, new Date("2026-12-09T21:25:00Z"));
    const { count } = await db.from("checkin_sent").select("day", { count: "exact", head: true }).eq("family_id", familyId);
    expect(count).toBe(1);
    // Before 3 PM, on a weekend, or once everyone's logged: nothing.
    await sendCheckinReminders(db, new Date("2026-12-10T20:00:00Z")); // Thu 2 PM
    await sendCheckinReminders(db, new Date("2026-12-12T21:10:00Z")); // Sat
    await db.from("behavior_entries").insert({ family_id: familyId, child_id: kid!.id, day: "2026-12-11", level_key: "white", points: 1 });
    await sendCheckinReminders(db, new Date("2026-12-11T21:10:00Z")); // Fri, already logged
    const { data: all } = await db.from("checkin_sent").select("day").eq("family_id", familyId);
    expect(all).toEqual([{ day: "2026-12-09" }]);
  });
});
