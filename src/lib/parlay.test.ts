import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AppLine } from "@/lib/apps";
import type { ExtraFeed } from "@/lib/extra-books";
import type { BoardOffer } from "@/lib/full-board";
import { gamesDue, inAnswer, listedGames, nextDue, PARLAY_LEAGUES, parlayGame, parlayQuery, readsLeft, RESERVE, spareGames, type Before, type SpareGame } from "@/lib/parlay";
import { PROPLINE_LEAGUES } from "@/lib/propline";

const MIN = 60_000;
const HOUR = 60 * MIN;
const NOW = Date.parse("2026-12-23T18:30:00.000Z");
const TIP = NOW + 6 * HOUR;
const iso = (t: number) => new Date(t).toISOString();
const NBA = PARLAY_LEAGUES[0];
const none: Before = { offers: [], apps: [] };
const theirs = { id: "a1", home: "Atlanta Hawks", away: "Detroit Pistons", startsAt: iso(TIP) };
const game: SpareGame = { ...theirs, league: "NBA", mine: "77", teams: ["DET", "ATL"], start: TIP, read: null };

/** A row of its answer. `ago`: seconds since its book was seen with it. */
const row = (bookmaker: string, over: Record<string, unknown> = {}, ago = 60) => ({
  event_id: "a1",
  bookmaker,
  player: "Jalen Duren",
  market_key: "player_points",
  period: "FULL",
  line: 12.5,
  over_price: -115,
  under_price: -105,
  last_update: iso(NOW - 20 * MIN),
  last_observed: iso(NOW - ago * 1000),
  ...over,
});
const pp = (over: Record<string, unknown> = {}, ago = 60) => row("prizepicks", { odds_type: "standard", over_price: 100, under_price: 100, ...over }, ago);
const offer = (over: Partial<BoardOffer> = {}): BoardOffer => ({ id: "501", league: "NBA", player: "Jalen Duren", stat: "Points", line: 12.5, sides: ["over"], startsAt: iso(TIP), game: "77", teams: ["DET", "ATL"], since: iso(NOW - 5 * HOUR), ...over });
const read = (rows: unknown, before: Before = none, g = game) => parlayGame(rows, g, NBA, before, NOW)!;

describe("ParlayAPI: what's asked for", () => {
  it("names one game, its books and the stats, and never Kalshi", () => {
    for (const l of PARLAY_LEAGUES) {
      const [path, q] = parlayQuery(l, "NBA 1+2").split("?");
      const asked = new URLSearchParams(q);
      assert.equal(path, `/sports/${l.key}/props`);
      assert.equal(asked.get("eventId"), "NBA 1+2");
      const books = asked.get("bookmakers")!.split(",");
      assert.ok(["prizepicks", "underdog", "sleeper", "draftkings"].every((b) => books.includes(b)));
      assert.ok(!books.some((b) => /kalshi|polymarket/.test(b)), books.join());
      // Each stat once, whatever its books call it, and only ones PropLine's answers have too.
      const markets = asked.get("markets")!.split(",");
      assert.equal(new Set(markets).size, markets.length);
      assert.ok(PROPLINE_LEAGUES.some((p) => p.league === l.league));
    }
  });
});

/** What an app says of both sides when each pays the usual. */
const up = { selection_by_side: { over: { selection_id: "u-1", payout_multiplier: 1 }, under: { selection_id: "u-2", payout_multiplier: 1 } } };

describe("ParlayAPI: one game", () => {
  it("has PrizePicks' lines, the sportsbooks' prices and the other apps', like PropLine", () => {
    const got = read([
      pp({ line: 12.5 }),
      row("draftkings"),
      row("caesars", { line: 11.5, over_price: -140, under_price: 110 }),
      // Another name for the same stat, and a number that comes with a tail.
      row("fanduel", { market_key: "player_pra", line: 27.499999237060547 }),
      row("draftkings", { market_key: "player_pts_rebs_asts", line: 27.5 }),
      pp({ market_key: "player_pra", line: 27.5 }),
      row("underdog", { selection_by_side: { over: { selection_id: "u-1", payout_multiplier: 1 }, under: { selection_id: "u-2", payout_multiplier: 0.9 } } }),
    ]);
    assert.equal(got.id, "77");
    assert.deepEqual(got.offers.map((o) => [o.player, o.stat, o.line, o.game]), [["Jalen Duren", "Points", 12.5, "77"], ["Jalen Duren", "Pts+Rebs+Asts", 27.5, "77"]]);
    const prices = Object.fromEntries(got.props.map((p) => [p.stat, p.prices.map((x) => `${x.book} ${x.line}`).sort()]));
    assert.deepEqual(prices, { points: ["caesars 11.5", "draftkings 12.5"], ptsrebsasts: ["draftkings 27.5", "fanduel 27.5"] });
    assert.deepEqual(got.apps.map((a) => [a.app, a.line, a.over != null, a.under != null]), [["underdog", 12.5, true, true]]);
  });

  it("leaves out goblins, demons, combos, parts of a game and other games", () => {
    const got = read([
      pp(),
      pp({ player: "Trae Young", odds_type: "goblin" }),
      pp({ player: "Trae Young", odds_type: "demon", line: 30.5 }),
      pp({ player: "Trae Young + Jalen Duren" }),
      pp({ player: "Cade Cunningham", period: "1Q" }),
      pp({ player: "Jayson Tatum", event_id: "a2" }),
      row("draftkings", { player: "Cade Cunningham", period: "1H" }),
      row("bovada", { player: "Jayson Tatum", event_id: "a2" }),
    ]);
    assert.deepEqual(got.offers.map((o) => o.player), ["Jalen Duren"]);
    assert.deepEqual(got.props, []);
  });

  it("goes by what's up now, and by neither number of a line that's just moved", () => {
    const got = read([
      pp({}, 95),
      pp({ player: "Trae Young", line: 24.5 }, 61),
      // Taken down three quarters of an hour ago.
      pp({ player: "Onyeka Okongwu" }, 44 * 60),
      pp({ player: "Luguentz Dort", line: 5 }, 61),
      pp({ player: "Luguentz Dort", line: 5.5 }, 95),
    ]);
    assert.deepEqual(got.offers.map((o) => o.player).sort(), ["Jalen Duren", "Trae Young"]);
    assert.equal(got.boardAt, iso(NOW - 95_000), "as old as the oldest of them");
  });

  it("keeps what PropLine said about a line: its id, the sides and since when", () => {
    const before: Before = {
      offers: [offer(), offer({ id: "502", player: "Trae Young", line: 23.5, sides: ["over", "under"] }), offer({ id: "499", startsAt: iso(TIP - 24 * HOUR), sides: ["under"] }), offer({ id: "503", player: "Kevin Porter Jr." })],
      apps: [],
    };
    const got = read([pp(), pp({ player: "Trae Young", line: 24.5 }), pp({ player: "Cade Cunningham", line: 8.5 }), pp({ player: "Kevin Porter" })], before);
    const by = Object.fromEntries(got.offers.map((o) => [o.player, [o.id, o.sides.join(), o.since]]));
    assert.deepEqual(by, {
      "Jalen Duren": ["501", "over", iso(NOW - 5 * HOUR)],
      // A number that changed keeps the line's id, and counts from when it was seen.
      "Trae Young": ["502", "over,under", iso(NOW - MIN)],
      "Cade Cunningham": ["", "over,under", iso(NOW - MIN)],
      "Kevin Porter Jr.": ["503", "over", iso(NOW - 5 * HOUR)],
    });
  });

  it("keeps how another app spells a player, and since when it pays that", () => {
    const first = read([row("underdog", up), row("draftkings")]).apps[0]!;
    const had: AppLine = { ...first, as: "J. Duren", who: "nba:9", team: "DET", opponent: "ATL", since: iso(NOW - 2 * HOUR), seenAt: iso(NOW - HOUR) };
    const [same] = read([row("underdog", up), row("draftkings")], { offers: [], apps: [had] }).apps;
    assert.deepEqual([same!.as, same!.who, same!.team, same!.since, same!.seenAt], ["J. Duren", "nba:9", "DET", iso(NOW - 2 * HOUR), iso(NOW - MIN)]);
    const [moved] = read([row("underdog", { ...up, line: 13.5 }), row("draftkings", { line: 13.5 })], { offers: [], apps: [had] }).apps;
    assert.deepEqual([moved!.as, moved!.line, moved!.since], ["J. Duren", 13.5, iso(NOW - MIN)]);
    // The app has the full name, and it's the one to look up there.
    const [full] = read([row("underdog", { ...up, player: "Kevin Porter" }), row("draftkings", { player: "Kevin Porter" })], { offers: [], apps: [{ ...had, player: "Kevin Porter Jr.", as: undefined }] }).apps;
    assert.deepEqual([full!.player, full!.as], ["Kevin Porter Jr.", undefined]);
  });

  it("takes the place of an app's lines on that game only when it has any", () => {
    const answer = read([row("underdog", up), row("draftkings")]);
    const had: AppLine = { ...answer.apps[0]!, team: "DET", opponent: "ATL", game: undefined };
    assert.ok(inAnswer(had, game, answer));
    assert.ok(!inAnswer({ ...had, app: "sleeper" }, game, answer));
    assert.ok(!inAnswer({ ...had, team: "BOS" }, game, answer));
    assert.ok(!inAnswer({ ...had, startsAt: iso(TIP + 24 * HOUR) }, game, answer));
  });

  it("has nothing to say about a game under way, or in an answer that isn't a list", () => {
    assert.equal(parlayGame([pp()], { ...game, startsAt: iso(NOW - MIN), start: NOW - MIN }, NBA, none, NOW), null);
    assert.deepEqual([read({ detail: "?" }).offers, read(null).props], [[], []]);
  });
});

describe("ParlayAPI: which games", () => {
  it("takes the ones the desk has lines on, under PropLine's id where it had them", () => {
    const list = listedGames([
      { id: "a1", home_team: "Atlanta Hawks", away_team: "Detroit Pistons", commence_time: "2026-12-24T00:40:00Z" },
      { id: "a2", home_team: "LA Clippers", away_team: "Utah Jazz", commence_time: iso(TIP + 2 * HOUR) },
      { id: "a3", home_team: "Miami Heat", away_team: "Boston Celtics", commence_time: iso(TIP + 30 * HOUR) },
      { id: "a4", home_team: "Miami Heat", commence_time: iso(TIP) },
    ]);
    assert.equal(list.length, 3);
    const feed: ExtraFeed = { source: "propline", league: "NBA", fetchedAt: iso(NOW - 9 * MIN), props: [], games: [{ id: "77", startsAt: iso(TIP), readAt: iso(NOW - 9 * MIN) }] };
    const got = spareGames(list, { feed, offers: [offer()], apps: [] }, "NBA", [TIP, TIP + 2 * HOUR]);
    assert.deepEqual(got.map((g) => [g.id, g.mine, g.teams.join(), g.read]), [
      ["a1", "77", "DET,ATL", NOW - 9 * MIN],
      ["a2", "a2", "UTA,LAC", null],
    ]);
    assert.equal(got[0]!.start, TIP, "the start the desk has it under");
  });
});

describe("ParlayAPI: when it's asked", () => {
  const at = (id: string, toGo: number, ago: number | null): SpareGame => ({ ...game, id, mine: id, start: NOW + toGo, startsAt: iso(NOW + toGo), read: ago == null ? null : NOW - ago });
  const ids = (gs: SpareGame[]) => gs.map((g) => g.id).join();

  it("reads a game every 10 minutes near its start and every hour before, the soonest first", () => {
    const games = [at("far-old", 5 * HOUR, 61 * MIN), at("near-old", 80 * MIN, 10 * MIN), at("near", 60 * MIN, 8 * MIN), at("far", 5 * HOUR, 40 * MIN), at("never", 9 * HOUR, null), at("late", 5 * MIN, HOUR), at("tomorrow", 20 * HOUR, null)];
    assert.equal(ids(gamesDue(games, 300, NOW)), "near-old,far-old,never");
    assert.equal(nextDue([at("near", 60 * MIN, 8 * MIN)], 300, NOW), NOW + 2 * MIN);
    // It comes into its last 100 minutes before the hour is up.
    assert.equal(nextDue([at("far", 110 * MIN, 30 * MIN)], 300, NOW), NOW + 10 * MIN);
    assert.equal(nextDue([], 300, NOW), null);
  });

  it("keeps to the last 100 minutes when there isn't enough for more, and spreads what there is", () => {
    const night = Array.from({ length: 15 }, (_, i) => at(`g${i}`, 5 * HOUR, 2 * HOUR));
    // 15 games take 150 reads in their last 100 minutes.
    assert.equal(gamesDue(night, 100, NOW).length, 0);
    assert.equal(nextDue(night, 100, NOW), NOW + 5 * HOUR - 100 * MIN);
    const close = Array.from({ length: 15 }, (_, i) => at(`g${i}`, 100 * MIN, 12 * MIN));
    assert.equal(gamesDue(close, 150, NOW).length, 15);
    assert.equal(gamesDue(close, 100, NOW).length, 0, "every 15 minutes instead");
    assert.equal(gamesDue(close.map((g) => ({ ...g, read: NOW - 16 * MIN })), 100, NOW).length, 15);
    assert.equal(gamesDue(close, 0, NOW).length, 0);
  });

  it("leaves two thirds of the month for other days, and a little at its end", () => {
    assert.equal(readsLeft(985, 0), 109);
    // The day's share doesn't shrink as it's used.
    assert.equal(readsLeft(985 - 150, 150), 59);
    assert.equal(readsLeft(985 - 330, 330), 0);
    assert.equal(readsLeft(RESERVE + 2, 0), 0);
    assert.equal(readsLeft(RESERVE + 3, 0), 1);
    // It never said: one answer tells.
    assert.equal(readsLeft(null, 0), 1);
  });
});
