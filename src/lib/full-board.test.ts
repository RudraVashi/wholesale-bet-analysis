import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { compactCatalogue, sgoEventProps, type ExtraFeed } from "@/lib/extra-books";
import { BOARD_LEAD_MS, boardDue, boardForPage, boardOffers, boardReadings, gamesOf, namesIn, nextBoardAt, teamIndex, withBoard, withGameReads, type FullBoard } from "@/lib/full-board";
import type { CheatRow, CheatSheet, PropRow } from "@/lib/types";

const NOW = Date.parse("2026-12-21T22:28:00.000Z");
const TIP = "2026-12-22T00:00:00.000Z"; // 6 PM Central
const MIN = 60_000;

const market = (marketId: number, marketType: string, handicap: number, sportId = 11, period = "result") => ({
  marketId,
  marketType,
  playerProp: true,
  sportId,
  handicap,
  period,
  outcomes: [
    { outcomeId: marketId, outcomeName: "Over" },
    { outcomeId: marketId + 1, outcomeName: "Under" },
  ],
});
const catalogue = compactCatalogue([
  market(100, "playertotals-points", 16.5),
  market(102, "playertotals-points", 17.5),
  market(104, "playertotals-rebounds", 5.5),
  market(106, "playertotals-points", 5.5, 11, "p1"),
]);
const entry = (id: string, side: "o" | "u", playerName: string, active = true) => ({ active, playerName, bookmakerOutcomeId: `${id}-${side}`, price: 1.73 });

const raw = (markets: Record<string, unknown>, startTime = TIP) => [{ tournamentId: 132, startTime, bookmakerOdds: { prizepicks: { markets } } }];
const board = (offers: FullBoard[string]["offers"], at = "2026-12-21T22:28:00.000Z"): FullBoard => ({ NBA: { at, offers } });
const offer = (over: Partial<FullBoard[string]["offers"][number]> = {}) => ({
  id: "18361437",
  league: "NBA",
  player: "Naz Reid",
  stat: "Points",
  line: 16.5,
  sides: ["over", "under"] as ("over" | "under")[],
  startsAt: TIP,
  ...over,
});
const listed = (over: Partial<CheatRow> = {}): CheatRow => ({
  section: "priced",
  adjustedPayout: false,
  league: "NBA",
  player: "Naz Reid",
  team: "MIN",
  opponent: "PHI",
  startsAt: TIP,
  stat: "Points",
  line: 16.5,
  tier: "standard",
  side: "over",
  fair: 0.52,
  books: ["fanduel"],
  ...over,
});
const sheet = (rows: CheatRow[], generatedAt = "2026-12-21T22:08:00.000Z"): CheatSheet => ({ sport: "nba", generatedAt, pricesAsOf: null, fetchedAt: generatedAt, rows });
const none = new Map();

describe("reading PrizePicks' whole board", () => {
  it("keeps what's up now, with the sides offered", () => {
    const got = boardOffers(
      raw({
        // The market's flag says off; it's another player's.
        "100": { marketActive: false, outcomes: { "100": { players: { "1": entry("7", "o", "Reid, Naz"), "2": entry("8", "o", "Kolek, Tyler", false) } }, "101": { players: { "1": entry("7", "u", "Reid, Naz") } } } },
        // Whole-number-ish lines are often More only.
        "104": { outcomes: { "104": { players: { "3": entry("9", "o", "Acuff Jr., Darius") } } } },
        // A quarter's line isn't a full game's.
        "106": { outcomes: { "106": { players: { "1": entry("10", "o", "Reid, Naz") } } } },
      }),
      catalogue,
      "prizepicks",
      NOW,
    );
    assert.deepEqual(got, [
      { id: "7", league: "NBA", player: "Naz Reid", stat: "Points", line: 16.5, sides: ["over", "under"], startsAt: TIP },
      { id: "9", league: "NBA", player: "Darius Acuff Jr.", stat: "Rebounds", line: 5.5, sides: ["over"], startsAt: TIP },
    ]);
  });

  it("dates each by PrizePicks' own time for it, the later of its sides", () => {
    const at = (e: object, bookmakerChangedAt?: string, changedAt?: string) => ({ ...e, bookmakerChangedAt, changedAt });
    const two = (over: object, under: object) => ({ "100": { outcomes: { "100": { players: { "1": over } }, "101": { players: { "1": under } } } } });
    const since = (over: object, under: object) => boardOffers(raw(two(over, under)), catalogue, "prizepicks", NOW)[0]!.since;
    const [o, u] = [entry("7", "o", "Reid, Naz"), entry("7", "u", "Reid, Naz")];
    assert.equal(since(at(o, "2026-12-21T14:00:00.123456Z", "2026-12-21T21:00:00Z"), at(u, "2026-12-21T15:30:00Z")), "2026-12-21T15:30:00.000Z");
    // Without PrizePicks' own time, when OddsPapi saw it.
    assert.equal(since(at(o, undefined, "2026-12-21T21:00:00Z"), u), "2026-12-21T21:00:00.000Z");
    assert.equal(since(o, u), undefined);
  });

  it("says which game each is in", () => {
    const m = { "100": { outcomes: { "100": { players: { "1": entry("7", "o", "Reid, Naz") } } } } };
    assert.equal(boardOffers([{ ...raw(m)[0], fixtureId: "id11" }], catalogue, "prizepicks", NOW)[0]?.game, "id11");
  });

  it("skips games under way, and answers that aren't a list", () => {
    const m = { "100": { outcomes: { "100": { players: { "1": entry("7", "o", "Reid, Naz") } } } } };
    assert.equal(boardOffers(raw(m, "2026-12-21T22:00:00.000Z"), catalogue, "prizepicks", NOW).length, 0);
    assert.deepEqual(boardOffers({ error: "no" }, catalogue, "prizepicks", NOW), []);
  });
});

describe("adding it to the free list", () => {
  it("tells the list's own line its id, its sides and the later sighting", () => {
    const [r, ...rest] = withBoard(sheet([listed()]), board([offer({ sides: ["over"] })]), none, none, NOW).rows;
    assert.equal(rest.length, 0);
    assert.deepEqual([r!.id, r!.sides, r!.seenAt, r!.section], ["pp_18361437", ["over"], "2026-12-21T22:28:00.000Z", "priced"]);
    // A list made after the read saw it last.
    const later = withBoard(sheet([listed()], "2026-12-21T22:38:00.000Z"), board([offer()]), none, none, NOW).rows[0]!;
    assert.equal(later.seenAt, undefined);
    assert.equal(later.id, "pp_18361437");
  });

  it("goes by whichever saw the number last when they differ", () => {
    const moved = board([offer({ line: 17.5 })]);
    assert.deepEqual(withBoard(sheet([listed()]), moved, none, none, NOW).rows.map((r) => [r.line, r.section, r.team]), [[17.5, "board", "MIN"]]);
    assert.deepEqual(withBoard(sheet([listed()], "2026-12-21T22:38:00.000Z"), moved, none, none, NOW).rows.map((r) => [r.line, r.section]), [[16.5, "priced"]]);
  });

  it("passes on when each number went up", () => {
    const since = "2026-12-21T22:20:00.000Z";
    const first = "2026-12-21T20:00:00.000Z";
    const of = (offers: FullBoard[string]["offers"], at?: string) => withBoard(sheet([listed({ since: first })], at), board(offers), none, none, NOW).rows.map((r) => r.since);
    assert.deepEqual(of([offer({ since })]), [since]);
    assert.deepEqual(of([offer({ since, line: 17.5 })]), [since]);
    // The list is the later one, or the board doesn't say: as the list had it.
    assert.deepEqual(of([offer({ since, line: 17.5 })], "2026-12-21T22:38:00.000Z"), [first]);
    assert.deepEqual(of([offer()]), [first]);
  });

  it("keeps the nearer game's number when a player's next one is up too", () => {
    const next = offer({ id: "9", line: 18.5, startsAt: "2026-12-24T00:00:00.000Z" });
    const of = (offers: FullBoard[string]["offers"], rows: CheatRow[], now = NOW) => withBoard(sheet(rows), board(offers), none, none, now).rows.map((r) => [r.id, r.line]);
    for (const both of [[offer(), next], [next, offer()]]) {
      assert.deepEqual(of(both, []), [["pp_18361437", 16.5]]);
      assert.deepEqual(of(both, [listed()]), [["pp_18361437", 16.5]]);
      // Once this one has started, the next one's is the one to play.
      assert.deepEqual(of(both, [], Date.parse(TIP) + MIN), [["pp_9", 18.5]]);
    }
  });

  it("adds the rest with PrizePicks' spelling and the sides the sportsbooks have them on", () => {
    const teams = teamIndex([
      { source: "sgo", league: "NBA", fetchedAt: "", props: [{ league: "NBA", player: "Kevin Porter", stat: "points", startsAt: TIP, team: "MIL", opponent: "CHA", prices: [] }] },
    ] satisfies ExtraFeed[]);
    const named = namesIn([{ league: "NBA", player: "Kevin Porter Jr." }]);
    const rows = withBoard(sheet([listed()]), board([offer({ id: "5", player: "Kevin Porter" }), offer({ id: "6", player: "Nobody Known" })]), teams, named, NOW).rows;
    assert.deepEqual(rows.map((r) => [r.player, r.team, r.opponent]), [
      ["Naz Reid", "MIN", "PHI"],
      ["Kevin Porter Jr.", "MIL", "CHA"],
      ["Nobody Known", null, null],
    ]);
  });

  it("puts a player nobody places in the same game as the others in it", () => {
    const rows = withBoard(
      sheet([listed()]),
      board([offer({ game: "g1" }), offer({ id: "6", player: "Nobody Known", game: "g1" }), offer({ id: "7", player: "Someone Else", game: "g2" }), offer({ id: "8", player: "No Game" })]),
      none,
      none,
      NOW,
    ).rows;
    assert.deepEqual(rows.map((r) => [r.player, r.team, r.game]), [
      ["Naz Reid", "MIN", undefined],
      ["Nobody Known", null, { id: "g1", teams: ["MIN", "PHI"] }],
      ["Someone Else", null, { id: "g2", teams: null }],
      ["No Game", null, undefined],
    ]);
  });

  it("leaves goblins, demons and other leagues alone", () => {
    const goblin = listed({ tier: "goblin", line: 11.5 });
    assert.deepEqual(withBoard(sheet([goblin]), board([offer()]), none, none, NOW).rows.map((r) => r.tier), ["goblin", "standard"]);
    const nhl = { ...sheet([listed({ league: "NHL" })]), sport: "nhl" };
    assert.equal(withBoard(nhl, board([offer()]), none, none, NOW), nhl);
  });
});

describe("what it says about lines saved from elsewhere", () => {
  const saved = (over: Partial<PropRow> = {}): PropRow => ({
    id: "pp_1",
    league: "NBA",
    player: "Naz Reid",
    team: "MIN",
    opponent: "PHI",
    stat: "Points",
    period: "Full game",
    line: 16.5,
    tier: "standard",
    canMore: true,
    canLess: true,
    startsAt: TIP,
    observedAt: "2026-12-21T22:00:00.000Z",
    fixtureId: null,
    playerId: null,
    matched: true,
    unmatchedReason: null,
    quotes: [],
    api: { noVig: null, novigFair: null },
    ...over,
  });
  const reads = (row: PropRow, offers = [offer()]) => boardReadings([row], board(offers), NOW)[row.id];

  it("confirms, moves or takes down a half-point number", () => {
    assert.equal(reads(saved())!.line, 16.5);
    assert.equal(reads(saved({ line: 15.5 }))!.line, 16.5);
    assert.equal(reads(saved({ player: "Tyler Kolek" }))!.gone, true);
    assert.equal(reads(saved(), [offer({ sides: ["over"] })])!.less, false);
    assert.equal(reads(saved({ line: 15.5 }), [offer({ since: "2026-12-21T22:20:00.000Z" })])!.since, "2026-12-21T22:20:00.000Z");
    // A line for the player's next game says nothing about this one's.
    const next = offer({ id: "9", line: 18.5, startsAt: "2026-12-24T00:00:00.000Z" });
    for (const both of [[offer(), next], [next, offer()]]) assert.equal(reads(saved({ line: 15.5 }), both)!.line, 16.5);
    assert.equal(reads(saved(), [next])!.gone, true);
  });

  it("says nothing it can't know", () => {
    // A whole number isn't listed even when it's up.
    assert.equal(reads(saved({ player: "Tyler Kolek", line: 9 })), undefined);
    // Nor is a stat the board has nothing of.
    assert.equal(reads(saved({ stat: "Fantasy Score", line: 30.5 })), undefined);
    assert.equal(reads(saved({ tier: "goblin" })), undefined);
    // A line read since then knows better.
    assert.equal(reads(saved({ observedAt: "2026-12-21T22:30:00.000Z" })), undefined);
  });
});

describe("a game read by itself, after the rest of the league", () => {
  const at = "2026-12-21T22:40:00.000Z";
  const teams: [string, string] = ["PHI", "MIN"];
  const whole = { ...board([offer({ game: "7", teams }), offer({ game: "7", teams, player: "Tyrese Maxey", line: 27.5 }), offer({ game: "7", teams, player: "Tyrese Maxey", stat: "1Q Points", line: 7.5 }), offer({ game: "8", teams: ["LAL", "BOS"], player: "Jaylen Brown", line: 24 })]).NBA!, whole: true };
  const read = withGameReads(whole, [{ id: "7", read: { at, offers: [offer({ game: "7", teams, line: 17.5, since: at }), offer({ id: "", game: "7", teams, player: "Jaden McDaniels", line: 11.5 })] } }]);

  it("takes the place of what that game had, with its own time", () => {
    assert.equal(read.at, whole.at);
    assert.deepEqual(
      read.offers.map((o) => [o.player, o.stat, o.line, o.at ?? null]),
      [
        // It had nothing on first quarters, so nothing's known about those.
        ["Tyrese Maxey", "1Q Points", 7.5, null],
        ["Jaylen Brown", "Points", 24, null],
        ["Naz Reid", "Points", 17.5, at],
        ["Jaden McDaniels", "Points", 11.5, at],
      ],
    );
  });

  it("says when each number was seen, and what's down in that game only", () => {
    // The free list is newer than the league's last read, and older than the game's.
    const list = sheet([listed(), listed({ player: "Tyrese Maxey", team: "PHI", opponent: "MIN", line: 27.5 }), listed({ player: "Derrick White", team: "BOS", opponent: "LAL", line: 15.5 })], "2026-12-21T22:35:00.000Z");
    const rows = withBoard(list, { NBA: read }, none, none, NOW).rows;
    const by = Object.fromEntries(rows.filter((r) => r.stat === "Points").map((r) => [r.player, [r.line, r.seenAt ?? null, r.id ?? null]]));
    assert.deepEqual(by, {
      "Naz Reid": [17.5, at, "pp_18361437"],
      "Derrick White": [15.5, null, null],
      "Jaylen Brown": [24, whole.at, "pp_18361437"],
      // Nobody has said what its id is.
      "Jaden McDaniels": [11.5, at, null],
    });
  });

  it("starts a league that was never read", () => {
    const only = withGameReads(undefined, [{ id: "7", read: { at, offers: [offer({ game: "7", teams })] } }]);
    const rows = withBoard(sheet([listed({ player: "Derrick White", team: "BOS", opponent: "LAL" })]), { NBA: only }, none, none, NOW).rows;
    assert.deepEqual(rows.map((r) => [r.player, r.seenAt ?? null]), [["Derrick White", null], ["Naz Reid", at]]);
  });
});

describe("which games some picks are in", () => {
  it("names each once, in the order of the picks, and none that has started", () => {
    const later = "2026-12-22T03:00:00.000Z";
    const full = board([
      offer({ game: "a" }),
      offer({ id: "2", player: "Ant Ed", game: "a" }),
      offer({ id: "3", player: "Tyrese M", stat: "Rebounds", game: "b", startsAt: later }),
      offer({ id: "4", player: "Gone", game: "c", startsAt: "2026-12-21T22:00:00.000Z" }),
      offer({ id: "5", player: "Nobody Knows" }),
    ]);
    const pick = (player: string, over: Partial<CheatRow> = {}) => listed({ player, ...over });
    const all = [pick("Tyrese M", { stat: "Rebounds", startsAt: later }), pick("Naz Reid"), pick("Ant Ed"), pick("Gone", { startsAt: "2026-12-21T22:00:00.000Z" }), pick("Nobody Knows"), pick("Naz Reid", { stat: "Assists" })];
    assert.deepEqual(gamesOf(all, full, NOW), [{ league: "NBA", id: "b" }, { league: "NBA", id: "a" }]);
    assert.deepEqual(gamesOf([pick("Naz Reid", { startsAt: "2026-12-23T00:00:00.000Z" }), pick("Naz Reid", { league: "NHL" })], full, NOW), []);
  });
});

describe("when to read it", () => {
  const at = (m: number) => NOW + m * MIN;

  it("waits until a game is close, and reads once for games that start together", () => {
    assert.equal(boardDue({ starts: [at(120)], last: null, left: 5, now: NOW }), false);
    assert.equal(boardDue({ starts: [at(45), at(60)], last: null, left: 5, now: NOW }), true);
    assert.equal(boardDue({ starts: [at(35), at(50)], last: at(-10), left: 5, now: NOW }), false);
    // A later wave gets its own.
    assert.equal(boardDue({ starts: [at(5), at(50)], last: at(-40), left: 5, now: NOW }), true);
    assert.equal(boardDue({ starts: [at(5)], last: null, left: 5, now: NOW }), false);
    assert.equal(boardDue({ starts: [at(45)], last: null, left: 0, now: NOW }), false);
  });

  it("reads again for someone looking, and leaves enough for the check", () => {
    const page = (m: number, last: number | null, left: number) => boardForPage({ starts: [at(m)], last: last == null ? null : at(-last), left, now: NOW });
    assert.equal(page(60, 12, 5), true);
    assert.equal(page(60, 6, 5), false);
    assert.equal(page(60, 12, 2), false);
    // Hours ahead one read does for the afternoon.
    assert.equal(page(300, null, 6), true);
    assert.equal(page(300, 60, 6), false);
    assert.equal(page(300, null, 4), false);
    assert.equal(page(1200, null, 6), false);
    assert.equal(page(5, null, 6), false);
    assert.equal(boardForPage({ starts: [], last: null, left: 9, now: NOW }), false);
  });

  it("holds off for longer when there are more waves than reads left", () => {
    const starts = [at(45), at(120), at(200)];
    assert.equal(boardDue({ starts, last: null, left: 3, now: NOW }), true);
    assert.equal(boardDue({ starts, last: null, left: 2, now: NOW }), false);
    assert.equal(boardDue({ starts: [at(24), at(120), at(200)], last: null, left: 2, now: NOW }), true);
  });

  it("can say when the next read is due", () => {
    assert.equal(nextBoardAt([at(200), at(120)], null, NOW), at(120) - BOARD_LEAD_MS);
    // Games the last read covers don't need another; one that's already close is due now.
    assert.equal(nextBoardAt([at(40), at(200)], at(-5), NOW), at(200) - BOARD_LEAD_MS);
    assert.equal(nextBoardAt([at(40)], null, NOW), NOW);
    assert.equal(nextBoardAt([at(40)], at(-5), NOW), null);
    assert.equal(nextBoardAt([at(5)], null, NOW), null);
  });
});

describe("the sportsbooks' games", () => {
  it("say which side each player is on, in PrizePicks' codes", () => {
    const price = { odds: "-110", overUnder: "50.5", available: true };
    const props = sgoEventProps(
      {
        eventID: "E",
        status: { startsAt: TIP },
        teams: { home: { teamID: "JAX", names: { short: "JAX" } }, away: { teamID: "TEN", names: { short: "TEN" } } },
        players: { P: { name: "Travis Etienne", teamID: "JAX" } },
        odds: {
          a: { oddID: "a", opposingOddID: "b", statID: "rushing_yards", periodID: "game", betTypeID: "ou", sideID: "over", playerID: "P", byBookmaker: { draftkings: price } },
          b: { oddID: "b", statID: "rushing_yards", periodID: "game", betTypeID: "ou", sideID: "under", playerID: "P", byBookmaker: { draftkings: price } },
        },
      },
      "NFL",
      "football",
    );
    assert.deepEqual([props[0]!.team, props[0]!.opponent], ["JAC", "TEN"]);
  });
});
