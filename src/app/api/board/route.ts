import { NextRequest, NextResponse } from "next/server";
import { EXTRA_LEAGUES } from "@/lib/extra-books";
import { normalizeLeague, refreshBoard } from "@/lib/server/board";
import { extraBooksConfigured } from "@/lib/server/extra-books";
import { judgeFresh } from "@/lib/server/judge";
import { isSameOrigin } from "@/lib/server/same-origin";
import { savedBoard, withBooks } from "@/lib/server/saved-board";
import { loadSlot } from "@/lib/server/slots";
import type { BoardPayload } from "@/lib/types";

/** GET reads the local cache only and never spends credits. */
export async function GET(req: NextRequest) {
  const league = normalizeLeague(req.nextUrl.searchParams.get("league"));
  if (!league) return NextResponse.json({ error: { code: "bad_league", message: "Unsupported league" } }, { status: 400 });
  return NextResponse.json(await withBooks(await savedBoard(league)));
}

/**
 * A league's saved lines after a load, with the load's own word on how it went. What the new lines are
 * worth is kept with their numbers while the two belong together (see lib/readings), and the sportsbooks
 * are asked again about good-looking ones newer than their prices; if that fails the load still stands.
 */
async function afterLoad(league: string, load: Pick<BoardPayload, "usage" | "fromCache" | "note" | "error">) {
  if (!load.fromCache && !load.error) await judgeFresh().catch(() => null);
  const { usage, fromCache, note, error } = load;
  return NextResponse.json(await withBooks({ ...(await savedBoard(league)), usage, fromCache, note, error }));
}

/**
 * POST fetches from the API (spends credits): reload or more for the paid page, or
 * slot / slot-more for one game time's standard lines.
 */
export async function POST(req: NextRequest) {
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: { code: "forbidden", message: "Cross-site request refused" } }, { status: 403 });
  }
  const body = (await req.json().catch(() => ({}))) as {
    league?: string;
    action?: string;
    startsAt?: string;
    reserve?: number;
    force?: boolean;
  };
  const league = normalizeLeague(body.league);
  if (!league) return NextResponse.json({ error: { code: "bad_league", message: "Unsupported league" } }, { status: 400 });
  const reserve = Number.isFinite(body.reserve) ? Math.max(0, Number(body.reserve)) : 10;
  const force = body.force === true;

  if (body.action === "slot" || body.action === "slot-more") {
    if (!extraBooksConfigured() || !EXTRA_LEAGUES.has(league)) {
      return NextResponse.json(
        await withBooks({
          ...(await savedBoard(league)),
          error: {
            code: "no_prices",
            message: `No extra book prices ${league} props, so its lines would load without a fair price. Nothing was spent.`,
          },
        }),
      );
    }
    const startsAt = typeof body.startsAt === "string" ? body.startsAt : "";
    const res = await loadSlot(league, startsAt, body.action === "slot-more" ? "more" : "load", { reserve, force });
    return afterLoad(league, { ...res, fromCache: Boolean(res.error) });
  }

  const action = body.action === "more" ? "more" : "reload";
  return afterLoad(league, await refreshBoard(league, action, { reserve, force }));
}
