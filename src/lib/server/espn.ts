import "server-only";
import { normName } from "@/lib/pick";
import { canonTeam, parseStatCell, type GameLogEntry, type PlayerLogs, type ResearchLeague } from "@/lib/research";
import { readJson, writeJson } from "@/lib/server/cache";

/**
 * Player game logs from ESPN's public site JSON (free, keyless, unofficial).
 * Player ids are cached for two weeks, last season's log for a month, and
 * this season's for three hours, so a board of 40 players costs a few seconds
 * once and nothing after.
 */

const SPORT: Record<ResearchLeague, { sport: string; league: string }> = {
  NBA: { sport: "basketball", league: "nba" },
  NFL: { sport: "football", league: "nfl" },
  NHL: { sport: "hockey", league: "nhl" },
};
const HOUR = 3600_000;
const DAY = 24 * HOUR;
const PLAYER_TTL = 14 * DAY;
const MISS_TTL = DAY;
const CURRENT_TTL = 3 * HOUR;
const PAST_TTL = 30 * DAY;
const CONCURRENCY = 6;

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": "edge-desk/1.0 (personal odds dashboard)" },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`ESPN HTTP ${res.status}`);
  return (await res.json()) as T;
}

async function cached<T>(key: string, ttl: (v: T) => number, load: () => Promise<T>): Promise<T> {
  const hit = await readJson<{ at: number; v: T }>(key);
  if (hit && Date.now() - hit.at < ttl(hit.v)) return hit.v;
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

async function findPlayer(league: ResearchLeague, name: string, team: string | null): Promise<Found> {
  const { sport, league: lg } = SPORT[league];
  return cached<Found>(
    `espn-player-${league}-${compact(name)}`,
    (v) => (v ? PLAYER_TTL : MISS_TTL),
    async () => {
      const qs = new URLSearchParams({ query: name, limit: "10", type: "player", sport, league: lg });
      const body = await getJson<EspnSearch>(`https://site.web.api.espn.com/apis/common/v3/search?${qs}`);
      const items = (body.items ?? []).filter((i) => i.id && (i.league ?? lg) === lg);
      const teamOf = (i: (typeof items)[number]) => i.teamRelationships?.[0]?.core?.abbreviation ?? null;
      const want = compact(name);
      const sameTeam = (i: (typeof items)[number]) => team != null && teamOf(i) != null && canonTeam(league, teamOf(i)) === canonTeam(league, team);
      const pick =
        items.find((i) => compact(i.displayName ?? "") === want && sameTeam(i)) ??
        items.find((i) => compact(i.displayName ?? "") === want) ??
        items.find((i) => sameTeam(i) && compact(i.displayName ?? "").endsWith(want.slice(-6)));
      return pick ? { id: pick.id!, name: pick.displayName ?? name, team: teamOf(pick) } : null;
    },
  );
}

interface EspnGamelog {
  filters?: { name?: string; value?: string; options?: { value?: string; displayValue?: string }[] }[];
  names?: string[];
  events?: Record<string, { atVs?: string; gameDate?: string; opponent?: { abbreviation?: string } }>;
  seasonTypes?: { displayName?: string; categories?: { events?: { eventId?: string; stats?: string[] }[] }[] }[];
}

async function gamelog(league: ResearchLeague, id: string, season: string | null): Promise<EspnGamelog> {
  const { sport, league: lg } = SPORT[league];
  const qs = season ? `?season=${encodeURIComponent(season)}` : "";
  return cached<EspnGamelog>(
    `espn-log-${league}-${id}-${season ?? "current"}`,
    () => (season ? PAST_TTL : CURRENT_TTL),
    () => getJson<EspnGamelog>(`https://site.web.api.espn.com/apis/common/v3/sports/${sport}/${lg}/athletes/${encodeURIComponent(id)}/gamelog${qs}`),
  );
}

/** Regular-season and playoff games from one ESPN game log; preseason is left out. */
export function normalizeGamelog(league: ResearchLeague, g: EspnGamelog): GameLogEntry[] {
  const names = g.names ?? [];
  const out = new Map<string, GameLogEntry>();
  for (const st of g.seasonTypes ?? []) {
    const label = st.displayName ?? "";
    if (/preseason/i.test(label)) continue;
    const season = label.split(" ")[0] ?? label;
    const postseason = /post|playoff/i.test(label);
    for (const cat of st.categories ?? []) {
      for (const ev of cat.events ?? []) {
        const meta = ev.eventId ? g.events?.[ev.eventId] : undefined;
        if (!ev.eventId || !meta?.gameDate || out.has(ev.eventId)) continue;
        const stats: Record<string, number> = {};
        (ev.stats ?? []).forEach((cell, i) => Object.assign(stats, parseStatCell(names[i] ?? `c${i}`, cell)));
        out.set(ev.eventId, {
          date: new Date(Date.parse(meta.gameDate)).toISOString(),
          season,
          postseason,
          opp: canonTeam(league, meta.opponent?.abbreviation),
          home: meta.atVs === "vs" ? true : meta.atVs === "@" ? false : null,
          stats,
        });
      }
    }
  }
  return [...out.values()];
}

export type LogsResult = PlayerLogs | { name: string; error: string };

/** This season and last for one player. */
export async function playerLogs(league: ResearchLeague, name: string, team: string | null): Promise<LogsResult> {
  const p = await findPlayer(league, name, team);
  if (!p) return { name, error: "Not found on ESPN" };
  const cur = await gamelog(league, p.id, null);
  const season = cur.filters?.find((f) => f.name === "season");
  const now = Number(season?.value);
  const prev = (season?.options ?? [])
    .map((o) => Number(o.value))
    .filter((v) => Number.isFinite(v) && v < now)
    .sort((a, b) => b - a)[0];
  const last = prev != null ? await gamelog(league, p.id, String(prev)) : null;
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

/** Logs for many players, a few at a time. Failures come back as errors, not exceptions. */
export async function researchLogs(league: ResearchLeague, players: { name: string; team: string | null }[]): Promise<LogsResult[]> {
  const out: LogsResult[] = new Array(players.length);
  let next = 0;
  async function worker() {
    while (next < players.length) {
      const i = next++;
      const p = players[i]!;
      try {
        out[i] = await playerLogs(league, p.name, p.team);
      } catch (err) {
        out[i] = { name: p.name, error: err instanceof Error ? err.message : "ESPN request failed" };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, players.length) }, worker));
  return out;
}
