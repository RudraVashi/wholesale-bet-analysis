import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { recentGames } from "@/lib/server/espn";

const Ask = z.object({
  league: z.string().max(20),
  player: z.string().trim().min(1).max(80),
  // In tennis it's the player.
  team: z.string().max(80).nullable(),
  stat: z.string().min(1).max(60),
  startsAt: z.string().max(40).nullable(),
});
const Body = z.object({ asks: z.array(Ask).max(600) });

/**
 * What players did in their last games, counted from ESPN's box scores: one answer per player and
 * stat, by recentKey. Free: no PrizePicks API credits.
 */
export async function POST(req: NextRequest) {
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: { code: "bad_body", message: "Send up to 600 asks" } }, { status: 400 });
  return NextResponse.json({ recent: await recentGames(body.data.asks) }, { headers: { "Cache-Control": "no-store" } });
}
