import "server-only";
import { RESEARCH_LEAGUES, researchLeague, statValue, supportedStat, type GameLogEntry, type ResearchLeague } from "@/lib/research";
import { STREAK_NOTE, outcomes, studyGroup, type StreakStudy } from "@/lib/streaks";
import { readJson, writeJson } from "@/lib/server/cache";
import { getCheatSheets } from "@/lib/server/cheat-sheet";
import { readBoard } from "@/lib/server/board";
import { researchLogs } from "@/lib/server/espn";

/**
 * The streak study over today's NBA, NFL and NHL lines: the free cheat sheet
 * plus any boards already saved (read from cache, so no credits), with game
 * logs from ESPN's public JSON (free). Rebuilt at most every 6 hours.
 */

const KEY = "streak-study";
const TTL_MS = 6 * 60 * 60 * 1000;

type Line = { league: ResearchLeague; player: string; team: string | null; stat: string; line: number };

let running: Promise<StreakStudy> | null = null;

export async function getStreakStudy(): Promise<StreakStudy> {
  const cached = await readJson<StreakStudy>(KEY);
  if (cached && Date.now() - Date.parse(cached.observedAt) < TTL_MS) return cached;
  running ??= build().finally(() => {
    running = null;
  });
  return running;
}

async function build(): Promise<StreakStudy> {
  const lines = new Map<string, Line>();
  const add = (league: string, player: string, team: string | null, stat: string, line: number) => {
    const l = researchLeague(league);
    if (!l || !supportedStat(l, stat) || !Number.isFinite(line)) return;
    const k = `${l}|${player.toLowerCase()}|${stat.toLowerCase()}|${line}`;
    if (!lines.has(k)) lines.set(k, { league: l, player, team, stat, line });
  };
  const cheat = await getCheatSheets();
  for (const s of cheat.sheets) for (const r of s.rows) add(r.league, r.player, r.team, r.stat, r.line);
  for (const league of RESEARCH_LEAGUES) {
    const board = await readBoard(league);
    for (const r of board.rows) add(r.league, r.player, r.team, r.stat, r.line);
  }

  const seqsByLeague = new Map<ResearchLeague, (0 | 1)[][]>();
  let missingPlayers = 0;
  for (const league of RESEARCH_LEAGUES) {
    const mine = [...lines.values()].filter((l) => l.league === league);
    const players = [...new Map(mine.map((l) => [l.player.toLowerCase(), { name: l.player, team: l.team }])).values()];
    if (!players.length) continue;
    const results = await researchLogs(league, players);
    const logsFor = new Map<string, GameLogEntry[]>();
    for (const r of results) {
      if ("error" in r) missingPlayers += 1;
      else logsFor.set(r.name.toLowerCase(), r.logs);
    }
    const seqs: (0 | 1)[][] = [];
    for (const l of mine) {
      const logs = logsFor.get(l.player.toLowerCase());
      if (!logs) continue;
      const values = [...logs]
        .sort((a, b) => Date.parse(a.date) - Date.parse(b.date))
        .map((e) => statValue(league, l.stat, e))
        .filter((v): v is number => v != null);
      seqs.push(outcomes(values, l.line));
    }
    seqsByLeague.set(league, seqs);
  }

  const all = [...seqsByLeague.values()].flat();
  const study: StreakStudy = {
    observedAt: new Date().toISOString(),
    groups: [studyGroup("ALL", all), ...[...seqsByLeague].map(([league, seqs]) => studyGroup(league, seqs))].filter((g) => g.lines > 0),
    missingPlayers,
    note: STREAK_NOTE,
  };
  await writeJson(KEY, study);
  return study;
}
