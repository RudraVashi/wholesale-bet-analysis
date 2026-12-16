import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fairAtLine, fairPoints, type FairOptions } from "@/lib/pricing/fair";
import { ageShare, isCurrent, stampConfirmed, usableFor } from "@/lib/pricing/fresh";
import { invLogit, logit } from "@/lib/pricing/odds";
import { FALLBACK_PAYOUTS } from "@/lib/pricing/pickem";
import { priceRow } from "@/lib/pricing/price-row";
import { BOOK_SD, COMMON_SD, countedOver, noiseOf, noisePoints, sheetCounted, SHEET_LEAN } from "@/lib/pricing/trust";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import type { PropRow, Quote } from "@/lib/types";

const H = 3600_000;
const MIN = 60_000;
const NOW = Date.parse("2026-12-14T18:00:00.000Z");
const START = "2026-12-15T00:00:00.000Z"; // six hours away

/** A book's two-sided price with this no-vig chance of More and a 4.5% hold. */
function pair(book: string, over: number, line = 24.5, extra: Partial<Quote> = {}): Quote[] {
  const hold = 1.045;
  const q = (side: "over" | "under", p: number): Quote => ({
    book,
    side,
    line,
    sameLine: true,
    american: null,
    decimal: 1 / (p * hold),
    contract: null,
    implied: p * hold,
    stale: false,
    observedAt: "2026-12-14T16:00:00.000Z",
    ...extra,
  });
  return [q("over", over), q("under", 1 - over)];
}

const OPTS: FairOptions = {
  method: "multiplicative",
  weights: { fanduel: 2, draftkings: 2, betmgm: 1, caesars: 1, novig: 3, pinnacle: 3 },
  includeStale: false,
  allowInterpolation: true,
};

const close = (a: number, b: number, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} not within ${tol} of ${b}`);

describe("price age", () => {
  it("holds a price for a third of the time left, between 30 minutes and 3 hours", () => {
    assert.equal(usableFor(NOW, NOW + 12 * H), 3 * H);
    assert.equal(usableFor(NOW, NOW + 6 * H), 2 * H);
    assert.equal(usableFor(NOW, NOW + 20 * MIN), 30 * MIN);
    assert.equal(usableFor(NOW, null), 3 * H);
  });

  it("drops a price once it's too old for the game, and leaves unknown times to the stale flag", () => {
    const fresh = { now: NOW, startsAt: START };
    // Read at 16:30 for a midnight start: good for a third of the 7h30m left, so until 19:00.
    assert.ok(isCurrent(new Date(NOW - 90 * MIN).toISOString(), fresh));
    // Read at 14:40: good for 3 hours (the most), so gone by 17:40.
    assert.ok(!isCurrent(new Date(NOW - 200 * MIN).toISOString(), fresh));
    assert.ok(isCurrent(null, fresh));
    assert.ok(isCurrent(undefined, fresh));
    assert.ok(isCurrent(new Date(NOW - 10 * H).toISOString(), undefined));
  });

  it("says how much of its usable time a price has used up", () => {
    // Read 90 minutes ago for a midnight start: good for 2h30m.
    close(ageShare(new Date(NOW - 90 * MIN).toISOString(), START, NOW)!, 90 / 150);
    assert.equal(ageShare(new Date(NOW).toISOString(), START, NOW), 0);
    assert.equal(ageShare(null, START, NOW), null);
  });

  it("stamps paid-page prices with the page's time, except stale ones", () => {
    const row = { quotes: [...pair("fanduel", 0.55), ...pair("betmgm", 0.5, 24.5, { stale: true })] } as PropRow;
    const [out] = stampConfirmed([row], "2026-12-14T17:00:00.000Z");
    assert.deepEqual(
      out!.quotes.map((q) => q.confirmedAt),
      ["2026-12-14T17:00:00.000Z", "2026-12-14T17:00:00.000Z", null, null],
    );
    // Prices that already carry a time keep it.
    const [again] = stampConfirmed(out ? [out] : [], "2026-12-14T19:00:00.000Z");
    assert.equal(again!.quotes[0]!.confirmedAt, "2026-12-14T17:00:00.000Z");
  });
});

describe("noise in a market chance", () => {
  it("shrinks as more books agree, but never below the error they share", () => {
    const one = noiseOf([{ y: 0.4, w: 2 }]);
    const two = noiseOf([{ y: 0.4, w: 2 }, { y: 0.4, w: 2 }]);
    const six = noiseOf(Array.from({ length: 6 }, () => ({ y: 0.4, w: 2 })));
    const twenty = noiseOf(Array.from({ length: 20 }, () => ({ y: 0.4, w: 2 })));
    close(one, Math.sqrt(BOOK_SD ** 2 + COMMON_SD ** 2));
    assert.ok(one > two && two > six);
    // Books copy each other: past four, more of them stop helping.
    close(six, twenty, 0.005);
    assert.ok(twenty > COMMON_SD);
  });

  it("grows when the books disagree", () => {
    const agree = noiseOf([0.4, 0.41, 0.39, 0.4].map((y) => ({ y, w: 1 })));
    const apart = noiseOf([0.25, 0.55, 0.3, 0.5].map((y) => ({ y, w: 1 })));
    assert.ok(apart > agree * 1.5);
  });

  it("counts one dominant book about once, and adds noise for a read between two numbers", () => {
    const even = noiseOf([{ y: 0.4, w: 1 }, { y: 0.4, w: 1 }, { y: 0.4, w: 1 }]);
    const lopsided = noiseOf([{ y: 0.4, w: 20 }, { y: 0.4, w: 1 }, { y: 0.4, w: 1 }]);
    assert.ok(lopsided > even);
    assert.ok(noiseOf([{ y: 0.4, w: 1 }], { interpolated: true }) > noiseOf([{ y: 0.4, w: 1 }]));
  });

  it("treats a source that averaged several books as that many, without inventing their agreement", () => {
    // One opinion from three books: nothing seen about their spread, so it's assumed.
    const sheet = noiseOf([{ y: 0.4, w: 6, n: 3 }]);
    close(sheet, Math.sqrt(BOOK_SD ** 2 / 3 + COMMON_SD ** 2));
  });

  it("keeps only the part of a sheet-only chance that holds up, both ways from 50%", () => {
    close(sheetCounted(0.5), 0.5);
    close(logit(sheetCounted(0.62)), SHEET_LEAN * logit(0.62), 1e-9);
    close(sheetCounted(0.4), 1 - sheetCounted(0.6));
    // Even a very good-looking sheet line stays short of a 2-pick's break-even.
    // Surer than anything tested counts as the surest tested, so the sheet alone never reaches break-even.
    assert.equal(sheetCounted(0.9), sheetCounted(0.66));
    assert.ok(sheetCounted(0.99) < 0.57735);
    close(sheetCounted(0.62, 1), 0.62);
  });

  it("says it in percentage points", () => {
    close(noisePoints(0.5, 0.08), 0.02);
  });
});

describe("the counted chance", () => {
  it("leaves 50% alone and treats More and Less alike", () => {
    close(countedOver(0.5, 0.08), 0.5);
    close(countedOver(0.42, 0.06), 1 - countedOver(0.58, 0.06));
  });

  it("discounts a line clearing break-even more the noisier its price", () => {
    const several = countedOver(0.6, noiseOf([1, 1, 1, 1].map((w) => ({ y: 0.4, w }))));
    const one = countedOver(0.6, noiseOf([{ y: 0.4, w: 1 }]));
    const far = countedOver(0.6, noiseOf([{ y: 0.4, w: 1 }], { extra: 0.1 ** 2 }));
    assert.ok(several < 0.6 && one < several && far < one);
    // Measured on closing prices: a few tenths for several books, under a point for one, more for a price moved far.
    assert.ok(0.6 - several > 0.0005 && 0.6 - several < 0.005, `several ${several}`);
    assert.ok(0.6 - one > 0.004 && 0.6 - one < 0.011, `one ${one}`);
    assert.ok(0.6 - far > 0.012 && 0.6 - far < 0.035, `far ${far}`);
  });

  it("keeps the order of market chances at equal noise, and keeps real edges", () => {
    let prev = 0;
    for (const p of [0.45, 0.5, 0.55, 0.58, 0.6, 0.65, 0.75]) {
      const c = countedOver(p, 0.06);
      assert.ok(c > prev);
      prev = c;
    }
    // Far from 50% with books agreeing, the heavy tails leave most of it.
    assert.ok(countedOver(0.75, 0.04) > 0.74);
  });
});

describe("consensus", () => {
  it("lets a stray price count for less and names it", () => {
    const quotes = [
      ...pair("fanduel", 0.55),
      ...pair("draftkings", 0.56),
      ...pair("betmgm", 0.55),
      ...pair("caesars", 0.75),
    ];
    const fair = fairAtLine(fairPoints(quotes, OPTS), 24.5, OPTS)!;
    // A plain weighted average (weights 2, 2, 1, 1) would sit near 59.6%.
    const plain = invLogit((2 * logit(0.55) + 2 * logit(0.56) + logit(0.55) + logit(0.75)) / 6);
    assert.ok(plain > 0.585);
    assert.ok(fair.over < 0.575, `consensus ${fair.over}`);
    assert.deepEqual(fair.outliers, ["caesars"]);
    assert.ok(fair.books.includes("caesars"));
  });

  it("averages two prices as they are, since two can't say which is off", () => {
    const fair = fairAtLine(fairPoints([...pair("fanduel", 0.5), ...pair("draftkings", 0.7)], OPTS), 24.5, OPTS)!;
    close(fair.over, invLogit((logit(0.5) + logit(0.7)) / 2), 1e-9);
    assert.deepEqual(fair.outliers, []);
  });

  it("reports more noise when the books disagree and for a read between two numbers", () => {
    const agree = fairAtLine(fairPoints([...pair("fanduel", 0.6), ...pair("draftkings", 0.6), ...pair("novig", 0.6)], OPTS), 24.5, OPTS)!;
    const apart = fairAtLine(fairPoints([...pair("fanduel", 0.52), ...pair("draftkings", 0.68), ...pair("novig", 0.6)], OPTS), 24.5, OPTS)!;
    assert.ok(apart.se > agree.se);
    // Without a tested spread for the stat, a number between two priced ones is read off them.
    const ladder = fairPoints([...pair("fanduel", 0.62, 23.5), ...pair("fanduel", 0.48, 25.5)], OPTS);
    const between = fairAtLine(ladder, 24.5, OPTS)!;
    const single = fairAtLine(fairPoints(pair("fanduel", 0.6), OPTS), 24.5, OPTS)!;
    assert.equal(between.method, "interpolated");
    assert.ok(between.se > single.se);
  });

  it("leaves out prices too old for the game", () => {
    const quotes = [
      ...pair("fanduel", 0.6, 24.5, { confirmedAt: "2026-12-14T17:45:00.000Z" }),
      ...pair("draftkings", 0.5, 24.5, { confirmedAt: "2026-12-14T12:00:00.000Z" }),
    ];
    const all = fairAtLine(fairPoints(quotes, OPTS), 24.5, OPTS)!;
    const fresh = fairAtLine(fairPoints(quotes, { ...OPTS, fresh: { now: NOW, startsAt: START } }), 24.5, OPTS)!;
    assert.deepEqual(all.books.sort(), ["draftkings", "fanduel"]);
    assert.deepEqual(fresh.books, ["fanduel"]);
  });
});

describe("pricing a board row", () => {
  const row = (quotes: Quote[]): PropRow => ({
    id: "pp_9",
    league: "NBA",
    player: "Test Player",
    team: "AAA",
    opponent: "BBB",
    stat: "Points",
    period: "Full game",
    line: 24.5,
    tier: "standard",
    canMore: true,
    canLess: true,
    startsAt: START,
    observedAt: "2026-12-14T17:00:00.000Z",
    fixtureId: null,
    playerId: null,
    matched: true,
    unmatchedReason: null,
    quotes,
    api: { noVig: null, novigFair: null },
  });

  it("judges the edge on the counted chance, and one book counts for less than several", () => {
    const one = priceRow(row(pair("fanduel", 0.6)), DEFAULT_SETTINGS, FALLBACK_PAYOUTS, NOW);
    const many = priceRow(
      row([...pair("fanduel", 0.6), ...pair("draftkings", 0.6), ...pair("betmgm", 0.6), ...pair("caesars", 0.6)]),
      DEFAULT_SETTINGS,
      FALLBACK_PAYOUTS,
      NOW,
    );
    const more = (p: typeof one) => p.legs.find((l) => l.side === "over")!;
    // The desk's default de-vig shades the price a little; both rows get the same market chance.
    close(more(one).fair, 0.6, 0.01);
    close(more(many).fair, more(one).fair, 1e-9);
    assert.ok(more(one).counted < more(many).counted && more(many).counted < more(many).fair);
    close(more(one).edge!, more(one).counted - one.breakEven!, 1e-12);
    close(more(one).counted + one.legs.find((l) => l.side === "under")!.counted, 1, 1e-9);
  });

  it("offers no straight bet on a price too old to still be up", () => {
    const quotes = [
      ...pair("fanduel", 0.6, 24.5, { confirmedAt: "2026-12-14T17:50:00.000Z" }),
      ...pair("draftkings", 0.6, 24.5, { confirmedAt: "2026-12-14T17:50:00.000Z" }),
      ...pair("betmgm", 0.45, 24.5, { confirmedAt: "2026-12-14T11:00:00.000Z" }),
    ];
    const priced = priceRow(row(quotes), DEFAULT_SETTINGS, FALLBACK_PAYOUTS, NOW);
    assert.ok(!priced.fair!.books.includes("betmgm"));
    assert.equal(priced.opportunities.filter((o) => o.quote.book === "betmgm").length, 0);
  });
});
