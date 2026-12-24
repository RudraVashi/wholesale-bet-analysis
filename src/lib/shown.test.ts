import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PropRef } from "@/lib/ledger";
import { countedOf, gameKey, likelierSides, propKey, usableCandidates, type PickCandidate } from "@/lib/pick";
import { barsFrom, judgeAll, mineWords, relatedWords, sinceShown, tonightCall } from "@/lib/plain";
import { FALLBACK_PAYOUTS } from "@/lib/pricing/pickem";
import { against, noteShown, picksOfYours, playedBy, withSides, type Shown, type Yours } from "@/lib/shown";

const NOON = Date.parse("2026-12-22T18:00:00Z"); // 12 PM Central.
const TIP = "2026-12-23T01:00:00Z";
const bars = barsFrom(FALLBACK_PAYOUTS, 0.01, 0.02);
const HOUR = 3_600_000;
const iso = (t: number) => new Date(t).toISOString();

/** What the desk has on a player's rebounds: `less` is the chance counted for Less. */
function line(player: string, less: number, over: Partial<PickCandidate> = {}, now = NOON): PickCandidate {
  const c = {
    league: "NBA", player, team: player.slice(0, 3).toUpperCase(), opponent: "ZZZ", stat: "Rebounds", line: 5.5, side: "under", startsAt: TIP,
    fair: less, counted: less, basis: "books", books: ["fanduel", "novig", "draftkings", "caesars"], pricesAsOf: iso(now - 60_000), lineAsOf: iso(now - 60_000),
    source: "cheatsheet", rowId: null, adjusted: false, ...over,
  } as PickCandidate;
  const pk = propKey(c.player, c.stat, c.line);
  return { ...c, propKey: pk, key: `${pk}|${c.side}`, gameKey: gameKey(c.team, c.opponent, c.startsAt, c.player) };
}
/** The same line with both sides listed, as PrizePicks' board has it. */
const both = (player: string, less: number, over: Partial<PickCandidate> = {}, now = NOON) => [line(player, less, over, now), line(player, 1 - less, { side: "over", ...over }, now)];

const NOBODY: Yours = new Map();
const onSlip = (p: Partial<PropRef>): PropRef => ({ league: "NBA", player: "Ann", team: null, opponent: null, stat: "Rebounds", line: 5.5, side: "under", startsAt: TIP, ...p });
/** One look at the prices: what's shown, and what's remembered after it. */
function look(lines: PickCandidate[], shown: Shown, now: number, yours = NOBODY) {
  const judged = judgeAll(withSides(lines, shown, yours), bars, now);
  return { judged, shown: noteShown(shown, judged, now) ?? shown };
}

describe("the side a pick is shown on", () => {
  it("stays where it was until the other side is good enough to play", () => {
    for (const list of [(p: number, t: number) => [line("Ann", p, {}, t)], (p: number, t: number) => both("Ann", p, {}, t)]) {
      let at = look(list(0.54, NOON), {}, NOON);
      const said = (p: number, h: number) => {
        at = look(list(p, NOON + h * HOUR), at.shown, NOON + h * HOUR);
        const { c, verdict } = at.judged[0]!;
        return [at.judged.length, c.side, Number(countedOf(c).toFixed(3)), verdict];
      };
      assert.deepEqual(said(0.49, 1), [1, "under", 0.49, "skip"]);
      assert.deepEqual(said(0.46, 2), [1, "under", 0.46, "skip"], "54 in 100 on More isn't enough to turn around for");
      assert.deepEqual(said(0.42, 3), [1, "over", 0.58, "trio"], "58 is");
      assert.deepEqual(said(0.52, 4), [1, "over", 0.48, "skip"], "and then it stays there");
      assert.deepEqual(said(0.6, 4.5), [1, "under", 0.6, "play"]);
    }
  });

  it("still turns freely while it's a coin flip", () => {
    const first = look([line("Ann", 0.51)], {}, NOON);
    assert.deepEqual(first.shown, {});
    assert.equal(look([line("Ann", 0.49)], first.shown, NOON).judged[0]!.c.side, "over");
  });

  it("never leaves the side of a pick that's yours", () => {
    const yours = picksOfYours([onSlip({})], []);
    const at = (less: number) => look(both("Ann", less), {}, NOON, yours).judged.map((j) => [j.c.side, j.verdict]);
    assert.deepEqual(at(0.49), [["under", "skip"]]);
    assert.deepEqual(at(0.4), [["under", "skip"]], "not even when More is good enough to play");
    assert.deepEqual(tonightCall(withSides([...both("Ann", 0.38), ...both("Bea", 0.62)], {}, yours), { now: NOON, payouts: FALLBACK_PAYOUTS, minEdge: 0.01, minEv: 0.02 }).entry, null);
    // PrizePicks offers only the other side now: that's all there is to show.
    assert.equal(look([line("Ann", 0.45, { side: "over", fair: 0.55, counted: 0.55, oneWay: true })], {}, NOON, yours).judged[0]!.c.side, "over");
  });

  it("drops off the closest picks instead of coming back as the other side", () => {
    const { shown } = look([...both("Ann", 0.55), ...both("Bea", 0.53)], {}, NOON);
    const later = withSides([...both("Ann", 0.46), ...both("Bea", 0.53)], shown, NOBODY);
    const { closest } = tonightCall(later, { now: NOON, payouts: FALLBACK_PAYOUTS, minEdge: 0.01, minEv: 0.02 });
    assert.deepEqual(closest.map((c) => [c.player, c.side]), [["Bea", "under"], ["Ann", "under"]]);
    assert.deepEqual(usableCandidates(later, { now: NOON, threshold: 0.5, pairMultiplier: 3 }).filter((c) => c.player === "Ann").map((c) => c.side), ["under"]);
    // Nothing remembered: a line listed with both sides keeps both.
    assert.equal(likelierSides(both("Ann", 0.46)).length, 2);
  });
});

describe("what's remembered of a pick", () => {
  it("is the best the desk said of it, whatever the number, and nothing it couldn't judge", () => {
    const { shown } = look([line("Ann", 0.54)], {}, NOON);
    assert.equal(noteShown(shown, judgeAll([line("Ann", 0.542)], bars, NOON), NOON), null, "a hair better isn't worth writing down");
    assert.equal(noteShown(shown, judgeAll([line("Ann", 0.53, { line: 6.5 })], bars, NOON), NOON), null);
    const best = noteShown(shown, judgeAll([line("Ann", 0.57)], bars, NOON), NOON + HOUR)!;
    assert.deepEqual(Object.values(best).map((s) => [s.side, s.p, s.line, s.at]), [["under", 0.57, 5.5, iso(NOON + HOUR)]]);
    assert.equal(noteShown({}, judgeAll([line("Ann", 0.6, { books: ["fanduel"] })], bars, NOON), NOON), null, "one sportsbook says too little");
  });

  it("is for one game", () => {
    const first = { league: "TENNIS", startsAt: "2026-12-22T19:00:00Z", books: ["pinnacle", "bet365"] };
    const { shown } = look([line("Ann", 0.55, first)], {}, NOON);
    const at = (startsAt: string) => withSides([line("Ann", 0.49, { ...first, startsAt })], shown, NOBODY)[0]!.shown?.side;
    assert.deepEqual([at("2026-12-22T19:30:00Z"), at("2026-12-23T01:00:00Z"), at("2026-12-23T19:00:00Z")], ["under", undefined, undefined]);
  });

  it("knows what you're on from the slip and from open entries", () => {
    const leg = (p: Partial<PropRef>) => ({ label: "", fair: 0.55, result: "open" as const, prop: onSlip(p) });
    const yours = picksOfYours(
      [onSlip({}), onSlip({ player: "Bea", side: "over", line: 7 })],
      [{ result: "open", legs: [leg({ line: 5 })] }, { result: "lost", legs: [leg({ player: "Cat" })] }],
    );
    const mine = (player: string, over = {}) => withSides([line(player, 0.5, over)], {}, yours)[0]!;
    assert.deepEqual([mine("Ann"), mine("Bea"), mine("Cat")].map((c) => c.mine && [c.mine.side, c.mine.line, c.mine.played]), [["under", 5, true], ["over", 7, false], undefined]);
    assert.deepEqual([mineWords(mine("Ann")), mineWords(mine("Ann", { line: 5 })), mineWords(mine("Bea", { side: "over", line: 7 })), mineWords(mine("Bea")), mineWords(mine("Cat"))], [
      "You played this at 5",
      "You played this",
      "On your slip",
      null,
      null,
    ]);
  });
});

describe("who you've played", () => {
  it("is anyone in an open entry, for that day's game, whatever the stat", () => {
    const leg = (p: Partial<PropRef>) => ({ label: "", fair: 0.55, result: "open" as const, prop: onSlip(p) });
    const played = playedBy(picksOfYours([onSlip({ player: "Bea" })], [{ result: "open", legs: [leg({})] }, { result: "won", legs: [leg({ player: "Cat" })] }]));
    assert.equal(played(onSlip({})), true);
    assert.equal(played(onSlip({ stat: "Points", side: "over", line: 20.5 })), true, "two on one player mostly win and lose together");
    assert.deepEqual([played(onSlip({ player: "Bea" })), played(onSlip({ player: "Cat" })), played(onSlip({ startsAt: "2026-12-24T01:00:00Z" }))], [false, false, false], "a slip isn't played, that one's over, and tomorrow is another game");
    assert.equal(playedBy(NOBODY)(onSlip({})), false);
  });
});

describe("another app's pick against yours", () => {
  it("is the same player's same stat on the other side, in the same game", () => {
    const yours = picksOfYours([onSlip({})], []);
    const there = (p: Partial<PropRef> = {}) => against(onSlip({ side: "over", line: 6.5, ...p }), yours);
    assert.equal(there(), true);
    assert.deepEqual([there({ side: "under" }), there({ stat: "Points" }), there({ player: "Bea" }), there({ startsAt: "2026-12-24T01:00:00Z" })], [false, false, false, false]);
    assert.equal(against(onSlip({ side: "over" }), NOBODY), false);
  });
});

describe("a pick against another of the player's", () => {
  const both = (p: number, over: Partial<PickCandidate> = {}) => line("Ann", 1 - p, { stat: "Rebs+Asts", side: "over", fair: p, counted: p, ...over });
  /** What's said next to Less on their rebounds, after a look at the other one. */
  const next = (first: PickCandidate, yours = NOBODY, now = line("Ann", 0.57)) => relatedWords(judgeAll(withSides([now], look([first], {}, NOON).shown, yours), bars, NOON)[0]!.c);

  it("says what the desk had near the top earlier, the other way", () => {
    assert.deepEqual(next(both(0.55)), {
      short: "Had More than 5.5 rebounds + assists at 12:00 PM",
      why: "The desk had More than 5.5 rebounds + assists at 12:00 PM, at 55 in 100. If you played that, don't add this one: the two mostly cancel out.",
    });
    assert.equal(next(both(0.53)), null, "few will have played one that was further down");
    assert.equal(next(line("Ann", 0.55, { stat: "Rebs+Asts" })), null, "the same way");
    assert.equal(next(both(0.55, { stat: "Points" })), null, "nothing to do with rebounds");
    assert.equal(next(both(0.55, { stat: "Rebounds" })), null, "the same stat is told by itself (see sinceShown)");
    assert.equal(next({ ...both(0.55), startsAt: "2026-12-24T01:00:00Z" }), null, "another game");
    // The side it's on now is what counts, whichever was listed.
    assert.equal(next(both(0.55), NOBODY, line("Ann", 0.43))?.short, undefined);
    assert.ok(next(both(0.55), NOBODY, line("Ann", 0.57, { side: "over", fair: 0.43, counted: 0.43 })));
  });

  it("remembers it after that one has turned as well", () => {
    const turned = look([both(0.42)], look([both(0.55)], {}, NOON).shown, NOON + HOUR).shown;
    const said = relatedWords(withSides([line("Ann", 0.57)], turned, NOBODY)[0]!);
    assert.equal(said?.short, "Had More than 5.5 rebounds + assists at 12:00 PM");
  });

  it("puts one that's yours first", () => {
    const leg = { label: "", fair: 0.55, result: "open" as const, prop: onSlip({ stat: "Pts+Rebs+Asts", side: "over", line: 12.5 }) };
    assert.deepEqual(next(both(0.6), picksOfYours([], [{ result: "open", legs: [leg] }])), {
      short: "You have More than 12.5 points + rebounds + assists in an entry",
      why: "You have More than 12.5 points + rebounds + assists in an entry. Don't add this one: the two mostly cancel out.",
    });
    assert.equal(next(both(0.5), picksOfYours([onSlip({ stat: "Rebs+Asts", side: "over", line: 6 })], []))?.short, "You have More than 6 rebounds + assists on your slip");
  });
});

describe("what's said when a pick isn't what it was", () => {
  const after = (first: PickCandidate, now: PickCandidate, yours = NOBODY) => sinceShown(judgeAll(withSides([now], look([first], {}, NOON).shown, yours), bars, NOON)[0]!.c);

  it("tells a sunk chance from a changed number, and says to leave the other side alone", () => {
    assert.equal(after(line("Ann", 0.55), line("Ann", 0.52)), null, "still ahead");
    assert.deepEqual(after(line("Ann", 0.55), line("Ann", 0.47)), {
      short: "Was 55 in 100 at 12:00 PM",
      why: "It was 55 in 100 at 12:00 PM, and the sportsbooks' prices have turned against it since. If you've played it, leave it: taking More as well would only cancel it out.",
    });
    assert.deepEqual(after(line("Ann", 0.55), line("Ann", 0.47, { line: 5 })), {
      short: "Was 55 in 100 at 12:00 PM, with the number at 5.5",
      why: "It was 55 in 100 at 12:00 PM, when PrizePicks' number was 5.5. If you've played it, leave it: taking More as well would only cancel it out.",
    });
  });

  it("owns up to the other side when it does turn", () => {
    assert.deepEqual(after(line("Ann", 0.55), line("Ann", 0.42)), {
      short: "Was Less at 12:00 PM",
      why: "The desk had Less on this at 12:00 PM, at 55 in 100. The sportsbooks' prices have turned since. If you played that, don't add this one: the two mostly cancel out.",
    });
    assert.match(after(line("Ann", 0.55), line("Ann", 0.42, { line: 4.5 }))!.why, /^The desk had Less than 5\.5 on this at 12:00 PM, at 55 in 100\. PrizePicks has changed its number since\./);
    // Remembered once it has turned, too.
    const turned = look([line("Ann", 0.42)], look([line("Ann", 0.55)], {}, NOON).shown, NOON + HOUR).shown;
    const now = (less: number) => sinceShown(judgeAll(withSides([line("Ann", less)], turned, NOBODY), bars, NOON)[0]!.c)?.short;
    assert.deepEqual([now(0.43), now(0.52)], ["Was Less at 12:00 PM", "Was 58 in 100 at 1:00 PM"]);
  });

  it("only talks about your own side on a pick that's yours", () => {
    const yours = picksOfYours([onSlip({ side: "over" })], []);
    assert.equal(after(line("Ann", 0.55), line("Ann", 0.55), yours), null, "it never said anything good about More");
    assert.equal(after(line("Ann", 0.45, { side: "over", fair: 0.55, counted: 0.55 }), line("Ann", 0.55), yours)?.short, "Was 55 in 100 at 12:00 PM");
  });

  it("says which day it was", () => {
    const night = NOON - 13 * HOUR; // 11 PM the evening before
    const { shown } = look([line("Ann", 0.55, {}, night)], {}, night);
    assert.equal(sinceShown(withSides([line("Ann", 0.45)], shown, NOBODY)[0]!)?.short, "Was 55 in 100 on Dec 21 at 11:00 PM");
  });
});
