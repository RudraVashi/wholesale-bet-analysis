import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  comboMath,
  comboResult,
  gradeLeg,
  gameFair,
  gameFromKalshi,
  gameLeague,
  kalshiCode,
  kalshiDate,
  ladderAbove,
  ladderMedian,
  legChance,
  mainLine,
  makeLadder,
  spreadLadder,
  totalLadder,
  legEv,
  parsePayout,
  polySlug,
  polyTime,
  quoteFromPoly,
  weakestLeg,
  withPoly,
  type KalshiEvent,
} from "@/lib/gamelines";

const close = (a: number | null, b: number, tol = 1e-6) => assert.ok(a != null && Math.abs(a - b) <= tol, `${a} != ${b}`);

/** Charlotte at Washington as Kalshi listed it on Dec 12, 2026. */
const CHA_WAS: KalshiEvent = {
  event_ticker: "KXNBAGAME-26DEC12CHAWAS",
  markets: [
    {
      ticker: "KXNBAGAME-26DEC12CHAWAS-CHA",
      yes_sub_title: "Charlotte",
      yes_bid_dollars: "0.4900",
      yes_ask_dollars: "0.5000",
      volume_fp: "54849.76",
      expected_expiration_time: "2026-12-13T03:00:00Z",
    },
    {
      ticker: "KXNBAGAME-26DEC12CHAWAS-WAS",
      yes_sub_title: "Washington",
      yes_bid_dollars: "0.5000",
      yes_ask_dollars: "0.5100",
      volume_fp: "44757.54",
      expected_expiration_time: "2026-12-13T03:00:00Z",
    },
  ],
};

describe("game lines", () => {
  it("reads a Kalshi game: away team first, no-vig midpoint, start from the settle time", () => {
    assert.equal(kalshiDate("26DEC12"), "2026-12-12");
    assert.equal(kalshiDate("26XYZ12"), null);
    const g = gameFromKalshi(CHA_WAS, "NBA")!;
    assert.equal(g.id, "NBA|2026-12-12|CHA|WAS");
    assert.equal(g.away.name, "Charlotte");
    assert.equal(g.home.code, "WAS");
    assert.equal(g.startsAt, "2026-12-13T00:00:00.000Z");
    assert.equal(g.startExact, false);
    close(g.quotes[0]!.away, 0.495 / (0.495 + 0.505));
    // Markets listed in the other order still find the away team.
    const flipped = gameFromKalshi({ ...CHA_WAS, markets: [...CHA_WAS.markets!].reverse() }, "NBA")!;
    assert.equal(flipped.away.code, "CHA");
  });

  it("skips quotes with a spread over 15 cents and falls back to the other side", () => {
    const wide = structuredClone(CHA_WAS);
    wide.markets![0]!.yes_bid_dollars = "0.20";
    wide.markets![0]!.yes_ask_dollars = "0.60";
    const g = gameFromKalshi(wide, "NBA")!;
    close(g.quotes[0]!.away, 1 - 0.505);
    const dead = structuredClone(wide);
    dead.markets![1]!.yes_bid_dollars = "0";
    assert.equal(gameFromKalshi(dead, "NBA")!.quotes.length, 0);
  });

  it("matches Polymarket by slug, with aliases, and takes its exact start time", () => {
    const nba = gameLeague("nba")!;
    const g = gameFromKalshi(CHA_WAS, "NBA")!;
    assert.equal(polySlug(nba, g), "nba-cha-was-2026-12-12");
    assert.equal(polySlug(gameLeague("NHL")!, { ...g, away: { code: "VGK", name: "" } }), "nhl-las-was-2026-12-12");
    assert.equal(polySlug(gameLeague("CBB")!, g), null);
    assert.equal(polyTime("2026-12-13 00:00:00+00"), "2026-12-13T00:00:00.000Z");

    const p = quoteFromPoly({ bestBid: 0.48, bestAsk: 0.49, gameStartTime: "2026-12-13 00:10:00+00", sportsMarketType: "moneyline" })!;
    const both = withPoly(g, p);
    assert.equal(both.quotes.length, 2);
    assert.equal(both.startsAt, "2026-12-13T00:10:00.000Z");
    assert.equal(both.startExact, true);
    // A quote that disagrees by more than 15 points is the wrong way round: left out.
    const wrong = quoteFromPoly({ bestBid: 0.8, bestAsk: 0.81 })!;
    assert.equal(withPoly(g, wrong).quotes.length, 1);
    assert.equal(quoteFromPoly({ bestBid: 0.4, bestAsk: 0.41, closed: true }), null);
    assert.equal(quoteFromPoly({ bestBid: 0.4, bestAsk: 0.41, sportsMarketType: "spreads" }), null);
  });

  it("averages venues by weight and reports how far apart they are", () => {
    const g = withPoly(gameFromKalshi(CHA_WAS, "NBA")!, quoteFromPoly({ bestBid: 0.48, bestAsk: 0.49 })!);
    const f = gameFair(g)!;
    const kalshi = 0.495 / (0.495 + 0.505);
    close(f.away, (kalshi + 0.485) / 2);
    close(f.home, 1 - f.away);
    close(f.gap, kalshi - 0.485);
    close(gameFair(g, { polymarket: 0 })!.away, kalshi);
    assert.equal(gameFair({ ...g, quotes: [] }), null);
  });

  it("reads payouts the way apps show them", () => {
    close(parsePayout("1.96x"), 1.96);
    close(parsePayout(" 29.4 x "), 29.4);
    close(parsePayout("x2.32"), 2.32);
    close(parsePayout("+150"), 2.5);
    close(parsePayout("150"), 2.5);
    close(parsePayout("-110"), 1 + 100 / 110);
    close(parsePayout("51¢"), 100 / 51);
    close(parsePayout("51c"), 100 / 51);
    close(parsePayout("$0.51"), 1 / 0.51);
    close(parsePayout(".51"), 1 / 0.51);
    for (const bad of ["", "abc", "1", "0.5x", "-50", "0c", "100c"]) assert.equal(parsePayout(bad), null, bad);
  });

  it("prices the Dec 12 FanDuel Predicts 5-leg combo", () => {
    // Market chances from Kalshi that night; payouts as the app showed them.
    const legs = [
      { fair: 0.505, payout: 1.96 }, // Wizards
      { fair: 0.418, payout: 2.32 }, // Magic
      { fair: 0.435, payout: 2.27 }, // Warriors
      { fair: 0.533, payout: 1.85 }, // Timberwolves
      { fair: 0.662, payout: 1.49 }, // Nuggets
    ];
    close(legEv(0.505, 1.96), -0.0102);
    const m = comboMath(legs, 29.4);
    const hit = 0.505 * 0.418 * 0.435 * 0.533 * 0.662;
    close(m.hitAll, hit);
    close(m.fairPayout, 1 / hit);
    close(m.legProduct, 1.96 * 2.32 * 2.27 * 1.85 * 1.49);
    close(m.ev, hit * 29.4 - 1);
    assert.ok(m.ev! < 0);
    close(m.comboBoost, 29.4 / (1.96 * 2.32 * 2.27 * 1.85 * 1.49) - 1);

    // Without the combo payout typed in, the legs multiplied are used.
    close(comboMath(legs, null).payout, m.legProduct!);
    // Missing a leg payout: no EV until the combo payout is known.
    assert.equal(comboMath([{ fair: 0.5, payout: null }, { fair: 0.5, payout: 2 }], null).ev, null);
    assert.equal(comboMath([], 3).ev, null);

    // The Magic leg is priced furthest against you; dropping it helps.
    const weak = weakestLeg(legs, m.comboBoost)!;
    assert.equal(weak.index, 1);
    assert.ok(weak.evWithout > m.ev!);
  });
});

describe("spreads and totals", () => {
  const mk = (suffix: string, strike: number, bid: number, ask: number) => ({
    ticker: `KXNBASPREAD-26DEC12LALAC-${suffix}`,
    floor_strike: strike,
    yes_bid_dollars: String(bid),
    yes_ask_dollars: String(ask),
  });
  // LA at LAC (two codes where one starts the other). LAC is home and favored.
  const event: KalshiEvent = {
    event_ticker: "KXNBASPREAD-26DEC12LALAC",
    markets: [
      mk("LAC2", 1.5, 0.6, 0.62),
      mk("LAC4", 3.5, 0.52, 0.54),
      mk("LAC6", 5.5, 0.44, 0.46),
      mk("LAC8", 7.5, 0.34, 0.36),
      mk("LA2", 1.5, 0.3, 0.32),
      mk("LA4", 3.5, 0.24, 0.26),
      mk("LAC10", 9.5, 0.4, 0.42), // out of order on a thin market: smoothed
    ],
  };
  const g = { away: { code: "LA", name: "LA" }, home: { code: "LAC", name: "LAC" } };
  const spread = spreadLadder(event, g, 0.65)!;

  it("reads both teams' markets onto one home-margin ladder", () => {
    const xs = spread.points.map((p) => p.x);
    assert.deepEqual(xs, [-3.5, -1.5, -0.5, 0.5, 1.5, 3.5, 5.5, 7.5, 9.5]);
    close(ladderAbove(spread, -3.5), 0.75); // LA by 4+ is 25%
    close(ladderAbove(spread, 1.5), 0.61);
    // Never rises with x.
    for (let i = 1; i < spread.points.length; i += 1) assert.ok(spread.points[i]!.p <= spread.points[i - 1]!.p);
    close(ladderAbove(spread, 7.5), 0.38); // 35% and 41% pooled
    assert.equal(ladderAbove(spread, 11.5), null); // past the last strike: unknown
    assert.equal(ladderAbove(spread, -5.5), null);
  });

  it("prices spread sides at any line, with pushes on whole numbers", () => {
    const fav = legChance({ spread }, "spread", "home", -3.5)!;
    close(fav.win, 0.53);
    assert.equal(fav.push, 0);
    const dog = legChance({ spread }, "spread", "away", 3.5)!;
    close(fav.win + dog.win, 1);
    // LAC -2.5 sits between quoted strikes 1.5 and 3.5: in between their chances.
    const mid = legChance({ spread }, "spread", "home", -2.5)!.win;
    assert.ok(mid < 0.61 && mid > 0.53);
    // LAC -3 wins at 4+ (same as -3.5) and pushes at exactly 3.
    const whole = legChance({ spread }, "spread", "home", -3)!;
    close(whole.win, 0.53);
    close(whole.push, mid - 0.53);
    const dogWhole = legChance({ spread }, "spread", "away", 3)!;
    close(whole.win + whole.push + dogWhole.win, 1);
  });

  it("finds the market's middle and the line a book would hang", () => {
    const med = ladderMedian(spread)!;
    assert.ok(med > 3.5 && med < 5.5);
    assert.deepEqual(mainLine({ spread }, "spread"), { pick: "home", line: -4.5 });
    const total = totalLadder({
      markets: [
        { floor_strike: 220.5, yes_bid_dollars: "0.7", yes_ask_dollars: "0.72" },
        { floor_strike: 226.5, yes_bid_dollars: "0.52", yes_ask_dollars: "0.54" },
        { floor_strike: 228.5, yes_bid_dollars: "0.46", yes_ask_dollars: "0.48" },
        { floor_strike: 234.5, yes_bid_dollars: "0.3", yes_ask_dollars: "0.32" },
      ],
    })!;
    assert.deepEqual(mainLine({ total }, "total"), { pick: "over", line: 227.5 });
    const over = legChance({ total }, "total", "over", 228.5)!;
    const under = legChance({ total }, "total", "under", 228.5)!;
    close(over.win, 0.47);
    close(over.win + under.win, 1);
    assert.equal(legChance({ total }, "total", "over", 300), null);
  });

  it("puts close-to-even hockey games on the puck line, and builds Kalshi codes", () => {
    const hockey = makeLadder(
      [
        { x: -1.5, p: 0.78 },
        { x: -0.5, p: 0.52 },
        { x: 0.5, p: 0.52 },
        { x: 1.5, p: 0.3 },
      ],
      null,
    )!;
    assert.deepEqual(mainLine({ spread: hockey }, "spread"), { pick: "home", line: -1.5 });
    assert.equal(kalshiCode("2026-12-12", "CHA", "WAS"), "26DEC12CHAWAS");
    assert.equal(kalshiCode("bad", "CHA", "WAS"), null);
  });
});

describe("grading", () => {
  const r = { id: "NBA|2026-12-11|SAS|BOS", final: true, awayScore: 84, homeScore: 94, winner: "home" as const };
  it("grades moneylines, spreads and totals from the final score", () => {
    assert.equal(gradeLeg({ market: "moneyline", pick: "home", line: null }, r), "hit");
    assert.equal(gradeLeg({ market: "moneyline", pick: "away", line: null }, r), "miss");
    assert.equal(gradeLeg({ market: "spread", pick: "home", line: -9.5 }, r), "hit"); // won by 10
    assert.equal(gradeLeg({ market: "spread", pick: "home", line: -10 }, r), "push");
    assert.equal(gradeLeg({ market: "spread", pick: "away", line: 9.5 }, r), "miss");
    assert.equal(gradeLeg({ market: "spread", pick: "away", line: 10.5 }, r), "hit");
    assert.equal(gradeLeg({ market: "total", pick: "over", line: 177.5 }, r), "hit"); // 178 scored
    assert.equal(gradeLeg({ market: "total", pick: "under", line: 178 }, r), "push");
    assert.equal(gradeLeg({ market: "total", pick: "under", line: 177.5 }, { ...r, final: false }), "open");
    assert.equal(gradeLeg({ market: "total", pick: "under", line: 177.5 }, { ...r, homeScore: null }), "open");
  });
  it("settles a combo from its legs", () => {
    assert.deepEqual(comboResult(["hit", "open", "miss"]), { result: "lost", pushed: 0 });
    assert.deepEqual(comboResult(["hit", "open"]), { result: "open", pushed: 0 });
    assert.deepEqual(comboResult(["hit", "push"]), { result: "won", pushed: 1 });
    assert.deepEqual(comboResult(["push"]), { result: "push", pushed: 1 });
  });
});
