import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { findPrices, indexFeeds, priceSheetRow } from "@/lib/extra-books";
import { withBoard } from "@/lib/full-board";
import type { GradeRequest } from "@/lib/grade";
import { gradeTennis, joinProps, tennisCatalogue, tennisFixtures, tennisMatches, tennisOffers, tennisProps } from "@/lib/tennis";
import type { CheatSheet } from "@/lib/types";

// The 2026 US Open men's final, as the sources had it.
const START = "2026-09-13T18:15:00.000Z";
const NOW = Date.parse("2026-09-13T17:15:00.000Z");
const FINAL = "id1200259173992442";

const market = (marketId: number, marketType: string, handicap: number, over = "Over", period = "result") => ({ marketId, sportId: 12, marketType, period, handicap, playerProp: false, outcomes: [{ outcomeId: marketId, outcomeName: over }, { outcomeId: marketId + 1, outcomeName: "Under" }] });
const catalogue = tennisCatalogue([
  market(12117, "totals-games", 42.5),
  market(12119, "totals-games", 43),
  market(12935, "teamtotals-games-team1", 21.5),
  market(12937, "teamtotals-games-team1", 22.5),
  market(121005, "teamtotals-games-team2", 21.5),
  market(12999, "totals-games", 9.5, "Over", "p1"),
  { ...market(1, "totals-games", 5.5), sportId: 11 },
]);
const fixtures = tennisFixtures(
  [
    { fixtureId: FINAL, tournamentId: 2591, startTime: START, participant1Name: "Zverev, Alexander", participant2Name: "Shelton, Ben" },
    { fixtureId: "pairs", tournamentId: 2593, startTime: START, participant1Name: "Heliovaara H / Patten H", participant2Name: "Krawietz K / Puetz T" },
    { fixtureId: "done", tournamentId: 2591, startTime: "2026-09-12T18:15:00.000Z", participant1Name: "A, B", participant2Name: "C, D" },
  ],
  NOW,
);
const side = (price: number, id?: string, active = true) => ({ players: { "0": { active, price, playerName: null, ...(id ? { bookmakerOutcomeId: id } : {}) } } });
const answer = (book: string, markets: Record<string, unknown>) => [{ fixtureId: FINAL, startTime: START, bookmakerOdds: { [book]: { markets } } }];

const pinnacle = tennisProps(
  answer("pinnacle", {
    "12117": { outcomes: { "12117": side(1.854), "12118": side(2.02) } },
    "12119": { outcomes: { "12119": side(1.917), "12120": side(1.961) } },
    "12937": { outcomes: { "12937": side(2.009), "12938": side(1.826) } },
    "121005": { outcomes: { "121005": side(1.961), "121006": side(1.909, undefined, false) } },
    "12999": { outcomes: { "12999": side(1.5), "13000": side(2.5) } },
  }),
  catalogue,
  fixtures,
  "pinnacle",
  NOW,
);

describe("tennis lines and prices", () => {
  it("keeps singles still to start, with the players the right way round", () => {
    assert.deepEqual(fixtures, [{ id: FINAL, tournament: 2591, startsAt: START, players: ["Alexander Zverev", "Ben Shelton"] }]);
  });

  it("reads both players' games and each one's own, whole matches only", () => {
    assert.deepEqual(pinnacle.map((p) => [p.player, p.stat, p.opponent, p.prices.map((x) => x.line)]), [
      ["Alexander Zverev", "totalgames", "Ben Shelton", [42.5, 43]],
      ["Ben Shelton", "totalgames", "Alexander Zverev", [42.5, 43]],
      ["Alexander Zverev", "totalgameswon", "Ben Shelton", [22.5]],
      // Shelton's own is off on one side, so it has no price.
    ]);
  });

  it("joins two books' prices", () => {
    const mgm = tennisProps(answer("betmgm", { "12937": { outcomes: { "12937": side(2), "12938": side(1.8) } } }), catalogue, fixtures, "betmgm", NOW);
    const own = joinProps([pinnacle, mgm]).find((p) => p.stat === "totalgameswon")!;
    assert.deepEqual(own.prices.map((p) => p.book), ["pinnacle", "betmgm"]);
  });

  it("adds PrizePicks' own lines to the free list, priced like any other", () => {
    const board = (listed?: Set<string>) =>
      tennisOffers(
        answer("prizepicks", {
          "12117": { outcomes: { "12117": side(1.73, "991-o"), "12118": side(1.73, "991-u") } },
          "12937": { outcomes: { "12937": side(1.73, "992-o"), "12938": side(1.73, "992-u", false) } },
        }),
        catalogue,
        fixtures,
        "prizepicks",
        NOW,
        listed,
      );
    assert.deepEqual(board().map((o) => [o.id, o.player, o.stat, o.line, o.sides]), [
      ["991", "Alexander Zverev", "Total Games", 42.5, ["over", "under"]],
      ["992", "Alexander Zverev", "Total Games Won", 22.5, ["over"]],
    ]);
    assert.equal(board()[0]!.since, undefined);
    const up = { active: true, price: 1.73, playerName: null, bookmakerOutcomeId: "991-o", changedAt: "2026-09-13T16:00:00Z", bookmakerChangedAt: "2026-09-13T11:00:00Z" };
    const dated = tennisOffers(answer("prizepicks", { "12117": { outcomes: { "12117": { players: { "0": up } } } } }), catalogue, fixtures, "prizepicks", NOW);
    assert.equal(dated[0]!.since, "2026-09-13T11:00:00.000Z");
    // Where the free list has the match under the other player, so does this.
    assert.equal(board(new Set(["ben shelton"]))[0]!.player, "Ben Shelton");

    const at = new Date(NOW).toISOString();
    const empty: CheatSheet = { sport: "tennis", generatedAt: at, pricesAsOf: at, fetchedAt: at, rows: [] };
    const rows = withBoard(empty, { TENNIS: { at, offers: board() } }, new Map(), new Map(), NOW).rows;
    assert.deepEqual(rows.map((r) => [r.team, r.opponent]), [["Alexander Zverev", "Ben Shelton"], ["Alexander Zverev", "Ben Shelton"]]);
    const index = indexFeeds([{ source: "oddspapi", league: "TENNIS", fetchedAt: at, props: pinnacle }], NOW);
    const [total, own] = rows.map((r) => priceSheetRow(r, findPrices(index, r)));
    // 1.854 and 2.02 with the margin off: 52 in 100 for More than 42.5.
    assert.ok(Math.abs(total!.fair! - 0.521) < 0.005, `${total!.fair}`);
    assert.equal(total!.side, "over");
    assert.equal(own!.side, "under");
  });
});

describe("tennis results", () => {
  const score = (players: [string, number[]][], description = "Final", date = "2026-09-13T18:15Z") => ({
    events: [{ groupings: [{ competitions: [{ date, status: { type: { completed: true, description } }, competitors: players.map(([displayName, sets]) => ({ athlete: { displayName }, linescores: sets.map((value) => ({ value })) })) }] }] }],
  });
  // 6-3 7-6 5-7 6-2 to Zverev.
  const final = tennisMatches(score([["Ben Shelton", [3, 6, 7, 2]], ["Alexander Zverev", [6, 7, 5, 6]]]));
  const req = (over: Partial<GradeRequest> = {}): GradeRequest => ({ id: "x", league: "TENNIS", player: "Alexander Zverev", team: "Alexander Zverev", opponent: "Ben Shelton", stat: "Total Games Won", line: 22.5, side: "over", startsAt: START, ...over });
  const later = Date.parse("2026-09-14T00:00:00Z");

  it("counts the games, and grades both kinds of line", () => {
    assert.deepEqual(final[0]!.players, [{ name: "Ben Shelton", games: 18 }, { name: "Alexander Zverev", games: 24 }]);
    const won = gradeTennis(req(), final, later);
    assert.deepEqual([won.result, won.actual, won.note], ["hit", 24, "24 games won: over 22.5."]);
    assert.equal(gradeTennis(req({ side: "under" }), final, later).result, "miss");
    assert.deepEqual([gradeTennis(req({ stat: "Total Games", line: 42.5, side: "under" }), final, later).result, gradeTennis(req({ stat: "Total Games", line: 42 }), final, later).result], ["hit", "push"]);
    // Some sources write the family name first.
    assert.equal(gradeTennis(req({ player: "Zverev Alexander", opponent: null }), final, later).result, "hit");
  });

  it("leaves what it can't know to you, and waits for the rest", () => {
    const short = tennisMatches(score([["Ben Shelton", [3, 1]], ["Alexander Zverev", [6, 2]]], "Retired"));
    const said = gradeTennis(req(), short, later);
    assert.deepEqual([said.result, said.retry], [null, false]);
    assert.match(said.note, /wasn't played to the end/);
    assert.equal(gradeTennis(req({ stat: "Aces", line: 8.5 }), final, later).retry, false);
    assert.equal(gradeTennis(req(), tennisMatches(score([["Ben Shelton", [3]], ["Alexander Zverev", [6]]], "In Progress")).map((m) => ({ ...m, state: "on" as const })), later).retry, true);
    assert.equal(gradeTennis(req({ player: "Nobody Else", opponent: null }), final, later).retry, true);
    assert.equal(gradeTennis(req({ player: "Nobody Else", opponent: null }), final, later + 4 * 86_400_000).retry, false);
    // The same two met a month before: that isn't this match.
    assert.equal(gradeTennis(req({ startsAt: "2026-10-13T18:15:00Z" }), final, Date.parse("2026-10-14T00:00:00Z")).result, null);
  });
});
