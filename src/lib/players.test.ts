import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AltLine } from "@/lib/alt-lines";
import type { EsportsLine } from "@/lib/esports";
import type { PickCandidate } from "@/lib/pick";
import { buildPlayerIndex, lean, lineCount, playerId, searchPlayers } from "@/lib/players";

const cand = (player: string, stat: string, line: number, side: "over" | "under", fair: number, startsAt = "2026-12-15T01:00:00Z", league = "NBA"): PickCandidate => ({
  key: `${player}|${stat}|${line}|${side}`,
  propKey: `${player}|${stat}|${line}`,
  league,
  player,
  team: "BOS",
  opponent: "NYK",
  stat,
  line,
  side,
  startsAt,
  gameKey: "g",
  fair,
  books: ["fanduel", "draftkings"],
  pricesAsOf: "2026-12-14T18:00:00Z",
  source: "board",
  rowId: "r1",
  adjusted: false,
  lastGames: null,
  lastHits: null,
});

const alt = (player: string, stat: string, line: number): AltLine => ({
  key: `${player}|${stat}|${line}|goblin`,
  league: "NBA",
  player,
  team: "BOS",
  opponent: "NYK",
  stat,
  line,
  tier: "goblin",
  startsAt: "2026-12-15T01:00:00Z",
  gameKey: "g",
  market: null,
  books: [],
  basis: null,
  number: null,
  moved: false,
  pricesAsOf: null,
  source: "board",
});

const esp = (player: string, gone = false): EsportsLine => ({
  id: player,
  league: "CS2",
  player,
  team: "NAVI",
  opponent: "G2",
  stat: "Kills",
  startsAt: "2026-12-14T20:00:00Z",
  openingLine: 30.5,
  line: 32.5,
  lineMoves: 1,
  picks: 1200,
  picks1h: 40,
  observedAt: null,
  firstReadAt: "2026-12-14T12:00:00Z",
  lastReadAt: "2026-12-14T18:00:00Z",
  gone,
  samples: [],
});

describe("player index", () => {
  const index = buildPlayerIndex(
    [
      cand("Jayson Tatum", "Points", 27.5, "over", 0.52),
      cand("Jayson Tatum", "Points", 27.5, "under", 0.48),
      cand("Jayson Tatum", "Rebounds", 8.5, "under", 0.55),
      cand("Jaylen Brown", "Points", 23.5, "over", 0.5, "2026-12-14T23:00:00Z"),
      cand("C.J. Stroud", "Rush Yards", 11.5, "under", 0.51, "2026-12-14T18:00:00Z", "NFL"),
    ],
    [alt("Jayson Tatum", "Points", 22.5)],
    [esp("s1mple"), esp("ghost player", true)],
  );
  const tatum = index.find((e) => e.id === playerId("NBA", "Jayson Tatum"))!;

  it("groups both sides of a prop and every source under one player", () => {
    assert.equal(tatum.props.length, 2);
    assert.equal(tatum.props[0]!.over?.fair, 0.52);
    assert.equal(tatum.props[0]!.under?.fair, 0.48);
    assert.equal(tatum.alts.length, 1);
    assert.equal(lineCount(tatum), 3);
    assert.ok(index.some((e) => e.name === "s1mple" && e.esports.length === 1));
    assert.ok(!index.some((e) => e.name === "ghost player"), "pulled esports lines are left out");
  });

  it("finds players by the start of the name, a word, or the team", () => {
    assert.deepEqual(searchPlayers(index, "jay").map((e) => e.name), ["Jaylen Brown", "Jayson Tatum"], "sooner game first on a tie");
    assert.equal(searchPlayers(index, "tatum")[0]!.name, "Jayson Tatum");
    assert.equal(searchPlayers(index, "cj")[0]!.name, "C.J. Stroud");
    assert.equal(searchPlayers(index, "navi")[0]!.name, "s1mple");
    assert.deepEqual(searchPlayers(index, "   "), []);
  });

  it("knows which side the market leans to", () => {
    assert.deepEqual(lean(tatum.props[0]!), { side: "over", chance: 0.52 });
    assert.deepEqual(lean(tatum.props[1]!), { side: "under", chance: 0.55 });
  });
});
