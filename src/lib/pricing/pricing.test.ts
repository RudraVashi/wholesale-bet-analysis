import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { devig, devigMultiplicative, devigPower } from "@/lib/pricing/devig";
import { DEFAULT_FEES, evFromDecimal, kellyFraction, netDecimal } from "@/lib/pricing/ev";
import { fairAtLine, fairPoints, type FairOptions } from "@/lib/pricing/fair";
import { americanToDecimal, decimalToAmerican, americanToProb } from "@/lib/pricing/odds";
import {
  FALLBACK_PAYOUTS,
  entryKelly,
  evaluateEntry,
  findEntry,
  hitDistribution,
  powerCheck,
  rankEntries,
  solveBreakEven,
} from "@/lib/pricing/pickem";
import { priceRow } from "@/lib/pricing/price-row";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import type { PropRow, Quote } from "@/lib/types";

const close = (a: number, b: number, tol = 1e-4) =>
  assert.ok(Math.abs(a - b) <= tol, `${a} not within ${tol} of ${b}`);

function book(bookId: string, side: "over" | "under", line: number, american: number, extra: Partial<Quote> = {}): Quote {
  const decimal = americanToDecimal(american);
  return {
    book: bookId,
    side,
    line,
    sameLine: false,
    american,
    decimal,
    contract: null,
    implied: 1 / decimal,
    stale: false,
    observedAt: "2026-12-11T04:00:00.000Z",
    ...extra,
  };
}

function exch(bookId: string, side: "over" | "under", line: number, contract: number, extra: Partial<Quote> = {}): Quote {
  return {
    book: bookId,
    side,
    line,
    sameLine: false,
    american: null,
    decimal: 1 / contract,
    contract,
    implied: contract,
    stale: false,
    observedAt: "2026-12-11T04:00:00.000Z",
    ...extra,
  };
}

const OPTS: FairOptions = {
  method: "multiplicative",
  weights: { novig: 3, fanduel: 2, betrivers: 1, kalshi: 1, polymarket: 1 },
  includeStale: false,
  allowInterpolation: true,
};

describe("odds", () => {
  it("converts American and decimal both ways", () => {
    close(americanToDecimal(150), 2.5);
    close(americanToDecimal(-120), 1 + 100 / 120);
    assert.equal(decimalToAmerican(2.5), 150);
    assert.equal(decimalToAmerican(1 + 100 / 120), -120);
    close(americanToProb(-110), 110 / 210);
  });
});

describe("devig", () => {
  it("splits a symmetric -110/-110 market 50/50", () => {
    const p = americanToProb(-110);
    const [a, b] = devigMultiplicative([p, p]);
    close(a!, 0.5);
    close(b!, 0.5);
  });
  it("power method sums to one and shades the longshot harder", () => {
    const fav = americanToProb(-200);
    const dog = americanToProb(170);
    const pw = devigPower([fav, dog]);
    close(pw[0]! + pw[1]!, 1, 1e-6);
    const mult = devig([fav, dog], "multiplicative");
    assert.ok(pw[1]! < mult[1]!, "power should give the longshot less than proportional");
  });
});

describe("fair value", () => {
  it("uses the exchange midpoint and weights sharper venues", () => {
    const points = fairPoints(
      [exch("novig", "over", 6.5, 0.53), exch("novig", "under", 6.5, 0.495), book("fanduel", "over", 6.5, -106), book("fanduel", "under", 6.5, -125)],
      OPTS,
    );
    const novig = points.find((p) => p.book === "novig")!;
    close(novig.over, (0.53 + 1 - 0.495) / 2);
    const fair = fairAtLine(points, 6.5, OPTS)!;
    assert.equal(fair.method, "exact");
    assert.deepEqual(new Set(fair.books), new Set(["novig", "fanduel"]));
    assert.ok(fair.over > 0.5 && fair.over < 0.53);
    close(fair.over + fair.under, 1, 1e-9);
  });

  it("skips one-sided, stale and wide-spread prices", () => {
    const points = fairPoints(
      [
        book("fanduel", "over", 6.5, -106),
        book("betrivers", "over", 6.5, -110, { stale: true }),
        book("betrivers", "under", 6.5, -110, { stale: true }),
        exch("kalshi", "over", 6.5, 0.6),
        exch("kalshi", "under", 6.5, 0.6),
      ],
      OPTS,
    );
    assert.equal(points.length, 0);
  });

  it("never counts Polymarket on a player prop", () => {
    const poly = [exch("polymarket", "over", 6.5, 0.47), exch("polymarket", "under", 6.5, 0.56)];
    assert.equal(fairPoints(poly, OPTS).length, 0);
    const novig = [exch("novig", "over", 6.5, 0.53), exch("novig", "under", 6.5, 0.495)];
    const fair = fairAtLine(fairPoints([...poly, ...novig], OPTS), 6.5, OPTS)!;
    assert.deepEqual(fair.books, ["novig"]);
    close(fair.over, (0.53 + 1 - 0.495) / 2);
  });

  it("interpolates between neighbouring lines but never extrapolates", () => {
    const points = fairPoints(
      [exch("novig", "over", 5.5, 0.6), exch("novig", "under", 5.5, 0.42), exch("novig", "over", 7.5, 0.3), exch("novig", "under", 7.5, 0.72)],
      OPTS,
    );
    const mid = fairAtLine(points, 6.5, OPTS)!;
    assert.equal(mid.method, "interpolated");
    assert.ok(mid.over < 0.59 && mid.over > 0.29);
    assert.equal(fairAtLine(points, 8.5, OPTS), null);
    assert.equal(fairAtLine(points, 6.5, { allowInterpolation: false }), null);
  });

  it("prices a whole-number line from its half-point neighbours, pushes removed", () => {
    // P(X ≥ 4) = 0.7, P(X ≥ 5) = 0.5 → P(X = 4) = 0.2, P(over 4 | no push) = 0.5 / 0.8.
    const points = fairPoints(
      [exch("novig", "over", 3.5, 0.71), exch("novig", "under", 3.5, 0.31), exch("novig", "over", 4.5, 0.51), exch("novig", "under", 4.5, 0.51)],
      OPTS,
    );
    const fair = fairAtLine(points, 4, OPTS)!;
    close(fair.over, 0.5 / 0.8);
  });
});

describe("straight-bet EV", () => {
  it("prices a sportsbook bet and Kelly", () => {
    close(evFromDecimal(0.55, 2), 0.1);
    close(kellyFraction(0.55, 2), 0.1);
    assert.equal(kellyFraction(0.4, 2), 0);
  });
  it("adds the Kalshi fee to the contract cost", () => {
    const net = netDecimal(exch("kalshi", "over", 6.5, 0.5), DEFAULT_FEES)!;
    close(net, 1 / (0.5 + 0.07 * 0.25));
  });
});

describe("pick'em entries", () => {
  it("hit distribution sums to one", () => {
    const d = hitDistribution([0.55, 0.6, 0.52, 0.58]);
    close(d.reduce((a, b) => a + b, 0), 1, 1e-12);
    assert.equal(d.length, 5);
  });

  it("solves the published break-evens", () => {
    for (const e of FALLBACK_PAYOUTS.entries) {
      close(solveBreakEven(e), e.breakEven, 2e-4);
    }
  });

  it("returns exactly the stake at break-even", () => {
    const e = findEntry(FALLBACK_PAYOUTS, "flex-6")!;
    close(evaluateEntry(new Array(6).fill(e.breakEven), e).expectedReturn, 1, 1e-3);
  });

  it("Power Kelly matches the closed form", () => {
    const e = findEntry(FALLBACK_PAYOUTS, "power-2")!;
    const dist = hitDistribution([0.6, 0.6]);
    close(entryKelly(dist, e), (0.36 * 3 - 1) / 2, 1e-4);
  });

  it("ranks entry types for a set of legs", () => {
    const ranked = rankEntries([0.6, 0.6, 0.6, 0.6, 0.6], FALLBACK_PAYOUTS);
    assert.equal(ranked.length, 2);
    assert.ok(ranked[0]!.ev >= ranked[1]!.ev);
    assert.ok(ranked[0]!.ev > 0);
  });
});

describe("priceRow", () => {
  const row: PropRow = {
    id: "pp_1",
    league: "NBA",
    player: "Test Player",
    team: "AAA",
    opponent: "BBB",
    stat: "Assists",
    period: "Full game",
    line: 6.5,
    tier: "standard",
    canMore: true,
    canLess: true,
    startsAt: "2026-12-12T01:00:00.000Z",
    observedAt: "2026-12-11T04:00:00.000Z",
    fixtureId: "fx_1",
    playerId: "pl_1",
    matched: true,
    unmatchedReason: null,
    quotes: [
      exch("novig", "over", 6.5, 0.4),
      exch("novig", "under", 6.5, 0.62),
      book("fanduel", "over", 6.5, 140),
      book("fanduel", "under", 6.5, -175),
      book("betrivers", "over", 6.5, 160),
    ],
    api: { noVig: null, novigFair: null },
  };

  it("finds the under edge vs the entry break-even and a +EV straight bet", () => {
    const priced = priceRow(row, DEFAULT_SETTINGS, FALLBACK_PAYOUTS, Date.parse("2026-12-11T05:00:00Z"));
    assert.ok(priced.fair);
    assert.equal(priced.bestLeg?.side, "under");
    assert.ok((priced.bestLeg?.edge ?? 0) > 0);
    assert.equal(priced.started, false);
    // BetRivers +160 on the over is judged only against Novig + FanDuel.
    const br = priced.opportunities.find((o) => o.quote.book === "betrivers");
    assert.ok(br && br.ev > 0);
    assert.ok(!br.fairBooks.includes("betrivers"));
  });

  it("gives goblin and demon legs a fair price but no edge", () => {
    const priced = priceRow({ ...row, tier: "demon", canLess: false }, DEFAULT_SETTINGS, FALLBACK_PAYOUTS, 0);
    assert.equal(priced.breakEven, null);
    assert.equal(priced.legs.length, 1);
    assert.equal(priced.legs[0]!.edge, null);
  });
});

describe("payout check", () => {
  it("says what a Power play needs to pay and whether the app's payout is enough", () => {
    const c = powerCheck([0.6, 0.6], 2.6);
    assert.ok(Math.abs(c.pAll - 0.36) < 1e-12);
    assert.ok(Math.abs(c.worthAt - 1 / 0.36) < 1e-12);
    assert.ok(Math.abs((c.ev ?? 0) - (0.36 * 2.6 - 1)) < 1e-12);
    assert.equal(powerCheck([0.6, 0.6], null).ev, null);
  });
});
