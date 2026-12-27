import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { features } from "@/lib/env";
import { authUrl } from "@/lib/integrations/gmail";
import { getUser } from "@/lib/server/context";

/** Starts Google OAuth. A random state in an httpOnly cookie protects against CSRF. */
export async function GET(req: Request) {
  const { user } = await getUser();
  if (!user) return NextResponse.redirect(new URL("/login", req.url));
  const toSetup = new URL(req.url).searchParams.get("next") === "onboarding";
  if (!features.gmail()) return NextResponse.redirect(new URL(`${toSetup ? "/onboarding" : "/connections"}?gmail=not_configured`, req.url));
  const state = randomBytes(24).toString("base64url");
  const res = NextResponse.redirect(authUrl(state, user.email?.replace(/\+[^@]*@/, "@") ?? undefined));
  const opts = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, maxAge: 600, path: "/api/gmail" };
  res.cookies.set("sh_gmail_state", state, opts);
  if (toSetup) res.cookies.set("sh_gmail_next", "onboarding", opts);
  else res.cookies.delete({ name: "sh_gmail_next", path: "/api/gmail" });
  return res;
}
