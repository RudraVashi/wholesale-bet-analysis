import "server-only";
import {
  eventCode,
  gameFair,
  gameFromKalshi,
  kalshiCode,
  polySlug,
  spreadLadder,
  totalLadder,
  quoteFromPoly,
  withPoly,
  type GameBoardPayload,
  type GameLeagueInfo,
  type GameLine,
  type GameResult,
  type GameSourceStatus,
  type KalshiEvent,
  type KalshiMarket,
  type PolyMarket,
} from "@/lib/gamelines";
import { readJson, writeJson } from "@/lib/server/cache";

/**
 * Game-winner prices from Kalshi and Polymarket's public market data: free,
 * keyless, and nothing to do with PrizePicks API credits. Kept in .cache/ for
 * a few minutes so page loads don't hit the venues every time.
 */

const KALSHI = "https://api.elections.kalshi.com/trade-api/v2";
const POLY = "https://gamma-api.polymarket.com";
const TTL_MS = 3 * 60_000;
/** "Check again" can't re-fetch more often than this. */
const MIN_REFRESH_MS = 30_000;
/** Games shown: from four hours ago (still being played) to four days out. */
const PAST_MS = 4 * 3600_000;
const AHEAD_MS = 4 * 24 * 3600_000;
const POLY_BATCH = 20;

type Stamped = { fetchedAt: number; data: GameBoardPayload };

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    headers: { Accept: "application/json", "User-Agent": "edge-desk/1.0 (personal odds dashboard)" },
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

const message = (err: unknown) => (err instanceof Error ? err.message : "request failed");

/** Every open event in a Kalshi series (up to three pages). */
async function kalshiEvents(series: string): Promise<KalshiEvent[]> {
  const out: KalshiEvent[] = [];
  let cursor = "";
  for (let page = 0; page < 3; page += 1) {
    const qs = new URLSearchParams({ series_ticker: series, status: "open", with_nested_markets: "true", limit: "200" });
    if (cursor) qs.set("cursor", cursor);
    const body = await getJson<{ events?: KalshiEvent[]; cursor?: string }>(`${KALSHI}/events?${qs}`);
    out.push(...(body.events ?? []));
    cursor = body.cursor ?? "";
    if (!cursor || (body.events ?? []).length < 200) break;
  }
  return out;
}

async function kalshiGames(info: GameLeagueInfo, now: number): Promise<GameLine[]> {
  const games: GameLine[] = [];
  for (const e of await kalshiEvents(info.kalshiSeries)) {
    const g = gameFromKalshi(e, info.id);
    const t = Date.parse(g?.startsAt ?? "");
    if (g && Number.isFinite(t) && t > now - PAST_MS && t < now + AHEAD_MS) games.push(g);
  }
  return games;
}

/** Spread and total ladders, matched to games by Kalshi's game code. */
async function addLadders(info: GameLeagueInfo, games: GameLine[]): Promise<{ games: GameLine[]; priced: number }> {
  const [spreads, totals] = await Promise.all([kalshiEvents(info.spreadSeries), kalshiEvents(info.totalSeries)]);
  const byCode = (events: KalshiEvent[]) => new Map(events.map((e) => [eventCode(e), e]));
  const s = byCode(spreads);
  const t = byCode(totals);
  let priced = 0;
  const out = games.map((g) => {
    const code = kalshiCode(g.date, g.away.code, g.home.code);
    if (!code) return g;
    const se = s.get(code);
    const te = t.get(code);
    const spread = se ? spreadLadder(se, g, gameFair(g)?.home ?? null) : null;
    const total = te ? totalLadder(te) : null;
    if (spread || total) priced += 1;
    return { ...g, spread, total };
  });
  return { games: out, priced };
}

async function addPolymarket(info: GameLeagueInfo, games: GameLine[]): Promise<{ games: GameLine[]; priced: number }> {
  const slugs = new Map<string, number>();
  games.forEach((g, i) => {
    const s = polySlug(info, g);
    if (s) slugs.set(s, i);
  });
  const all = [...slugs.keys()];
  const out = [...games];
  let priced = 0;
  for (let i = 0; i < all.length; i += POLY_BATCH) {
    const qs = all
      .slice(i, i + POLY_BATCH)
      .map((s) => `slug=${encodeURIComponent(s)}`)
      .join("&");
    const markets = await getJson<PolyMarket[]>(`${POLY}/markets?${qs}`);
    for (const m of Array.isArray(markets) ? markets : []) {
      const idx = m.slug ? slugs.get(m.slug) : undefined;
      const q = quoteFromPoly(m);
      if (idx == null || !q) continue;
      const before = out[idx]!;
      out[idx] = withPoly(before, q);
      if (out[idx] !== before) priced += 1;
    }
  }
  return { games: out, priced };
}

async function fetchBoard(info: GameLeagueInfo): Promise<GameBoardPayload> {
  const now = Date.now();
  const sources: GameSourceStatus[] = [];
  let games: GameLine[] = [];
  try {
    games = await kalshiGames(info, now);
    sources.push({ venue: "kalshi", ok: true, priced: games.filter((g) => g.quotes.length > 0).length });
  } catch (err) {
    sources.push({ venue: "kalshi", ok: false, priced: 0, error: `Kalshi unavailable: ${message(err)}` });
  }
  if (games.length > 0) {
    try {
      const res = await addLadders(info, games);
      games = res.games;
      sources.push({ venue: "kalshi", ok: true, priced: res.priced, what: "spreads & totals" });
    } catch (err) {
      sources.push({ venue: "kalshi", ok: false, priced: 0, what: "spreads & totals", error: `Kalshi spreads and totals unavailable: ${message(err)}` });
    }
  }
  if (info.polyPrefix && games.length > 0) {
    try {
      const res = await addPolymarket(info, games);
      games = res.games;
      sources.push({ venue: "polymarket", ok: true, priced: res.priced });
    } catch (err) {
      sources.push({ venue: "polymarket", ok: false, priced: 0, error: `Polymarket unavailable: ${message(err)}` });
    }
  }
  games.sort((a, b) => Date.parse(a.startsAt ?? "") - Date.parse(b.startsAt ?? "") || a.id.localeCompare(b.id));
  return { league: info.id, fetchedAt: new Date(now).toISOString(), games, sources };
}

export async function getGameBoard(info: GameLeagueInfo, fresh: boolean): Promise<GameBoardPayload> {
  const key = `games-${info.id}`;
  const cached = await readJson<Stamped>(key);
  const age = cached ? Date.now() - cached.fetchedAt : Infinity;
  if (cached && (age < MIN_REFRESH_MS || (!fresh && age < TTL_MS))) return cached.data;

  const data = await fetchBoard(info);
  if (data.sources.every((s) => !s.ok) && cached) {
    // Every venue failed: keep showing the last good prices, marked with the errors.
    return { ...cached.data, sources: data.sources };
  }
  await writeJson<Stamped>(key, { fetchedAt: Date.now(), data });
  return data;
}

// ---------------------------------------------------------------------------
// Final scores, for grading saved combos

const RESULT_TTL_MS = 5 * 60_000;
type StampedResult = { fetchedAt: number; result: GameResult };

/**
 * Final score of one game from its settled Kalshi winner market: the score
 * reads like "94-84" (order not stated), so the winner comes from which side
 * settled yes. Finished games are cached for good; others re-checked every 5 minutes.
 */
async function gameResult(info: GameLeagueInfo, id: string): Promise<GameResult> {
  const [, date = "", away = "", home = ""] = id.split("|");
  const code = kalshiCode(date, away, home);
  const unknown: GameResult = { id, final: false, awayScore: null, homeScore: null, winner: null };
  if (!code) return unknown;
  const key = `result-${info.id}-${code}`;
  const cached = await readJson<StampedResult>(key);
  if (cached && (cached.result.final || Date.now() - cached.fetchedAt < RESULT_TTL_MS)) return cached.result;

  const body = await getJson<{ markets?: KalshiMarket[]; event?: KalshiEvent }>(
    `${KALSHI}/events/${encodeURIComponent(`${info.kalshiSeries}-${code}`)}?with_nested_markets=true`,
  );
  // With nested markets the list sits on the event; the top-level list can be empty.
  const markets = body.event?.markets?.length ? body.event.markets : (body.markets ?? []);
  const side = (c: string) => markets.find((m) => (m.ticker ?? "").endsWith(`-${c}`));
  const a = side(away);
  const h = side(home);
  const settled = (m?: KalshiMarket) => m?.result === "yes" || m?.result === "no";
  let result = unknown;
  if (a && h && settled(a) && settled(h)) {
    const winner = a.result === "yes" ? "away" : h.result === "yes" ? "home" : null;
    const m = /^(\d+)\s*-\s*(\d+)$/.exec((a.expiration_value ?? h.expiration_value ?? "").trim());
    if (winner && m) {
      const hi = Math.max(Number(m[1]), Number(m[2]));
      const lo = Math.min(Number(m[1]), Number(m[2]));
      result = { id, final: true, winner, awayScore: winner === "away" ? hi : lo, homeScore: winner === "home" ? hi : lo };
    } else if (winner) {
      result = { id, final: true, winner, awayScore: null, homeScore: null };
    }
  }
  await writeJson<StampedResult>(key, { fetchedAt: Date.now(), result });
  return result;
}

export async function getGameResults(info: GameLeagueInfo, ids: string[]): Promise<GameResult[]> {
  const out: GameResult[] = [];
  for (const id of ids) {
    try {
      out.push(await gameResult(info, id));
    } catch {
      out.push({ id, final: false, awayScore: null, homeScore: null, winner: null });
    }
  }
  return out;
}
