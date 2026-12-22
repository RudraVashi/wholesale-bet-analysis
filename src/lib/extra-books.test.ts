import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  againNow,
  compactCatalogue,
  extraKey,
  findPrices,
  flipName,
  gamesAgain,
  indexFeeds,
  MIN_GAP_MS,
  nextReadAt,
  CLOSE_MS,
  oddsPapiProps,
  openedPrice,
  playerKey,
  pricesSince,
  priceSheetRow,
  quotedRow,
  sgoEventProps,
  sgoFinishedProps,
  sgoOddIds,
  usableFor,
  withExtraQuotes,
  type ExtraFeed,
  type SourcedPrice,
} from "@/lib/extra-books";
import { americanToDecimal, invLogit, logit } from "@/lib/pricing/odds";
import { devig } from "@/lib/pricing/devig";
import { moveChance, spreadFor } from "@/lib/pricing/move";
import { FALLBACK_PAYOUTS } from "@/lib/pricing/pickem";
import { priceRow } from "@/lib/pricing/price-row";
import { EARLY_KEEPS, kept, leaning, sheetAlt, sheetCounted } from "@/lib/pricing/trust";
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

  const points = (side: "over" | "under", byBookmaker: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
    oddID: `points-LEBRON_JAMES_1_NBA-game-ou-${side}`,
    opposingOddID: `points-LEBRON_JAMES_1_NBA-game-ou-${side === "over" ? "under" : "over"}`,
    statID: "points",
    periodID: "game",
    betTypeID: "ou",
    sideID: side,
    playerID: "LEBRON_JAMES_1_NBA",
    byBookmaker,
    ...extra,
  });

  it("keeps each book's own opening number next to its price now", () => {
    const ev = sgoEvent({
      o: points("over", {
        draftkings: book("-115", "26.5", { openOdds: "-110", openOverUnder: "24.5" }),
        fanduel: book("-110", "26.5", { openOdds: "-110", openOverUnder: "24.5" }), // the under opened at another number
        caesars: book("-110", "26.5"),
      }),
      "points-LEBRON_JAMES_1_NBA-game-ou-under": points("under", {
        draftkings: book("-105", "26.5", { openOdds: "-110", openOverUnder: "24.5" }),
        fanduel: book("-110", "26.5", { openOdds: "-110", openOverUnder: "25.5" }),
        caesars: book("-110", "26.5"),
      }),
    });
    const [p] = sgoEventProps(ev, "NBA", "basketball");
    const by = new Map(p!.prices.map((x) => [x.book, x]));
    assert.equal(by.get("draftkings")!.line, 26.5);
    assert.equal(by.get("draftkings")!.open!.line, 24.5);
    assert.ok(Math.abs(by.get("draftkings")!.open!.over - americanToDecimal(-110)) < 1e-9);
    assert.equal(by.get("fanduel")!.open, undefined);
    assert.equal(by.get("caesars")!.open, undefined);
  });

  it("reads a finished game's closing prices and the player's number, leaving out players who sat", () => {
    const closed = (line: string, odds = "-110") => ({ closeOdds: odds, closeOverUnder: line, openOdds: "-110", openOverUnder: "24.5", odds: "+900", overUnder: "40.5", available: false });
    const ev = (score: number | null, minutesPlayed = 34) => ({
      ...sgoEvent(
        {
          o: points("over", { draftkings: closed("26.5", "-120"), fanduel: closed("25.5") }, { score }),
          "points-LEBRON_JAMES_1_NBA-game-ou-under": points("under", { draftkings: closed("26.5", "+100"), fanduel: closed("25.5") }),
        },
        { started: true, ended: true },
      ),
      results: { game: { LEBRON_JAMES_1_NBA: { minutesPlayed } } },
    });
    const [p] = sgoFinishedProps(ev(29), "NBA", "basketball");
    assert.equal(p!.score, 29);
    assert.deepEqual(p!.prices.map((x) => [x.book, x.line, x.open?.line]), [
      ["draftkings", 26.5, 24.5],
      ["fanduel", 25.5, 24.5],
    ]);
    assert.equal("playerID" in p!, false);
    assert.deepEqual(sgoFinishedProps(ev(0, 0), "NBA", "basketball"), []);
    assert.deepEqual(sgoFinishedProps(ev(null), "NBA", "basketball"), []);
    // Live reads still refuse a game that's over.
    assert.deepEqual(sgoEventProps(ev(29), "NBA", "basketball"), []);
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
    ...over,
  });
  const fairOver = (o: number, u: number) => devig([1 / o, 1 / u], "power")[0]!;

  it("lets the sportsbooks alone set the chance, and keeps the sheet's only to compare", () => {
    const prices = [price("draftkings", 24.5, 1.8, 2.05), price("pinnacle", 24.5, 1.85, 2.02, "2026-12-14T17:20:00.000Z")];
    const r = priceSheetRow(row({ fair: 0.7 }), prices);
    const want = invLogit((2 * logit(fairOver(1.8, 2.05)) + 3 * logit(fairOver(1.85, 2.02))) / 5);
    assert.ok(Math.abs(r.fair! - want) < 1e-9);
    assert.equal(r.basis, "books");
    assert.deepEqual(r.books.sort(), ["draftkings", "pinnacle"]);
    assert.equal(r.sheetFair, 0.7);
    assert.ok(r.counted! < r.fair! && r.counted! > r.fair! - 0.02, `counted ${r.counted}`);
    assert.deepEqual([r.extra!.number, r.extra!.moved], [24.5, false]);
    // As old as the older read behind it.
    assert.equal(r.pricesAsOf, "2026-12-14T17:20:00.000Z");
  });

  it("counts less of a price read long before the game", () => {
    const priced = (at: string) => priceSheetRow(row(), [price("draftkings", 24.5, 1.6, 2.4, at), price("fanduel", 24.5, 1.6, 2.4, at)]);
    const day = priced("2026-12-14T16:00:00.000Z");
    const late = priced("2026-12-14T23:45:00.000Z");
    assert.equal(late.kept, undefined);
    assert.equal(day.kept, kept({ league: "NBA", startsAt: START, at: "2026-12-14T16:00:00.000Z", books: 2 }));
    assert.ok(Math.abs(day.counted! - leaning(late.counted!, day.kept!)) < 1e-9);
    // The market's own chance is what it is.
    assert.equal(day.fair, late.fair);
  });

  it("counts about a quarter of a chance only the sheet gives", () => {
    const r = priceSheetRow(row({ fair: 0.6 }), []);
    assert.equal(r.basis, "sheet");
    assert.equal(r.fair, 0.6);
    assert.ok(Math.abs(r.counted! - sheetCounted(0.6)) < 1e-12);
    assert.ok(r.counted! > 0.52 && r.counted! < 0.53, `counted ${r.counted}`);
    assert.equal(r.extra, undefined);
    // What it has learned since replaces the shipped share.
    assert.ok(Math.abs(priceSheetRow(row({ fair: 0.6 }), [], { sheetLean: 0 }).counted! - 0.5) < 1e-12);
    // The sheet's goblin and demon chances hold up, a little further from 50% than it says: it splits a book's margin evenly.
    const goblin = priceSheetRow(row({ tier: "goblin", line: 19.5, fair: 0.78 }), []);
    assert.equal(goblin.counted, goblin.fair);
    assert.equal(goblin.fair, sheetAlt(0.78));
    assert.ok(goblin.fair! > 0.79 && goblin.fair! < 0.81, `${goblin.fair}`);
    assert.ok(sheetAlt(0.2) < 0.2);
    assert.equal(priceSheetRow(row({ fair: null, books: [] }), []).basis, undefined);
  });

  it("moves prices at another number to PrizePicks'", () => {
    const prices = [price("draftkings", 26.5, 1.91, 1.91), price("fanduel", 26.5, 1.91, 1.91)];
    const r = priceSheetRow(row({ fair: null, books: [] }), prices);
    const want = moveChance(26.5, 0.5, 24.5, spreadFor("NBA", "Points")!);
    assert.ok(want > 0.55 && want < 0.62);
    assert.ok(Math.abs(r.fair! - want) < 1e-9);
    assert.deepEqual([r.side, r.basis, r.extra!.number, r.extra!.moved], ["over", "books", 26.5, true]);
    assert.equal(r.sheetFair, null);
    // Your Settings switch turns that off, and so does a stat with no tested spread.
    assert.equal(priceSheetRow(row(), prices, { allowInterpolation: false }).basis, "sheet");
    assert.equal(priceSheetRow(row({ league: "CFB" }), prices).basis, "sheet");
  });

  it("switches a standard line to the side the books favour, and keeps More on goblins and demons", () => {
    const prices = [price("pinnacle", 24.5, 2.3, 1.62), price("draftkings", 24.5, 2.25, 1.65)];
    const r = priceSheetRow(row({ fair: 0.52 }), prices);
    assert.equal(r.side, "under");
    assert.ok(r.fair! > 0.5);
    assert.ok(Math.abs(r.sheetFair! - 0.48) < 1e-12);
    const demon = priceSheetRow(row({ tier: "demon", fair: null, books: [] }), prices);
    assert.equal(demon.side, "over");
    assert.ok(demon.fair! < 0.5);
    assert.equal(demon.counted, demon.fair);
  });

  it("doesn't believe a book or two putting a standard line past 80%", () => {
    const odd = [price("draftkings", 24.5, 1.1, 7), price("fanduel", 24.5, 1.11, 6.8)];
    assert.equal(priceSheetRow(row(), odd).basis, "sheet");
    // On a goblin that's an ordinary price.
    assert.equal(priceSheetRow(row({ tier: "goblin" }), odd).basis, "books");
  });

  it("uses your venue weights and de-vig method", () => {
    const prices = [price("draftkings", 24.5, 1.7, 2.2), price("pinnacle", 24.5, 1.85, 2.02)];
    const noPin = priceSheetRow(row(), prices, { weights: { ...DEFAULT_SETTINGS.bookWeights, pinnacle: 0 } });
    assert.deepEqual(noPin.books, ["draftkings"]);
    assert.equal(priceSheetRow(row(), prices, { weights: { ...DEFAULT_SETTINGS.bookWeights, pinnacle: 0, draftkings: 0 } }).basis, "sheet");
    assert.notEqual(priceSheetRow(row(), prices, { method: "additive" }).fair, priceSheetRow(row(), prices).fair);
  });

  it("says where the books opened, at PrizePicks' number", () => {
    const opened = (p: SourcedPrice, line: number): SourcedPrice => ({ ...p, open: { line, over: 1.91, under: 1.91 } });
    const spread = spreadFor("NBA", "Points");
    const moved = [opened(price("draftkings", 26.5, 1.91, 1.91), 24.5), opened(price("fanduel", 26.5, 1.91, 1.91), 24.5)];
    const o = openedPrice(moved, 24.5, { spread })!;
    assert.deepEqual([o.from, o.to], [24.5, 26.5]);
    assert.ok(Math.abs(o.over - 0.5) < 1e-9 && o.now > 0.55);
    assert.deepEqual(priceSheetRow(row(), moved).extra!.opened, o);
    // Like with like: a book whose opening isn't known stays out of both sides of the comparison.
    const mixed = openedPrice([...moved, price("caesars", 28.5, 1.91, 1.91)], 24.5, { spread })!;
    assert.deepEqual(mixed, o);
    assert.equal(openedPrice([price("draftkings", 26.5, 1.91, 1.91)], 24.5, { spread }), null);
    // A stand-in "opening" number far from today's isn't a move.
    assert.equal(openedPrice([opened(price("draftkings", 26.5, 1.91, 1.91), 0.5)], 24.5, { spread }), null);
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
    const priced = priceRow(row, DEFAULT_SETTINGS, FALLBACK_PAYOUTS, NOW);
    assert.ok(priced.fair!.books.includes("pinnacle"));
    assert.ok(priced.opportunities.length > 0);
    assert.equal(priced.opportunities.filter((o) => o.quote.book === "pinnacle").length, 0);
  });

  it("stops counting a read once it's too old for the game", () => {
    // Read at 17:40 for a midnight start: usable for a third of the 6h20m left, so until about 19:47.
    const row = withExtraQuotes(boardRow(["fanduel"]), [price("pinnacle", 24.5, 2.0, 1.85)]);
    assert.ok(row.quotes.filter((q) => q.book === "pinnacle").every((q) => q.confirmedAt === "2026-12-14T17:40:00.000Z"));
    assert.ok(priceRow(row, DEFAULT_SETTINGS, FALLBACK_PAYOUTS, NOW).fair!.books.includes("pinnacle"));
    const later = priceRow(row, DEFAULT_SETTINGS, FALLBACK_PAYOUTS, Date.parse(START) - H);
    assert.deepEqual(later.fair!.books, ["fanduel"]);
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
    // 2000 left over ~17 days is ~115 a day, and a busy day may use half as much again.
    assert.equal(nextReadAt({ ...base, spentToday: 180 }), null);
    assert.notEqual(nextReadAt({ ...base, spentToday: 130 }), null);
    // Never past what's left of the month.
    assert.equal(nextReadAt({ ...base, remaining: 14, resetsAt: NOW + H }), null);
    // Unknown usage never blocks.
    assert.notEqual(nextReadAt({ ...base, remaining: null }), null);
  });

  it("keeps half of the day's share for the last two hours before the games", () => {
    const twoHoursBefore = base.firstStart - CLOSE_MS;
    // About 115 a day: 60 spent is past half, so the next one waits, though the last has run out.
    const run = { ...base, fetchedAt: NOW - 4 * H, spentToday: 60 };
    assert.equal(nextReadAt(run), twoHoursBefore);
    assert.equal(nextReadAt({ ...run, fetchedAt: null }), twoHoursBefore);
    assert.ok(nextReadAt({ ...run, spentToday: 20 })! <= NOW);
    // Then it may use the rest.
    assert.ok(nextReadAt({ ...run, now: twoHoursBefore })! <= twoHoursBefore);
    assert.equal(nextReadAt({ ...run, now: twoHoursBefore, spentToday: 180 }), null);
  });
});

describe("a number newer than the prices", () => {
  // As on the night of Dec 21, 2026: the sportsbooks read at :40, a player's lines cut at :54 on news.
  const READ = "2026-12-14T17:40:00.000Z";
  const UP = "2026-12-14T17:54:00.000Z";
  const FOUR = ["draftkings", "fanduel", "caesars", "betmgm"];
  const books = (names: string[], line: number, at = READ) => names.map((b) => price(b, line, 1.91, 1.91, at));
  const listed = (over: Partial<CheatRow> = {}): CheatRow => ({
    section: "board",
    adjustedPayout: null,
    league: "NBA",
    player: "Brandon Ingram",
    team: "LAC",
    opponent: "DEN",
    startsAt: START,
    stat: "Points",
    line: 16.5,
    tier: "standard",
    side: "over",
    fair: null,
    books: [],
    since: UP,
    ...over,
  });

  it("goes by the prices from after it went up, once four sportsbooks have one", () => {
    const [old, fresh] = [books(["pinnacle", ...FOUR], 19.5), books(FOUR, 16.5, "2026-12-14T17:56:00.000Z")];
    const got = pricesSince([...old, ...fresh], UP, "NBA");
    assert.deepEqual([got.prices, got.early], [fresh, false]);
    const three = pricesSince([...old, ...fresh.slice(1)], UP, "NBA");
    assert.deepEqual([three.prices.length, three.early], [8, true]);
    // Tennis has two to go by.
    assert.equal(pricesSince([...old, ...fresh.slice(2)], UP, "TENNIS").early, false);
    // An exchange nobody trades on isn't one of them.
    assert.equal(pricesSince([...old, ...fresh.slice(1), ...books(["polymarket"], 16.5, UP)], UP, "NBA").early, true);
  });

  it("takes them all when the number isn't any newer, or nobody knows", () => {
    const all = books(FOUR, 19.5);
    for (const since of [undefined, null, "2026-12-14T12:00:00.000Z", "2026-12-14T17:42:00.000Z"]) assert.deepEqual(pricesSince(all, since, "NBA"), { prices: all, quotes: [], early: false });
    assert.equal(pricesSince([], UP, "NBA").early, false);
  });

  it("knows a price by when its source last checked it, or by the read where it only says when it changed", () => {
    const checked = (book: string, changedAt: string) => ({ ...price(book, 16.5, 1.91, 1.91, "2026-12-14T17:56:00.000Z"), changedAt });
    // Taken off the board before the news, and still in the answer.
    assert.equal(pricesSince(FOUR.map((b) => checked(b, "2026-12-14T17:20:00.000Z")), UP, "NBA").early, true);
    assert.equal(pricesSince(FOUR.map((b) => checked(b, "2026-12-14T17:55:30.000Z")), UP, "NBA").early, false);
    // Pinnacle's price is hours old and still stands.
    const three = FOUR.slice(1).map((b) => checked(b, "2026-12-14T17:55:30.000Z"));
    assert.equal(pricesSince([...three, checked("pinnacle", "2026-12-14T09:00:00.000Z")], UP, "NBA").early, false);
  });

  it("counts half of what old prices say, until there are new ones", () => {
    const old = priceSheetRow(listed(), books(FOUR, 19.5));
    const known = priceSheetRow(listed({ since: READ }), books(FOUR, 19.5));
    assert.deepEqual([old.early, known.early], [true, undefined]);
    assert.equal(old.fair, known.fair);
    assert.ok(known.counted! > 0.6, "it looked like a very good pick");
    assert.ok(Math.abs(logit(old.counted!) - EARLY_KEEPS * logit(known.counted!)) < 1e-9);
    // Two minutes later the sportsbooks have the new number too, and there's nothing in it.
    const now = priceSheetRow(listed(), [...books(["pinnacle"], 19.5), ...books(FOUR, 16.5, "2026-12-14T17:56:00.000Z")]);
    assert.deepEqual([now.early, now.extra!.books, now.pricesAsOf], [undefined, FOUR, "2026-12-14T17:56:00.000Z"]);
    assert.ok(Math.abs(now.counted! - 0.5) < 1e-9);
    // A goblin sits away from the books' number on purpose, and there's no telling what it pays.
    assert.equal(priceSheetRow(listed({ tier: "goblin", line: 12.5 }), books(FOUR, 19.5)).early, undefined);
  });

  it("dates a page read from PrizePicks alone by when it was read, and one with its own prices only when it's known", () => {
    const page = (over: Partial<PropRow> = {}): PropRow => ({
      id: "pp_1",
      league: "NBA",
      player: "Brandon Ingram",
      team: "LAC",
      opponent: "DEN",
      stat: "Points",
      period: "Full game",
      line: 16.5,
      tier: "standard",
      canMore: true,
      canLess: true,
      startsAt: START,
      observedAt: UP,
      fixtureId: null,
      playerId: null,
      matched: true,
      unmatchedReason: null,
      quotes: [],
      api: { noVig: null, novigFair: null },
      ...over,
    });
    const all = books(FOUR, 19.5);
    const bought = quotedRow(page(), all);
    assert.deepEqual([bought.early, bought.since, bought.quotes.length], [true, UP, 8]);
    assert.equal(quotedRow(page({ since: "2026-12-14T17:30:00.000Z" }), all).early, undefined);
    const more = (r: PropRow) => priceRow(r, DEFAULT_SETTINGS, FALLBACK_PAYOUTS, NOW).legs.find((l) => l.side === "over")!;
    const [half, full] = [more(bought), more(quotedRow(page({ observedAt: READ }), all))];
    assert.ok(half.counted < full.counted && half.fair === full.fair);
    assert.ok(Math.abs(logit(half.counted) - EARLY_KEEPS * logit(full.counted)) < 1e-9);

    const own = (["over", "under"] as const).map((side) => ({ book: "novig", side, line: 16.5, sameLine: true, american: -110, decimal: 1.91, contract: null, implied: 0.524, stale: false, observedAt: READ, confirmedAt: UP }));
    assert.equal(quotedRow(page({ quotes: own }), all).early, undefined);
    // Known to be new: the page's own fresh price counts toward the four.
    const known = quotedRow(page({ quotes: own, since: UP }), [...all, ...books(FOUR.slice(1), 16.5, UP)]);
    assert.deepEqual([known.early, new Set(known.quotes.map((q) => q.book)).size, known.quotes.every((q) => q.line === 16.5)], [undefined, 4, true]);
  });

  it("reads a game again by itself, and only once it's been a while", () => {
    const feed = (id: string, player: string, fetchedAt?: string): ExtraFeed["props"][number] => ({ league: "NBA", player, stat: "points", startsAt: START, game: id, prices: [{ book: "draftkings", line: 19.5, over: 1.91, under: 1.91, changedAt: null }], ...(fetchedAt ? { fetchedAt } : {}) });
    const index = indexFeeds([{ source: "sgo", league: "NBA", fetchedAt: READ, props: [feed("g1", "Brandon Ingram"), feed("g2", "LeBron James"), feed("g3", "Naz Reid", "2026-12-14T17:57:00.000Z")] }], NOW);
    const line = (player: string, after = 5 * 60_000) => ({ league: "nba", player, stat: "Points", startsAt: START, after });
    assert.deepEqual(gamesAgain(index, [line("Lebron James"), line("Brandon Ingram"), line("LeBron James"), line("Nobody")], NOW), [
      { league: "NBA", id: "g2", startsAt: START },
      { league: "NBA", id: "g1", startsAt: START },
    ]);
    // Read three minutes ago, by itself: its prices carry that time, and the rest of the league's keep theirs.
    assert.deepEqual(gamesAgain(index, [line("Naz Reid")], NOW), []);
    assert.deepEqual(gamesAgain(index, [line("Brandon Ingram", 30 * 60_000)], NOW), []);
    const at = (player: string) => findPrices(index, { league: "NBA", player, stat: "Points", startsAt: START }).map((p) => p.fetchedAt);
    assert.deepEqual([at("Naz Reid"), at("Brandon Ingram")], [["2026-12-14T17:57:00.000Z"], [READ]]);
  });

  it("keeps half of a day's one-game reads for games about to start, and never asks twice in a row", () => {
    const games = (hours: number, n = 6) => Array.from({ length: n }, (_, i) => ({ league: "NBA", id: `g${i}`, startsAt: new Date(NOW + hours * H).toISOString() }));
    const ids = (list: ReturnType<typeof games>, over: Partial<Parameters<typeof againNow>[1]> = {}) => againNow(list, { today: 0, left: 500, asked: {}, now: NOW, ...over }).map((g) => g.id);
    assert.deepEqual(ids(games(6)), ["g0", "g1", "g2", "g3"]);
    assert.deepEqual(ids(games(6), { today: 13 }), ["g0", "g1"]);
    assert.deepEqual(ids(games(6), { today: 15 }), []);
    assert.deepEqual(ids(games(1), { today: 15 }), ["g0", "g1", "g2", "g3"]);
    assert.deepEqual(ids(games(1), { today: 29 }), ["g0"]);
    assert.deepEqual(ids(games(1), { today: 30 }), []);
    assert.deepEqual(ids(games(1), { left: 1 }), ["g0"]);
    assert.deepEqual(ids(games(1), { left: -40 }), []);
    // One that's far off doesn't stand in the way of one that's close.
    assert.deepEqual(ids([...games(6, 1), { ...games(1, 1)[0]!, id: "soon" }], { today: 20 }), ["soon"]);
    // Asked a minute ago, and it failed: not again yet.
    const asked = { g0: new Date(NOW - 60_000).toISOString(), g1: new Date(NOW - 6 * 60_000).toISOString() };
    assert.deepEqual(ids(games(1, 3), { asked }), ["g1", "g2"]);
  });
});
