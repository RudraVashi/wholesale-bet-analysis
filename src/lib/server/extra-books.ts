import "server-only";
import {
  compactCatalogue,
  findPrices,
  indexFeeds,
  MIN_GAP_MS,
  nextReadAt,
  ODDSPAPI_BOOK,
  ODDSPAPI_TOURNAMENTS,
  oddsPapiProps,
  openedPrice,
  SGO_BOOKS,
  SGO_LEAGUES,
  sgoEventProps,
  sgoFinishedProps,
  sgoOddIds,
  SOURCE_LABEL,
  withExtraQuotes,
  type ExtraFeed,
  type ExtraIndex,
  type FinishedProp,
  type OddsPapiCatalogue,
  type PriceOptions,
} from "@/lib/extra-books";
import { spreadFor } from "@/lib/pricing/move";
import { isFullGame } from "@/lib/pricing/price-row";
import { listKeys, readJson, removeJson, withLock, writeJson } from "@/lib/server/cache";
import { gameDay } from "@/lib/track";
import type { ApiErrorInfo, ExtraBooksHealth, ExtraSource, ExtraSourceHealth, PropRow } from "@/lib/types";

/**
 * Extra books, read on the server: SportsGameOdds (six US sportsbooks) and OddsPapi
 * (Pinnacle). Both free plans are monthly allowances, so reads are paced: a league is
 * read only while the desk has lines for its games in the next 12 hours, again when
 * the last read stops being usable for the soonest game, and never past a day's share
 * of what's left this month. Keys stay on the server and out of logs.
 */

const SGO_BASE = "https://api.sportsgameodds.com/v2";
const OP_BASE = "https://api.oddspapi.io/v4";

/** Leagues are read while the desk has lines for games starting this soon. */
export const HORIZON_MS = 12 * 3600_000;
/** Kept back from automatic reads so "Read now" still works late in the month. */
const RESERVE: Record<ExtraSource, number> = { sgo: 100, oddspapi: 10 };
const DEFAULT_LIMIT: Record<ExtraSource, number> = { sgo: 2500, oddspapi: 250 };
/** Finished games (one unit each, see readFinishedDay) may take this share of a day's units, and none once fewer than this are left. */
const LEARN_SHARE = 0.25;
const LEARN_KEEP = 200;
/** SportsGameOdds' free plan allows 10 requests a minute; finished games are read slowly, to leave room for live prices. */
const SGO_PER_MINUTE = 9;
const FINISHED_SPACING_MS = 10_000;
/** "Read now" waits this long after the last read: SportsGameOdds' free plan updates every 10 minutes. */
const MANUAL_MIN_MS = 10 * 60_000;
/** OddsPapi wants half a second between calls; a 429 still counts against the month. */
const OP_SPACING_MS = 650;
const CATALOGUE_MAX_AGE_MS = 30 * 86_400_000;
const CATALOGUE_RECHECK_MS = 86_400_000;

const STATE_KEY = "books-state";
const CATALOGUE_KEY = "books-oddspapi-markets";
const feedsKey = (s: ExtraSource) => `books-feeds-${s}`;
/** A finished day's games, kept for another desk sharing this folder: each would otherwise pay for them. */
const FINISHED = "books-finished-";
const FINISHED_DAYS = 8;
type FinishedDay = { games: number; props: FinishedProp[] };

interface SourceState {
  /** Last successful read per league. */
  read: Record<string, string>;
  lastAttemptAt: string | null;
  /** What a read cost last time, per league (SportsGameOdds objects) or per read (OddsPapi requests). */
  cost: Record<string, number>;
  /** From the source's own usage endpoint, plus anything spent since. */
  used: number | null;
  limit: number | null;
  usageMonth: string | null;
  /** The last day (US Eastern) the source's own count was taken. */
  usageDay?: string | null;
  /** Spent today (US Eastern day), counted here; and how much of it read finished games. */
  day: string | null;
  spentToday: number;
  learnedToday?: number;
  error: ApiErrorInfo | null;
  retryAfter: string | null;
  /** OddsPapi: the catalogue looked out of date. */
  staleCatalogue?: boolean;
}

type State = Record<ExtraSource, SourceState>;

const emptySource = (): SourceState => ({
  read: {},
  lastAttemptAt: null,
  cost: {},
  used: null,
  limit: null,
  usageMonth: null,
  day: null,
  spentToday: 0,
  error: null,
  retryAfter: null,
});

async function readState(): Promise<State> {
  const s = await readJson<Partial<State>>(STATE_KEY);
  return { sgo: { ...emptySource(), ...(s?.sgo ?? {}) }, oddspapi: { ...emptySource(), ...(s?.oddspapi ?? {}) } };
}

function keyFor(source: ExtraSource): string | null {
  const v = (source === "sgo" ? process.env.SPORTSGAMEODDS_API_KEY : process.env.ODDSPAPI_API_KEY)?.trim();
  return v ? v : null;
}

export function extraBooksConfigured(): boolean {
  return Boolean(keyFor("sgo") || keyFor("oddspapi"));
}

const monthOf = (now: number) => new Date(now).toISOString().slice(0, 7);
/** Both allowances reset at the start of the month, UTC. */
const monthEnd = (now: number) => {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
};

/** A new month resets the count; a new day resets today's. */
function roll(st: SourceState, now: number) {
  const day = gameDay(new Date(now).toISOString());
  if (st.day !== day) {
    st.day = day;
    st.spentToday = 0;
    st.learnedToday = 0;
  }
  if (st.usageMonth && st.usageMonth !== monthOf(now)) {
    st.used = 0;
    st.usageMonth = monthOf(now);
  }
}

function spend(st: SourceState, units: number, now: number) {
  roll(st, now);
  st.spentToday += units;
  if (st.used != null) st.used += units;
  else st.usageMonth = st.usageMonth ?? monthOf(now);
}

/**
 * Takes the source's own count. Anything it counted that the desk didn't (the same key used
 * elsewhere, or a source counting differently) joins today's spend too, when the last count
 * was also today: older use can't be dated, and only lowers what's left for the month.
 * Returns that difference.
 */
function settleUsage(st: SourceState, actual: number, now: number): number {
  roll(st, now);
  const extra = st.used != null && st.usageMonth === monthOf(now) ? Math.max(0, actual - st.used) : 0;
  if (st.usageDay === st.day) st.spentToday += extra;
  st.used = actual;
  st.usageMonth = monthOf(now);
  st.usageDay = st.day;
  return extra;
}

const remaining = (source: ExtraSource, st: SourceState, manual: boolean): number | null =>
  st.used == null ? null : (st.limit ?? DEFAULT_LIMIT[source]) - st.used - (manual ? 0 : RESERVE[source]);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** An error safe to show and save: no URL, no key. */
function errorInfo(source: ExtraSource, status: number, body: unknown, key: string): ApiErrorInfo {
  const b = (body && typeof body === "object" ? body : {}) as { message?: unknown; error?: unknown };
  const nested = b.error && typeof b.error === "object" ? (b.error as { message?: unknown }).message : b.error;
  const raw = typeof b.message === "string" ? b.message : typeof nested === "string" ? nested : `HTTP ${status}`;
  const code = status === 429 ? "rate_limited" : status === 401 || status === 403 ? "unauthorized" : `http_${status}`;
  return { code, message: `${SOURCE_LABEL[source]}: ${raw.split(key).join("***").slice(0, 200)}` };
}

class SourceError extends Error {
  constructor(
    public info: ApiErrorInfo,
    public status: number,
    public retryAfterMs: number | null,
  ) {
    super(info.message);
  }
}

/** Times of the last minute's SportsGameOdds requests. */
const sgoCalls: number[] = [];

/** Waits until another SportsGameOdds request fits in the minute. */
async function sgoTurn() {
  for (;;) {
    const now = Date.now();
    while (sgoCalls.length && now - sgoCalls[0]! >= 60_000) sgoCalls.shift();
    if (sgoCalls.length < SGO_PER_MINUTE) {
      sgoCalls.push(now);
      return;
    }
    await sleep(60_050 - (now - sgoCalls[0]!));
  }
}

async function getJson(source: ExtraSource, url: string, key: string, headers: Record<string, string> = {}): Promise<unknown> {
  if (source === "sgo") await sgoTurn();
  let res: Response;
  try {
    res = await fetch(url, { headers: { accept: "application/json", ...headers }, cache: "no-store", signal: AbortSignal.timeout(45_000) });
  } catch (err) {
    const timeout = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    // Network errors can carry the URL; never pass their text on.
    throw new SourceError({ code: timeout ? "timeout" : "network", message: `${SOURCE_LABEL[source]}: ${timeout ? "no answer in 45 seconds" : "could not connect"}` }, 0, null);
  }
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const after = Number(res.headers.get("retry-after"));
    throw new SourceError(errorInfo(source, res.status, body, key), res.status, Number.isFinite(after) && after > 0 ? after * 1000 : null);
  }
  return body;
}

// ---------------------------------------------------------------------------
// Feeds on disk.

async function readFeeds(source: ExtraSource): Promise<ExtraFeed[]> {
  return (await readJson<ExtraFeed[]>(feedsKey(source))) ?? [];
}

async function saveFeeds(source: ExtraSource, fresh: ExtraFeed[]) {
  const keep = (await readFeeds(source)).filter((f) => !fresh.some((n) => n.league === f.league));
  await writeJson(feedsKey(source), [...keep, ...fresh]);
}

export async function allFeeds(): Promise<ExtraFeed[]> {
  const [a, b] = await Promise.all([readFeeds("sgo"), readFeeds("oddspapi")]);
  return [...a, ...b];
}

export async function extraIndex(now = Date.now()): Promise<ExtraIndex> {
  return indexFeeds(await allFeeds(), now);
}

/**
 * Board rows with every usable extra-book price added to their quotes (see withExtraQuotes),
 * the spread that moves prices to their number, and where those books opened. Full-game
 * lines only: the extra books' prices are all for full games.
 */
export async function withBookQuotes(rows: PropRow[], opts: PriceOptions = {}, now = Date.now()): Promise<PropRow[]> {
  const index = await extraIndex(now);
  return rows.map((r) => {
    if (!isFullGame(r.period)) return r;
    const spread = spreadFor(r.league, r.stat, opts.spreads);
    const prices = findPrices(index, r);
    return { ...withExtraQuotes(r, prices), spread, opened: openedPrice(prices, r.line, { ...opts, spread }) };
  });
}

// ---------------------------------------------------------------------------
// Which leagues are wanted, and when.

/** Soonest start per league among lines starting in the next 12 hours. */
export function wantedLeagues(lines: { league: string; startsAt: string | null }[], now = Date.now()): Map<string, number> {
  const out = new Map<string, number>();
  for (const l of lines) {
    const t = Date.parse(l.startsAt ?? "");
    if (!Number.isFinite(t) || t <= now || t > now + HORIZON_MS) continue;
    const league = l.league.toUpperCase();
    out.set(league, Math.min(out.get(league) ?? Infinity, t));
  }
  return out;
}

/** A failed read waits as long as a successful one before the next automatic try. */
const backingOff = (st: SourceState, now: number) => now - (Date.parse(st.lastAttemptAt ?? "") || 0) < MIN_GAP_MS;

function sgoDue(st: SourceState, wanted: Map<string, number>, now: number, manual: boolean) {
  if (!manual && backingOff(st, now)) return [];
  return SGO_LEAGUES.filter((l) => {
    const first = wanted.get(l.league);
    if (first == null) return false;
    const last = Date.parse(st.read[l.league] ?? "");
    const cost = st.cost[l.league] ?? 8;
    if (manual) return !(now - last < MANUAL_MIN_MS) && (remaining("sgo", st, true) ?? Infinity) >= cost;
    const at = nextReadAt({
      now,
      fetchedAt: Number.isFinite(last) ? last : null,
      firstStart: first,
      remaining: remaining("sgo", st, false),
      spentToday: st.spentToday,
      resetsAt: monthEnd(now),
      cost,
    });
    return at != null && at <= now;
  });
}

function oddsPapiDue(st: SourceState, wanted: Map<string, number>, now: number, manual: boolean, catalogueCost: number) {
  const tours = ODDSPAPI_TOURNAMENTS.filter((t) => wanted.has(t.league));
  if (tours.length === 0 || (!manual && backingOff(st, now))) return [];
  const cost = 1 + catalogueCost;
  if (manual) {
    const last = Math.max(...tours.map((t) => Date.parse(st.read[t.league] ?? "") || 0));
    return now - last >= MANUAL_MIN_MS && (remaining("oddspapi", st, true) ?? Infinity) >= cost ? tours : [];
  }
  // One request reads every wanted league, so it's due when any of them is.
  const due = tours.some((t) => {
    const last = Date.parse(st.read[t.league] ?? "");
    const at = nextReadAt({
      now,
      fetchedAt: Number.isFinite(last) ? last : null,
      firstStart: wanted.get(t.league)!,
      remaining: remaining("oddspapi", st, false),
      spentToday: st.spentToday,
      resetsAt: monthEnd(now),
      cost,
    });
    return at != null && at <= now;
  });
  return due ? tours : [];
}

// ---------------------------------------------------------------------------
// Reading.

async function readSgo(st: SourceState, wanted: Map<string, number>, now: number, manual: boolean) {
  const key = keyFor("sgo");
  if (!key || (st.retryAfter && Date.parse(st.retryAfter) > now)) return;
  roll(st, now);
  if (sgoDue(st, wanted, now, manual).length === 0) return;
  // The source's own count first (free), so use elsewhere this month counts before deciding.
  await sgoUsage(st, key, now);
  const due = sgoDue(st, wanted, now, manual);
  if (due.length === 0) return;
  st.lastAttemptAt = new Date(now).toISOString();
  const fresh: ExtraFeed[] = [];
  const before = st.used;
  let runUnits = 0;
  try {
    for (const l of due) {
      const props: ExtraFeed["props"] = [];
      let cost = 0;
      let cursor: string | null = null;
      for (let page = 0; page < 4; page++) {
        const q = new URLSearchParams({
          leagueID: l.id,
          oddsAvailable: "true",
          started: "false",
          startsBefore: new Date(now + HORIZON_MS).toISOString(),
          oddID: sgoOddIds(l.sport).join(","),
          includeOpposingOdds: "true",
          // Each book's opening number comes free with its price, and shows which lines have moved.
          includeOpenCloseOdds: "true",
          bookmakerID: SGO_BOOKS.join(","),
          limit: "50",
        });
        if (cursor) q.set("cursor", cursor);
        const body = (await getJson("sgo", `${SGO_BASE}/events?${q}`, key, { "x-api-key": key })) as { data?: unknown[]; nextCursor?: string | null };
        const events = Array.isArray(body?.data) ? body.data : [];
        // Each event in an answer counts once; an empty answer still counts one.
        const units = Math.max(1, events.length);
        cost += units;
        runUnits += units;
        spend(st, units, now);
        for (const e of events) props.push(...sgoEventProps(e, l.league, l.sport));
        cursor = typeof body?.nextCursor === "string" && body.nextCursor && events.length >= 50 ? body.nextCursor : null;
        if (!cursor) break;
        await sleep(300);
      }
      st.cost[l.league] = cost;
      st.read[l.league] = new Date(now).toISOString();
      fresh.push({ source: "sgo", league: l.league, fetchedAt: new Date(now).toISOString(), props });
      await sleep(300);
    }
    st.error = null;
    st.retryAfter = null;
  } catch (err) {
    if (!(err instanceof SourceError)) throw err;
    st.error = err.info;
    if (err.status === 429) st.retryAfter = new Date(now + (err.retryAfterMs ?? 15 * 60_000)).toISOString();
  }
  if (fresh.length) await saveFeeds("sgo", fresh);
  const counted = await sgoUsage(st, key, now);
  // It counted more than the desk did for this read: expect the same next time (at most 3 times as much).
  if (before != null && counted != null && counted > 0 && runUnits > 0) {
    const scale = Math.min(3, (runUnits + counted) / runUnits);
    for (const f of fresh) if (st.cost[f.league] != null) st.cost[f.league] = Math.ceil(st.cost[f.league]! * scale);
  }
}

/** SportsGameOdds' own usage count (free to read). Returns what it counted beyond the desk, or null when unread. */
async function sgoUsage(st: SourceState, key: string, now: number): Promise<number | null> {
  try {
    const u = (await getJson("sgo", `${SGO_BASE}/account/usage`, key, { "x-api-key": key })) as {
      data?: { rateLimits?: Record<string, Record<string, unknown>> };
    };
    const month = u?.data?.rateLimits?.["per-month"];
    const used = Number(month?.["current-entities"]);
    const limit = Number(month?.["max-entities"]);
    if (Number.isFinite(limit) && limit > 0) st.limit = limit;
    return Number.isFinite(used) ? settleUsage(st, used, now) : null;
  } catch {
    // Keep counting here until the next check.
    return null;
  }
}

async function readOddsPapi(st: SourceState, wanted: Map<string, number>, now: number, manual: boolean) {
  const key = keyFor("oddspapi");
  if (!key || (st.retryAfter && Date.parse(st.retryAfter) > now)) return;
  roll(st, now);
  const stored = await readJson<{ fetchedAt: string; catalogue: OddsPapiCatalogue }>(CATALOGUE_KEY);
  const catalogueAge = now - (Date.parse(stored?.fetchedAt ?? "") || 0);
  const needCatalogue = !stored || catalogueAge > CATALOGUE_MAX_AGE_MS || (st.staleCatalogue === true && catalogueAge > CATALOGUE_RECHECK_MS);
  const tours = oddsPapiDue(st, wanted, now, manual, needCatalogue ? 1 : 0);
  if (tours.length === 0) return;
  st.lastAttemptAt = new Date(now).toISOString();
  const call = async (path: string, params: Record<string, string>) => {
    const q = new URLSearchParams({ ...params, apiKey: key });
    const body = await getJson("oddspapi", `${OP_BASE}${path}?${q}`, key).finally(() => spend(st, 1, now));
    await sleep(OP_SPACING_MS);
    return body;
  };
  try {
    let catalogue = stored?.catalogue ?? null;
    if (needCatalogue) {
      catalogue = compactCatalogue(await call("/markets", {}));
      await writeJson(CATALOGUE_KEY, { fetchedAt: new Date(now).toISOString(), catalogue });
      st.staleCatalogue = false;
    }
    if (!catalogue) return;
    const raw = await call("/odds-by-tournaments", { tournamentIds: tours.map((t) => t.id).join(","), bookmaker: ODDSPAPI_BOOK });
    const parsed = oddsPapiProps(raw, catalogue, ODDSPAPI_BOOK, now);
    if (parsed.newMarkets > 0) st.staleCatalogue = true;
    const at = new Date(now).toISOString();
    for (const t of tours) st.read[t.league] = at;
    await saveFeeds(
      "oddspapi",
      tours.map((t) => ({ source: "oddspapi", league: t.league, fetchedAt: at, props: parsed.props.filter((p) => p.league === t.league) })),
    );
    st.error = null;
    st.retryAfter = null;
  } catch (err) {
    if (!(err instanceof SourceError)) throw err;
    st.error = err.info;
    if (err.status === 429) st.retryAfter = new Date(now + (err.retryAfterMs ?? 10 * 60_000)).toISOString();
  }
  // The account endpoint is free and unmetered.
  try {
    const a = (await getJson("oddspapi", `${OP_BASE}/account?${new URLSearchParams({ apiKey: key })}`, key)) as {
      subscriptions?: { is_active?: boolean; request_count?: number; request_limit?: number }[];
    };
    const sub = a?.subscriptions?.find((s) => s.is_active);
    if (sub && Number.isFinite(sub.request_count)) settleUsage(st, sub.request_count!, now);
    if (sub && Number.isFinite(sub.request_limit)) st.limit = sub.request_limit!;
  } catch {
    // Keep counting here until the next check.
  }
}

/** How many finished games may be read now without eating into the day's live prices. */
function learnRoom(st: SourceState, now: number): number {
  const left = remaining("sgo", st, false);
  if (left == null) return 0;
  const daysLeft = Math.max(1, (monthEnd(now) - now) / 86_400_000);
  const share = LEARN_SHARE * ((left + st.spentToday) / daysLeft) - (st.learnedToday ?? 0);
  return Math.floor(Math.min(left - LEARN_KEEP, share));
}

export type FinishedRead =
  | { status: "read"; games: number; props: FinishedProp[] }
  /** Nothing was read: no room left today, another program has the read lock, or the source failed. */
  | { status: "no_room" | "busy" | "failed" | "not_configured" };

/**
 * One league's finished games for one game day (US Eastern), with each book's opening and
 * closing price and the players' numbers: one unit per game, and SportsGameOdds keeps past
 * games, so a day missed can be read later. `games` is how many to expect; a day is read
 * whole or not at all, since reading part of it would pay for those games twice. A read of
 * live prices already under way finishes first.
 */
export function readFinishedDay(league: string, day: string, games: number): Promise<FinishedRead> {
  const key = keyFor("sgo");
  const l = SGO_LEAGUES.find((x) => x.league === league);
  if (!key || !l) return Promise.resolve({ status: "not_configured" });
  if (finishing) return Promise.resolve({ status: "busy" });
  const run = (async () => {
    await inflight;
    return readFinished(key, l, day, games);
  })().finally(() => {
    finishing = null;
  });
  finishing = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function readFinished(key: string, l: (typeof SGO_LEAGUES)[number], day: string, games: number): Promise<FinishedRead> {
  const had = await readJson<FinishedDay>(`${FINISHED}${day}-${l.league}`);
  if (had) return { status: "read", ...had };
  let out: FinishedRead = { status: "busy" };
  await withLock("books-read", 15 * 60_000, async () => {
    const state = await readState();
    const st = state.sgo;
    const now = Date.now();
    roll(st, now);
    if (st.retryAfter && Date.parse(st.retryAfter) > now) {
      out = { status: "failed" };
      return;
    }
    // The source's own count first (free), so use elsewhere this month counts before deciding.
    await sgoUsage(st, key, now);
    if (learnRoom(st, now) < Math.max(1, games)) {
      out = { status: "no_room" };
      await writeJson(STATE_KEY, state);
      return;
    }
    // Midnight to midnight, US Eastern standard time; the odd game listed across it is dropped below.
    const from = Date.parse(`${day}T05:00:00.000Z`);
    const props: FinishedProp[] = [];
    let read = 0;
    try {
      let cursor: string | null = null;
      for (let page = 0; page < 6; page++) {
        const q = new URLSearchParams({
          leagueID: l.id,
          finalized: "true",
          startsAfter: new Date(from - 1).toISOString(),
          startsBefore: new Date(from + 86_400_000).toISOString(),
          oddID: sgoOddIds(l.sport).join(","),
          includeOpposingOdds: "true",
          includeOpenCloseOdds: "true",
          bookmakerID: SGO_BOOKS.join(","),
          limit: "10",
        });
        if (cursor) q.set("cursor", cursor);
        const body = (await getJson("sgo", `${SGO_BASE}/events?${q}`, key, { "x-api-key": key })) as { data?: unknown[]; nextCursor?: string | null };
        const events = Array.isArray(body?.data) ? body.data : [];
        const units = Math.max(1, events.length);
        spend(st, units, now);
        st.learnedToday = (st.learnedToday ?? 0) + units;
        for (const e of events) {
          const got = sgoFinishedProps(e, l.league, l.sport).filter((p) => p.startsAt && gameDay(p.startsAt) === day);
          if (got.length) read += 1;
          props.push(...got);
        }
        cursor = typeof body?.nextCursor === "string" && body.nextCursor && events.length >= 10 ? body.nextCursor : null;
        if (!cursor) break;
        await sleep(FINISHED_SPACING_MS);
      }
      out = { status: "read", games: read, props };
      if (read > 0) await saveFinished(day, l.league, { games: read, props }, now);
    } catch (err) {
      if (!(err instanceof SourceError)) throw err;
      if (err.status === 429) st.retryAfter = new Date(now + (err.retryAfterMs ?? 15 * 60_000)).toISOString();
      out = { status: "failed" };
    }
    await writeJson(STATE_KEY, state);
  });
  return out;
}

async function saveFinished(day: string, league: string, d: FinishedDay, now: number) {
  await writeJson(`${FINISHED}${day}-${league}`, d);
  const oldest = `${FINISHED}${gameDay(new Date(now - FINISHED_DAYS * 86_400_000).toISOString())}`;
  for (const k of await listKeys(FINISHED)) if (k < oldest) await removeJson(k);
}

let inflight: Promise<void> | null = null;
/** A read of finished games under way: live reads wait for it, since both take the same lock. */
let finishing: Promise<void> | null = null;

/**
 * Reads whatever is due (or, with `manual`, everything wanted that wasn't read in the
 * last 10 minutes). One read at a time, across requests and processes: a second call
 * joins the first, and one that finds another process reading does nothing. What's due
 * is decided after taking the lock, from the saved state, so a read is never repeated.
 */
export function refreshExtraBooks(wanted: Map<string, number>, opts: { manual?: boolean } = {}): Promise<void> {
  if (inflight) return inflight;
  if (!extraBooksConfigured() || wanted.size === 0) return Promise.resolve();
  inflight = (async () => {
    try {
      await finishing;
      // A read is a handful of requests with 45-second timeouts; a lock older than 15 minutes is a crashed run.
      await withLock("books-read", 15 * 60_000, async () => {
        const state = await readState();
        const now = Date.now();
        await readSgo(state.sgo, wanted, now, opts.manual === true);
        await readOddsPapi(state.oddspapi, wanted, now, opts.manual === true);
        await writeJson(STATE_KEY, state);
      });
    } catch {
      // A failed read leaves the last prices in place; the error is saved per source when known.
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/** True when an automatic read is due now for any source. Reads only the saved state. */
export async function extraBooksDue(wanted: Map<string, number>, now = Date.now()): Promise<boolean> {
  if (!extraBooksConfigured() || wanted.size === 0 || inflight) return false;
  const state = await readState();
  roll(state.sgo, now);
  roll(state.oddspapi, now);
  const blocked = (st: SourceState) => Boolean(st.retryAfter && Date.parse(st.retryAfter) > now);
  if (keyFor("sgo") && !blocked(state.sgo) && sgoDue(state.sgo, wanted, now, false).length > 0) return true;
  return Boolean(keyFor("oddspapi") && !blocked(state.oddspapi) && oddsPapiDue(state.oddspapi, wanted, now, false, 0).length > 0);
}

// ---------------------------------------------------------------------------
// Health.

function nextAt(source: ExtraSource, st: SourceState, wanted: Map<string, number>, now: number): string | null {
  const leagues = source === "sgo" ? SGO_LEAGUES.map((l) => l.league) : ODDSPAPI_TOURNAMENTS.map((t) => t.league);
  const times = leagues
    .filter((l) => wanted.has(l))
    .map((l) => {
      const last = Date.parse(st.read[l] ?? "");
      return nextReadAt({
        now,
        fetchedAt: Number.isFinite(last) ? last : null,
        firstStart: wanted.get(l)!,
        remaining: remaining(source, st, false),
        spentToday: st.spentToday,
        resetsAt: monthEnd(now),
        cost: source === "sgo" ? (st.cost[l] ?? 8) : 1,
      });
    })
    .filter((t): t is number => t != null);
  if (times.length === 0) return null;
  // Never sooner than the wait after the last try, or than the source asked after a rate limit.
  const notBefore = Math.max(now, (Date.parse(st.lastAttemptAt ?? "") || 0) + MIN_GAP_MS, Date.parse(st.retryAfter ?? "") || 0);
  return new Date(Math.max(notBefore, Math.min(...times))).toISOString();
}

export async function extraBooksHealth(wanted: Map<string, number> = new Map(), now = Date.now()): Promise<ExtraBooksHealth> {
  const state = await readState();
  const sources: ExtraSourceHealth[] = [];
  for (const source of ["sgo", "oddspapi"] as const) {
    const st = state[source];
    roll(st, now);
    const feeds = await readFeeds(source);
    const configured = Boolean(keyFor(source));
    sources.push({
      source,
      label: SOURCE_LABEL[source],
      configured,
      fetchedAt: feeds.map((f) => f.fetchedAt).sort().pop() ?? null,
      leagues: feeds
        .map((f) => ({ league: f.league, fetchedAt: f.fetchedAt, props: f.props.length }))
        .sort((a, b) => a.league.localeCompare(b.league)),
      books: [...new Set(feeds.flatMap((f) => f.props.flatMap((p) => p.prices.map((x) => x.book))))].sort(),
      used: st.used,
      limit: st.limit ?? (configured ? DEFAULT_LIMIT[source] : null),
      unit: source === "sgo" ? "objects" : "requests",
      resetsAt: new Date(monthEnd(now)).toISOString(),
      nextAt: configured ? nextAt(source, st, wanted, now) : null,
      error: st.error,
    });
  }
  return { sources, refreshing: inflight != null };
}
