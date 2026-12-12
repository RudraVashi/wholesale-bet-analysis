import { NextRequest, NextResponse } from "next/server";
import { researchLeague } from "@/lib/research";
import { researchLogs } from "@/lib/server/espn";

const MAX_PLAYERS = 80;

/**
 * Two seasons of game logs for the players on a goblin/demon board, from
 * ESPN's public JSON. Free: no PrizePicks API credits.
 * Body: { league: "NBA" | "NFL" | "NHL", players: [{ name, team }] }.
 */
export async function POST(req: NextRequest) {
  let body: { league?: string; players?: { name?: unknown; team?: unknown }[] };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: { code: "bad_body", message: "Send JSON" } }, { status: 400 });
  }
  const league = researchLeague(body.league);
  if (!league) return NextResponse.json({ error: { code: "bad_league", message: "NBA, NFL or NHL only" } }, { status: 400 });
  const players = (Array.isArray(body.players) ? body.players : [])
    .filter((p): p is { name: string; team?: unknown } => typeof p?.name === "string" && p.name.trim().length > 0 && p.name.length <= 80)
    .slice(0, MAX_PLAYERS)
    .map((p) => ({ name: p.name.trim(), team: typeof p.team === "string" ? p.team.slice(0, 8) : null }));
  const results = await researchLogs(league, players);
  return NextResponse.json({ league, fetchedAt: new Date().toISOString(), results });
}
