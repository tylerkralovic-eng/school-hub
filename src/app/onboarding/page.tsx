import { redirect } from "next/navigation";
import { VoiceSetup } from "@/components/onboarding/VoiceSetup";
import { features } from "@/lib/env";
import { isSandboxEmail } from "@/lib/sandbox";
import { isSetupPending } from "@/lib/onboarding/setup";
import { getUser } from "@/lib/server/context";

export const metadata = { title: "Let's set up Involved" };
export const maxDuration = 300;

const GMAIL_NOTES: Record<string, string> = {
  denied: "Google didn't connect. You can try again, or skip and add it later.",
  error: "Google didn't connect. Please try again.",
  state_mismatch: "That took a little long. Please try again.",
  scope_missing: "The box that lets Involved read your email wasn't ticked, so nothing could come in. Tap Approve with Google again and tick it.",
  not_configured: "Email connection isn't available here yet. You can still set up.",
};

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ gmail?: string }> }) {
  const { supabase, user } = await getUser();
  if (!user) redirect("/login");
  const { gmail } = await searchParams;
  const { data: m } = await supabase.from("family_members").select("family_id, families(context)").eq("user_id", user.id).maybeSingle();
  if (m && !isSetupPending(m.families?.context)) redirect("/");

  let start: "email" | "family" | "points" = "email";
  let kidNames: string[] = [];
  let gmailEmail: string | null = null;
  if (m) {
    const [{ data: kids }, { data: conn }] = await Promise.all([
      supabase.from("children").select("first_name").eq("family_id", m.family_id).order("created_at"),
      supabase.from("gmail_connections").select("google_email, status").eq("family_id", m.family_id).eq("user_id", user.id).maybeSingle(),
    ]);
    kidNames = (kids ?? []).map((k) => k.first_name);
    gmailEmail = conn?.status === "connected" ? conn.google_email : null;
    // Google said no: offer it again instead of moving on.
    start = gmail && gmail !== "connected" && !gmailEmail && features.gmail() ? "email" : kidNames.length ? "points" : "family";
  }
  const note = gmail && gmail !== "connected" ? GMAIL_NOTES[gmail] ?? GMAIL_NOTES.error : null;
  return <VoiceSetup start={start} gmailReady={features.gmail()} gmailEmail={gmailEmail} gmailNote={note} kidNames={kidNames} sandbox={isSandboxEmail(user.email)} />;
}
