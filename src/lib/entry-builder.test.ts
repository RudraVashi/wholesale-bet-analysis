import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { bentNote, bestEntries, buildEntry, fillLegs, nextBest, tookAdjusted, type BuildOptions, type EntryLegInput } from "@/lib/entry-builder";
import { evaluateEntry, FALLBACK_PAYOUTS, findEntry } from "@/lib/pricing/pickem";

const FLEX6 = findEntry(FALLBACK_PAYOUTS, "flex-6")!;
const OPTS = { minEdge: 0.01, oneGamePerLeg: true };
const leg = (player: string, fair: number, gameKey: string) => ({ key: `${player}|over`, player, gameKey, fair });
/** The order picks are taken in when no preference may be dropped. */
const ranked = <T extends EntryLegInput>(cands: T[], opts: BuildOptions, limit = Infinity) =>
  fillLegs(cands, { ...opts, strict: true }, limit).map((x) => x.c);

describe("entry builder", () => {
  const lines = [
    leg("A", 0.6, "G1"),
    leg("B", 0.57, "G1"), // same game as A
    leg("B.", 0.565, "G9"), // B again, written differently: one pick per player
    leg("C", 0.58, "G2"),
    leg("D", 0.55, "G3"),
    leg("E", 0.54, "G4"),
    leg("F", 0.53, "G5"),
    leg("G", 0.52, "G6"),
  ];

  it("takes the most likely lines, one per player and game", () => {
    assert.deepEqual(
      ranked(lines, OPTS).map((l) => l.player),
      ["A", "C", "B.", "D", "E", "F", "G"],
    );
    // Allowing same-game legs lets B in, and then its other spelling is a repeat.
    assert.deepEqual(
      ranked(lines, { ...OPTS, oneGamePerLeg: false }, 4).map((l) => l.player),
      ["A", "C", "B", "D"],
    );
  });

  it("builds the 6-pick Flex and counts how many legs clear its break-even", () => {
    const built = buildEntry(lines, FLEX6, OPTS);
    assert.deepEqual(
      built.legs.map((l) => l.c.player),
      ["A", "C", "B.", "D", "E", "F"],
    );
    assert.equal(built.clearing, 3); // 60%, 58% and 56.5% clear 54.2% + 1 pt
    const expected = evaluateEntry([0.6, 0.58, 0.565, 0.55, 0.54, 0.53], FLEX6);
    assert.ok(Math.abs(built.result!.ev - expected.ev) < 1e-12);
  });

  it("ranks, checks and prices legs by their counted chance when they have one", () => {
    // B's market chance is higher, but one book prices it: counted, it falls below C.
    const pool = [
      { ...leg("A", 0.6, "G1"), counted: 0.595 },
      { ...leg("B", 0.59, "G2"), counted: 0.571 },
      { ...leg("C", 0.585, "G3"), counted: 0.58 },
    ];
    assert.deepEqual(ranked(pool, OPTS).map((l) => l.player), ["A", "C", "B"]);
    const power3 = findEntry(FALLBACK_PAYOUTS, "power-3")!;
    const built = buildEntry(pool, power3, { ...OPTS, minEdge: 0 });
    const expected = evaluateEntry([0.595, 0.58, 0.571], power3);
    assert.ok(Math.abs(built.result!.ev - expected.ev) < 1e-12);
    assert.equal(built.clearing, built.legs.filter((l) => (l.c.counted ?? l.c.fair) >= power3.breakEven).length);
  });

  it("can't fill an entry with too few lines, and ranks the ones it can by EV", () => {
    assert.equal(buildEntry(lines.slice(0, 3), FLEX6, OPTS).result, null);
    const ranked = bestEntries(lines, FALLBACK_PAYOUTS, OPTS);
    assert.ok(ranked.length > 0);
    for (let i = 1; i < ranked.length; i += 1) assert.ok(ranked[i - 1]!.result!.ev >= ranked[i]!.result!.ev);
  });
});

describe("filling an entry the preferences can't", () => {
  const FLEX5 = findEntry(FALLBACK_PAYOUTS, "flex-5")!;
  const PREFER = { minEdge: 0.01, oneGamePerLeg: true, standardFirst: true };
  const line = (player: string, fair: number, gameKey: string, adjusted: boolean | null, team: string | null = null) => ({
    key: `${player}|over`,
    player,
    gameKey,
    fair,
    adjusted,
    team,
  });
  // Dec 15 2026, 6:17 PM: three lines at the standard payout, in two games, and dozens odds-adjusted.
  const tonight = [
    line("Allen", 0.54, "CLE-SAS", true),
    line("Hutson", 0.533, "DAL-WSH", true),
    line("Strawther", 0.53, "DEN-POR", true),
    line("Postava", 0.525, "DET-LA", true),
    line("Horvat", 0.524, "NYI-UTA", true),
    line("Wembanyama", 0.517, "CLE-SAS", false),
    line("Faber", 0.506, "MIN-TOR", false),
    line("Watson", 0.506, "CLE-SAS", false),
  ];
  const names = (b: { legs: { c: { player: string } }[] }) => b.legs.map((l) => l.c.player);

  it("builds the 5 picks asked for, standard lines first, then odds-adjusted ones from other games", () => {
    const built = buildEntry(tonight, FLEX5, PREFER);
    assert.deepEqual(names(built), ["Wembanyama", "Faber", "Hutson", "Strawther", "Postava"]);
    assert.deepEqual(
      built.legs.map((l) => l.bent),
      [[], [], ["adjusted"], ["adjusted"], ["adjusted"]],
    );
    assert.ok(built.result);
    assert.equal(bentNote(built.legs, PREFER), "Only 2 lines at the standard payout were left in different games, so 3 are odds-adjusted.");
    // Only when asked does it stop at the two that keep to both preferences.
    const strict = buildEntry(tonight, FLEX5, { ...PREFER, strict: true });
    assert.deepEqual(names(strict), ["Wembanyama", "Faber"]);
    assert.equal(strict.result, null);
  });

  it("without a payout preference it's the most likely pick from each game", () => {
    const any = buildEntry(tonight, FLEX5, { ...PREFER, standardFirst: false });
    assert.deepEqual(names(any), ["Allen", "Hutson", "Strawther", "Postava", "Horvat"]);
    assert.equal(bentNote(any.legs, { oneGamePerLeg: true, standardFirst: false }), null);
  });

  it("doubles up in a game only when no game is left, and takes standard lines first there too", () => {
    const late = [
      line("A", 0.56, "G1", true, "DEN"),
      line("B", 0.55, "G1", false, "DEN"),
      line("C", 0.54, "G1", true, "POR"),
      line("D", 0.53, "G1", false, "POR"),
      line("E", 0.52, "G2", true, "LAL"),
    ];
    const built = buildEntry(late, FLEX5, PREFER);
    assert.deepEqual(names(built), ["B", "E", "D", "A", "C"]);
    assert.deepEqual(
      built.legs.map((l) => l.bent),
      [[], ["adjusted"], ["same_game"], ["adjusted", "same_game"], ["adjusted", "same_game"]],
    );
    assert.equal(
      bentNote(built.legs, PREFER),
      "Only 1 line at the standard payout was left in different games, so 3 are odds-adjusted and 3 share a game with another pick.",
    );
  });

  it("keeps to one pick per player and two teams while filling", () => {
    const one = ["A", "B", "C", "D", "E"].map((p, i) => line(p, 0.56 - i / 100, "BUFF-UNT", true, "BUFF"));
    assert.equal(fillLegs(one, PREFER, 5).length, 4); // a fifth would leave the whole entry on one team
    const two = fillLegs([...one, line("F", 0.4, "BUFF-UNT", true, "UNT")], PREFER, 5);
    assert.deepEqual(two.map((x) => x.c.player), ["A", "B", "C", "D", "F"]);
    assert.equal(bentNote(two, PREFER), "No lines at the standard payout were left in different games, so 5 are odds-adjusted and 4 share a game with another pick.");
    assert.equal(fillLegs([...one, line("A.", 0.5, "G9", false, "UNT")], PREFER, 5).filter((x) => x.c.player.startsWith("A")).length, 1);
  });

  it("ranks entries that needed odds-adjusted lines after those that didn't", () => {
    const ranked = bestEntries(tonight, FALLBACK_PAYOUTS, PREFER);
    const took = ranked.map(tookAdjusted);
    assert.equal(took[0], false);
    assert.deepEqual(took, [...took].sort((a, b) => Number(a) - Number(b)));
    // Every size can be built now, not just the 2-pick.
    assert.deepEqual([...new Set(ranked.map((b) => b.entry.picks))].sort(), [2, 3, 4, 5, 6]);
  });
});

describe("the pick for one open spot", () => {
  const kept = [
    { player: "Kept One", gameKey: "g1", team: "NYK" },
    { player: "Kept Two", gameKey: "g1", team: "NYK" },
  ];
  const c = (player: string, fair: number, gameKey: string, team: string, adjusted = false) => ({ key: player, player, gameKey, fair, team, adjusted });
  const opts = { oneGamePerLeg: true, standardFirst: true };

  it("goes by the builder's rules, around the picks that stay", () => {
    const cands = [c("Kept One", 0.7, "g9", "BOS"), c("Same Game", 0.66, "g1", "ORL"), c("Adjusted", 0.64, "g2", "LAL", true), c("Best", 0.6, "g3", "DEN")];
    assert.deepEqual(nextBest(cands, kept, opts), { c: cands[3], bent: [] });
    assert.deepEqual(nextBest(cands.slice(0, 3), kept, opts)?.bent, ["adjusted"], "then the payout gives way");
    assert.deepEqual(nextBest(cands.slice(0, 2), kept, opts)?.bent, ["same_game"], "then the game");
  });

  it("never leaves the whole entry on one team", () => {
    assert.equal(nextBest([c("Teammate", 0.7, "g4", "NYK")], kept, opts), null);
    assert.equal(nextBest([c("Teammate", 0.7, "g4", "NYK"), c("Rival", 0.5, "g5", "BOS")], kept, opts)?.c.player, "Rival");
  });
});

describe("two-team rule", () => {
  it("never fills the last pick from the only team so far", () => {
    const legs = [
      { key: "a", player: "A", gameKey: "g1", fair: 0.62, team: "NYK" },
      { key: "b", player: "B", gameKey: "g1", fair: 0.61, team: "NYK" },
      { key: "c", player: "C", gameKey: "g2", fair: 0.55, team: "BOS" },
    ];
    assert.deepEqual(
      ranked(legs, { minEdge: 0, oneGamePerLeg: false }, 2).map((l) => l.key),
      ["a", "c"],
    );
    // Unknown teams aren't held against an entry.
    assert.deepEqual(
      ranked(legs.map((l) => ({ ...l, team: null })), { minEdge: 0, oneGamePerLeg: false }, 2).map((l) => l.key),
      ["a", "b"],
    );
  });
});
