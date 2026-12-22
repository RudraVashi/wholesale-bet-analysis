import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { researchLeague } from "@/lib/research";
import { playerContexts, type ContextRequest } from "@/lib/server/context";

const Player = z.object({
  league: z.string().max(20),
  player: z.string().min(1).max(80),
  // In tennis these are the two players.
  team: z.string().max(80).nullable(),
  opponent: z.string().max(80).nullable(),
  startsAt: z.string().max(40).nullable(),
});
const Body = z.object({ players: z.array(Player).max(40) });

/**
 * Injury report, player news and tonight's home/away for NBA, NFL and NHL
 * players, from ESPN's public JSON. Free: no PrizePicks credits.
 */
export async function POST(req: NextRequest) {
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: { code: "bad_body", message: "Send players" } }, { status: 400 });
  const reqs: ContextRequest[] = [];
  for (const p of body.data.players) {
    const league = researchLeague(p.league);
    if (league) reqs.push({ league, player: p.player.trim(), team: p.team, opponent: p.opponent, startsAt: p.startsAt });
  }
  const contexts = await playerContexts(reqs);
  return NextResponse.json({ observedAt: new Date().toISOString(), contexts }, { headers: { "Cache-Control": "no-store" } });
}
