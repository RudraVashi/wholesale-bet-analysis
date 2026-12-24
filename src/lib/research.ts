/**
 * Player research from game logs: how often a player has cleared a line over
 * the last two seasons, recently, and against tonight's opponent, plus the
 * minutes trend and rest. Pure functions; the logs come from ESPN's public
 * JSON (see lib/server/espn.ts).
 *
 * History is context, not a price. Game logs can't see injuries, role changes
 * or tonight's matchup the way a betting market can, and on finished games
 * adding history to a book's price didn't make it more accurate. So the desk
 * shows it next to the market's chance, and counts it only where there's no price.
 */

import { gameDaysBetween } from "@/lib/format";
import { chanceAtLine, fitStat, HALF_LIFE_GAMES, historyChance } from "@/lib/model";

export type ResearchLeague = "NBA" | "NFL" | "NHL";
export const RESEARCH_LEAGUES: ResearchLeague[] = ["NBA", "NFL", "NHL"];

export const researchLeague = (l: string | null | undefined): ResearchLeague | null => {
  const up = (l ?? "").toUpperCase();
  return (RESEARCH_LEAGUES as string[]).includes(up) ? (up as ResearchLeague) : null;
};

export interface GameLogEntry {
  /** ISO date of the game. */
  date: string;
  /** Season label, e.g. "2026-27". */
  season: string;
  postseason: boolean;
  /** Opponent, in the desk's team codes (see canonTeam). */
  opp: string;
  home: boolean | null;
  /** ESPN stat names to numbers; shooting splits are separated (fieldGoalsMade, fieldGoalsAttempted). */
  stats: Record<string, number>;
  /** False while ESPN has no final result for the game; missing on older data. */
  final?: boolean;
  /** ESPN's id for the game: the same in every player's log, so two logs can be lined up. */
  gameId?: string;
  /** ESPN's id for the player's team that game: teammates share it, so their logs can be told from opponents'. */
  teamId?: string | null;
  /** Points in the first quarter, on a game whose play-by-play has been read (see lib/first-quarter): null for someone who wasn't on the floor in it. */
  firstQuarter?: number | null;
}

export interface PlayerLogs {
  /** The name the lines use. */
  name: string;
  espnId: string;
  espnName: string;
  team: string | null;
  /** Newest first. */
  logs: GameLogEntry[];
  /** Season labels covered, newest first. */
  seasons: string[];
}

// ---------------------------------------------------------------------------
// Team codes: ESPN and PrizePicks spell a few teams differently.

const TEAM_ALIAS: Record<ResearchLeague, Record<string, string>> = {
  NBA: { GS: "GSW", NO: "NOP", NY: "NYK", SA: "SAS", UTAH: "UTA", WSH: "WAS", PHO: "PHX", BRK: "BKN" },
  NFL: { WSH: "WAS", LAR: "LA", JAC: "JAX" },
  NHL: { UTAH: "UTA", LAK: "LA", NJD: "NJ", TBL: "TB", SJS: "SJ", VEG: "VGK", WAS: "WSH" },
};

export function canonTeam(league: ResearchLeague, code: string | null | undefined): string {
  const up = (code ?? "").toUpperCase().trim();
  return TEAM_ALIAS[league][up] ?? up;
}

// ---------------------------------------------------------------------------
// Stats: PrizePicks stat names to values from a log line.

type Stats = Record<string, number>;
type Formula = (s: Stats) => number | null;

const get = (s: Stats, k: string): number | null => (Number.isFinite(s[k]) ? s[k]! : null);
/** A sum where a missing part counts as zero, as long as one part is there (a receiver's log has no rushing columns). */
const sum =
  (...ks: string[]): Formula =>
  (s) => {
    const vals = ks.map((k) => get(s, k));
    return vals.every((v) => v == null) ? null : vals.reduce<number>((a, v) => a + (v ?? 0), 0);
  };
const one =
  (k: string): Formula =>
  (s) =>
    get(s, k);

const NBA: Record<string, Formula> = {
  points: one("points"),
  rebounds: one("totalRebounds"),
  assists: one("assists"),
  steals: one("steals"),
  blockedshots: one("blocks"),
  blocks: one("blocks"),
  turnovers: one("turnovers"),
  "3ptmade": one("threePointFieldGoalsMade"),
  "3ptattempted": one("threePointFieldGoalsAttempted"),
  fgmade: one("fieldGoalsMade"),
  fgattempted: one("fieldGoalsAttempted"),
  freethrowsmade: one("freeThrowsMade"),
  freethrowsattempted: one("freeThrowsAttempted"),
  twopointersmade: (s) => {
    const fg = get(s, "fieldGoalsMade");
    const three = get(s, "threePointFieldGoalsMade");
    return fg == null || three == null ? null : fg - three;
  },
  ptsrebsasts: sum("points", "totalRebounds", "assists"),
  ptsrebs: sum("points", "totalRebounds"),
  ptsasts: sum("points", "assists"),
  rebsasts: sum("totalRebounds", "assists"),
  blksstls: sum("blocks", "steals"),
  // PrizePicks NBA fantasy: points 1, rebounds 1.2, assists 1.5, steals 3, blocks 3, turnovers -1.
  fantasyscore: (s) => {
    const p = get(s, "points");
    if (p == null) return null;
    const v = (k: string) => get(s, k) ?? 0;
    return p + 1.2 * v("totalRebounds") + 1.5 * v("assists") + 3 * v("steals") + 3 * v("blocks") - v("turnovers");
  },
  doubledouble: (s) => {
    const cats = ["points", "totalRebounds", "assists", "steals", "blocks"].map((k) => get(s, k) ?? 0);
    return get(s, "points") == null ? null : cats.filter((c) => c >= 10).length >= 2 ? 1 : 0;
  },
};

const NFL: Record<string, Formula> = {
  passyards: one("passingYards"),
  passtds: one("passingTouchdowns"),
  passattempts: one("passingAttempts"),
  passcompletions: one("completions"),
  completions: one("completions"),
  int: one("interceptions"),
  interceptions: one("interceptions"),
  rushyards: one("rushingYards"),
  rushattempts: one("rushingAttempts"),
  rushtds: one("rushingTouchdowns"),
  receivingyards: one("receivingYards"),
  receptions: one("receptions"),
  rectargets: one("receivingTargets"),
  targets: one("receivingTargets"),
  rushrecyds: sum("rushingYards", "receivingYards"),
  passrushyds: sum("passingYards", "rushingYards"),
  rushrectds: sum("rushingTouchdowns", "receivingTouchdowns"),
  longestrush: one("longRushing"),
  longestreception: one("longReception"),
};

const NHL: Record<string, Formula> = {
  shotsongoal: one("shotsTotal"),
  shots: one("shotsTotal"),
  goals: one("goals"),
  assists: one("assists"),
  points: one("points"),
  powerplaypoints: sum("powerPlayGoals", "powerPlayAssists"),
  goaliesaves: one("saves"),
  saves: one("saves"),
  goalsagainst: one("goalsAgainst"),
  timeonice: one("timeOnIcePerGame"),
};

const FORMULAS: Record<ResearchLeague, Record<string, Formula>> = { NBA, NFL, NHL };

export const statKey = (stat: string) => stat.toLowerCase().replace(/[^a-z0-9]+/g, "");

/** Stat names that mean the same box-score number, mapped to one of them. */
const STAT_ALIASES: Record<string, string> = {
  blocks: "blockedshots",
  completions: "passcompletions",
  int: "interceptions",
  targets: "rectargets",
  shots: "shotsongoal",
  saves: "goaliesaves",
};

/** One key per distinct box-score number: aliases share a key. */
export const canonStatKey = (stat: string) => {
  const k = statKey(stat);
  return STAT_ALIASES[k] ?? k;
};

const FOOTBALL_PARTS = { rushrecyds: ["rushyards", "receivingyards"], passrushyds: ["passyards", "rushyards"], rushrectds: ["rushtds", "rectds"] };
/** What a stat adds up, where it's more than one number. */
const PARTS: Record<string, Record<string, string[]>> = {
  NBA: {
    ptsrebsasts: ["points", "rebounds", "assists"],
    ptsrebs: ["points", "rebounds"],
    ptsasts: ["points", "assists"],
    rebsasts: ["rebounds", "assists"],
    blksstls: ["blockedshots", "steals"],
  },
  NFL: FOOTBALL_PARTS,
  CFB: FOOTBALL_PARTS,
  NHL: { points: ["goals", "assists"] },
};

/** Whether two of a player's stats count some of the same things: rebounds, and rebounds + assists. */
export function sharePart(league: string, a: string, b: string): boolean {
  const parts = (stat: string) => PARTS[league.toUpperCase()]?.[canonStatKey(stat)] ?? [canonStatKey(stat)];
  const theirs = parts(b);
  return parts(a).some((p) => theirs.includes(p));
}

/** Every distinct stat the logs can compute for a league, as canonical keys. */
export const researchStats = (league: ResearchLeague) => Object.keys(FORMULAS[league]).filter((k) => !(k in STAT_ALIASES));

export function supportedStat(league: ResearchLeague, stat: string): boolean {
  return statKey(stat) in FORMULAS[league];
}

export function statValue(league: ResearchLeague, stat: string, e: Pick<GameLogEntry, "stats">): number | null {
  const f = FORMULAS[league][statKey(stat)];
  const v = f ? f(e.stats) : null;
  // Fantasy formulas add decimals: 26.799999999999997 → 26.8.
  return v == null ? null : Math.round(v * 100) / 100;
}

/**
 * One ESPN game-log stat cell to numbers: "29" → 29, "3-10" (made-attempted) → [3, 10],
 * "18:32" (time on ice) → 18.53 minutes, "-" → nothing.
 */
export function parseStatCell(name: string, cell: string): Record<string, number> {
  const out: Record<string, number> = {};
  const parts = name.split("-");
  const raw = (cell ?? "").trim();
  if (parts.length === 2) {
    const m = /^(\d+)-(\d+)$/.exec(raw);
    if (m) {
      out[parts[0]!] = Number(m[1]);
      out[parts[1]!] = Number(m[2]);
    }
    return out;
  }
  const clock = /^(\d+):(\d{2})$/.exec(raw);
  if (clock) {
    out[name] = Number(clock[1]) + Number(clock[2]) / 60;
    return out;
  }
  const n = Number(raw.replace(/,/g, ""));
  if (raw !== "" && raw !== "-" && Number.isFinite(n)) out[name] = n;
  return out;
}

/** One player's season as ESPN sends it. */
export interface EspnGamelog {
  filters?: { name?: string; value?: string; options?: { value?: string; displayValue?: string }[] }[];
  names?: string[];
  events?: Record<
    string,
    {
      atVs?: string;
      gameDate?: string;
      gameResult?: string;
      homeTeamId?: string;
      awayTeamId?: string;
      opponent?: { abbreviation?: string };
      eventNote?: string;
    }
  >;
  seasonTypes?: { displayName?: string; categories?: { events?: { eventId?: string; stats?: string[] }[] }[] }[];
}

/** Games that don't count, which ESPN lists under the regular season all the same: a quarter's play with no defense, or for a country. */
const EXHIBITION = /all[- ]star|rising stars|4 nations|olympic|world cup of hockey|pro bowl/i;

/** Regular-season and playoff games from one ESPN game log; preseason and exhibitions are left out. */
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
        if (!ev.eventId || !meta?.gameDate || out.has(ev.eventId) || EXHIBITION.test(meta.eventNote ?? "")) continue;
        const stats: Record<string, number> = {};
        (ev.stats ?? []).forEach((cell, i) => Object.assign(stats, parseStatCell(names[i] ?? `c${i}`, cell)));
        const home = meta.atVs === "vs" ? true : meta.atVs === "@" ? false : null;
        out.set(ev.eventId, {
          date: new Date(Date.parse(meta.gameDate)).toISOString(),
          season,
          postseason,
          opp: canonTeam(league, meta.opponent?.abbreviation),
          home,
          stats,
          final: Boolean(meta.gameResult),
          gameId: ev.eventId,
          teamId: home == null ? null : ((home ? meta.homeTeamId : meta.awayTeamId) ?? null),
        });
      }
    }
  }
  return [...out.values()];
}

// ---------------------------------------------------------------------------
// Research for one line

export type Mark = "hit" | "miss" | "push";

/** Hits among recent games. Landing exactly on a whole-number line is a tie, not a miss. */
export function recentRate(marks: Mark[]): { hits: number; decided: number; ties: number } {
  const ties = marks.filter((m) => m === "push").length;
  return { hits: marks.filter((m) => m === "hit").length, decided: marks.length - ties, ties };
}

export interface HitCount {
  n: number;
  hits: number;
  pushes: number;
  /** Hits over decided games; null with none. */
  rate: number | null;
}

export interface LineResearch {
  /** Logs exist for this stat. */
  supported: boolean;
  games: number;
  /** Newest first. */
  last10: Mark[];
  last10Values: number[];
  thisSeason: HitCount & { label: string | null };
  lastSeason: HitCount & { label: string | null };
  twoSeasons: HitCount;
  h2h: HitCount & { opp: string; values: number[] };
  avg: { last10: number | null; thisSeason: number | null; twoSeasons: number | null };
  /** Minutes (or ice time) per game, last 5 vs this season. Null where logs don't have it. */
  minutes: { last5: number | null; season: number | null };
  /** Current run of hits or misses. */
  streak: { mark: Mark; length: number } | null;
  /** Days from the last game played to this one: 1 is back-to-back nights. */
  restDays: number | null;
  /** Recency-weighted, shrunk hit rate over two seasons: the history's estimate. */
  history: number | null;
  /** Home and away games over two seasons, with the average. */
  venue: { home: HitCount & { avg: number | null }; away: HitCount & { avg: number | null } };
}

export { HALF_LIFE_GAMES, PRIOR_GAMES } from "@/lib/model";

const mark = (v: number, line: number): Mark => (v > line ? "hit" : v < line ? "miss" : "push");

function count(values: number[], line: number): HitCount {
  let hits = 0;
  let pushes = 0;
  for (const v of values) {
    const m = mark(v, line);
    if (m === "hit") hits += 1;
    else if (m === "push") pushes += 1;
  }
  const decided = values.length - pushes;
  return { n: values.length, hits, pushes, rate: decided > 0 ? hits / decided : null };
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** Where each league's logs have time played. */
export const MINUTES_KEY: Record<ResearchLeague, string | null> = { NBA: "minutes", NHL: "timeOnIcePerGame", NFL: null };

/** A game that started this long before a line's start is an earlier game, not this one. */
const EARLIER_MS = 6 * 3600_000;

/** The games before the one starting at `startsAt`; all of them when that's not known. */
export function gamesBefore<T extends Pick<GameLogEntry, "date">>(logs: T[], startsAt: string | null): T[] {
  const start = Date.parse(startsAt ?? "");
  return Number.isFinite(start) ? logs.filter((e) => Date.parse(e.date) < start - EARLIER_MS) : logs;
}

export function researchLine(
  league: ResearchLeague,
  stat: string,
  line: number,
  games: GameLogEntry[],
  opp: string | null,
  startsAt: string | null,
): LineResearch {
  const logs = gamesBefore(games, startsAt);
  const rows = logs
    .map((e) => ({ e, v: statValue(league, stat, e) }))
    .filter((r): r is { e: GameLogEntry; v: number } => r.v != null)
    .sort((a, b) => Date.parse(b.e.date) - Date.parse(a.e.date));
  const values = rows.map((r) => r.v);
  const seasons = [...new Set(rows.map((r) => r.e.season))];
  const inSeason = (label: string | undefined) => (label ? rows.filter((r) => r.e.season === label).map((r) => r.v) : []);
  const oppCode = opp ? canonTeam(league, opp) : "";
  const h2hValues = oppCode ? rows.filter((r) => r.e.opp === oppCode).map((r) => r.v) : [];
  const last10Values = values.slice(0, 10);
  const homeValues = rows.filter((r) => r.e.home === true).map((r) => r.v);
  const awayValues = rows.filter((r) => r.e.home === false).map((r) => r.v);


  let streak: LineResearch["streak"] = null;
  for (const v of values) {
    const m = mark(v, line);
    if (!streak) streak = { mark: m, length: 1 };
    else if (streak.mark === m) streak.length += 1;
    else break;
  }

  const mk = MINUTES_KEY[league];
  const mins = mk ? logs.map((e) => e.stats[mk]).filter((m): m is number => Number.isFinite(m)) : [];
  const sortedLogs = [...logs].sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  const thisSeasonMins = mk && sortedLogs[0] ? sortedLogs.filter((e) => e.season === sortedLogs[0]!.season).map((e) => e.stats[mk]).filter((m): m is number => Number.isFinite(m)) : [];
  const recentMins = mk ? sortedLogs.slice(0, 5).map((e) => e.stats[mk]).filter((m): m is number => Number.isFinite(m)) : [];

  const lastPlayed = sortedLogs[0]?.date;
  const restDays = lastPlayed && Number.isFinite(Date.parse(startsAt ?? "")) ? gameDaysBetween(lastPlayed, startsAt!) : null;

  return {
    supported: rows.length > 0,
    games: rows.length,
    last10: last10Values.map((v) => mark(v, line)),
    last10Values,
    thisSeason: { ...count(inSeason(seasons[0]), line), label: seasons[0] ?? null },
    lastSeason: { ...count(inSeason(seasons[1]), line), label: seasons[1] ?? null },
    twoSeasons: count(values, line),
    h2h: { ...count(h2hValues, line), opp: oppCode, values: h2hValues },
    avg: { last10: mean(last10Values), thisSeason: mean(inSeason(seasons[0])), twoSeasons: mean(values) },
    minutes: { last5: mean(recentMins), season: mean(thisSeasonMins.length ? thisSeasonMins : mins) },
    streak,
    restDays,
    // Backtested blend of a distribution model (with minutes) and the recency-weighted hit count.
    history: historyChance(
      values,
      mk ? rows.map((r) => r.e.stats[mk] ?? NaN) : null,
      line,
    ),
    venue: {
      home: { ...count(homeValues, line), avg: mean(homeValues) },
      away: { ...count(awayValues, line), avg: mean(awayValues) },
    },
  };
}

// ---------------------------------------------------------------------------
// Blending with the market

const logit = (p: number) => {
  const c = Math.min(0.995, Math.max(0.005, p));
  return Math.log(c / (1 - c));
};
const unlogit = (z: number) => 1 / (1 + Math.exp(-z));

const MARKET_WEIGHT = 2;
/** Below this many games, history barely counts. */
const FULL_HISTORY_GAMES = 20;

/**
 * Market and history averaged in log-odds, the market counting twice, history scaled down on
 * thin samples. Nothing is priced with it any more: the Track record scores it next to the
 * market alone, to see whether history ever starts to add something.
 */
export function blendChance(market: number | null, history: number | null, games: number): number | null {
  if (history == null) return market;
  if (market == null) return history;
  const wh = Math.min(1, games / FULL_HISTORY_GAMES);
  return unlogit((MARKET_WEIGHT * logit(market) + wh * logit(history)) / (MARKET_WEIGHT + wh));
}

/**
 * The market's chance of More at `line` when no book prices it, read off a
 * line they do price for the same player and stat: the average the market
 * implies there, with the spread from the player's own logs. Null without
 * enough logs (10 games) or for a stat the logs don't cover.
 */
export function impliedMarket(
  league: ResearchLeague,
  stat: string,
  logs: GameLogEntry[],
  anchor: { line: number; over: number },
  line: number,
): number | null {
  const values = logs
    .map((e) => ({ t: Date.parse(e.date), v: statValue(league, stat, e) }))
    .filter((r): r is { t: number; v: number } => r.v != null)
    .sort((a, b) => b.t - a.t)
    .map((r) => r.v);
  if (values.length < 10) return null;
  const fit = fitStat(values, HALF_LIFE_GAMES);
  return fit ? chanceAtLine(fit, anchor.line, anchor.over, line) : null;
}

export type ResearchSide = "over" | "under";

/** A home or away split is mentioned only with this many decided games and this big a gap from the overall rate. */
export const VENUE_MIN_GAMES = 10;
export const VENUE_GAP = 0.15;

const flipMark = (m: Mark): Mark => (m === "hit" ? "miss" : m === "miss" ? "hit" : m);
const flipCount = <T extends HitCount>(c: T): T => ({ ...c, hits: c.n - c.pushes - c.hits, rate: c.rate == null ? null : 1 - c.rate });

/** The same research scored for Less: a hit is a game under the line. */
export function forSide(r: LineResearch, side: ResearchSide): LineResearch {
  if (side === "over") return r;
  return {
    ...r,
    last10: r.last10.map(flipMark),
    thisSeason: flipCount(r.thisSeason),
    lastSeason: flipCount(r.lastSeason),
    twoSeasons: flipCount(r.twoSeasons),
    h2h: flipCount(r.h2h),
    venue: { home: flipCount(r.venue.home), away: flipCount(r.venue.away) },
    streak: r.streak ? { ...r.streak, mark: flipMark(r.streak.mark) } : null,
    history: r.history == null ? null : 1 - r.history,
  };
}

/**
 * Plain-English reasons for and against a pick, strongest first. Pass research
 * already scored for the side (see forSide); market is that side's chance.
 */
export function researchNotes(
  r: LineResearch,
  line: number,
  market: number | null,
  unit: string,
  side: ResearchSide = "over",
  /** Where tonight's game is, when known: adds the home or away split if it stands out. */
  tonight: "home" | "away" | null = null,
): { good: string[]; bad: string[] } {
  const good: string[] = [];
  const bad: string[] = [];
  if (!r.supported) return { good, bad: ["No game logs for this stat."] };
  const over = side === "over";
  const l10 = recentRate(r.last10);
  const n10 = r.last10.length;
  if (l10.decided >= 5) {
    const s = `${over ? "Cleared" : "Stayed under"} ${line} in ${l10.hits} of the last ${n10}${l10.ties ? `, tied it in ${l10.ties}` : ""}`;
    if (l10.hits / l10.decided >= 0.7) good.push(s);
    else if (l10.hits / l10.decided <= 0.4) bad.push(s);
  }
  if (r.avg.last10 != null) {
    const gap = (r.avg.last10 - line) * (over ? 1 : -1);
    const s = `Averaging ${r.avg.last10.toFixed(1)} over the last ${n10} (line ${line})`;
    if (gap >= Math.max(1, line * 0.1)) good.push(s);
    else if (gap <= -Math.max(1, line * 0.1)) bad.push(s);
  }
  if (r.h2h.n >= 2 && r.h2h.rate != null) {
    const s = `${r.h2h.hits} of ${r.h2h.n - r.h2h.pushes} ${over ? "over" : "under"} vs ${r.h2h.opp} in the last two seasons (${r.h2h.values.join(", ")})`;
    if (r.h2h.rate >= 0.67) good.push(s);
    else if (r.h2h.rate <= 0.34) bad.push(s);
  }
  if (r.minutes.last5 != null && r.minutes.season != null && r.minutes.season > 0) {
    const ch = r.minutes.last5 / r.minutes.season - 1;
    const s = `${unit} ${ch > 0 ? "up" : "down"}: ${r.minutes.last5.toFixed(1)} a game over the last 5 vs ${r.minutes.season.toFixed(1)} this season`;
    const helps = over ? ch >= 0.1 : ch <= -0.1;
    const hurts = over ? ch <= -0.1 : ch >= 0.1;
    if (helps) good.push(s);
    else if (hurts) bad.push(s);
  }
  // A streak isn't a reason either way: after runs of overs or unders the next game goes
  // that way about as often as the player usually does (src/lib/streaks.ts). The pages
  // show it as a neutral streak check instead.
  if (tonight && r.twoSeasons.rate != null) {
    const v = r.venue[tonight];
    const decided = v.n - v.pushes;
    // Splits are noisy: only a big gap on a fair sample is worth a line.
    if (v.rate != null && decided >= VENUE_MIN_GAMES && Math.abs(v.rate - r.twoSeasons.rate) >= VENUE_GAP) {
      const s = `${tonight === "home" ? "At home" : "On the road"}: ${v.hits} of ${decided} ${over ? "over" : "under"} (${Math.round(v.rate * 100)}%) vs ${Math.round(r.twoSeasons.rate * 100)}% in all games`;
      (v.rate > r.twoSeasons.rate ? good : bad).push(s);
    }
  }
  if (r.restDays != null && r.restDays <= 1) (over ? bad : good).push("Second game in two days");
  if (r.twoSeasons.n < 10) bad.push(`Only ${r.twoSeasons.n} games of history`);
  if (market != null && r.history != null && Math.abs(market - r.history) >= 0.12) {
    bad.push(`History (${Math.round(r.history * 100)}%) and the market (${Math.round(market * 100)}%) disagree: something may have changed`);
  }
  return { good, bad };
}

