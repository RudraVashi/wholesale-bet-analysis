import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { alsoTitle, closestWords, goodCount, goodPicks, goodWords, numberNow, onePerPlayer, pastScore, waitingWords, type GoodInput } from "@/lib/good-picks";
import { gameKey, propKey, type PickCandidate, type PickRecord } from "@/lib/pick";
import { barsFrom, judgeAll, tonightCall } from "@/lib/plain";
import type { NightPick } from "@/lib/pregame";
import { FALLBACK_PAYOUTS } from "@/lib/pricing/pickem";

// 5 PM on Dec 16 in Chicago, an hour before the first game.
const NOW = Date.parse("2026-12-16T23:00:00Z");
const MIN = 60_000;
const at = (minutes: number) => new Date(NOW + minutes * MIN).toISOString();
const bars = barsFrom(FALLBACK_PAYOUTS, 0.01, 0.02);

function cand(player: string, counted: number, over: Partial<PickCandidate> = {}): PickCandidate {
  const c: PickCandidate = {
    key: "",
    propKey: "",
    league: "NBA",
    player,
    team: player.slice(0, 3).toUpperCase(),
    opponent: "ZZZ",
    stat: "Points",
    line: 11.5,
    side: "under",
    startsAt: at(60),
    gameKey: "",
    fair: counted,
    counted,
    basis: "books",
    books: ["fanduel", "draftkings", "caesars", "betmgm"],
    pricesAsOf: at(-5),
    lineAsOf: at(-5),
    source: "board",
    rowId: `pp_${player}`,
    adjusted: false,
    ...over,
  };
  c.propKey = propKey(c.player, c.stat, c.line);
  c.key = `${c.propKey}|${c.side}`;
  c.gameKey = gameKey(c.team, c.opponent, c.startsAt, c.player);
  return c;
}

const noted = (c: PickCandidate, over: Partial<NightPick> = {}): NightPick => {
  const { league, player, team, opponent, stat, line, side, startsAt } = c;
  return { id: c.key, league, player, team, opponent, stat, line, side, startsAt, chance: 0.57, at: at(-20), ...over };
};

const record = (c: PickCandidate, over: Partial<PickRecord> = {}): PickRecord => {
  const { key, league, player, team, opponent, stat, line, side, startsAt } = c;
  const day = "2026-12-16";
  return {
    id: `${day}|${key}`, day, lockedAt: at(-300), key, league, player, team, opponent, stat, line, side, startsAt,
    fair: 0.6, counted: 0.59, books: c.books, adjusted: false, rowId: null, confidence: "medium", threshold: 0.577, partner: null, result: "open", kind: "pick", ...over,
  };
};

type Opts = Partial<Omit<GoodInput<PickCandidate>, "judged" | "pregame">> & { today?: NightPick[]; before?: NightPick[] };
function list(candidates: PickCandidate[], { today = [], before = [], ...over }: Opts = {}) {
  const now = over.now ?? NOW;
  return goodPicks({
    judged: judgeAll(candidates, bars, now),
    inEntry: new Map(),
    pregame: {
      today: { looks: 1, lookedAt: at(-5), checked: 10, spent: 0, pages: [], picks: today, sure: [], entry: null, reread: null },
      before: before.length ? { day: "2026-12-15", picks: before } : null,
    },
    records: [],
    shown: null,
    bars,
    now,
    ...over,
  });
}
const names = (picks: { c: PickCandidate }[]) => picks.map((p) => p.c.player);

describe("good picks: what's on the list", () => {
  it("holds the good ones by day, best first, and leaves the rest out", () => {
    const g = list([cand("Cole", 0.57), cand("Ada", 0.62), cand("Ben", 0.52), cand("Dee", 0.6, { startsAt: at(26 * 60) })]);
    assert.deepEqual(g.now.map((d) => [d.label, names(d.picks)]), [
      ["Today", ["Ada", "Cole"]],
      ["Tomorrow", ["Dee"]],
    ]);
    assert.equal(goodCount(g), 3);
    assert.deepEqual([g.look, g.past], [[], []]);
  });

  it("keeps picks whose number has probably changed apart from the rest", () => {
    const g = list([cand("Ada", 0.6), cand("Ben", 0.6, { lineAsOf: at(-15), was: 0.5 })]);
    assert.deepEqual(names(g.now[0]!.picks), ["Ada"]);
    assert.deepEqual(names(g.look), ["Ben"]);
  });

  it("sets apart a pick that's only good with the rest of today's entry", () => {
    const [ada, short] = [cand("Ada", 0.6), cand("Cole", 0.54)];
    const g = list([ada, cand("Ben", 0.6), short], { inEntry: new Map([ada, short].map((c) => [c.key, true])) });
    assert.deepEqual(names(g.now[0]!.picks), ["Ada", "Ben"]);
    assert.deepEqual(names(g.carried), ["Cole"]);
    assert.equal(goodCount(g), 2);
  });

  it("puts the pick of the day first, saved or about to be", () => {
    const top = cand("Cole", 0.59);
    for (const how of [{ records: [record(top)] }, { shown: record(top) }]) {
      const [day] = list([cand("Ada", 0.62), top], how).now;
      assert.deepEqual(day!.picks.map((p) => [p.c.player, p.top]), [["Cole", true], ["Ada", false]]);
    }
    // The closest one, on a day without a pick, isn't one.
    assert.equal(list([top], { shown: record(top, { kind: "lean" }) }).now[0]!.picks[0]!.top, false);
  });
});

describe("good picks: one a player", () => {
  const ingram = (stat: string, line: number, counted: number, over: Partial<PickCandidate> = {}) => cand("Brandon Ingram", counted, { stat, line, side: "over", team: "LAC", opponent: "DEN", ...over });
  const seven = [ingram("Points", 16.5, 0.64), ingram("Pts+Rebs+Asts", 25.5, 0.66), ingram("Pts+Rebs", 21.5, 0.65), ingram("Pts+Asts", 20.5, 0.62)];

  it("counts a player's picks as the one bet they mostly are, the best first", () => {
    const g = list([...seven, cand("Ada", 0.6)]);
    assert.deepEqual(names(g.now[0]!.picks), ["Brandon Ingram", "Ada"]);
    const [lead, ada] = g.now[0]!.picks;
    assert.equal(lead!.c.stat, "Pts+Rebs+Asts");
    assert.deepEqual(lead!.also.map((a) => a.c.stat), ["Pts+Rebs", "Points", "Pts+Asts"]);
    assert.equal(alsoTitle(lead!), "3 more on Brandon Ingram");
    assert.deepEqual(ada!.also, []);
    assert.equal(goodCount(g), 2);
    // They're on the list, so none of them was only good earlier.
    assert.deepEqual(list(seven, { today: seven.map((c) => noted(c)) }).past, []);
  });

  it("leads with the one to play, then the one that will have a result", () => {
    const first = (over: Opts) => list(seven, over).now[0]!.picks[0]!.c.stat;
    assert.equal(first({ today: [noted(seven[0]!)] }), "Points");
    assert.equal(first({ today: [noted(seven[0]!)], inEntry: new Map([[seven[3]!.key, true]]) }), "Pts+Asts");
    assert.equal(first({ inEntry: new Map([[seven[3]!.key, true]]), records: [record(seven[2]!)] }), "Pts+Rebs");
  });

  it("does the same for numbers to check, and takes another day's for another bet", () => {
    const old = { lineAsOf: at(-15), was: 0.5 };
    const g = list([ingram("Points", 16.5, 0.6, old), ingram("Pts+Rebs", 21.5, 0.62, old), cand("Ben", 0.6, old)]);
    assert.deepEqual(g.look.map((l) => [l.c.player, l.also.length]), [["Brandon Ingram", 1], ["Ben", 0]]);
    const days = onePerPlayer(list([seven[0]!, ingram("Points", 18.5, 0.6, { startsAt: at(26 * 60) })]).now.flatMap((d) => d.picks));
    assert.equal(days.length, 2);
  });

  it("says what it's waiting for, when picks are only good on old prices", () => {
    const early = { early: true, since: at(-3) };
    const g = list([ingram("Points", 16.5, 0.56, early), ingram("Pts+Rebs", 21.5, 0.57, early), cand("Ben", 0.6), cand("Ben", 0.56, { ...early, stat: "Assists" })]);
    assert.deepEqual([names(g.now[0]!.picks), g.waiting.map((c) => [c.player, c.stat])], [["Ben"], [["Brandon Ingram", "Pts+Rebs"]]]);
    assert.match(waitingWords(g.waiting)!, /^PrizePicks put up new numbers on Brandon Ingram after the desk read/);
    const who = (...players: string[]) => /numbers on (.*) after/.exec(waitingWords(players.map((player) => ({ player })))!)![1];
    assert.equal(who("Ann", "Bea"), "Ann and Bea");
    assert.equal(who("Ann", "Bea", "Cat"), "Ann and two others");
    assert.equal(waitingWords([]), null);
  });
});

describe("good picks: earlier ones", () => {
  const started = { startsAt: at(-60) };

  it("says what became of each, and lists none twice", () => {
    const still = cand("Ada", 0.6);
    const g = list([still], {
      today: [
        noted(still),
        noted(cand("Hit", 0.6, started), { result: "hit", actual: 9 }),
        noted(cand("Miss", 0.6, started), { result: "miss" }),
        noted(cand("On", 0.6, started)),
        noted(cand("Over", 0.6, { startsAt: at(-300) })),
        noted(cand("Skip", 0.6, started), { skip: true }),
      ],
    });
    assert.equal(g.past.length, 1);
    assert.equal(g.past[0]!.label, "Today");
    assert.deepEqual(Object.fromEntries(g.past[0]!.picks.map((p) => [p.player, p.state])), { Hit: "hit", Miss: "miss", On: "playing", Over: "waiting", Skip: "unscored" });
    assert.equal(g.past[0]!.picks.find((p) => p.player === "Hit")!.actual, 9);
    assert.equal(pastScore(g.past[0]!.picks), "1 of 2 hit, 2 to come");
  });

  it("marks one that was only good in that day's entry", () => {
    const g = list([], { today: [noted(cand("Ada", 0.6, started)), noted(cand("Ben", 0.54, started), { chance: 0.54 })] });
    assert.deepEqual(g.past[0]!.picks.map((p) => [p.player, p.carried]), [["Ada", false], ["Ben", true]]);
  });

  it("says why one isn't good anymore", () => {
    const moved = cand("Ada", 0.53);
    const flipped = cand("Ben", 0.52);
    const gone = cand("Cole", 0.6);
    const hurt = cand("Dee", 0.6, { injury: { player: "Dee", team: "DEE", position: null, level: "questionable", status: "Questionable", part: "Ankle", note: null, updated: null, returnDate: null } });
    const g = list([moved, { ...flipped, side: "over", key: `${flipped.propKey}|over` }, hurt], { today: [moved, flipped, gone, hurt].map((c) => noted(c)) });
    assert.deepEqual(g.past[0]!.picks.map((p) => [p.player, p.state, p.why]), [
      ["Ada", "left", "Prices moved: it hits about 53 times in 100 now, and it needs 56."],
      ["Ben", "left", "Prices moved: it hits about 48 times in 100 now, and it needs 56."],
      ["Cole", "left", "PrizePicks changed its number or took it down."],
      ["Dee", "left", "Listed questionable (ankle). If they're cleared to play, the desk will judge this pick again."],
    ]);
    assert.equal(pastScore(g.past[0]!.picks), null);
  });

  it("says what PrizePicks changed a number to, and whether it's still good", () => {
    const [was, flat, still, turned] = ["Ada", "Ben", "Cole", "Dee"].map((p) => cand(p, 0.58)) as [PickCandidate, PickCandidate, PickCandidate, PickCandidate];
    const up = [
      cand("Ada", 0.51, { line: 10.5, since: at(-7) }),
      // Seen before the pick was: there's no saying when it came back.
      cand("Ben", 0.52, { line: 10.5, since: at(-60) }),
      cand("Cole", 0.57, { line: 12.5, since: at(-7) }),
      cand("Dee", 0.54, { line: 9.5, since: at(-7), side: "over" }),
      // Another stat, another day.
      cand("Ada", 0.5, { line: 4.5, stat: "Rebounds" }),
      cand("Ada", 0.5, { line: 9.5, startsAt: at(26 * 60) }),
    ];
    const why = Object.fromEntries(list(up, { today: [was, flat, still, turned].map((c) => noted(c)) }).past[0]!.picks.map((p) => [p.player, p.why]));
    assert.deepEqual(why, {
      Ada: "PrizePicks changed it to 10.5 at 4:53 PM. At 10.5 it hits about 51 times in 100, and it needs 56.",
      Ben: "PrizePicks changed it to 10.5. At 10.5 it hits about 52 times in 100, and it needs 56.",
      Cole: "PrizePicks changed it to 12.5 at 4:53 PM. It's still good at 12.5, so that one's on the list now.",
      Dee: "PrizePicks changed it to 9.5 at 4:53 PM. At 9.5 it hits about 46 times in 100, and it needs 56.",
    });
    // With too few prices on the new one there's nothing to say about how often it hits.
    const [thin] = list([cand("Ada", 0.6, { line: 10.5, since: at(-7), books: ["fanduel"] })], { today: [noted(was)] }).past[0]!.picks;
    assert.match(thin!.why!, /^PrizePicks changed it to 10\.5 at 4:53 PM\. .+/);
    assert.doesNotMatch(thin!.why!, /in 100/);
  });

  it("goes by the number seen last, on the pick's own side", () => {
    const c = cand("Ada", 0.58);
    const [old, over, under] = [cand("Ada", 0.5, { line: 12.5, lineAsOf: at(-50) }), cand("Ada", 0.48, { line: 10.5, side: "over" }), cand("Ada", 0.52, { line: 10.5 })];
    for (const lines of [[old, over, under], [under, over, old]]) assert.equal(numberNow(c, lines, (x) => x), under);
    assert.equal(numberNow(c, [c, cand("Bea", 0.5, { line: 9.5 })], (x) => x), null);
  });

  it("goes back to the last day that had any, by the game's own day", () => {
    const last = { startsAt: "2026-12-16T00:00:00Z", lineAsOf: null };
    const g = list([], { today: [noted(cand("Ada", 0.6, started))], before: [noted(cand("Ben", 0.6, last), { result: "hit" })] });
    assert.deepEqual(g.past.map((d) => [d.day, d.label]), [["2026-12-16", "Today"], ["2026-12-15", "Yesterday"]]);
    // At 11:30 PM in Chicago the East's day is over, and tonight's picks are still today's.
    const late = Date.parse("2026-12-17T05:30:00Z");
    assert.deepEqual(
      goodPicks({ judged: [], inEntry: new Map(), pregame: { today: null, before: { day: "2026-12-16", picks: [noted(cand("Ada", 0.6, { startsAt: "2026-12-17T03:30:00Z" }))] } }, records: [], shown: null, bars, now: late }).past.map((d) => [d.label, d.picks[0]!.state]),
      [["Today", "playing"]],
    );
  });

  it("counts a pick for a later day that's gone as today's", () => {
    const g = list([], { today: [noted(cand("Ada", 0.6, { startsAt: at(26 * 60) }))] });
    assert.deepEqual(g.past.map((d) => [d.label, d.picks[0]!.state]), [["Today", "left"]]);
  });

  it("takes the same line the next day for another pick", () => {
    const again = cand("Ada", 0.6);
    const g = list([again], { before: [noted(again, { startsAt: "2026-12-16T00:00:00Z", result: "miss" })] });
    assert.deepEqual(names(g.now[0]!.picks), ["Ada"]);
    assert.equal(g.past[0]!.picks[0]!.state, "miss");
  });

  it("adds the pick of the day, and knows its result whichever saved it", () => {
    const top = cand("Ada", 0.6, started);
    const alone = list([], { records: [record(top, { result: "hit", actual: 8 })] }).past[0]!.picks;
    assert.deepEqual(alone.map((p) => [p.player, p.state, p.top, p.actual, p.chance]), [["Ada", "hit", true, 8, 0.59]]);
    const both = list([], { today: [noted(top)], records: [record(top, { result: "miss" })] }).past[0]!.picks;
    assert.deepEqual(both.map((p) => [p.state, p.top, p.at]), [["miss", true, at(-300)]]);
    const other = list([], { today: [noted(top, { result: "miss" })], records: [record(top)] }).past[0]!.picks;
    assert.deepEqual(other.map((p) => [p.state, p.top]), [["miss", true]]);
    // Leans were never good, and last week's are in the track record.
    assert.deepEqual(list([], { records: [record(top, { kind: "lean" }), record(top, { day: "2026-12-09", startsAt: "2026-12-10T00:00:00Z" })] }).past, []);
  });
});

describe("good picks: in words", () => {
  const call = (candidates: PickCandidate[]) => tonightCall(candidates, { now: NOW, payouts: FALLBACK_PAYOUTS, minEdge: 0.01, minEv: 0.02 });
  const words = (candidates: PickCandidate[], opts = {}) => {
    const c = call(candidates);
    return goodWords(list(candidates, { inEntry: new Map(c.entry?.legs.map((l) => [l.c.key, true])) }), c, bars, opts);
  };

  it("counts them, says what good means, and what to do with them", () => {
    const three = words([cand("Ada", 0.6), cand("Ben", 0.6), cand("Cole", 0.6)]);
    assert.equal(three.title, "3 good picks right now");
    assert.equal(words([cand("Ada", 0.6), cand("Ben", 0.6), cand("Cole", 0.6)], { again: true }).title, "Checking 3 good picks\u2026");
    assert.match(three.why, /at least 56 times in 100.*Good isn't safe/);
    assert.equal(three.then, "The desk would play all three together, as a 3-pick Power Play.");
    assert.equal(three.entry, true);
    const two = words([cand("Ada", 0.62), cand("Ben", 0.62)]);
    assert.equal(two.then, "The desk would play both together, as a 2-pick Power Play.");
    const one = words([cand("Ada", 0.6), cand("Ben", 0.5)]);
    assert.equal(one.title, "1 good pick right now");
    assert.equal(one.entry, false);
    assert.equal(one.then, "An entry takes at least two, and a weak one turns it into a losing entry.");
  });

  it("says so when the entry leans on picks that are short by themselves", () => {
    const one = words([cand("Ada", 0.64), cand("Ben", 0.54), cand("Cole", 0.54)]);
    assert.equal(one.title, "1 good pick right now");
    assert.equal(one.then, "The desk would play it with two more that are a little short by themselves, as a 3-pick Power Play.");
    const two = words([cand("Ada", 0.6), cand("Ben", 0.6), cand("Cole", 0.54)]);
    assert.equal(two.then, "The desk would play both with one more that's a little short by itself, as a 3-pick Power Play.");
    const none = words(["Ada", "Ben", "Cole", "Dee", "Eve", "Fay"].map((p) => cand(p, 0.5575)));
    assert.equal(none.title, "No pick is good by itself right now");
    assert.equal(none.then, "But five that are a little short by themselves are worth playing together, as a 5-pick Flex Play.");
    assert.equal(none.entry, true);
  });

  it("doesn't call one good before its number is sure", () => {
    const w = words([cand("Ada", 0.6, { lineAsOf: at(-15), was: 0.5 }), cand("Ben", 0.5)]);
    assert.equal(w.title, "No sure ones right now, 1 to check");
    assert.match(w.why, /Only play it if the app still shows the number/);
  });

  it("says when it's too early to expect any", () => {
    const none = [cand("Ada", 0.52)];
    assert.equal(words(none, { early: true }).title, "No good picks yet");
    assert.equal(words(none).title, "No good picks right now");
    assert.equal(words(none, { again: true }).title, "No good picks right now", "there's nothing to check");
    assert.equal(words(none).why, "The closest hits 52 times in 100, and it needs 56.");
  });

  it("names the closest when the day has no pick of the day", () => {
    const c = cand("Ada", 0.56);
    const lean = record(c, { kind: "lean", counted: 0.55 });
    assert.equal(closestWords(lean, [c], bars, NOW), "No pick of the day yet: that takes 58 in 100, enough for a 2-pick. The closest is Ada, less than 11.5 points, at about 56.");
    // Its number isn't up anymore.
    assert.match(closestWords(lean, [], bars, NOW)!, /The closest was Ada, less than 11\.5 points, at about 55\. Since then PrizePicks changed its number or took it down\.$/);
    assert.match(closestWords(lean, [cand("Ada", 0.5, { line: 10.5, since: at(-7) })], bars, NOW)!, /at about 55\. PrizePicks changed it to 10\.5 at 4:53 PM\.$/);
    assert.equal(closestWords(record(c), [c], bars, NOW), null);
    assert.equal(closestWords(lean, [c], bars, NOW + 90 * MIN), null);
    assert.equal(closestWords(null, [], bars, NOW), null);
  });
});
