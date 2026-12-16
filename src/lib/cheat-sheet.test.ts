import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { settleSheet } from "@/lib/cheat-sheet";
import { priceSheetRow } from "@/lib/extra-books";
import type { CheatRow } from "@/lib/types";

const row = (line: number, fair: number | null, over: Partial<CheatRow> = {}): CheatRow =>
  priceSheetRow(
    {
      section: "goblin_demon",
      adjustedPayout: false,
      league: "NBA",
      player: "Stephen Curry",
      team: "GSW",
      opponent: "PHX",
      startsAt: "2026-12-17T03:00:00.000Z",
      stat: "Points",
      line,
      tier: line < 26.5 ? "goblin" : line > 26.5 ? "demon" : "standard",
      side: "over",
      fair,
      books: ["fanduel", "novig"],
      lastGames: 10,
      lastHits: 6,
      ...over,
    },
    [],
  );

describe("a sheet's prices next to one another", () => {
  it("leaves prices in the right order alone", () => {
    const rows = [row(19.5, 0.8), row(26.5, 0.55), row(31.5, 0.28), row(14.5, null)];
    assert.equal(settleSheet(rows), rows);
  });

  it("takes off a goblin's or demon's price that can't be right next to the standard line's", () => {
    const rows = [row(19.5, 0.5), row(26.5, 0.5), row(31.5, 0.5)];
    const [goblin, standard, demon] = settleSheet(rows);
    assert.deepEqual([goblin!.fair, goblin!.unused, demon!.fair, demon!.unused], [null, "order", null, "order"]);
    assert.deepEqual([goblin!.basis, goblin!.counted, goblin!.se], [undefined, undefined, undefined]);
    assert.equal(standard, rows[1]);
    assert.equal(goblin!.lastHits, 6);
  });

  it("checks a standard line at what the desk counts of it, on the More side", () => {
    // The sheet's 62% for More counts as 53%, so a goblin at 70% fits; at 56% it doesn't.
    assert.equal(settleSheet([row(21.5, 0.7), row(26.5, 0.62)])[0]!.fair, 0.7);
    assert.equal(settleSheet([row(21.5, 0.56), row(26.5, 0.62)])[0]!.fair, null);
    // Less at 62% is More at 47%: a demon at 45% is too close to it, one at 32% isn't.
    const less = row(26.5, 0.62, { side: "under" });
    assert.equal(settleSheet([less, row(31.5, 0.45)])[1]!.fair, null);
    assert.equal(settleSheet([less, row(31.5, 0.32)])[1]!.fair, 0.32);
  });

  it("keeps players, stats and games apart", () => {
    const rows = [row(26.5, 0.5), row(19.5, 0.4, { player: "Seth Curry" }), row(19.5, 0.4, { stat: "Pts+Rebs" }), row(19.5, 0.4, { startsAt: "2026-12-19T03:00:00.000Z" })];
    assert.equal(settleSheet(rows), rows);
  });
});
