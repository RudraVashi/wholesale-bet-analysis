import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { appEntry, type AppPick } from "@/lib/apps";
import { foundDiscounts } from "@/lib/discount";
import { pickemOutcome, samePicks, savedBet, type LedgerBet } from "@/lib/ledger";
import { gameKey, propKey, type PickCandidate } from "@/lib/pick";
import { barsFrom, judgeAll, marginFor, otherSideWords, sinceShown, tonightCall, worthAt } from "@/lib/plain";
import {
  alsoIn,
  amend,
  anywayWords,
  appLeg,
  appPlay,
  askLine,
  askTitle,
  bestAnyway,
  betOf,
  byHandWords,
  canAsk,
  comesTo,
  inOnWords,
  keep,
  leansOn,
  leaveWords,
  moreTitle,
  openWords,
  playLine,
  playTitle,
  prizePlays,
  stakeOn,
  usualStake,
  type Play,
} from "@/lib/plays";
import { FALLBACK_PAYOUTS } from "@/lib/pricing/pickem";
import type { SeenDiscount } from "@/lib/types";

const NOW = Date.parse("2026-12-22T23:30:00Z"); // 5:30 PM Central.
const START = "2026-12-23T01:00:00.000Z"; // 7:00 PM
const at = (minutes: number) => new Date(NOW + minutes * 60_000).toISOString();
const bars = barsFrom(FALLBACK_PAYOUTS, 0.01, 0.02);
const OPTS = { now: NOW, payouts: FALLBACK_PAYOUTS, minEdge: 0.01, minEv: 0.02 };

/** A line PrizePicks was just seen with, at its usual payout unless told otherwise. */
function cand(player: string, counted: number, over: Partial<PickCandidate> = {}): PickCandidate {
  const c = {
    league: "NBA", player, team: player.slice(0, 3).toUpperCase(), opponent: "ZZZ", stat: "Points", line: 11.5, side: "under", startsAt: START,
    fair: counted + 0.01, counted, books: ["fanduel", "novig", "draftkings", "caesars"], basis: "books", pricesAsOf: at(-2), lineAsOf: at(-1),
    source: "cheatsheet", rowId: `pp_${player}`, adjusted: false, ...over,
  } as PickCandidate;
  const pk = propKey(c.player, c.stat, c.line);
  return { ...c, propKey: pk, key: `${pk}|${c.side}`, gameKey: over.gameKey ?? gameKey(c.team, c.opponent, c.startsAt, c.player) };
}
const lowered = (over: Partial<SeenDiscount> = {}): SeenDiscount => ({
  id: "9", league: "NBA", player: "Al Davis", team: "WAS", opponent: "TOR", stat: "Points", line: 14.5, startsAt: START, normal: 19.5, over: 0.5, books: ["fanduel"], seenAt: at(-3), ...over,
});
const plays = (cands: PickCandidate[], discounts: SeenDiscount[] = []) =>
  prizePlays({
    call: tonightCall(cands, OPTS),
    found: foundDiscounts(discounts, judgeAll(cands, bars, NOW), { bars, payouts: FALLBACK_PAYOUTS, minEv: 0.02, now: NOW }),
    bars,
    payouts: FALLBACK_PAYOUTS,
    minEv: 0.02,
    now: NOW,
  });
const pick = (player: string, chance: number, over: Partial<AppPick> = {}): AppPick => ({
  app: "underdog", key: player, league: "NBA", player, team: player.toUpperCase(), opponent: "OPP", stat: "Points", line: 20.5, side: "over", startsAt: START, chance,
  times: 1, books: 5, seenAt: at(-4), pricesAsOf: at(-4), ...over,
});
const there = (...picks: AppPick[]) => appPlay(appEntry(picks, 0.02)!, 0.02, NOW);
const names = (p: Pick<Play, "legs">) => p.legs.map((l) => l.player);
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} vs ${b}`);

describe("what's worth playing at PrizePicks", () => {
  it("is the desk's own entry, with what each pick has to hit and what the least is it may pay", () => {
    const [own, ...rest] = plays([cand("Ann", 0.62), cand("Bea", 0.61), cand("Cat", 0.51)]);
    assert.deepEqual([own!.app, own!.kind, names(own!), rest.length], ["prizepicks", "entry", ["Ann", "Bea"], 0]);
    assert.deepEqual(own!.legs.map((l) => [l.press, l.chance, l.need]), [["Less", 0.62, bars.need], ["Less", 0.61, bars.need]]);
    near(own!.all, 0.62 * 0.61);
    near(own!.back, own!.all * 3);
    assert.deepEqual([own!.pays, own!.mayPayLess, own!.old, own!.seenAt], [3, false, false, at(-1)]);
    near(own!.least, worthAt(own!.all, marginFor(2, 0.02)));
    assert.deepEqual(own!.link, { url: "https://app.prizepicks.com/?projections=Ann-u-11.5,Bea-u-11.5", byHand: [] });
  });

  it("says when what the app shows decides, and names who the link leaves out", () => {
    const [own] = plays([cand("Ann", 0.64, { adjusted: true }), cand("Bea", 0.63, { rowId: null })]);
    assert.equal(own!.mayPayLess, true);
    assert.deepEqual(own!.link!.byHand, ["Bea"]);
    assert.equal(byHandWords(own!), "Add Bea yourself: the link can't fill that one in.");
    const [none] = plays([cand("Ann", 0.62, { rowId: null }), cand("Bea", 0.61, { rowId: null })]);
    assert.equal(none!.link, null);
    assert.match(byHandWords(none!)!, /look them up in the app/);
  });

  it("shows no bar for a pick the others make up for", () => {
    const [own] = plays([cand("Ann", 0.6), cand("Bea", 0.58), cand("Cat", 0.54)]);
    assert.deepEqual(own!.legs.map((l) => [l.player, l.need != null]), [["Ann", true], ["Bea", true], ["Cat", false]]);
  });

  it("is nothing when nothing is, and never holds one back in secret", () => {
    assert.deepEqual(plays([cand("Ann", 0.52), cand("Bea", 0.51)]), []);
    assert.deepEqual(plays([]), []);
  });

  it("puts a lowered number next to the best pick of another game", () => {
    const [d] = plays([cand("Bea", 0.6), cand("Mate", 0.66, { team: "WAS", opponent: "TOR", gameKey: "TOR-WAS|2026-12-23T01" })], [lowered()]);
    assert.deepEqual([d!.kind, names(d!)], ["discount", ["Al Davis", "Bea"]]);
    const [low, next] = d!.legs;
    assert.deepEqual([low!.press, low!.line, low!.usual, next!.usual], ["More", 14.5, 19.5, undefined]);
    assert.ok(low!.chance > 0.7 && low!.need === bars.need);
    near(d!.back, low!.chance * 0.6 * 3);
    // The older of the two times it was seen: both have to hold.
    assert.equal(d!.seenAt, at(-3));
    assert.equal(d!.link!.url, "https://app.prizepicks.com/?projections=9-o-14.5,Bea-u-11.5");
  });

  it("doesn't take what was said of the usual number for something about the lowered one", () => {
    const usual = cand("Al Davis", 0.52, { team: "WAS", opponent: "TOR", line: 19.5, shown: { side: "under", p: 0.55, at: at(-80), line: 19.5 }, mine: { side: "under", line: 19.5, played: false } });
    const [d] = plays([usual, cand("Bea", 0.6)], [lowered()]);
    const { c } = d!.legs[0]!;
    assert.deepEqual([c!.line, c!.side, sinceShown(c!), otherSideWords(c!)], [14.5, "over", null, "You have Less than 19.5 on your slip"]);
    assert.equal(sinceShown({ ...usual, side: "over", mine: undefined })!.short, "Was Less at 4:10 PM", "the usual one still says so");
    assert.equal(otherSideWords(usual), null);
  });

  it("puts what makes the most first, and leaves out a discount that isn't one", () => {
    const three = plays([cand("Ann", 0.59), cand("Bea", 0.585), cand("Cat", 0.51)], [lowered(), lowered({ id: "10", player: "Bo Small", line: 19 }), lowered({ id: "11", player: "Cy Gone", normal: 14.5 })]);
    assert.deepEqual(three.map((p) => [p.kind, p.legs[0]!.player]), [["discount", "Al Davis"], ["entry", "Ann"]]);
    assert.equal(moreTitle(three.slice(1)), "1 more to play");
    assert.equal(moreTitle(three.slice(0, 1)), "1 more discount");
    assert.equal(moreTitle([{ kind: "discount" }, { kind: "discount" }]), "2 more discounts");
    assert.equal(leansOn(three), "Ann is in both of these, so if that pick misses, both lose.");
    assert.equal(leansOn(three.slice(0, 1)), null);
  });
});

describe("an entry at another app", () => {
  it("comes with that app's own words, bar and payout", () => {
    const p = there(pick("Ann", 0.6), pick("Cy", 0.58, { side: "under", times: 1.06 }));
    // The one that makes the most first: it hits a little less often, and pays more.
    assert.deepEqual([p.app, p.kind, names(p)], ["underdog", "app", ["Cy", "Ann"]]);
    assert.deepEqual(p.legs.map((l) => l.press), ["Lower", "Higher"]);
    assert.deepEqual(p.legs.map((l) => l.shows), ["Shows 1.06×", undefined]);
    assert.ok(p.legs[0]!.need! < p.legs[1]!.need!);
    near(p.all, 0.6 * 0.58);
    near(p.back, p.all * p.pays);
    assert.deepEqual(p.link!.byHand, ["Cy", "Ann"]);
    assert.match(byHandWords(p)!, /^Underdog has no link that fills picks in\. The button copies a name and opens it: /);
    assert.match(p.legs[0]!.why, /^The prices of 5 sportsbooks from 5:26 PM say this hits about 58 times in 100\. At 1\.06× it has to hit 52 in a 2-pick\.$/);
    assert.match(p.legs[1]!.why, /A normal pick on Underdog has to hit 55 in a 2-pick\.$/);
  });

  it("looks up one player after the other, by the name the app has", () => {
    const p = there(pick("Luguentz Dort", 0.6, { as: "Lu Dort", team: "OKC" }), pick("Jaylen Brown", 0.59));
    assert.deepEqual(names(p), ["Luguentz Dort", "Jaylen Brown"]);
    assert.deepEqual([0, 1, 2].map((at) => openWords(p, at)), [
      { says: "Find Dort in Underdog", copies: "Lu Dort" },
      { says: "Find Brown in Underdog", copies: "Jaylen Brown" },
      { says: "Open in Underdog", copies: null },
    ]);
    // Two with the same last name.
    const two = there(pick("Jaylin Williams", 0.6), pick("Jalen Williams", 0.59));
    assert.equal(openWords(two, 0).says, "Find Jaylin Williams in Underdog");
    // Sleeper has no address to open, and PrizePicks' link does it all.
    const s = there(pick("Ann", 0.7, { app: "sleeper", times: 1.8 }), pick("Cy", 0.7, { app: "sleeper", times: 1.8 }));
    assert.equal(s.link, null);
    assert.equal(byHandWords(s), "Sleeper has no link that fills picks in. Tap a name to copy it for the search there.");
    assert.deepEqual(openWords(plays([cand("Ann", 0.62), cand("Bea", 0.61)])[0]!, 0), { says: "Open in PrizePicks", copies: null });
  });

  it("is one to look at first sooner than at PrizePicks", () => {
    const seen = (min: number) => there(pick("Ann", 0.6, { seenAt: at(-min) }), pick("Cy", 0.58)).old;
    assert.deepEqual([4, 6, 8].map(seen), [false, false, true]);
  });

  it("shows no bar for one that's short of it", () => {
    assert.equal(appLeg(pick("Ann", 0.53), 0.02).need, null);
    // By itself it's held against the size that asks less, and says which where that matters.
    assert.match(appLeg(pick("Ann", 0.57), 0.02).why, /A normal pick on Underdog has to hit 55\.$/);
    assert.match(appLeg(pick("Ann", 0.57, { app: "dabble" }), 0.02).why, /A normal pick on Dabble has to hit 56 in a 3-pick\.$/);
  });

  it("takes three, and knows what the other two pay if one doesn't count", () => {
    const p = there(...["Ann", "Bob", "Cy"].map((n, i) => pick(n, 0.6, { app: "dabble", times: [1, 1.1, 0.98][i]! })));
    assert.deepEqual(names(p), ["Bob", "Ann", "Cy"]);
    near(p.pays, 6 * 1.1 * 0.98);
    near(p.back, 0.6 ** 3 * p.pays);
    assert.deepEqual(p.legs.map((l) => l.shows), ["About 1.1×", undefined, "About 0.98×"]);
    assert.deepEqual(p.legs.map((l) => l.without!.toFixed(3)), [(3 * 0.98).toFixed(3), (3 * 1.1 * 0.98).toFixed(3), (3 * 1.1).toFixed(3)]);
    assert.equal(p.link!.url, "https://play.dabble.com/");
    const bet = betOf(p, 5, { id: "d", at: at(0) });
    assert.match(bet.label, /^3-pick: /);
    const came = (...results: ("hit" | "miss" | "void")[]) => pickemOutcome({ ...bet, legs: bet.legs!.map((l, i) => ({ ...l, result: results[i]! })) }, FALLBACK_PAYOUTS);
    near(came("hit", "hit", "hit").multiplier!, p.pays);
    near(came("void", "hit", "hit").multiplier!, 3 * 0.98);
    assert.deepEqual([came("void", "hit", "miss").multiplier, came("hit", "miss", "hit").result], [0, "lost"]);
    // A pair has nothing smaller to turn into: the money comes back.
    assert.ok(there(pick("Ann", 0.6), pick("Cy", 0.58)).legs.every((l) => !("without" in l)));
  });
});

describe("a play in words", () => {
  const [own] = plays([cand("Ann", 0.62), cand("Bea", 0.61)]);
  const [three] = plays([cand("Ann", 0.57), cand("Bea", 0.57), cand("Cat", 0.57)]);
  const app = there(pick("Ann", 0.6), pick("Cy", 0.58));

  it("says to play it, or what to look at first", () => {
    assert.equal(playTitle(own!), "Play this pair");
    assert.equal(playTitle(three!), "Play these three");
    assert.equal(playTitle(app), "Play this pair on Underdog");
    assert.equal(playTitle(own!, true), "You're in on this pair");
    assert.equal(playTitle(app, true), "You're in on this pair on Underdog");
    assert.equal(playTitle({ ...own!, mayPayLess: true, least: 2.64 }), "Play this pair if it pays 2.7×");
    // On top of one you're in on.
    assert.deepEqual([playTitle(own!, false, true), playTitle(app, false, true), playTitle(own!, true, true)], ["Play this pair too", "Play this pair on Underdog too", "You're in on this pair"]);
    assert.equal(playTitle({ ...own!, old: true, mayPayLess: true }), "Check these two in the app first");
    assert.equal(playTitle({ ...three!, old: true }), "Check these three in the app first");
  });

  it("says how fresh it is and by when it has to go in", () => {
    assert.equal(playLine(own!, NOW), "Checked at 5:29 PM. Enter it before 7:00 PM.");
    assert.equal(playLine({ ...own!, old: true }, NOW), "PrizePicks had these numbers at 5:29 PM, and they may have changed since. If the app shows others, skip it.");
    assert.equal(playLine(own!, NOW, true), "It's in Results, and scores itself after the games.");
    // Back on the page: it's looked at again.
    assert.equal(playLine(app, NOW, false, true), "Checking that Underdog still has these\u2026");
    assert.equal(playLine({ ...own!, old: true }, NOW, false, true), "Checking that PrizePicks still has these\u2026");
    assert.equal(playLine(own!, NOW, true, true), playLine(own!, NOW, true), "one you've played is played");
    // The first of two starts is the one that counts.
    const early = { ...own!, legs: [own!.legs[0]!, { ...own!.legs[1]!, startsAt: "2026-12-23T00:30:00.000Z" }] };
    assert.match(playLine(early, NOW), /before 6:30 PM\.$/);
  });

  it("says how often it hits and what it pays", () => {
    assert.equal(comesTo(own!), "Both hit about 38 in 100. Pays 3×.");
    assert.equal(comesTo(app), "Both hit about 35 in 100. Pays about 3.5×.");
    assert.equal(comesTo({ entry: { entryType: "flex", picks: 5, breakEven: 0.54, payouts: [] }, all: 0.06, wins: 0.24, pays: 10, app: "prizepicks" }), "You'd make money about 24 in 100. Pays 10× if all 5 hit.");
    // A long shot takes more words.
    assert.equal(comesTo({ entry: { entryType: "power", picks: 6, breakEven: 0.55, payouts: [] }, all: 0.0042, wins: 0.0042, pays: 37.5, app: "prizepicks" }), "All 6 hit about once in 240 tries. Pays 37.5×.");
  });

  it("says how to enter it and when to leave it", () => {
    assert.equal(leaveWords({ ...own!, least: 2.64 }), "Skip it if the app shows other numbers, or pays less than 2.7×.");
    assert.equal(leaveWords({ ...three!, least: 5.5 }), "Enter it as a 3-pick Power Play. Skip it if the app shows other numbers, or pays less than 5.5×.");
    assert.equal(leaveWords({ ...app, least: 3.2 }), "Enter it as a Standard entry. Skip it if the app shows other numbers, or pays less than 3.2×.");
    assert.match(leaveWords({ ...app, app: "dabble", least: 3.2 }), /^Enter it as an All-In entry\. /);
    assert.match(leaveWords({ ...app, app: "sleeper", least: 3.2 }), /^Skip it if /);
    assert.equal(leaveWords({ ...own!, least: 2.64 }, NOW), "Enter it before 7:00 PM. Skip it if the app shows other numbers, or pays less than 2.7×.");
  });

  it("says what the likeliest would make when nothing is worth it, three of them when there are", () => {
    const [ann, mate, bea, cat, dan] = [cand("Ann", 0.55), cand("Mate", 0.54, { team: "ANN" }), cand("Bea", 0.53), cand("Cat", 0.52), cand("Dan", 0.52)];
    const two = bestAnyway([ann!, mate!, bea!], FALLBACK_PAYOUTS)!;
    assert.deepEqual(two.picks.map((c) => c.player), ["Ann", "Bea"], "two from one game lean on each other");
    near(two.back, 0.55 * 0.53 * 3);
    assert.equal(anywayWords(two), "Play the best two anyway and $10 becomes about $8.75 on average.");
    const three = bestAnyway([ann!, mate!, bea!, cat!, dan!], FALLBACK_PAYOUTS)!;
    assert.deepEqual(three.picks.map((c) => c.player), ["Ann", "Bea", "Cat"]);
    assert.equal(anywayWords(three), "Play the best three anyway and $10 becomes about $9.09 on average.");
    assert.match(anywayWords({ ...two, back: 1.012 }), /^The best two would turn \$10 into about \$10\.12 on average: too close/);
    // A third that hits less than half the time only takes away from the other two.
    assert.equal(bestAnyway([ann!, bea!, cand("Eve", 0.49)], FALLBACK_PAYOUTS)!.picks.length, 2);
    assert.equal(bestAnyway([ann!], FALLBACK_PAYOUTS), null);
  });
});

describe("I played it", () => {
  const [own] = plays([cand("Ann", 0.62), cand("Bea", 0.61)]);
  const settings = { bankroll: 1000, maxEntryPct: 0.01, kellyMultiplier: 0.25 };
  const mine = (over: Partial<LedgerBet> = {}): LedgerBet => ({ ...betOf(own!, 5, { id: "a", at: at(0) }), ...over });

  it("saves the picks as they were, at PrizePicks' usual payout", () => {
    const bet = mine();
    assert.deepEqual([bet.kind, bet.venue, bet.stake, bet.entryKey, bet.allHitPays, bet.result], ["pickem", "prizepicks", 5, "power-2", undefined, "open"]);
    assert.deepEqual(bet.legs!.map((l) => [l.label, l.result, l.prop!.line, l.prop!.side]), [["Ann Points Less 11.5", "open", 11.5, "under"], ["Bea Points Less 11.5", "open", 11.5, "under"]]);
    near(bet.expectedReturn!, own!.back);
    // The page knows it again, whatever order it lists them in.
    assert.equal(savedBet([bet], [...own!.legs].reverse()), bet);
    assert.deepEqual(pickemOutcome({ ...bet, legs: bet.legs!.map(() => ({ result: "hit" })) }, FALLBACK_PAYOUTS), { result: "won", multiplier: 3 });
  });

  it("saves another app's own payout with it, since PrizePicks' table doesn't have that", () => {
    const app = there(pick("Ann", 0.6), pick("Cy", 0.58, { times: 1.06 }));
    const bet = betOf(app, 5, { id: "b", at: at(0) });
    assert.equal(bet.venue, "underdog");
    assert.equal(bet.legs![1]!.label, "Ann Points Higher 20.5");
    assert.equal(pickemOutcome({ ...bet, legs: bet.legs!.map(() => ({ result: "hit" })) }, FALLBACK_PAYOUTS).multiplier, app.pays);
  });

  it("saves the one you opened once the page has another, just as it was", () => {
    const app = there(pick("Ann", 0.6), pick("Cy", 0.58, { times: 1.06 }));
    for (const p of [own!, app, there(...["Ann", "Bob", "Cy"].map((n) => pick(n, 0.6, { app: "dabble" })))]) {
      // It has been on this device in the meantime.
      const kept = JSON.parse(JSON.stringify(keep(p))) as ReturnType<typeof keep>;
      const as = { id: "a", at: at(0) };
      assert.deepEqual(betOf(kept, 5, as), JSON.parse(JSON.stringify(betOf(p, 5, as))));
      assert.ok(samePicks(kept.legs, p.legs) && savedBet([betOf(p, 5, as)], kept.legs));
      assert.deepEqual(stakeOn(kept, { bets: [], payouts: FALLBACK_PAYOUTS, settings }), stakeOn(p, { bets: [], payouts: FALLBACK_PAYOUTS, settings }));
    }
    assert.ok(!samePicks(keep(own!).legs, keep(app).legs));
    assert.deepEqual([askTitle(own!), askTitle(app), askLine(at(-9), NOW)], [
      "Did you play this pair?",
      "Did you play this pair on Underdog?",
      "You opened it at 5:21 PM. The page has changed since.",
    ]);
    assert.match(askLine(at(-1440), NOW), /^You opened it on \w+ \d+ at 5:30 PM\./);
    // Asked until a day after its last game.
    assert.deepEqual([canAsk(own!, NOW), canAsk(own!, Date.parse(START) + 23 * 3600_000), canAsk(own!, Date.parse(START) + 25 * 3600_000)], [true, true, false]);
  });

  it("says what you're in on once the page has moved on from it", () => {
    const bet = mine();
    const also = (over: Partial<LedgerBet>, showing: Play[] = [], now = NOW) => alsoIn([mine(over)], showing.map((p) => p.legs), FALLBACK_PAYOUTS, now).length;
    assert.deepEqual(alsoIn([bet], [], FALLBACK_PAYOUTS, NOW), [bet]);
    assert.equal(inOnWords([bet]), "You're in on Ann and Bea");
    // The page says so itself while it's the ticket on it.
    assert.equal(also({}, [own!]), 0);
    // Scored, lost with a game to go, or from another night: that's what your results are for.
    const with_ = (...results: ("hit" | "miss" | "open")[]) => ({ legs: bet.legs!.map((l, i) => ({ ...l, result: results[i]! })) });
    assert.deepEqual([also(with_("hit", "open")), also(with_("hit", "hit")), also(with_("miss", "open"))], [1, 0, 0]);
    assert.deepEqual([also({}, [], Date.parse(START) + 5 * 3600_000), also({}, [], Date.parse(START) + 13 * 3600_000)], [1, 0]);
    // A bet from Analysis without players has no names to say.
    const straight = mine({ kind: "straight", legs: undefined, entryKey: undefined, fromSlip: undefined });
    assert.deepEqual([alsoIn([straight], [], FALLBACK_PAYOUTS, NOW).length, inOnWords([straight]), inOnWords([bet, straight])], [1, "You're in on 1 entry", "You're in on 2 entries"]);
    assert.equal(inOnWords([mine({ legs: [...bet.legs!, ...bet.legs!] })]), "You're in on 1 entry");
  });

  it("keeps what really went on it, and what the app really paid", () => {
    assert.deepEqual(amend(mine(), 8, null, 3), { stake: 8 });
    assert.deepEqual(amend(mine(), 8, 3, 3), { stake: 8 });
    const less = amend(mine({ expectedReturn: 1.2 }), 5, 2.5, 3);
    assert.equal(less.allHitPays, 2.5);
    near(less.expectedReturn!, 1);
    // Back to the usual one after a wrong number.
    assert.equal(amend(mine({ allHitPays: 2.5 }), 5, 3, 3).allHitPays, 3);
  });

  it("starts from what went on the last entry, then from what the desk suggests", () => {
    assert.equal(usualStake([], 8), 8);
    assert.equal(usualStake([], 0), 5);
    const bets = [mine({ stake: 4, placedAt: at(-900) }), mine({ stake: 12, placedAt: at(-60) }), mine({ stake: 50, placedAt: at(-1), kind: "straight" })];
    assert.equal(usualStake(bets, 8), 12);
  });

  it("suggests less on games you already have money on, and never part of a dollar", () => {
    const free = stakeOn(own!, { bets: [], payouts: FALLBACK_PAYOUTS, settings });
    assert.deepEqual([free.riding, Number.isInteger(free.stake), free.stake > 0 && free.stake <= 10], [0, true, true]);
    const full = stakeOn(own!, { bets: [mine({ stake: 500 })], payouts: FALLBACK_PAYOUTS, settings });
    assert.deepEqual([full.riding, full.stake], [500, 0]);
    // One that's settled doesn't count anymore.
    const done = mine({ stake: 500 });
    assert.equal(stakeOn(own!, { bets: [{ ...done, legs: done.legs!.map((l) => ({ ...l, result: "hit" })) }], payouts: FALLBACK_PAYOUTS, settings }).riding, 0);
  });
});
