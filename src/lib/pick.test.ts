import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { normalizeCheatRow } from "@/lib/cheat-sheet";
import {
  activeRecord,
  alreadyLocked,
  withLocked,
  candidatesFromCheatSheet,
  choosePick,
  confidenceOf,
  findPartner,
  gameKey,
  marketMove,
  marketSummary,
  withClose,
  mergeCandidates,
  propKey,
  recordFrom,
  trackRecord,
  type PickCandidate,
  type PickRecord,
} from "@/lib/pick";
import type { CheatSheet } from "@/lib/types";

const close = (a: number, b: number, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);

const NOW = Date.parse("2026-12-11T04:00:00Z");
const SOON = "2026-12-12T01:00:00Z"; // 21 hours out
const FRESH = "2026-12-11T03:55:00Z"; // 5 minutes old

function cand(over: Partial<PickCandidate> & { player: string }): PickCandidate {
  const c: PickCandidate = {
    key: "",
    propKey: "",
    league: "NBA",
    team: "SAS",
    opponent: "BOS",
    stat: "Points",
    line: 20.5,
    side: "under",
    startsAt: SOON,
    gameKey: "",
    fair: 0.6,
    books: ["fanduel", "novig"],
    pricesAsOf: FRESH,
    source: "cheatsheet",
    rowId: null,
    adjusted: true,
    lastGames: null,
    lastHits: null,
    ...over,
  };
  c.propKey = propKey(c.player, c.stat, c.line);
  c.key = `${c.propKey}|${c.side}`;
  c.gameKey = over.gameKey ?? gameKey(c.team, c.opponent, c.startsAt, c.player);
  return c;
}

const OPTS = { now: NOW, threshold: 0.57735, pairMultiplier: 3 };

describe("pick of the day", () => {
  it("normalizes names so both sources match", () => {
    assert.equal(propKey("Nikola Jokić", "Pts+Rebs", 40.5), propKey("nikola jokic", "pts rebs", 40.5));
    assert.equal(gameKey("SAS", "BOS", SOON, "a"), gameKey("BOS", "SAS", SOON, "b"));
  });

  it("reads cheat-sheet rows and maps more/less to over/under", () => {
    const r = normalizeCheatRow({
      section: "adjusted",
      adjusted_payout: true,
      league: "NBA",
      player: "Dylan Harper",
      team: "SAS",
      opponent: "BOS",
      starts_at: SOON,
      stat: "Pts+Rebs",
      line: 24.5,
      tier: "standard",
      side: "less",
      fair_probability: 0.5985,
      books: "fanduel|novig",
      last_games: 9,
      last_hits: 5,
    });
    assert.ok(r);
    assert.equal(r.side, "under");
    assert.deepEqual(r.books, ["fanduel", "novig"]);
    assert.equal(r.adjustedPayout, true);
    const sheet: CheatSheet = { sport: "nba", generatedAt: FRESH, pricesAsOf: FRESH, fetchedAt: FRESH, rows: [r] };
    assert.equal(candidatesFromCheatSheet(sheet).length, 1);
    assert.equal(normalizeCheatRow({ player: "x", stat: "Points", line: 1, side: "sideways", league: "NBA" }), null);
  });

  it("picks the most likely line that clears the bar, never a one-book or stale one", () => {
    const out = choosePick(
      [
        cand({ player: "One Book", fair: 0.7, books: ["novig"] }),
        cand({ player: "Stale", fair: 0.68, pricesAsOf: "2026-12-11T02:30:00Z" }), // 90 minutes old
        cand({ player: "Started", fair: 0.66, startsAt: "2026-12-11T03:30:00Z" }),
        cand({ player: "Winner", fair: 0.62 }),
        cand({ player: "Runner Up", fair: 0.6 }),
        cand({ player: "Too Low", fair: 0.56 }),
      ],
      OPTS,
    );
    assert.equal(out.pick?.player, "Winner");
    assert.equal(out.eligible, 2);
    assert.equal(out.considered, 5); // the started game is outside the window
    close(out.pick!.cushion, 0.62 - 0.57735);
  });

  it("prefers a standard-payout line to a likelier odds-adjusted one", () => {
    const out = choosePick(
      [
        cand({ player: "Adjusted", fair: 0.66, adjusted: true }),
        cand({ player: "Standard", fair: 0.6, adjusted: false, gameKey: "g2" }),
        cand({ player: "Unknown", fair: 0.59, adjusted: null, gameKey: "g3" }),
      ],
      OPTS,
    );
    assert.equal(out.pick?.player, "Standard");
    // Only adjusted lines clear the bar: then one is picked.
    assert.equal(choosePick([cand({ player: "Adjusted", fair: 0.66 }), cand({ player: "Low", fair: 0.5, adjusted: false })], OPTS).pick?.player, "Adjusted");
  });

  it("pairs with the best pick from a different game and prices the pair", () => {
    const out = choosePick(
      [
        cand({ player: "Winner", fair: 0.62 }),
        cand({ player: "Same Game", fair: 0.61 }),
        cand({ player: "Other Game", fair: 0.59, team: "DEN", opponent: "LAL" }),
      ],
      OPTS,
    );
    assert.equal(out.pair?.partner.player, "Other Game");
    close(out.pair!.bothHit, 0.62 * 0.59);
    close(out.pair!.evAtStandard, 3 * 0.62 * 0.59 - 1);
    close(out.pair!.minPayout, 1 / (0.62 * 0.59));
  });

  it("says no pick, and why, when nothing qualifies", () => {
    const out = choosePick([cand({ player: "Close", fair: 0.562, books: ["novig"] }), cand({ player: "Lower", fair: 0.55 })], OPTS);
    assert.equal(out.pick, null);
    assert.equal(out.nearMiss?.player, "Close");
    assert.equal(out.nearMissReason, "one_book");
    const none = choosePick([cand({ player: "Lower", fair: 0.55 })], OPTS);
    assert.equal(none.nearMissReason, "below_threshold");
    assert.equal(choosePick([], OPTS).nearMiss, null);
  });

  it("accepts the free feed's normal 20–35 minute delay but not hour-old prices", () => {
    const ok = choosePick([cand({ player: "Delayed", fair: 0.6, pricesAsOf: "2026-12-11T03:25:00Z" })], OPTS);
    assert.equal(ok.pick?.player, "Delayed");
    const old = choosePick([cand({ player: "Old", fair: 0.6, pricesAsOf: "2026-12-11T02:55:00Z" })], OPTS);
    assert.equal(old.pick, null);
    assert.equal(old.nearMissReason, "stale_prices");
  });

  it("offers a lean when nothing clears the bar: two books and fresh prices, never a one-book line", () => {
    const out = choosePick(
      [
        cand({ player: "One Book", fair: 0.6, books: ["novig"] }),
        cand({ player: "Safest", fair: 0.565 }),
        cand({ player: "Partner", fair: 0.55, team: "DEN", opponent: "LAL" }),
        cand({ player: "Stale", fair: 0.57, pricesAsOf: "2026-12-11T02:00:00Z" }),
      ],
      OPTS,
    );
    assert.equal(out.pick, null);
    assert.equal(out.lean?.player, "Safest");
    assert.equal(out.leanPair?.partner.player, "Partner");
    assert.equal(out.nearMiss?.player, "One Book");
    assert.deepEqual(
      [out.misses.one_book, out.misses.stale_prices, out.misses.below_threshold],
      [1, 1, 2],
    );
    const rec = recordFrom(out, OPTS.threshold, new Date(NOW).toISOString())!;
    assert.equal(rec.kind, "lean");
    assert.equal(rec.partner?.player, "Partner");
    assert.match(rec.id, /\|lean\|/);
    // A qualifying pick leaves no lean.
    assert.equal(choosePick([cand({ player: "Winner", fair: 0.62 })], OPTS).lean, null);
  });

  it("merges sources: newer prices win, the board row id and payout flag are kept", () => {
    const board = cand({ player: "A", fair: 0.58, source: "board", rowId: "pp_1", adjusted: null, pricesAsOf: "2026-12-11T03:20:00Z" });
    const sheet = cand({ player: "A", fair: 0.6, source: "cheatsheet", adjusted: true, lastGames: 9, lastHits: 6 });
    const [m] = mergeCandidates([[board], [sheet]]);
    assert.equal(m!.fair, 0.6);
    assert.equal(m!.rowId, "pp_1");
    assert.equal(m!.adjusted, true);
    assert.equal(m!.lastHits, 6);
  });

  it("rates confidence from books agreeing, cushion and price age", () => {
    assert.equal(confidenceOf(3, 0.04, 300), "high");
    assert.equal(confidenceOf(2, 0.04, 300), "medium");
    assert.equal(confidenceOf(2, 0.01, 300), "low");
  });

  it("locks one pick per game day and scores the record honestly", () => {
    const out = choosePick([cand({ player: "Winner", fair: 0.62 })], OPTS);
    const rec = recordFrom(out, OPTS.threshold, new Date(NOW).toISOString())!;
    assert.equal(rec.day, "2026-12-11"); // 7 PM Central on Dec 11
    assert.equal(activeRecord([rec], NOW)?.id, rec.id);
    assert.equal(activeRecord([rec], Date.parse(SOON) + 7 * 3600_000), null);
    assert.equal(rec.kind, "pick");

    // One pick and one lean per game day; old records without a kind count as picks.
    const lean: PickRecord = { ...rec, id: "lean", kind: "lean" };
    const legacy: PickRecord = { ...rec, id: "legacy", kind: undefined };
    assert.equal(alreadyLocked([legacy], rec), true);
    assert.equal(alreadyLocked([legacy], lean), false);
    assert.equal(alreadyLocked([lean], { ...lean, id: "lean2", key: "other" }), true);

    // A pick replaces the day's open lean on a game still to start, and nothing else.
    const openLean: PickRecord = { ...rec, id: "ol", kind: "lean", lockedAt: "2026-12-11T03:00:00Z" };
    assert.deepEqual(withLocked([openLean], rec).map((r) => r.id), [rec.id]);
    const gradedLean: PickRecord = { ...openLean, id: "gl", result: "hit" };
    assert.deepEqual(withLocked([gradedLean], rec).map((r) => r.id), [rec.id, "gl"]);
    const startedLean: PickRecord = { ...openLean, id: "sl", startsAt: "2026-12-11T03:30:00Z" };
    assert.deepEqual(withLocked([startedLean], rec).map((r) => r.id), [rec.id, "sl"]);
    assert.deepEqual(withLocked([legacy], rec).map((r) => r.id), ["legacy"]);

    // Picks show before leans; an upcoming game before one under way.
    const tomorrowPick: PickRecord = { ...rec, id: "tmrw", day: "2026-12-12", startsAt: "2026-12-13T01:00:00Z" };
    assert.equal(activeRecord([lean, legacy], NOW)?.id, "legacy");
    assert.equal(activeRecord([tomorrowPick, legacy], NOW)?.id, "legacy");
    assert.equal(activeRecord([tomorrowPick, legacy], Date.parse(SOON) + 3600_000)?.id, "tmrw");

    const graded: PickRecord[] = [
      { ...rec, id: "1", result: "hit", fair: 0.6 },
      { ...rec, id: "2", result: "miss", fair: 0.6 },
      { ...rec, id: "3", result: "void", fair: 0.6 },
      { ...rec, id: "4", result: "open", fair: 0.6 },
    ];
    const t = trackRecord(graded);
    assert.equal(t.graded, 2);
    assert.equal(t.hits, 1);
    assert.equal(t.voids, 1);
    assert.equal(t.open, 1);
    close(t.expectedHits, 1.2);
  });
});

describe("partners, the day's market and beating the close", () => {
  const rec = (over: Partial<PickRecord> = {}): PickRecord => ({
    league: "NBA",
    player: "A",
    team: "SAS",
    opponent: "BOS",
    stat: "Points",
    line: 20.5,
    side: "under",
    startsAt: SOON,
    fair: 0.6,
    books: ["fanduel", "novig"],
    adjusted: false,
    rowId: null,
    id: "2026-12-11|a",
    day: "2026-12-11",
    lockedAt: "2026-12-11T03:00:00Z",
    key: "a",
    confidence: "medium",
    threshold: 0.57735,
    partner: null,
    result: "open",
    ...over,
  });

  it("finds a partner from another game: one that clears, else the closest, flagged", () => {
    const sameGame = cand({ player: "B", fair: 0.7 });
    const weak = cand({ player: "C", team: "LAL", opponent: "DEN", fair: 0.55 });
    const strong = cand({ player: "D", team: "MIA", opponent: "NYK", fair: 0.59 });
    const found = findPartner(rec(), [sameGame, weak, strong], OPTS);
    assert.equal(found?.partner.player, "D");
    assert.equal(found?.clears, true);
    const closest = findPartner(rec(), [sameGame, weak], OPTS);
    assert.equal(closest?.partner.player, "C", "the same game is never a partner");
    assert.equal(closest?.clears, false);
    assert.equal(findPartner(rec(), [cand({ player: "E", team: "LAL", opponent: "DEN", books: ["novig"] })], OPTS), null, "one book isn't enough");
  });

  it("sums up how much of the board is odds-adjusted", () => {
    const m = marketSummary(
      [
        cand({ player: "A", fair: 0.62, adjusted: true }),
        cand({ player: "B", fair: 0.5, adjusted: false }),
        cand({ player: "C", fair: 0.7, books: ["novig"] }),
      ],
      OPTS,
    );
    assert.deepEqual(m, { trusted: 2, adjusted: 1, bestStandard: 0.5, bestAdjusted: 0.62 });
  });

  it("keeps the newest pre-game price as the close, and stops at the start", () => {
    const r = rec();
    const a = withClose(r, 0.62, "2026-12-11T05:00:00Z", Date.parse("2026-12-11T05:05:00Z"));
    assert.equal(a?.closeFair, 0.62);
    assert.equal(withClose(a!, 0.62, "2026-12-11T05:00:00Z", NOW), null, "the same price time again changes nothing");
    assert.equal(withClose(a!, 0.62, "2026-12-11T05:10:00Z", NOW), null, "an unchanged price is noted only every 30 minutes");
    assert.equal(withClose(a!, 0.63, "2026-12-11T05:10:00Z", NOW)?.closeFair, 0.63);
    assert.equal(withClose(a!, 0.7, "2026-12-12T01:30:00Z", Date.parse("2026-12-12T01:31:00Z")), null, "after the start it's not a pre-game price");
    assert.equal(withClose({ ...a!, result: "hit" }, 0.7, "2026-12-11T06:00:00Z", NOW), null);
  });

  it("measures how often the market moved toward the pick", () => {
    const after = Date.parse(SOON) + 1;
    const m = marketMove(
      [
        { fair: 0.6, closeFair: 0.63, startsAt: SOON },
        { fair: 0.6, closeFair: 0.58, startsAt: SOON },
        { fair: 0.6, closeFair: 0.602, startsAt: SOON },
        { fair: 0.6, startsAt: SOON },
        { fair: 0.6, closeFair: 0.7, startsAt: "2026-12-20T00:00:00Z" },
      ],
      after,
    );
    assert.equal(m.n, 3, "only started games with a close count");
    assert.equal(m.toward, 1);
    assert.equal(m.against, 1);
    close(m.avg, (0.03 - 0.02 + 0.002) / 3);
  });
});
