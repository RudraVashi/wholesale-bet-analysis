/**
 * What game logs can't see: injury reports, the latest player news (which
 * also catches suspensions, illness, rest and other off-court issues), and
 * where tonight's game is. All from ESPN's public JSON, free and keyless.
 * Pure: the fetching is in lib/server/context.ts.
 */
import { normName, personKey } from "@/lib/names";
import { canonTeam, type ResearchLeague } from "@/lib/research";

// ---------------------------------------------------------------------------
// Injury reports

/** How likely the player is to miss the next game, most serious first. */
export type InjuryLevel = "out" | "ir" | "doubtful" | "questionable" | "day-to-day" | "probable" | "active";
const SEVERITY: InjuryLevel[] = ["out", "ir", "doubtful", "questionable", "day-to-day", "probable", "active"];

export interface InjuryNote {
  player: string;
  team: string;
  position: string | null;
  level: InjuryLevel;
  /** ESPN's status word, e.g. "Out", "Day-To-Day". */
  status: string;
  /** Body part, e.g. "Shoulder". */
  part: string | null;
  /** The latest one-line note, usually about the next game. */
  note: string | null;
  updated: string | null;
  returnDate: string | null;
}

/**
 * The note is about the next game and changes more often than the status
 * (a player can be "Out" with a note saying "questionable for Monday"), so it
 * wins when it says something clear.
 */
export function injuryLevel(status: string, note: string | null): InjuryLevel {
  const s = status.toLowerCase();
  const n = (note ?? "").toLowerCase();
  if (/injured reserve|^ir\b/.test(s)) return "ir";
  if (/\b(won't|will not) (play|suit up|be available)|\bruled out\b|\bwill miss\b|\bis out\b|\bremains out\b|\bout for\b/.test(n)) return "out";
  if (/\bdoubtful\b/.test(n)) return "doubtful";
  if (/\bquestionable\b|game-time decision/.test(n)) return "questionable";
  if (/\bprobable\b/.test(n)) return "probable";
  if (/\b(will play|is available|cleared to (play|return)|expected to play|off the injury report|will return|active for)\b/.test(n)) return "active";
  if (s === "out") return "out";
  if (s === "doubtful") return "doubtful";
  if (s === "questionable") return "questionable";
  if (s === "probable") return "probable";
  if (s === "active") return "active";
  return "day-to-day";
}

export const LEVEL_WORD: Record<InjuryLevel, string> = {
  out: "out",
  ir: "injured reserve",
  doubtful: "doubtful",
  questionable: "questionable",
  "day-to-day": "day-to-day",
  probable: "probable",
  active: "active",
};

interface EspnInjury {
  status?: string;
  date?: string;
  shortComment?: string;
  athlete?: { displayName?: string; position?: { abbreviation?: string }; team?: { abbreviation?: string } };
  details?: { type?: string; returnDate?: string };
}
export interface EspnInjuries {
  injuries?: { injuries?: EspnInjury[] }[];
}

export function normalizeInjuries(league: ResearchLeague, raw: EspnInjuries): InjuryNote[] {
  const out: InjuryNote[] = [];
  for (const t of raw.injuries ?? []) {
    for (const i of t.injuries ?? []) {
      const name = i.athlete?.displayName?.trim();
      const team = i.athlete?.team?.abbreviation;
      if (!name || !team) continue;
      const note = i.shortComment?.trim() || null;
      out.push({
        player: name,
        team: canonTeam(league, team),
        position: i.athlete?.position?.abbreviation ?? null,
        level: injuryLevel(i.status ?? "", note),
        status: i.status ?? "",
        part: i.details?.type ?? null,
        note,
        updated: i.date ?? null,
        returnDate: i.details?.returnDate ?? null,
      });
    }
  }
  return out;
}

/**
 * Finds players on a report. Two players can share a name, so a listing on another team isn't this
 * player's, unless the report doesn't know their team at all (its code may be spelled another way).
 * `teams`: every team the report covers, when `notes` is only part of it.
 * "Active" listings come back too: see InjuryLevel.
 */
export function listingFinder(
  league: ResearchLeague,
  notes: InjuryNote[],
  teams: string[] = notes.map((i) => i.team),
): (player: string, team: string | null) => InjuryNote | null {
  const byName = new Map<string, InjuryNote[]>();
  for (const i of notes) {
    const k = personKey(i.player);
    byName.set(k, [...(byName.get(k) ?? []), i]);
  }
  const known = new Set(teams);
  return (player, team) => {
    const named = byName.get(personKey(player)) ?? [];
    const code = team ? canonTeam(league, team) : null;
    return named.find((i) => i.team === code) ?? (code && known.has(code) ? null : (named[0] ?? null));
  };
}

// ---------------------------------------------------------------------------
// Tonight's game: home or away, and each team's home and road records

export interface TeamRecord {
  total: string | null;
  home: string | null;
  road: string | null;
}

export interface GameInfo {
  start: string;
  home: string;
  away: string;
  neutral: boolean;
  records: Record<string, TeamRecord>;
  /** Who starts in goal for each team, when ESPN says (NHL). */
  goalies?: Record<string, { player: string; confirmed: boolean }>;
}

export interface EspnScoreboard {
  events?: {
    date?: string;
    competitions?: {
      neutralSite?: boolean;
      competitors?: {
        homeAway?: string;
        team?: { abbreviation?: string };
        records?: { name?: string; type?: string; summary?: string }[];
        probables?: { name?: string; athlete?: { displayName?: string }; status?: { type?: string } }[];
      }[];
    }[];
  }[];
}

export function normalizeScoreboard(league: ResearchLeague, raw: EspnScoreboard): GameInfo[] {
  const out: GameInfo[] = [];
  for (const e of raw.events ?? []) {
    const c = e.competitions?.[0];
    const home = c?.competitors?.find((t) => t.homeAway === "home");
    const away = c?.competitors?.find((t) => t.homeAway === "away");
    if (!e.date || !home?.team?.abbreviation || !away?.team?.abbreviation) continue;
    const records: Record<string, TeamRecord> = {};
    const goalies: NonNullable<GameInfo["goalies"]> = {};
    for (const t of [home, away]) {
      const team = canonTeam(league, t.team!.abbreviation);
      const rec = (type: string) => t.records?.find((r) => (r.type ?? r.name ?? "").toLowerCase() === type)?.summary ?? null;
      records[team] = { total: rec("total"), home: rec("home"), road: rec("road") };
      const g = t.probables?.find((p) => p.name === "probableStartingGoalie");
      if (g?.athlete?.displayName) goalies[team] = { player: g.athlete.displayName, confirmed: g.status?.type === "confirmed" };
    }
    out.push({
      start: new Date(Date.parse(e.date)).toISOString(),
      home: canonTeam(league, home.team.abbreviation),
      away: canonTeam(league, away.team.abbreviation),
      neutral: Boolean(c?.neutralSite),
      records,
      ...(Object.keys(goalies).length ? { goalies } : {}),
    });
  }
  return out;
}

const SAME_GAME_MS = 12 * 3600_000;

/** The team's game nearest the start time, within 12 hours. */
export function findGame(games: GameInfo[], team: string, startsAt: string | null): GameInfo | null {
  const t = Date.parse(startsAt ?? "");
  const mine = games.filter((g) => g.home === team || g.away === team);
  if (!Number.isFinite(t)) return mine.length === 1 ? mine[0]! : null;
  return mine.find((g) => Math.abs(Date.parse(g.start) - t) < SAME_GAME_MS) ?? null;
}

/** ESPN scoreboard days are US Eastern dates, YYYYMMDD. */
export function espnDay(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(
    new Date(iso),
  );
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}${get("month")}${get("day")}`;
}

// ---------------------------------------------------------------------------
// Player news

export interface NewsItem {
  at: string;
  headline: string;
  /** The longer write-up, trimmed. */
  story: string | null;
  /** True for a note about this player (ESPN's Rotowire blurbs), false for a general story. */
  player: boolean;
}

export interface EspnNews {
  feed?: { headline?: string; story?: string; description?: string; published?: string; type?: string }[];
}

const strip = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

/** Newest first, from the last week. */
export function normalizeNews(raw: EspnNews, now: number, days = 7): NewsItem[] {
  return (raw.feed ?? [])
    .filter((f) => f.headline && f.published && now - Date.parse(f.published) <= days * 86_400_000)
    .map((f) => ({
      at: new Date(Date.parse(f.published!)).toISOString(),
      headline: strip(f.headline!),
      story: f.story || f.description ? strip(f.story ?? f.description ?? "").slice(0, 280) || null : null,
      player: /rotowire/i.test(f.type ?? ""),
    }))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

/**
 * The player's own news: player notes, plus stories that name them in the
 * headline. Highlights, rankings and betting columns are left out.
 */
export function aboutPlayer(items: NewsItem[], player: string): NewsItem[] {
  const last = normName(player).replace(/\b(jr|sr|ii|iii|iv)\b/g, "").trim().split(" ").pop() ?? "";
  return items.filter(
    (n) =>
      !/highlights|rankings|mock draft|best bets|picks? and predictions|\bodds\b|takeaways|power rank/i.test(n.headline) &&
      (n.player || (last.length > 2 && normName(n.headline).includes(last))),
  );
}

/** Words in the news worth a second look before playing. */
const FLAGS: [RegExp, string][] = [
  [/\bsuspen/i, "suspension"],
  [/personal (reasons?|matter)|away from the team|not with the team|bereavement|family matter/i, "personal matter"],
  [/\barrest|\blegal\b|\bcharged\b|investigation/i, "legal issue"],
  [/\billness\b|\bsick\b|\bflu\b|\bill\b(?!-)/i, "illness"],
  [/minutes (restriction|limit)|snap count|pitch count|limited (minutes|snaps|role)|on a restriction/i, "playing-time limit"],
  [/\bload management\b|\brest(ed|ing)? (on|for|tonight)|\bto rest\b/i, "rest"],
  [/\btrade[ds]?\b|trade (talks|rumors|block)/i, "trade talk"],
  [/\bbenched\b|\bdemoted\b|out of the (rotation|lineup)|\bhealthy scratch/i, "role cut"],
  [/\bmoved (into|to) the starting|\bwill start\b|\bstarting (lineup|role)|\bpromoted\b/i, "bigger role"],
];

export function newsFlags(texts: string[]): string[] {
  const all = texts.join(" \n ");
  return FLAGS.filter(([re]) => re.test(all)).map(([, label]) => label);
}

// ---------------------------------------------------------------------------
// One player's context

export interface PlayerContext {
  league: ResearchLeague;
  player: string;
  /** Where the player's team plays tonight; null when the game isn't on ESPN's scoreboard. */
  venue: "home" | "away" | "neutral" | null;
  opponent: string | null;
  team: string | null;
  teamRecord: TeamRecord | null;
  oppRecord: TeamRecord | null;
  /** The player's own listing; null when not on the report (or the report is unavailable: see asOf). */
  injury: InjuryNote | null;
  /** Out, doubtful or questionable, most serious first (injured reserve left out: long gone from the stats). */
  teammatesOut: InjuryNote[];
  opponentsOut: InjuryNote[];
  news: NewsItem[];
  /** Words in the injury note or the week's news worth a look, e.g. "suspension". */
  flags: string[];
  /** When each source was read; null when it couldn't be. */
  asOf: { injuries: string | null; games: string | null; news: string | null };
}

const MISSING: InjuryLevel[] = ["out", "doubtful", "questionable"];
const bySeverity = (a: InjuryNote, b: InjuryNote) =>
  SEVERITY.indexOf(a.level) - SEVERITY.indexOf(b.level) || Date.parse(b.updated ?? "") - Date.parse(a.updated ?? "");

export function buildContext(
  req: { league: ResearchLeague; player: string; team: string | null; opponent: string | null; startsAt: string | null },
  sources: {
    injuries: InjuryNote[] | null;
    injuriesAt: string | null;
    games: GameInfo[] | null;
    gamesAt: string | null;
    news: NewsItem[] | null;
    newsAt: string | null;
  },
): PlayerContext {
  const want = personKey(req.player);
  const team = req.team ? canonTeam(req.league, req.team) : null;
  const injuries = sources.injuries ?? [];
  const listed = listingFinder(req.league, injuries)(req.player, req.team);
  // "Active" listings (NFL practice reports) mean the player is playing: not an injury to show.
  const injury = listed && listed.level !== "active" ? listed : null;
  const myTeam = team ?? listed?.team ?? null;
  const game = myTeam && sources.games ? findGame(sources.games, myTeam, req.startsAt) : null;
  const opponent = game ? (game.home === myTeam ? game.away : game.home) : req.opponent ? canonTeam(req.league, req.opponent) : null;
  const venue = game ? (game.neutral ? "neutral" : game.home === myTeam ? "home" : "away") : null;
  const missing = (t: string | null) =>
    t ? injuries.filter((i) => i.team === t && MISSING.includes(i.level) && personKey(i.player) !== want).sort(bySeverity) : [];
  const news = aboutPlayer(sources.news ?? [], req.player);
  return {
    league: req.league,
    player: req.player,
    venue,
    opponent,
    team: myTeam,
    teamRecord: game && myTeam ? (game.records[myTeam] ?? null) : null,
    oppRecord: game && opponent ? (game.records[opponent] ?? null) : null,
    injury,
    teammatesOut: missing(myTeam),
    opponentsOut: missing(opponent),
    news,
    flags: newsFlags([injury?.note ?? "", ...news.map((n) => `${n.headline} ${n.story ?? ""}`)]),
    asOf: { injuries: sources.injuriesAt, games: sources.gamesAt, news: sources.newsAt },
  };
}

/** A short line for an injury listing: "questionable (shoulder)". */
export const injuryLabel = (i: InjuryNote) => `${LEVEL_WORD[i.level]}${i.part ? ` (${i.part.toLowerCase()})` : ""}`;

/** True when the player may not play: worth a warning on any pick. */
export const mayMiss = (i: InjuryNote | null) => i != null && ["out", "ir", "doubtful", "questionable", "day-to-day"].includes(i.level);
