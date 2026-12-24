import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { extraFair, findPrices, indexFeeds, toQuotes, withExtraQuotes, type ExtraFeed, type ExtraPrice, type SourcedPrice } from "@/lib/extra-books";
import { boardReadings, withBoard } from "@/lib/full-board";
import { gameKey } from "@/lib/pick";
import {
  boardOf,
  DAY_MS,
  FAST_LEAD_MS,
  FAST_MS,
  joinShares,
  leaguesDue,
  listSplitter,
  namedAs,
  nextRead,
  PROPLINE_BOOKS,
  PROPLINE_LEAGUES,
  propLineGame,
  propLineQuery,
  readEvery,
  RESERVE,
  usefulPrices,
  withNewerGames,
  withOwnReads,
  type ReadPlan,
  type SavedLeague,
} from "@/lib/propline";
import type { CheatSheet, PropRow, Quote } from "@/lib/types";

const MIN = 60_000;
const HOUR = 60 * MIN;
const NOW = Date.parse("2026-12-22T21:00:00.000Z");
const TIP = NOW + 3 * HOUR;
const iso = (t: number) => new Date(t).toISOString();
const NBA = PROPLINE_LEAGUES.find((l) => l.league === "NBA")!;

type Outcome = Record<string, unknown>;
interface Line {
  player: string;
  point: number;
  over?: number;
  under?: number;
  id?: string | null;
  team?: string;
  /** Seconds before NOW it was last seen. */
  seen?: number;
  changed?: string;
  extra?: Outcome;
}
/** One market as PropLine sends it: an outcome for each side of each line. */
const market = (key: string, lines: Line[], over: Record<string, unknown> = {}) => ({
  key,
  description: key,
  last_update: iso(NOW - 30_000),
  outcomes: lines.flatMap(({ player, point, over: o, under: u, id = `nba:${player}`, team = "Boston Celtics", seen = 30, changed = iso(NOW - HOUR), extra }) =>
    (
      [
        ["Over", o],
        ["Under", u],
      ] as const
    ).flatMap(([name, price]) =>
      price == null
        ? []
        : [{ name, description: player, price, point, player_id: id, player_team: team, last_change_at: changed, last_seen_at: iso(NOW - seen * 1000), ...extra }],
    ),
  ),
  ...over,
});
const pp = (player: string, point: number, bookId: string, extra: Outcome = {}, seen = 20): Line => ({
  player,
  point,
  over: 100,
  under: 100,
  seen,
  extra: { dfs_odds_type: "standard", book_outcome_id: bookId, ...extra },
});
const event = (bookmakers: { key: string; markets: unknown[] }[], over: Record<string, unknown> = {}) => ({
  id: "77",
  home_team: "Boston Celtics",
  away_team: "Miami Heat",
  commence_time: iso(TIP),
  bookmakers,
  ...over,
});
const game = (bookmakers: { key: string; markets: unknown[] }[], over: Record<string, unknown> = {}) => propLineGame(event(bookmakers, over), NBA, NOW)!;

describe("PropLine: what's asked for", () => {
  it("names its books, and never Kalshi", () => {
    for (const l of PROPLINE_LEAGUES) {
      const q = new URLSearchParams(propLineQuery(l).split("?")[1]);
      const books = q.get("bookmakers")!.split(",");
      assert.ok(books.includes("prizepicks") && books.includes("draftkings"));
      assert.ok(!books.some((b) => /kalshi|polymarket/.test(b)), books.join());
      assert.ok(q.get("markets")!.includes("player_"));
      assert.doesNotMatch(q.toString(), /key/i);
    }
    assert.ok(!("kalshi" in PROPLINE_BOOKS));
  });

  it("asks for the quarters in the NBA, where one of them can be judged", () => {
    assert.deepEqual(
      PROPLINE_LEAGUES.map((l) => [l.league, new URLSearchParams(propLineQuery(l).split("?")[1]).get("period")]),
      [
        ["NBA", "all"],
        ["NHL", null],
        ["NFL", null],
        ["CFB", null],
      ],
    );
  });
});

describe("PropLine: one game", () => {
  it("takes both sides of each book, under PrizePicks' name for the player and team", () => {
    const g = game([
      { key: "draftkings", markets: [market("player_points", [{ player: "Trey Murphy III (MIA)", point: 21.5, over: -110, under: -110, id: "nba:tm", team: "Miami Heat" }])] },
      { key: "thescorebet", markets: [market("player_points", [{ player: "Trey Murphy", point: 21.5, over: -120, under: 100, id: "nba:tm", team: "Miami Heat" }])] },
      { key: "prizepicks", markets: [market("player_points", [pp("Trey Murphy III", 22.5, "p1", {})].map((l) => ({ ...l, id: "nba:tm", team: "Miami Heat" })))] },
    ]);
    assert.equal(g.props.length, 1);
    const [p] = g.props;
    assert.deepEqual([p!.player, p!.team, p!.opponent, p!.stat, p!.game], ["Trey Murphy III", "MIA", "BOS", "points", "77"]);
    assert.deepEqual(p!.prices.map((x) => [x.book, x.line, x.over, x.under]), [
      ["draftkings", 21.5, 1.909, 1.909],
      ["espnbet", 21.5, 1.833, 2],
    ]);
    // A price counts from when its book was seen with it, not from when PropLine was asked.
    assert.equal(p!.prices[0]!.seenAt, iso(NOW - 30_000));
    assert.deepEqual(g.offers.map((o) => [o.id, o.player, o.stat, o.line, o.team, o.opponent, o.sides]), [["p1", "Trey Murphy III", "Points", 22.5, "MIA", "BOS", ["over", "under"]]]);
  });

  it("leaves out what's withdrawn, suspended, one-sided, for part of the game, or from another kind of book", () => {
    const line = (player: string, over: Partial<Line> = {}): Line => ({ player, point: 10.5, over: -110, under: -110, ...over });
    const g = game([
      { key: "fanduel", markets: [market("player_points", [line("Withdrawn", { seen: 60 }), line("Up"), line("Half", { under: undefined })])] },
      { key: "betmgm", markets: [market("player_points", [line("Suspended")], { suspended_at: iso(NOW) }), market("player_points", [line("First quarter")], { period: "q1" })] },
      { key: "kalshi", markets: [market("player_points", [line("Kalshi only")])] },
      { key: "bovada", markets: [market("player_double_double", [line("No such stat")])] },
    ]);
    assert.deepEqual(g.props.map((p) => p.player), ["Up"]);
  });

  it("keeps first-quarter points apart, priced by the two sportsbooks that count for them", () => {
    const whole = (over: Partial<Line> = {}): Line => ({ player: "A", point: 20.5, over: -110, under: -110, ...over });
    const quarter = (over: Partial<Line> = {}) => market("player_points", [whole({ point: 5.5, ...over })], { period: "q1" });
    const g = game([
      { key: "fanduel", markets: [market("player_points", [whole()]), quarter({ point: 6.5 })] },
      { key: "betrivers", markets: [quarter()] },
      // Nearly FanDuel's own prices, and an app's: neither is another opinion.
      { key: "hardrock", markets: [quarter()] },
      { key: "dabble", markets: [quarter()] },
      {
        key: "prizepicks",
        markets: [
          market("player_points", [pp("A", 21.5, "game")]),
          market("player_points", [pp("A", 5.5, "quarter"), pp("A", 3.5, "easy", { dfs_odds_type: "goblin" })], { period: "q1" }),
          market("player_rebounds", [pp("A", 1.5, "rebounds")], { period: "q1" }),
          market("player_points", [pp("A", 10.5, "half")], { period: "h1" }),
        ],
      },
    ]);
    assert.deepEqual(
      g.props.map((p) => [p.stat, p.prices.map((x) => `${x.book} ${x.line}`)]),
      [
        ["points", ["fanduel 20.5"]],
        ["1qpoints", ["fanduel 6.5", "betrivers 5.5"]],
      ],
    );
    assert.deepEqual(g.offers.map((o) => [o.id, o.stat, o.line]), [
      ["game", "Points", 21.5],
      ["quarter", "1Q Points", 5.5],
    ]);
    assert.deepEqual(g.apps, []);
    // In hockey a first period's points would be taken for the game's.
    const nhl = propLineGame(event([{ key: "fanduel", markets: [quarter()] }]), PROPLINE_LEAGUES.find((l) => l.league === "NHL")!, NOW)!;
    assert.deepEqual(nhl.props, []);
  });

  it("keeps an exchange only while its two prices are close together", () => {
    const at = (over: number, under: number) => [{ player: "A", point: 10.5, over: 100, under: 100, extra: {} }].map((l) => market("player_points", [l])).map((m) => ({ ...m, outcomes: m.outcomes.map((o) => ({ ...o, price_decimal: o.name === "Over" ? over : under })) }));
    assert.equal(game([{ key: "novig", markets: at(1.9, 2.0) }]).props.length, 1);
    // 57 and 56 cents asked: 13 points between what's bid and what's asked.
    assert.equal(game([{ key: "novig", markets: at(1.75, 1.78) }]).props.length, 0);
    const fair = extraFair(
      game([{ key: "novig", markets: at(1.9, 2.0) }]).props[0]!.prices.map((p) => ({ ...p, source: "propline", fetchedAt: p.seenAt! }) as SourcedPrice),
      10.5,
    )!;
    // The middle of the two: 52.6 and 50 cents asked leave 51.3.
    assert.ok(Math.abs(fair.over - 0.513) < 0.002, String(fair.over));
  });

  it("knows which PrizePicks lines are up, which sides they take, and which are discounts", () => {
    const g = game([
      { key: "draftkings", markets: [market("player_points", [{ player: "A", point: 20.5, over: -110, under: -110 }])] },
      {
        key: "prizepicks",
        markets: [
          market("player_points", [pp("A", 20.5, "up"), pp("B", 9.5, "more only", { allowed_wager_types: "over" }), pp("C", 8.5, "taken down", {}, 200), pp("D", 7.5, "easy", { dfs_odds_type: "goblin" })], { last_update: null }),
          market("player_points", [pp("A", 14.5, "taco", { dfs_odds_type: "promo", allowed_wager_types: "over" })], { description: "Points (promo 14.5 from 21.5)" }),
          market("player_fantasy_score", [pp("A", 40.5, "fantasy")]),
        ],
      },
    ]);
    assert.deepEqual(g.offers.map((o) => [o.id, o.sides.join()]), [
      ["up", "over,under"],
      ["more only", "over"],
      ["fantasy", "over,under"],
    ]);
    assert.equal(g.offers[0]!.since, iso(NOW - HOUR));
    assert.deepEqual(g.promos.map((p) => [p.id, p.player, p.line, p.from, p.sides.join()]), [["taco", "A", 14.5, 21.5, "over"]]);
    const board = boardOf([g])!;
    assert.equal(board.at, iso(NOW - 20_000));
    assert.equal(board.whole, true);
    // Nobody prices fantasy score, so nothing can be said about it.
    assert.deepEqual(board.offers.map((o) => o.unpriced ?? false), [false, false, true]);
    assert.equal(boardOf([game([{ key: "draftkings", markets: [] }])]), null, "an answer without PrizePicks says nothing about its board");
  });

  it("keeps the other apps' lines that a sportsbook prices", () => {
    const g = game([
      { key: "draftkings", markets: [market("player_points", [{ player: "A", point: 20.5, over: -110, under: -110 }])] },
      {
        key: "underdog",
        markets: [
          market("player_points", [{ player: "A", point: 19.5, over: -137, under: 109, extra: { payout_multiplier: 0.95, book_outcome_id: "u1" } }]),
          market("player_steals", [{ player: "A", point: 1.5, over: -122, under: -122 }]),
        ],
      },
      { key: "dabble", markets: [market("player_points", [{ player: "A", point: 20.5, over: 104, under: -104, extra: { book_outcome_id: "d1" } }])] },
    ]);
    assert.deepEqual(g.apps.map((a) => [a.app, a.stat, a.line, a.over?.pays, a.over?.times, a.over?.id, a.under?.pays]), [
      ["underdog", "Points", 19.5, 1.73, 0.95, "u1", 2.09],
      // Dabble has no multipliers, only prices.
      ["dabble", "Points", 20.5, 2.04, undefined, "d1", 1.962],
    ]);
    // The sportsbooks' price is for 20.5, and that's what 19.5 is worked out from: Underdog's own never counts.
    assert.deepEqual(g.props[0]!.prices.map((p) => p.book), ["draftkings"]);
  });

  it("takes an answer with only the apps in it, under the names it knows them by", () => {
    const line = (player: string, id: string, point: number, extra: Outcome = {}): Line => ({ player, id, point, over: -122, under: -122, extra });
    const bet = (player: string, id: string): Line => ({ player, id, point: 20.5, over: -110, under: -110 });
    const whole = game([
      { key: "draftkings", markets: [market("player_points", [bet("Luguentz Dort", "1"), bet("Bea", "2")])] },
      { key: "prizepicks", markets: [market("player_points", [pp("Luguentz Dort", 20.5, "p1"), pp("Bea", 20.5, "p2")].map((l, i) => ({ ...l, id: String(i + 1) })))] },
      { key: "underdog", markets: [market("player_points", [line("Lu Dort", "1", 18.5), line("Bea", "2", 9.5)])] },
    ]);
    // The name to show, and the one to look for in the app where that's another.
    assert.deepEqual(whole.apps.map((a) => [a.player, a.as, a.line, a.team]), [["Luguentz Dort", "Lu Dort", 18.5, "BOS"], ["Bea", undefined, 9.5, "BOS"]]);
    const only = event([{ key: "underdog", markets: [market("player_points", [line("Lu Dort", "1", 17.5, { player_team: null }), line("New Guy", "3", 5.5)])] }]);
    assert.equal(propLineGame(only, NBA, NOW)!.apps.length, 0, "no sportsbook in it, so none it can be judged by");
    const read = propLineGame(only, NBA, NOW, true)!.apps;
    assert.deepEqual(read.map((a) => [a.player, a.line, a.team]), [["Lu Dort", 17.5, undefined], ["New Guy", 5.5, "BOS"]]);
    const named = namedAs(read, whole.apps);
    assert.deepEqual(named.map((a) => [a.player, a.as, a.line, a.team, a.opponent, a.game]), [["Luguentz Dort", "Lu Dort", 17.5, "BOS", "MIA", undefined], ["New Guy", undefined, 5.5, "BOS", "MIA", undefined]]);
    // The next one goes by those again.
    assert.deepEqual(namedAs(read, named), named);
  });

  const asked = (...a: Parameters<typeof propLineQuery>) => new URL(`https://x${propLineQuery(...a)}`).searchParams;

  it("asks for only the other apps' lines", () => {
    const q = asked(NBA, { appsOnly: true });
    assert.equal(q.get("bookmakers"), "underdog,sleeper,dabble");
    assert.equal(q.get("period"), null);
    assert.equal(q.get("markets"), asked(NBA).get("markets"));
  });

  it("asks for a league in shares that come to the same as all of it", () => {
    for (const l of PROPLINE_LEAGUES)
      for (const of of [2, 4]) {
        const shares = Array.from({ length: of }, (_, at) => asked(l, { share: { at, of } }));
        assert.deepEqual(shares.flatMap((q) => q.get("markets")!.split(",")).sort(), asked(l).get("markets")!.split(",").sort());
        // Quarters come with everything on them, so they're only asked for with the one stat they're read for.
        assert.deepEqual(shares.map((q) => q.get("period")), shares.map((q) => (l.league === "NBA" && q.get("markets")!.split(",").includes("player_points") ? "all" : null)));
      }
  });

  it("puts a league's games back together from its shares", () => {
    const books = (key: string, i: number): { key: string; markets: unknown[] }[] => [
      { key: "draftkings", markets: [market(key, [{ player: "A", point: 20.5, over: -110, under: -110 }])] },
      { key: "prizepicks", markets: [market(key, [pp("A", 20.5, `p${i}`, {}, 40 - 10 * i)])] },
      { key: "underdog", markets: [market(key, [{ player: "A", point: 19.5, over: -122, under: -122 }])] },
    ];
    const keys = ["player_points", "player_rebounds"];
    const [joined, ...more] = joinShares(keys.map((key, i) => [game(books(key, i))]));
    assert.equal(more.length, 0);
    const whole = game(["draftkings", "prizepicks", "underdog"].map((k) => ({ key: k, markets: keys.flatMap((key, i) => books(key, i).find((b) => b.key === k)!.markets) })));
    assert.deepEqual(joined, whole);
    // One that only one of them had.
    assert.deepEqual(joinShares([[game(books(keys[0]!, 0))], []]).length, 1);
  });

  it("goes by the sportsbooks' spelling of someone PrizePicks doesn't have", () => {
    const line = (player: string): Line => ({ player, id: "1", point: 20.5, over: -110, under: -110 });
    const g = game([
      { key: "underdog", markets: [market("player_points", [line("Lu Dort")])] },
      { key: "draftkings", markets: [market("player_points", [line("Luguentz Dort")])] },
    ]);
    assert.deepEqual([g.props[0]!.player, g.apps[0]!.player, g.apps[0]!.as], ["Luguentz Dort", "Luguentz Dort", "Lu Dort"]);
  });

  it("puts a player nobody places in the same game as one who is", () => {
    const lines: Line[] = [
      { player: "Placed", point: 20.5, over: -110, under: -110 },
      { player: "Not placed", point: 10.5, over: -110, under: -110, extra: { player_team: null } },
    ];
    const g = game([
      { key: "draftkings", markets: [market("player_points", lines)] },
      { key: "prizepicks", markets: [market("player_points", [pp("Placed", 20.5, "p1"), pp("Not placed", 10.5, "p2", { player_team: null })])] },
      { key: "dabble", markets: [market("player_points", lines)] },
    ]);
    assert.deepEqual(g.offers.map((o) => [o.player, o.team, o.teams]), [["Placed", "BOS", ["MIA", "BOS"]], ["Not placed", undefined, ["MIA", "BOS"]]]);
    assert.deepEqual(g.apps.map((a) => [a.player, a.team, a.game]), [["Placed", "BOS", undefined], ["Not placed", undefined, { id: "77", teams: ["MIA", "BOS"] }]]);
    const [a, b] = g.apps.map((x) => gameKey(x.team ?? null, x.opponent ?? null, x.startsAt, x.player, x.game));
    assert.equal(a, b);
  });

  it("has nothing to say about a game under way", () => {
    assert.equal(propLineGame(event([], { commence_time: iso(NOW - MIN) }), NBA, NOW), null);
    assert.equal(propLineGame(event([], { live: true }), NBA, NOW), null);
    assert.equal(propLineGame({}, NBA, NOW), null);
    assert.equal(propLineGame(null, NBA, NOW), null);
  });
});

describe("PropLine: a game read by itself", () => {
  const NBA_AT = (path: string) => new URL(`https://x${path}`);
  /** A league with two games: PrizePicks' number for the player in each, and DraftKings'. */
  const two = (at: number, lines: Record<string, number>): SavedLeague & { feed: ExtraFeed } => {
    const games = Object.entries(lines).map(([id, point]) => gameAt(id, point, at));
    return { feed: { source: "propline", league: "NBA", fetchedAt: iso(at), props: games.flatMap((g) => g.props), games: games.map((g) => ({ id: g.id, startsAt: g.startsAt, readAt: iso(at) })) }, board: boardOf(games)! };
  };
  const gameAt = (id: string, point: number, at: number) => {
    const ago = (NOW - at) / 1000;
    const points = (line: Line) => [market("player_points", [line], { last_update: iso(at) })];
    return game([{ key: "draftkings", markets: points({ player: id, point, over: -110, under: -110, seen: ago }) }, { key: "prizepicks", markets: points(pp(id, point, `pp-${id}`, {}, ago)) }], { id });
  };
  const on = ({ feed, board }: SavedLeague) => ({
    prices: Object.fromEntries(feed!.props.map((p) => [p.game, [p.prices[0]!.line, p.fetchedAt ?? feed!.fetchedAt]])),
    board: Object.fromEntries(board!.offers.map((o) => [o.game, [o.line, o.at ?? board!.at]])),
    read: Object.fromEntries(feed!.games!.map((g) => [g.id, g.readAt])),
  });

  it("asks for everything on it, at its own address", () => {
    const one = NBA_AT(propLineQuery(NBA, { game: "77" }));
    const all = NBA_AT(propLineQuery(NBA));
    assert.deepEqual([one.pathname, all.pathname], ["/sports/basketball_nba/events/77/odds", "/sports/basketball_nba/odds"]);
    assert.equal(one.search, all.search);
  });

  it("takes the place of what was saved on that game, and leaves the others", () => {
    const [then, now] = [NOW - 5 * MIN, NOW - MIN];
    const saved = withOwnReads(two(then, { a: 11.5, b: 20.5 }), "NBA", [{ id: "a", game: gameAt("a", 12.5, now) }], iso(now));
    assert.deepEqual(on(saved), {
      prices: { a: [12.5, iso(now)], b: [20.5, iso(then)] },
      board: { a: [12.5, iso(now)], b: [20.5, iso(then)] },
      read: { a: iso(now), b: iso(then) },
    });
    // Without any prices in it, those there were stay.
    const bare = { ...gameAt("a", 12.5, now), props: [] };
    assert.deepEqual(on(withOwnReads(two(then, { a: 11.5, b: 20.5 }), "NBA", [{ id: "a", game: bare }], iso(now))).prices.a, [11.5, iso(then)]);
    assert.equal(withOwnReads({ feed: undefined, board: undefined }, "NBA", [{ id: "a", game: gameAt("a", 12.5, now) }], iso(now)).feed!.props.length, 1);
  });

  it("isn't undone by a read of the league that began before it", () => {
    const [then, began, own] = [NOW - 5 * MIN, NOW - 2 * MIN, NOW - MIN];
    const had = withOwnReads(two(then, { a: 11.5, b: 20.5 }), "NBA", [{ id: "a", game: gameAt("a", 12.5, own) }], iso(own));
    const slow = two(began, { a: 11.5, b: 21.5 });
    assert.deepEqual(on(withNewerGames(slow, had)), {
      prices: { a: [12.5, iso(own)], b: [21.5, iso(began)] },
      board: { a: [12.5, iso(own)], b: [21.5, iso(began)] },
      read: { a: iso(own), b: iso(began) },
    });
    // One that began after it has the last word.
    const later = two(NOW, { a: 13.5, b: 21.5 });
    assert.equal(withNewerGames(later, had), later);
    assert.equal(withNewerGames(slow, { feed: undefined, board: undefined }), slow);
  });
});

describe("PropLine: which of a book's numbers are kept", () => {
  const price = (book: ExtraPrice["book"], line: number, over: number, under: number): ExtraPrice => ({ book, line, over, under, changedAt: null });
  it("keeps its main one, and what the asked-for numbers are worked out from", () => {
    const ladder = [price("prophetx", 15.5, 1.3, 3.6), price("prophetx", 17.5, 1.5, 2.6), price("prophetx", 19.5, 1.8, 2.05), price("prophetx", 20.5, 1.95, 1.9), price("prophetx", 24.5, 2.9, 1.42)];
    assert.deepEqual(usefulPrices(ladder, []).map((p) => p.line), [20.5]);
    assert.deepEqual(usefulPrices(ladder, [17.5]).map((p) => p.line), [17.5, 20.5]);
    assert.deepEqual(usefulPrices(ladder, [18.5]).map((p) => p.line), [17.5, 19.5, 20.5]);
    assert.deepEqual(usefulPrices(ladder, [30.5]).map((p) => p.line), [20.5, 24.5]);
  });
});

describe("PropLine: an answer as it arrives", () => {
  const list = [{ id: "1", s: 'a "quoted" } bracket ] and \\ slash', n: [1, [2, { x: "[" }]] }, { id: "2", end: "\\", ends: '\\\\"\\', "key\\": "" }, { id: "3", deep: { a: [{ b: {} }] } }];
  it("cuts the list into its entries wherever the pieces break", () => {
    const text = JSON.stringify(list);
    for (const size of [1, 2, 3, 7, 50, text.length]) {
      const s = listSplitter();
      const got: unknown[] = [];
      for (let i = 0; i < text.length; i += size) {
        assert.equal(s.whole(), false);
        got.push(...s.push(text.slice(i, i + size)), ...s.push(""));
      }
      assert.deepEqual(got, list, `pieces of ${size}`);
      assert.equal(s.whole(), true);
    }
  });
  it("knows a broken-off answer from an empty one", () => {
    const cut = listSplitter();
    assert.deepEqual(cut.push(JSON.stringify(list).slice(0, 80)), list.slice(0, 1).filter(() => JSON.stringify(list[0]).length < 79));
    assert.equal(cut.whole(), false);
    const none = listSplitter();
    assert.deepEqual(none.push("[]"), []);
    assert.equal(none.whole(), true);
    assert.equal(listSplitter().whole(), false);
  });
});

describe("PropLine: when it's read", () => {
  const plan = (over: Partial<ReadPlan> = {}): ReadPlan => ({ now: NOW, starts: new Map([["NBA", [NOW + HOUR, NOW + 4 * HOUR]]]), read: {}, left: 900, resetsAt: NOW + 3 * HOUR, ...over });
  const every = (p: ReadPlan) => Object.fromEntries(readEvery(p).map((r) => [r.league.league, r.every / MIN]));

  it("reads a league more often as its next game comes closer", () => {
    const at = (away: number, watched = false, now = NOW) => every(plan({ now, starts: new Map([["NBA", [now + away]]]), watched })).NBA;
    assert.equal(at(FAST_LEAD_MS), FAST_MS / MIN);
    assert.equal(at(3 * HOUR), DAY_MS / MIN);
    assert.equal(at(12 * HOUR), DAY_MS / MIN);
    assert.equal(at(13 * HOUR), undefined);
    // From 8 AM Central. At night it's slow, less so while someone's looking.
    const morning = Date.parse("2026-12-22T14:00:00.000Z");
    assert.deepEqual([at(9 * HOUR, false, morning - MIN), at(9 * HOUR, true, morning - MIN), at(9 * HOUR, false, morning)], [20, 10, DAY_MS / MIN]);
  });

  it("goes by the next game, not the first", () => {
    assert.equal(every(plan({ starts: new Map([["NBA", [NOW - MIN, NOW + 5 * HOUR]]]) })).NBA, DAY_MS / MIN);
  });

  it("reads what's due, the soonest game's league first, and leaves leagues it doesn't have", () => {
    const starts = new Map([
      ["CBB", [NOW + HOUR]],
      ["NHL", [NOW + 3 * HOUR]],
      ["NBA", [NOW + HOUR]],
      ["NFL", [NOW + 9 * HOUR]],
    ]);
    const names = (read: ReadPlan["read"]) => leaguesDue(plan({ starts, read })).map((l) => l.league);
    assert.deepEqual(names({}), ["NBA", "NHL", "NFL"]);
    assert.deepEqual(names({ NBA: NOW - 2 * MIN, NHL: NOW - 2 * MIN, NFL: NOW - 2 * MIN }), ["NBA"]);
    assert.deepEqual(names({ NBA: NOW - MIN, NHL: NOW - DAY_MS, NFL: NOW - 2 * MIN }), ["NHL"]);
    assert.equal(nextRead(plan({ starts, read: { NBA: NOW - MIN, NHL: NOW, NFL: NOW } })), NOW + MIN);
  });

  it("stretches a day that's running short until its last game", () => {
    // 100 requests for five hours of games in one league, 40 of them kept back: 54 to use, where the 160 minutes close to
    // a game would take 80 and the rest 7 more.
    const short = plan({ left: 100, starts: new Map([["NBA", [NOW + HOUR, NOW + 5 * HOUR]]]), resetsAt: NOW + 9 * HOUR });
    assert.equal(every(short).NBA!.toFixed(1), "3.2");
    // More arrive in half an hour, so there's no need.
    assert.equal(every({ ...short, resetsAt: NOW + 30 * MIN }).NBA, 2);
    // With a few more, only the hours in between are read less often.
    const some = { ...short, left: 160 };
    assert.equal(every(some).NBA, 2);
    const between = every({ ...some, starts: new Map([["NBA", [NOW + 5 * HOUR]]]), left: 120 }).NBA!;
    assert.ok(between > DAY_MS / MIN && between < 20, String(between));
    assert.deepEqual(leaguesDue({ ...short, left: RESERVE }), []);
    assert.equal(nextRead({ ...short, left: RESERVE }), short.resetsAt);
  });

  it("counts what a league asked for in shares takes", () => {
    const starts = new Map([["NBA", [NOW + 5 * HOUR]], ["NHL", [NOW + 5 * HOUR]]]);
    const p = plan({ starts, left: 240, resetsAt: NOW + 9 * HOUR });
    // 180 to use: the 100 minutes before the games take 50 for each league, and by day it's every 3 minutes.
    assert.deepEqual(every(p), { NBA: 5, NHL: 5 });
    const more = every({ ...p, requests: { NBA: 2 } });
    assert.ok(more.NBA! > 5 && more.NBA === more.NHL, JSON.stringify(more));
    assert.deepEqual(every({ ...p, left: 900, requests: { NBA: 2 } }), { NBA: 3, NHL: 3 });
  });

  it("gets through the busiest day on its requests", () => {
    // A Sunday: NFL from noon, NBA and NHL from noon to 9:30 PM Central. More requests come at 6 PM.
    const day = Date.parse("2026-12-20T06:00:00.000Z");
    const h = (x: number) => day + x * HOUR;
    const starts = new Map([
      ["NFL", [h(12), h(15), h(15.4), h(19.3)]],
      ["NBA", [h(12), h(14.5), h(17), h(18), h(19), h(21)]],
      ["NHL", [h(12), h(13), h(16), h(18), h(19), h(21.5)]],
    ]);
    let left = 1000;
    let least = 1000;
    const read: Record<string, number> = {};
    const gaps: number[] = [];
    for (let now = h(0); now < h(22); now += MIN / 2) {
      if (now === h(18)) left = 1000;
      for (const l of leaguesDue({ now, starts, read, left, resetsAt: now < h(18) ? h(18) : h(42), watched: true })) {
        const soon = starts.get(l.league)!.some((t) => t > now && t - now <= 80 * MIN);
        if (soon && read[l.league]) gaps.push((now - read[l.league]!) / MIN);
        read[l.league] = now;
        left -= 1;
      }
      least = Math.min(least, left);
    }
    assert.ok(least >= RESERVE, `${least} left at the least`);
    assert.ok(Math.max(...gaps) <= 10 && gaps.filter((g) => g <= 3).length / gaps.length > 0.95, `up to ${Math.max(...gaps)} minutes apart with a game close`);
  });
});

describe("PropLine: next to the other sources", () => {
  const price = (book: ExtraPrice["book"], line: number, over: number, under: number, over_: Partial<ExtraPrice> = {}): ExtraPrice => ({ book, line, over, under, changedAt: null, ...over_ });
  const feed = (source: ExtraFeed["source"], at: number, prices: ExtraPrice[]): ExtraFeed => ({
    source,
    league: "NBA",
    fetchedAt: iso(at),
    props: [{ league: "NBA", player: "A", stat: "points", startsAt: iso(TIP), prices }],
  });
  const row = { league: "NBA", player: "A", stat: "Points", startsAt: iso(TIP) };

  it("goes by whichever saw a book last, and keeps where it opened", () => {
    const opened = { line: 18.5, over: 1.9, under: 1.9 };
    const index = indexFeeds(
      [
        feed("propline", NOW, [price("draftkings", 20.5, 1.9, 1.9, { seenAt: iso(NOW - MIN) }), price("draftkings", 22.5, 2.4, 1.55, { seenAt: iso(NOW - MIN) })]),
        feed("sgo", NOW - HOUR, [price("draftkings", 19.5, 1.8, 2, { open: opened }), price("caesars", 19.5, 1.85, 1.95)]),
      ],
      NOW,
    );
    const got = findPrices(index, row);
    assert.deepEqual(got.map((p) => [p.book, p.line, p.source]).sort(), [
      ["caesars", 19.5, "sgo"],
      ["draftkings", 20.5, "propline"],
      ["draftkings", 22.5, "propline"],
    ]);
    assert.deepEqual(got.filter((p) => p.open).map((p) => [p.line, p.open]), [[20.5, opened]]);
  });

  it("drops each price by its own age", () => {
    const index = indexFeeds([feed("propline", NOW, [price("fanduel", 20.5, 1.9, 1.9, { seenAt: iso(NOW - 2 * HOUR) }), price("betmgm", 20.5, 1.9, 1.9, { seenAt: iso(NOW) })])], NOW);
    assert.deepEqual(findPrices(index, row).map((p) => p.book), ["betmgm"]);
  });

  it("takes a book's place in a loaded row only when it's newer, and prices an exchange by its middle", () => {
    const quote = (book: Quote["book"], confirmedAt: number): Quote => ({ book, side: "over", line: 20.5, american: -110, decimal: 1.909, contract: null, stale: false, observedAt: null, confirmedAt: iso(confirmedAt) }) as Quote;
    const base = { ...row, line: 20.5, quotes: [quote("fanduel", NOW - MIN), quote("betmgm", NOW - HOUR)] } as unknown as PropRow;
    const extra = (book: ExtraPrice["book"]): SourcedPrice => ({ ...price(book, 20.5, 2, 1.8), source: "propline", fetchedAt: iso(NOW - 5 * MIN) });
    const got = withExtraQuotes(base, [extra("fanduel"), extra("betmgm"), extra("novig")]);
    assert.deepEqual([...new Set(got.quotes.map((q) => `${q.book} ${q.via ?? "api"}`))], ["fanduel api", "betmgm propline", "novig propline"]);
    assert.deepEqual(toQuotes([extra("novig")], 20.5).map((q) => q.contract), [0.5, 1 / 1.8]);
  });
});

describe("PropLine: PrizePicks' board", () => {
  const offer = (id: string, player: string, line: number, over: Record<string, unknown> = {}) => ({ id, league: "NBA", player, stat: "Points", line, sides: ["over", "under"] as const, startsAt: iso(TIP), team: "BOS", opponent: "MIA", ...over });
  const sheet = (rows: Record<string, unknown>[], generatedAt: number): CheatSheet =>
    ({ sport: "NBA", generatedAt: iso(generatedAt), pricesAsOf: null, fetchedAt: iso(generatedAt), rows: rows.map((r) => ({ section: "x", league: "NBA", stat: "Points", tier: "standard", startsAt: iso(TIP), team: "BOS", opponent: "MIA", books: [], fair: null, side: "over", ...r })) }) as unknown as CheatSheet;
  const board = { NBA: { at: iso(NOW), whole: true, offers: [offer("1", "Up", 20), offer("2", "New", 8.5), offer("3", "Fantasy", 40.5, { stat: "Fantasy Score", unpriced: true })] } } as unknown as Parameters<typeof withBoard>[1];

  it("takes a listed line down once a newer read doesn't have it, and leaves goblins", () => {
    const rows = [{ player: "Up", line: 20 }, { player: "Gone", line: 15 }, { player: "Gone", line: 12.5, tier: "goblin" }, { player: "Other stat", line: 3.5, stat: "Dunks" }];
    const show = (s: CheatSheet) => withBoard(s, board, new Map(), new Map(), NOW).rows.map((r) => `${r.player} ${r.line}`);
    assert.deepEqual(show(sheet(rows, NOW - 10 * MIN)), ["Up 20", "Gone 12.5", "Other stat 3.5", "New 8.5"]);
    // The list is the newer of the two.
    assert.deepEqual(show(sheet(rows, NOW + MIN)), ["Up 20", "Gone 15", "Gone 12.5", "Other stat 3.5", "New 8.5"]);
  });

  it("says a bought whole number is gone, which OddsPapi's board can't", () => {
    const bought = [{ id: "pp_9", league: "NBA", player: "Gone", stat: "Points", line: 15, tier: "standard", startsAt: iso(TIP), observedAt: iso(NOW - 20 * MIN), canMore: true, canLess: true }] as unknown as PropRow[];
    assert.equal(boardReadings(bought, board, NOW).pp_9?.gone, true);
    assert.equal(boardReadings(bought, { NBA: { ...board.NBA!, whole: undefined } }, NOW).pp_9, undefined);
  });
});
