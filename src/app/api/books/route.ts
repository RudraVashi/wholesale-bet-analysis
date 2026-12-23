import { NextRequest, NextResponse } from "next/server";
import { getCheatSheets } from "@/lib/server/cheat-sheet";
import { extraBooksHealth, wantedLeagues } from "@/lib/server/extra-books";
import { readPrices } from "@/lib/server/pregame";
import { isSameOrigin } from "@/lib/server/same-origin";

/**
 * Extra books (PropLine, ParlayAPI, SportsGameOdds, OddsPapi): GET reports how they stand and spends nothing.
 * POST reads every league the desk has lines for in the next 12 hours that wasn't just read, from
 * their allowances; this app's own pages only.
 */
async function wanted() {
  const cheat = await getCheatSheets();
  return wantedLeagues(cheat.sheets.flatMap((s) => s.rows));
}

export async function GET() {
  return NextResponse.json(await extraBooksHealth(await wanted()), { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: NextRequest) {
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: { code: "forbidden", message: "Cross-site request refused" } }, { status: 403 });
  }
  const w = await wanted();
  await readPrices(w, { manual: true });
  return NextResponse.json(await extraBooksHealth(w), { headers: { "Cache-Control": "no-store" } });
}
