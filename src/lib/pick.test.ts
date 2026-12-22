import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { normalizeCheatRow } from "@/lib/cheat-sheet";
import {
  activeRecord,
  alreadyLocked,
  lockWait,
  withLocked,
  candidatesFromCheatSheet,
  choosePick,
  confidenceOf,
  countedOf,
  findPartner,
  gameKey,
  likelierSides,
  marketMove,
  marketSummary,
  matchup,
  withClose,
  mergeCandidates,
  otherSide,
  propKey,
  recordFrom,
  trackRecord,
  usableCandidates,
  type PickCandidate,
  type PickRecord,
} from "@/lib/pick";
import type { InjuryLevel, InjuryNote } from "@/lib/context";
import type { CheatRow, CheatSheet } from "@/lib/types";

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
    books: ["fanduel", "novig", "draftkings", "caesars"],
    pricesAsOf: FRESH,
    source: "cheatsheet",
    rowId: null,
    adjusted: true,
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
    // A player whose team nobody names, in a game whose teams are known, or aren't.
    assert.equal(gameKey(null, null, SOON, "c", { id: "g1", teams: ["BOS", "SAS"] }), gameKey("BOS", "SAS", SOON, "b"));
    assert.equal(gameKey(null, null, SOON, "c", { id: "g1", teams: null }), gameKey(null, null, SOON, "d", { id: "g1", teams: null }));
    assert.notEqual(gameKey(null, null, SOON, "c"), gameKey(null, null, SOON, "d"));
    assert.equal(matchup({ team: null, opponent: null, game: { id: "g1", teams: ["BOS", "SAS"] } }), "BOS vs SAS");
    assert.equal(matchup({ team: "BOS", opponent: null }), "BOS vs ?");
  });

  it("doesn't take an untraded exchange's 50/50 for a price", () => {
    const row = (fair: number, books: string) =>
      normalizeCheatRow({ player: "Daniss Jenkins", stat: "Steals", line: 2.5, side: "more", league: "NBA", tier: "demon", fair_probability: fair, books })!;
    assert.deepEqual([row(0.5, "novig").fair, row(0.5, "novig").unused], [null, "thin"]);
    assert.equal(row(0.5, "novig|kalshi").fair, null);
    assert.deepEqual([row(0.501, "novig").fair, row(0.501, "novig").unused], [0.501, undefined]);
    assert.equal(row(0.5, "novig|fanduel").fair, 0.5);
    assert.equal(row(0.5, "").fair, 0.5);
  });

  it("doesn't use a chance that leans on Polymarket, where almost nobody trades player props", () => {
    const row = (tier: string, fair: number | null, books: string) =>
      normalizeCheatRow({ player: "Paul George", stat: "Steals", line: 0.5, side: "more", league: "NBA", tier, fair_probability: fair, books })!;
    // Both of these came up at about 45 in 100, at 0.5 steals and at 2.5.
    assert.deepEqual([row("goblin", 0.452, "polymarket").fair, row("goblin", 0.452, "polymarket").unused], [null, "thin"]);
    assert.equal(row("demon", 0.449, "polymarket").fair, null);
    // The sheet averages its sources, so Polymarket drags down a price other books have too.
    assert.deepEqual([row("goblin", 0.671, "fanduel|novig|polymarket").fair, row("goblin", 0.671, "fanduel|novig|polymarket").books.length], [null, 3]);
    assert.equal(row("goblin", 0.838, "fanduel|novig").fair, 0.838);
    // A standard line counts for a quarter of its lean, so it takes nothing else behind it.
    assert.equal(row("standard", 0.55, "polymarket").fair, null);
    assert.equal(row("standard", 0.55, "novig|polymarket").fair, 0.55);
    // Nothing given isn't the same as something not used.
    assert.deepEqual([row("goblin", null, "polymarket").fair, row("goblin", null, "polymarket").unused], [null, undefined]);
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
        cand({ player: "Stale", fair: 0.68, pricesAsOf: "2026-12-10T23:30:00Z" }), // 4.5 hours old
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

  it("never picks a player the injury report says may sit, or a goalie who isn't starting", () => {
    const listed = (level: InjuryLevel): InjuryNote => ({ player: "x", team: "SAS", position: null, level, status: level, part: null, note: null, updated: null, returnDate: null });
    const cands = [
      cand({ player: "Questionable", fair: 0.66, injury: listed("questionable") }),
      cand({ player: "Backup", fair: 0.65, stat: "Goalie Saves", goalie: { starter: "Someone Else", starts: false, confirmed: false } }),
      cand({ player: "Probable", fair: 0.62, injury: listed("probable") }),
      cand({ player: "Starter", fair: 0.6, stat: "Goalie Saves", goalie: { starter: "Starter", starts: true, confirmed: true } }),
    ];
    const out = choosePick(cands, OPTS);
    assert.equal(out.pick?.player, "Probable");
    assert.equal(out.misses.may_not_play, 2);
    assert.deepEqual(usableCandidates(cands, OPTS).map((c) => c.player), ["Probable", "Starter"]);
    assert.equal(usableCandidates(cands, { ...OPTS, anyHealth: true }).length, 4, "to see who was passed over");
    const none = choosePick(cands.slice(0, 1), OPTS);
    assert.deepEqual([none.pick, none.lean, none.nearMissReason], [null, null, "may_not_play"]);
  });

  it("reads a line's other side off the one the sheet lists", () => {
    const o = otherSide(cand({ player: "A", side: "under", fair: 0.58, counted: 0.55, recent: { values: [25, 12], latest: SOON, gap: null } }));
    assert.equal(o.side, "over");
    assert.ok(o.key.endsWith("|over"));
    close(o.fair, 0.42);
    close(o.counted!, 0.45);
    // What the player did is the same whichever side is picked.
    assert.deepEqual(o.recent!.values, [25, 12]);
  });

  it("goes by the likelier side of a line, whichever one the sheet lists", () => {
    const usable = usableCandidates([cand({ player: "Ann", side: "over", fair: 0.4, counted: 0.41 }), cand({ player: "Bea", fair: 0.53, gameKey: "g2" })], OPTS);
    assert.deepEqual(usable.map((c) => [c.player, c.side, Number(countedOf(c).toFixed(2))]), [["Ann", "under", 0.59], ["Bea", "under", 0.53]]);
    assert.equal(choosePick([cand({ player: "Ann", side: "over", fair: 0.4, counted: 0.41 })], OPTS).pick?.side, "under");
    // A line listed with both sides keeps them as they are.
    const both = [cand({ player: "Cat", side: "over", fair: 0.45 }), cand({ player: "Cat", side: "under", fair: 0.55 })];
    assert.deepEqual(likelierSides(both), both);
  });

  it("never offers the side of a line PrizePicks doesn't", () => {
    const seen = "2026-12-11T03:00:00Z";
    const more = cand({ player: "Ann", side: "over", fair: 0.42, counted: 0.43, source: "board", rowId: "pp_1", lineAsOf: seen, oneWay: true });
    assert.deepEqual(likelierSides([more]), [more]);
    assert.equal(choosePick([more], OPTS).pick, null);
    // The free sheet lists the likelier side whether or not it's offered: the board knows, however much older it is.
    const sheet = cand({ player: "Ann", side: "under", counted: 0.58, lineAsOf: FRESH });
    for (const lists of [[[more], [sheet]], [[sheet], [more]]]) assert.deepEqual(mergeCandidates(lists).map((c) => c.side), ["over"]);
    const both = (["over", "under"] as const).map((side) => cand({ player: "Ann", side, fair: 0.5, source: "board", lineAsOf: FRESH, oneWay: false }));
    assert.equal(mergeCandidates([[more], both]).length, 2, "offered both ways since");
    assert.equal(mergeCandidates([both, [{ ...more, lineAsOf: "2026-12-11T03:58:00Z" }]]).length, 1, "and back to one");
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

  it("judges lines by their counted chance: market, less price noise", () => {
    // Market 60.2% from two books loses to 60.0% from five that agree once the noise is counted.
    const out = choosePick(
      [
        cand({ player: "Two Books", fair: 0.602, counted: 0.5916 }),
        cand({ player: "Five Books", fair: 0.6, counted: 0.5934, books: ["fanduel", "novig", "draftkings", "pinnacle", "caesars"] }),
      ],
      OPTS,
    );
    assert.equal(out.pick?.player, "Five Books");
    close(out.pick!.cushion, 0.5934 - OPTS.threshold);
    // Over the bar on the market's number, under it once counted: a miss, not a pick.
    const short = choosePick([cand({ player: "Thin", fair: 0.585, counted: 0.574 })], OPTS);
    assert.equal(short.pick, null);
    assert.equal(short.nearMissReason, "below_threshold");
    assert.equal(short.lean?.player, "Thin");
    // The pair is priced with counted chances too, and the record keeps both numbers.
    const pair = choosePick(
      [cand({ player: "A", fair: 0.62, counted: 0.61 }), cand({ player: "B", fair: 0.6, counted: 0.59, team: "DEN", opponent: "LAL" })],
      OPTS,
    );
    close(pair.pair!.bothHit, 0.61 * 0.59);
    const rec = recordFrom(pair, OPTS.threshold, new Date(NOW).toISOString())!;
    assert.equal(rec.fair, 0.62);
    assert.equal(rec.counted, 0.61);
    assert.equal(rec.partner?.counted, 0.59);
  });

  it("takes cheat-sheet lines as the server priced them, and counts little of one only the sheet prices", () => {
    const row = (books: string[], over: Partial<CheatRow> = {}): CheatRow => ({
      section: "priced" as const,
      adjustedPayout: false,
      league: "NBA",
      player: `P${books.length}`,
      team: "SAS",
      opponent: "BOS",
      startsAt: SOON,
      stat: "Points",
      line: 20.5,
      tier: "standard" as const,
      side: "over" as const,
      fair: 0.6,
      books,
      ...over,
    });
    const opened = { from: 20.5, to: 22.5, over: 0.5, now: 0.6 };
    const sheet: CheatSheet = {
      sport: "nba",
      generatedAt: FRESH,
      pricesAsOf: FRESH,
      fetchedAt: FRESH,
      rows: [
        row(["fanduel", "novig"]),
        row(["fanduel", "draftkings", "pinnacle"], {
          basis: "books",
          counted: 0.594,
          se: 0.05,
          pricesAsOf: "2026-12-11T03:30:00Z",
          extra: { fair: 0.6, books: ["fanduel", "draftkings", "pinnacle", "caesars"], asOf: "2026-12-11T03:30:00Z", number: 22.5, moved: true, opened },
        }),
      ],
    };
    const [alone, priced] = candidatesFromCheatSheet(sheet);
    assert.equal(alone!.basis, "sheet");
    assert.ok(countedOf(alone!) > 0.52 && countedOf(alone!) < 0.53);
    assert.deepEqual(
      [priced!.basis, priced!.counted, priced!.se, priced!.number, priced!.moved, priced!.pricesAsOf, priced!.lineAsOf],
      ["books", 0.594, 0.05, 22.5, true, "2026-12-11T03:30:00Z", FRESH],
    );
    assert.deepEqual(priced!.opened, opened);
    // Candidates without one (older code paths) count the market's chance.
    assert.equal(countedOf({ fair: 0.6 }), 0.6);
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

  it("holds a price longer the further off the game is", () => {
    const at = (pricesAsOf: string, startsAt = SOON) => choosePick([cand({ player: "P", fair: 0.6, pricesAsOf, startsAt })], OPTS);
    // 21 hours out: good for three hours.
    assert.equal(at("2026-12-11T01:30:00Z").pick?.player, "P");
    assert.equal(at("2026-12-11T00:50:00Z").nearMissReason, "stale_prices");
    // 45 minutes out: good for 30 minutes.
    assert.equal(at("2026-12-11T03:35:00Z", "2026-12-11T04:45:00Z").pick?.player, "P");
    assert.equal(at("2026-12-11T03:25:00Z", "2026-12-11T04:45:00Z").nearMissReason, "stale_prices");
  });

  it("won't pick off a PrizePicks number it hasn't seen lately when the books hang another", () => {
    const at = (over: Partial<PickCandidate>) => choosePick([cand({ player: "P", fair: 0.62, ...over })], OPTS);
    const old = "2026-12-10T22:00:00Z"; // six hours ago
    assert.equal(at({ number: 18.5, lineAsOf: old }).nearMissReason, "old_line");
    assert.equal(at({ number: 18.5, lineAsOf: null }).nearMissReason, "old_line");
    assert.equal(at({ number: 18.5, lineAsOf: FRESH }).pick?.player, "P");
    // Not even at the books' own number: a pick that looks this good is the one PrizePicks moves.
    assert.equal(at({ number: 20.5, lineAsOf: old }).nearMissReason, "old_line");
    assert.equal(at({ fair: 0.56, number: 20.5, lineAsOf: old, was: 0.56 }).nearMissReason, "old_line");
    // A coin flip has nothing to lose: it's just short of the bar.
    assert.equal(at({ fair: 0.52, number: 20.5, lineAsOf: old }).nearMissReason, "below_threshold");
    // Only a source that never says when leaves nothing to go by.
    assert.equal(at({ number: 20.5 }).pick?.player, "P");
  });

  it("counts a pick that turned good since its number was read only once the number's been seen again", () => {
    const at = (minutes: number, was?: number | null, fair = 0.6) =>
      choosePick([cand({ player: "P", fair, lineAsOf: new Date(NOW - minutes * 60_000).toISOString(), was })], OPTS);
    // Good already when PrizePicks was read: left behind, not moved since.
    assert.equal(at(45, 0.58).pick?.player, "P");
    assert.equal(at(45, 0.6).pick?.player, "P");
    // A coin flip then.
    assert.equal(at(45, 0.5).nearMissReason, "old_line");
    assert.equal(at(5, 0.5).nearMissReason, "old_line");
    // Barely moved: the same pick to PrizePicks.
    assert.equal(at(45, 0.535, 0.549).nearMissReason, "below_threshold");
    assert.equal(choosePick([cand({ player: "P", fair: 0.556, lineAsOf: new Date(NOW - 45 * 60_000).toISOString(), was: 0.545 })], { ...OPTS, threshold: 0.55 }).pick?.player, "P");
    // No telling what it was worth then: half an hour, the free list's own pace.
    assert.equal(at(25, null).pick?.player, "P");
    assert.equal(at(35, null).nearMissReason, "old_line");
    assert.equal(at(35).nearMissReason, "old_line");
    // Its other side reads the same way round.
    const less = cand({ player: "P", side: "over", fair: 0.4, was: 0.42, lineAsOf: new Date(NOW - 45 * 60_000).toISOString() });
    assert.equal(otherSide(less).was, 1 - 0.42);
    assert.equal(choosePick([less], OPTS).pick?.side, "under");
  });

  it("won't call a pick good by prices from before PrizePicks put its number up", () => {
    // Half of a 62's lean counts (see EARLY_KEEPS), and it still isn't a pick, a lean or part of an entry.
    const early = cand({ player: "Ingram", side: "over", fair: 0.62, counted: 0.561, early: true, since: "2026-12-11T03:57:00Z" });
    const out = choosePick([early], { ...OPTS, threshold: 0.55 });
    assert.deepEqual([out.pick, out.lean, out.nearMissReason, out.misses.moved_since], [null, null, "moved_since", 1]);
    assert.deepEqual(usableCandidates([early], OPTS), []);
    assert.deepEqual([otherSide(early).early, otherSide(early).since], [true, early.since]);
    // One that wouldn't be good on them anyway is just short.
    assert.equal(choosePick([{ ...early, fair: 0.52, counted: 0.51 }], OPTS).nearMissReason, "below_threshold");
    assert.equal(choosePick([{ ...early, early: undefined }], { ...OPTS, threshold: 0.55 }).pick?.player, "Ingram");
  });

  it("offers a lean when nothing clears the bar: two books and fresh prices, never a one-book line", () => {
    const out = choosePick(
      [
        cand({ player: "One Book", fair: 0.6, books: ["novig"] }),
        cand({ player: "Safest", fair: 0.565 }),
        cand({ player: "Partner", fair: 0.55, team: "DEN", opponent: "LAL" }),
        cand({ player: "Stale", fair: 0.57, pricesAsOf: "2026-12-10T22:00:00Z" }),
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
    const sheet = cand({ player: "A", fair: 0.6, source: "cheatsheet", adjusted: true });
    const [m] = mergeCandidates([[board], [sheet]]);
    assert.equal(m!.fair, 0.6);
    assert.equal(m!.rowId, "pp_1");
    assert.equal(m!.adjusted, true);
  });

  it("takes sportsbook prices over the cheat sheet's alone, however new those are", () => {
    const books = cand({ player: "A", fair: 0.54, basis: "books", source: "board", rowId: "pp_1", pricesAsOf: "2026-12-11T03:00:00Z", lineAsOf: "2026-12-11T01:00:00Z" });
    const sheet = cand({ player: "A", fair: 0.66, basis: "sheet", lineAsOf: FRESH });
    for (const lists of [[[books], [sheet]], [[sheet], [books]]]) {
      const [m] = mergeCandidates(lists);
      assert.equal(m!.fair, 0.54);
      assert.equal(m!.rowId, "pp_1");
      // The sheet still confirms PrizePicks has this number.
      assert.equal(m!.lineAsOf, FRESH);
    }
  });

  it("takes the copy that knows its number was up before the prices, and the earliest it's known from", () => {
    const books = { basis: "books" as const, fair: 0.58 };
    const listed = cand({ player: "A", ...books, counted: 0.575, since: "2026-12-11T01:00:00Z", pricesAsOf: "2026-12-11T03:00:00Z" });
    const bought = cand({ player: "A", ...books, counted: 0.54, early: true, since: "2026-12-11T03:30:00Z", source: "board", rowId: "pp_1", pricesAsOf: FRESH });
    for (const lists of [[[listed], [bought]], [[bought], [listed]]]) {
      const [m] = mergeCandidates(lists);
      assert.deepEqual([m!.early, m!.counted, m!.since, m!.rowId], [undefined, 0.575, "2026-12-11T01:00:00Z", "pp_1"]);
    }
    // One that can't say since when tells nothing.
    const [m] = mergeCandidates([[{ ...listed, since: undefined }], [bought]]);
    assert.equal(m!.early, true);
  });

  it("takes the free list seeing a number as seen, for both sides, whatever it was worth before", () => {
    const read = "2026-12-11T03:00:00Z"; // an hour ago
    const sides = (was: number) => [
      cand({ player: "A", side: "over", fair: 0.42, was: 1 - was, source: "board", rowId: "pp_1", lineAsOf: read }),
      cand({ player: "A", side: "under", fair: 0.58, was, source: "board", rowId: "pp_1", lineAsOf: read }),
    ];
    const sheet = cand({ player: "A", side: "over", fair: 0.45, basis: "sheet", lineAsOf: FRESH });
    const merged = mergeCandidates([sides(0.5), [sheet]]);
    assert.deepEqual(merged.map((c) => [c.side, c.lineAsOf, c.was, c.rowId]), [["over", FRESH, null, "pp_1"], ["under", FRESH, null, "pp_1"]]);
    assert.equal(choosePick(merged, OPTS).pick?.side, "under");
    assert.equal(choosePick(mergeCandidates([sides(0.5)]), OPTS).nearMissReason, "old_line");
    // Good then is still worth knowing once the list stops showing it.
    assert.deepEqual(mergeCandidates([sides(0.57), [sheet]]).map((c) => c.was), [1 - 0.57, 0.57]);
    // The list's own word on what it was worth when it saw the number comes first.
    const turned = mergeCandidates([sides(0.57), [{ ...sheet, was: 0.49 }]]);
    assert.deepEqual(turned.map((c) => c.was), [0.49, 0.51]);
    assert.equal(choosePick(turned, OPTS).nearMissReason, "old_line");
  });

  it("drops the number PrizePicks has moved off", () => {
    const before = cand({ player: "A", line: 20.5, side: "over", fair: 0.64, source: "board", lineAsOf: "2026-12-10T20:00:00Z" });
    const now = cand({ player: "A", line: 22.5, side: "over", fair: 0.51, lineAsOf: FRESH });
    const other = cand({ player: "B", line: 20.5, side: "over", lineAsOf: "2026-12-10T20:00:00Z" });
    assert.deepEqual(mergeCandidates([[before, other], [now]]).map((c) => [c.player, c.line]), [["B", 20.5], ["A", 22.5]]);
  });

  it("rates confidence from books agreeing, cushion and price age", () => {
    assert.equal(confidenceOf(5, 0.04, 0.2), "high");
    assert.equal(confidenceOf(5, 0.04, 0.8), "medium");
    assert.equal(confidenceOf(5, 0.04, null), "medium");
    assert.equal(confidenceOf(4, 0.04, 0.2), "medium");
    assert.equal(confidenceOf(4, 0.01, 0.2), "low");
    assert.equal(confidenceOf(3, 0.04, 0.2), "low");
    // However many books the sheet lists, a chance only it gives is low.
    const alone = choosePick([cand({ player: "A", fair: 0.64, basis: "sheet", books: ["fanduel", "novig", "draftkings", "caesars"] })], OPTS);
    assert.equal(alone.pick?.confidence, "low");
  });

  it("waits for the sportsbooks before locking, and never locks a sheet-only lean while they're set up", () => {
    const ready = { loaded: true, booksOn: true, booksReading: false };
    assert.equal(lockWait({ kind: "pick", basis: "books" }, ready), null);
    assert.equal(lockWait({ kind: "pick", basis: "books" }, { ...ready, loaded: false }), null);
    assert.equal(lockWait({ kind: "pick", basis: "books" }, { ...ready, booksReading: true }), "books_reading");
    assert.equal(lockWait({ kind: "pick", basis: "books" }, { ...ready, injuriesReading: true }), "injuries_reading");
    assert.equal(lockWait({ kind: "lean", basis: "books" }, ready), null);
    assert.equal(lockWait({ kind: "lean", basis: "books" }, { ...ready, loaded: false }), "loading");
    assert.equal(lockWait({ kind: "lean", basis: "sheet" }, ready), "sheet_only");
    // Without sportsbook keys the sheet is the only source there is.
    assert.equal(lockWait({ kind: "lean", basis: "sheet" }, { ...ready, booksOn: false }), null);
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

    // A lean only the cheat sheet priced gives way to one the sportsbooks price, until its game starts; never the other way.
    const sheetLean: PickRecord = { ...openLean, id: "sheet", basis: "sheet" };
    const booksLean: PickRecord = { ...rec, id: "books", kind: "lean", basis: "books" };
    assert.deepEqual(withLocked([sheetLean], booksLean).map((r) => r.id), ["books"]);
    assert.deepEqual(withLocked([booksLean], { ...sheetLean, lockedAt: rec.lockedAt }).map((r) => r.id), ["books"]);
    assert.deepEqual(withLocked([{ ...startedLean, basis: "sheet" }], booksLean).map((r) => r.id), ["sl"]);
    assert.deepEqual(withLocked([openLean], booksLean).map((r) => r.id), ["ol"], "a lean saved before the desk noted who priced it stays");

    // Picks show before leans; an upcoming game before one under way.
    const tomorrowPick: PickRecord = { ...rec, id: "tmrw", day: "2026-12-12", startsAt: "2026-12-13T01:00:00Z" };
    assert.equal(activeRecord([lean, legacy], NOW)?.id, "legacy");
    assert.equal(activeRecord([tomorrowPick, legacy], NOW)?.id, "legacy");
    assert.equal(activeRecord([tomorrowPick, legacy], Date.parse(SOON) + 3600_000)?.id, "tmrw");

    const graded: PickRecord[] = [
      { ...rec, id: "1", result: "hit", fair: 0.62, counted: 0.6 },
      { ...rec, id: "2", result: "miss", fair: 0.6, counted: undefined },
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
    books: ["fanduel", "novig", "draftkings", "caesars"],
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
