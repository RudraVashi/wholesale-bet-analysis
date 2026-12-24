import "server-only";
import { normalizeBox, type BoxLeague, type BoxScore } from "@/lib/box-scores";
import { gameDay } from "@/lib/format";
import { readJson, writeJson } from "@/lib/server/cache";
import { getJson } from "@/lib/server/espn";

/** A day's box scores from ESPN's public pages (free, keyless): one request for the list of games, and one a game. */

const PATH: Record<BoxLeague, string> = { NBA: "basketball/nba", NHL: "hockey/nhl", NFL: "football/nfl", CFB: "football/college-football" };
const AT_ONCE = 4;

interface EspnDay {
  events?: { id?: string; date?: string; status?: { type?: { completed?: boolean; state?: string } } }[];
}

/** Kept with the scores made from them: a finished game's page doesn't change, so it's read once. */
const keyOf = (league: BoxLeague, day: string) => `scored-box-${league}-${day}`;

/** Every game of a league's game day (US Eastern) that's over. `waiting`: how many aren't yet, or couldn't be read. */
export async function boxScores(league: BoxLeague, day: string): Promise<{ games: BoxScore[]; waiting: number }> {
  const base = `https://site.api.espn.com/apis/site/v2/sports/${PATH[league]}`;
  // College football lists only the ranked teams' games unless it's asked for all of them.
  const { events = [] } = await getJson<EspnDay>(`${base}/scoreboard?dates=${day.replaceAll("-", "")}${league === "CFB" ? "&groups=80&limit=200" : ""}`);
  const listed = events.filter((e) => e.id && e.date && gameDay(new Date(Date.parse(e.date)).toISOString()) === day);
  const had = new Map(((await readJson<BoxScore[]>(keyOf(league, day))) ?? []).map((g) => [g.id, g]));
  const queue = listed.filter((e) => e.status?.type?.completed && !had.has(e.id!));
  const read = queue.length;
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const box = await getJson<unknown>(`${base}/summary?event=${encodeURIComponent(next.id!)}`).then((raw) => normalizeBox(league, raw), () => null);
      if (box?.final && box.players.length) had.set(box.id, box);
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, read) }, worker));
  const games = [...had.values()];
  if (read) await writeJson(keyOf(league, day), games);
  // One that was called off or put off isn't waited for.
  return { games, waiting: listed.filter((e) => !had.has(e.id!) && (e.status?.type?.completed || e.status?.type?.state !== "post")).length };
}
