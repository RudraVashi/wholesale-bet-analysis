import type { AppLine } from "@/lib/apps";
import { extraKey, SAME_GAME_MS, type ExtraFeed } from "@/lib/extra-books";
import { TOO_LATE_MS, type BoardOffer } from "@/lib/full-board";
import { gamesIn, HORIZON_MS } from "@/lib/game-reads";
import { FAST_LEAD_MS, MAX_AGE_S, propLineGame, teamCode, type PropLineEvent, type PropLineGame, type PropLineLeague } from "@/lib/propline";
import type { Side } from "@/lib/types";

/**
 * ParlayAPI, the spare for when PropLine doesn't answer. It has PrizePicks' board, ten sportsbooks' prices and
 * Underdog's and Sleeper's lines too, so its answers are turned into PropLine's form and read the same way.
 *
 * Free: 1,000 credits a month, three for each answer. A whole league in one comes back cut short, so it's asked for one
 * game at a time. Checked on Dec 23, 2026 against PropLine in the same second: it had 174 of the 175 normal PrizePicks
 * lines on an NBA game, all with the same number. 59 of them had four sportsbooks' prices to PropLine's 62, and the
 * chances were 0.2 points apart in the middle and 1.6 at most. On an NFL game it had every line, but only 14 with four
 * sportsbooks to PropLine's 36. There were no NHL games to check.
 *
 * It doesn't say which sides PrizePicks takes, or since when a number is up, and has no ids for its lines: those come
 * from what PropLine said before it went quiet. Kalshi and Polymarket are among its books and are never asked for.
 * Pure: lib/server/parlay asks it.
 */

/**
 * The leagues it fills in for. `enough`: its sportsbooks will do by themselves, where the others need SportsGameOdds' as
 * well. Not college football: it has some of those games twice, under other names and times.
 */
export const PARLAY_LEAGUES = [
  { league: "NBA", key: "basketball_nba", sport: "basketball", enough: true },
  { league: "NHL", key: "icehockey_nhl", sport: "hockey", enough: false },
  { league: "NFL", key: "americanfootball_nfl", sport: "football", enough: false },
] as const satisfies readonly { league: PropLineLeague["league"]; key: string; sport: PropLineLeague["sport"]; enough: boolean }[];
export type ParlayLeague = (typeof PARLAY_LEAGUES)[number];

/** The sportsbooks it has prices from. Always asked for by name, so none of the others come along. */
export const PARLAY_BOOKS = ["draftkings", "fanduel", "betmgm", "caesars", "fanatics", "betrivers", "bovada", "hardrock", "prophetx"] as const;
const PRIZEPICKS = "prizepicks";
const APPS = ["underdog", "sleeper"] as const;

/** PropLine's name for each stat, and what its books call it here: they don't all use the same one. */
const NAMES: Record<PropLineLeague["sport"], Record<string, string>> = {
  basketball: {
    player_points: "player_points",
    player_rebounds: "player_rebounds",
    player_assists: "player_assists",
    player_threes: "player_threes player_threes_made player_three_pointers",
    player_threes_attempted: "player_3_pt_attempted",
    player_points_rebounds_assists: "player_pra player_pts_rebs_asts player_pts_reb_ast",
    player_points_rebounds: "player_pts_rebs player_points_rebounds player_points_and_rebounds",
    player_points_assists: "player_pts_asts player_points_assists player_points_and_assists",
    player_rebounds_assists: "player_rebs_asts player_rebounds_assists player_rebounds_and_assists",
    player_blocks: "player_blocks",
    player_steals: "player_steals",
    player_blocks_steals: "player_blks_plus_stls player_blocks_steals player_blocks_and_steals",
    player_turnovers: "player_turnovers",
    player_field_goals_made: "player_fg_made",
    player_field_goals_attempted: "player_fg_attempted",
    player_twos_made: "player_two_pointers_made",
    player_twos_attempted: "player_two_pointers_attempted",
    player_free_throws_made: "player_free_throws_made",
    player_free_throws_attempted: "player_free_throws_attempted",
    player_defensive_rebounds: "player_defensive_rebounds",
    player_offensive_rebounds: "player_offensive_rebounds",
    player_fantasy_score: "player_fantasy_points",
  },
  football: {
    player_pass_yds: "player_pass_yds player_passing_yards",
    player_pass_tds: "player_pass_tds player_passing_tds player_passing_touchdowns",
    player_pass_attempts: "player_pass_attempts player_passing_attempts",
    player_pass_completions: "player_pass_completions player_passing_completions",
    player_pass_interceptions: "player_int player_interceptions player_interceptions_thrown player_ints_thrown",
    player_longest_completion: "player_longest_completion player_longest_passing_completion",
    player_pass_rush_yds: "player_pass_plus_rush_yds player_pass___rush_yards player_passing_rushing_yards player_passing_+_rushing_yards player_passing_and_rushing_yards",
    player_rush_yds: "player_rush_yds player_rush_yards player_rushing_yards",
    player_rush_attempts: "player_rush_attempts player_rushing_attempts",
    player_rush_longest: "player_longest_rush",
    player_rush_reception_yds: "player_rush_reception_yds player_rush_plus_rec_yds player_rush_rec_yds player_rush___rec_yards player_rushing_+_receiving_yards player_rushing_and_receiving_yards",
    player_reception_yds: "player_receiving_yards player_rec_yds",
    player_receptions: "player_receptions",
    player_reception_longest: "player_longest_reception player_longest_rec",
    player_anytime_td: "player_anytime_td player_anytime_tds player_anytime_touchdowns",
    player_field_goals_made: "player_fg_made player_field_goals_made player_field_goal_made",
    player_kicking_points: "player_kicking_points",
    player_tackles_assists: "player_tackles_plus_ast player_tackles_assists",
    player_sacks: "player_sacks",
    player_fantasy_score: "player_fantasy_points",
  },
  hockey: {
    player_goals: "player_goals",
    player_points: "player_points",
    player_assists: "player_assists",
    player_shots_on_goal: "player_shots_on_goal",
    player_blocked_shots: "player_blocks player_blocked_shots",
    player_hits: "player_hits",
    player_faceoffs_won: "player_faceoffs_won",
    goalie_saves: "player_saves player_total_saves",
    goalie_goals_against: "player_goals_allowed",
    player_power_play_points: "player_power_play_points",
  },
};
const STAT_OF = Object.fromEntries(
  Object.entries(NAMES).map(([sport, stats]) => [sport, new Map(Object.entries(stats).flatMap(([stat, names]) => names.split(" ").map((n) => [n, stat] as const)))]),
) as Record<PropLineLeague["sport"], Map<string, string>>;

/** What to ask for: everything on one game that the desk can use. The base address and the key are the server's. */
export function parlayQuery(l: ParlayLeague, id: string): string {
  const q = new URLSearchParams({
    eventId: id,
    bookmakers: [PRIZEPICKS, ...APPS, ...PARLAY_BOOKS].join(","),
    markets: [...STAT_OF[l.sport].keys()].join(","),
    maxAgeSec: String(MAX_AGE_S),
    limit: "10000",
  });
  return `/sports/${l.key}/props?${q}`;
}

// ---------------------------------------------------------------------------
// Its games.

/** A game as it lists them. */
export interface ParlayGame {
  id: string;
  home: string;
  away: string;
  startsAt: string;
}

/** The games in its list, which is free to ask for. */
export const listedGames = (raw: unknown): ParlayGame[] =>
  (Array.isArray(raw) ? (raw as { id?: string; home_team?: string; away_team?: string; commence_time?: string }[]) : []).flatMap((e) => {
    const start = Date.parse(e?.commence_time ?? "");
    return e?.id && e.home_team && e.away_team && Number.isFinite(start) ? [{ id: e.id, home: e.home_team, away: e.away_team, startsAt: new Date(start).toISOString() }] : [];
  });

/** What the desk has of a league, whoever read it. */
export interface Before {
  feed?: ExtraFeed;
  offers: BoardOffer[];
  apps: AppLine[];
}

/** A game it can be asked for. */
export interface SpareGame extends ParlayGame {
  league: string;
  /** The id its lines and prices are saved under: PropLine's, for a game that had. */
  mine: string;
  teams: [string, string];
  start: number;
  /** When it was last read, by either, ms. */
  read: number | null;
}

/** PrizePicks' start and the sportsbooks' may differ by this much for the same game. */
const SAME_START_MS = 20 * 60_000;

/** Its games that the desk has lines on, which start at `starts`, each with when it was last read. */
export function spareGames(list: ParlayGame[], { feed, offers }: Before, league: string, starts: readonly number[]): SpareGame[] {
  const read = new Map((feed ? gamesIn(feed) : []).map((g) => [g.id, g.read]));
  const known = [...new Map(offers.flatMap((o) => (o.game && o.teams ? [[o.game, o] as const] : []))).values()];
  return list.flatMap((g) => {
    const teams: [string, string] = [teamCode(league, g.away), teamCode(league, g.home)];
    const start = Date.parse(g.startsAt);
    const had = known.find((o) => o.teams!.join() === teams.join() && Math.abs(Date.parse(o.startsAt) - start) <= SAME_GAME_MS);
    if (!starts.some((t) => Math.abs(t - start) <= SAME_START_MS)) return [];
    const mine = had?.game ?? g.id;
    return [{ ...g, league, startsAt: had?.startsAt ?? g.startsAt, mine, teams, start: had ? Date.parse(had.startsAt) : start, read: read.get(mine) ?? null }];
  });
}

// ---------------------------------------------------------------------------
// When to ask.

const MIN = 60_000;
/** What an answer takes. */
const COST = 3;
/** Kept back of the month's credits. */
export const RESERVE = 25;
/** A day may take this much of what the month has left: the next bad day may be tomorrow. */
const DAY_SHARE = 1 / 3;
/** From 100 minutes before a game it's read this often, like PropLine's own busiest time, and before that this often. */
const NEAR_MS = 10 * MIN;
const FAR_MS = 60 * MIN;
/** A look that comes this much early is on time. */
const SLACK_MS = 30_000;

/** Games today still has credits for. `left`: of the month's; null when it never said. */
export const readsLeft = (left: number | null, spentToday: number): number =>
  left == null ? 1 : Math.max(0, Math.floor(Math.min(left - RESERVE, (left + spentToday) * DAY_SHARE - spentToday) / COST));

/** How often a game is read, near its start and before: less when `room`, the games there are credits for, won't last. The start comes first. */
function paces(ahead: SpareGame[], room: number, now: number) {
  const sum = (f: (toGo: number) => number) => ahead.reduce((n, g) => n + f(g.start - now), 0);
  const near = sum((t) => Math.min(t, FAST_LEAD_MS) / NEAR_MS);
  const far = sum((t) => Math.max(0, t - FAST_LEAD_MS) / FAR_MS);
  return { near: NEAR_MS * Math.max(1, near / Math.max(1, room)), far: room > near ? FAR_MS * Math.max(1, far / (room - near)) : Infinity };
}

const dueAt = (games: SpareGame[], room: number, now: number): { g: SpareGame; at: number }[] => {
  const ahead = games.filter((g) => g.start - now > TOO_LATE_MS && g.start - now <= HORIZON_MS).sort((a, b) => a.start - b.start);
  const every = paces(ahead, room, now);
  return ahead.map((g) => ({ g, at: g.read == null ? now : Math.min(g.read + every.far, Math.max(g.start - FAST_LEAD_MS, g.read + every.near)) }));
};

/** The games to ask for now, the soonest first. */
export const gamesDue = (games: SpareGame[], room: number, now: number): SpareGame[] => dueAt(games, room, now).filter((x) => x.at - now <= SLACK_MS).map((x) => x.g).slice(0, room);

/** When the next one is due, ms. */
export function nextDue(games: SpareGame[], room: number, now: number): number | null {
  const at = Math.min(...dueAt(games, room, now).map((x) => x.at));
  return room > 0 && Number.isFinite(at) ? Math.max(now, at) : null;
}

// ---------------------------------------------------------------------------
// An answer.

interface Row {
  event_id?: string;
  bookmaker?: string;
  player?: string | null;
  market_key?: string;
  /** "FULL" for a whole game. */
  period?: string | null;
  line?: number | null;
  over_price?: number | null;
  under_price?: number | null;
  /** PrizePicks': "standard", "goblin" or "demon". */
  odds_type?: string | null;
  /** When its book was last seen with it. Not every one says, and then this is when it last changed or was read. */
  last_observed?: string | null;
  last_update?: string | null;
  selection_by_side?: Partial<Record<Side, { selection_id?: string | null; payout_multiplier?: number | null } | null>> | null;
}

/** A row the desk can use. */
interface Line {
  book: string;
  player: string;
  /** PropLine's name for it. */
  stat: string;
  line: number;
  seenAt: string;
  row: Row;
}

const linesOf = (rows: Row[], id: string, sport: PropLineLeague["sport"]): Line[] =>
  rows.flatMap((row) => {
    const { bookmaker: book, player, line } = row;
    const [stat, seenAt] = [STAT_OF[sport].get(row.market_key ?? ""), row.last_observed ?? row.last_update];
    if (row.event_id !== id || row.period !== "FULL" || !book || !player || typeof line !== "number" || !stat || !seenAt) return [];
    // Some numbers come as 16.049999237060547.
    return [{ book, player, stat, line: Math.round(line * 100) / 100, seenAt, row }];
  });

/** PrizePicks' lines are seen in passes half a minute apart. One this long behind the newest is off the board: those were 44 minutes behind. */
const GONE_MS = 2 * MIN;

/**
 * PrizePicks' normal lines that are up, as of the oldest sighting among them. One with two numbers has just moved. The one
 * seen last isn't always the new one (Dec 23, 2026: it said 5 for a minute after PrizePicks had 5.5), so it waits for the next read.
 */
function onBoard(all: Line[]): Line[] {
  // Goblins and demons aren't judged, and a combo of two players isn't one of the desk's lines.
  const normal = all.filter((l) => l.book === PRIZEPICKS && l.row.odds_type === "standard" && !l.player.includes(" + "));
  const newest = Math.max(...normal.map((l) => Date.parse(l.seenAt)));
  const up = normal.filter((l) => newest - Date.parse(l.seenAt) <= GONE_MS);
  const seenAt = up.map((l) => l.seenAt).sort()[0]!;
  return [...Map.groupBy(up, (l) => `${l.player}|${l.stat}`).values()].flatMap((same) => (new Set(same.map((l) => l.line)).size === 1 ? [{ ...same[0]!, seenAt }] : []));
}

/** A game's rows as PropLine sends them: for each book its markets, with an outcome for each side. */
function eventOf(rows: Row[], g: SpareGame, sport: PropLineLeague["sport"]): PropLineEvent {
  const all = linesOf(rows, g.id, sport);
  const outcomes = ({ book, player, stat, line, seenAt, row }: Line) =>
    ([["Over", "over"], ["Under", "under"]] as const).flatMap(([name, side]) => {
      const price = row[`${side}_price`];
      const own = row.selection_by_side?.[side];
      const said = book === PRIZEPICKS ? { dfs_odds_type: "standard", book_outcome_id: `${player}|${stat}` } : { payout_multiplier: own?.payout_multiplier, book_outcome_id: own?.selection_id };
      return price == null ? [] : [{ name, description: player, price, point: line, last_seen_at: seenAt, ...said }];
    });
  const books = Map.groupBy([...onBoard(all), ...all.filter((l) => l.book !== PRIZEPICKS)], (l) => l.book);
  return {
    id: g.mine,
    home_team: g.home,
    away_team: g.away,
    commence_time: g.startsAt,
    bookmakers: [...books].map(([key, lines]) => ({ key, markets: [...Map.groupBy(lines, (l) => l.stat)].map(([stat, own]) => ({ key: stat, outcomes: own.flatMap(outcomes) })) })),
  };
}

/**
 * A game out of its answer. What it doesn't say about a line comes from `before`: PrizePicks' id for it, which it keeps
 * when the number moves, the sides it takes, and since when a number that's still the same was up. One that isn't went up
 * since the last read, and counts from when it was seen. Players' names come from there too: it leaves the "Jr." off some,
 * and the name is what's looked up in the app. Null once the game is under way.
 */
export function parlayGame(rows: unknown, g: SpareGame, l: ParlayLeague, before: Before, now: number): PropLineGame | null {
  const game = propLineGame(eventOf(Array.isArray(rows) ? (rows as Row[]) : [], g, l.sport), l, now);
  if (!game) return null;
  const near = (x: { startsAt: string }) => Math.abs(Date.parse(x.startsAt) - g.start) <= SAME_GAME_MS;
  const offers = new Map(before.offers.filter(near).map((o) => [extraKey(o.league, o.player, o.stat), o]));
  const lines = new Map(before.apps.filter(near).map((a) => [`${a.app}|${extraKey(a.league, a.player, a.stat)}`, a]));
  const since = (same: boolean, was: string | undefined, seen: string) => (same ? (was ? { since: was } : {}) : { since: seen });
  return {
    ...game,
    offers: game.offers.map((o) => {
      const had = offers.get(extraKey(o.league, o.player, o.stat));
      return { ...o, id: had?.id ?? "", player: had?.player ?? o.player, sides: had?.sides ?? o.sides, ...since(had?.line === o.line, had?.since, game.boardAt!) };
    }),
    apps: game.apps.map((a) => {
      const had = lines.get(`${a.app}|${extraKey(a.league, a.player, a.stat)}`);
      if (!had) return { ...a, ...since(false, undefined, a.seenAt) };
      const same = had.line === a.line && had.over?.pays === a.over?.pays && had.under?.pays === a.under?.pays;
      const { player, as, who, team, opponent } = had;
      return { ...a, player, as, who, ...(team ? { team, opponent, game: undefined } : {}), ...since(same, had.since, a.seenAt) };
    }),
  };
}

/** Whether a saved app line is one this answer has anew. When it has none of an app's, nothing's known about those: Dabble's never are. */
export const inAnswer = (a: AppLine, g: SpareGame, answer: PropLineGame): boolean =>
  answer.apps.some((x) => x.app === a.app) && Math.abs(Date.parse(a.startsAt) - g.start) <= SAME_GAME_MS && (a.game?.id === g.mine || g.teams.includes(a.team ?? ""));
