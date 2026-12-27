import { NextResponse } from "next/server";
import { z } from "zod";
import { getUser } from "@/lib/server/context";
import { researchForUser } from "@/lib/server/setup-research";

export const maxDuration = 120;

const Body = z.object({ school: z.string().trim().min(2).max(160), town: z.string().max(80).nullable(), grade: z.string().max(30).nullable(), tz: z.string().max(60) });

/**
 * School lookup during setup. A route, not a server action, on purpose: server actions from one
 * page run one at a time, so a slow lookup would freeze every other button until it finished.
 */
export async function POST(req: Request) {
  const { user } = await getUser();
  if (!user) return NextResponse.json({ error: "Sign in" }, { status: 401 });
  const b = Body.safeParse(await req.json().catch(() => null));
  if (!b.success) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  return NextResponse.json(await researchForUser(user.id, b.data.school, b.data.town, b.data.grade, b.data.tz));
}
