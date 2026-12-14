import { after, NextRequest, NextResponse } from "next/server";
import { getCheatSheets } from "@/lib/server/cheat-sheet";
import { extraBooksDue, refreshExtraBooks, wantedLeagues } from "@/lib/server/extra-books";
import { isSameOrigin } from "@/lib/server/same-origin";

/**
 * The API's free public cheat sheet, every sport. Keyless: spends no credits.
 * ?fresh=1 (the "Check again" button) reads past the 10-minute cache, at most once a minute.
 * When extra books are set up and a read is due, it runs after this answer is sent;
 * `books.refreshing` tells the page to ask again shortly.
 */
export async function GET(req: NextRequest) {
  const fresh = req.nextUrl.searchParams.get("fresh") === "1";
  const payload = await getCheatSheets(fresh);
  // Only the desk's own pages start a read: another site can't spend the monthly allowance.
  if (isSameOrigin(req) && payload.books) {
    const wanted = wantedLeagues(payload.sheets.flatMap((s) => s.rows));
    if (await extraBooksDue(wanted)) {
      after(() => refreshExtraBooks(wanted));
      payload.books = { ...payload.books, refreshing: true };
    }
  }
  return NextResponse.json(payload, { headers: { "Cache-Control": "no-store" } });
}
