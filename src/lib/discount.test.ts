import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { chosenLine, DISCOUNT_KEEP_MS, discountCall, discountChance, discountLink, discountsOn, discountStats, foundDiscounts, isTacoTuesday, partnerFor, powerPays, sharedPartner } from "@/lib/discount";
import { indexFeeds, type ExtraFeed } from "@/lib/extra-books";
import type { BoardPromo, FullBoard } from "@/lib/full-board";
import type { PickCandidate } from "@/lib/pick";
import { barsFrom, judgeAll } from "@/lib/plain";
import { moveChance, spreadFor } from "@/lib/pricing/move";
import { FALLBACK_PAYOUTS } from "@/lib/pricing/pickem";
import type { CheatRow, SeenDiscount } from "@/lib/types";

const NOW = Date.parse("2026-12-22T23:30:00Z");
const bars = barsFrom(FALLBACK_PAYOUTS, 0.01, 0.02);
const rules = { bars, payouts: FALLBACK_PAYOUTS, minEv: 0.02 };
const points = (line: number, over: number | null = 0.5, normal = 19.5) => discountChance({ league: "NBA", stat: "Points", normal, line, over });

const cand = (player: string, counted: number, extra: Partial<PickCandidate> = {}): PickCandidate =>
  ({
    key: `${player}|points|20.5|over`,
    propKey: `${player}|points|20.5`,
    player,
    league: "NBA",
    team: "BOS",
    opponent: "NYK",
    stat: "Points",
    line: 20.5,
    side: "over",
    fair: counted,
    counted,
    books: ["draftkings", "fanduel", "caesars", "betmgm"],
    basis: "books",
    startsAt: "2026-12-23T00:00:00Z",
    gameKey: `${player}'s game`,
    pricesAsOf: "2026-12-22T23:25:00Z",
    lineAsOf: "2026-12-22T23:25:00Z",
    adjusted: false,
    source: "cheatsheet",
    ...extra,
  }) as PickCandidate;

describe("discounted numbers", () => {
  it("puts PrizePicks' own example, 19.5 down to 14.5, near 74 in 100", () => {
    const p = points(14.5)!;
    assert.ok(p > 0.72 && p < 0.78, String(p));
  });

  it("counts 2 points lower than the price moved there, as past games came out", () => {
    const moved = moveChance(19.5, 0.47, 15.5, spreadFor("NBA", "Points")!);
    assert.ok(Math.abs(points(15.5, 0.47)! - (moved - 0.02)) < 1e-9);
  });

  it("hits more often the lower the number, and starts from the books' price when there is one", () => {
    const at = [18.5, 17.5, 15.5, 12.5].map((l) => points(l)!);
    assert.deepEqual([...at].sort((a, b) => a - b), at);
    assert.ok(points(15.5, 0.56)! > points(15.5, 0.5)! && points(15.5, 0.5)! > points(15.5, 0.44)!);
    assert.equal(points(15.5, null), points(15.5, 0.5));
  });

  it("never calls one certain", () => {
    assert.equal(points(0.5), 0.97);
  });

  it("says nothing about a number that isn't lower, or a stat it hasn't tested", () => {
    assert.equal(points(19.5), null);
    assert.equal(points(24.5), null);
    assert.equal(points(0), null);
    assert.equal(discountChance({ league: "SOCCER", stat: "Shots", normal: 2.5, line: 1.5, over: null }), null);
  });

  it("lists the stats it can judge in three sports", () => {
    const stats = discountStats();
    assert.deepEqual([...stats.keys()], ["NBA", "NFL", "NHL"]);
    assert.ok(stats.get("NBA")!.some((s) => s.stat === "points") && stats.get("NFL")!.some((s) => s.stat === "rushyards") && stats.get("NHL")!.some((s) => s.stat === "shotsongoal"));
    for (const [league, list] of stats) for (const { stat } of list) assert.ok((discountChance({ league, stat, normal: 4.5, line: 2.5, over: null }) ?? 0) > 0.5, `${league} ${stat}`);
  });
});

describe("what a discount needs next to it", () => {
  it("lets a big one carry nearly any pick", () => {
    const call = discountCall(0.75, rules);
    assert.equal(call.verdict, "any");
    // 3 × 0.75 × partner has to come to a little more than 1.
    assert.ok(call.partner > 1 / 2.25 && call.partner < 0.47, String(call.partner));
    assert.match(call.title, /75 in 100/);
    assert.match(call.why, /normally has to hit 58 in 100\..* only has to hit 47, so nearly any normal pick will do\.$/);
  });

  it("asks for a better pick next to a smaller one", () => {
    const call = discountCall(0.62, rules);
    assert.equal(call.verdict, "good");
    assert.match(call.why, /the other one has to hit 56 in 100\.$/);
    // A barely good one is no easier company than any other good pick, so nothing says "only".
    assert.doesNotMatch(discountCall(bars.play, rules).why, /only/);
  });

  it("turns down a discount too small to matter, and never says it hits what it needs", () => {
    assert.equal(discountCall(0.57, rules).verdict, "trio");
    const no = discountCall(bars.trio - 0.0001, rules);
    assert.equal(no.verdict, "no");
    assert.match(no.title, /only hits about 55 in 100/);
    assert.match(no.why, /56 in 100 in a 3-pick, or 58 in a 2-pick/);
  });

  it("reads what a 2-pick pays from the payout table", () => {
    assert.deepEqual([powerPays(FALLBACK_PAYOUTS, 2), powerPays(FALLBACK_PAYOUTS, 3)], [3, 6]);
    const better = { ...FALLBACK_PAYOUTS, entries: FALLBACK_PAYOUTS.entries.map((e) => (e.entryType === "power" && e.picks === 2 ? { ...e, payouts: [{ hits: 2, multiplier: 3.5 }] } : e)) };
    assert.ok(discountCall(0.75, { ...rules, payouts: better }).partner < discountCall(0.75, rules).partner);
  });
});

describe("a discount that doesn't pay the normal amount", () => {
  const at = (p: number, pays: number | null) => discountCall(p, { ...rules, pays });

  it("changes nothing when the app shows the normal payout, or nothing's typed in", () => {
    for (const p of [0.5, 0.57, 0.6, 0.75]) assert.deepEqual(at(p, 3), at(p, null));
  });

  it("asks more of the other pick when it pays less", () => {
    assert.equal(at(0.75, 2.9).verdict, "any");
    assert.match(at(0.75, 2.9).why, /even at 2\.9×, the other only has to hit 48/);
    assert.equal(at(0.75, 2.5).verdict, "good");
    assert.match(at(0.75, 2.5).why, /in a 2-pick at 2\.5×, the other one has to hit 56 in 100\.$/);
    for (const [p, pays] of [[0.75, 2.5], [0.9, 2.1], [0.62, 3.2]] as const) assert.ok(Math.abs(p * pays * at(p, pays).partner - (1 + 0.02 / 0.56)) < 1e-9);
  });

  it("turns it down when hardly any pick could make up for it, and never asks one to hit 100 in 100", () => {
    const low = at(0.75, 2.2);
    assert.equal(low.verdict, "no");
    assert.match(low.title, /^Skip it: 2\.2× is too little$/);
    assert.match(low.why, /hits about 75 in 100, but at 2\.2× the other pick would have to hit 63, and few do\.$/);
    assert.match(at(0.6, 1.5).why, /no pick next to it makes up for that\.$/);
    // Said about a 2-pick at the normal payout; what a 3-pick would pay then isn't known.
    assert.equal(at(0.57, 2.5).verdict, "no");
  });

  it("takes a smaller discount when it pays more", () => {
    assert.equal(at(0.55, null).verdict, "no");
    assert.equal(at(0.55, 3.5).verdict, "good");
  });
});

describe("the pick to put next to it", () => {
  const judged = judgeAll([cand("Good", 0.575), cand("Close", 0.54), cand("Even", 0.5)], bars, NOW);

  it("takes the best pick from another game", () => {
    assert.equal(partnerFor(judged, [{ player: "Star", gameKey: "elsewhere" }], 0.47)?.c.player, "Good");
    assert.equal(partnerFor(judged, [{ player: "Star", gameKey: "Good's game" }], 0.47)?.c.player, "Close");
    assert.equal(partnerFor(judged, [{ player: "good", gameKey: null }], 0.47)?.c.player, "Close");
    assert.equal(partnerFor(judged, [{ player: "Star" }, { player: "Good" }, { gameKey: "Close's game" }], 0.47)?.c.player, "Even");
  });

  it("goes without rather than take one that isn't enough", () => {
    assert.equal(partnerFor(judged, [], 0.6), null);
  });

  it("leaves out players who may miss the game and picks it can't judge", () => {
    const hurt = cand("Hurt", 0.6, { injury: { player: "Hurt", team: "BOS", position: null, level: "questionable", status: "Questionable", part: null, note: null, updated: null, returnDate: null } });
    const thin = cand("Thin", 0.6, { books: ["fanduel"] });
    assert.equal(partnerFor(judgeAll([hurt, thin], bars, NOW), [], 0.47), null);
  });
});

describe("the line a discount is on", () => {
  const line = (stat: string, n: number, startsAt = "2026-12-23T00:00:00Z") => ({ stat, line: n, startsAt });
  const early = [line("Pts+Asts", 26.5), line("Points", 18.5)];

  it("is the first until one is chosen", () => {
    assert.equal(chosenLine(early, null), early[0]);
    assert.equal(chosenLine([], null), null);
  });

  it("stays the same stat when more prices come in ahead of it, or its number moves", () => {
    const later = [line("Points", 18.5), line("Rebounds", 9.5), line("Pts+Asts", 26.5)];
    assert.equal(chosenLine(later, early[0])?.stat, "Pts+Asts");
    assert.equal(chosenLine([line("Points", 17.5), line("Pts+Asts", 25.5)], early[0])?.line, 25.5);
    assert.equal(chosenLine([line("Points", 18.5, "2026-12-24T00:00:00Z"), line("Points", 20.5)], line("Points", 20.5))?.line, 20.5);
  });

  it("never turns into another stat once it's gone", () => {
    assert.equal(chosenLine([line("Points", 18.5)], early[0]), null);
  });
});

describe("Taco Tuesday", () => {
  it("is Tuesday where the reader is", () => {
    assert.equal(isTacoTuesday(new Date(2026, 11, 22, 12).getTime()), true);
    assert.equal(isTacoTuesday(new Date(2026, 11, 23, 0, 5).getTime()), false);
    assert.equal(isTacoTuesday(0), false);
  });
});

const START = "2026-12-23T00:00:00.000Z";
const AT = new Date(NOW - 60_000).toISOString();

describe("the discounts on PrizePicks' board", () => {
  const promo = (over: Partial<BoardPromo> = {}): BoardPromo => ({ id: "9", league: "NBA", player: "Anthony Davis", stat: "Pts+Rebs+Asts", line: 32.5, from: 37.5, sides: ["over"], startsAt: START, game: "77", ...over });
  const board = (promos: BoardPromo[] | undefined, at = AT): FullBoard => ({ NBA: { at, whole: true, offers: [], ...(promos ? { promos } : {}) } });
  const line = (over: Partial<CheatRow> = {}): CheatRow => ({ section: "board", adjustedPayout: null, league: "NBA", player: "Anthony Davis", team: "WAS", opponent: "TOR", startsAt: START, stat: "Pts+Rebs+Asts", line: 36.5, tier: "standard", side: "under", fair: 0.52, counted: 0.51, books: ["fanduel", "betmgm"], basis: "books", ...over });
  const at = (b: FullBoard, rows: CheatRow[], index: ReturnType<typeof indexFeeds> | null = null) => discountsOn({ board: b, rows, index, now: NOW });

  it("starts from the normal number that's up now, and what the sportsbooks make of it", () => {
    const got = at(board([promo()]), [line({ stat: "Points", line: 22.5 }), line({ tier: "goblin", line: 30.5 }), line()])!;
    assert.deepEqual(got.leagues, ["NBA"]);
    assert.deepEqual(got.list.map(({ id, line: l, normal, over, team, books, seenAt }) => ({ id, l, normal, over, team, books, seenAt })), [{ id: "9", l: 32.5, normal: 36.5, over: 0.49, team: "WAS", books: ["fanduel", "betmgm"], seenAt: AT }]);
  });

  it("starts from the number it was lowered from when that one is down, priced by the sportsbooks where they do", () => {
    const feed: ExtraFeed = {
      source: "propline",
      league: "NBA",
      fetchedAt: AT,
      props: [{ league: "NBA", player: "Anthony Davis", stat: "ptsrebsasts", startsAt: START, prices: [{ book: "fanduel", line: 37.5, over: 1.8, under: 2, changedAt: null, seenAt: AT }] }],
    };
    const [d] = at(board([promo()]), [], indexFeeds([feed], NOW))!.list;
    assert.equal(d!.normal, 37.5);
    assert.ok(d!.over! > 0.5 && d!.over! < 0.54, String(d!.over));
    assert.deepEqual(d!.books, ["fanduel"]);
    // Nobody prices it, or nobody says what it was.
    assert.deepEqual(at(board([promo()]), [])!.list.map((x) => [x.normal, x.over]), [[37.5, null]]);
    assert.deepEqual(at(board([promo({ from: null })]), [])!.list.map((x) => [x.normal, x.over]), [[null, null]]);
  });

  it("tells a board without any from one that can't show them", () => {
    assert.deepEqual(at(board([]), [])!.list, []);
    assert.equal(at(board(undefined), []), null);
    assert.equal(at(board([promo()], new Date(NOW - DISCOUNT_KEEP_MS - 1).toISOString()), []), null);
    assert.deepEqual(at(board([promo({ startsAt: AT }), promo({ sides: ["under"] })]), [])!.list, []);
  });

  const seen = (over: Partial<SeenDiscount> = {}): SeenDiscount => ({ id: "9", league: "NBA", player: "Anthony Davis", team: "WAS", opponent: "TOR", stat: "Pts+Rebs+Asts", line: 32.5, startsAt: START, normal: 36.5, over: 0.49, books: ["fanduel"], seenAt: AT, ...over });
  const judged = judgeAll([cand("Teammate", 0.66, { team: "WAS", opponent: "TOR", gameKey: "TOR-WAS|2026-12-23T00", startsAt: START }), cand("Other", 0.6), cand("Third", 0.51)], bars, NOW);
  const found = (list: SeenDiscount[]) => foundDiscounts(list, judged, { ...rules, now: NOW });

  it("judges each like one typed in, the best first, with a pick from another game", () => {
    const [big, small] = found([seen({ id: "small", line: 36 }), seen()]);
    assert.equal(big!.d.id, "9");
    assert.equal(big!.p, discountChance({ league: "NBA", stat: "Pts+Rebs+Asts", normal: 36.5, line: 32.5, over: 0.49 }));
    assert.deepEqual(big!.call, discountCall(big!.p!, rules));
    assert.deepEqual(big!.next.map((j) => j.c.player), ["Other"], "a third at 51 in 100 adds too little");
    assert.equal(small!.call!.verdict, "no");
    assert.deepEqual(small!.next, []);
  });

  it("puts two next to it when both are strong enough", () => {
    const strong = judgeAll([cand("Other", 0.6), cand("Third", 0.59), cand("Fourth", 0.58)], bars, NOW);
    const [d] = foundDiscounts([seen()], strong, { ...rules, now: NOW });
    assert.deepEqual(d!.next.map((j) => j.c.player), ["Other", "Third"]);
    // One game can't count twice, whoever is in it.
    const same = judgeAll([cand("Other", 0.6), cand("Third", 0.59, { gameKey: "Other's game" })], bars, NOW);
    assert.deepEqual(foundDiscounts([seen()], same, { ...rules, now: NOW })[0]!.next.map((j) => j.c.player), ["Other"]);
  });

  it("says when it can't tell, or it isn't a discount anymore", () => {
    assert.deepEqual(found([seen({ stat: "Dunks" }), seen({ normal: null })]).map((f) => [f.p, f.call]), [[null, null], [null, null]]);
    const [gone] = found([seen({ normal: 31.5 })]);
    assert.equal(gone!.call!.verdict, "no");
    assert.match(gone!.call!.why, /down to 31\.5/);
  });

  it("drops one whose game has begun or that was seen a while ago", () => {
    assert.deepEqual(found([seen({ startsAt: AT }), seen({ seenAt: new Date(NOW - DISCOUNT_KEEP_MS - 1).toISOString() })]), []);
  });

  it("finds the player's own line, for who may not play", () => {
    const own = judgeAll([cand("Anthony Davis", 0.51, { stat: "Points", startsAt: START }), cand("Anthony Davis", 0.51, { stat: "Pts+Rebs+Asts", propKey: "pra", startsAt: START })], bars, NOW);
    assert.equal(foundDiscounts([seen()], own, { ...rules, now: NOW })[0]!.known!.stat, "Pts+Rebs+Asts");
  });

  it("says when one pick is next to more than one, since a miss there loses them all", () => {
    const two = found([seen(), seen({ id: "10", player: "Somebody Else" })]);
    assert.deepEqual(sharedPartner(two), { player: "Other", entries: 2 });
    assert.equal(sharedPartner(two.slice(0, 1)), null);
    // In another game it takes two, and one of those is the other's.
    const apart = found([seen(), seen({ id: "10", player: "Somebody Else", team: "OKC", opponent: "DET" })]);
    assert.deepEqual(apart.map((f) => f.next.map((j) => j.c.player)), [["Other"], ["Teammate", "Other"]]);
    assert.deepEqual(sharedPartner(apart), { player: "Other", entries: 2 });
    assert.equal(sharedPartner(apart.map((f, i) => ({ next: f.next.slice(0, i ? 1 : undefined) }))), null);
    assert.equal(sharedPartner(found([seen(), seen({ id: "small", line: 36 })])), null);
    assert.equal(sharedPartner([]), null);
  });

  it("opens PrizePicks with all of them filled in, or says which to add", () => {
    const other = cand("Other", 0.6, { rowId: "pp_12", side: "under" });
    assert.deepEqual(discountLink(seen(), [other]), { url: "https://app.prizepicks.com/?projections=9-o-32.5,12-u-20.5", byHand: [] });
    assert.deepEqual(discountLink(seen(), [other, cand("Third", 0.6, { rowId: null })]), { url: "https://app.prizepicks.com/?projections=9-o-32.5,12-u-20.5", byHand: ["Third"] });
    assert.deepEqual(discountLink(seen(), []), { url: "https://app.prizepicks.com/?projections=9-o-32.5", byHand: [] });
  });
});
