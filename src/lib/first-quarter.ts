import { statKey } from "@/lib/research";

/**
 * Points in the first quarter of an NBA game, which PrizePicks lists on a board of its own. Of its boards for quarters
 * and halves this is the one that can be judged: two sportsbooks with prices of their own, FanDuel and BetRivers, have
 * both sides of it. On 122 games kept aside for the test (Nov 24 to Dec 20, 2026) the numbers those two made look good
 * said 57.8 and hit 55.2, 79 of 143, and were still worth 57.2 at the start. Pure.
 */
export const FIRST_QUARTER_POINTS = "1Q Points";
/** The board it's on in PrizePicks' app. */
export const FIRST_QUARTER_BOARD = "NBA1Q";

const KEY = statKey(FIRST_QUARTER_POINTS);
export const isFirstQuarter = (stat: string): boolean => statKey(stat) === KEY;

/** What's used of ESPN's page for one game. */
interface GameSummary {
  header?: { competitions?: { competitors?: { team?: { id?: string }; linescores?: { displayValue?: string }[] }[] }[] };
  boxscore?: { players?: { statistics?: { athletes?: { starter?: boolean; athlete?: { id?: string } }[] }[] }[] };
  plays?: {
    period?: { number?: number };
    type?: { text?: string };
    scoringPlay?: boolean;
    scoreValue?: number;
    team?: { id?: string };
    participants?: { athlete?: { id?: string } }[];
  }[];
}

/**
 * What each player scored in the first quarter, by ESPN's player id, from a game's play-by-play: box scores only have
 * whole games. Everyone who was on the floor in it is there, and nobody else. Null when it can't be said: the quarter
 * isn't over, or the baskets listed don't add up to the score.
 */
export function firstQuarterPoints(raw: unknown): Record<string, number> | null {
  const g = raw as GameSummary | null;
  if (!g?.plays?.some((p) => (p.period?.number ?? 0) > 1)) return null;
  const out: Record<string, number> = {};
  for (const team of g.boxscore?.players ?? []) for (const a of team.statistics?.[0]?.athletes ?? []) if (a.starter && a.athlete?.id) out[a.athlete.id] = 0;
  const scored = new Map<string, number>();
  for (const p of g.plays) {
    if (p.period?.number !== 1) continue;
    // The one who scored, or who comes on: the one going off, or passing, is named second.
    const who = p.participants?.[0]?.athlete?.id;
    if (p.type?.text === "Substitution" && who) out[who] ??= 0;
    if (!p.scoringPlay || !p.scoreValue) continue;
    const team = p.team?.id;
    if (!who || !team) return null;
    out[who] = (out[who] ?? 0) + p.scoreValue;
    scored.set(team, (scored.get(team) ?? 0) + p.scoreValue);
  }
  const teams = g.header?.competitions?.[0]?.competitors ?? [];
  const adds = teams.length === 2 && teams.every((t) => t.linescores?.[0] != null && Number(t.linescores[0].displayValue) === (scored.get(t.team?.id ?? "") ?? 0));
  return adds ? out : null;
}
