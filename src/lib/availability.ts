import { espnDay, injuryLabel, LEVEL_WORD, listingFinder, mayMiss, type GameInfo, type InjuryNote } from "@/lib/context";
import { personKey } from "@/lib/names";
import { canonStatKey, canonTeam, researchLeague, type ResearchLeague } from "@/lib/research";

/**
 * Who might not play: ESPN's injury report, and which goalie starts (NHL). Joined to priced lines so
 * nothing the desk builds leans on a player who may sit, and so a slip can be checked before it's
 * played. On Dec 15 2026, 2 of the 46 players with a usable line were listed questionable, and the
 * best 5-pick had one of them. Pure: the reading is in lib/server/context.ts.
 */

export interface GoalieStart {
  team: string;
  /** When the game starts. */
  start: string;
  player: string;
  /** ESPN has it confirmed, not just expected. */
  confirmed: boolean;
}

export interface AvailabilityReport {
  league: ResearchLeague;
  /** When ESPN's injury report was read; null when it couldn't be. */
  at: string | null;
  /** Everyone listed as anything but active. */
  notes: InjuryNote[];
  /** Every team the report covers: some have nobody in `notes`. */
  teams: string[];
  /** Today's and tomorrow's starting goalies (NHL only). */
  goalies: GoalieStart[];
}

export interface AvailabilityPayload {
  observedAt: string;
  reports: AvailabilityReport[];
}

/** A player in one game. */
export interface Who {
  league: string;
  player: string;
  team: string | null;
  stat: string;
  startsAt: string | null;
}

export interface GoalieCheck {
  starter: string;
  /** The starter is this player. */
  starts: boolean;
  confirmed: boolean;
}

export interface Availability {
  /** The player's own listing; null when they aren't on the report. */
  injury: InjuryNote | null;
  /** For a goalie's stats: who ESPN has in goal for the team. Null for everyone else, and when ESPN doesn't say. */
  goalie: GoalieCheck | null;
  /** When the injury report was read; null when the sport has none or it couldn't be read, so a clean record means nothing. */
  asOf: string | null;
}

const UNKNOWN: Availability = { injury: null, goalie: null, asOf: null };
const GOALIE_STATS = new Set(["goaliesaves", "goalsagainst", "goalsallowed"]);
const SAME_GAME_MS = 12 * 3600_000;

/** A stat only the goalie in net can get. */
export const isGoalieStat = (league: string, stat: string) => researchLeague(league) === "NHL" && GOALIE_STATS.has(canonStatKey(stat));

/** The report without its "active" listings, which say nothing about who may sit. */
export function availabilityReport(league: ResearchLeague, injuries: { at: string; v: InjuryNote[] } | null, goalies: GoalieStart[] = []): AvailabilityReport {
  const all = injuries?.v ?? [];
  return {
    league,
    // ESPN always lists someone in season: an empty report means it isn't working, not that everyone is healthy.
    at: all.length > 0 ? injuries!.at : null,
    notes: all.filter((i) => i.level !== "active"),
    teams: [...new Set(all.map((i) => i.team))],
    goalies,
  };
}

/** Each team's starting goalie, from the games on the scoreboard. */
export const startingGoalies = (games: GameInfo[]): GoalieStart[] =>
  games.flatMap((g) => Object.entries(g.goalies ?? {}).map(([team, s]) => ({ team, start: g.start, player: s.player, confirmed: s.confirmed })));

/** Looks players up in the reports. */
export function availabilityFinder(reports: AvailabilityReport[]): (p: Who) => Availability {
  const byLeague = new Map(reports.map((r) => [r.league, { r, find: listingFinder(r.league, r.notes, r.teams) }]));
  return (p) => {
    const league = researchLeague(p.league);
    const got = league ? byLeague.get(league) : undefined;
    if (!league || !got) return UNKNOWN;
    return { injury: got.find(p.player, p.team), goalie: goalieFor(league, got.r.goalies, p), asOf: got.r.at };
  };
}

function goalieFor(league: ResearchLeague, goalies: GoalieStart[], p: Who): GoalieCheck | null {
  if (!p.team || !isGoalieStat(league, p.stat)) return null;
  const team = canonTeam(league, p.team);
  const t = Date.parse(p.startsAt ?? "");
  const g = goalies.find((x) => x.team === team && Math.abs(Date.parse(x.start) - t) < SAME_GAME_MS);
  return g ? { starter: g.player, starts: personKey(g.player) === personKey(p.player), confirmed: g.confirmed } : null;
}

/** What a line knows about its player, once joined to the reports. */
export interface Known {
  injury?: InjuryNote | null;
  goalie?: GoalieCheck | null;
}

/** True when the player may sit: listed as day-to-day or worse, or another goalie starts. */
export const mayNotPlay = (a: Known): boolean => mayMiss(a.injury ?? null) || a.goalie?.starts === false;

/** Why, in a few words: "questionable (illness)". */
export const whyNotPlay = (a: Known): string =>
  mayMiss(a.injury ?? null) ? injuryLabel(a.injury!) : a.goalie?.starts === false ? `${a.goalie.starter} ${a.goalie.confirmed ? "starts" : "is expected"} in goal` : "";

/** The same as a sentence: "Listed questionable (illness)." */
export const sitSentence = (a: Known): string => (mayMiss(a.injury ?? null) ? `Listed ${whyNotPlay(a)}.` : a.goalie?.starts === false ? `${whyNotPlay(a)}.` : "");

/** The same as a one-word label: "Questionable", "Not starting". */
export function sitLabel(a: Known): string | null {
  if (mayMiss(a.injury ?? null)) {
    const w = LEVEL_WORD[a.injury!.level];
    return w.charAt(0).toUpperCase() + w.slice(1);
  }
  return a.goalie?.starts === false ? (a.goalie.confirmed ? "Not starting" : "May not start") : null;
}

/** The report is read every 10 minutes, so a copy older than this means ESPN couldn't be reached. */
const OLD_REPORT_MS = 45 * 60_000;
export const oldReport = (asOf: string | null, now: number) => asOf != null && now - Date.parse(asOf) > OLD_REPORT_MS;

/** True when the player is ruled out rather than in doubt. */
export const surelyOut = (a: Known, startsAt: string | null): boolean =>
  listingMeans(a.injury ?? null, startsAt) === "out" || (a.goalie?.starts === false && a.goalie.confirmed);

/** Who was passed over because they may not play: "Left out Toumani Camara: questionable (illness)." Null when nobody was. */
export function leftOutNote(picks: (Known & { player: string })[]): string | null {
  const out = picks.filter(mayNotPlay).map((p) => ({ player: p.player, why: whyNotPlay(p) }));
  if (out.length === 0) return null;
  if (out.length === 1) return `Left out ${out[0]!.player}: ${out[0]!.why}.`;
  const named = out.map((o) => `${o.player} (${o.why.replace(/ \((.+)\)$/, ", $1")})`);
  return `Left out ${named.slice(0, -1).join(", ")} and ${named[named.length - 1]}: they may not play.`;
}

/**
 * What a listing means for a game at `startsAt`: "out" when the player is ruled out of it, "maybe" when
 * they might miss it, null when they're expected to play. A listing can be about an earlier game, so
 * one whose return date ESPN puts on or before game day is a maybe.
 */
export function listingMeans(i: InjuryNote | null, startsAt: string | null): "out" | "maybe" | null {
  if (!i || !mayMiss(i)) return null;
  if (i.level === "questionable" || i.level === "day-to-day") return "maybe";
  return backBy(i, startsAt) ? "maybe" : "out";
}

/** The day ESPN expects a ruled-out player back, when that's by game day (YYYY-MM-DD); else null. */
export function backBy(i: InjuryNote, startsAt: string | null): string | null {
  const back = /^\d{4}-\d{2}-\d{2}/.exec(i.returnDate ?? "")?.[0] ?? null;
  return back && startsAt && back.replaceAll("-", "") <= espnDay(startsAt) ? back : null;
}

/** Lines with what's known about their player attached. */
export function withAvailability<T extends Who>(lines: T[], find: (p: Who) => Availability): (T & Known)[] {
  return lines.map((l) => {
    const a = find(l);
    return a.injury || a.goalie ? { ...l, injury: a.injury, goalie: a.goalie } : l;
  });
}
