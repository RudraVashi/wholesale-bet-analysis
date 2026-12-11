import { NextRequest, NextResponse } from "next/server";
import { normalizeLeague, readBoard, refreshBoard } from "@/lib/server/board";
import { isSameOrigin } from "@/lib/server/same-origin";

/** GET reads the local cache only and never spends credits. */
export async function GET(req: NextRequest) {
  const league = normalizeLeague(req.nextUrl.searchParams.get("league"));
  if (!league) return NextResponse.json({ error: { code: "bad_league", message: "Unsupported league" } }, { status: 400 });
  return NextResponse.json(await readBoard(league));
}

/** POST fetches from the API (spends credits). */
export async function POST(req: NextRequest) {
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: { code: "forbidden", message: "Cross-site request refused" } }, { status: 403 });
  }
  const body = (await req.json().catch(() => ({}))) as {
    league?: string;
    action?: string;
    reserve?: number;
    force?: boolean;
  };
  const league = normalizeLeague(body.league);
  if (!league) return NextResponse.json({ error: { code: "bad_league", message: "Unsupported league" } }, { status: 400 });
  const action = body.action === "more" ? "more" : "reload";
  const reserve = Number.isFinite(body.reserve) ? Math.max(0, Number(body.reserve)) : 10;
  return NextResponse.json(await refreshBoard(league, action, { reserve, force: body.force === true }));
}
