import { after, NextRequest, NextResponse } from "next/server";
import { getCheatSheets } from "@/lib/server/cheat-sheet";
import { extraBooksDue, refreshTennis, tennisDue, wantedLeagues } from "@/lib/server/extra-books";
import { judgeFresh, pricesDue } from "@/lib/server/judge";
import { learnFromFinished } from "@/lib/server/learn";
import { lookAgain } from "@/lib/server/look-again";
import { pageWantsBoard, pregameStatus, readBoard, readPrices, startPregame } from "@/lib/server/pregame";
import { isSameOrigin } from "@/lib/server/same-origin";

/**
 * The API's free public cheat sheet, every sport. Keyless: spends no credits.
 * ?fresh=1 (the "Check again" button) reads past the 10-minute cache, at most once a minute.
 * ?now=1 (a page just opened, or come back to) first looks again at the games of the best picks, and at the other apps'
 * lines where they have some: a good one is often gone within minutes.
 * When extra books are set up and a read is due, PrizePicks' whole board is worth another one for
 * whoever's looking, or good-looking picks hang on prices too old for them, it runs after this answer
 * is sent; `books.refreshing` tells the page to ask again shortly. Then last night's finished games are
 * read and learned from, when that's due (see lib/server/learn). `pregame` is how the check before
 * games stands; asking makes sure its loop is running.
 */
export async function GET(req: NextRequest) {
  const fresh = req.nextUrl.searchParams.get("fresh") === "1";
  // Only the desk's own pages start a read: another site can't spend the allowances.
  const own = isSameOrigin(req);
  const late = own && req.nextUrl.searchParams.get("now") === "1" && (await lookAgain());
  const payload = await getCheatSheets(fresh);
  const lines = payload.sheets.flatMap((s) => s.rows);
  startPregame();
  payload.pregame = await pregameStatus(lines);
  if (own && payload.books) {
    const wanted = wantedLeagues(lines);
    const [due, board, tennis, again] = await Promise.all([extraBooksDue(wanted, { watched: true }), pageWantsBoard(lines), tennisDue(lines), pricesDue(payload)]);
    const reads = due || board || tennis || again;
    if (reads || late) payload.books = { ...payload.books, refreshing: true };
    after(async () => {
      // PrizePicks' numbers first: only prices read after a number went up say how good it is.
      if (board) await readBoard();
      // A new board makes its games' prices due as well.
      if (due || board) await readPrices(wanted, { watched: true });
      if (tennis) await refreshTennis(lines);
      if (reads) await judgeFresh();
      await learnFromFinished();
    });
  }
  return NextResponse.json(payload, { headers: { "Cache-Control": "no-store" } });
}
