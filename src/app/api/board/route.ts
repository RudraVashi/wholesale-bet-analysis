import { NextRequest, NextResponse } from "next/server";
import { EXTRA_LEAGUES } from "@/lib/extra-books";
import { normalizeLeague, readBoard, refreshBoard } from "@/lib/server/board";
import { extraBooksConfigured, extraBooksHealth, wantedLeagues, withBookQuotes } from "@/lib/server/extra-books";
import { priceOptions } from "@/lib/server/learn";
import { isSameOrigin } from "@/lib/server/same-origin";
import { loadSlot, readSlots } from "@/lib/server/slots";
import type { BoardPayload } from "@/lib/types";

/**
 * Adds the extra books' prices to every row's quotes, the paid page's and each game time's,
 * and what the desk has learned about moving prices between numbers. The saved rows stay as
 * the API sent them.
 */
async function withBooks(p: BoardPayload): Promise<BoardPayload> {
  if (!extraBooksConfigured()) return p;
  const now = Date.now();
  const slots = p.slots ?? [];
  const all = [...p.rows, ...slots.flatMap((s) => s.rows)];
  const [priced, books] = await Promise.all([
    all.length ? priceOptions().then((opts) => withBookQuotes(all, opts, now)) : Promise.resolve(all),
    extraBooksHealth(wantedLeagues(all, now), now),
  ]);
  let i = p.rows.length;
  return {
    ...p,
    rows: priced.slice(0, i),
    slots: slots.map((s) => {
      const rows = priced.slice(i, i + s.rows.length);
      i += s.rows.length;
      return { ...s, rows };
    }),
    books,
  };
}

async function saved(league: string): Promise<BoardPayload> {
  const [board, slots] = await Promise.all([readBoard(league), readSlots(league)]);
  return { ...board, slots };
}

/** GET reads the local cache only and never spends credits. */
export async function GET(req: NextRequest) {
  const league = normalizeLeague(req.nextUrl.searchParams.get("league"));
  if (!league) return NextResponse.json({ error: { code: "bad_league", message: "Unsupported league" } }, { status: 400 });
  return NextResponse.json(await withBooks(await saved(league)));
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
    const base = await saved(league);
    if (!extraBooksConfigured() || !EXTRA_LEAGUES.has(league)) {
      return NextResponse.json(
        await withBooks({
          ...base,
          error: {
            code: "no_prices",
            message: `No extra book prices ${league} props, so its lines would load without a fair price. Nothing was spent.`,
          },
        }),
      );
    }
    const startsAt = typeof body.startsAt === "string" ? body.startsAt : "";
    const res = await loadSlot(league, startsAt, body.action === "slot-more" ? "more" : "load", { reserve, force });
    return NextResponse.json(
      await withBooks({
        ...base,
        slots: res.slots,
        usage: res.usage,
        fromCache: Boolean(res.error),
        note: res.note,
        error: res.error,
      }),
    );
  }

  const action = body.action === "more" ? "more" : "reload";
  const board = await refreshBoard(league, action, { reserve, force });
  return NextResponse.json(await withBooks({ ...board, slots: await readSlots(league) }));
}
