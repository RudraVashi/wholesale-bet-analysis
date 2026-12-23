/**
 * A pretend evening for lib/server/extra-books: the real code that reads the sportsbooks and PrizePicks' board,
 * with pretend sources, a pretend clock and a folder of its own. Nothing goes out. Prints what was asked for and
 * what came of it, for extra-books.test.ts.
 *
 *   node --conditions=react-server --import tsx src/lib/server/extra-books.evening.ts [page | fresh | outdated | live | live-down | live-spare | live-short | live-slow]
 *
 * page: someone has a page open all day. fresh: nothing was ever read. outdated: the saved list of markets no longer fits.
 * live: with a PropLine key. live-down: PropLine doesn't answer from 6 PM, breaks off halfway from 6:30, and is back at 6:40.
 * live-spare: with a ParlayAPI key too, and PropLine doesn't answer from 6 PM, for the NHL until 6:20 and for the NBA until 6:40.
 * live-short: hardly any of its requests are left until the next ones at 7 PM. live-slow: from 6 PM the NBA in one answer
 * takes it too long, and from 6:30 half of it does too.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { compactCatalogue, ODDSPAPI_TOURNAMENTS } from "@/lib/extra-books";
import { COVERS_MS, TOO_LATE_MS } from "@/lib/full-board";
import { usableFor } from "@/lib/pricing/fresh";

const how = process.argv[2] ?? "";
const live = how.startsWith("live");
const MIN = 60_000;
const HOUR = 60 * MIN;
/** Thursday, Dec 10, 2026, US Eastern. */
const at = (h: number, m = 0) => Date.parse("2026-12-10T05:00:00.000Z") + h * HOUR + m * MIN;
const iso = (t: number) => new Date(t).toISOString();
const clockOf = (t: number) => iso(t - 5 * HOUR).slice(11, 16);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "desk-evening-"));
Object.assign(process.env, { DESK_SHARED_DIR: dir, SPORTSGAMEODDS_API_KEY: "pretend", ODDSPAPI_API_KEY: "pretend", PROPLINE_API_KEY: live ? "pretend" : "", PARLAY_API_KEY: how === "live-spare" ? "pretend" : "" });

let clock = at(10);
Date.now = () => clock;
/** Pauses take no time here, but are counted. */
let paused = 0;
const later = globalThis.setTimeout;
globalThis.setTimeout = ((run: () => void, ms = 0) => {
  if (ms < 30_000) paused += ms;
  return later(run, 0);
}) as typeof setTimeout;

// ---------------------------------------------------------------------------
// The night's games.

interface Game {
  id: string;
  league: "NBA" | "NHL";
  start: number;
  /** Sportsbooks list it from here on, and have player prices from `pricedFrom`. */
  listedFrom?: number;
  pricedFrom?: number;
  /** Called off at. */
  offAt?: number;
}

const GAMES: Game[] = [
  ...["n1", "n2", "n3", "n4"].map((id) => ({ id, league: "NBA" as const, start: at(19) })),
  { id: "n-late-listed", league: "NBA", start: at(19), listedFrom: at(14) },
  { id: "n-eight", league: "NBA", start: at(20) },
  { id: "n-called-off", league: "NBA", start: at(20), offAt: at(17) },
  { id: "n-last", league: "NBA", start: at(22, 30) },
  ...["h1", "h2", "h3"].map((id) => ({ id, league: "NHL" as const, start: at(19) })),
  { id: "h-late-prices", league: "NHL", start: at(21), pricedFrom: at(18) },
];
const on = (g: Game) => !(g.offAt != null && clock >= g.offAt);
const playerOf = (g: Game) => `Player ${g.id}`;

// ---------------------------------------------------------------------------
// The sources.

const asked: { at: string; what: string }[] = [];
const note = (what: string) => asked.push({ at: clockOf(clock), what });
const answer = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

/** What each source counts, from the start of the day. */
const counts = { units: 0, requests: 0 };
const UNITS_BEFORE = 700;
const REQUESTS_BEFORE = 90;

/** The first request after 5:30 fails, and the first after 6:40 is told to wait 20 minutes. */
const troubles = [
  { from: at(17, 30), what: "sgo fails", answer: () => answer({ message: "server trouble" }, 500) },
  { from: at(18, 40), what: "sgo slow down", answer: () => answer({ message: "too many" }, 429, { "retry-after": "1200" }) },
];

function sgoEvent(g: Game) {
  const id = `P_${g.id}`;
  const book = (odds: string) => ({ odds, overUnder: "20.5", available: true, lastUpdatedAt: iso(clock) });
  const books = (odds: string) => Object.fromEntries(["draftkings", "fanduel", "caesars", "betmgm"].map((b) => [b, book(odds)]));
  const side = (s: "over" | "under", odds: string) => {
    const oddID = `points-${id}-game-ou-${s}`;
    const opposingOddID = `points-${id}-game-ou-${s === "over" ? "under" : "over"}`;
    return [oddID, { oddID, opposingOddID, statID: "points", periodID: "game", betTypeID: "ou", sideID: s, playerID: id, byBookmaker: books(odds) }];
  };
  return {
    eventID: g.id,
    status: { startsAt: iso(g.start), started: clock >= g.start, cancelled: !on(g) },
    teams: { home: { teamID: `${g.id}-home`, names: { short: `${g.id}-home` } }, away: { teamID: `${g.id}-away`, names: { short: `${g.id}-away` } } },
    players: { [id]: { name: playerOf(g), teamID: `${g.id}-home` } },
    odds: clock >= (g.pricedFrom ?? 0) ? Object.fromEntries([side("over", "-120"), side("under", "+100")]) : {},
  };
}

function sportsGameOdds(url: URL): Response {
  if (url.pathname.endsWith("/account/usage"))
    return answer({ data: { rateLimits: { "per-month": { "current-entities": UNITS_BEFORE + counts.units, "max-entities": 2500 } } } });
  if (troubles[0] && clock >= troubles[0].from) {
    const trouble = troubles.shift()!;
    note(trouble.what);
    return trouble.answer();
  }
  const q = url.searchParams;
  const ids = q.get("eventIDs")?.split(",");
  const [from, to] = [Date.parse(q.get("startsAfter") ?? "") || 0, Date.parse(q.get("startsBefore") ?? "")];
  const games = ids
    ? GAMES.filter((g) => ids.includes(g.id))
    : GAMES.filter((g) => g.league === q.get("leagueID") && g.start > Math.max(from, clock) && g.start < to && clock >= (g.listedFrom ?? 0) && on(g));
  counts.units += Math.max(1, games.length);
  note(`sgo ${ids ? "games" : "league"} ${games.map((g) => g.id).join(" ")}`);
  return answer({ data: games.map(sgoEvent) });
}

const MARKETS = [
  { marketId: 100, sportId: 11 },
  { marketId: 200, sportId: 15 },
].map(({ marketId, sportId }) => ({
  marketId,
  sportId,
  marketType: "playertotals-points",
  playerProp: true,
  period: "result",
  handicap: 20.5,
  outcomes: [
    { outcomeId: marketId, outcomeName: "Over" },
    { outcomeId: marketId + 1, outcomeName: "Under" },
  ],
}));

/** When OddsPapi was last asked: it wants half a second in between. */
let last = { clock: 0, paused: 0 };
let tooSoon = 0;

function oddsPapi(url: URL): Response {
  if (last.clock === clock && paused - last.paused < 500) tooSoon += 1;
  last = { clock, paused };
  if (url.pathname.endsWith("/account")) return answer({ subscriptions: [{ is_active: true, request_count: REQUESTS_BEFORE + counts.requests, request_limit: 250 }] });
  counts.requests += 1;
  if (url.pathname.endsWith("/markets")) {
    note("list");
    return answer(MARKETS);
  }
  const book = url.searchParams.get("bookmaker")!;
  note(book === "prizepicks" ? "board" : book);
  const wanted = url.searchParams.get("tournamentIds")!.split(",");
  return answer(
    GAMES.filter((g) => on(g) && g.start > clock).flatMap((g) => {
      const tournament = ODDSPAPI_TOURNAMENTS.find((t) => t.league === g.league)!;
      if (!wanted.includes(String(tournament.id))) return [];
      const market = g.league === "NBA" ? 100 : 200;
      const side = (s: "o" | "u", price: number) => ({ players: { [g.id]: { active: true, playerName: playerOf(g), bookmakerOutcomeId: `${g.id.replace(/-/g, "")}-${s}`, price } } });
      const markets = { [market]: { outcomes: { [market]: side("o", 1.8), [market + 1]: side("u", 2) } } };
      return [{ fixtureId: `f-${g.id}`, tournamentId: tournament.id, startTime: iso(g.start), bookmakerOdds: { [book]: { markets } } }];
    }),
  );
}

/** PropLine's requests today. A new day starts at midnight UTC, 7 PM here. */
const requests = { used: how === "live-short" ? 945 : 100, day: iso(clock).slice(0, 10) };

function propLine(url: URL): Response {
  const league = url.pathname.includes("basketball_nba") ? "NBA" : "NHL";
  const today = iso(clock).slice(0, 10);
  if (requests.day !== today) Object.assign(requests, { used: 0, day: today });
  requests.used += 1;
  const downUntil = how === "live-down" ? at(18, 30) : how === "live-spare" ? at(18, league === "NBA" ? 40 : 20) : 0;
  if (clock >= at(18) && clock < downUntil) {
    note("propline fails");
    return answer({ detail: "server trouble" }, 503);
  }
  const stats = url.searchParams.get("markets")!.split(",");
  if (how === "live-slow" && league === "NBA" && stats.length > (clock >= at(18, 30) ? 6 : clock >= at(18) ? 11 : 22)) {
    note("propline too slow");
    return answer({ detail: "Request timed out" }, 504);
  }
  const market = (g: Game, price: number, extra: object = {}) => ({
    key: "player_points",
    last_update: iso(clock),
    outcomes: ["Over", "Under"].map((name) => ({ name, description: playerOf(g), point: 20.5, price, player_id: g.id, last_seen_at: iso(clock), last_change_at: iso(clock - HOUR), ...extra })),
  });
  const games = GAMES.filter((g) => g.league === league && g.start > clock && clock >= (g.listedFrom ?? 0) && on(g)).map((g) => ({
    id: `p-${g.id}`,
    home_team: `${g.id} home`,
    away_team: `${g.id} away`,
    commence_time: iso(g.start),
    bookmakers: stats.includes("player_points")
      ? [
          ...["draftkings", "fanduel", "betmgm", "pinnacle"].map((key) => ({ key, markets: clock >= (g.pricedFrom ?? 0) ? [market(g, -110)] : [] })),
          { key: "prizepicks", markets: [market(g, 100, { dfs_odds_type: "standard", book_outcome_id: `pp-${g.id}` })] },
        ]
      : [],
  }));
  const body = JSON.stringify(games);
  const cut = how === "live-down" && clock >= at(18, 30) && clock < at(18, 40);
  note(cut ? "propline breaks off" : `propline ${league}`);
  return new Response(cut ? body.slice(0, body.length / 2) : body, {
    headers: { "x-daily-limit": "1000", "x-daily-used": String(requests.used), "x-daily-reset": String(Date.parse(`${today}T00:00:00.000Z`) / 1000 + 86_400) },
  });
}

/** Credits used this month. Its lists of games are free. */
let credits = 100;

function parlay(url: URL): Response {
  const league = url.pathname.includes("basketball_nba") ? "NBA" : "NHL";
  const list = url.pathname.endsWith("/events");
  const cost = list ? 0 : 3;
  credits += cost;
  const headers = { "x-requests-used": String(credits), "x-requests-remaining": String(1000 - credits), "x-requests-last": String(cost) };
  const games = GAMES.filter((g) => g.league === league && g.start > clock && on(g));
  if (list) {
    note(`parlay ${league}`);
    return answer(games.map((g) => ({ id: `a-${g.id}`, home_team: `${g.id} home`, away_team: `${g.id} away`, commence_time: iso(g.start) })), 200, headers);
  }
  const g = games.find((x) => `a-${x.id}` === url.searchParams.get("eventId"))!;
  note(`parlay game ${g.id}`);
  const row = (bookmaker: string, price: number, extra: object = {}) => ({ event_id: `a-${g.id}`, bookmaker, player: playerOf(g), market_key: "player_points", period: "FULL", line: 20.5, over_price: price, under_price: price, last_update: iso(clock - MIN), ...extra });
  return answer([...["draftkings", "fanduel", "betmgm", "caesars"].map((b) => row(b, -110)), row("prizepicks", 100, { odds_type: "standard" })], 200, headers);
}

globalThis.fetch = (async (input: string | URL) => {
  const url = new URL(String(input));
  if (url.host === "api.prop-line.com" && live) return propLine(url);
  if (url.host === "parlay-api.com" && how === "live-spare") return parlay(url);
  if (url.host === "api.sportsgameodds.com") return sportsGameOdds(url);
  if (url.host === "api.oddspapi.io") return oddsPapi(url);
  throw new Error(`asked ${url.host}`);
}) as typeof fetch;

// ---------------------------------------------------------------------------
// The evening, as the check before games and the pages go through it.

const save = (name: string, body: unknown) => fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(body));
const load = (name: string) => JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), "utf8"));
if (how !== "fresh") {
  const old = how === "outdated";
  save("books-oddspapi-markets", { fetchedAt: iso(clock - (old ? 48 * HOUR : 0)), catalogue: compactCatalogue(old ? [{ ...MARKETS[0]!, marketId: 7, outcomes: [] }] : MARKETS) });
  const today = { usageMonth: "2026-12", usageDay: "2026-12-10", day: "2026-12-10", spentToday: 0, lastAttemptAt: null, error: null, retryAfter: null };
  save("books-state", {
    sgo: { ...today, read: { NBA: "2026-12-10T03:00:00.000Z" }, cost: { NBA: 8 }, used: UNITS_BEFORE, limit: 2500 },
    oddspapi: { ...today, read: {}, cost: {}, used: REQUESTS_BEFORE, limit: 250 },
  });
}

async function evening() {
  const desk = await import("@/lib/server/extra-books");
  const { propLineEvery } = await import("@/lib/server/propline");
  const out = { boards: 0, onBoard: 0, priced: 0, pinnacle: 0, stillDue: 0 };

  // Every 2 minutes is a lot of looks: with PropLine it ends once the 8 PM games have begun.
  for (; clock < (live ? at(20, 30) : at(22, 40)); clock += live && clock >= at(17) ? 2 * MIN : 10 * MIN) {
    const lines = GAMES.filter(on).map((g) => ({ league: g.league, startsAt: iso(g.start), team: `${g.id}-home`, opponent: `${g.id}-away` }));
    const wanted = desk.wantedLeagues(lines, clock);
    // The check looks from 90 minutes before the first game, or as often as PropLine is read. Otherwise a page is opened at 10 and at 1, or stays open.
    const checking = GAMES.some((g) => g.start > clock && g.start - clock <= 90 * MIN) || (await propLineEvery(wanted, clock)) != null;
    if (!checking && how !== "page" && clock !== at(10) && clock !== at(13)) continue;
    const look = async () => {
      const board = checking && (await desk.fullBoardDue(await desk.pricedStarts()));
      let read = board && (await desk.refreshFullBoard());
      // PropLine's answer has the board in it.
      if (await desk.extraBooksDue(wanted)) read = (await desk.refreshExtraBooks(wanted)) || read;
      return { board: board || read, read };
    };
    let { board, read } = await look();
    if (checking && !board) ({ board, read } = await look());
    if (await desk.extraBooksDue(wanted)) out.stillDue += 1;
    if (!read) continue;
    // The board was just read: which of its games can be judged?
    out.boards += 1;
    const prices = [...(await desk.extraIndex(clock)).values()].flat();
    for (const g of GAMES.filter((g) => on(g) && g.start - clock > TOO_LATE_MS && g.start - clock <= COVERS_MS)) {
      const has = (source: string) =>
        prices.some((p) => p.startsAt === iso(g.start) && (p.game == null || p.game === g.id || p.game === `p-${g.id}`) && p.prices.some((x) => x.source === source && clock - Date.parse(x.fetchedAt) <= usableFor(Date.parse(x.fetchedAt), g.start)));
      out.onBoard += 1;
      if (has("propline") || has("parlay") || has("sgo")) out.priced += 1;
      if (has("oddspapi")) out.pinnacle += 1;
    }
  }

  const state = load("books-state");
  const known = (load("books-feeds-sgo") as { games: { id: string }[] }[]).flatMap((f) => f.games.map((g) => g.id));
  console.log(JSON.stringify({ ...out, tooSoon, counts, desk: { units: state.sgo.spentToday, requests: state.oddspapi.spentToday }, known, asked }));
  fs.rmSync(dir, { recursive: true, force: true });
}

void evening();
