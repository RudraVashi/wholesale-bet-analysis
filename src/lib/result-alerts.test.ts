import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { alertsDue, type SentAlert } from "@/lib/alerts";
import type { GradeOutcome } from "@/lib/grade";
import { legGradeId, type LedgerBet, type LegResult } from "@/lib/ledger";
import { FALLBACK_PAYOUTS } from "@/lib/pricing/pickem";
import { resultAlert, resultsDue } from "@/lib/result-alerts";

/** 7:00 PM Central on Dec 22: over at 10:00 PM. */
const START = "2026-12-23T01:00:00.000Z";
const at = (hoursIn: number) => Date.parse(START) + hoursIn * 3600_000;

const leg = (player: string, over: { league?: string; startsAt?: string | null; result?: LegResult; actual?: number | null } = {}) => ({
  label: player,
  fair: 0.6,
  result: over.result ?? ("open" as const),
  actual: over.actual ?? null,
  prop: { league: over.league ?? "NBA", player, team: "AAA", opponent: "BBB", stat: "Pts+Rebs", line: 13.5, side: "under" as const, startsAt: over.startsAt === undefined ? START : over.startsAt },
});
const bet = (over: Partial<LedgerBet> = {}): LedgerBet => ({ id: "b1", placedAt: "2026-12-23T00:30:00.000Z", kind: "pickem", venue: "prizepicks", label: "2-pick", stake: 37, entryKey: "power-2", legs: [leg("Ann"), leg("Bob")], result: "open", ...over });

const found = (b: LedgerBet, ...of: (Partial<GradeOutcome> | null)[]) =>
  new Map(of.flatMap((o, i) => (o ? [[legGradeId(b.id, i), { id: legGradeId(b.id, i), result: null, actual: null, note: "", retry: false, ...o }] as [string, GradeOutcome]] : [])));
const say = (b: LedgerBet, of: (Partial<GradeOutcome> | null)[], now = at(3.1)) => resultAlert(b, found(b, ...of), FALLBACK_PAYOUTS, now);

describe("which entries are looked up", () => {
  const due = (b: LedgerBet, now = at(3.1), told: string[] = []) => resultsDue([b], told, now).length === 1;

  it("waits for the last game to be over", () => {
    assert.equal(due(bet(), at(2.5)), false);
    assert.equal(due(bet()), true);
    const later = bet({ legs: [leg("Ann"), leg("Bob", { startsAt: "2026-12-23T03:30:00.000Z" })] });
    assert.equal(due(later), false);
    assert.equal(due(later, at(5.6)), true);
  });

  it("goes until 1 AM, and holds what's later for the morning", () => {
    assert.equal(due(bet(), at(5.9)), true, "12:54 AM");
    assert.equal(due(bet(), at(6.1)), false, "1:06 AM");
    assert.equal(due(bet(), at(13.9)), false, "8:54 AM");
    assert.equal(due(bet(), at(14.1)), true, "9:06 AM");
  });

  it("says each once, and nothing that's old, already scored, or saved after the games", () => {
    assert.equal(due(bet(), at(3.1), ["result|b1"]), false);
    assert.equal(due(bet(), at(3.1), ["result|b2"]), true);
    assert.equal(due(bet(), at(41)), false);
    assert.equal(due(bet({ legs: [leg("Ann", { result: "hit" }), leg("Bob", { result: "miss" })] })), false);
    assert.equal(due(bet({ legs: [leg("Ann", { result: "hit" }), leg("Bob")] })), true);
    assert.equal(due(bet({ placedAt: new Date(at(3.05)).toISOString() })), false);
  });

  it("leaves out what it can't look up", () => {
    assert.equal(due(bet({ legs: [leg("Ann"), leg("Bob", { league: "CFB" })] })), false);
    assert.equal(due(bet({ legs: [leg("Ann"), leg("Bob", { startsAt: null })] })), false);
    assert.equal(due(bet({ kind: "straight" })), false);
    assert.equal(due(bet({ legs: undefined })), false);
  });
});

describe("what it says", () => {
  it("leads with how many hit and what it pays, and never says how much went on it", () => {
    const a = say(bet(), [{ result: "hit", actual: 11 }, { result: "hit", actual: 4 }])!;
    assert.equal(a.title, "2 of 2 hit: pays 3×");
    assert.equal(a.message, "Hit: Ann, less than 13.5 points + rebounds (11)\nHit: Bob, less than 13.5 points + rebounds (4)\nYour 2-pick Power Play on PrizePicks.");
    assert.equal(a.url, null);
    assert.ok(!/37|\$|http/.test(JSON.stringify(a)));
  });

  it("goes by what the app really paid", () => {
    assert.equal(say(bet({ allHitPays: 2.5 }), [{ result: "hit" }, { result: "hit" }])!.title, "2 of 2 hit: pays 2.5×");
    assert.equal(say(bet({ venue: "underdog", allHitPays: 3.5 }), [{ result: "hit" }, { result: "hit" }])!.message.split("\n").at(-1), "Your 2-pick on Underdog.");
  });

  it("says a loss plainly", () => {
    assert.equal(say(bet(), [{ result: "hit", actual: 11 }, { result: "miss", actual: 20 }])!.title, "1 of 2 hit: pays nothing");
  });

  it("counts a player who sat out, or a tie, as out of the entry", () => {
    const a = say(bet(), [{ result: "hit", actual: 11 }, { result: "void" }])!;
    assert.equal(a.title, "1 of 1 hit: you get your money back");
    assert.match(a.message, /Didn't count: Bob, less than 13\.5 points \+ rebounds \(didn't play\)/);
    const three = bet({ entryKey: "power-3", legs: [leg("Ann"), leg("Bob"), leg("Cal")] });
    assert.equal(say(three, [{ result: "hit" }, { result: "hit" }, { result: "push", actual: 13.5 }])!.title, "2 of 2 hit: pays 3×");
    // Another app's own payout for the two that are left.
    const there = bet({ venue: "underdog", entryKey: "power-3", allHitPays: 6.5, legs: [leg("Ann"), leg("Bob"), { ...leg("Cal"), without: 3.5 }] });
    assert.equal(say(there, [{ result: "hit" }, { result: "hit" }, { result: "void" }])!.title, "2 of 2 hit: pays 3.5×");
  });

  it("waits for a box score that can still come, then says what it knows", () => {
    const of = [{ result: "hit" as const, actual: 11 }, { retry: true }];
    assert.equal(say(bet(), of), null);
    assert.equal(say(bet(), [{ result: "hit", actual: 11 }, null]), null, "not looked up yet");
    const late = say(bet(), of, at(14.1))!;
    assert.equal(late.title, "1 hit, 0 missed so far: pays 3× if the rest hit");
    assert.match(late.message, /Not scored: Bob, .*\(no box score, so check the app\)/);
    assert.equal(say(bet(), [{ retry: true }, { retry: true }], at(14.1)), null, "nothing to say");
  });

  it("doesn't wait on one that can never be scored", () => {
    assert.equal(say(bet(), [{ result: "miss", actual: 20 }, { retry: false }])!.title, "0 hit, 1 missed so far: pays nothing");
  });
});

it("doesn't count against the day's alerts, or keep a player out of them", () => {
  const sent: SentAlert[] = Array.from({ length: 12 }, (_, i) => ({ kind: "result", key: `result|${i}`, title: "2 of 2 hit", who: ["ann"], at: START }));
  const now = Date.parse("2026-12-22T23:30:00Z");
  const cand = (player: string) =>
    ({ key: player, propKey: player, rowId: `pp_${player}`, player, league: "NBA", team: player, opponent: "OPP", stat: "Points", line: 20.5, side: "over", fair: 0.61, counted: 0.61, books: ["a", "b", "c", "d"], basis: "books", startsAt: START, gameKey: player, pricesAsOf: new Date(now).toISOString(), lineAsOf: new Date(now).toISOString(), adjusted: null, source: "cheatsheet" }) as never;
  const due = alertsDue({ candidates: [cand("Ann"), cand("Bob")], judged: [], discounts: [], apps: [], opts: { payouts: FALLBACK_PAYOUTS, minEdge: 0.01, minEv: 0.02 }, settled: () => true, sent, now });
  assert.equal(due.length, 1);
});
