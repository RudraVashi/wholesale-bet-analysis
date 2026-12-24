import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ExtraFeed, ExtraProp } from "@/lib/extra-books";
import { BUSY_DAY, gamesIn, gamesToFind, gamesToRead, HORIZON_MS, leftToday, nextGameRead, wholeLeague, withGames, type GameClock, type MonthLeft } from "@/lib/game-reads";
import { BOARD_LEAD_MS } from "@/lib/full-board";
import { usableFor } from "@/lib/pricing/fresh";

const NOW = Date.parse("2026-12-14T22:00:00.000Z"); // 5 PM Eastern
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const at = (m: number) => NOW + m * MIN;
const iso = (m: number) => new Date(at(m)).toISOString();

/** A game starting `starts` minutes from now, read `read` minutes ago. */
const game = (id: string, starts: number, read: number, league = "NBA"): GameClock => ({ id, league, start: at(starts), read: at(-read) });
/** Ten days to go: a tenth of what's left a day. */
const month = (remaining: number | null, spentToday = 0): MonthLeft => ({ now: NOW, remaining, spentToday, resetsAt: NOW + 10 * DAY });
const ids = (games: { id: string }[]) => games.map((g) => g.id).join(" ");
const PLENTY = month(1000);

describe("what a day may take", () => {
  it("is its share of what's left of the month, and half as much again", () => {
    assert.equal(leftToday(month(1000)), 100 * BUSY_DAY);
    // What today took already comes off its share, not the month's twice.
    assert.equal(leftToday(month(900, 100)), 50);
    assert.equal(leftToday(month(850, 150)), 0);
    assert.ok(leftToday(month(800, 200)) < 0);
  });

  it("never goes past the month, and an unknown count doesn't block", () => {
    assert.equal(leftToday({ ...month(12), resetsAt: NOW + HOUR }), 12);
    assert.equal(leftToday(month(null)), Infinity);
  });
});

describe("which games to read again", () => {
  it("takes the ones PrizePicks' board was just read for first", () => {
    // The board was read 2 minutes ago. The prices of the first two still count, but are older than it.
    const games = [game("late", 300, 200), game("b", 45, 25), game("a", 40, 25)];
    assert.equal(ids(gamesToRead(games, at(-2), PLENTY)), "a b late");
    // Read since, or so shortly before that nothing has moved: nothing to do.
    assert.equal(ids(gamesToRead([game("a", 40, 1), game("b", 45, 11)], at(-2), PLENTY)), "");
    // A board read a while ago is no reason to read them again: the number may be gone.
    assert.equal(ids(gamesToRead([game("a", 40, 25)], at(-20), PLENTY)), "");
    // Nor is one read long before the game.
    assert.equal(ids(gamesToRead([game("a", 120, 25)], at(-2), PLENTY)), "");
  });

  it("then the ones whose prices have run out, the soonest first", () => {
    const games = [game("c", 400, 190), game("a", 50, 31), game("fresh", 90, 20), game("b", 200, 120)];
    assert.equal(ids(gamesToRead(games, null, PLENTY)), "a b c");
    for (const g of gamesToRead(games, null, PLENTY)) assert.ok(NOW - g.read > usableFor(g.read, g.start));
  });

  it("leaves a game alone once it's too late to play", () => {
    assert.equal(ids(gamesToRead([game("a", 7, 60), game("b", -5, 60), game("c", 9, 60)], null, PLENTY)), "c");
  });

  it("keeps one read back for every game still waiting for its board today", () => {
    // Room for 3 today. Two games tonight haven't had their board, so one of the three may be read now.
    const games = [game("a", 50, 40), game("b", 55, 40), game("late1", 240, 10), game("late2", 270, 10)];
    const three = { ...month(3), resetsAt: NOW + HOUR };
    assert.equal(leftToday(three), 3);
    assert.equal(ids(gamesToRead(games, at(-20), three)), "a");
    // With the board just read the same holds: the late games will need theirs.
    assert.equal(ids(gamesToRead(games, at(-1), three)), "a");
    // Tomorrow's games have tomorrow's share.
    const tomorrow = [game("a", 50, 40), game("b", 55, 40), game("x", 20 * 60, 10), game("y", 21 * 60, 10)];
    assert.equal(ids(gamesToRead(tomorrow, at(-20), three)), "a b");
  });

  it("stops when today's share is spent", () => {
    const games = [game("a", 50, 40)];
    assert.equal(ids(gamesToRead(games, at(-1), month(850, 150))), "");
    assert.equal(ids(gamesToRead(games, at(-1), month(null, 9999))), "a");
  });
});

describe("when a game is next read", () => {
  it("is when the first prices run out", () => {
    const [a, b] = [game("a", 300, 10), game("b", 400, 10)];
    assert.equal(nextGameRead([b, a], null, PLENTY), a.read + usableFor(a.read, a.start));
    // Already run out: now. Too late to play, or no games: never.
    assert.equal(nextGameRead([game("a", 50, 40)], null, PLENTY), NOW);
    assert.equal(nextGameRead([game("a", 5, 40)], null, PLENTY), null);
    assert.equal(nextGameRead([], null, PLENTY), null);
  });

  it("is the next board when only the reads kept back are left", () => {
    const two = { ...month(2), resetsAt: NOW + HOUR };
    assert.equal(nextGameRead([game("a", 200, 90), game("b", 260, 90)], null, two), at(200) - BOARD_LEAD_MS);
    assert.equal(nextGameRead([game("a", 200, 90)], null, month(850, 150)), null);
  });
});

describe("which games to look up", () => {
  const find = (starts: number[], known: GameClock[], until: number | null, lookedAt: number | null) =>
    gamesToFind({ now: NOW, starts: starts.map(at), known, until: until == null ? null : at(until), lookedAt: lookedAt == null ? null : at(-lookedAt) });

  it("asks for a whole league the first time, then only for what lies past it", () => {
    const all = wholeLeague(NOW);
    assert.deepEqual(find([120], [], null, null), all);
    assert.deepEqual(find([120, 600], [game("a", 120, 60)], 420, 300), { from: at(420), to: all.to, whole: false });
    // One that just came within reach is inside what's asked for.
    assert.ok(find([720], [], null, null)!.to > NOW + HORIZON_MS);
    // Asked for up to a time that has passed: all of it again.
    assert.equal(find([120], [], -30, 750)?.whole, true);
    assert.equal(find([120], [game("a", 120, 60)], 420, 300), null);
    assert.equal(find([], [], null, null), null);
    // Too far off, or too late.
    assert.equal(find([800, 5], [], null, null), null);
  });

  it("looks again for one that wasn't in the answer, once prices from then would have run out", () => {
    // Read two hours ago with the game four hours off: those prices would have counted for 80 minutes.
    const missing = { from: at(100), to: at(140), whole: false };
    assert.deepEqual(find([120], [], 600, 120), missing);
    assert.equal(find([120], [], 600, 60), null);
    // The sportsbooks may give a start a few minutes off.
    assert.equal(find([120], [game("a", 130, 60)], 600, 120), null);
  });

  it("looks once more for one missing among others at the same time, three hours before", () => {
    const known = [game("a", 170, 60), game("b", 170, 60)];
    assert.equal(find([170, 170, 170], known, 600, 200)?.from, at(150));
    // Not before then, nor a second time, nor when they're all there.
    assert.equal(find([200, 200], [game("a", 200, 60)], 600, 400), null);
    assert.equal(find([170, 170, 170], known, 600, 8), null);
    assert.equal(find([170, 170], known, 600, 200), null);
  });
});

describe("a league's saved read", () => {
  const prop = (id: string, starts: number, player: string, over: Partial<ExtraProp> = {}): ExtraProp => ({ league: "NBA", player, stat: "points", startsAt: iso(starts), game: id, prices: [], ...over });
  const feed: ExtraFeed = {
    source: "sgo",
    league: "NBA",
    fetchedAt: iso(-90),
    props: [prop("a", 60, "Ada"), prop("a", 60, "Abe"), prop("b", 200, "Bo", { fetchedAt: iso(-30) }), prop("gone", -5, "Cy")],
    games: [
      { id: "a", startsAt: iso(60), readAt: iso(-90) },
      { id: "c", startsAt: iso(300), readAt: iso(-90) },
    ],
  };
  const read = (f: ExtraFeed) => Object.fromEntries(gamesIn(f).map((g) => [g.id, Math.round((NOW - g.read) / MIN)]));

  it("knows its games with or without player prices, by the newest read of each", () => {
    assert.deepEqual(read(feed), { a: 90, b: 30, c: 90, gone: 90 });
    // One from before games were listed: the prices say.
    const older: ExtraFeed = { ...feed, games: undefined };
    assert.deepEqual(read(older), { a: 90, b: 30, gone: 90 });
    assert.deepEqual(gamesIn({ ...older, props: [prop("x", 60, "Ada", { startsAt: null }), prop("y", 60, "Abe", { game: null })] }), []);
  });

  it("takes the place of what the games in the answer had, and leaves the rest", () => {
    const next = withGames(feed, [{ id: "a", startsAt: iso(65), props: [prop("a", 65, "Ada")] }], ["a"], iso(0));
    // Abe's price was taken down; a game under way goes.
    assert.deepEqual(next.props.map((p) => [p.player, p.fetchedAt ?? next.fetchedAt]), [["Bo", iso(-30)], ["Ada", iso(0)]]);
    assert.deepEqual(read(next), { a: 0, b: 30, c: 90 });
    assert.equal(next.games!.find((g) => g.id === "a")!.startsAt, iso(65));
    assert.equal(next.fetchedAt, feed.fetchedAt);
  });

  it("keeps the prices of a game that was asked for and isn't in the answer, and doesn't ask again at once", () => {
    const next = withGames(feed, [], ["a", "c"], iso(0));
    assert.deepEqual(next.props.map((p) => p.player), ["Ada", "Abe", "Bo"]);
    // Their prices keep their own time, so they still run out when they would have.
    assert.ok(next.props.filter((p) => p.game === "a").every((p) => (p.fetchedAt ?? next.fetchedAt) === iso(-90)));
    assert.deepEqual(read(next), { a: 0, b: 30, c: 0 });
  });

  it("drops a game that's off, and adds new ones", () => {
    const next = withGames(feed, [{ id: "a", startsAt: null, props: [] }, { id: "d", startsAt: iso(400), props: [] }], [], iso(0));
    assert.deepEqual(read(next), { b: 30, c: 90, d: 0 });
    assert.deepEqual(next.props.map((p) => p.player), ["Bo"]);
  });
});
