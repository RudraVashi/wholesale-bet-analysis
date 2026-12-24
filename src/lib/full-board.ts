import { flipName, ODDSPAPI_TOURNAMENTS, oddsPapiStat, oddsPapiStats, playerKey, type ExtraFeed, type OddsPapiCatalogue } from "@/lib/extra-books";
import type { Reading, Readings } from "@/lib/readings";
import { canonStatKey } from "@/lib/research";
import type { CheatRow, CheatSheet, PropRow, Side } from "@/lib/types";

/**
 * PrizePicks' whole board, without a credit. PropLine has it along with the sportsbooks' prices, whole numbers
 * and discounts included (see lib/propline), so that's where it comes from while PropLine answers.
 *
 * Otherwise from OddsPapi, which lists PrizePicks among its bookmakers: the call that reads Pinnacle for five
 * leagues reads every normal PrizePicks line in them just as well, about 1,500 on a busy night, where the free
 * list has 200 and a PrizePicks API credit buys 100. Checked on Dec 21, 2026 against the free list: 133 of 137
 * lines had the same number, two of the others had changed since the list was made, and its newest change was
 * 7 seconds old. It leaves out whole numbers (an 8 where the sportsbooks have 8.5), goblins and demons, and
 * stats no sportsbook prices, like fantasy score.
 *
 * Either way its lines join the free list's and are priced and judged the same. Pure: lib/server/propline and
 * lib/server/extra-books read it.
 */

const MIN = 60_000;

/** A normal line as read. */
export interface BoardOffer {
  /** PrizePicks' id for it, as in its links. */
  id: string;
  league: string;
  player: string;
  /** PrizePicks' name for the stat. */
  stat: string;
  line: number;
  sides: Side[];
  startsAt: string;
  /** The game it's in: the same for every player in it. */
  game?: string;
  /** When PrizePicks put this number up, by its own clock. */
  since?: string;
  /** Both sides, where the board itself says. */
  team?: string;
  opponent?: string;
  /** Its game's teams, away first: their short codes, or their names in a league that has none. */
  teams?: [string, string];
  /** No sportsbook prices the stat, so nothing can be said about it but whether it's still up. */
  unpriced?: boolean;
  /** When it was seen, where its game was read by itself after the rest of the league (see withGameReads). */
  at?: string;
}

/** A number PrizePicks has lowered for a promo: a Flash Sale, or a Taco on a Tuesday (see lib/discount). */
export interface BoardPromo extends BoardOffer {
  /** The number it was lowered from, when the board says. PrizePicks may have moved its normal one since. */
  from: number | null;
}

export interface BoardRead {
  /** When it was read. */
  at: string;
  offers: BoardOffer[];
  /** Discounts up at the time. Missing when the source doesn't show them. */
  promos?: BoardPromo[];
  /** Whole numbers are on it too, so a line that isn't is gone. */
  whole?: boolean;
}

/** The last read of each league. */
export type FullBoard = Record<string, BoardRead>;

/** A game by the id a board has for it. */
export interface GameId {
  league: string;
  id: string;
}

/** The games these picks are in, each once, in the order of the picks. One the board doesn't have, or that has started, isn't there. */
export function gamesOf(picks: Pick<CheatRow, "league" | "player" | "stat" | "startsAt">[], board: FullBoard, now: number): GameId[] {
  const out = new Map<string, GameId>();
  const leagues = new Set(picks.map((p) => p.league.toUpperCase()));
  const offers = Map.groupBy(
    [...leagues].flatMap((l) => (board[l]?.offers ?? []).filter((o) => o.game && time(o.startsAt) > now)),
    (o) => propKeyOf(o.league, o.player, o.stat),
  );
  for (const p of picks) {
    const o = offers.get(propKeyOf(p.league, p.player, p.stat))?.find((x) => Math.abs(time(x.startsAt) - time(p.startsAt)) <= SAME_GAME_MS);
    if (o) out.set(`${o.league}|${o.game}`, { league: o.league, id: o.game! });
  }
  return [...out.values()];
}

/** When anything of it was last read, and the oldest of what's on it. */
export const newestOf = (read: BoardRead): string => read.offers.reduce((t, o) => (o.at && o.at > t ? o.at : t), read.at);
export const oldestOf = (read: BoardRead): string => read.offers.reduce((t, o) => ((o.at ?? read.at) < t ? (o.at ?? read.at) : t), newestOf(read));

/** Lines are kept this long after a read; a game's go when it starts. */
const BOARD_KEEP_MS = 12 * 3600_000;

/** What's still to be played of some saved boards: each league by whichever saw it last. */
export function boardAhead(saved: FullBoard[], now: number): FullBoard {
  const out: FullBoard = {};
  for (const [league, read] of saved.flatMap((b) => Object.entries(b))) {
    const newest = newestOf(read);
    if (now - Date.parse(newest) > BOARD_KEEP_MS || (out[league] && newestOf(out[league]) >= newest)) continue;
    const ahead = <T extends { startsAt: string; at?: string }>(xs: T[]) => xs.filter((x) => Date.parse(x.startsAt) > now && now - Date.parse(x.at ?? read.at) <= BOARD_KEEP_MS);
    out[league] = { ...read, offers: ahead(read.offers), ...(read.promos ? { promos: ahead(read.promos) } : {}) };
  }
  return out;
}

/**
 * A league's board with some of its games read again by themselves: each one's lines, with the time they were seen, in
 * place of what it had. Lines on a stat such a read has none of stay as they were, since not every source has all of them.
 */
export function withGameReads(had: BoardRead | undefined, games: { id: string; read: BoardRead }[]): BoardRead {
  const read = new Set(games.flatMap((g) => g.read.offers.map((o) => `${g.id}|${canonStatKey(o.stat)}`)));
  return {
    // Without a read of the whole league nothing's known about its other games.
    ...(had ?? { at: new Date(0).toISOString() }),
    offers: [...(had?.offers ?? []).filter((o) => !read.has(`${o.game}|${canonStatKey(o.stat)}`)), ...games.flatMap((g) => g.read.offers.map((o) => ({ ...o, at: g.read.at })))],
  };
}

/** A game read by itself, by each of its teams: when, and the stats that read has lines on. */
type GameSeen = Map<string, { at: string; start: number; stats: Set<string> }>;
function gamesSeen(read: BoardRead): GameSeen {
  const out: GameSeen = new Map();
  for (const o of read.offers) {
    for (const team of o.at ? (o.teams ?? []) : []) {
      const had = out.get(team);
      if (had && had.at >= o.at!) had.stats.add(canonStatKey(o.stat));
      else out.set(team, { at: o.at!, start: Date.parse(o.startsAt), stats: new Set([canonStatKey(o.stat)]) });
    }
  }
  return out;
}
const seenWith = (games: GameSeen, r: Pick<CheatRow | PropRow, "team" | "startsAt">) => {
  const g = games.get(r.team ?? "");
  return g && Math.abs(time(r.startsAt) - g.start) <= SAME_GAME_MS ? g : undefined;
};

interface OpOffer {
  active?: boolean;
  playerName?: string | null;
  bookmakerOutcomeId?: string;
  /** When OddsPapi saw it change, and PrizePicks' own time for that: a number it hasn't touched keeps the time it went up. */
  changedAt?: string;
  bookmakerChangedAt?: string;
}
interface OpBoardFixture {
  fixtureId?: string;
  tournamentId?: number;
  startTime?: string;
  bookmakerOdds?: Record<string, { markets?: Record<string, { outcomes?: Record<string, { players?: Record<string, OpOffer> }> }> }>;
}

/** Every normal line that's up now, from one odds-by-tournaments answer for the book `book`. */
export function boardOffers(raw: unknown, catalogue: OddsPapiCatalogue, book: string, now: number): BoardOffer[] {
  const leagueOf = new Map<number, (typeof ODDSPAPI_TOURNAMENTS)[number]>(ODDSPAPI_TOURNAMENTS.map((t) => [t.id, t]));
  const out = new Map<string, BoardOffer>();
  for (const f of Array.isArray(raw) ? (raw as OpBoardFixture[]) : []) {
    const t = leagueOf.get(f?.tournamentId ?? -1);
    const start = Date.parse(f?.startTime ?? "");
    if (!t || !Number.isFinite(start) || start <= now) continue;
    for (const [marketId, m] of Object.entries(f.bookmakerOdds?.[book]?.markets ?? {})) {
      const c = catalogue.markets[marketId];
      const stat = c && oddsPapiStat(t.sport, c);
      if (!c || !stat) continue;
      for (const [outcomeId, o] of Object.entries(m.outcomes ?? {})) {
        const side = c.sides[outcomeId];
        for (const p of Object.values(o.players ?? {})) {
          // The market's own "active" flag is one player's, so only the player's counts. Numbers PrizePicks has left stay listed, switched off.
          const id = /^(\w+)-[ou]$/.exec(p.bookmakerOutcomeId ?? "")?.[1];
          if (!side || p.active !== true || !p.playerName || !id) continue;
          const had = out.get(id) ?? { id, league: t.league, player: flipName(p.playerName), stat, line: c.line, sides: [], startsAt: new Date(start).toISOString(), ...(f.fixtureId ? { game: f.fixtureId } : {}) };
          if (!had.sides.includes(side)) had.sides.push(side);
          const up = Date.parse(p.bookmakerChangedAt ?? p.changedAt ?? "");
          if (up > time(had.since)) had.since = new Date(up).toISOString();
          out.set(id, had);
        }
      }
    }
  }
  return [...out.values()];
}

/** Which side each player is on, by league and player, from the sportsbooks' own games. */
export type TeamIndex = Map<string, { team: string; opponent: string; start: number }[]>;

const teamKey = (league: string, player: string) => `${league.toUpperCase()}|${playerKey(player)}`;

export function teamIndex(feeds: ExtraFeed[]): TeamIndex {
  const out: TeamIndex = new Map();
  for (const f of feeds) {
    for (const p of f.props) {
      const start = Date.parse(p.startsAt ?? "");
      if (!p.team || !p.opponent || !Number.isFinite(start)) continue;
      const list = out.get(teamKey(p.league, p.player)) ?? [];
      if (list.some((x) => x.start === start)) continue;
      list.push({ team: p.team, opponent: p.opponent, start });
      out.set(teamKey(p.league, p.player), list);
    }
  }
  return out;
}

const SAME_GAME_MS = 4 * 3600_000;
const propKeyOf = (league: string, player: string, stat: string) => `${teamKey(league, player)}|${canonStatKey(stat)}`;
const time = (iso: string | null | undefined) => {
  const t = Date.parse(iso ?? "");
  return Number.isFinite(t) ? t : 0;
};

/**
 * The free list with the rest of the board added. A line on both keeps the list's row, with what only the
 * board knows (the line's id, the sides offered) and the later sighting. Where they have different numbers,
 * the one seen last is up, and one that a newer read of the whole board, or of its game, doesn't have is down.
 * A player no sportsbook places is still in the same game as the others in it.
 * `named`: PrizePicks' own spelling of its players, which the board drops suffixes from.
 */
export function withBoard(sheet: CheatSheet, board: FullBoard, teams: TeamIndex, named: Map<string, string>, now: number): CheatSheet {
  const league = sheet.sport.toUpperCase();
  const read = board[league];
  if (!read) return sheet;
  const listed = time(sheet.generatedAt ?? sheet.fetchedAt);
  const newer = (at: string) => time(at) >= listed;
  // Now and then a player's next game goes up minutes before this one starts. The nearer one is the one to play.
  const offers = new Map<string, BoardOffer>();
  for (const o of read.offers) {
    const key = propKeyOf(o.league, o.player, o.stat);
    const had = offers.get(key);
    if (Date.parse(o.startsAt) > now && (!had || o.startsAt <= had.startsAt)) offers.set(key, o);
  }

  const listsStat = listedStats(read);
  const byGame = gamesSeen(read);
  const rows: CheatRow[] = [];
  for (const r of sheet.rows) {
    const key = propKeyOf(r.league, r.player, r.stat);
    const o = r.tier === "standard" ? offers.get(key) : undefined;
    if (!o || Math.abs(time(r.startsAt) - Date.parse(o.startsAt)) > SAME_GAME_MS) {
      const [stat, own] = [canonStatKey(r.stat), seenWith(byGame, r)];
      const down = r.tier === "standard" && (own?.stats.has(stat) ? newer(own.at) : newer(read.at) && read.whole && listsStat.has(stat));
      if (!down) rows.push(r);
      continue;
    }
    const at = o.at ?? read.at;
    if (o.line === r.line) rows.push({ ...r, ...idOf(o), sides: o.sides, ...(o.since ? { since: o.since } : {}), ...(newer(at) ? { seenAt: at } : {}) });
    else if (!newer(at)) rows.push(r);
    if (o.line === r.line || !newer(at)) offers.delete(key);
  }

  const known = new Map(sheet.rows.map((r) => [teamKey(r.league, r.player), r]));
  const sideOf = (o: BoardOffer): { team: string; opponent: string } | null => {
    if (o.team && o.opponent) return { team: o.team, opponent: o.opponent };
    const who = teamKey(o.league, o.player);
    const start = Date.parse(o.startsAt);
    const row = known.get(who);
    if (row?.team && row.opponent && Math.abs(time(row.startsAt) - start) <= SAME_GAME_MS) return { team: row.team, opponent: row.opponent };
    return teams.get(who)?.find((t) => Math.abs(t.start - start) <= SAME_GAME_MS) ?? null;
  };
  const playing = new Map<string, [string, string]>();
  for (const o of read.offers) {
    const side = o.game && !playing.has(o.game) ? sideOf(o) : null;
    if (side) playing.set(o.game!, [side.team, side.opponent]);
  }
  for (const o of offers.values()) {
    if (o.unpriced) continue;
    const who = teamKey(o.league, o.player);
    const side = sideOf(o);
    rows.push({
      section: "board",
      ...idOf(o),
      seenAt: o.at ?? read.at,
      sides: o.sides,
      ...(o.since ? { since: o.since } : {}),
      adjustedPayout: null,
      league: o.league,
      player: known.get(who)?.player ?? named.get(who) ?? o.player,
      team: side?.team ?? null,
      opponent: side?.opponent ?? null,
      ...(!side && o.game ? { game: { id: o.game, teams: playing.get(o.game) ?? o.teams ?? null } } : {}),
      startsAt: o.startsAt,
      stat: o.stat,
      line: o.line,
      tier: "standard",
      side: "over",
      fair: null,
      books: [],
    });
  }
  return { ...sheet, rows };
}

/** The spare has no ids for lines it's the first to see. Those go by what they are, like the free list's. */
const idOf = (o: BoardOffer): { id?: string } => (o.id ? { id: `pp_${o.id}` } : {});

/** A line that isn't on the free list, only on the whole board. */
export const onlyOnBoard = (r: Pick<CheatRow, "section">): boolean => r.section === "board";

/** PrizePicks' spelling of the players in rows that came from PrizePicks itself. */
export function namesIn(rows: Iterable<Pick<CheatRow | PropRow, "league" | "player">>): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of rows) out.set(teamKey(r.league, r.player), r.player);
  return out;
}

/** The stats a read has any line on. */
const listedStats = (read: BoardRead) => new Set(read.offers.map((o) => canonStatKey(o.stat)));

/**
 * What a read says about lines saved from elsewhere (a bought page): the number is still up, it's another
 * one now, or it's gone. OddsPapi's board leaves out whole numbers, so by that one a half-point number that
 * isn't on it anymore is down or became a whole one, and about a whole number it says nothing. Nor does
 * either about a stat it has no line on.
 */
export function boardReadings(rows: PropRow[], board: FullBoard, now: number): Readings {
  const out: Readings = {};
  const byProp = new Map<string, Map<string, BoardOffer[]>>();
  const covered = new Map<string, Set<string>>();
  const byGame = new Map<string, GameSeen>();
  for (const [league, read] of Object.entries(board)) {
    byProp.set(league, Map.groupBy(read.offers, (o) => propKeyOf(o.league, o.player, o.stat)));
    byGame.set(league, gamesSeen(read));
    const listed = listedStats(read);
    covered.set(league, read.whole ? listed : new Set([...oddsPapiStats(league)].filter((s) => listed.has(s))));
  }
  for (const r of rows) {
    const league = r.league.toUpperCase();
    const read = board[league];
    if (!read || r.tier !== "standard" || time(r.startsAt) <= now) continue;
    const stat = canonStatKey(r.stat);
    const o = byProp.get(league)!.get(propKeyOf(league, r.player, r.stat))?.findLast((x) => Math.abs(Date.parse(x.startsAt) - time(r.startsAt)) <= SAME_GAME_MS);
    const game = seenWith(byGame.get(league)!, r);
    const own = !o && game?.stats.has(stat) ? game : null;
    const at = o ? (o.at ?? read.at) : (own?.at ?? read.at);
    if (time(r.observedAt) >= time(at)) continue;
    const base: Reading = { at, line: r.line, was: null, more: r.canMore, less: r.canLess, startsAt: r.startsAt };
    if (o) {
      out[r.id] = { ...base, line: o.line, more: o.sides.includes("over"), less: o.sides.includes("under"), ...(o.since ? { since: o.since } : {}) };
    } else if (own || ((read.whole || !Number.isInteger(r.line)) && covered.get(league)!.has(stat))) {
      out[r.id] = { ...base, gone: true };
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// When to read it

/** Games this close get a read: late enough for the prices to have settled, early enough to play. */
export const BOARD_LEAD_MS = 50 * MIN;
/** With fewer reads left than waves of games, each waits for its first game to be this close, and covers more of them. */
const TIGHT_LEAD_MS = 25 * MIN;
/** A game within this of the start is too late to read for. */
export const TOO_LATE_MS = 8 * MIN;
/** A read this long before a game covers it. */
export const COVERS_MS = 75 * MIN;
/** Starts this far apart are separate waves: one read can't serve both well. */
const WAVE_MS = 45 * MIN;

/** While someone's looking and games are this close, numbers older than FOR_PAGE_MS are read again. */
const PAGE_LEAD_MS = 90 * MIN;
const FOR_PAGE_MS = 10 * MIN;
/** Earlier in the day one read shows the whole board, and holds for this long. */
const DAY_LEAD_MS = 12 * 60 * MIN;
const FOR_DAY_MS = 3 * 60 * MIN;
/** Reads a page leaves for the check before games, and more of them early in the day. */
const PAGE_LEAVES = 2;
const DAY_LEAVES = 4;

/** Whether a page someone just opened is worth a read of the board. */
export function boardForPage({ starts, last, left, now }: { starts: Iterable<number>; last: number | null; left: number; now: number }): boolean {
  const next = Math.min(Infinity, ...[...starts].filter((t) => t > now + TOO_LATE_MS));
  const age = last == null ? Infinity : now - last;
  if (next - now <= PAGE_LEAD_MS) return left > PAGE_LEAVES && age >= FOR_PAGE_MS;
  return next - now <= DAY_LEAD_MS && left > DAY_LEAVES && age >= FOR_DAY_MS;
}

/** Whether to read the board now: a game is close and no read has covered it yet. `left`: reads it may still make today. */
export function boardDue({ starts, last, left, now }: { starts: Iterable<number>; last: number | null; left: number; now: number }): boolean {
  if (left < 1) return false;
  const ahead = [...new Set(starts)].filter((t) => t > now + TOO_LATE_MS).sort((a, b) => a - b);
  const open = ahead.filter((t) => last == null || last < t - COVERS_MS);
  if (open.length === 0) return false;
  let waves = 0;
  let from = -Infinity;
  for (const t of open) {
    if (t - from <= WAVE_MS) continue;
    waves += 1;
    from = t;
  }
  return open[0]! - now <= (left < waves ? TIGHT_LEAD_MS : BOARD_LEAD_MS);
}

/** When the first of these games without a read of the board is due one, ms: null when they've all had theirs. */
export function nextBoardAt(starts: Iterable<number>, last: number | null, now: number): number | null {
  const next = Math.min(Infinity, ...[...starts].filter((t) => t > now + TOO_LATE_MS && (last == null || last < t - COVERS_MS)));
  return next === Infinity ? null : Math.max(now, next - BOARD_LEAD_MS);
}
