import type { AppLine } from "@/lib/apps";
import type { ExtraProp } from "@/lib/extra-books";
import type { BoardOffer } from "@/lib/full-board";
import { FALLBACK_PAYOUTS } from "@/lib/pricing/pickem";
import type { SavedLeague } from "@/lib/propline";
import type { DeskRules } from "@/lib/replay";

/**
 * A made-up evening for the tests: made-up players, two games, and prices that move the way real ones do. One player's
 * number is left behind, one only looks good by two sportsbooks, one turns good on prices from before PrizePicks changed
 * its number, and one sits out.
 */
export const TIP = Date.parse("2026-12-26T00:00:00.000Z");
/** The other game, two hours later. */
export const LATE = TIP + 2 * 3600_000;
export const MIN = 60_000;
const iso = (t: number) => new Date(t).toISOString();

const BOOKS = ["draftkings", "fanduel", "betmgm", "caesars", "pinnacle", "novig"];

/** Decimal odds that say More hits this often, with a sportsbook's usual margin on both sides. */
const oddsFor = (over: number): [number, number] => [1 / (over * 1.05), 1 / ((1 - over) * 1.05)];

interface Said {
  player: string;
  team: string;
  opponent: string;
  /** PrizePicks' name for the stat, and the sportsbooks'. */
  stat: [string, string];
  /** PrizePicks' number, and when it put it up. */
  line: number;
  since?: number;
  /** The sportsbooks' number, and how often More hits at it. */
  number: number;
  over: number;
  books?: string[];
  start?: number;
}

export function leagueAt(now: number, said: Said[]): SavedLeague {
  const game = (s: Said) => [s.team, s.opponent].sort().join("-");
  const at = iso(now - 5_000);
  const props = said.map(({ player, team, opponent, stat, number, over, books = BOOKS, start = TIP, ...s }): ExtraProp => ({
    league: "NBA",
    player,
    stat: stat[1],
    startsAt: iso(start),
    game: game({ player, team, opponent, stat, number, over, line: s.line }),
    team,
    opponent,
    prices: books.map((book) => {
      const [more, less] = oddsFor(over);
      return { book, line: number, over: more, under: less, changedAt: iso(now - 9 * MIN), seenAt: at };
    }),
  }));
  const offers = said.map((s): BoardOffer => ({ id: `id-${s.player}-${s.stat[1]}`, league: "NBA", player: s.player, stat: s.stat[0], line: s.line, sides: ["over", "under"], startsAt: iso(s.start ?? TIP), game: game(s), since: iso(s.since ?? TIP - 8 * 3600_000), team: s.team, opponent: s.opponent, teams: [s.team, s.opponent] }));
  const games = [...new Map(said.map((s) => [game(s), s.start ?? TIP]))].map(([id, start]) => ({ id, startsAt: iso(start), readAt: at }));
  return { feed: { source: "propline", league: "NBA", fetchedAt: at, props, games }, board: { at, whole: true, offers } };
}

const POINTS: [string, string] = ["Points", "points"];
const REBOUNDS: [string, string] = ["Rebounds", "rebounds"];
const BOS = { team: "BOS", opponent: "NYK" };
const NYK = { team: "NYK", opponent: "BOS" };
const DEN = { team: "DEN", opponent: "UTA", start: LATE };

/** What there was to see `m` minutes before the first game. */
export function eveningAt(m: number): SavedLeague {
  const now = TIP - m * MIN;
  return leagueAt(now, [
    // PrizePicks stays at 20.5 until 40 minutes before while the sportsbooks go up to 22.5, and then follows.
    { player: "Left Behind", ...BOS, stat: POINTS, line: m > 40 ? 20.5 : 22.5, ...(m > 40 ? {} : { since: TIP - 40 * MIN }), number: m > 60 ? 20.5 : 22.5, over: 0.52 },
    // Good by a little, all evening.
    { player: "Steady Edge", ...NYK, stat: REBOUNDS, line: 7.5, number: 7.5, over: 0.41 },
    // Good by the two sportsbooks that have a price.
    { player: "Two Books", ...BOS, stat: REBOUNDS, line: 5.5, number: 5.5, over: 0.62, books: ["fanduel", "draftkings"] },
    // A coin flip, like most.
    { player: "Coin Flip", ...NYK, stat: POINTS, line: 14.5, number: 14.5, over: 0.5 },
    // Listed as doubtful.
    { player: "Hurt Knee", ...NYK, stat: POINTS, line: 17.5, number: 17.5, over: 0.38 },
    // The other game, two hours on.
    { player: "Late Game", ...DEN, stat: POINTS, line: 24.5, number: 24.5, over: m > 0 ? 0.54 : 0.585 },
  ]);
}

/** An app that has one of them a rebound too low. */
export const appLinesAt = (now: number): AppLine[] => [
  { app: "underdog", league: "NBA", player: "Coin Flip", team: "NYK", opponent: "BOS", stat: "Points", line: 14.5, startsAt: iso(TIP), over: { pays: 1.82, times: 1 }, under: { pays: 1.82, times: 1 }, seenAt: iso(now - 5_000) },
  { app: "underdog", league: "NBA", player: "Late Game", team: "DEN", opponent: "UTA", stat: "Points", line: 22.5, startsAt: iso(LATE), over: { pays: 1.82, times: 1 }, under: { pays: 1.82, times: 1 }, seenAt: iso(now - 5_000) },
];

export const RULES_THEN: DeskRules = {
  price: {},
  payouts: FALLBACK_PAYOUTS,
  minEdge: 0.01,
  minEv: 0,
  reports: [
    {
      league: "NBA",
      at: iso(TIP - 3 * 3600_000),
      notes: [{ player: "Hurt Knee", team: "NYK", position: "G", status: "Doubtful", level: "doubtful", part: "Knee", note: null, updated: null, returnDate: null }],
      teams: ["BOS", "NYK", "DEN", "UTA"],
      goalies: [],
    },
  ],
};
