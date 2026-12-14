import { NextRequest, NextResponse } from "next/server";
import { getCheatSheets } from "@/lib/server/cheat-sheet";
import { extraBooksHealth, refreshExtraBooks, wantedLeagues } from "@/lib/server/extra-books";
import { isSameOrigin } from "@/lib/server/same-origin";

/**
 * Extra books (SportsGameOdds, OddsPapi): GET reports how they stand and spends nothing.
 * POST reads every league the desk has lines for in the next 12 hours that wasn't read in
 * the last 10 minutes, from the month's allowance; this app's own pages only.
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
  await refreshExtraBooks(w, { manual: true });
  return NextResponse.json(await extraBooksHealth(w), { headers: { "Cache-Control": "no-store" } });
}
