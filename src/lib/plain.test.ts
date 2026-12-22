import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { InjuryNote } from "@/lib/context";
import { countedOf, gameKey, propKey, type PickCandidate } from "@/lib/pick";
import type { BuildReport } from "@/lib/entry-builder";
import {
  atLeast,
  backOnTen,
  barsFrom,
  buildWords,
  byGame,
  callWords,
  entryTitle,
  gameBetWords,
  gameWords,
  inEntryWords,
  inHundred,
  judge,
  judgeAll,
  lookAgain,
  marginFor,
  needInHundred,
  often,
  overTime,
  payoutCall,
  payWords,
  skipIf,
  plainPick,
  plainStat,
  pricedBy,
  didWords,
  eveningScore,
  eveningWords,
  holdBack,
  isGood,
  lately,
  oneWayWords,
  recentWords,
  resultWords,
  scoreWords,
  slipCall,
  sportName,
  stillEarly,
  tally,
  tempting,
  tieWords,
  togetherWords,
  tonightCall,
  wholeDollars,
  whyVerdict,
  winsWith,
  winWords,
  worthAt,
  type SlipFacts,
} from "@/lib/plain";
import type { PregameStatus } from "@/lib/pregame";
import { evaluateEntry, FALLBACK_PAYOUTS, findEntry } from "@/lib/pricing/pickem";
import type { Recent } from "@/lib/recent";

const NOW = Date.parse("2026-12-16T18:00:00Z");
const TIP = "2026-12-17T00:00:00Z"; // 6 hours out
const FRESH = "2026-12-16T17:55:00Z";
const bars = barsFrom(FALLBACK_PAYOUTS, 0.01, 0.02);
const OPTS = { now: NOW, payouts: FALLBACK_PAYOUTS, minEdge: 0.01, minEv: 0.02 };

/** A fresh, healthy line two books price, at the normal payout unless told otherwise. */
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
    startsAt: TIP,
    gameKey: "",
    fair: counted,
    counted,
    basis: "books",
    books: ["fanduel", "draftkings", "caesars", "betmgm"],
    pricesAsOf: FRESH,
    lineAsOf: FRESH,
    source: "board",
    rowId: `row-${player}`,
    adjusted: false,
    ...over,
  };
  c.propKey = over.propKey ?? propKey(c.player, c.stat, c.line);
  c.key = `${c.propKey}|${c.side}`;
  c.gameKey = over.gameKey ?? gameKey(c.team, c.opponent, c.startsAt, c.player);
  return c;
}

/** Games Less than 11.5 would have won and lost. */
const wins = (won: number, lost: number): Recent => ({ values: [...Array(won).fill(5), ...Array(lost).fill(20)], latest: "2026-12-10T00:00:00Z", gap: null });

const hurt = (level: InjuryNote["level"], part: string | null = "Ankle"): InjuryNote => ({
  player: "x",
  team: "DET",
  position: null,
  level,
  status: level,
  part,
  note: null,
  updated: null,
  returnDate: null,
});

describe("plain words: picks", () => {
  it("spells out PrizePicks' short stat names and leaves the rest alone", () => {
    assert.equal(plainStat("Pts+Rebs+Asts"), "points + rebounds + assists");
    assert.equal(plainStat("Pts+Rebs"), "points + rebounds");
    assert.equal(plainStat("Blks+Stls"), "blocks + steals");
    assert.equal(plainStat("3-PT Made"), "3-pointers made");
    assert.equal(plainStat("Rush+Rec Yds"), "rushing + receiving yards");
    assert.equal(plainStat("Pass Yards"), "passing yards");
    assert.equal(plainStat("FG Attempted"), "field goals attempted");
    assert.equal(plainStat("Shots On Goal"), "shots on goal");
    assert.equal(plainStat("Goalie Saves"), "goalie saves");
    assert.equal(plainStat("Longest Reception"), "longest reception");
    assert.equal(plainStat("Plus/Minus"), "plus/minus");
  });

  it("says a pick the way the app shows it, and what wins it", () => {
    const less = { side: "under" as const, line: 11.5, stat: "Points" };
    assert.equal(plainPick(less), "Less than 11.5 points");
    assert.equal(winsWith(less), "11 or fewer points");
    assert.equal(winsWith({ side: "over", line: 11.5, stat: "Points" }), "12 or more points");
    assert.equal(winsWith({ side: "over", line: 2, stat: "Shots On Goal" }), "3 or more shots on goal");
    assert.equal(winsWith({ side: "under", line: 2, stat: "Shots On Goal" }), "1 or fewer shots on goal");
    assert.equal(winsWith({ side: "under", line: 0.5, stat: "Goals" }), "no goals");
  });

  it("doesn't claim whole numbers for stats that don't come in them", () => {
    assert.equal(winsWith({ side: "over", line: 34.5, stat: "Fantasy Score" }), null);
    assert.equal(winsWith({ side: "under", line: 0.5, stat: "Plus/Minus" }), null);
    assert.equal(tieWords({ side: "over", line: 30, stat: "Fantasy Score" }), null);
  });

  it("explains a tie only when one can happen", () => {
    assert.equal(tieWords({ side: "over", line: 11.5, stat: "Points" }), null);
    assert.match(tieWords({ side: "over", line: 2, stat: "Shots On Goal" })!, /^Exactly 2 is a tie/);
  });
});

describe("plain words: chances", () => {
  it("rounds what a pick needs up", () => {
    assert.equal(needInHundred(0.57735), 58);
    assert.equal(needInHundred(0.55), 55);
    assert.equal(needInHundred(0.58), 58);
  });

  it("never rounds a chance across the bar it's held against", () => {
    for (const bar of [bars.need, bars.trio]) {
      for (let p = 0.4; p < 0.75; p += 0.0007) {
        const shown = inHundred(p, bar);
        assert.equal(shown >= needInHundred(bar), p >= bar, `${p} shown as ${shown} against ${bar}`);
      }
    }
    assert.equal(inHundred(0.576, bars.need), 57);
    assert.equal(inHundred(0.5774, bars.need), 58);
    assert.equal(inHundred(0.511, bars.need), 51);
  });

  it("takes its bars from the payout table", () => {
    assert.equal(bars.need, 0.57735);
    assert.ok(Math.abs(bars.play - 0.58735) < 1e-9);
    // Three picks right at the 3-pick bar still about break even at 6× when each is a point worse than it looks.
    assert.ok(Math.abs(6 * bars.trio ** 3 - (1 + marginFor(3, 0.02))) < 1e-9, `${bars.trio}`);
    assert.ok(6 * (bars.trio - 0.01) ** 3 > 0.998, `${bars.trio}`);
    // A bigger margin in Settings is asked for instead.
    assert.equal(marginFor(3, 0.1), 0.1);
    assert.ok(marginFor(6, 0.02) > marginFor(2, 0.02));
    assert.equal(needInHundred(bars.trio), 56);
    // No 3-pick in the table: the 2-pick's bar is the only one.
    const pairs = { ...FALLBACK_PAYOUTS, entries: FALLBACK_PAYOUTS.entries.filter((e) => e.picks === 2) };
    assert.equal(barsFrom(pairs, 0.01, 0.02).trio, 0.57735);
  });
});

describe("plain words: verdicts", () => {
  const of = (c: PickCandidate) => judge(c, bars, NOW).verdict;

  it("judges by the counted chance and what the pick pays", () => {
    assert.equal(of(cand("Ann", 0.6)), "play");
    assert.equal(of(cand("Ann", 0.6, { adjusted: true })), "check");
    assert.equal(of(cand("Ann", 0.6, { adjusted: null })), "check");
    // Short of what a 2-pick needs, but enough for a 3-pick, whatever PrizePicks may pay on it.
    assert.equal(of(cand("Ann", 0.58)), "trio");
    assert.equal(of(cand("Ann", 0.561)), "trio");
    assert.equal(of(cand("Ann", 0.561, { adjusted: true })), "trio");
    // It would break even, but that's within what these prices are off by.
    assert.equal(of(cand("Ann", 0.557)), "skip");
    assert.equal(of(cand("Ann", 0.53)), "skip");
    // The market's chance alone never earns a verdict.
    assert.equal(of(cand("Ann", 0.51, { fair: 0.62 })), "skip");
  });

  it("won't judge what it can't, and says why", () => {
    const one = judge(cand("Ann", 0.7, { books: ["fanduel"] }), bars, NOW);
    assert.equal(one.verdict, "unsure");
    assert.match(whyVerdict(one, bars), /^Too few sportsbooks/);
    // Three agree, and that has gone wrong too often.
    assert.equal(judge(cand("Ann", 0.7, { books: ["fanduel", "draftkings", "caesars"] }), bars, NOW).reason, "one_book");
    const old = judge(cand("Ann", 0.7, { pricesAsOf: "2026-12-16T09:00:00Z" }), bars, NOW);
    assert.equal(old.verdict, "unsure");
    assert.match(whyVerdict(old, bars), /too old/);
    assert.equal(of(cand("Ann", 0.7, { startsAt: "2026-12-16T17:00:00Z" })), "started");
  });

  it("waits for newer prices when PrizePicks' number is newer than the ones it has", () => {
    // Both seen just now, and it would be a very good pick: the prices are from before the number.
    const early = cand("Ann", 0.58, { fair: 0.65, early: true, since: "2026-12-16T17:54:00Z" });
    const j = judge(early, bars, NOW);
    assert.deepEqual([j.verdict, j.reason], ["unsure", "moved_since"]);
    assert.match(whyVerdict(j, bars), /newer than the sportsbooks' prices: it was new at 11:54 AM, after the desk read them.*Leave it until/);
    assert.match(whyVerdict(judge({ ...early, since: undefined }, bars, NOW), bars), /it was new, after the desk read them/);
    assert.equal(of({ ...early, counted: 0.51 }), "skip");
  });

  it("puts a doubtful player ahead of everything else it could say", () => {
    const j = judge(cand("Ann", 0.7, { injury: hurt("questionable"), books: ["fanduel"] }), bars, NOW);
    assert.equal(j.verdict, "sit");
    assert.match(whyVerdict(j, bars), /^Listed questionable \(ankle\)\. If they're cleared/);
    assert.match(whyVerdict(judge(cand("Ann", 0.7, { injury: hurt("out") }), bars, NOW), bars), /^Listed out \(ankle\)\. If a player doesn't play/);
    assert.equal(of(cand("Ann", 0.7, { injury: hurt("probable") })), "play");
  });

  it("explains a verdict without contradicting itself", () => {
    const said = (p: number, over: Partial<PickCandidate> = {}) => whyVerdict(judge(cand("Ann", p, over), bars, NOW), bars);
    assert.match(said(0.61), /about 61 times in 100\. It needs 58 in a 2-pick/);
    assert.match(said(0.511), /about 51 times in 100, a coin flip\. Even in a 3-pick it needs 56, so over time it loses money\.$/);
    assert.match(said(0.553), /about 55 times in 100\. Even in a 3-pick it needs 56/);
    assert.match(said(0.511, { adjusted: true }), /PrizePicks may also pay less/);
    assert.match(said(0.561), /about 56 times in 100\. That's good enough in a 3-pick if the other two are as good, but not in a 2-pick, where it needs 58\.$/);
    assert.match(said(0.581), /in a 2-pick it only breaks even\.$/);
    assert.match(said(0.561, { adjusted: true }), /PrizePicks may pay less than normal on it, so check the payout/);
    assert.match(said(0.6, { adjusted: null }), /can't see what PrizePicks pays/);
  });

  it("doesn't call a pick a loser when the entry it's in is worth playing", () => {
    const entry = (key: string) => findEntry(FALLBACK_PAYOUTS, key)!;
    const said = (p: number, key: string, over: Partial<PickCandidate> = {}, where?: string) => inEntryWords(judge(cand("Ann", p, over), bars, NOW), entry(key), bars, where);
    // The chances multiply: 60, 60 and 54 make a better 3-pick than three at 57.
    assert.deepEqual(said(0.54, "power-3"), {
      word: "Only with the others",
      why: "This hits about 54 times in 100. By itself that's short of the 56 it needs in a 3-pick, but the others in today's entry make up for it. Don't play it without them.",
    });
    assert.match(said(0.54, "power-3", { adjusted: null })!.why, /Don't play it without them\. PrizePicks may pay less than normal on it/);
    const pair = said(0.56, "power-2", {}, "on this slip")!;
    assert.equal(pair.word, "Only with the other");
    assert.match(pair.why, /about 56 times in 100\. By itself that's short of the 58 it needs in a 2-pick, but the other pick on this slip makes up for it\. Don't play it without that one\.$/);
    assert.match(said(0.58, "power-2")!.why, /only breaks even in a 2-pick, but the other pick in today's entry makes the two worth playing\.$/);
    // A 6-pick pays more for its risk, so it asks a little less of each pick.
    assert.equal(said(0.55, "power-6")!.word, "Good in a 6-pick");
    assert.match(said(0.55, "power-6")!.why, /about 55 times in 100\. That's enough in a 6-pick/);
    // Good enough by itself, or not one to judge: its own words do.
    assert.equal(said(0.56, "power-3"), null);
    assert.equal(said(0.6, "power-2"), null);
    assert.equal(said(0.54, "power-3", { injury: hurt("questionable") }), null);
  });

  it("says when an entry leans on its stronger picks", () => {
    const said = (key: string, ...ps: number[]) => togetherWords({ entry: findEntry(FALLBACK_PAYOUTS, key)!, legs: ps.map((p, i) => ({ c: cand(`P${i}`, p) })) } as Parameters<typeof togetherWords>[0], bars);
    assert.equal(said("power-3", 0.6, 0.57, 0.56), null);
    assert.equal(said("power-3", 0.6, 0.58, 0.54), "One of these is a little short by itself, and the stronger ones make up for it. So play all three or none.");
    assert.equal(said("power-3", 0.62, 0.55, 0.54), "Two of these are a little short by themselves, and the stronger one makes up for it. So play all three or none.");
    assert.equal(said("power-2", 0.68, 0.54), "One of these is a little short by itself, and the stronger one makes up for it. So play both or neither.");
  });
});

describe("plain words: the night's list", () => {
  it("shows each line once, on its likelier side", () => {
    const a = cand("Ann", 0.45, { side: "over" });
    const b = cand("Ann", 0.55, { side: "under" });
    const list = judgeAll([a, b], bars, NOW);
    assert.equal(list.length, 1);
    assert.equal(list[0]!.c.side, "under");
    // The sheet lists one side only: when the books like the other, that's the one shown.
    const flipped = judgeAll([cand("Bea", 0.4, { side: "over" })], bars, NOW);
    assert.equal(flipped[0]!.c.side, "under");
    assert.ok(Math.abs(countedOf(flipped[0]!.c) - 0.6) < 1e-9);
    assert.equal(flipped[0]!.verdict, "play");
  });

  it("keeps a line on the only side PrizePicks offers, and says so when the other is likelier", () => {
    const [j] = judgeAll([cand("Ann", 0.4, { side: "over", oneWay: true })], bars, NOW);
    assert.deepEqual([j!.c.side, j!.verdict], ["over", "skip"]);
    assert.equal(oneWayWords(j!.c), "Less is likelier, but the desk only sees More offered on this one.");
    assert.equal(oneWayWords(cand("Ann", 0.6, { side: "over", oneWay: true })), null);
    assert.equal(oneWayWords(cand("Ann", 0.4, { side: "over" })), null);
  });

  it("leaves out games that have started or are too far off", () => {
    assert.equal(judgeAll([cand("Ann", 0.6, { startsAt: "2026-12-16T17:00:00Z" }), cand("Bea", 0.6, { startsAt: "2026-12-19T00:00:00Z" })], bars, NOW).length, 0);
  });

  it("groups by game, soonest first, best pick first, whichever team the player is on", () => {
    const list = judgeAll(
      [
        cand("Late", 0.6, { team: "AAA", opponent: "BBB", startsAt: "2026-12-17T03:00:00Z" }),
        cand("Ann", 0.51, { team: "PHX", opponent: "DET" }),
        cand("Bea", 0.6, { team: "DET", opponent: "PHX" }),
        cand("Cat", 0.7, { team: "DET", opponent: "PHX", injury: hurt("questionable") }),
      ],
      bars,
      NOW,
    );
    const games = byGame(list);
    assert.deepEqual(games.map((g) => g.title), ["DET vs PHX", "AAA vs BBB"]);
    assert.deepEqual(games[0]!.picks.map((j) => j.c.player), ["Bea", "Ann", "Cat"]);
    assert.deepEqual(tally(list), { play: 2, check: 0, trio: 0, number: 0, skip: 1, sit: 1, unsure: 0, started: 0 });
  });

  it("keeps a game together when only some of its players' teams are known, or none", () => {
    const game = (id: string, teams: [string, string] | null) => ({ team: null, opponent: null, game: { id, teams } });
    const at = (c: PickCandidate) => ({ ...c, gameKey: gameKey(c.team, c.opponent, c.startsAt, c.player, c.game) });
    const list = judgeAll(
      [
        at(cand("Ann", 0.51, { team: "PHX", opponent: "DET" })),
        at(cand("Bea", 0.52, game("g1", ["DET", "PHX"]))),
        at(cand("Dee", 0.51, game("g2", null))),
        at(cand("Cat", 0.52, game("g2", null))),
        at(cand("Eve", 0.51, game("g3", null))),
        at(cand("Fay", 0.51, { team: null, opponent: null })),
      ],
      bars,
      NOW,
    );
    assert.deepEqual(byGame(list).map((g) => [g.title, g.picks.map((j) => j.c.player)]), [
      ["Cat's game", ["Cat", "Dee"]],
      ["DET vs PHX", ["Bea", "Ann"]],
      ["Eve", ["Eve"]],
      ["Fay", ["Fay"]],
    ]);
    assert.match(gameWords(list.find((j) => j.c.player === "Bea")!.c), /^DET vs PHX, /);
  });

  it("points out picks that are hot lately but not good enough", () => {
    const list = judgeAll(
      [
        // Less than 11.5 wins with 5 and loses with 20.
        cand("Hot", 0.51, { recent: wins(8, 2) }),
        cand("Hotter", 0.52, { recent: wins(9, 1) }),
        cand("Hotter", 0.51, { propKey: "Hotter again", recent: wins(8, 2) }),
        cand("Good", 0.6, { recent: wins(10, 0) }),
        cand("Few", 0.51, { recent: wins(3, 0) }),
        cand("Cold", 0.51, { recent: wins(5, 5) }),
        cand("Unread", 0.51),
      ],
      bars,
      NOW,
    );
    assert.deepEqual(tempting(list).map((j) => j.c.player), ["Hotter", "Hot"]);
    // Not a warning about a pick the page says to play.
    const hot = list.find((j) => j.c.player === "Hot")!;
    assert.deepEqual(tempting(list, new Set([hot.c.key])).map((j) => j.c.player), ["Hotter"]);
  });
});

describe("plain words: tonight's answer", () => {
  const names = (c: ReturnType<typeof tonightCall>) => c.entry?.legs.map((l) => l.c.player) ?? [];

  it("says nothing is worth it when nothing is, with the likeliest first", () => {
    const call = tonightCall([cand("Ann", 0.511, { adjusted: true }), cand("Bea", 0.505), cand("Cat", 0.508), cand("Ann", 0.509, { stat: "Rebounds" })], OPTS);
    assert.equal(call.kind, "nothing");
    assert.equal(call.entry, null);
    // One pick a player, whatever PrizePicks pays on it.
    assert.deepEqual(call.closest.map((c) => c.player), ["Ann", "Cat", "Bea"]);
    const { title, why } = callWords(call, bars);
    assert.equal(title, "Nothing worth betting right now");
    assert.match(why, /^4 picks checked\. The closest hits about 51 times in 100, and even in a 3-pick it needs about 56/);
    // Hours before the games, finding nothing isn't the last word.
    assert.match(callWords(call, bars, { early: true }).title, /early/);
    assert.match(callWords(call, bars, { early: true }).why, /so far\./);
  });

  it("counts a line once, however many sides of it there are", () => {
    assert.equal(tonightCall([cand("Ann", 0.52), cand("Ann", 0.48, { side: "over" }), cand("Bea", 0.51)], OPTS).judged, 2);
    // Listed on its less likely side only: the entry takes the other, as the list below it does.
    const listed = [cand("Ann", 0.38, { side: "over" }), cand("Bea", 0.62)];
    assert.deepEqual(tonightCall(listed, OPTS).entry!.legs.map((l) => l.c.side), ["under", "under"]);
    assert.deepEqual(judgeAll(listed, bars, NOW).map((j) => j.c.side), ["under", "under"]);
  });

  it("plays the best entry of normal-payout picks, one per game", () => {
    const call = tonightCall([cand("Ann", 0.62), cand("Bea", 0.61), cand("Cat", 0.6), cand("Dee", 0.64, { gameKey: "same" }), cand("Eve", 0.63, { gameKey: "same" })], OPTS);
    assert.equal(call.kind, "play");
    const games = call.entry!.legs.map((l) => l.c.gameKey);
    assert.equal(new Set(games).size, games.length);
    assert.ok(call.entry!.result!.ev >= 0.02);
    assert.equal(call.needs, null);
  });

  it("finds a 3-pick in picks too weak for a 2-pick", () => {
    const three = ["Ann", "Bea", "Cat"].map((n) => cand(n, 0.56, { adjusted: true }));
    const call = tonightCall(three, OPTS);
    assert.equal(call.kind, "check");
    assert.equal(call.entry!.entry.picks, 3);
    assert.equal(call.normal, 6);
    // What they'd still have to pay with each of them a point worse than it looks.
    assert.equal(call.needs, worthAt(call.entry!.result!.pAll, marginFor(3, 0.02)));
    assert.equal(atLeast(call.needs!), "6×");
    const { title, why } = callWords(call, bars);
    assert.match(title, /three picks/);
    assert.match(why, /^These three are good enough at PrizePicks' normal 6×/);
    // Two of them aren't an entry, and the page says what's missing.
    const two = tonightCall(three.slice(0, 2), OPTS);
    assert.deepEqual([two.kind, two.good], ["short", 2]);
    assert.match(callWords(two, bars).title, /Two good picks/);
  });

  it("never calls it worth playing on picks that may pay less", () => {
    const call = tonightCall([cand("Ann", 0.64, { adjusted: true }), cand("Bea", 0.63, { adjusted: null }), cand("Cat", 0.51, { adjusted: true })], OPTS);
    assert.equal(call.kind, "check");
    // A third pick that's a coin flip adds a miss and nothing else.
    assert.deepEqual(names(call), ["Ann", "Bea"]);
    assert.equal(call.normal, 3);
    // What two picks like these call for, plus their own error.
    assert.equal(call.needs, worthAt(call.entry!.result!.pAll, marginFor(2, 0.02)));
    assert.match(callWords(call, bars).why, /^These two .* normal 3×/);
  });

  it("offers picks that may pay less as Power Plays only, with one payout to check", () => {
    const six = ["Ann", "Bea", "Cat", "Dee", "Eve", "Fay"].map((n) => cand(n, 0.6, { adjusted: true }));
    assert.equal(tonightCall(six, OPTS).entry!.entry.entryType, "power");
  });

  it("takes a bigger entry only when it's clearly better", () => {
    const at = (p: number, n: number) => tonightCall(Array.from({ length: n }, (_, i) => cand(`P${i}`, p, { adjusted: true })), OPTS).entry?.entry.picks ?? 0;
    // As good in threes as in sixes: fewer picks to miss, and fewer that may pay less.
    assert.equal(at(0.57, 6), 3);
    assert.equal(at(0.62, 6), 3);
    // Good enough for a 6-pick and nothing smaller.
    assert.equal(at(0.5575, 6), 6);
    assert.equal(at(0.5575, 4), 0);
    // It would make money at what it says, but not with every pick a point worse.
    assert.equal(at(0.5535, 6), 0);
  });

  it("says so when there's one good pick and nothing to go with it", () => {
    const one = tonightCall([cand("Ann", 0.6), cand("Bea", 0.505), cand("Cat", 0.5)], OPTS);
    assert.deepEqual([one.kind, one.good], ["short", 1]);
    assert.match(callWords(one, bars).why, /^PrizePicks needs at least two/);
    assert.equal(tonightCall([cand("Ann", 0.64)], OPTS).kind, "short");
    // The good one is named even when it's the kind that may pay less.
    const odd = tonightCall([cand("Ann", 0.6, { adjusted: true }), cand("Bea", 0.505)], OPTS);
    assert.deepEqual([odd.kind, odd.closest[0]!.player], ["short", "Ann"]);
    assert.match(callWords(tonightCall([cand("Ann", 0.56)], OPTS), bars).why, /^It's good enough for a 3-pick, but nothing else/);
    // Good picks that all sit in one game count as one: they'd win or lose together.
    const same = ["Ann", "Bea", "Cat"].map((n) => cand(n, 0.57, { gameKey: "same" }));
    const crowded = tonightCall(same, OPTS);
    assert.deepEqual([crowded.kind, crowded.good, crowded.goodPlayers], ["short", 1, 3]);
    assert.match(callWords(crowded, bars).title, /all in one game/);
  });

  it("never builds on a player who may not play", () => {
    const call = tonightCall([cand("Ann", 0.7, { injury: hurt("questionable") }), cand("Bea", 0.7), cand("Cat", 0.505)], OPTS);
    assert.equal(call.entry?.legs.some((l) => l.c.player === "Ann") ?? false, false);
  });

  it("tells waiting for prices from having no games", () => {
    assert.equal(tonightCall([cand("Ann", 0.6, { books: ["fanduel"] })], OPTS).kind, "wait");
    assert.equal(tonightCall([], OPTS).kind, "empty");
    assert.equal(tonightCall([cand("Ann", 0.6, { startsAt: "2026-12-16T17:00:00Z" })], OPTS).kind, "empty");
  });

  it("says when to look again", () => {
    const l = lookAgain([{ startsAt: "2026-12-16T18:30:00Z" }, { startsAt: TIP }, { startsAt: null }], NOW)!;
    assert.equal(l.first, "2026-12-17T00:00:00.000Z");
    assert.equal(l.at, "2026-12-16T23:00:00.000Z");
    assert.equal(lookAgain([{ startsAt: "2026-12-16T18:30:00Z" }], NOW), null);
  });
});

describe("plain words: numbers PrizePicks may have changed", () => {
  const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

  it("says to look in the app at a pick that turned good after its number was read", () => {
    const turned = judge(cand("Ann", 0.6, { lineAsOf: ago(50), was: 0.5 }), bars, NOW);
    assert.equal(turned.verdict, "number");
    const why = whyVerdict(turned, bars);
    assert.match(why, /^The sportsbooks' prices moved after the desk last saw PrizePicks' number at 11:10 AM, so PrizePicks has probably changed it too\. Look in the app: if it still says 11\.5, this hits about 60 times in 100/);
    assert.match(why, /it needs 56 in a 3-pick or 58 in a 2-pick\. If it's another number, leave it\.$/);
    // Good back then too, but hours ago.
    const old = judge(cand("Ann", 0.56, { lineAsOf: ago(200), was: 0.56 }), bars, NOW);
    assert.equal(old.verdict, "number");
    assert.match(whyVerdict(old, bars), /^The desk last saw PrizePicks' number at 8:40 AM, so it may have changed since\. .* needs 56 in a 3-pick\. If/);
    // Not a reason to look when it wouldn't be good anyway, and no reason to play someone hurt.
    assert.equal(judge(cand("Ann", 0.52, { lineAsOf: ago(50), was: 0.5 }), bars, NOW).verdict, "skip");
    assert.equal(judge(cand("Ann", 0.6, { lineAsOf: ago(50), was: 0.5, injury: hurt("questionable") }), bars, NOW).verdict, "sit");
    assert.equal(isGood("number"), false);
    const order = judgeAll([cand("Cat", 0.51), cand("Ann", 0.7, { lineAsOf: ago(50), was: 0.5 }), cand("Bea", 0.56)], bars, NOW);
    assert.deepEqual(order.map((j) => j.verdict), ["trio", "number", "skip"]);
  });

  it("builds an entry on numbers just seen before any other, and says when it can't", () => {
    const good = [cand("Ann", 0.6), cand("Bea", 0.6)];
    const older = [cand("Cat", 0.66, { lineAsOf: ago(40), was: 0.66 }), cand("Dee", 0.65, { lineAsOf: ago(45), was: 0.65 })];
    const now = tonightCall([...older, ...good], OPTS);
    assert.deepEqual([now.entry!.legs.map((l) => l.c.player).sort(), now.old, now.recheck], [["Ann", "Bea"], false, false]);
    assert.equal(now.numbersAt, FRESH);

    const then = tonightCall(older, OPTS);
    assert.deepEqual([then.kind, then.old, then.recheck, then.numbersAt], ["play", true, true, ago(45)]);
    const { title, why } = callWords(then, bars);
    assert.equal(title, "Worth playing, if the app still shows these numbers");
    assert.match(why, /last saw PrizePicks' numbers on them at 11:15 AM, so check each one in the app\. If one has changed, skip the entry\.$/);
    const odd = callWords(tonightCall(older.map((c) => ({ ...c, adjusted: true })), OPTS), bars);
    assert.match(odd.title, /if the numbers and the payout are right/);
    assert.match(odd.why, /if a number has changed, skip the entry, and look at the payout/);
  });

  it("waits with an entry while the desk can still read its numbers again", () => {
    const picks = [cand("Ann", 0.62), cand("Bea", 0.61)];
    // The check before games is stricter: these were read at its last look.
    const call = tonightCall(picks, { ...OPTS, settled: (c) => c.player === "Ann" });
    assert.deepEqual([call.kind, call.recheck, call.old], ["play", true, false]);
    assert.equal(holdBack(call, { confirms: null }), call);
    assert.equal(holdBack(call, undefined), call);
    const held = holdBack(call, { confirms: "any" });
    assert.deepEqual([held.kind, held.entry, held.held], ["hold", null, 2]);
    const { title, why } = callWords(held, bars, { nextLookAt: "2026-12-16T22:40:00Z" });
    assert.equal(title, "Checking PrizePicks' numbers first");
    assert.match(why, /^The desk may have two picks worth playing together, but it last saw .* at 11:55 AM, .* next check, around 4:40 PM, and shows the entry if they still hold\.$/);
    // Nothing to wait for when every number is settled.
    const settled = tonightCall(picks, { ...OPTS, settled: () => true });
    assert.equal(holdBack(settled, { confirms: "any" }), settled);
  });
});

describe("plain words: where a chance comes from", () => {
  it("names the books, or says it's only the cheat sheet", () => {
    assert.equal(pricedBy(cand("Ann", 0.52)), "4 sportsbooks, 11:55 AM");
    assert.equal(pricedBy(cand("Ann", 0.52, { books: ["fanduel"], pricesAsOf: null })), "1 sportsbook");
    assert.match(pricedBy(cand("Ann", 0.52, { basis: "sheet" })), /^Only the free cheat sheet, 11:55 AM\. It runs high/);
  });

  it("explains recent games that disagree with the price, and only those", () => {
    const go = "The sportsbooks know all that, and count injuries, playing time and the opponent too, so go by the price.";
    assert.equal(recentWords(cand("Ann", 0.53, { recent: wins(1, 9) })), `Went over 11.5 in 9 of the last 10 games, so Less would have won only 1. ${go}`);
    assert.equal(recentWords(cand("Ann", 0.52, { recent: wins(9, 1) })), `Went under 11.5 in 9 of the last 10 games. ${go}`);
    assert.equal(recentWords(cand("Ann", 0.53, { recent: wins(6, 4) })), "Went under 11.5 in 6 of the last 10 games.");
    assert.equal(recentWords(cand("Ann", 0.53, { recent: wins(0, 2) })), "Went over 11.5 in all of the last 2 games, so Less would have won none.");
    assert.equal(recentWords(cand("Ann", 0.53, { recent: wins(0, 1) })), "Went over 11.5 in the last game, so Less would have won nothing.");
    assert.equal(recentWords(cand("Ann", 0.53)), null);
    assert.equal(recentWords(cand("Ann", 0.53, { recent: null })), null);
  });

  it("says what the player did, not only the pick's record, so a Less never reads backwards", () => {
    // Dec 16, 2026: RJ Barrett's real last 10 in points + assists. The desk liked Less than 19.5 and said "1 of the last 9 would have won".
    const recent = { values: [21, 20, 27, 20, 36, 19, 21, 31, 25, 29], latest: "2026-12-13T23:00:00Z", gap: { days: 23, since: 2, minutes: 26, before: 34.6 } };
    const less = cand("RJ Barrett", 0.56, { stat: "Pts+Asts", line: 19.5, side: "under", recent });
    assert.equal(didWords(less), "Went over 19.5 in 9 of the last 10 games");
    assert.match(recentWords(less)!, /^Went over 19\.5 in 9 of the last 10 games, so Less would have won only 1\. Only 2 games back after 23 days off, playing 26 minutes a game \(35 before\)\. The sportsbooks know/);
    const more = { ...less, side: "over" as const };
    assert.equal(didWords(more), didWords(less));
    assert.doesNotMatch(recentWords(more)!, /would have won/);
    assert.deepEqual([lately(less)!.won, lately(more)!.won], [1, 9]);
  });

  it("names ties, and a player who hasn't played in a while", () => {
    const tied = { values: [5, 6, 4, 5, 7, 8], latest: "2026-12-13T23:00:00Z", gap: null };
    assert.equal(didWords({ line: 5, side: "over", recent: tied }), "Went over 5 in 3 of the last 6 games, under in 1 and landed on it in 2");
    assert.equal(didWords({ line: 5, side: "over", recent: { ...tied, values: [5, 5] } }), "Landed on exactly 5 in all of the last 2 games");
    const out = { values: [20, 21], latest: "2026-10-23T23:00:00Z", gap: { days: 54, since: 0, minutes: null, before: 30 } };
    assert.match(recentWords(cand("Jalen Duren", 0.5, { side: "over", recent: out }))!, /Hasn't played in 54 days, since Oct 23\./);
    // A league without playing time in its box scores.
    const nfl = { ...out, gap: { days: 28, since: 1, minutes: null, before: null } };
    assert.match(recentWords(cand("A", 0.5, { side: "over", recent: nfl }))!, /Only 1 game back after 28 days off\./);
  });
});

describe("plain words: the check before games", () => {
  const record: PregameStatus["record"] = { since: null, nights: 0, entries: 0, scored: 0, hit: 0, chances: [], picks: { graded: 0, hits: 0, expected: 0 }, close: null };
  // Games at 6 PM Central, so it looks from 4:30.
  const waiting: PregameStatus = {
    off: null,
    cap: 3,
    left: 50,
    active: false,
    every: null,
    opensAt: "2026-12-16T22:30:00Z",
    firstGame: TIP,
    nextLookAt: "2026-12-16T22:30:00Z",
    confirms: null,
    board: null,
    today: null,
    before: null,
    record,
    older: null,
  };
  const at = (time: string) => Date.parse(`2026-12-16T${time}:00Z`);
  const looked = (time: string, over: Partial<NonNullable<PregameStatus["today"]>> = {}): PregameStatus => ({
    ...waiting,
    active: true,
    today: { looks: 3, lookedAt: `2026-12-16T${time}:00Z`, checked: 240, spent: 1, pages: [], picks: [], sure: [], entry: null, reread: null, ...over },
  });

  it("says when it starts, and that nothing yet isn't the last word", () => {
    assert.equal(eveningWords(waiting, NOW, false), "From 4:30 PM today the desk checks by itself every 10 minutes until the games start. Look again after that.");
    assert.match(eveningWords(waiting, NOW - 24 * 3600_000, false)!, /^From Wed 4:30 PM the desk/);
    // With PropLine it looks all day, and faster from then on.
    const allDay = { ...waiting, active: true, every: 20 * 60_000 };
    assert.equal(eveningWords(allDay, NOW, false), "The desk is checking every 20 minutes. From 4:30 PM today it checks every 2 minutes, and that's when good picks mostly turn up. Look again after that.");
    assert.match(eveningWords({ ...looked("17:20"), every: 10 * 60_000 }, at("17:25"), false)!, /^The desk is checking every 10 minutes, last at 11:20 AM\. From 4:30 PM today/);
    assert.equal(stillEarly(waiting, NOW), true);
    assert.equal(stillEarly(waiting, at("22:31")), false);
  });

  it("says it's on it, then when it last looked", () => {
    assert.match(eveningWords(waiting, at("22:31"), false)!, /checking them now/);
    // A look before noon's games says nothing about tonight's.
    assert.match(eveningWords(looked("17:20"), at("22:31"), false)!, /checking them now/);
    assert.equal(eveningWords(looked("23:10"), at("23:15"), true), "The desk is checking every 10 minutes until the games start: last at 5:10 PM. This page updates by itself.");
    assert.match(eveningWords({ ...looked("23:14"), every: 2 * 60_000 }, at("23:15"), true)!, /^The desk is checking every 2 minutes until the games start: last at 5:14 PM\./);
  });

  it("explains an entry that was here and isn't anymore", () => {
    const gone = looked("23:10", { entry: { at: "2026-12-16T22:41:00Z", entry: "power-3" } });
    assert.match(eveningWords(gone, at("23:15"), false)!, /The 3-pick it found at 4:41 PM isn't worth it anymore/);
    assert.doesNotMatch(eveningWords(gone, at("23:15"), true)!, /anymore/);
    // Old news a couple of hours later.
    assert.doesNotMatch(eveningWords(gone, at("23:15") + 2 * 3600_000, false)!, /anymore/);
  });

  it("says when PrizePicks had changed the numbers it was about to show", () => {
    const entry = { at: "2026-12-16T22:41:00Z", entry: "power-3" };
    const said = (asked: number, stood: number, over = {}) => eveningWords(looked("23:10", { reread: { at: "2026-12-16T23:10:00Z", asked, stood }, ...over }), at("23:15"), false)!;
    assert.match(said(3, 1), /At 5:10 PM it looked like there were picks worth playing, but PrizePicks had changed 2 of its 3 numbers, so the desk left them out\.$/);
    assert.match(said(2, 0), /PrizePicks had changed its numbers, so/);
    assert.match(said(1, 0), /PrizePicks had changed its number, so/);
    assert.doesNotMatch(said(3, 3), /changed/);
    // An entry found since is the later news, and one still up needs no words.
    assert.match(said(3, 1, { entry: { ...entry, at: "2026-12-16T23:12:00Z" } }), /isn't worth it anymore/);
    assert.match(said(3, 1, { entry }), /had changed 2 of its 3/);
    assert.doesNotMatch(eveningWords(looked("23:10", { entry, reread: { at: "2026-12-16T23:10:00Z", asked: 3, stood: 1 } }), at("23:15"), true)!, /changed|anymore/);
  });

  it("says nothing when it's off or no games are left", () => {
    assert.equal(eveningWords({ ...waiting, off: "no_books" }, NOW, false), null);
    assert.equal(eveningWords({ ...waiting, opensAt: null, firstGame: null }, NOW, false), null);
    assert.equal(stillEarly({ ...waiting, off: "switched_off" }, NOW), false);
    assert.equal(stillEarly(undefined, NOW), false);
  });

  it("keeps score of what it found, against what the chances said", () => {
    assert.equal(eveningScore({ record, older: null }), null);
    const some = { ...record, picks: { graded: 12, hits: 8, expected: 6.9 } };
    assert.equal(eveningScore({ record: some, older: null }), "Good picks from the check before games: 8 of 12 hit, and their chances said about 7. That's too few to prove anything yet.");
    assert.doesNotMatch(eveningScore({ record: { ...record, picks: { graded: 80, hits: 46, expected: 46.2 } }, older: null })!, /too few/);
    // New rules start a new record, and the old one is still told.
    assert.equal(eveningScore({ record, older: some }), "The desk got stricter about what counts as good, so this starts over. Before that, 8 of 12 hit, and their chances said about 7.");
  });
});

describe("plain words: the slip", () => {
  const entry = (key: string, p: number, pays?: number) => {
    const e = findEntry(FALLBACK_PAYOUTS, key)!;
    return evaluateEntry(new Array(e.picks).fill(p), pays == null ? e : { ...e, payouts: [{ hits: e.picks, multiplier: pays }] });
  };
  const call = (over: Partial<SlipFacts>) =>
    slipCall({ picks: 2, stage: "before", fix: null, oneTeam: false, entry: entry("power-2", 0.5), shown: null, odd: 0, alts: false, changed: 0, minEv: 0.02, ...over });

  it("says play, break even or don't at the normal payout", () => {
    assert.equal(call({ entry: entry("power-2", 0.6) }).verdict, "play"); // +8%
    assert.equal(call({ entry: entry("power-2", 0.58) }).verdict, "even"); // +0.9%
    assert.equal(call({ entry: entry("power-2", 0.52) }).verdict, "no");
    assert.match(call({ entry: entry("power-2", 0.52) }).why, /don't hit often enough for what it pays\.$/);
  });

  it("asks for the payout when PrizePicks may pay less, unless the normal one already loses", () => {
    const c = call({ entry: entry("power-2", 0.62), odd: 1 });
    assert.equal(c.verdict, "check");
    assert.match(c.why, /^PrizePicks may pay less than normal on 1 of these 2 picks\./);
    assert.match(call({ entry: entry("power-2", 0.62), odd: 2 }).why, /on both of these picks\./);
    assert.match(call({ entry: entry("power-2", 0.52), odd: 1 }).why, /even at PrizePicks' normal payout\.$/);
    assert.equal(call({ entry: entry("power-2", 0.58), odd: 1 }).verdict, "no");
  });

  it("never calls a goblin or demon entry off without its payout: demons pay more", () => {
    assert.equal(call({ entry: entry("power-2", 0.4), odd: 1, alts: true }).verdict, "check");
  });

  it("judges a typed payout by what these picks need", () => {
    assert.equal(call({ entry: entry("power-2", 0.62, 3), shown: 3, odd: 2 }).title, "Worth playing at 3×"); // needs 2.60
    assert.equal(call({ entry: entry("power-2", 0.62, 2.62), shown: 2.62, odd: 2 }).verdict, "even");
    const no = call({ entry: entry("power-2", 0.62, 2.3), shown: 2.3, odd: 2 });
    assert.equal(no.title, "Skip it: 2.3× isn't enough");
    assert.match(no.why, /pay 2\.7× or more/);
  });

  it("only holds if the numbers do, once PrizePicks has probably changed one", () => {
    const play = call({ entry: entry("power-2", 0.6), changed: 1 });
    assert.deepEqual([play.verdict, play.title], ["play", "Worth playing, if the numbers still match"]);
    assert.match(play.why, /But PrizePicks has probably changed one of these numbers since the desk last saw it, so look at each in the app first\.$/);
    const pays = call({ entry: entry("power-2", 0.62), odd: 1, changed: 2 });
    assert.deepEqual([pays.verdict, pays.title], ["check", "Check the numbers and the payout first"]);
    assert.match(pays.why, /^PrizePicks has probably changed 2 of these numbers since the desk last saw them\./);
    assert.equal(call({ entry: entry("power-2", 0.62, 3), shown: 3, odd: 2, changed: 1 }).title, "Worth playing at 3×, if the numbers still match");
    // One that loses anyway isn't saved by its numbers.
    assert.equal(call({ entry: entry("power-2", 0.52), changed: 1 }).title, "Don't play this one");
  });

  it("puts what has to be fixed before whether it pays", () => {
    const good = entry("power-2", 0.65);
    assert.equal(call({ entry: good, fix: "Fix 1 pick before you play" }).verdict, "fix");
    assert.equal(call({ entry: good, oneTeam: true }).verdict, "fix");
    assert.equal(call({ picks: 1, entry: null }).verdict, "one");
    assert.equal(call({ entry: good, stage: "under_way", fix: "1 game has started" }).verdict, "started");
    assert.equal(call({ entry: good, stage: "logged" }).verdict, "in");
  });

  it("says how often it makes money", () => {
    assert.equal(winWords(entry("power-2", 0.52)), "Both hit about 27 times in 100.");
    assert.equal(winWords(entry("power-6", 0.4)), "All 6 hit about once in 240 tries.");
    assert.equal(winWords(entry("flex-3", 0.52)), "All 3 hit about 14 times in 100.");
    assert.match(winWords(entry("flex-5", 0.52)), /^You'd make money about \d+ times in 100\.$/);
  });

  it("says what the builder did", () => {
    const built = (n: number, asked: number, over: Partial<Extract<BuildReport, { kind: "built" }>> = {}): BuildReport => ({
      kind: "built",
      asked,
      league: null,
      legs: Array.from({ length: n }, (_, i) => ({ c: { ...cand(`P${i}`, 0.55), cushion: 0, confidence: "low" as const } as never, clears: false, bent: [] })),
      leftOut: null,
      bent: null,
      fits: findEntry(FALLBACK_PAYOUTS, "flex-5")!,
      clearing: 0,
      adjusted: false,
      ...over,
    });
    assert.equal(buildWords(built(5, 5)), "Added the 5 likeliest picks the desk can find.");
    assert.equal(buildWords(built(3, 5, { league: "NHL" })), "Found 3 picks, not 5: that's everyone in NHL the desk can judge right now.");
    assert.match(buildWords(built(5, 5, { leftOut: "Left out Al Bo: questionable (ankle)." })), /Left out Al Bo/);
    assert.match(buildWords({ kind: "nothing", asked: 5, found: 1, league: "NHL", noLines: false }), /only one pick in NHL .* Try all sports\.$/);
    assert.match(buildWords({ kind: "nothing", asked: 5, found: 0, league: null, noLines: true }), /still loading/);
  });
});

describe("plain words: money", () => {
  const pays = (key: string) => payWords(findEntry(FALLBACK_PAYOUTS, key)!);

  it("says what every entry pays", () => {
    assert.equal(pays("power-2"), "Pays 3× your money if both hit and nothing if one misses.");
    assert.equal(pays("power-3"), "Pays 6× your money if all 3 hit and nothing if one misses.");
    assert.equal(pays("flex-2"), "Pays 2× your money if both hit and gives 50% back if one misses.");
    assert.equal(pays("flex-3"), "Pays 3× your money if all 3 hit and gives your money back if one misses.");
    assert.equal(pays("flex-4"), "Pays 6× your money if all 4 hit and 1.5× if one misses.");
    assert.equal(pays("flex-5"), "Pays 10× your money if all 5 hit, 2× if one misses, and gives 40% back if two miss.");
    assert.equal(pays("power-6"), "Pays 37.5× your money if all 6 hit and nothing if one misses.");
    assert.equal(entryTitle({ entryType: "flex", picks: 5 }), "5-pick Flex Play");
  });

  it("rounds the payout to look for up, so meeting it always pays", () => {
    for (let need = 2; need < 12; need += 0.037) assert.ok(Number.parseFloat(atLeast(need)) >= need - 1e-9, String(need));
    assert.equal(atLeast(2.64), "2.7×");
    assert.equal(atLeast(2.7), "2.7×");
    assert.equal(atLeast(233.21), "234×");
  });

  it("says when the app pays too little for a good entry", () => {
    const skip = (key: string, pAll: number) => skipIf(findEntry(FALLBACK_PAYOUTS, key)!, pAll, 0.02);
    assert.equal(skip("power-3", 0.172), "Skip it if the app shows less than 6×.");
    assert.equal(skip("power-3", 0.244), "Skip it if the app shows less than 4.2×.");
    assert.equal(skip("flex-5", 0.051), "Skip it if the app shows less than that.");
  });

  it("quotes a payout that really is worth playing", () => {
    for (let p = 0.02; p < 0.9; p += 0.0137) {
      const shown = Number.parseFloat(atLeast(worthAt(p, 0.02)));
      assert.equal(payoutCall({ ev: p * shown - 1, pAll: p, shown, minEv: 0.02 }).verdict, "play", String(p));
      // A tenth less isn't.
      assert.notEqual(payoutCall({ ev: p * (shown - 0.1) - 1, pAll: p, shown: shown - 0.1, minEv: 0.02 }).verdict, "play", String(p));
    }
  });

  it("says how often in numbers people can picture", () => {
    assert.equal(often(0.314), "about 31 times in 100");
    assert.equal(often(0.0211), "about 2 times in 100");
    assert.equal(often(0.012), "about once in 83 tries");
    assert.equal(often(0.00032), "about once in 3,100 tries");
    assert.equal(often(0), "never");
  });

  it("calls sports what people call them", () => {
    assert.deepEqual(["NBA", "CFB", "SOCCER", "TENNIS", "WNBA"].map(sportName), ["NBA", "College football", "Soccer", "Tennis", "WNBA"]);
  });

  it("puts bets on games in words", () => {
    const bet = (market: "moneyline" | "spread" | "total", pick: "home" | "over" | "under", line: number | null, league = "NBA") => gameBetWords({ market, pick, line, team: "Lakers", league });
    assert.equal(bet("moneyline", "home", null), "Lakers to win");
    assert.equal(bet("spread", "home", -8.5), "Lakers to win by 9 or more");
    assert.equal(bet("spread", "home", -8), "Lakers to win by 9 or more");
    assert.equal(bet("spread", "home", 8.5), "Lakers to win, or lose by 8 or fewer");
    assert.equal(bet("spread", "home", 8), "Lakers to win, or lose by 7 or fewer");
    assert.equal(bet("spread", "home", 1.5), "Lakers to win, or lose by just 1");
    assert.equal(bet("spread", "home", 0.5), "Lakers not to lose");
    assert.equal(bet("total", "over", 226.5), "227 or more total points");
    assert.equal(bet("total", "under", 226.5), "226 or fewer total points");
    assert.equal(bet("total", "under", 226), "225 or fewer total points");
    assert.equal(bet("total", "over", 5.5, "NHL"), "6 or more total goals");
  });

  it("talks about money in tens", () => {
    assert.equal(backOnTen(0.784), "$7.84");
    assert.equal(overTime(0.784), "Over time, for every $10 you play, you'd get about $7.84 back on average, so it loses money.");
    assert.equal(overTime(1.08), "Over time, for every $10 you play, you'd get about $10.80 back on average.");
    assert.equal(wholeDollars(8.99), 8);
  });

  it("sums up your bets", () => {
    const of = (over: object) => ({ bets: 5, settled: 5, open: 0, openStake: 0, profit: 12.5, expected: -1.2, ...over });
    assert.equal(resultWords(of({ bets: 0, settled: 0 }), 0, 0).title, "No bets saved yet");
    assert.deepEqual(resultWords(of({ bets: 1, settled: 0, open: 1, openStake: 10, profit: 0 }), 0, 0), {
      title: "Nothing finished yet",
      why: "$10.00 on 1 bet is still in play. It scores itself after the games.",
    });
    assert.deepEqual(resultWords(of({}), 2, 3), { title: "You're up $12.50", why: "5 finished bets: 2 won, 3 lost. That's too few to tell luck from good picks." });
    assert.match(resultWords(of({ settled: 4, open: 1, openStake: 8, profit: -4 }), 1, 2).why, /^4 finished bets: 1 won, 2 lost, 1 paid back\. \$8\.00 on 1 bet is still in play\./);
    assert.equal(resultWords(of({ profit: 0.001 }), 1, 1).title, "You're even");
    assert.match(resultWords(of({ bets: 60, settled: 60, profit: 40, expected: -18.4 }), 30, 30).why, /you'd expect to be down about \$18\. The rest is luck\.$/);
    assert.match(resultWords(of({ bets: 60, settled: 60, profit: 40, expected: 0.2 }), 30, 30).why, /about even, so the rest is luck\.$/);
  });

  it("is straight about a short record", () => {
    assert.match(scoreWords({ hits: 0, graded: 0 }, { hits: 0, graded: 0 }), /^The desk saves its top pick/);
    assert.equal(
      scoreWords({ hits: 3, graded: 3 }, { hits: 3, graded: 4 }),
      "On days with a good pick, the desk's top pick hit 3 of 3. On days with nothing good, the closest one hit 3 of 4. That's too few to prove anything yet.",
    );
    assert.doesNotMatch(scoreWords({ hits: 30, graded: 50 }, { hits: 0, graded: 0 }), /too few/);
  });
});
