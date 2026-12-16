import { sheetLine, type BoardLine } from "@/lib/board-games";
import { candidatesFromBoard, candidatesFromCheatSheet, cheatIndex, mergeCandidates, type PickCandidate } from "@/lib/pick";
import { priceRow } from "@/lib/pricing/price-row";
import type { DeskSettings } from "@/lib/settings";
import type { BoardPayload, CheatSheet, PayoutTable, PropRow } from "@/lib/types";

/**
 * Every priced PrizePicks line the desk knows about, across sports: each saved board page, loaded
 * game time and page bought before games, plus the free cheat sheet, one entry per prop and side
 * (see mergeCandidates). The pages and the check the server makes before games both gather them
 * here, so they judge the same picks the same way. Pure.
 */
export function gatherLines({
  sheets,
  boards,
  settings,
  payouts,
  now,
}: {
  sheets: CheatSheet[];
  boards: Pick<BoardPayload, "rows" | "slots" | "pages" | "health">[];
  settings: DeskSettings;
  payouts: PayoutTable;
  now: number;
}): {
  candidates: PickCandidate[];
  /** Every line by its row id, goblins, demons and unpriced ones included. */
  rows: Map<string, BoardLine>;
} {
  const rows = new Map<string, BoardLine>();
  // A line PrizePicks moved can keep its id: the copy seen last is the one that's up.
  const keep = (l: BoardLine) => {
    const prev = rows.get(l.row.id);
    if (!prev || (l.row.observedAt ?? "") >= (prev.row.observedAt ?? "")) rows.set(l.row.id, l);
  };
  const index = cheatIndex(sheets);
  for (const s of sheets) for (const r of s.rows) keep(sheetLine(r, s, null, now));
  const price = (list: PropRow[], source: "compare" | "slot") =>
    list.map((r) => {
      const p = priceRow(r, settings, payouts, now);
      keep({ ...p, source });
      return p;
    });
  const fromBoards = boards.flatMap((b) => [
    candidatesFromBoard(price(b.rows, "compare"), b.health?.pricesAsOf ?? null, index),
    // Read from PrizePicks alone, so only the extra books price them.
    candidatesFromBoard(price([...(b.slots ?? []), ...(b.pages ?? [])].flatMap((x) => x.rows), "slot"), null, index),
  ]);
  return { candidates: mergeCandidates([...fromBoards, ...sheets.map(candidatesFromCheatSheet)]), rows };
}
