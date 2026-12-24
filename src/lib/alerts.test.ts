import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { describe, it } from "node:test";
import { promisify } from "node:util";
import { ALERTS_A_DAY, alertsDue, APP_ALERTS_A_DAY, APP_APART_MS, newTopic, type AlertInput, type SentAlert } from "@/lib/alerts";
import type { AppPick } from "@/lib/apps";
import type { PickCandidate } from "@/lib/pick";
import { barsFrom, judgeAll } from "@/lib/plain";
import { FALLBACK_PAYOUTS } from "@/lib/pricing/pickem";
import type { SeenDiscount } from "@/lib/types";

/** 5:30 PM Central. */
const NOW = Date.parse("2026-12-22T23:30:00Z");
const START = "2026-12-23T00:10:00.000Z";
const AT = "2026-12-22T23:29:00.000Z";
const opts = { payouts: FALLBACK_PAYOUTS, minEdge: 0.01, minEv: 0.02 };

const cand = (player: string, counted: number, extra: Partial<PickCandidate> = {}): PickCandidate =>
  ({
    key: `${player}|points|20.5|over`,
    propKey: `${player}|points|20.5`,
    rowId: `pp_${player.length}${player.charCodeAt(0)}`,
    player,
    league: "NBA",
    team: player.toUpperCase().slice(0, 3),
    opponent: "OPP",
    stat: "Points",
    line: 20.5,
    side: "over",
    fair: counted,
    counted,
    books: ["draftkings", "fanduel", "caesars", "betmgm"],
    basis: "books",
    startsAt: START,
    gameKey: `${player}'s game`,
    pricesAsOf: AT,
    lineAsOf: AT,
    adjusted: null,
    source: "cheatsheet",
    ...extra,
  }) as PickCandidate;
const discount = (over: Partial<SeenDiscount> = {}): SeenDiscount => ({ id: "9", league: "NBA", player: "Anthony Davis", team: "WAS", opponent: "TOR", stat: "Pts+Rebs+Asts", line: 32.5, startsAt: START, normal: 36.5, over: 0.5, books: ["fanduel"], seenAt: AT, ...over });

const due = (candidates: PickCandidate[], over: Partial<AlertInput> = {}) => {
  const now = over.now ?? NOW;
  return alertsDue({ candidates, judged: judgeAll(candidates, barsFrom(opts.payouts, opts.minEdge, opts.minEv), now), discounts: [], apps: [], opts, settled: () => true, sent: [], now, ...over });
};
const sent = (as: ReturnType<typeof due>): SentAlert[] => as.map(({ kind, key, title, who, app }) => ({ kind, key, title, who, at: AT, ...(app ? { app } : {}) }));
const elsewhere = (player: string, chance: number, extra: Partial<AppPick> = {}): AppPick => ({
  app: "underdog",
  key: `underdog|NBA|${player}|Rebounds|7.5|under`,
  league: "NBA",
  player,
  team: player.toUpperCase().slice(0, 3),
  opponent: "OPP",
  stat: "Rebounds",
  line: 7.5,
  side: "under",
  startsAt: START,
  chance,
  times: 1,
  books: 6,
  seenAt: AT,
  pricesAsOf: AT,
  ...extra,
});

describe("alerts on the phone", () => {
  it("sends an entry with its picks, what it comes to and when to skip it", () => {
    const [a, ...rest] = due([cand("Ann", 0.61), cand("Bob", 0.6), cand("Cy", 0.51)]);
    assert.equal(rest.length, 0);
    assert.equal(a!.title, "Worth playing: a 2-pick Power Play");
    assert.equal(
      a!.message,
      [
        "1. Ann: More than 20.5 points (61 in 100)",
        "2. Bob: More than 20.5 points (60 in 100)",
        "Both hit about 37 times in 100, so it loses more often than it wins. Played over and over, every $10 gets back about $10.98 on average.",
        "First game Tue 6:10 PM. Skip it if the app shows another number or pays less than 2.9×.",
      ].join("\n"),
    );
    assert.match(a!.url!, /^https:\/\/app\.prizepicks\.com\/\?projections=\w+-o-20\.5,\w+-o-20\.5$/);
    assert.deepEqual(a!.who.toSorted(), ["ann", "bob"]);
  });

  it("comes with what it says to play, so the page can save it once you have", () => {
    const [own] = due([cand("Ann", 0.61), cand("Bob", 0.6)]);
    assert.deepEqual([own!.play!.app, own!.play!.entry.picks, own!.play!.pays], ["prizepicks", 2, 3]);
    assert.deepEqual(own!.play!.legs.map((l) => [l.player, l.press, l.line, l.startsAt]), [["Ann", "More", 20.5, START], ["Bob", "More", 20.5, START]]);
    const [low] = due([cand("Paul Reed", 0.557), cand("Cy", 0.51)], { discounts: [discount()] });
    assert.deepEqual(low!.play!.legs.map((l) => [l.player, l.press, l.line]), [["Anthony Davis", "More", 32.5], ["Paul Reed", "More", 20.5]]);
    const [there] = due([], { apps: [elsewhere("Fay", 0.57), elsewhere("Gus", 0.56)] });
    assert.deepEqual([there!.play!.app, there!.play!.pays, there!.play!.legs.map((l) => l.press)], ["underdog", 3.5, ["Lower", "Lower"]]);
    // Only what's needed: it goes to every page.
    assert.deepEqual(Object.keys(own!.play!.legs[0]!).toSorted(), ["fair", "id", "league", "line", "opponent", "player", "press", "side", "startsAt", "stat", "team"]);
  });

  it("stays quiet about picks that can't be played by themselves, or whose numbers weren't just seen", () => {
    assert.deepEqual(due([cand("Ann", 0.61), cand("Cy", 0.51)]), []);
    assert.deepEqual(due([cand("Ann", 0.61), cand("Bob", 0.6)], { settled: () => false }), []);
    assert.deepEqual(due([]), []);
  });

  it("sends each entry once, and never the same player twice", () => {
    const first = due([cand("Ann", 0.61), cand("Bob", 0.6)]);
    const now = sent(first);
    assert.deepEqual(due([cand("Ann", 0.61), cand("Bob", 0.6)], { sent: now }), []);
    // One new pick has nobody to go with. Two do.
    assert.deepEqual(due([cand("Ann", 0.61), cand("Bob", 0.6), cand("Dee", 0.62)], { sent: now }), []);
    const [next] = due([cand("Ann", 0.61), cand("Bob", 0.6), cand("Dee", 0.62), cand("Eve", 0.6)], { sent: now });
    assert.deepEqual(next!.who.toSorted(), ["dee", "eve"]);
  });

  it("sends a discount with the pick to put next to it, and says what the app has to pay", () => {
    const [a, ...rest] = due([cand("Paul Reed", 0.557), cand("Cy", 0.51)], { discounts: [discount()] });
    assert.equal(rest.length, 0);
    assert.equal(a!.kind, "discount");
    assert.equal(a!.title, "Discount: Anthony Davis");
    const lines = a!.message.split("\n");
    assert.match(lines[0]!, /^More than 32\.5 .*, normally 36\.5\. Hits about 6\d in 100\.$/);
    assert.equal(lines[1], "Put next to it: Paul Reed, More than 20.5 points (55 in 100).");
    assert.match(lines[2]!, /^Both hit about 3\d times in 100, so it loses more often than it wins\. At 3×, every \$10 gets back about \$1\d\.\d\d on average\.$/);
    assert.match(lines[3]!, /pays less than 2\.\d×\.$/);
    assert.match(a!.url!, /projections=9-o-32\.5,/);
    assert.deepEqual(due([cand("Paul Reed", 0.557), cand("Cy", 0.51)], { discounts: [discount()], sent: sent([a!]) }), []);
  });

  it("puts two picks next to a discount when both are strong", () => {
    const [a] = due([cand("Ann", 0.6), cand("Bob", 0.59)], { discounts: [discount({ line: 30.5 })] });
    const [, beside, comes, leave] = a!.message.split("\n");
    assert.equal(beside, "Put next to it: Ann, More than 20.5 points (60 in 100) and Bob, More than 20.5 points (59 in 100).");
    assert.match(comes!, /^All 3 hit about 2\d times in 100, .* At 6×, every \$10 gets back about \$1\d\.\d\d on average\.$/);
    assert.match(leave!, /pays less than 4\.\d×\.$/);
    assert.equal(a!.url!.split(",").length, 3);
    assert.deepEqual([a!.who.length, a!.play!.entry.picks, a!.play!.legs.length], [3, 3, 3]);
  });

  it("gives two discounts different picks, and an entry what's left", () => {
    const good = [cand("Ann", 0.61), cand("Bob", 0.6), cand("Dee", 0.62), cand("Eve", 0.6), cand("Fay", 0.6), cand("Gus", 0.6)];
    const all = due(good, { discounts: [discount(), discount({ id: "8", player: "Someone Else", team: "UTA", opponent: "PHX" })] });
    assert.deepEqual(all.map((a) => [a.kind, a.who.length]), [["discount", 3], ["discount", 3], ["entry", 2]]);
    const who = all.flatMap((a) => a.who);
    assert.equal(new Set(who).size, who.length);
  });

  it("leaves out a discount too small to matter, a player who may not play, and one with nothing to go with it", () => {
    const partner = cand("Bob", 0.55);
    assert.deepEqual(due([partner], { discounts: [discount({ line: 36 })] }), []);
    assert.deepEqual(due([partner, cand("Anthony Davis", 0.5, { injury: { player: "Anthony Davis", team: "WAS", position: null, level: "doubtful", status: "Doubtful", part: null, note: null, updated: null, returnDate: null } })], { discounts: [discount()] }), []);
    assert.deepEqual(due([], { discounts: [discount()] }), []);
  });

  it("keeps quiet at night, once a game is about to start, and after enough of them", () => {
    const picks = [cand("Ann", 0.61, { startsAt: "2026-12-23T20:00:00Z" }), cand("Bob", 0.6, { startsAt: "2026-12-23T20:00:00Z" })];
    assert.deepEqual(due(picks, { now: Date.parse("2026-12-23T05:30:00Z") }), []);
    assert.deepEqual(due([cand("Ann", 0.61), cand("Bob", 0.6)], { now: Date.parse(START) - 3 * 60_000 }), []);
    const many = Array.from({ length: ALERTS_A_DAY }, (_, i): SentAlert => ({ kind: "entry", key: String(i), title: "", who: [], at: AT }));
    assert.deepEqual(due([cand("Ann", 0.61), cand("Bob", 0.6)], { sent: many }), []);
  });

  it("sends an entry at another app you use, with what that app pays", () => {
    const [a, ...rest] = due([], { apps: [elsewhere("Fay", 0.57), elsewhere("Gus", 0.56)] });
    assert.equal(rest.length, 0);
    assert.equal(a!.title, "Worth playing on Underdog: 2 picks");
    assert.equal(
      a!.message,
      [
        "1. Fay: Lower than 7.5 rebounds (57 in 100)",
        "2. Gus: Lower than 7.5 rebounds (56 in 100)",
        "Both hit about 32 times in 100, so it loses more often than it wins. At about 3.5×, every $10 gets back about $11.17 on average.",
        "First game Tue 6:10 PM. Skip it if the app shows another number or pays less than 3.3×.",
        "Tap to open Underdog, then search for each player.",
      ].join("\n"),
    );
    assert.equal(a!.url, "https://app.underdogfantasy.com/pick-em/higher-lower/all/NBA");
    assert.equal(a!.app, "underdog");
    // Sleeper has no such address, and its buttons say More and Less.
    const [s] = due([], { apps: [elsewhere("Fay", 0.57, { app: "sleeper", times: 1.9 }), elsewhere("Gus", 0.56, { app: "sleeper", times: 1.9 })] });
    assert.equal(s!.url, null);
    assert.match(s!.message, /^1\. Fay: Less than 7\.5 rebounds[^]*pays less than \d\.\d×\.$/);
    const [d] = due([], { apps: ["Fay", "Gus", "Hal"].map((p) => elsewhere(p, 0.58, { app: "dabble" })) });
    assert.equal(d!.title, "Worth playing on Dabble: 3 picks");
    assert.match(d!.message, /\n3\. Hal: Less than 7\.5 rebounds \(58 in 100\)\nAll 3 hit about 20 times in 100, [^\n]* At about 6×, /);
    assert.equal(d!.url, "https://play.dabble.com/");
  });

  it("says so when a pick was the other side before", () => {
    const was = { side: "under" as const, p: 0.54, at: "2026-12-22T18:00:00.000Z", line: 20.5 };
    const [a] = due([cand("Ann", 0.61, { shown: was }), cand("Bob", 0.6)]);
    assert.match(a!.message, /^1\. Ann: More than 20\.5 points \(61 in 100\)\. Was Less at 12:00 PM\n2\. Bob: More than 20\.5 points \(60 in 100\)\n/);
  });

  it("keeps the other apps to today's games, numbers just seen, new players and a few a day", () => {
    const two = (extra: Partial<AppPick> = {}) => [elsewhere("Fay", 0.57, extra), elsewhere("Gus", 0.56, extra)];
    assert.deepEqual(due([], { apps: two({ startsAt: "2026-12-24T00:10:00.000Z" }) }), []);
    assert.deepEqual(due([], { apps: two({ seenAt: "2026-12-22T23:10:00.000Z" }) }), []);
    assert.deepEqual(due([], { apps: two(), sent: sent(due([], { apps: two() })) }), []);
    // PrizePicks' entry has Ann, so she isn't sent a second time.
    const both = due([cand("Ann", 0.61), cand("Bob", 0.6)], { apps: [elsewhere("Ann", 0.6), ...two()] });
    assert.deepEqual(both.map((a) => [a.app, a.who.toSorted()]), [[undefined, ["ann", "bob"]], ["underdog", ["fay", "gus"]]]);
    const earlier = (n: number, ago: number) => Array.from({ length: n }, (_, i): SentAlert => ({ kind: "entry", key: String(i), title: "", who: [], at: new Date(NOW - ago).toISOString(), app: "underdog" }));
    const enough = earlier(APP_ALERTS_A_DAY, APP_APART_MS);
    assert.deepEqual(due([], { apps: two(), sent: enough }), []);
    assert.equal(due([], { apps: two({ app: "sleeper", times: 1.9 }), sent: enough }).length, 1);
    // Not one right after the other, and that holds up nobody else's.
    assert.deepEqual(due([], { apps: two(), sent: earlier(1, APP_APART_MS - 1) }), []);
    assert.equal(due([], { apps: two(), sent: earlier(1, APP_APART_MS) }).length, 1);
    assert.equal(due([cand("Ann", 0.61), cand("Bob", 0.6)], { sent: earlier(1, 60_000) }).length, 1);
  });

  it("makes a name nobody could guess, with nothing in it that looks like something else", () => {
    let i = 0;
    const topic = newTopic((n) => (i++ * 7) % n);
    assert.match(topic, /^desk-[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
    assert.doesNotMatch(topic.slice(5), /[ilo01]/);
  });
});

describe("sending them", () => {
  it("sends once, tries again after a failure, and never says the name in an error", async () => {
    const { stdout } = await promisify(execFile)(process.execPath, ["--conditions=react-server", "--import", "tsx", "src/lib/server/alerts.sending.ts"]);
    const r = JSON.parse(stdout) as Record<string, unknown> & { topic: string; test: Record<string, unknown>; real: Record<string, unknown>; said: string };
    assert.equal(r.whileOff, 0);
    assert.match(r.topic, /^desk-/);
    assert.deepEqual([r.test.topic, r.test.click], [r.topic, undefined]);
    assert.deepEqual([r.failedAt, r.sentAfterFailure], [1, 0]);
    assert.match(r.said, /had enough/);
    assert.ok(!r.said.includes(r.topic));
    assert.deepEqual([r.sentThen, r.failedThen, r.askedAgain], [1, null, 0]);
    assert.match(String(r.real.click), /^https:\/\/app\.prizepicks\.com\//);
    assert.deepEqual(r.real.actions, [{ action: "view", label: "Open in PrizePicks", url: r.real.click }]);
    assert.equal(r.nextDay, 0);
    assert.equal(r.sameTopic, true);
    assert.equal(r.newTopic, true);
    // The other desk's slip and settings count too.
    assert.deepEqual([r.beforeSlip, r.otherSlip, r.otherApps], [false, true, false]);
    // An entry you played: nothing until its games are over, then once, also after midnight.
    assert.deepEqual([r.duringGames, r.finished, r.pastMidnight, r.countsToday], [[0, 0], [1, 0, 2], 0, 1]);
    const { topic, ...said } = r.finishedSaid as Record<string, unknown>;
    assert.notEqual(topic, r.topic);
    assert.deepEqual(said, { title: "2 of 2 hit: pays 3×", message: "Hit: Ann, less than 20.5 points (9)\nHit: Bob, less than 20.5 points (9)\nYour 2-pick Power Play on PrizePicks.", priority: 3 });
  });
});
