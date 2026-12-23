import "server-only";
import { firstQuarterPoints } from "@/lib/first-quarter";
import { lastName, normName, whoIs } from "@/lib/names";
import { hasRecent, LAST_GAMES, recentKey, recentOf, type Recent, type RecentAsk } from "@/lib/recent";
import { canonTeam, normalizeGamelog, researchLeague, type EspnGamelog, type GameLogEntry, type PlayerLogs, type ResearchLeague } from "@/lib/research";
import { readJson, writeJson } from "@/lib/server/cache";

/**
 * Player game logs from ESPN's public site JSON (free, keyless, unofficial).
 * Player ids are cached for two weeks, last season's log for a month, and
 * this season's for three hours, so a board of 40 players costs a few seconds
 * once and nothing after.
 */

export const SPORT: Record<ResearchLeague, { sport: string; league: string }> = {
  NBA: { sport: "basketball", league: "nba" },
  NFL: { sport: "football", league: "nfl" },
  NHL: { sport: "hockey", league: "nhl" },
};
const HOUR = 3600_000;
const DAY = 24 * HOUR;
const PLAYER_TTL = 14 * DAY;
/** A player ESPN's search didn't have: it sometimes comes back empty for one it has, so this isn't believed for long. */
const MISS_TTL = 6 * HOUR;
const CURRENT_TTL = 3 * HOUR;
const PAST_TTL = 30 * DAY;
const CONCURRENCY = 6;

export async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": "edge-desk/1.0 (personal odds dashboard)" },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`ESPN HTTP ${res.status}`);
  return (await res.json()) as T;
}

/** A copy saved before `notBefore` is refetched, but no more often than this. */
const REFETCH_GAP = 15 * 60_000;

async function cached<T>(key: string, ttl: (v: T) => number, load: () => Promise<T>, notBefore = 0): Promise<T> {
  const hit = await readJson<{ at: number; v: T }>(key);
  const age = hit ? Date.now() - hit.at : Infinity;
  if (hit && age < ttl(hit.v) && (hit.at >= notBefore || age < REFETCH_GAP)) return hit.v;
  const v = await load();
  await writeJson(key, { at: Date.now(), v });
  return v;
}

interface EspnSearch {
  items?: {
    id?: string;
    displayName?: string;
    league?: string;
    isActive?: boolean;
    teamRelationships?: { core?: { abbreviation?: string } }[];
  }[];
}

type Found = { id: string; name: string; team: string | null } | null;

const compact = (s: string) => normName(s).replace(/\b(jr|sr|ii|iii|iv)\b/g, "").replace(/\s+/g, "");

/**
 * ESPN's id for a player, by name and team: two Sebastian Ahos play in the NHL. Cached two weeks.
 * ESPN's search finds nothing for some names as PrizePicks writes them ("Tre' Harris", "Kevin
 * Concepcion" for KC), so it's asked again without the punctuation, then for the last name alone.
 */
export async function findPlayer(league: ResearchLeague, name: string, team: string | null): Promise<Found> {
  const { sport, league: lg } = SPORT[league];
  return cached<Found>(
    `espn-player-${league}-${compact(name)}${team ? `-${canonTeam(league, team)}` : ""}`,
    (v) => (v ? PLAYER_TTL : MISS_TTL),
    async () => {
      for (const query of new Set([name, name.replace(/['’`.]/g, ""), lastName(name)])) {
        if (!query) continue;
        const qs = new URLSearchParams({ query, limit: "25", type: "player", sport, league: lg });
        const body = await getJson<EspnSearch>(`https://site.web.api.espn.com/apis/common/v3/search?${qs}`);
        const found = (body.items ?? [])
          .filter((i) => i.id && i.displayName && (i.league ?? lg) === lg)
          .map((i) => ({ id: i.id!, name: i.displayName!, team: i.teamRelationships?.[0]?.core?.abbreviation ?? null }));
        const who = whoIs(found, name, (p) => (team == null || p.team == null ? null : canonTeam(league, p.team) === canonTeam(league, team)));
        if (who) return who;
      }
      return null;
    },
  );
}

async function gamelog(league: ResearchLeague, id: string, season: string | null, notBefore = 0): Promise<EspnGamelog> {
  const { sport, league: lg } = SPORT[league];
  const qs = season ? `?season=${encodeURIComponent(season)}` : "";
  return cached<EspnGamelog>(
    `espn-log-${league}-${id}-${season ?? "current"}`,
    () => (season ? PAST_TTL : CURRENT_TTL),
    () => getJson<EspnGamelog>(`https://site.web.api.espn.com/apis/common/v3/sports/${sport}/${lg}/athletes/${encodeURIComponent(id)}/gamelog${qs}`),
    notBefore,
  );
}

/** The season before a log's, as ESPN numbers them, when the player has one. */
function seasonBefore(g: EspnGamelog): string | null {
  const season = g.filters?.find((f) => f.name === "season");
  const now = Number(season?.value);
  const earlier = (season?.options ?? []).map((o) => Number(o.value)).filter((v) => Number.isFinite(v) && v < now);
  return earlier.length ? String(Math.max(...earlier)) : null;
}

export type LogsResult = PlayerLogs | { name: string; error: string };

/**
 * This season and last for one player. `notBefore` (ms) refetches this
 * season's log if the saved copy is older, e.g. to see a game that just ended.
 */
export async function playerLogs(league: ResearchLeague, name: string, team: string | null, notBefore = 0): Promise<LogsResult> {
  const p = await findPlayer(league, name, team);
  if (!p) return { name, error: "Not found on ESPN" };
  const cur = await gamelog(league, p.id, null, notBefore);
  const prev = seasonBefore(cur);
  const last = prev != null ? await gamelog(league, p.id, prev) : null;
  const logs = [...normalizeGamelog(league, cur), ...(last ? normalizeGamelog(league, last) : [])].sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  return {
    name,
    espnId: p.id,
    espnName: p.name,
    team: p.team,
    logs,
    seasons: [...new Set(logs.map((l) => l.season))],
  };
}

/** What each player scored in a finished NBA game's first quarter, by ESPN's player id (see lib/first-quarter). Asked for again later when its play-by-play can't say. */
export const firstQuarterOf = (gameId: string): Promise<Record<string, number> | null> =>
  cached(
    `espn-quarter-NBA-${gameId}`,
    (v) => (v ? PAST_TTL : REFETCH_GAP),
    async () => firstQuarterPoints(await getJson(`https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=${encodeURIComponent(gameId)}`)),
  );

/** Runs `work` for each item, a few at a time. */
async function eachOf<T, R>(items: T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await work(items[i]!);
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, worker));
  return out;
}

/** Logs for many players, a few at a time. Failures come back as errors, not exceptions. */
export function researchLogs(league: ResearchLeague, players: { name: string; team: string | null }[]): Promise<LogsResult[]> {
  return eachOf(players, async (p): Promise<LogsResult> => {
    try {
      return await playerLogs(league, p.name, p.team);
    } catch (err) {
      return { name: p.name, error: err instanceof Error ? err.message : "ESPN request failed" };
    }
  });
}

/** Read again after this long, so a page asking for a whole night's players doesn't reopen every file. */
const MEMO_MS = 10 * 60_000;
const MEMO_PLAYERS = 1000;
const memo = new Map<string, { at: number; logs: Promise<GameLogEntry[]> }>();

/** A player's latest games: this season's, with last season's when there aren't `games` of them yet. */
async function latestGames(league: ResearchLeague, name: string, team: string | null, games: number): Promise<GameLogEntry[]> {
  const p = await findPlayer(league, name, team);
  if (!p) return [];
  const cur = await gamelog(league, p.id, null);
  const logs = normalizeGamelog(league, cur);
  const prev = logs.length < games ? seasonBefore(cur) : null;
  return prev ? [...logs, ...normalizeGamelog(league, await gamelog(league, p.id, prev))] : logs;
}

/** What each player did lately in each stat asked for, by recentKey. Null where box scores can't say; missing where ESPN didn't answer. */
export async function recentGames(asks: RecentAsk[], now = Date.now()): Promise<Record<string, Recent | null>> {
  const out: Record<string, Recent | null> = {};
  const players = new Map<string, RecentAsk[]>();
  for (const a of asks) {
    const rl = researchLeague(a.league);
    if (!rl || !hasRecent(a)) {
      out[recentKey(a)] = null;
      continue;
    }
    const k = `${rl}|${compact(a.player)}|${a.team ?? ""}`;
    players.set(k, [...(players.get(k) ?? []), a]);
  }
  await eachOf([...players], async ([k, list]) => {
    const { league, player, team } = list[0]!;
    const rl = researchLeague(league)!;
    let hit = memo.get(k);
    if (!hit || now - hit.at > MEMO_MS) {
      // More than the pages count, to see a break further back.
      hit = { at: now, logs: latestGames(rl, player, team, 2 * LAST_GAMES) };
      if (memo.size >= MEMO_PLAYERS) memo.clear();
      memo.set(k, hit);
    }
    try {
      const logs = await hit.logs;
      for (const a of list) out[recentKey(a)] = recentOf(rl, a.stat, logs, a.startsAt);
    } catch {
      memo.delete(k);
    }
  });
  return out;
}
