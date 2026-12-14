import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  compactCatalogue,
  extraFair,
  extraKey,
  findPrices,
  flipName,
  indexFeeds,
  MIN_GAP_MS,
  nextReadAt,
  oddsPapiProps,
  playerKey,
  sgoEventProps,
  sgoOddIds,
  usableFor,
  withExtraBooks,
  withExtraQuotes,
  type ExtraFeed,
  type SourcedPrice,
} from "@/lib/extra-books";
import { americanToDecimal, invLogit, logit } from "@/lib/pricing/odds";
import { devig } from "@/lib/pricing/devig";
import { FALLBACK_PAYOUTS } from "@/lib/pricing/pickem";
import { priceRow } from "@/lib/pricing/price-row";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import type { CheatRow, PropRow } from "@/lib/types";

const NOW = Date.parse("2026-12-14T18:00:00.000Z");
const START = "2026-12-15T00:00:00.000Z"; // 7 PM Eastern, six hours away
const H = 3600_000;

describe("names", () => {
  it("matches across spellings", () => {
    assert.equal(playerKey("C.J. Stroud"), playerKey("CJ Stroud"));
    assert.equal(playerKey("Jaren Jackson Jr."), playerKey("Jaren Jackson"));
    assert.equal(playerKey("Nikola Jokić"), playerKey("Nikola Jokic"));
    assert.equal(playerKey("Karl-Anthony Towns"), "karl anthony towns");
    assert.equal(playerKey("Jrue Holiday"), "jrue holiday");
    assert.notEqual(playerKey("Jalen Williams"), playerKey("Jaylin Williams"));
  });

  it("reads OddsPapi's last-name-first", () => {
    assert.equal(flipName("Poeltl, Jakob"), "Jakob Poeltl");
    assert.equal(playerKey(flipName("Jackson Jr., Jaren")), playerKey("Jaren Jackson Jr."));
    assert.equal(flipName("Nene"), "Nene");
  });

  it("keys stats the way the desk does", () => {
    assert.equal(extraKey("nba", "LeBron James", "Pts+Rebs+Asts"), extraKey("NBA", "Lebron James", "pts rebs asts"));
    assert.equal(extraKey("NHL", "A", "Blocked Shots"), extraKey("NHL", "A", "Blocks"));
  });
});

// A trimmed SportsGameOdds event in the shape the API returns.
function sgoEvent(odds: Record<string, unknown>, status: Record<string, unknown> = {}) {
  return {
    eventID: "E1",
    status: { startsAt: START, started: false, cancelled: false, ...status },
    players: { LEBRON_JAMES_1_NBA: { name: "LeBron James" }, CONNOR_MCDAVID_1_NHL: { firstName: "Connor", lastName: "McDavid" } },
    odds,
  };
}
const book = (odds: string, overUnder?: string, extra: Record<string, unknown> = {}) => ({
  odds,
  ...(overUnder ? { overUnder } : {}),
  available: true,
  lastUpdatedAt: "2026-12-14T17:00:00.000Z",
  ...extra,
});

describe("SportsGameOdds", () => {
  it("pairs each book's over and under at the same number", () => {
    const ev = sgoEvent({
      "points-LEBRON_JAMES_1_NBA-game-ou-over": {
        oddID: "points-LEBRON_JAMES_1_NBA-game-ou-over",
        opposingOddID: "points-LEBRON_JAMES_1_NBA-game-ou-under",
        statID: "points",
        periodID: "game",
        betTypeID: "ou",
        sideID: "over",
        playerID: "LEBRON_JAMES_1_NBA",
        byBookmaker: {
          draftkings: book("-115", "24.5"),
          fanduel: book("-110", "24.5", { lastUpdatedAt: "2026-12-14T17:30:00.000Z" }),
          espnbet: book("-120", "23.5"), // under quoted at another number below
          betmgm: book("-110", "24.5", { available: false }),
          pinnaclex: book("-105", "24.5"), // not a book the desk reads
        },
      },
      "points-LEBRON_JAMES_1_NBA-game-ou-under": {
        statID: "points",
        periodID: "game",
        betTypeID: "ou",
        sideID: "under",
        playerID: "LEBRON_JAMES_1_NBA",
        byBookmaker: {
          draftkings: book("-105", "24.5"),
          fanduel: book("-110", "24.5"),
          espnbet: book("+100", "24.5"),
          betmgm: book("-110", "24.5"),
          pinnaclex: book("-115", "24.5"),
        },
      },
      "points-LEBRON_JAMES_1_NBA-1q-ou-over": {
        statID: "points",
        periodID: "1q",
        betTypeID: "ou",
        sideID: "over",
        playerID: "LEBRON_JAMES_1_NBA",
        byBookmaker: { draftkings: book("-110", "6.5") },
      },
    });
    const props = sgoEventProps(ev, "NBA", "basketball");
    assert.equal(props.length, 1);
    const p = props[0]!;
    assert.equal(p.player, "LeBron James");
    assert.equal(p.stat, "points");
    assert.equal(p.startsAt, START);
    assert.deepEqual(p.prices.map((x) => x.book).sort(), ["draftkings", "fanduel"]);
    const dk = p.prices.find((x) => x.book === "draftkings")!;
    assert.equal(dk.line, 24.5);
    assert.ok(Math.abs(dk.over - americanToDecimal(-115)) < 1e-9);
    assert.ok(Math.abs(dk.under - americanToDecimal(-105)) < 1e-9);
    assert.equal(p.prices.find((x) => x.book === "fanduel")!.changedAt, "2026-12-14T17:30:00.000Z");
  });

  it("reads hockey goals (its 'points') and 'any goal' as More/Less 0.5", () => {
    const ev = sgoEvent({
      "points-CONNOR_MCDAVID_1_NHL-game-yn-yes": {
        oddID: "points-CONNOR_MCDAVID_1_NHL-game-yn-yes",
        statID: "points",
        periodID: "game",
        betTypeID: "yn",
        sideID: "yes",
        playerID: "CONNOR_MCDAVID_1_NHL",
        byBookmaker: { draftkings: book("+120") },
      },
      "points-CONNOR_MCDAVID_1_NHL-game-yn-no": {
        statID: "points",
        periodID: "game",
        betTypeID: "yn",
        sideID: "no",
        playerID: "CONNOR_MCDAVID_1_NHL",
        byBookmaker: { draftkings: book("-150") },
      },
      "goals+assists-CONNOR_MCDAVID_1_NHL-game-ou-over": {
        opposingOddID: "goals+assists-CONNOR_MCDAVID_1_NHL-game-ou-under",
        statID: "goals+assists",
        periodID: "game",
        betTypeID: "ou",
        sideID: "over",
        playerID: "CONNOR_MCDAVID_1_NHL",
        byBookmaker: { fanduel: book("-140", "1.5") },
      },
      "goals+assists-CONNOR_MCDAVID_1_NHL-game-ou-under": {
        statID: "goals+assists",
        periodID: "game",
        betTypeID: "ou",
        sideID: "under",
        playerID: "CONNOR_MCDAVID_1_NHL",
        byBookmaker: { fanduel: book("+110", "1.5") },
      },
    });
    const props = sgoEventProps(ev, "NHL", "hockey");
    const goals = props.find((p) => p.stat === "goals")!;
    assert.equal(goals.player, "Connor McDavid");
    assert.equal(goals.prices[0]!.line, 0.5);
    assert.ok(Math.abs(goals.prices[0]!.over - americanToDecimal(120)) < 1e-9);
    assert.equal(props.find((p) => p.stat === "points")!.prices[0]!.line, 1.5);
  });

  it("skips games already under way", () => {
    const ev = sgoEvent({}, { started: true });
    assert.deepEqual(sgoEventProps(ev, "NBA", "basketball"), []);
  });

  it("asks only for full-game player props", () => {
    const ids = sgoOddIds("hockey");
    assert.ok(ids.includes("points-PLAYER_ID-game-ou-over"));
    assert.ok(ids.includes("points-PLAYER_ID-game-yn-yes"));
    assert.ok(ids.every((id) => id.includes("-PLAYER_ID-game-")));
  });
});

describe("OddsPapi", () => {
  const catalogue = compactCatalogue([
    {
      marketId: 111688,
      marketType: "playertotals-points",
      playerProp: true,
      sportId: 11,
      handicap: 9.5,
      period: "result",
      outcomes: [
        { outcomeId: 111688, outcomeName: "Over" },
        { outcomeId: 111689, outcomeName: "Under" },
      ],
    },
    // First-quarter and team markets are left out.
    { marketId: 5, marketType: "playertotals-points", playerProp: true, sportId: 11, handicap: 2.5, period: "p1", outcomes: [] },
    { marketId: 6, marketType: "totals", playerProp: false, sportId: 11, handicap: 220.5, period: "result", outcomes: [] },
  ]);

  it("keeps only full-game player props it maps", () => {
    assert.deepEqual(Object.keys(catalogue.markets), ["111688"]);
    assert.deepEqual(catalogue.markets["111688"]!.sides, { "111688": "over", "111689": "under" });
    assert.equal(catalogue.maxId, 111688);
  });

  const fixture = (startTime: string, players: Record<string, { o?: number; u?: number; active?: boolean }>) => ({
    fixtureId: "F1",
    tournamentId: 132,
    startTime,
    bookmakerOdds: {
      pinnacle: {
        bookmakerIsActive: true,
        markets: {
          "111688": {
            outcomes: {
              "111688": {
                players: Object.fromEntries(
                  Object.entries(players).map(([id, p]) => [id, { playerName: id, price: p.o, active: p.active ?? true, changedAt: "2026-12-14T16:00:00Z" }]),
                ),
              },
              "111689": {
                players: Object.fromEntries(
                  Object.entries(players).map(([id, p]) => [id, { playerName: id, price: p.u, active: p.active ?? true, changedAt: "2026-12-14T16:30:00Z" }]),
                ),
              },
            },
          },
          "999": { outcomes: {} },
          "200000": { outcomes: {} },
        },
      },
    },
  });

  it("pairs Over and Under per player and flips the name", () => {
    const res = oddsPapiProps(
      [fixture(START, { "Poeltl, Jakob": { o: 1.9, u: 1.95 }, "Old, Line": { o: 1.9, u: 1.9, active: false }, "One, Side": { o: 1.8 } })],
      catalogue,
      "pinnacle",
      NOW,
    );
    assert.equal(res.props.length, 1);
    const p = res.props[0]!;
    assert.equal(p.league, "NBA");
    assert.equal(p.player, "Jakob Poeltl");
    assert.equal(p.stat, "points");
    assert.deepEqual(p.prices, [{ book: "pinnacle", line: 9.5, over: 1.9, under: 1.95, changedAt: "2026-12-14T16:30:00Z" }]);
    // 999 is a market the desk doesn't map; 200000 is newer than the list.
    assert.equal(res.newMarkets, 1);
  });

  it("skips fixtures that have started", () => {
    const res = oddsPapiProps([fixture("2026-12-14T17:00:00Z", { "Poeltl, Jakob": { o: 1.9, u: 1.95 } })], catalogue, "pinnacle", NOW);
    assert.equal(res.props.length, 0);
  });
});

const price = (book: string, line: number, over: number, under: number, fetchedAt = "2026-12-14T17:40:00.000Z"): SourcedPrice => ({
  book,
  line,
  over,
  under,
  changedAt: null,
  source: book === "pinnacle" ? "oddspapi" : "sgo",
  fetchedAt,
});

describe("finding prices", () => {
  const feed = (fetchedAt: string, startsAt: string, prices: ExtraFeed["props"][number]["prices"]): ExtraFeed => ({
    source: "sgo",
    league: "NBA",
    fetchedAt,
    props: [{ league: "NBA", player: "LeBron James", stat: "points", startsAt, prices }],
  });

  it("keeps a read usable for a third of the time left, 30 minutes to 3 hours", () => {
    assert.equal(usableFor(NOW, NOW + 12 * H), 3 * H);
    assert.equal(usableFor(NOW, NOW + 30 * 60_000), 30 * 60_000);
    assert.equal(usableFor(NOW, NOW + 3 * H), H);
    assert.equal(usableFor(NOW, null), 3 * H);
  });

  it("drops reads too old for their game, and games under way", () => {
    const fresh = feed("2026-12-14T17:30:00.000Z", START, [{ book: "draftkings", line: 24.5, over: 1.9, under: 1.9, changedAt: null }]);
    const old = feed("2026-12-14T14:00:00.000Z", START, [{ book: "fanduel", line: 24.5, over: 1.9, under: 1.9, changedAt: null }]);
    const live = feed("2026-12-14T17:30:00.000Z", "2026-12-14T17:00:00.000Z", [{ book: "caesars", line: 24.5, over: 1.9, under: 1.9, changedAt: null }]);
    const index = indexFeeds([fresh, old, live], NOW);
    const got = findPrices(index, { league: "NBA", player: "Lebron James", stat: "Points", startsAt: START });
    assert.deepEqual(got.map((p) => p.book), ["draftkings"]);
  });

  it("takes the game nearest the line's start, newest read per book and number", () => {
    const tomorrow = "2026-12-16T00:00:00.000Z";
    const a = feed("2026-12-14T17:30:00.000Z", START, [{ book: "draftkings", line: 24.5, over: 1.8, under: 2.0, changedAt: null }]);
    const b = feed("2026-12-14T17:50:00.000Z", START, [{ book: "draftkings", line: 24.5, over: 1.9, under: 1.9, changedAt: null }]);
    const c = feed("2026-12-14T17:50:00.000Z", tomorrow, [{ book: "fanduel", line: 26.5, over: 1.9, under: 1.9, changedAt: null }]);
    const index = indexFeeds([a, b, c], NOW);
    const got = findPrices(index, { league: "NBA", player: "LeBron James", stat: "Points", startsAt: START });
    assert.equal(got.length, 1);
    assert.equal(got[0]!.over, 1.9);
    // Without a start time it's only safe when every read is one game.
    assert.deepEqual(findPrices(index, { league: "NBA", player: "LeBron James", stat: "Points", startsAt: null }), []);
  });
});

describe("pricing a cheat-sheet line", () => {
  const row = (over: Partial<CheatRow> = {}): CheatRow => ({
    section: "priced",
    adjustedPayout: false,
    league: "NBA",
    player: "LeBron James",
    team: "LAL",
    opponent: "BOS",
    startsAt: START,
    stat: "Points",
    line: 24.5,
    tier: "standard",
    side: "over",
    fair: 0.55,
    books: ["fanduel"],
    lastGames: 10,
    lastHits: 6,
    ...over,
  });
  const fairOver = (o: number, u: number) => devig([1 / o, 1 / u], "power")[0]!;

  it("prices exactly the line, without interpolating", () => {
    const prices = [price("draftkings", 23.5, 1.8, 2.0), price("draftkings", 25.5, 2.1, 1.75)];
    assert.equal(extraFair(prices, 24.5), null);
    assert.deepEqual(withExtraBooks(row(), prices), row());
  });

  it("averages the sheet with the extra books in log-odds, by weight, never counting a book twice", () => {
    const prices = [price("draftkings", 24.5, 1.8, 2.05), price("pinnacle", 24.5, 1.85, 2.02), price("fanduel", 24.5, 1.5, 2.6)];
    const r = withExtraBooks(row(), prices);
    const dk = fairOver(1.8, 2.05);
    const pin = fairOver(1.85, 2.02);
    const extraOver = invLogit((2 * logit(dk) + 3 * logit(pin)) / 5);
    const want = invLogit((2 * logit(0.55) + 5 * logit(extraOver)) / 7);
    assert.ok(Math.abs(r.fair! - want) < 1e-9);
    assert.equal(r.side, "over");
    assert.deepEqual(r.books, ["fanduel", "draftkings", "pinnacle"]);
    assert.equal(r.sheetFair, 0.55);
    assert.ok(Math.abs(r.extra!.fair - extraOver) < 1e-9);
    assert.deepEqual(r.extra!.books, ["draftkings", "pinnacle"]);
    // The sheet's own time still stands for a line it priced.
    assert.equal(r.pricesAsOf, undefined);
  });

  it("switches a standard line to the side the combined price favours", () => {
    const prices = [price("pinnacle", 24.5, 2.3, 1.62), price("draftkings", 24.5, 2.25, 1.65)];
    const r = withExtraBooks(row({ fair: 0.52 }), prices);
    assert.equal(r.side, "under");
    assert.ok(r.fair! > 0.5);
    assert.equal(r.sheetFair, 0.48);
    assert.ok(r.extra!.fair > 0.5);
    assert.equal(r.lastHits, 4);
  });

  it("keeps More on goblins and demons", () => {
    const prices = [price("pinnacle", 24.5, 2.3, 1.62)];
    const r = withExtraBooks(row({ tier: "demon", fair: null, books: [] }), prices);
    assert.equal(r.side, "over");
    assert.ok(r.fair! < 0.5);
  });

  it("prices a line the sheet left unpriced, with the extra books' read time", () => {
    const prices = [price("draftkings", 24.5, 1.8, 2.05, "2026-12-14T17:20:00.000Z"), price("pinnacle", 24.5, 1.85, 2.02)];
    const r = withExtraBooks(row({ fair: null, books: [] }), prices);
    assert.ok(r.fair! > 0.5);
    assert.equal(r.sheetFair, null);
    assert.equal(r.pricesAsOf, "2026-12-14T17:20:00.000Z");
    assert.equal(r.extra!.asOf, "2026-12-14T17:20:00.000Z");
  });

  it("uses your venue weights and de-vig method", () => {
    const prices = [price("draftkings", 24.5, 1.8, 2.05, "2026-12-14T17:20:00.000Z"), price("pinnacle", 24.5, 1.85, 2.02)];
    // The sheet's only book weighted 0: the extra books alone price the line, at their read time.
    const off = withExtraBooks(row(), prices, { weights: { ...DEFAULT_SETTINGS.bookWeights, fanduel: 0 } });
    assert.ok(Math.abs(off.fair! - off.extra!.fair) < 1e-12);
    assert.deepEqual(off.books, ["draftkings", "pinnacle"]);
    assert.equal(off.sheetFair, 0.55);
    assert.equal(off.pricesAsOf, "2026-12-14T17:20:00.000Z");
    // An extra book weighted 0 is left out.
    const noPin = withExtraBooks(row(), prices, { weights: { ...DEFAULT_SETTINGS.bookWeights, pinnacle: 0 } });
    assert.deepEqual(noPin.extra!.books, ["draftkings"]);
    // Every extra book weighted 0: nothing changes.
    assert.deepEqual(withExtraBooks(row(), prices, { weights: { ...DEFAULT_SETTINGS.bookWeights, pinnacle: 0, draftkings: 0 } }), row());
    // The de-vig method is yours too.
    assert.notEqual(withExtraBooks(row(), prices, { method: "additive" }).extra!.fair, withExtraBooks(row(), prices).extra!.fair);
  });
});

describe("adding books to a board row", () => {
  const boardRow = (books: string[]): PropRow => ({
    id: "r1",
    league: "NBA",
    player: "LeBron James",
    team: "LAL",
    opponent: "BOS",
    stat: "Points",
    period: "game",
    line: 24.5,
    tier: "standard",
    canMore: true,
    canLess: true,
    startsAt: START,
    observedAt: null,
    fixtureId: null,
    playerId: null,
    matched: true,
    unmatchedReason: null,
    quotes: books.flatMap((book) =>
      (["over", "under"] as const).map((side) => ({
        book,
        side,
        line: 24.5,
        sameLine: true,
        american: -110,
        decimal: 1.91,
        contract: null,
        implied: 0.524,
        stale: false,
        observedAt: "2026-12-14T17:30:00.000Z",
      })),
    ),
    api: { noVig: null, novigFair: null },
  });

  it("adds both sides of each new book, leaving the API's own books alone", () => {
    const r = withExtraQuotes(boardRow(["fanduel"]), [price("fanduel", 24.5, 1.8, 2.05), price("pinnacle", 23.5, 1.85, 2.02, "2026-12-14T17:20:00.000Z")]);
    assert.equal(r.quotes.filter((q) => q.book === "fanduel").length, 2);
    const pin = r.quotes.filter((q) => q.book === "pinnacle");
    assert.deepEqual(
      pin.map((q) => [q.side, q.line, q.sameLine, q.decimal, q.observedAt]),
      [
        ["over", 23.5, false, 1.85, "2026-12-14T17:20:00.000Z"],
        ["under", 23.5, false, 2.02, "2026-12-14T17:20:00.000Z"],
      ],
    );
    const same = boardRow(["fanduel"]);
    assert.equal(withExtraQuotes(same, [price("fanduel", 24.5, 1.8, 2.05)]), same);
  });

  it("counts them toward fair value but never offers them as straight bets", () => {
    // Pinnacle at 2.6 on More against FanDuel's 1.91/1.91 would be a big "edge" if it were bettable.
    const row = withExtraQuotes(boardRow(["fanduel"]), [price("pinnacle", 24.5, 2.6, 1.5)]);
    assert.ok(row.quotes.filter((q) => q.book === "pinnacle").every((q) => q.via === "oddspapi"));
    const priced = priceRow(row, DEFAULT_SETTINGS, FALLBACK_PAYOUTS, Date.parse(START) - 3600_000);
    assert.ok(priced.fair!.books.includes("pinnacle"));
    assert.ok(priced.opportunities.length > 0);
    assert.equal(priced.opportunities.filter((o) => o.quote.book === "pinnacle").length, 0);
  });
});

describe("pacing reads", () => {
  const base = {
    now: NOW,
    fetchedAt: NOW - 2 * H,
    firstStart: NOW + 6 * H,
    remaining: 2000,
    spentToday: 0,
    resetsAt: Date.parse("2027-01-01T00:00:00.000Z"),
    cost: 15,
  };

  it("reads when the last read stops being usable for the next game", () => {
    assert.equal(nextReadAt(base), base.fetchedAt + usableFor(base.fetchedAt, base.firstStart));
    assert.equal(nextReadAt({ ...base, fetchedAt: null }), NOW);
    // Close to the start a read holds for 30 minutes, and reads are never closer than MIN_GAP_MS.
    assert.equal(nextReadAt({ ...base, firstStart: NOW + 40 * 60_000, fetchedAt: NOW - 5 * 60_000 }), NOW + 25 * 60_000);
    assert.ok(MIN_GAP_MS <= 30 * 60_000);
  });

  it("stops when nothing is coming up or the allowance is spent", () => {
    assert.equal(nextReadAt({ ...base, firstStart: null }), null);
    assert.equal(nextReadAt({ ...base, firstStart: NOW - 1 }), null);
    assert.equal(nextReadAt({ ...base, remaining: 10 }), null);
    // 2000 left over ~17 days is ~115 a day.
    assert.equal(nextReadAt({ ...base, spentToday: 110 }), null);
    assert.notEqual(nextReadAt({ ...base, spentToday: 60 }), null);
    // Unknown usage never blocks.
    assert.notEqual(nextReadAt({ ...base, remaining: null }), null);
  });
});
