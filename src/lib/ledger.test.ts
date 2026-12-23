import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { GameResult } from "@/lib/gamelines";
import {
  applyLegGrades,
  clv,
  entryPayout,
  equityCurve,
  expectedProfit,
  savedBet,
  gradableLegs,
  gradeGameBet,
  legGradeId,
  needsMarking,
  pickemOutcome,
  PUSH_NOTE,
  realizedProfit,
  ridingOn,
  summarize,
  type LedgerBet,
  type LegResult,
  type PropRef,
} from "@/lib/ledger";
import { FALLBACK_PAYOUTS } from "@/lib/pricing/pickem";

const close = (a: number, b: number, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

const straight = (over: Partial<LedgerBet> = {}): LedgerBet => ({
  id: "b1",
  placedAt: "2026-12-10T20:00:00.000Z",
  kind: "straight",
  venue: "fanduel",
  label: "Test o6.5",
  stake: 10,
  decimal: 2.2,
  fairAtPlacement: 0.5,
  closingFair: 0.52,
  result: "won",
  ...over,
});

describe("straight bets", () => {
  it("expected and realized profit", () => {
    close(expectedProfit(straight())!, 10 * (0.5 * 2.2 - 1));
    close(realizedProfit(straight(), FALLBACK_PAYOUTS)!, 12);
    close(realizedProfit(straight({ result: "lost" }), FALLBACK_PAYOUTS)!, -10);
    assert.equal(realizedProfit(straight({ result: "open" }), FALLBACK_PAYOUTS), null);
  });
  it("CLV is EV of the taken price at the closing fair", () => {
    const c = clv(straight())!;
    assert.equal(c.unit, "ev");
    close(c.value, 0.52 * 2.2 - 1);
  });
  it("a payout override wins over the computed payout", () => {
    close(realizedProfit(straight({ payoutOverride: 21.5 }), FALLBACK_PAYOUTS)!, 11.5);
  });
});

describe("pick'em entries", () => {
  const entry = (results: ("hit" | "miss" | "push" | "void" | "open")[]): LedgerBet => ({
    id: "e1",
    placedAt: "2026-12-10T21:00:00.000Z",
    kind: "pickem",
    venue: "prizepicks",
    label: "entry",
    stake: 5,
    entryKey: "flex-5",
    expectedReturn: 1.08,
    legs: results.map((r, i) => ({ label: `leg ${i}`, fair: 0.57, closingFair: 0.59, result: r })),
    result: "open",
  });

  it("pays by hits on the official table", () => {
    assert.deepEqual(pickemOutcome(entry(["hit", "hit", "hit", "hit", "miss"]), FALLBACK_PAYOUTS), { result: "won", multiplier: 2 });
    close(realizedProfit(entry(["hit", "hit", "hit", "miss", "miss"]), FALLBACK_PAYOUTS)!, 5 * (0.4 - 1));
    assert.equal(realizedProfit(entry(["hit", "open", "hit", "hit", "hit"]), FALLBACK_PAYOUTS), null);
  });

  it("a void shrinks the entry to the next size down", () => {
    // 5-pick flex with one void plays as a 4-pick flex: 4/4 pays 6x.
    assert.deepEqual(pickemOutcome(entry(["hit", "hit", "hit", "hit", "void"]), FALLBACK_PAYOUTS), { result: "won", multiplier: 6 });
  });

  it("summary separates skill from luck", () => {
    const bets = [straight(), straight({ id: "b2", result: "lost", placedAt: "2026-12-10T22:00:00.000Z" }), entry(["hit", "hit", "hit", "hit", "hit"])];
    const s = summarize(bets, FALLBACK_PAYOUTS);
    assert.equal(s.settled, 3);
    close(s.profit, 12 - 10 + 5 * 9);
    close(s.expected, 2 * 10 * 0.1 + 5 * 0.08);
    close(s.luck, s.profit - s.expected);
    assert.equal(equityCurve(bets, FALLBACK_PAYOUTS).length, 3);
    close(clv(entry(["open", "open", "open", "open", "open"]))!.value, 0.02);
  });
});

describe("entries at the payout the app showed", () => {
  const entry = (results: LegResult[]): LedgerBet => ({
    id: "p", placedAt: "2026-12-16T00:00:00Z", kind: "pickem", venue: "prizepicks", label: "x", stake: 10, entryKey: `power-${results.length}`, allHitPays: 4.2,
    legs: results.map((result) => ({ label: "x", fair: 0.5, result })), result: "open",
  });

  it("pays it only when every pick hits", () => {
    assert.deepEqual(pickemOutcome(entry(["hit", "hit", "hit"]), FALLBACK_PAYOUTS), { result: "won", multiplier: 4.2 });
    assert.equal(realizedProfit(entry(["hit", "hit", "hit"]), FALLBACK_PAYOUTS), 32);
    assert.deepEqual(pickemOutcome(entry(["hit", "hit", "miss"]), FALLBACK_PAYOUTS), { result: "lost", multiplier: 0 });
    assert.equal(pickemOutcome(entry(["hit", "hit", "open"]), FALLBACK_PAYOUTS).result, "open");
  });

  it("falls back to the standard table once a pick is taken out", () => {
    assert.deepEqual(pickemOutcome(entry(["hit", "hit", "void"]), FALLBACK_PAYOUTS), { result: "won", multiplier: 3 });
  });
});

describe("game-line combos", () => {
  const combo = (over: Partial<LedgerBet> = {}): LedgerBet =>
    straight({
      venue: "game-lines",
      label: "2-leg combo",
      result: "open",
      closingFair: null,
      decimal: 3.6,
      fairAtPlacement: 0.27,
      legs: [
        { label: "Boston to win", fair: 0.6, result: "open" },
        { label: "Over 177.5 (SAS @ BOS)", fair: 0.45, result: "open" },
      ],
      gameLegs: [
        { gameId: "NBA|2026-12-11|SAS|BOS", league: "NBA", market: "moneyline", pick: "home", line: null, startsAt: "2026-12-12T00:30:00Z" },
        { gameId: "NBA|2026-12-11|SAS|BOS", league: "NBA", market: "total", pick: "over", line: 177.5, startsAt: "2026-12-12T00:30:00Z" },
      ],
      ...over,
    });
  const final: GameResult = { id: "NBA|2026-12-11|SAS|BOS", final: true, awayScore: 84, homeScore: 94, winner: "home" };
  const results = new Map([[final.id, final]]);

  it("grades every leg from the final score and settles the bet", () => {
    const patch = gradeGameBet(combo(), results)!;
    assert.deepEqual(patch.legs!.map((l) => l.result), ["hit", "hit"]);
    assert.equal(patch.result, "won");
    close(realizedProfit({ ...combo(), ...patch }, FALLBACK_PAYOUTS)!, 10 * 2.6);
  });

  it("waits for unfinished games, keeps hand grades, and flags pushes", () => {
    assert.equal(gradeGameBet(combo(), new Map()), null);
    const manual = combo({ legs: [{ label: "Boston to win", fair: 0.6, result: "miss" }, { label: "Over", fair: 0.45, result: "open" }] });
    assert.equal(gradeGameBet(manual, results)!.result, "lost");
    const pushLine = combo();
    pushLine.gameLegs![1] = { ...pushLine.gameLegs![1]!, line: 178 };
    const patch = gradeGameBet(pushLine, results)!;
    assert.equal(patch.result, "won");
    assert.ok(patch.notes?.includes(PUSH_NOTE));
    assert.equal(gradeGameBet(combo({ result: "lost" }), results), null);
  });
});

describe("money already on a game", () => {
  const leg = (team: string, result: "open" | "hit" = "open") => ({
    label: team,
    fair: 0.57,
    result,
    prop: { league: "NBA", player: team, team, opponent: "ZZZ", stat: "Points", line: 10.5, side: "over" as const, startsAt: "2026-12-22T00:00:00Z" },
  });
  const bet = (id: string, stake: number, legs: ReturnType<typeof leg>[]): LedgerBet => ({ id, placedAt: "2026-12-21T22:00:00Z", kind: "pickem", venue: "prizepicks", label: id, stake, entryKey: "power-2", legs, result: "open" });
  const gameOf = (p: { team: string | null }) => p.team ?? "?";

  it("knows an entry that's saved from one that only shares a pick with it", () => {
    const ref = (player: string, over: Partial<PropRef> = {}): PropRef => ({ league: "NBA", player, team: "AAA", opponent: "BBB", stat: "Points", line: 11.5, side: "under", startsAt: "2026-12-22T01:00:00.000Z", ...over });
    const saved = { ...bet("a", 10, []), fromSlip: ["1", "2"], legs: [ref("Ann"), ref("Bea")].map((prop) => ({ label: "", fair: 0.6, result: "open" as const, prop })) };
    // In any order, and however the team was known when it was added.
    assert.equal(savedBet([saved], [ref("Bea", { team: null, opponent: null }), ref("Ann")]), saved);
    assert.equal(savedBet([saved], [ref("Ann"), ref("Cat")]), null);
    assert.equal(savedBet([saved], [ref("Ann")]), null);
    assert.equal(savedBet([saved], [ref("Ann"), ref("Bea"), ref("Cat")]), null);
    assert.equal(savedBet([saved], [ref("Ann", { side: "over" }), ref("Bea")]), null);
    assert.equal(savedBet([saved], [ref("Ann", { startsAt: "2026-12-24T01:00:00.000Z" }), ref("Bea")]), null);
    assert.equal(savedBet([saved], []), null);
    assert.equal(savedBet([{ ...saved, fromSlip: undefined }], [ref("Ann"), ref("Bea")]), null);
  });

  it("counts open bets that share a game once each, and nothing that's settled", () => {
    const bets = [bet("a", 10, [leg("AAA"), leg("BBB")]), bet("b", 5, [leg("BBB"), leg("CCC")]), bet("c", 7, [leg("CCC"), leg("DDD")]), bet("d", 20, [leg("AAA", "hit"), leg("BBB", "hit")])];
    assert.equal(ridingOn(bets, new Set(["AAA", "BBB"]), FALLBACK_PAYOUTS, gameOf), 15);
    assert.equal(ridingOn(bets, new Set(["ZZZ"]), FALLBACK_PAYOUTS, gameOf), 0);
    assert.equal(ridingOn([], new Set(["AAA"]), FALLBACK_PAYOUTS, gameOf), 0);
  });
});

describe("results only you can give", () => {
  const leg = (league: string | null, result: LegResult = "open") => ({
    label: "x",
    fair: 0.6,
    result,
    ...(league ? { prop: { league, player: "Ann", team: "AAA", opponent: "BBB", stat: "Points", line: 10.5, side: "over" as const, startsAt: "2026-12-22T00:00:00Z" } } : {}),
  });
  const bet = (legs: LedgerBet["legs"], over: Partial<LedgerBet> = {}): LedgerBet => ({ id: "m", placedAt: "2026-12-21T22:00:00Z", kind: "pickem", venue: "prizepicks", label: "m", stake: 5, entryKey: "power-2", legs, result: "open", ...over });

  it("are those of a league the desk can't look up, until you've said", () => {
    const b = bet([leg("NBA"), leg("CFB"), leg("CFB", "hit"), leg("TENNIS"), leg(null)]);
    assert.deepEqual(b.legs!.map((_, i) => needsMarking(b, i)), [false, true, false, false, true]);
    assert.equal(needsMarking(b, 9), false);
  });

  it("aren't those on a game's winner, which come from the final score", () => {
    const b = bet([leg(null)], { gameLegs: [{ gameId: "g", league: "CFB", market: "moneyline", pick: "home", line: null, startsAt: "2026-12-22T00:00:00Z" }] });
    assert.equal(needsMarking(b, 0), false);
  });
});

describe("PrizePicks entry results", () => {
  const P = FALLBACK_PAYOUTS;
  const pays = (key: string, picks: number, hits: number) =>
    P.entries.find((e) => e.picks === picks && key === e.entryType)!.payouts.find((p) => p.hits === hits)?.multiplier ?? 0;

  it("pays a full entry from the table", () => {
    const r = entryPayout(["hit", "hit", "hit", "hit", "hit", "miss"], "flex-6", P);
    assert.equal(r.multiplier, pays("flex", 6, 5));
    assert.equal(r.counted, 6);
    assert.equal(entryPayout(["hit", "hit", "miss"], "power-3", P).multiplier, 0);
    assert.equal(entryPayout(["hit", "open"], "power-2", P).result, "open");
  });

  it("drops voided and pushed legs and pays the smaller entry", () => {
    const r = entryPayout(["hit", "hit", "hit", "hit", "void", "push"], "flex-6", P);
    assert.equal(r.counted, 4);
    assert.equal(r.multiplier, pays("flex", 4, 4));
    assert.deepEqual(entryPayout(["hit", "void"], "power-2", P), { result: "push", multiplier: 1, hits: 1, counted: 1 });
    // A 3-pick Flex down to 2 picks pays as a 2-pick Power: both must hit.
    assert.equal(entryPayout(["hit", "hit", "void"], "flex-3", P).multiplier, pays("power", 2, 2));
    assert.equal(entryPayout(["hit", "miss", "void"], "flex-3", P).multiplier, 0);
    // An entry played as a 2-pick Flex stays one.
    assert.equal(entryPayout(["hit", "miss"], "flex-2", P).multiplier, pays("flex", 2, 1));
  });

  it("grades legs logged from the slip and leaves graded ones alone", () => {
    const prop: PropRef = { league: "NFL", player: "Brock Purdy", team: "SF", opponent: "LA", stat: "Rush Yards", line: 15.5, side: "over", startsAt: "2026-12-13T21:25:00Z" };
    const bet: LedgerBet = {
      id: "e1",
      placedAt: "2026-12-13T15:00:00Z",
      kind: "pickem",
      venue: "prizepicks",
      label: "2-pick Power",
      stake: 10,
      entryKey: "power-2",
      legs: [
        { label: "Purdy", fair: 0.51, result: "open", prop },
        { label: "Stroud", fair: 0.51, result: "hit", prop: { ...prop, player: "C.J. Stroud" } },
        { label: "by hand", fair: 0.5, result: "open" },
      ],
      result: "open",
    };
    assert.deepEqual(gradableLegs(bet).map((g) => g.index), [0]);
    const patch = applyLegGrades(bet, new Map([[legGradeId("e1", 0), { result: "hit" as const, actual: 28 }], [legGradeId("e1", 1), { result: "miss" as const, actual: 20 }]]))!;
    assert.equal(patch.legs![0]!.result, "hit");
    assert.equal(patch.legs![0]!.actual, 28);
    assert.equal(patch.legs![1]!.result, "hit", "a graded leg isn't overwritten");
    assert.equal(applyLegGrades(bet, new Map([[legGradeId("e1", 0), { result: null, actual: null }]])), null);
    assert.deepEqual(gradableLegs({ ...bet, kind: "straight" }), []);
  });
});
