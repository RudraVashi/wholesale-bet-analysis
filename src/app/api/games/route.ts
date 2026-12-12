import { NextRequest, NextResponse } from "next/server";
import { gameLeague } from "@/lib/gamelines";
import { getGameBoard } from "@/lib/server/gamelines";

/** Game-winner prices from Kalshi and Polymarket. Free: no PrizePicks API credits. */
export async function GET(req: NextRequest) {
  const info = gameLeague(req.nextUrl.searchParams.get("league"));
  if (!info) return NextResponse.json({ error: { code: "bad_league", message: "Unsupported league" } }, { status: 400 });
  return NextResponse.json(await getGameBoard(info, req.nextUrl.searchParams.get("fresh") === "1"));
}
