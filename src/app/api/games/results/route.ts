import { NextRequest, NextResponse } from "next/server";
import { gameLeague } from "@/lib/gamelines";
import { getGameResults } from "@/lib/server/gamelines";

const MAX_IDS = 30;

/**
 * Final scores for saved game-line combos, from Kalshi's settled markets.
 * Free: no PrizePicks API credits. ids are game ids (league|date|away|home), comma-separated.
 */
export async function GET(req: NextRequest) {
  const info = gameLeague(req.nextUrl.searchParams.get("league"));
  if (!info) return NextResponse.json({ error: { code: "bad_league", message: "Unsupported league" } }, { status: 400 });
  const ids = (req.nextUrl.searchParams.get("ids") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.startsWith(`${info.id}|`))
    .slice(0, MAX_IDS);
  return NextResponse.json({ league: info.id, results: await getGameResults(info, ids) });
}
