import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { dated, settleSheet } from "@/lib/cheat-sheet";
import { priceSheetRow } from "@/lib/extra-books";
import { sheetAlt } from "@/lib/pricing/trust";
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
  });

  it("checks a standard line at what the desk counts of it, on the More side", () => {
    // The sheet's 62% for More counts as 53%, so a goblin at 70% fits; at 56% it doesn't.
    assert.equal(settleSheet([row(21.5, 0.7), row(26.5, 0.62)])[0]!.fair, sheetAlt(0.7));
    assert.equal(settleSheet([row(21.5, 0.56), row(26.5, 0.62)])[0]!.fair, null);
    // Less at 62% is More at 47%: a demon at 45% is too close to it, one at 32% isn't.
    const less = row(26.5, 0.62, { side: "under" });
    assert.equal(settleSheet([less, row(31.5, 0.45)])[1]!.fair, null);
    assert.equal(settleSheet([less, row(31.5, 0.32)])[1]!.fair, sheetAlt(0.32));
  });

  it("keeps players, stats and games apart", () => {
    const rows = [row(26.5, 0.5), row(19.5, 0.4, { player: "Seth Curry" }), row(19.5, 0.4, { stat: "Pts+Rebs" }), row(19.5, 0.4, { startsAt: "2026-12-19T03:00:00.000Z" })];
    assert.equal(settleSheet(rows), rows);
  });
});

describe("when the list first had a number", () => {
  const at = (minute: number) => `2026-12-16T20:${String(minute).padStart(2, "0")}:00.000Z`;

  it("keeps a number's first time through the readings it's missing from, and starts over when it changes", () => {
    const first = dated([row(26.5, 0.5), row(19.5, 0.8)], {}, at(0));
    assert.deepEqual(first.rows.map((r) => r.since), [at(0), undefined], "goblins and demons aren't dated");
    const gone = dated([], first.seen, at(10));
    const back = dated([row(26.5, 0.52)], gone.seen, at(20));
    assert.equal(back.rows[0]!.since, at(0));
    const moved = dated([row(26.5, 0.5, { line: 24.5 })], back.seen, at(30));
    assert.equal(moved.rows[0]!.since, at(30));
    assert.equal(dated([row(26.5, 0.5)], moved.seen, at(40)).rows[0]!.since, at(40));
  });

  it("forgets a number once its game starts, and takes the next day's for another", () => {
    const { seen } = dated([row(26.5, 0.5)], {}, at(0));
    assert.deepEqual(dated([], seen, "2026-12-17T03:10:00.000Z").seen, {});
    assert.equal(dated([row(26.5, 0.5, { startsAt: "2026-12-18T03:00:00.000Z" })], seen, at(50)).rows[0]!.since, at(50));
  });
});
