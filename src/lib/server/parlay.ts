import "server-only";
import { SOURCE_LABEL } from "@/lib/extra-books";
import { gameDay } from "@/lib/format";
import {
  gamesDue,
  listedGames,
  nextDue,
  PARLAY_BOOKS,
  parlayGame,
  parlayQuery,
  readsLeft,
  spareGames,
  type Before,
  type ParlayGame,
  type ParlayLeague,
  type SpareGame,
} from "@/lib/parlay";
import type { PropLineGame } from "@/lib/propline";
import { readJson, writeJson } from "@/lib/server/cache";
import { askSource, SourceError } from "@/lib/server/source-error";
import type { ApiErrorInfo, ExtraSourceHealth } from "@/lib/types";

/**
 * ParlayAPI, asked on the server: the spare for the leagues PropLine can't read (see lib/parlay). It's asked for one game
 * at a time, and lib/server/propline saves what comes back in place of what PropLine last had on that game. When it
 * doesn't answer either, or today's share of its credits is gone, the two monthly sources take over. The key stays on the
 * server and out of logs.
 */

const BASE = "https://parlay-api.com/v1";
const STATE = "books-parlay";
const MONTH_LIMIT = 1000;
const MIN = 60_000;
const TIMEOUT_S = 25;
/** Answers are 1 to 2 MB and take 3 seconds. */
const AT_ONCE = 4;
/** Its list of games reaches days ahead. */
const LIST_KEEP_MS = 6 * 60 * MIN;
const RETRY_MS = MIN;
/** It turned the key away: that won't change in a minute. */
const REFUSED_MS = 60 * MIN;
/** With nothing but failures for this long, the other sources take over. */
const GIVE_UP_MS = 5 * MIN;

interface State {
  /** Credits used and left, as its last answer said, and the month (UTC) that was. */
  used: number | null;
  left: number | null;
  month: string | null;
  /** Credits used today (US Eastern). */
  day: string | null;
  spentToday: number;
  /** Its list of each league's games, which is free. */
  lists: Record<string, { at: string; games: ParlayGame[] }>;
  lastAttemptAt: string | null;
  failingSince: string | null;
  retryAfter: string | null;
  error: ApiErrorInfo | null;
}
const EMPTY: State = { used: null, left: null, month: null, day: null, spentToday: 0, lists: {}, lastAttemptAt: null, failingSince: null, retryAfter: null, error: null };

const iso = (t: number) => new Date(t).toISOString();
const ms = (at: string | null | undefined) => Date.parse(at ?? "") || 0;
const keyOf = () => process.env.PARLAY_API_KEY?.trim() || null;

/** The saved state, with a new day's and a new month's counts begun. */
async function readState(now: number): Promise<State> {
  const st = { ...EMPTY, ...(await readJson<Partial<State>>(STATE)) };
  const [day, month] = [gameDay(iso(now)), iso(now).slice(0, 7)];
  if (st.day !== day) Object.assign(st, { day, spentToday: 0 });
  if (st.month !== month) Object.assign(st, { month, used: null, left: null });
  return st;
}

const room = (st: State) => readsLeft(st.left ?? MONTH_LIMIT, st.spentToday);

/** Whether it can fill in for PropLine now. */
export async function parlayOn(now = Date.now()): Promise<boolean> {
  const st = await readState(now);
  return keyOf() != null && room(st) > 0 && ms(st.retryAfter) <= now && !(st.failingSince && now - ms(st.failingSince) >= GIVE_UP_MS);
}

/** A league to fill in: what the desk has of it, and when the games it has lines on start. */
export interface Gap {
  l: ParlayLeague;
  before: Before;
  starts: readonly number[];
}

const listed = (st: State, gap: Gap, now: number) => now - ms(st.lists[gap.l.league]?.at) < LIST_KEEP_MS;
const gamesOf = (st: State, gaps: Gap[]): SpareGame[] => gaps.flatMap(({ l, before, starts }) => spareGames(st.lists[l.league]?.games ?? [], before, l.league, starts));
const holdOff = (st: State, now: number) => ms(st.retryAfter) > now || (st.error != null && now - ms(st.lastAttemptAt) < RETRY_MS);

/** Whether there's a game to read in these leagues now. Reads only the saved state. */
export async function parlayDue(gaps: Gap[], now: number): Promise<boolean> {
  if (!keyOf() || gaps.length === 0) return false;
  const st = await readState(now);
  return !holdOff(st, now) && room(st) > 0 && (gaps.some((g) => !listed(st, g, now)) || gamesDue(gamesOf(st, gaps), room(st), now).length > 0);
}

/** Reads the games that are due in these leagues. PropLine's reads hold the lock this goes by. */
export async function readParlay(gaps: Gap[], now: number): Promise<{ g: SpareGame; game: PropLineGame }[]> {
  const key = keyOf();
  if (!key || !(await parlayDue(gaps, now))) return [];
  const st = await readState(now);
  const at = iso(now);
  st.lastAttemptAt = at;
  const ask = async (path: string) => {
    const res = await askSource("parlay", `${BASE}${path}`, key, { "x-api-key": key }, TIMEOUT_S);
    count(st, res.headers);
    return (await res.json().catch(() => null)) as unknown;
  };
  const out: { g: SpareGame; game: PropLineGame }[] = [];
  let failed: unknown = null;
  try {
    for (const gap of gaps) if (!listed(st, gap, now)) st.lists[gap.l.league] = { at, games: listedGames(await ask(`/sports/${gap.l.key}/events`)) };
    const due = gamesDue(gamesOf(st, gaps), room(st), now);
    for (let i = 0; i < due.length && !failed; i += AT_ONCE) {
      const batch = await Promise.allSettled(
        due.slice(i, i + AT_ONCE).map(async (g) => {
          const { l, before } = gaps.find((x) => x.l.league === g.league)!;
          const game = parlayGame(await ask(parlayQuery(l, g.id)), g, l, before, now);
          if (game) out.push({ g, game });
        }),
      );
      failed = batch.find((r) => r.status === "rejected")?.reason ?? null;
    }
  } catch (err) {
    failed = err;
  }
  if (failed && !(failed instanceof SourceError)) throw failed;
  const why = failed as SourceError | null;
  st.error = why?.info ?? null;
  const wait = why?.status === 429 ? (why.retryAfterMs ?? RETRY_MS) : why?.status === 401 || why?.status === 403 ? REFUSED_MS : 0;
  st.retryAfter = wait ? iso(now + wait) : null;
  st.failingSince = why && !out.length ? (st.failingSince ?? at) : null;
  await writeJson(STATE, st);
  return out;
}

/** Its own count of the month's credits, which comes with every answer. Several can be under way at once, and come back in another order. */
function count(st: State, h: Headers) {
  const n = (name: string) => (h.has(name) && Number.isFinite(Number(h.get(name))) ? Number(h.get(name)) : null);
  const [used, left] = [n("x-requests-used"), n("x-requests-remaining")];
  st.spentToday += n("x-requests-last") ?? 0;
  if (used != null) st.used = Math.max(used, st.used ?? 0);
  if (left != null) st.left = Math.min(left, st.left ?? Infinity);
}

/** How it stands, for the Settings page. `leagues`: what's saved of its reads. */
export async function parlayHealth(gaps: Gap[], leagues: ExtraSourceHealth["leagues"], now: number): Promise<ExtraSourceHealth> {
  const st = await readState(now);
  const configured = keyOf() != null;
  const next = configured ? nextDue(gamesOf(st, gaps), room(st), now) : null;
  const month = new Date(now);
  return {
    source: "parlay",
    label: SOURCE_LABEL.parlay,
    configured,
    fetchedAt: leagues.map((l) => l.fetchedAt).sort().pop() ?? null,
    leagues,
    books: configured ? [...PARLAY_BOOKS] : [],
    used: configured ? st.used : null,
    limit: configured ? (st.used != null && st.left != null ? st.used + st.left : MONTH_LIMIT) : null,
    unit: "credits",
    resetsAt: iso(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 1)),
    nextAt: next == null ? null : iso(Math.max(next, ms(st.retryAfter), st.error ? ms(st.lastAttemptAt) + RETRY_MS : 0)),
    standingBy: gaps.length === 0,
    error: st.error,
  };
}
