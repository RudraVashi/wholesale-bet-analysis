import { firstQuarterPoints, isFirstQuarter } from "@/lib/first-quarter";
import { personKey, whoIs } from "@/lib/names";
import { canonTeam, parseStatCell, researchLeague, statKey, statValue } from "@/lib/research";

/**
 * What every player did in a finished game, from ESPN's page for the game: one request scores every line on it, where
 * a player's own log takes one each. Scoring every line the desk judges, and not only the few it liked, is what says
 * whether its chances are right: a night has some thirty picks and thousands of lines. Pure: lib/server/box-scores
 * does the reading.
 */

export type BoxLeague = "NBA" | "NHL" | "NFL" | "CFB";
export const BOX_LEAGUES: readonly BoxLeague[] = ["NBA", "NHL", "NFL", "CFB"];

export interface BoxPlayer {
  id: string;
  name: string;
  team: string;
  /** The numbers by the names ESPN's game logs use. Null for someone listed who didn't play. */
  stats: Record<string, number> | null;
  /** Points in the first quarter (NBA): null for someone who wasn't on the floor in it, missing when that can't be said. */
  firstQuarter?: number | null;
}

export interface BoxScore {
  id: string;
  league: BoxLeague;
  start: string;
  /** Home, away. */
  teams: [string, string];
  final: boolean;
  players: BoxPlayer[];
}

/** What's used of ESPN's page for one game. */
interface EspnSummary {
  header?: {
    id?: string;
    competitions?: { date?: string; status?: { type?: { completed?: boolean } }; competitors?: { homeAway?: string; team?: { abbreviation?: string } }[] }[];
  };
  boxscore?: {
    players?: {
      team?: { abbreviation?: string };
      statistics?: { name?: string | null; keys?: string[]; athletes?: { didNotPlay?: boolean; athlete?: { id?: string; displayName?: string }; stats?: string[] }[] }[];
    }[];
  };
}

/** The page's names for numbers the game logs call something else. */
const CALLED: Record<string, string> = { rebounds: "totalRebounds", timeOnIce: "timeOnIcePerGame" };

/** What a football player who's anywhere in the offense's part has none of when the page leaves it out. */
const OFFENSE: Record<string, string[]> = {
  passing: ["completions", "passingAttempts", "passingYards", "passingTouchdowns", "interceptions"],
  rushing: ["rushingAttempts", "rushingYards", "rushingTouchdowns", "longRushing"],
  receiving: ["receptions", "receivingYards", "receivingTouchdowns", "longReception"],
};
/** The parts of a football page to read. The defense's has an "interceptions" of its own. */
const PARTS = new Set([...Object.keys(OFFENSE), "kicking", "fumbles"]);

const isFootball = (league: BoxLeague) => league === "NFL" || league === "CFB";
const teamCode = (league: BoxLeague, code: string | undefined) => {
  const known = researchLeague(league);
  return known ? canonTeam(known, code) : (code ?? "").toUpperCase();
};

/** One game's page as the desk keeps it. Null when it isn't one. */
export function normalizeBox(league: BoxLeague, raw: unknown): BoxScore | null {
  const { header, boxscore } = (raw ?? {}) as EspnSummary;
  const game = header?.competitions?.[0];
  const side = (which: string) => game?.competitors?.find((c) => c.homeAway === which)?.team?.abbreviation;
  const [home, away] = [side("home"), side("away")];
  if (!header?.id || !game?.date || !home || !away) return null;

  const players = new Map<string, BoxPlayer>();
  for (const t of boxscore?.players ?? []) {
    const team = teamCode(league, t.team?.abbreviation);
    for (const part of t.statistics ?? []) {
      if (isFootball(league) && !PARTS.has(part.name ?? "")) continue;
      // "completions/passingAttempts" and "fieldGoalsMade-fieldGoalsAttempted" are both two numbers in one.
      const keys = (part.keys ?? []).map((k) => CALLED[k] ?? k.replace("/", "-"));
      for (const a of part.athletes ?? []) {
        const [id, name] = [a.athlete?.id, a.athlete?.displayName];
        if (!id || !name) continue;
        const had = players.get(id) ?? { id, name, team, stats: null };
        if (!a.didNotPlay && a.stats?.length) had.stats = Object.assign(had.stats ?? {}, ...a.stats.map((cell, i) => parseStatCell(keys[i] ?? "", cell.replace("/", "-"))));
        players.set(id, had);
      }
    }
  }
  for (const p of players.values()) {
    if (!p.stats) continue;
    if (isFootball(league)) for (const k of Object.values(OFFENSE).flat()) p.stats[k] ??= 0;
    if (league === "NHL" && p.stats.goals != null && p.stats.assists != null) p.stats.points = p.stats.goals + p.stats.assists;
  }
  const quarter = league === "NBA" ? firstQuarterPoints(raw) : null;
  if (quarter) for (const p of players.values()) p.firstQuarter = quarter[p.id] ?? null;
  return { id: header.id, league, start: new Date(Date.parse(game.date)).toISOString(), teams: [teamCode(league, home), teamCode(league, away)], final: game.status?.type?.completed === true, players: [...players.values()] };
}

/** Numbers the page has and the players' game logs don't. */
const ALSO: Partial<Record<BoxLeague, Record<string, string[]>>> = {
  NBA: { offensiverebounds: ["offensiveRebounds"], defensiverebounds: ["defensiveRebounds"] },
  NHL: { blockedshots: ["blockedShots"], hits: ["hits"], faceoffswon: ["faceoffsWon"] },
  NFL: { anytimetds: ["rushingTouchdowns", "receivingTouchdowns"], kickingpoints: ["totalKickingPoints"], fgmade: ["fieldGoalsMade"] },
};

/** A player's number for one of PrizePicks' stats. Null when the page doesn't say. */
export function boxStat(league: BoxLeague, stat: string, p: BoxPlayer): number | null {
  if (!p.stats) return null;
  if (isFirstQuarter(stat)) return p.firstQuarter ?? null;
  // College football has the NFL's stats.
  const as = league === "CFB" ? "NFL" : league;
  const also = ALSO[as]?.[statKey(stat)]?.map((k) => p.stats![k]);
  if (also) return also.every((v) => v != null) ? also.reduce<number>((a, v) => a + v!, 0) : null;
  return statValue(as, stat, { stats: p.stats });
}

/** A line's game may start later than announced. */
const SAME_GAME_MS = 4 * 3600_000;

export type Outcome =
  /** The player's number. */
  | { actual: number }
  /** Not in the game: the apps take the pick off. */
  | { out: true }
  /** There's no telling from the page: why not. */
  | { unknown: "no game" | "not over" | "not listed" | "no such stat" };

/** What a player did in a line's game, given the games of its day. Names are matched as everywhere else, on the player's team where that's known. */
export function outcomeOf(line: { player: string; team?: string | null; opponent?: string | null; stat: string; startsAt: string | null }, games: BoxScore[]): Outcome {
  const start = Date.parse(line.startsAt ?? "");
  const near = games.filter((g) => Math.abs(Date.parse(g.start) - start) <= SAME_GAME_MS);
  const league = near[0]?.league;
  if (!league) return { unknown: "no game" };
  const teams = [line.team, line.opponent].flatMap((t) => (t ? [teamCode(league, t)] : []));
  const theirs = near.filter((g) => teams.some((t) => g.teams.includes(t)));
  const among = (list: BoxScore[]) => list.flatMap((g) => g.players.map((p) => ({ g, p, name: p.name })));
  const mine = teams[0];
  const find = (list: BoxScore[]) => {
    const all = among(list);
    const same = all.filter((x) => personKey(x.name) === personKey(line.player));
    if (same.length === 1) return same[0]!;
    if (!same.length) return whoIs(all, line.player, (x) => (mine ? x.p.team === mine : null));
    // Two of the same name: the one on the player's team, and no guess where that doesn't settle it.
    const on = same.filter((x) => x.p.team === mine);
    return on.length === 1 ? on[0]! : null;
  };
  // Not every source's team codes are ESPN's, so without a game of theirs it's by name among all of the day's.
  const who = find(theirs.length ? theirs : near);
  if (!who) {
    // With no game of theirs either, it isn't among the ones there are.
    if (!theirs.length) return { unknown: among(near).some((x) => personKey(x.name) === personKey(line.player)) ? "not listed" : "no game" };
    if (theirs.length > 1) return { unknown: "not listed" };
    if (!theirs[0]!.final) return { unknown: "not over" };
    // Everyone who dressed is on a basketball or hockey page. A football page leaves out whoever had no numbers at all.
    return isFootball(league) ? { unknown: "not listed" } : { out: true };
  }
  if (!who.g.final) return { unknown: "not over" };
  if (!who.p.stats) return { out: true };
  const actual = boxStat(league, line.stat, who.p);
  return actual == null ? { unknown: "no such stat" } : { actual };
}
