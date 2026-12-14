import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  blendRho,
  latentFromSpearman,
  legCorrelations,
  linkedLegs,
  pairKey,
  pooledPrior,
  relationOf,
  sharedValues,
  spearman,
  type CorrLeg,
} from "@/lib/correlation";
import type { GameLogEntry } from "@/lib/research";

const close = (a: number, b: number, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

/** A log line: game id, team id, and stats. */
const g = (gameId: string, teamId: string, stats: Record<string, number>, day = 1): GameLogEntry => ({
  date: new Date(Date.UTC(2026, 10, day)).toISOString(),
  season: "2026-27",
  postseason: false,
  opp: "X",
  home: true,
  stats,
  final: true,
  gameId,
  teamId,
});

describe("rank correlation", () => {
  it("is 1 for any rising pattern, -1 for falling, and needs four games", () => {
    close(spearman([1, 2, 3, 4, 5], [10, 20, 25, 90, 91])!, 1);
    close(spearman([1, 2, 3, 4], [4, 3, 2, 1])!, -1);
    assert.equal(spearman([1, 2, 3], [1, 2, 3]), null);
    assert.equal(spearman([1, 1, 1, 1], [1, 2, 3, 4]), null);
  });
  it("turns into the latent normal correlation", () => {
    close(latentFromSpearman(0), 0);
    close(latentFromSpearman(1), 1);
    assert.ok(latentFromSpearman(0.3) > 0.3 && latentFromSpearman(0.3) < 0.32);
  });
});

describe("shared games", () => {
  const a = [g("1", "T1", { points: 10 }, 1), g("2", "T1", { points: 20 }, 2), g("3", "T1", { points: 30 }, 3), g("4", "T2", { points: 40 }, 4)];
  const b = [g("1", "T1", { points: 5 }, 1), g("2", "T9", { points: 6 }, 2), g("3", "T1", { points: 7 }, 3), g("4", "T1", { points: 8 }, 4)];
  it("keeps teammates' games apart from opponents'", () => {
    assert.deepEqual(sharedValues("NBA", { stat: "Points", logs: a }, { stat: "Points", logs: b }, "teammates"), { x: [10, 30], y: [5, 7] });
    assert.deepEqual(sharedValues("NBA", { stat: "Points", logs: a }, { stat: "Points", logs: b }, "opponents"), { x: [20, 40], y: [6, 8] });
  });
  it("uses only earlier games when asked", () => {
    const until = Date.parse(a[2]!.date);
    assert.deepEqual(sharedValues("NBA", { stat: "Points", logs: a }, { stat: "Points", logs: b }, "teammates", until), { x: [10], y: [5] });
  });
});

describe("blending and the pooled table", () => {
  it("weights the pair's games n / (n + k)", () => {
    const { rho, weight } = blendRho({ r: 0.5, n: 30 }, 0.1, 30);
    close(weight, 0.5);
    close(rho, 0.5 * latentFromSpearman(0.5) + 0.5 * 0.1);
    assert.deepEqual(blendRho(null, 0.2, 30), { rho: 0.2, weight: 0 });
    assert.equal(blendRho({ r: 1, n: 1e6 }, null, 1).rho, 0.9);
  });
  it("files aliases and either order under one key", () => {
    assert.equal(pairKey("Blocks", "Points"), pairKey("Points", "Blocked Shots"));
  });
  it("knows a player's points move with his points + rebounds + assists", () => {
    assert.ok((pooledPrior("NBA", "same", "Points", "Pts+Rebs+Asts") ?? 0) > 0.6);
  });
});

describe("legs that share a game", () => {
  const leg = (player: string, team: string, opponent: string, stat: string, side: "over" | "under" = "over", league = "NBA"): CorrLeg => ({
    league,
    player,
    team,
    opponent,
    startsAt: "2026-12-15T00:30:00Z",
    stat,
    side,
  });
  it("tells one player, teammates, opponents and other games apart", () => {
    assert.equal(relationOf(leg("Jalen Brunson", "NYK", "BOS", "Points"), leg("Jalen Brunson", "NYK", "BOS", "Assists")), "same");
    assert.equal(relationOf(leg("Jalen Brunson", "NYK", "BOS", "Points"), leg("Karl-Anthony Towns", "NYK", "BOS", "Points")), "teammates");
    assert.equal(relationOf(leg("Jalen Brunson", "NYK", "BOS", "Points"), leg("Jayson Tatum", "BOS", "NYK", "Points")), "opponents");
    assert.equal(relationOf(leg("Jalen Brunson", "NYK", "BOS", "Points"), leg("LeBron James", "LAL", "DEN", "Points")), null);
    assert.deepEqual(linkedLegs([leg("A", "NYK", "BOS", "Points"), leg("B", "LAL", "DEN", "Points"), leg("C", "BOS", "NYK", "Points")]), [0, 2]);
  });
  it("prices a player's stack from the pooled table, and a Less pick flips the sign", () => {
    const over = legCorrelations([leg("Jalen Brunson", "NYK", "BOS", "Points"), leg("Jalen Brunson", "NYK", "BOS", "Pts+Rebs+Asts")], () => null);
    const split = legCorrelations([leg("Jalen Brunson", "NYK", "BOS", "Points"), leg("Jalen Brunson", "NYK", "BOS", "Pts+Rebs+Asts", "under")], () => null);
    assert.ok(over.R[0]![1]! > 0.6);
    close(split.R[0]![1]!, -over.R[0]![1]!);
    assert.equal(over.pairs[0]!.relation, "same");
  });
  it("leaves legs independent when it can't estimate them, and says why", () => {
    const r = legCorrelations([leg("A", "T1", "T2", "Strikeouts", "over", "MLB"), leg("B", "T2", "T1", "Hits", "over", "MLB")], () => null);
    assert.equal(r.R[0]![1], 0);
    assert.match(r.pairs[0]!.missing ?? "", /No box scores for MLB/);
  });
});
