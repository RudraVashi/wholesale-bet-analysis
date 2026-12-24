import { flipName, playerKey, type ExtraProp } from "@/lib/extra-books";
import type { BoardOffer } from "@/lib/full-board";
import type { GradeOutcome, GradeRequest } from "@/lib/grade";
import { canonStatKey } from "@/lib/research";
import type { Side } from "@/lib/types";

/**
 * Tennis. Its tournaments change every week, so the desk asks which matches PrizePicks has lines on, then
 * reads those tournaments from PrizePicks' board, Pinnacle and a second sportsbook. A match's two players
 * take the place of teams. Prices come at a ladder of numbers half a game apart, so PrizePicks' number is
 * nearly always priced exactly and nothing has to be moved to it. Results are ESPN's set scores, which say
 * how many games each player won, and nothing about aces. Pure: lib/server/extra-books reads the prices.
 */

export const TENNIS = "TENNIS";
/** OddsPapi's id for the sport. */
export const TENNIS_SPORT = 12;

/** What a listed market counts, and whose: both players' (0), or the first or second player's. */
interface TennisMarket {
  stat: string;
  who: 0 | 1 | 2;
  line: number;
  sides: Record<string, Side>;
}
export type TennisCatalogue = Record<string, TennisMarket>;

const MARKETS: Record<string, { stat: string; who: 0 | 1 | 2 }> = {
  "totals-games": { stat: "Total Games", who: 0 },
  "teamtotals-games-team1": { stat: "Total Games Won", who: 1 },
  "teamtotals-games-team2": { stat: "Total Games Won", who: 2 },
  "teamtotals-aces-team1": { stat: "Aces", who: 1 },
  "teamtotals-aces-team2": { stat: "Aces", who: 2 },
  "teamtotals-doublefaults-team1": { stat: "Double Faults", who: 1 },
  "teamtotals-doublefaults-team2": { stat: "Double Faults", who: 2 },
  "teamtotals-breaks-team1": { stat: "Break Points Won", who: 1 },
  "teamtotals-breaks-team2": { stat: "Break Points Won", who: 2 },
};

interface OpMarket {
  marketId?: number;
  sportId?: number;
  marketType?: string;
  period?: string;
  handicap?: number;
  outcomes?: { outcomeId?: number; outcomeName?: string }[];
}

/** The tennis markets the desk reads, from OddsPapi's full list: whole matches only. */
export function tennisCatalogue(raw: unknown): TennisCatalogue {
  const out: TennisCatalogue = {};
  for (const m of Array.isArray(raw) ? (raw as OpMarket[]) : []) {
    const known = m?.sportId === TENNIS_SPORT && m.period === "result" ? MARKETS[m.marketType ?? ""] : undefined;
    if (!known || m.marketId == null || typeof m.handicap !== "number") continue;
    const sides: Record<string, Side> = {};
    for (const o of m.outcomes ?? []) {
      const n = (o.outcomeName ?? "").toLowerCase();
      if (o.outcomeId != null && (n === "over" || n === "under")) sides[String(o.outcomeId)] = n;
    }
    if (Object.keys(sides).length === 2) out[String(m.marketId)] = { ...known, line: m.handicap, sides };
  }
  return out;
}

export interface TennisFixture {
  id: string;
  tournament: number;
  startsAt: string;
  /** Both players, as OddsPapi orders them. */
  players: [string, string];
}

/** Singles matches still to start, from OddsPapi's fixture list. */
export function tennisFixtures(raw: unknown, now: number): TennisFixture[] {
  interface Raw {
    fixtureId?: string;
    tournamentId?: number;
    startTime?: string;
    statusId?: number;
    participant1Name?: string;
    participant2Name?: string;
  }
  return (Array.isArray(raw) ? (raw as Raw[]) : []).flatMap((f) => {
    const t = Date.parse(f?.startTime ?? "");
    const [a, b] = [f?.participant1Name, f?.participant2Name];
    // Doubles pairs are written with a slash.
    if (!f?.fixtureId || f.tournamentId == null || !(t > now) || !a || !b || /\//.test(a + b)) return [];
    return [{ id: f.fixtureId, tournament: f.tournamentId, startsAt: new Date(t).toISOString(), players: [flipName(a), flipName(b)] as [string, string] }];
  });
}

interface OpPrice {
  active?: boolean;
  price?: number;
  changedAt?: string;
  bookmakerChangedAt?: string;
  bookmakerOutcomeId?: string;
}
interface OpOdds {
  fixtureId?: string;
  startTime?: string;
  bookmakerOdds?: Record<string, { bookmakerIsActive?: boolean; suspended?: boolean; markets?: Record<string, { outcomes?: Record<string, { players?: Record<string, OpPrice> }> }> }>;
}

/** Every line of one book in an odds-by-tournaments answer: the market, the match, and what the book has on each side. */
function* linesOf(raw: unknown, catalogue: TennisCatalogue, fixtures: Map<string, TennisFixture>, book: string, now: number) {
  for (const f of Array.isArray(raw) ? (raw as OpOdds[]) : []) {
    const match = fixtures.get(f?.fixtureId ?? "");
    const b = f?.bookmakerOdds?.[book];
    if (!match || !b || b.suspended || b.bookmakerIsActive === false || !(Date.parse(f.startTime ?? match.startsAt) > now)) continue;
    for (const [id, m] of Object.entries(b.markets ?? {})) {
      const market = catalogue[id];
      if (!market) continue;
      const at: Partial<Record<Side, OpPrice>> = {};
      for (const [outcome, o] of Object.entries(m.outcomes ?? {})) {
        const side = market.sides[outcome];
        const p = Object.values(o.players ?? {})[0];
        if (side && p && p.active !== false) at[side] = p;
      }
      yield { match, market, at };
    }
  }
}

const byId = (fixtures: TennisFixture[]) => new Map(fixtures.map((f) => [f.id, f]));
const other = (f: TennisFixture, i: 0 | 1) => f.players[i === 0 ? 1 : 0];

/** One book's two-way prices. A total of both players' games is filed under each of them, since PrizePicks lists it under one. */
export function tennisProps(raw: unknown, catalogue: TennisCatalogue, fixtures: TennisFixture[], book: string, now: number): ExtraProp[] {
  const out = new Map<string, ExtraProp>();
  for (const { match, market, at } of linesOf(raw, catalogue, byId(fixtures), book, now)) {
    const [over, under] = [at.over?.price, at.under?.price];
    if (!(typeof over === "number" && over > 1 && typeof under === "number" && under > 1)) continue;
    for (const i of market.who === 0 ? ([0, 1] as const) : ([market.who - 1] as (0 | 1)[])) {
      const player = match.players[i];
      const stat = canonStatKey(market.stat);
      const prop = out.get(`${match.id}|${i}|${stat}`) ?? { league: TENNIS, player, stat, startsAt: match.startsAt, game: match.id, team: player, opponent: other(match, i), prices: [] };
      if (prop.prices.some((p) => p.line === market.line)) continue;
      prop.prices.push({ book, line: market.line, over, under, changedAt: at.over?.changedAt ?? at.under?.changedAt ?? null });
      out.set(`${match.id}|${i}|${stat}`, prop);
    }
  }
  return [...out.values()];
}

/** The same props read from several books, as one list. */
export function joinProps(lists: ExtraProp[][]): ExtraProp[] {
  const out = new Map<string, ExtraProp>();
  for (const p of lists.flat()) {
    const k = `${p.game}|${playerKey(p.player)}|${p.stat}`;
    const had = out.get(k);
    out.set(k, had ? { ...had, prices: [...had.prices, ...p.prices] } : p);
  }
  return [...out.values()];
}

/** PrizePicks' own lines. A total of both players' games goes under the player in `listed` when the free list has it there. */
export function tennisOffers(raw: unknown, catalogue: TennisCatalogue, fixtures: TennisFixture[], book: string, now: number, listed: ReadonlySet<string> = new Set()): BoardOffer[] {
  const out: BoardOffer[] = [];
  for (const { match, market, at } of linesOf(raw, catalogue, byId(fixtures), book, now)) {
    const id = /^(\w+)-[ou]$/.exec((at.over ?? at.under)?.bookmakerOutcomeId ?? "")?.[1];
    if (!id) continue;
    const i = market.who === 0 ? (listed.has(playerKey(match.players[1])) ? 1 : 0) : ((market.who - 1) as 0 | 1);
    const up = Math.max(...[at.over, at.under].map((p) => Date.parse(p?.bookmakerChangedAt ?? p?.changedAt ?? "") || 0));
    out.push({
      id,
      league: TENNIS,
      player: match.players[i],
      team: match.players[i],
      opponent: other(match, i),
      stat: market.stat,
      line: market.line,
      sides: (["over", "under"] as const).filter((s) => at[s]),
      startsAt: match.startsAt,
      ...(up ? { since: new Date(up).toISOString() } : {}),
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// How it went

export interface TennisMatch {
  at: string;
  players: { name: string; games: number }[];
  /** "over": played to the end. "short": a player stopped, or it never started. */
  state: "over" | "short" | "on";
}

/** Singles matches in ESPN's scoreboard, with the games each player won. */
export function tennisMatches(raw: unknown): TennisMatch[] {
  interface Raw {
    events?: {
      groupings?: {
        competitions?: {
          date?: string;
          status?: { type?: { completed?: boolean; description?: string } };
          competitors?: { athlete?: { displayName?: string }; linescores?: { value?: number }[] }[];
        }[];
      }[];
    }[];
  }
  const out: TennisMatch[] = [];
  for (const c of ((raw as Raw)?.events ?? []).flatMap((e) => (e.groupings ?? []).flatMap((g) => g.competitions ?? []))) {
    const players = (c.competitors ?? []).flatMap((p) => (p.athlete?.displayName ? [{ name: p.athlete.displayName, games: (p.linescores ?? []).reduce((s, l) => s + (l.value ?? 0), 0) }] : []));
    if (players.length !== 2 || !c.date) continue;
    const word = c.status?.type?.description ?? "";
    out.push({ at: new Date(c.date).toISOString(), players, state: /^final$/i.test(word) ? "over" : c.status?.type?.completed || /retired|walkover|cancel|abandon/i.test(word) ? "short" : "on" });
  }
  return out;
}

const HOUR = 3600_000;
/** A match should be over this long after it was due on court. */
export const TENNIS_OVER_MS = 2.5 * HOUR;
/** Matches wait for the one before them, and for the weather. */
const NEAR_MS = 30 * HOUR;
const GIVE_UP_MS = 3 * 24 * HOUR;

/** Names in any order, since the sources don't agree on which comes first. */
const nameKey = (name: string) => playerKey(name).split(" ").sort().join(" ");

export function gradeTennis(req: GradeRequest, matches: TennisMatch[], now: number): GradeOutcome {
  const base = { id: req.id, actual: null, result: null };
  const start = Date.parse(req.startsAt ?? "");
  if (!Number.isFinite(start)) return { ...base, note: "No start time saved; grade it by hand.", retry: false };
  const stat = canonStatKey(req.stat);
  const total = stat === canonStatKey("Total Games");
  if (!total && stat !== canonStatKey("Total Games Won")) return { ...base, note: `ESPN's tennis scores don't have ${req.stat}; grade it by hand.`, retry: false };
  const has = (m: TennisMatch, name: string | null) => name == null || m.players.some((p) => nameKey(p.name) === nameKey(name));
  const match = matches
    .filter((m) => has(m, req.player) && has(m, req.opponent) && Math.abs(Date.parse(m.at) - start) <= NEAR_MS)
    .sort((a, b) => Math.abs(Date.parse(a.at) - start) - Math.abs(Date.parse(b.at) - start))[0];
  const late = now - start > GIVE_UP_MS;
  if (!match) return { ...base, note: late ? "ESPN doesn't list this match; grade it by hand." : "No score for this match yet.", retry: !late };
  if (match.state === "on") return { ...base, note: "The match isn't over yet.", retry: !late };
  if (match.state === "short") return { ...base, note: "The match wasn't played to the end. PrizePicks' app says how it counts; grade it by hand.", retry: false };
  const own = match.players.find((p) => nameKey(p.name) === nameKey(req.player))!;
  const actual = total ? match.players.reduce((s, p) => s + p.games, 0) : own.games;
  const result = actual === req.line ? "push" : actual > req.line === (req.side === "over") ? "hit" : "miss";
  return { id: req.id, actual, result, note: `${actual} ${total ? "games in the match" : "games won"}: ${actual === req.line ? "exactly the line" : `${actual > req.line ? "over" : "under"} ${req.line}`}.`, retry: false };
}
