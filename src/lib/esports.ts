/**
 * Esports line tracker. No book prices esports player props, so the desk
 * can't say what's likely to hit. What it can watch is PrizePicks itself:
 * where each line opened, where it is now, and how many people are picking it.
 * Lines PrizePicks moves were usually off at the open; the crowd tends to find
 * them first.
 */

export const ESPORTS_LEAGUES = ["CS2", "VAL", "LOL", "DOTA2", "R6", "COD"] as const;
export type EsportsLeague = (typeof ESPORTS_LEAGUES)[number];

export const ESPORTS_LABEL: Record<EsportsLeague, string> = {
  CS2: "CS2",
  VAL: "Valorant",
  LOL: "League of Legends",
  DOTA2: "Dota 2",
  R6: "Rainbow Six",
  COD: "Call of Duty",
};

export function esportsLeague(raw: string | null | undefined): EsportsLeague | null {
  const up = (raw ?? "").trim().toUpperCase();
  return (ESPORTS_LEAGUES as readonly string[]).includes(up) ? (up as EsportsLeague) : null;
}

/** One of this desk's reads of a line. */
export interface EsportsSample {
  at: string;
  line: number;
  picks: number | null;
}

/** A line the desk has seen, with what it's done since. */
export interface EsportsLine {
  id: string;
  league: EsportsLeague;
  player: string;
  team: string | null;
  opponent: string | null;
  stat: string;
  startsAt: string | null;
  /** The first line the API saw. Null when it didn't say. */
  openingLine: number | null;
  /** The line at the last read. */
  line: number;
  /** Times the API saw the line change. */
  lineMoves: number;
  /** Pick count PrizePicks reports (definition unverified). Null is unknown, not zero. */
  picks: number | null;
  /** Change in that count over the last hour. */
  picks1h: number | null;
  /** When PrizePicks showed this line, per the API. */
  observedAt: string | null;
  /** This desk's first and last read that included the line. */
  firstReadAt: string;
  lastReadAt: string;
  /** Not on the board at the last read of its league: pulled, or the match started. */
  gone: boolean;
  /** Reads where the line or count changed, oldest first. */
  samples: EsportsSample[];
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim().length > 0 ? v.trim() : null);

/** The compact row's opponent carries the period ("VELQOR MAPS 1-2"); keep the team. */
function opponentOf(raw: string | null, period: string | null): string | null {
  if (!raw) return null;
  if (period && raw.endsWith(` ${period}`)) return raw.slice(0, -period.length - 1).trim() || null;
  return raw;
}

export type FreshLine = Omit<EsportsLine, "firstReadAt" | "lastReadAt" | "gone" | "samples">;

/** A compact /projections row, or null when it lacks a player, stat or line. */
export function lineFromCompact(raw: Record<string, unknown>, league: EsportsLeague): FreshLine | null {
  const id = str(raw.id);
  const player = str(raw.player);
  const stat = str(raw.stat);
  const line = num(raw.line);
  if (!id || !player || !stat || line == null) return null;
  return {
    id,
    league,
    player,
    team: str(raw.team),
    opponent: opponentOf(str(raw.opponent), str(raw.period)),
    stat,
    startsAt: str(raw.starts_at),
    openingLine: num(raw.opening_line),
    line,
    lineMoves: Math.max(0, num(raw.line_moves) ?? 0),
    picks: num(raw.trending_count),
    picks1h: num(raw.trending_change_1h),
    observedAt: str(raw.observed_at),
  };
}

export const MAX_SAMPLES = 40;
/** Closed lines are kept this long, for the summary of how lines closed. */
export const KEEP_CLOSED_DAYS = 14;

/**
 * Folds one read of a league into the tracked lines. Lines of that league
 * missing from the read are marked gone; lines of other leagues are untouched.
 */
export function mergeRead(
  prev: Record<string, EsportsLine>,
  league: EsportsLeague,
  rows: FreshLine[],
  readAt: string,
): Record<string, EsportsLine> {
  const out: Record<string, EsportsLine> = {};
  const seen = new Set(rows.map((r) => r.id));
  for (const [id, l] of Object.entries(prev)) {
    out[id] = l.league === league && !seen.has(id) ? { ...l, gone: true } : l;
  }
  for (const r of rows) {
    const old = prev[r.id];
    const sample: EsportsSample = { at: readAt, line: r.line, picks: r.picks };
    if (!old) {
      out[r.id] = { ...r, firstReadAt: readAt, lastReadAt: readAt, gone: false, samples: [sample] };
      continue;
    }
    const last = old.samples[old.samples.length - 1];
    const changed = !last || last.line !== r.line || last.picks !== r.picks;
    const samples = changed ? [...old.samples, sample].slice(-MAX_SAMPLES) : old.samples;
    out[r.id] = {
      ...r,
      // Keep the earliest opening line known, in case a later read omits it.
      openingLine: r.openingLine ?? old.openingLine,
      firstReadAt: old.firstReadAt,
      lastReadAt: readAt,
      gone: false,
      samples,
    };
  }
  return out;
}

/** Marks every open line of a league gone: the API reports none for it. */
export function markLeagueEmpty(prev: Record<string, EsportsLine>, league: EsportsLeague): Record<string, EsportsLine> {
  const out: Record<string, EsportsLine> = {};
  for (const [id, l] of Object.entries(prev)) out[id] = l.league === league && !l.gone ? { ...l, gone: true } : l;
  return out;
}

/** Drops lines whose match started more than KEEP_CLOSED_DAYS ago. */
export function pruneOld(lines: Record<string, EsportsLine>, now: number): Record<string, EsportsLine> {
  const cutoff = now - KEEP_CLOSED_DAYS * 86_400_000;
  const out: Record<string, EsportsLine> = {};
  for (const [id, l] of Object.entries(lines)) {
    const t = Date.parse(l.startsAt ?? l.lastReadAt);
    if (!Number.isFinite(t) || t >= cutoff) out[id] = l;
  }
  return out;
}

/** Current line minus the opening line: positive means PrizePicks raised it (More got harder). */
export function lineMove(l: Pick<EsportsLine, "line" | "openingLine">): number | null {
  return l.openingLine == null ? null : Math.round((l.line - l.openingLine) * 100) / 100;
}

/** Moved at any point, even if it later came back to the opening number. */
export function hasMoved(l: Pick<EsportsLine, "line" | "openingLine" | "lineMoves">): boolean {
  return l.lineMoves > 0 || (lineMove(l) ?? 0) !== 0;
}

export function hasStarted(l: Pick<EsportsLine, "startsAt">, now: number): boolean {
  const t = Date.parse(l.startsAt ?? "");
  return Number.isFinite(t) && t <= now;
}

/** On the board: not gone and not started. */
export const isOpen = (l: EsportsLine, now: number) => !l.gone && !hasStarted(l, now);

/** Lines whose match started: their last line is the close. */
export const isClosed = (l: EsportsLine, now: number) => hasStarted(l, now);

/** When this desk first saw the line differ from its previous read. */
export function firstSeenMove(l: Pick<EsportsLine, "samples">): EsportsSample | null {
  for (let i = 1; i < l.samples.length; i += 1) if (l.samples[i]!.line !== l.samples[i - 1]!.line) return l.samples[i]!;
  return null;
}

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

export interface MoveSummary {
  lines: number;
  moved: number;
  raised: number;
  lowered: number;
  /** Average size of a move, in the stat's units. */
  avgMove: number | null;
  /** Median pick counts, among lines that report one. */
  movedPicks: number | null;
  unmovedPicks: number | null;
}

export function summarize(lines: EsportsLine[]): MoveSummary {
  const moves = lines.map(lineMove);
  const moved = lines.filter(hasMoved);
  const unmoved = lines.filter((l) => !hasMoved(l) && l.openingLine != null);
  const sizes = moves.filter((m): m is number => m != null && m !== 0).map(Math.abs);
  const picksOf = (ls: EsportsLine[]) => ls.map((l) => l.picks).filter((p): p is number => p != null);
  return {
    lines: lines.length,
    moved: moved.length,
    raised: moves.filter((m) => m != null && m > 0).length,
    lowered: moves.filter((m) => m != null && m < 0).length,
    avgMove: sizes.length ? sizes.reduce((a, b) => a + b, 0) / sizes.length : null,
    movedPicks: median(picksOf(moved)),
    unmovedPicks: median(picksOf(unmoved)),
  };
}

export interface WatchRule {
  /** Pick count at or above which an unmoved line is flagged. */
  threshold: number;
  /** How the threshold was set, in plain English. */
  basis: "moved" | "top";
}

/** Fewest moved lines with counts before their median is trusted as the bar. */
export const MIN_MOVED_FOR_BAR = 3;

/**
 * The bar for "crowd building, line hasn't moved": as many picks as the
 * typical line PrizePicks has already moved. With too few moved lines to go
 * on, the top quarter of pick counts instead.
 */
export function watchRule(open: EsportsLine[]): WatchRule | null {
  const movedPicks = open.filter((l) => hasMoved(l) && l.picks != null).map((l) => l.picks!);
  if (movedPicks.length >= MIN_MOVED_FOR_BAR) return { threshold: median(movedPicks)!, basis: "moved" };
  const all = open.map((l) => l.picks).filter((p): p is number => p != null).sort((a, b) => a - b);
  if (all.length < 4) return null;
  return { threshold: all[Math.floor(all.length * 0.75)]!, basis: "top" };
}

/** An open line drawing as many picks as moved ones, still at its opening number. */
export function isWatch(l: EsportsLine, rule: WatchRule | null): boolean {
  return rule != null && l.openingLine != null && !hasMoved(l) && l.picks != null && l.picks >= rule.threshold;
}
