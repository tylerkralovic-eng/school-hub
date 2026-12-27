import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { features } from "@/lib/env";
import { authUrl, fakeGoogle } from "@/lib/integrations/gmail";

/**
 * "Continue with Google": one Google approval signs the parent in (Google has verified the
 * email, so no confirmation email) and connects Gmail. ?test=1 makes a separate test account
 * instead (you+testNNNN@…) that still reads the real inbox, for trying setup as a new family.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const test = url.searchParams.get("test") === "1";
  const from = test ? "/signup?test=1" : "/login";
  if (!features.gmail() && !fakeGoogle()) return NextResponse.redirect(new URL(`${from}${test ? "&" : "?"}google=not_configured`, req.url));
  const state = randomBytes(24).toString("base64url");
  const tz = (url.searchParams.get("tz") ?? "").slice(0, 60);
  const nextParam = url.searchParams.get("next") ?? "/";
  const next = nextParam.startsWith("/") && !nextParam.startsWith("//") ? nextParam : "/";
  const res = NextResponse.redirect(
    fakeGoogle() ? new URL(`/api/gmail/callback?state=${state}&code=fake:${encodeURIComponent(url.searchParams.get("fake_email") ?? "parent@example.com")}`, req.url) : authUrl(state, undefined, true),
  );
  const opts = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, maxAge: 600, path: "/api/gmail" };
  res.cookies.set("sh_gmail_state", state, opts);
  res.cookies.set("sh_gmail_next", test ? "signin-test" : "signin", opts);
  res.cookies.set("sh_gmail_meta", JSON.stringify({ tz, next }), opts);
  return res;
}
