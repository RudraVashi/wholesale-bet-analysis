import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { barsFrom } from "@/lib/plain";
import { byRules, pregameRecord, RULES, type Night, type NightPick, type PregameRecord } from "@/lib/pregame";
import { FALLBACK_PAYOUTS } from "@/lib/pricing/pickem";
import { proofOf } from "@/lib/proof";

const bars = barsFrom(FALLBACK_PAYOUTS, 0.01, 0.02);
const record = (over: Partial<PregameRecord> = {}): PregameRecord => ({
  since: "2026-12-22",
  nights: 5,
  entries: 0,
  scored: 0,
  hit: 0,
  chances: [],
  picks: { graded: 0, hits: 0, expected: 0 },
  close: null,
  ...over,
});
/** The first five nights, before the rules changed on Dec 21, 2026. */
const FIRST = record({ picks: { graded: 35, hits: 20, expected: 19.7 }, close: { n: 34, said: 0.563, closed: 0.547, se: 0.008 }, entries: 4, scored: 4, hit: 0, chances: [0.188, 0.171, 0.175, 0.171] });

describe("is the desk any good?", () => {
  it("starts over when the rules change, and still says how the old ones did", () => {
    const p = proofOf(record(), FIRST, bars);
    assert.deepEqual([p.level, p.title], ["none", "Starting over, so nothing to show yet"]);
    assert.match(p.why, /^The desk changed how it chooses picks on Dec 22, and a record only says/);
    assert.equal(p.older, "20 of 35 good picks hit, about what it said. When the games started, the sportsbooks had them at 55 in 100 on average. They need 56. None of 4 entries hit.");
    assert.match(proofOf(record(), { ...FIRST, scored: 1, hit: 1 }, bars).older!, /They need 56\. The one entry hit\.$/);
    assert.equal(proofOf(record({ since: null }), null, bars).title, "Nothing to show yet");
  });

  it("doesn't call a few nights anything", () => {
    const p = proofOf(FIRST, null, bars);
    assert.deepEqual([p.level, p.title], ["early", "Too early to tell"]);
    assert.deepEqual(p.facts.map((f) => f.label), ["Hits", "Last prices", "Entries"]);
    // The paper's question: how often does luck do this?
    assert.equal(p.facts[2]!.text, "None of 4 entries hit. One like these hits about 18 times in 100, so none out of 4 happens 46 times in 100.");
    assert.equal(proofOf(record({ picks: { graded: 3, hits: 2, expected: 1.7 }, scored: 1, hit: 0, chances: [0.18] }), null, bars).facts[1]!.text, "The one entry missed. One like it hits about 18 times in 100.");
  });

  it("says so when the closing prices are against it, and when they're for it", () => {
    const at = (closed: number, se: number, n: number) => proofOf(record({ picks: { graded: n, hits: Math.round(n * 0.55), expected: n * 0.565 }, close: { n, said: 0.565, closed, se } }), null, bars);
    assert.equal(at(0.54, 0.005, 60).level, "against");
    assert.equal(at(0.572, 0.005, 60).level, "signs");
    assert.equal(at(0.575, 0.004, 150).level, "strong");
    assert.equal(at(0.565, 0.02, 60).level, "early");
    // Too few to say either way.
    assert.equal(at(0.5, 0.001, 10).level, "early");
    // Only picks with an edge can prove one, and one of a point and a half takes thousands.
    const proof = at(0.575, 0.004, 150).facts.find((f) => f.label === "Proof")!;
    assert.match(proof.text, /it takes about 5,900 picks before hits alone could rule out luck\. This is 150\./);
    assert.equal(at(0.54, 0.005, 60).facts.some((f) => f.label === "Proof"), false);
  });
});

describe("the check's record", () => {
  const pick = (id: string, over: Partial<NightPick> = {}): NightPick => ({
    id,
    league: "NBA",
    player: id,
    team: "AAA",
    opponent: "BBB",
    stat: "Points",
    line: 10.5,
    side: "over",
    startsAt: "2026-12-23T00:00:00Z",
    chance: 0.57,
    at: "2026-12-22T23:00:00Z",
    ...over,
  });
  const night = (day: string, picks: NightPick[], over: Partial<Night> = {}): Night => ({ day, rules: RULES, looks: 5, lookedAt: `${day}T23:00:00Z`, checked: 100, spent: 0, pages: [], picks, entry: null, ...over });

  it("averages where the sportsbooks closed, counting one game's picks as one", () => {
    const nights = [
      night("2026-12-22", [pick("a", { close: 0.6, result: "hit" }), pick("b", { close: 0.6, result: "miss" }), pick("c", { close: 0.5, team: "CCC", opponent: "DDD" }), pick("d", { close: null })]),
      night("2026-12-23", [pick("e", { close: 0.55 })]),
    ];
    const r = pregameRecord(nights);
    assert.equal(r.close!.n, 4);
    assert.ok(Math.abs(r.close!.closed - 0.5625) < 1e-9);
    assert.ok(r.close!.se > 0.02, "three games, not four picks");
    assert.deepEqual([r.picks.graded, r.picks.hits, r.since], [2, 1, "2026-12-22"]);
  });

  it("keeps the chance each scored entry had", () => {
    const entry = { at: "", entry: "power-2", picks: ["a", "b"], pAll: 0.33, needs: 3.1 };
    const r = pregameRecord([
      night("2026-12-22", [pick("a", { result: "hit" }), pick("b", { result: "hit" })], { entry }),
      night("2026-12-23", [pick("a", { result: "hit" }), pick("b")], { entry }),
      night("2026-12-24", [pick("a", { result: "miss" }), pick("b")], { entry }),
    ]);
    assert.deepEqual([r.entries, r.scored, r.hit, r.chances], [3, 2, 1, [0.33, 0.33]]);
  });

  it("keeps nights chosen by other rules apart", () => {
    const old = { ...night("2026-12-20", []), rules: undefined };
    const split = byRules([old, night("2026-12-22", [])]);
    assert.deepEqual([split.before.length, split.now.length], [1, 1]);
  });
});
