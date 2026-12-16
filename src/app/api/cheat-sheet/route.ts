import { after, NextRequest, NextResponse } from "next/server";
import { getCheatSheets } from "@/lib/server/cheat-sheet";
import { extraBooksDue, refreshExtraBooks, wantedLeagues } from "@/lib/server/extra-books";
import { learnFromFinished } from "@/lib/server/learn";
import { pregameStatus, startPregame } from "@/lib/server/pregame";
import { isSameOrigin } from "@/lib/server/same-origin";

/**
 * The API's free public cheat sheet, every sport. Keyless: spends no credits.
 * ?fresh=1 (the "Check again" button) reads past the 10-minute cache, at most once a minute.
 * When extra books are set up and a read is due, it runs after this answer is sent;
 * `books.refreshing` tells the page to ask again shortly. Then last night's finished games
 * are read and learned from, when that's due (see lib/server/learn). `pregame` is how the check
 * before games stands; asking makes sure its loop is running.
 */
export async function GET(req: NextRequest) {
  const fresh = req.nextUrl.searchParams.get("fresh") === "1";
  const payload = await getCheatSheets(fresh);
  const lines = payload.sheets.flatMap((s) => s.rows);
  startPregame();
  payload.pregame = await pregameStatus(lines);
  // Only the desk's own pages start a read: another site can't spend the monthly allowance.
  if (isSameOrigin(req) && payload.books) {
    const wanted = wantedLeagues(lines);
    const due = await extraBooksDue(wanted);
    if (due) payload.books = { ...payload.books, refreshing: true };
    after(async () => {
      if (due) await refreshExtraBooks(wanted);
      await learnFromFinished();
    });
  }
  return NextResponse.json(payload, { headers: { "Cache-Control": "no-store" } });
}
