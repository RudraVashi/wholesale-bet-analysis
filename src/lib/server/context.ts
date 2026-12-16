import "server-only";
import { availabilityReport, startingGoalies, type AvailabilityPayload } from "@/lib/availability";
import {
  buildContext,
  espnDay,
  normalizeInjuries,
  normalizeNews,
  normalizeScoreboard,
  type EspnInjuries,
  type EspnNews,
  type EspnScoreboard,
  type GameInfo,
  type InjuryNote,
  type NewsItem,
  type PlayerContext,
} from "@/lib/context";
import { normName } from "@/lib/pick";
import { RESEARCH_LEAGUES, type ResearchLeague } from "@/lib/research";
import { readJson, writeJson } from "@/lib/server/cache";
import { SPORT, findPlayer, getJson } from "@/lib/server/espn";

/**
 * Injury reports, scoreboards (home/away and team records) and player news
 * from ESPN's public JSON: free, keyless, unofficial. Injuries and games are
 * cached 10 minutes, news 30. If ESPN can't be reached, a copy up to 12 hours
 * old is used and its age is shown.
 */

const MIN = 60_000;
/** Who plays is settled in the last hour or two before a game, so these are read often. */
const INJURY_TTL = 10 * MIN;
const GAMES_TTL = 10 * MIN;
/** "Check again" reads past the copy above, but never more often than this. */
const RECHECK_TTL = 2 * MIN;
const NEWS_TTL = 30 * MIN;
const STALE_OK = 12 * 60 * MIN;
const NEWS_DAYS = 7;
const CONCURRENCY = 6;
const FANTASY_GAME: Record<ResearchLeague, string> = { NBA: "fba", NFL: "ffl", NHL: "fhl" };

type Got<T> = { v: T; at: string } | null;
const inflight = new Map<string, Promise<Got<unknown>>>();

function source<T>(key: string, ttl: number, load: () => Promise<T>): Promise<Got<T>> {
  // Keyed by how old a copy will do: someone asking for a newer one mustn't be handed an older one's answer.
  const run = `${key}@${ttl}`;
  const running = inflight.get(run) as Promise<Got<T>> | undefined;
  if (running) return running;
  const p = (async (): Promise<Got<T>> => {
    const hit = await readJson<{ at: number; v: T }>(key);
    if (hit && Date.now() - hit.at < ttl) return { v: hit.v, at: new Date(hit.at).toISOString() };
    try {
      const v = await load();
      const at = Date.now();
      await writeJson(key, { at, v });
      return { v, at: new Date(at).toISOString() };
    } catch {
      return hit && Date.now() - hit.at < STALE_OK ? { v: hit.v, at: new Date(hit.at).toISOString() } : null;
    }
  })().finally(() => inflight.delete(run));
  inflight.set(run, p);
  return p;
}

const base = (league: ResearchLeague) => `https://site.api.espn.com/apis/site/v2/sports/${SPORT[league].sport}/${SPORT[league].league}`;

export function getInjuries(league: ResearchLeague, ttl = INJURY_TTL): Promise<Got<InjuryNote[]>> {
  return source(`espn-injuries-${league}`, ttl, async () => normalizeInjuries(league, await getJson<EspnInjuries>(`${base(league)}/injuries`)));
}

export function getGames(league: ResearchLeague, day: string, ttl = GAMES_TTL): Promise<Got<GameInfo[]>> {
  // "-2": copies saved before starting goalies were read don't have them.
  return source(`espn-scoreboard-2-${league}-${day}`, ttl, async () =>
    normalizeScoreboard(league, await getJson<EspnScoreboard>(`${base(league)}/scoreboard?dates=${encodeURIComponent(day)}`)),
  );
}

/** Every injury report the desk can read, and who starts in goal in the NHL games of today and tomorrow. */
export async function getAvailability(fresh: boolean): Promise<AvailabilityPayload> {
  const ttl = fresh ? RECHECK_TTL : INJURY_TTL;
  const now = Date.now();
  const days = [...new Set([now, now + 24 * 60 * MIN].map((t) => espnDay(new Date(t).toISOString())))];
  const [injuries, nhl] = await Promise.all([
    Promise.all(RESEARCH_LEAGUES.map((l) => getInjuries(l, ttl))),
    Promise.all(days.map((d) => getGames("NHL", d, ttl))),
  ]);
  const goalies = startingGoalies(nhl.flatMap((g) => g?.v ?? []));
  return {
    observedAt: new Date().toISOString(),
    reports: RESEARCH_LEAGUES.map((l, i) => availabilityReport(l, injuries[i] ?? null, l === "NHL" ? goalies : [])),
  };
}

async function getNews(league: ResearchLeague, player: string, team: string | null): Promise<Got<NewsItem[]>> {
  const p = await findPlayer(league, player, team).catch(() => null);
  if (!p) return null;
  const got = await source(`espn-news2-${league}-${p.id}`, NEWS_TTL, async () =>
    normalizeNews(
      await getJson<EspnNews>(
        `https://site.api.espn.com/apis/fantasy/v2/games/${FANTASY_GAME[league]}/news/players?playerId=${encodeURIComponent(p.id)}&limit=8`,
      ),
      Date.now(),
      30,
    ),
  );
  if (!got) return null;
  const cutoff = Date.now() - NEWS_DAYS * 86_400_000;
  return { at: got.at, v: got.v.filter((n) => Date.parse(n.at) >= cutoff) };
}

export interface ContextRequest {
  league: ResearchLeague;
  player: string;
  team: string | null;
  opponent: string | null;
  startsAt: string | null;
}

/** Context for many players: one injury report and scoreboard per league and day, news per player. */
export async function playerContexts(reqs: ContextRequest[], opts: { news?: boolean } = {}): Promise<PlayerContext[]> {
  const withNews = opts.news ?? true;
  const dayOf = (r: ContextRequest) => espnDay(r.startsAt ?? new Date().toISOString());
  const leagues = [...new Set(reqs.map((r) => r.league))];
  const days = [...new Set(reqs.map((r) => `${r.league}|${dayOf(r)}`))];
  const [injuryList, gameList] = await Promise.all([
    Promise.all(leagues.map((l) => getInjuries(l))),
    Promise.all(days.map((k) => getGames(k.split("|")[0] as ResearchLeague, k.split("|")[1]!))),
  ]);
  const injuries = new Map(leagues.map((l, i) => [l, injuryList[i] ?? null]));
  const games = new Map(days.map((k, i) => [k, gameList[i] ?? null]));

  const news = new Map<string, Got<NewsItem[]>>();
  if (withNews) {
    const queue = [...new Map(reqs.map((r) => [`${r.league}|${normName(r.player)}`, r])).entries()];
    const worker = async () => {
      for (let next = queue.shift(); next; next = queue.shift()) news.set(next[0], await getNews(next[1].league, next[1].player, next[1].team));
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
  }

  return reqs.map((r) => {
    const inj = injuries.get(r.league) ?? null;
    const g = games.get(`${r.league}|${dayOf(r)}`) ?? null;
    const n = news.get(`${r.league}|${normName(r.player)}`) ?? null;
    return buildContext(r, {
      injuries: inj?.v ?? null,
      injuriesAt: inj?.at ?? null,
      games: g?.v ?? null,
      gamesAt: g?.at ?? null,
      news: n?.v ?? null,
      newsAt: n?.at ?? null,
    });
  });
}
