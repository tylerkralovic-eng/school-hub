import { describe, expect, it } from "vitest";
import { appointmentQuery, looksLikeAppointment } from "@/lib/integrations/rules";
import { appointmentsOnly } from "@/lib/pipeline/smart";

describe("appointment scan", () => {
  it("searches confirmations, not the whole inbox", () => {
    const q = appointmentQuery(7);
    expect(q).toContain("newer_than:7d");
    expect(q).toContain("-category:promotions");
    expect(q).toContain("subject:(appointment");
    expect(appointmentQuery(60)).toContain("newer_than:60d");
    expect(q).toContain("booking");
    expect(q).toContain("phorest.me");
  });
  it("passes real bookings", () => {
    expect(looksLikeAppointment({ subject: "Appointment reminder", text: "Adler has a cleaning on Tue Dec 15 at 3:30 PM with Dr. Lee." })).toBe(true);
    expect(looksLikeAppointment({ subject: "You're scheduled!", text: "Swim lesson Saturday 9am" })).toBe(true);
  });
  it("skips junk and mail with no time", () => {
    expect(looksLikeAppointment({ subject: "Your order has shipped", text: "Delivery appointment 2pm" })).toBe(false);
    expect(looksLikeAppointment({ subject: "Book your appointment today!", text: "20% off this week" })).toBe(false);
    expect(looksLikeAppointment({ subject: "Weekly newsletter", text: "Schedule a visit soon at 10:00" })).toBe(false);
  });
  it("keeps only booked appointments and strips free text", () => {
    const base = { details: "Follow-up for ear infection", evidence: "ear infection", starts_at: "2026-12-15T20:30:00Z", confirmed: false };
    const out = appointmentsOnly([
      { ...base, kind: "event", category: "appointment" },
      { ...base, kind: "event", category: "general", confirmed: true },
      { ...base, kind: "task", category: "payment" },
      { ...base, kind: "event", category: "appointment", starts_at: null },
      // A salon booking the AI labeled "general", not confirmed: still a booking.
      { ...base, kind: "event", category: "general", confirmed: false },
    ]);
    expect(out).toHaveLength(3);
    expect(out.every((d) => d.confirmed)).toBe(true);
    expect(out.every((d) => d.details === null && d.evidence === null && d.category === "appointment")).toBe(true);
  });
});
