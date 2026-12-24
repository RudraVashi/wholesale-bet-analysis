import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SentAlert } from "@/lib/alerts";
import { alarmDue, checkAlert, nightCheck, nightFacts, silentLeagues, type NightFacts } from "@/lib/night-check";
import type { NightPick } from "@/lib/pregame";
import type { Band, LineScore, PickScore, ScoredLeague } from "@/lib/scorebook";
import type { TrackLine } from "@/lib/track";

const MIN = 60_000;
/** 6 PM, US Central. */
const SIX = Date.parse("2026-12-26T00:00:00.000Z");
const iso = (t: number) => new Date(t).toISOString();

describe("prices that stop", () => {
  const TIP = SIX + 60 * MIN;
  const silent = (last: number | null, now = SIX, awake = 0, starts = [TIP]) => silentLeagues([["NBA", starts]], new Map(last == null ? [] : [["NBA", last]]), awake, now)[0] ?? null;

  it("are noticed with a game near, and not otherwise", () => {
    assert.equal(silent(SIX - 14 * MIN), null, "the spare reads each game every ten minutes");
    assert.deepEqual(silent(SIX - 15 * MIN), { league: "NBA", last: SIX - 15 * MIN, start: TIP });
    assert.equal(silent(SIX - 60 * MIN, SIX, 0, [SIX + 3 * 60 * MIN]), null, "hours ahead they come less often");
    assert.equal(silent(SIX - 60 * MIN, SIX, 0, [SIX - MIN]), null, "nobody needs them once the last game has begun");
  });

  it("aren't the desk's fault right after it comes on, or as looking begins", () => {
    assert.equal(silent(SIX - 9 * 60 * MIN, SIX, SIX - 5 * MIN), null, "the PC was asleep");
    assert.ok(silent(SIX - 9 * 60 * MIN, SIX, SIX - 15 * MIN));
    assert.equal(silent(SIX - 40 * MIN, SIX, 0, [SIX + 80 * MIN]), null, "the hour and a half before a game began ten minutes ago");
    assert.deepEqual(silent(null)?.last, null);
  });

  it("are told for the league with the next game first", () => {
    const got = silentLeagues([["NBA", [SIX + 70 * MIN]], ["NFL", [SIX + 30 * MIN]], ["NHL", [SIX + 20 * MIN]]], new Map([["NHL", SIX]]), 0, SIX);
    assert.deepEqual(got.map((s) => s.league), ["NFL", "NBA"]);
  });

  it("make for one alert, and one when they're back", () => {
    const sent: SentAlert[] = [];
    const say = (last: number, now: number) => {
      const reads = new Map([["NBA", last]]);
      const a = alarmDue(sent, silentLeagues([["NBA", [TIP]]], reads, 0, now), reads, now);
      if (a) sent.push({ kind: a.kind, key: a.key, title: a.title, who: a.who, at: iso(now) });
      return a && [a.title, a.message];
    };
    const stop = SIX - 15 * MIN;
    assert.deepEqual(say(stop, SIX), ["Prices have stopped", "No new NBA prices since 5:45 PM, and the next game starts at 7:00 PM. What the desk shows for NBA may be out of date, so hold off on those until you hear they're back."]);
    assert.equal(say(stop, SIX + MIN), null, "it isn't said twice");
    assert.deepEqual(say(SIX + 20 * MIN, SIX + 21 * MIN), ["Prices are back", "New NBA prices came in at 6:20 PM. What the desk shows for them is up to date again."]);
    assert.equal(say(SIX + 20 * MIN, SIX + 22 * MIN), null);
    assert.equal(say(SIX + 20 * MIN, SIX + 40 * MIN), null, "coming and going, it's said once an hour");
  });

  it("aren't said to be back before there are new ones, whatever else changes", () => {
    const sent: SentAlert[] = [{ kind: "prices", key: `prices|stopped|NBA|${iso(SIX)}`, title: "", who: [], at: iso(SIX) }];
    assert.equal(alarmDue(sent, [], new Map([["NBA", SIX - 30 * MIN]]), SIX + 61 * MIN), null);
  });

  it("are told of one league while another's never came back", () => {
    const noon = SIX - 6 * 60 * MIN;
    const sent: SentAlert[] = [{ kind: "prices", key: `prices|stopped|CFB|${iso(noon)}`, title: "", who: [], at: iso(noon) }];
    const reads = new Map([["CFB", noon - 20 * MIN], ["NBA", SIX - 20 * MIN]]);
    const silent = silentLeagues([["CFB", [SIX + 10 * MIN]], ["NBA", [TIP]]], reads, 0, SIX);
    assert.deepEqual(silent.map((s) => s.league), ["CFB", "NBA"]);
    assert.match(alarmDue(sent, silent, reads, SIX)!.key, /^prices\|stopped\|NBA/);
    assert.match(alarmDue(sent, silent, new Map([...reads, ["CFB", SIX]]), SIX)!.key, /^prices\|back\|CFB/);
  });
});

const pick = (player: string, more: Partial<NightPick> = {}): NightPick => ({ id: player, league: "NBA", player, team: "BOS", opponent: "NYK", stat: "Points", line: 20.5, side: "over", startsAt: iso(SIX), chance: 0.57, at: iso(SIX - 60 * MIN), ...more });
const line = (player: string, more: Partial<LineScore> = {}): LineScore => ({ app: "prizepicks", player, team: "BOS", opponent: "NYK", stat: "Points", line: 20.5, startsAt: iso(SIX), at: iso(SIX - 90 * MIN), over: 0.57, counted: 0.56, books: 6, until: iso(SIX - MIN), later: 0.57, close: 0.57, actual: 25, ...more });
const listed = (player: string, more: Partial<Omit<TrackLine, "last">> & { at?: number } = {}): TrackLine => {
  const { at = SIX - 30 * MIN, ...rest } = more;
  const obs = { at: iso(at), fair: 0.5, side: "over" as const, books: 1 };
  return { key: player, league: "NBA", player, team: "BOS", opponent: "NYK", startsAt: iso(SIX), stat: "Points", line: 20.5, tier: "standard", adjusted: null, books: [], first: obs, last: obs, seen: 1, ...rest };
};
const scoredPick = (player: string, more: Partial<PickScore> = {}): PickScore => ({ player, team: "BOS", opponent: "NYK", stat: "Points", line: 20.5, side: "over", startsAt: iso(SIX), at: iso(SIX - 60 * MIN), chance: 0.57, said: 0.58, later: 0.57, close: 0.57, up: 5, books: 6, result: "hit", ...more });
const night = (more: Partial<ScoredLeague> = {}): ScoredLeague => ({ v: 1, league: "NBA", day: "2026-12-25", at: iso(SIX), games: 5, over: 5, looks: 100, from: iso(SIX - 90 * MIN), gap: { from: iso(SIX - 40 * MIN), minutes: 3.2 }, lines: 1000, left: { "player out": 40 }, bands: [], picks: { rules: [] }, ...more });

describe("a night held against what the desk did", () => {
  it("finds the picks going over it again doesn't give, but not from before prices were saved", () => {
    const scored = night({ picks: { rules: [scoredPick("A One"), scoredPick("B Two", { side: "under" })] } });
    const f = nightFacts({ scored, lines: [], noted: [pick("A One"), pick("B Two"), pick("C Three", { at: iso(SIX - 3 * 60 * MIN) })], listed: [] });
    assert.deepEqual([f.noted, f.missing], [2, ["B Two more than 20.5 points"]]);
  });

  it("holds PrizePicks' numbers against its free list at the same minute", () => {
    const lines = [line("A One"), line("B Two", { until: iso(SIX - 50 * MIN) }), line("B Two", { line: 21.5, at: iso(SIX - 50 * MIN) }), line("C Three", { until: iso(SIX - 28 * MIN) }), line("C Three", { line: 22.5, at: iso(SIX - 28 * MIN) })];
    const f = nightFacts({ scored: night(), lines, noted: [], listed: [listed("A One"), listed("B Two"), listed("C Three", { line: 22.5 }), listed("D Four"), listed("A One", { tier: "goblin", line: 15.5 })] });
    // B's had changed 20 minutes before. C's changed 2 minutes later, so the list may simply have been first.
    assert.deepEqual([f.compared, f.differ], [3, ["B Two 20.5 points, where PropLine had 21.5"]]);
  });

  it("holds each result against the player's own log", () => {
    const f = nightFacts({ scored: night(), lines: [line("A One"), line("B Two")], noted: [pick("A One", { result: "hit", actual: 25 }), pick("B Two", { result: "hit", actual: 24 }), pick("C Three")], listed: [] });
    assert.deepEqual([f.results, f.wrong], [2, ["B Two had 25 points in the box score and 24 in the player's log"]]);
  });

  it("says who was picked both ways, and who the most", () => {
    const f = nightFacts({ scored: night(), lines: [], noted: [pick("A One"), pick("A One", { side: "under", line: 21.5 }), pick("A One", { stat: "Rebounds" }), pick("B Two")], listed: [] });
    assert.deepEqual([f.turned, f.most], [["A One, points"], { player: "A One", picks: 3 }]);
  });
});

describe("what the desk says of a night", () => {
  const facts = (more: Partial<NightFacts> = {}): NightFacts => ({ noted: 20, missing: [], compared: 200, differ: [], results: 20, wrong: [], turned: [], most: { player: "A One", picks: 2 }, ...more });
  const said = (more: Partial<NightFacts>, league: Partial<ScoredLeague> = {}) => nightCheck([night({ facts: facts(more), ...league })]);
  const level = (id: string, more: Partial<NightFacts>, league?: Partial<ScoredLeague>) => said(more, league).find((f) => f.id === id)?.level;
  const names = (n: number) => Array.from({ length: n }, (_, i) => `P${i}`);

  it("is short when all's well, and nothing goes to the phone", () => {
    const got = said({});
    assert.deepEqual(got.map((f) => [f.level, f.text]), [
      ["fine", "Before games, prices never came more than 4 minutes apart."],
      ["fine", "Going over the saved prices again gave the same 20 picks."],
      ["fine", "PrizePicks' numbers matched its free list: 200 of 200."],
      ["fine", "No pick changed sides."],
      ["fine", "All 20 results were the same from a second source."],
      ["fine", "1,000 of 1,000 lines scored."],
    ]);
    assert.equal(checkAlert("2026-12-25", got), null);
  });

  it("takes the odd difference for what it is, and many for a fault", () => {
    assert.deepEqual([level("again", { missing: names(3) }), level("again", { missing: names(6) }), level("again", { missing: names(12) })], ["fine", "note", "wrong"]);
    assert.deepEqual([level("numbers", { differ: names(29) }), level("numbers", { differ: names(30) }), level("numbers", { compared: 20, differ: names(20) })], ["fine", "wrong", undefined]);
    assert.deepEqual([level("results", { wrong: ["x"] }), level("sides", { turned: ["x"] }), level("player", { most: { player: "A One", picks: 6 } })], ["wrong", "note", "note"]);
    assert.deepEqual([level("scored", {}, { left: { "player out": 600 } }), level("scored", {}, { left: { "no game": 300 } })], ["fine", "wrong"]);
    assert.equal(level("prices", {}, { gap: { from: iso(SIX), minutes: 22 } }), "note", "the phone heard about it at the time");
  });

  it("waits for a game that isn't over, until it has tried enough", () => {
    const unfinished = [night({ waiting: 1, left: { "no game": 300 } })];
    assert.deepEqual(nightCheck(unfinished, [], [], false).find((f) => f.id === "scored"), { id: "scored", level: "note", text: "A game wasn't over yet when it looked. It tries again later: 700 of 1,000 lines scored so far." });
    assert.equal(nightCheck(unfinished).find((f) => f.id === "scored")?.level, "wrong");
  });

  it("holds two weeks of chances against what hit", () => {
    const band = (hit: number, off: number): Band => ({ app: "prizepicks", league: "NBA", when: "found", from: 0, n: 1000, said: 520, counted: 515, hit, games: 10, off });
    const of = (hit: number, off = 400) => nightCheck([night({ bands: [band(hit, off)] })], [night({ day: "2026-12-24", bands: [band(hit, off)] })]).find((f) => f.id === "chances")!;
    assert.deepEqual(of(525), { id: "chances", level: "fine", text: "Over 2 nights the likelier side of 2,000 lines was to hit 52 times in 100, and hit 53: as good as the same." });
    // Give or take 1.4 in 100: the square root of 800 over 2,000.
    assert.deepEqual([of(495).level, of(470).level], ["fine", "wrong"]);
    assert.equal(nightCheck([night({ bands: [{ ...band(100, 400), n: 300 }] })]).some((f) => f.id === "chances"), false, "too few to say");
  });

  it("says so when part of it couldn't be done", () => {
    const [first] = nightCheck([], [], ["NBA on 2026-12-25 ended with 1"]);
    assert.deepEqual(first, { id: "failed", level: "wrong", text: "Part of the night couldn't be gone over: NBA on 2026-12-25 ended with 1." });
  });

  it("sends only what's wrong, and says it isn't about a bet", () => {
    const a = checkAlert("2026-12-25", said({ wrong: ["B Two had 25"], turned: ["x"] }))!;
    assert.deepEqual([a.kind, a.key, a.url, a.who], ["check", "check|2026-12-25", null, []]);
    assert.equal(a.message, "Two sources don't agree on a result: B Two had 25.\nIt's about how the desk works, not about a bet. Ask Claude to look at it.");
  });
});
