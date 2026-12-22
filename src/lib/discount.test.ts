import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { chosenLine, discountCall, discountChance, discountStats, isTacoTuesday, pairPays, partnerFor } from "@/lib/discount";
import type { PickCandidate } from "@/lib/pick";
import { barsFrom, judgeAll } from "@/lib/plain";
import { moveChance, spreadFor } from "@/lib/pricing/move";
import { FALLBACK_PAYOUTS } from "@/lib/pricing/pickem";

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
    assert.equal(pairPays(FALLBACK_PAYOUTS), 3);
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
    assert.equal(partnerFor(judged, { player: "Star", gameKey: "elsewhere" }, 0.47)?.c.player, "Good");
    assert.equal(partnerFor(judged, { player: "Star", gameKey: "Good's game" }, 0.47)?.c.player, "Close");
    assert.equal(partnerFor(judged, { player: "good", gameKey: null }, 0.47)?.c.player, "Close");
  });

  it("goes without rather than take one that isn't enough", () => {
    assert.equal(partnerFor(judged, {}, 0.6), null);
  });

  it("leaves out players who may miss the game and picks it can't judge", () => {
    const hurt = cand("Hurt", 0.6, { injury: { player: "Hurt", team: "BOS", position: null, level: "questionable", status: "Questionable", part: null, note: null, updated: null, returnDate: null } });
    const thin = cand("Thin", 0.6, { books: ["fanduel"] });
    assert.equal(partnerFor(judgeAll([hurt, thin], bars, NOW), {}, 0.47), null);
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
