import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { normalizeCheatRow } from "@/lib/cheat-sheet";
import {
  activeRecord,
  candidatesFromCheatSheet,
  choosePick,
  confidenceOf,
  gameKey,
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
        cand({ player: "Stale", fair: 0.68, pricesAsOf: "2026-12-11T03:00:00Z" }),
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
