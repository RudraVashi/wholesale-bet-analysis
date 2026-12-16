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
  inHundred,
  judge,
  judgeAll,
  lookAgain,
  needInHundred,
  often,
  overTime,
  payoutCall,
  payWords,
  plainPick,
  plainStat,
  pricedBy,
  recentWords,
  resultWords,
  scoreWords,
  slipCall,
  sportName,
  tally,
  tempting,
  tieWords,
  tonightCall,
  wholeDollars,
  whyVerdict,
  winsWith,
  winWords,
  worthAt,
  type SlipFacts,
} from "@/lib/plain";
import { evaluateEntry, FALLBACK_PAYOUTS, findEntry } from "@/lib/pricing/pickem";

const NOW = Date.parse("2026-12-16T18:00:00Z");
const TIP = "2026-12-17T00:00:00Z"; // 6 hours out
const FRESH = "2026-12-16T17:55:00Z";
const bars = barsFrom(FALLBACK_PAYOUTS, 0.01);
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
    books: ["fanduel", "draftkings"],
    pricesAsOf: FRESH,
    lineAsOf: FRESH,
    source: "board",
    rowId: `row-${player}`,
    adjusted: false,
    lastGames: null,
    lastHits: null,
    ...over,
  };
  c.propKey = over.propKey ?? propKey(c.player, c.stat, c.line);
  c.key = `${c.propKey}|${c.side}`;
  c.gameKey = over.gameKey ?? gameKey(c.team, c.opponent, c.startsAt, c.player);
  return c;
}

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
    for (let p = 0.4; p < 0.75; p += 0.0007) {
      const shown = inHundred(p, bars.need);
      assert.equal(shown >= needInHundred(bars.need), p >= bars.need, `${p} shown as ${shown}`);
    }
    assert.equal(inHundred(0.576, bars.need), 57);
    assert.equal(inHundred(0.5774, bars.need), 58);
    assert.equal(inHundred(0.511, bars.need), 51);
  });

  it("takes its bars from the payout table", () => {
    assert.equal(bars.need, 0.57735);
    assert.ok(Math.abs(bars.play - 0.58735) < 1e-9);
    assert.equal(bars.least, 0.54206);
  });
});

describe("plain words: verdicts", () => {
  const of = (c: PickCandidate) => judge(c, bars, NOW).verdict;

  it("judges by the counted chance and what the pick pays", () => {
    assert.equal(of(cand("Ann", 0.6)), "play");
    assert.equal(of(cand("Ann", 0.6, { adjusted: true })), "check");
    assert.equal(of(cand("Ann", 0.6, { adjusted: null })), "check");
    assert.equal(of(cand("Ann", 0.58)), "close");
    assert.equal(of(cand("Ann", 0.555)), "close");
    assert.equal(of(cand("Ann", 0.555, { adjusted: true })), "skip");
    assert.equal(of(cand("Ann", 0.53)), "skip");
    // The market's chance alone never earns a verdict.
    assert.equal(of(cand("Ann", 0.51, { fair: 0.62 })), "skip");
  });

  it("won't judge what it can't, and says why", () => {
    const one = judge(cand("Ann", 0.7, { books: ["fanduel"] }), bars, NOW);
    assert.equal(one.verdict, "unsure");
    assert.match(whyVerdict(one, bars), /Only one sportsbook/);
    const old = judge(cand("Ann", 0.7, { pricesAsOf: "2026-12-16T09:00:00Z" }), bars, NOW);
    assert.equal(old.verdict, "unsure");
    assert.match(whyVerdict(old, bars), /too old/);
    assert.equal(of(cand("Ann", 0.7, { startsAt: "2026-12-16T17:00:00Z" })), "started");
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
    assert.match(said(0.61), /about 61 times in 100\. It needs 58/);
    assert.match(said(0.511), /about 51 times in 100, a coin flip, and needs 58\. Over time it loses money\.$/);
    assert.match(said(0.54), /about 54 times in 100 and needs 58\./);
    assert.match(said(0.511, { adjusted: true }), /PrizePicks may also pay less/);
    assert.match(said(0.581), /right around the 58 it needs/);
    assert.match(said(0.581, { adjusted: true }), /right around the 58 it needs, and PrizePicks may pay less/);
    assert.match(said(0.555), /needs 58\. It only pays off in a 5 or 6-pick Flex/);
    assert.match(said(0.6, { adjusted: null }), /can't see what PrizePicks pays/);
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
    assert.deepEqual(tally(list), { play: 2, check: 0, close: 0, skip: 1, sit: 1, unsure: 0, started: 0 });
  });

  it("points out picks that are hot lately but not good enough", () => {
    const list = judgeAll(
      [
        cand("Hot", 0.51, { lastGames: 10, lastHits: 8 }),
        cand("Hotter", 0.52, { lastGames: 10, lastHits: 9 }),
        cand("Hotter", 0.51, { propKey: "Hotter again", lastGames: 10, lastHits: 8 }),
        cand("Good", 0.6, { lastGames: 10, lastHits: 10 }),
        cand("Few", 0.51, { lastGames: 3, lastHits: 3 }),
        cand("Cold", 0.51, { lastGames: 10, lastHits: 5 }),
      ],
      bars,
      NOW,
    );
    assert.deepEqual(tempting(list).map((j) => j.c.player), ["Hotter", "Hot"]);
  });
});

describe("plain words: tonight's answer", () => {
  it("says nothing is worth it when nothing is, with the closest", () => {
    const call = tonightCall([cand("Ann", 0.511, { adjusted: true }), cand("Bea", 0.505), cand("Cat", 0.508)], OPTS);
    assert.equal(call.kind, "nothing");
    assert.equal(call.entry, null);
    // Ann is likelier, but PrizePicks may pay less on it: the daily pick goes to a normal payout first, and so does this.
    assert.deepEqual(call.closest.map((c) => c.player), ["Cat", "Bea", "Ann"]);
    const { title, why } = callWords(call, bars);
    assert.equal(title, "Nothing worth betting right now");
    assert.match(why, /^3 picks checked\. The closest hits about 51 times in 100, and a pick needs about 58/);
  });

  it("plays the best entry of normal-payout picks, one per game", () => {
    const call = tonightCall([cand("Ann", 0.62), cand("Bea", 0.61), cand("Cat", 0.6), cand("Dee", 0.64, { gameKey: "same" }), cand("Eve", 0.63, { gameKey: "same" })], OPTS);
    assert.equal(call.kind, "play");
    const games = call.entry!.legs.map((l) => l.c.gameKey);
    assert.equal(new Set(games).size, games.length);
    assert.ok(call.entry!.result!.ev >= 0.02);
    assert.equal(call.needs, null);
  });

  it("never calls it worth playing on picks that may pay less", () => {
    const call = tonightCall([cand("Ann", 0.62, { adjusted: true }), cand("Bea", 0.61, { adjusted: null }), cand("Cat", 0.6, { adjusted: true })], OPTS);
    assert.equal(call.kind, "check");
    assert.equal(call.entry!.entry.picks, 2);
    assert.equal(call.normal, 3);
    // What two picks like these call for, plus the 2% margin.
    assert.ok(Math.abs(call.needs! - 1.02 / (0.62 * 0.61)) < 1e-9);
    assert.match(callWords(call, bars).why, /normal 3×/);
  });

  it("says so when there's one good pick and nothing to go with it", () => {
    assert.equal(tonightCall([cand("Ann", 0.6), cand("Bea", 0.505), cand("Cat", 0.5)], OPTS).kind, "one");
    assert.equal(tonightCall([cand("Ann", 0.64)], OPTS).kind, "one");
    // The good one is named even when it's the kind that may pay less.
    const odd = tonightCall([cand("Ann", 0.6, { adjusted: true }), cand("Bea", 0.505)], OPTS);
    assert.deepEqual([odd.kind, odd.closest[0]!.player], ["one", "Ann"]);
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

describe("plain words: where a chance comes from", () => {
  it("names the books, or says it's only the cheat sheet", () => {
    assert.equal(pricedBy(cand("Ann", 0.52)), "2 sportsbooks, 11:55 AM");
    assert.equal(pricedBy(cand("Ann", 0.52, { books: ["fanduel"], pricesAsOf: null })), "1 sportsbook");
    assert.match(pricedBy(cand("Ann", 0.52, { basis: "sheet" })), /^Only the free cheat sheet, 11:55 AM\. It runs high/);
  });

  it("explains recent games that disagree with the price, and only those", () => {
    assert.match(recentWords(cand("Ann", 0.53, { lastGames: 10, lastHits: 1 }))!, /^1 of the last 10 would have won\. .* go by the price\.$/);
    assert.match(recentWords(cand("Ann", 0.52, { lastGames: 10, lastHits: 9 }))!, /go by the price/);
    assert.equal(recentWords(cand("Ann", 0.53, { lastGames: 10, lastHits: 6 })), "6 of the last 10 would have won.");
    assert.equal(recentWords(cand("Ann", 0.53, { lastGames: 2, lastHits: 0 })), "0 of the last 2 would have won.");
    assert.equal(recentWords(cand("Ann", 0.53)), null);
  });
});

describe("plain words: the slip", () => {
  const entry = (key: string, p: number, pays?: number) => {
    const e = findEntry(FALLBACK_PAYOUTS, key)!;
    return evaluateEntry(new Array(e.picks).fill(p), pays == null ? e : { ...e, payouts: [{ hits: e.picks, multiplier: pays }] });
  };
  const call = (over: Partial<SlipFacts>) =>
    slipCall({ picks: 2, stage: "before", fix: null, oneTeam: false, entry: entry("power-2", 0.5), shown: null, odd: 0, alts: false, minEv: 0.02, ...over });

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
