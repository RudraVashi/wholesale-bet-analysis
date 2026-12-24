import { availabilityFinder, withAvailability, type Availability, type AvailabilityReport, type Who } from "@/lib/availability";
import { settleSheet } from "@/lib/cheat-sheet";
import { findPrices, priceSheetRow, type ExtraFeed, type ExtraIndex, type PriceOptions } from "@/lib/extra-books";
import { namesIn, teamIndex, withBoard, type FullBoard } from "@/lib/full-board";
import type { PickCandidate } from "@/lib/pick";
import { judgeAll, type Bars, type Judged } from "@/lib/plain";
import { sheetWithReadings, worthKey, worthWhenSeen, type Readings, type Worths } from "@/lib/readings";
import { withSides, type Shown, type Yours } from "@/lib/shown";
import type { CheatSheet } from "@/lib/types";

/**
 * What the desk makes of one moment: PrizePicks' lines and the sportsbooks' prices as they were then, put together and
 * judged. The pages, the check before games and a replay of the price log (see lib/replay) all come through here, so
 * what an idea is tried on is what the desk really does. Pure.
 */

/** Every list with the rest of PrizePicks' board, priced by the sportsbooks where they price the stat, and each player's numbers checked against one another. */
export function pricedSheets(
  sheets: CheatSheet[],
  { board, feeds, index, readings, opts, now }: { board: FullBoard; feeds: ExtraFeed[]; index: ExtraIndex | null; readings: Readings; opts: PriceOptions; now: number },
): CheatSheet[] {
  const [teams, named] = [teamIndex(feeds), namesIn(sheets.flatMap((s) => s.rows))];
  return sheets.map((sheet) => {
    const all = withBoard(sheet, board, teams, named, now);
    return {
      ...all,
      rows: settleSheet(
        sheetWithReadings(all.rows, readings, all.generatedAt ?? all.fetchedAt).map((r) => priceSheetRow(r, index ? findPrices(index, r) : [], opts)),
        opts.spreads,
      ),
    };
  });
}

/** What each line was worth when PrizePicks was seen with its number, to tell one left behind from one changed since. */
export const withWas = (sheet: CheatSheet, worths: Worths): CheatSheet => ({
  ...sheet,
  rows: sheet.rows.map((r) => {
    const was = r.tier === "standard" ? worthWhenSeen(worths, worthKey(r), r.seenAt ?? sheet.generatedAt ?? sheet.fetchedAt) : null;
    return was == null ? r : { ...r, was };
  }),
});

/** The lines on the side to show, with who may not play, and what the desk says of each. */
export function judgedLines(
  lines: PickCandidate[],
  { shown, yours, reports, bars, now }: { shown: Shown | undefined; yours: Yours; reports: AvailabilityReport[]; bars: Bars; now: number },
): { know: (p: Who) => Availability; candidates: PickCandidate[]; judged: Judged[] } {
  const know = availabilityFinder(reports);
  const candidates = withAvailability(withSides(lines, shown, yours), know);
  return { know, candidates, judged: judgeAll(candidates, bars, now) };
}
