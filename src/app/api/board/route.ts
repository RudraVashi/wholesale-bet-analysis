import { NextRequest, NextResponse } from "next/server";
import { normalizeLeague, readBoard, refreshBoard } from "@/lib/server/board";
import { extraBooksConfigured, extraBooksHealth, wantedLeagues, withBookQuotes } from "@/lib/server/extra-books";
import { isSameOrigin } from "@/lib/server/same-origin";
import type { BoardPayload } from "@/lib/types";

/** Adds the extra books' prices to each row's quotes. The saved board stays as the API sent it. */
async function withBooks(p: BoardPayload): Promise<BoardPayload> {
  if (!extraBooksConfigured() || p.rows.length === 0) return p;
  const now = Date.now();
  const [rows, books] = await Promise.all([withBookQuotes(p.rows, now), extraBooksHealth(wantedLeagues(p.rows, now), now)]);
  return { ...p, rows, books };
}

/** GET reads the local cache only and never spends credits. */
export async function GET(req: NextRequest) {
  const league = normalizeLeague(req.nextUrl.searchParams.get("league"));
  if (!league) return NextResponse.json({ error: { code: "bad_league", message: "Unsupported league" } }, { status: 400 });
  return NextResponse.json(await withBooks(await readBoard(league)));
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
  return NextResponse.json(await withBooks(await refreshBoard(league, action, { reserve, force: body.force === true })));
}
