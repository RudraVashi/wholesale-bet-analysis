/**
 * Extra books: player-prop prices from SportsGameOdds (US sportsbooks) and
 * OddsPapi (Pinnacle), matched to PrizePicks lines by league, player and stat,
 * then priced at PrizePicks' number. Pure and client-safe; reading, caching and
 * the monthly budgets live in lib/server/extra-books.ts.
 */
import type { GameRead } from "@/lib/game-reads";
import { believable, fairAtLine, fairPoints, type FairEstimate } from "@/lib/pricing/fair";
import { usableFor } from "@/lib/pricing/fresh";
import { spreadFor, type Spread, type SpreadTuning } from "@/lib/pricing/move";
import { americanToDecimal, decimalToAmerican } from "@/lib/pricing/odds";
import { countedOver, EARLY_KEEPS, kept, leaning, SHEET_SD, sheetAlt, sheetCounted, type Fades } from "@/lib/pricing/trust";
import { booksNeeded, normName } from "@/lib/pick";
import { canonStatKey } from "@/lib/research";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import { isExchange, tradesProps, type CheatRow, type DevigMethod, type ExtraBooksHealth, type ExtraSource, type OpenedPrice, type PropRow, type Quote, type Side } from "@/lib/types";

export type { ExtraBooksHealth, ExtraSource, ExtraSourceHealth } from "@/lib/types";
type Sport = "basketball" | "football" | "hockey";

export const SOURCE_LABEL: Record<ExtraSource, string> = {
  propline: "PropLine",
  parlay: "ParlayAPI",
  sgo: "SportsGameOdds",
  oddspapi: "OddsPapi",
};

/** One book's two-way price at one number, as decimal odds. */
export interface ExtraPrice {
  book: string;
  line: number;
  over: number;
  under: number;
  /** When the source last saw this price change. SportsGameOdds' time is its last check instead: a minute or so before the read, whatever the price did. */
  changedAt: string | null;
  /** When the book was last seen offering it, when the source says for each price (PropLine does): how current it is, in place of the read's own time. */
  seenAt?: string;
  /** The number and price the same book opened at, when the source says (SportsGameOdds does). */
  open?: { line: number; over: number; under: number } | null;
}

/** Every price a source has for one player and stat in one game. */
export interface ExtraProp {
  league: string;
  player: string;
  /** Canonical stat key: canonStatKey of the PrizePicks stat name. */
  stat: string;
  startsAt: string | null;
  /** The source's own id for the game, when it gives one. */
  game?: string | null;
  /** The player's side and the other one, in the short codes PrizePicks uses, when the source says. */
  team?: string | null;
  opponent?: string | null;
  prices: ExtraPrice[];
  /** When its game was read again by itself, after the rest of the league. */
  fetchedAt?: string;
  /** Who read it then, when that wasn't the source of the rest: the spare fills in for PropLine a game at a time (see lib/parlay). */
  source?: ExtraSource;
}

/** A book's own number, when it hangs several: the one priced closest to even. */
export const mainPrice = <T extends Pick<ExtraPrice, "over" | "under">>(own: T[]): T => {
  const off = (p: T) => Math.abs(1 / p.over / (1 / p.over + 1 / p.under) - 0.5);
  return own.reduce((a, b) => (off(b) < off(a) ? b : a));
};

/** One source's prices for one league, as read. */
export interface ExtraFeed {
  source: ExtraSource;
  league: string;
  /** When this server read it: the prices stood like this then. */
  fetchedAt: string;
  props: ExtraProp[];
  /** SportsGameOdds: the games it has, with or without player prices yet, and when each was last read (see lib/game-reads). */
  games?: { id: string; startsAt: string; readAt: string; /** Who that read was from, when it isn't the feed's own. */ source?: ExtraSource }[];
}

export interface SourcedPrice extends ExtraPrice {
  source: ExtraSource;
  fetchedAt: string;
}

// ---------------------------------------------------------------------------
// Leagues, books and stats each source covers.

export const SGO_LEAGUES = [
  { league: "NBA", id: "NBA", sport: "basketball" },
  { league: "NHL", id: "NHL", sport: "hockey" },
  { league: "NFL", id: "NFL", sport: "football" },
  { league: "CFB", id: "NCAAF", sport: "football" },
] as const satisfies readonly { league: string; id: string; sport: Sport }[];

/** OddsPapi tournament ids. 27625 is the FBS post-season (bowls); 648 the NCAA men's regular season. */
export const ODDSPAPI_TOURNAMENTS = [
  { league: "NBA", id: 132, sport: "basketball" },
  { league: "NFL", id: 31, sport: "football" },
  { league: "NHL", id: 234, sport: "hockey" },
  { league: "CBB", id: 648, sport: "basketball" },
  { league: "CFB", id: 27625, sport: "football" },
] as const satisfies readonly { league: string; id: number; sport: Sport }[];

/** Leagues at least one extra book prices player props for. Tennis has its own reads (see lib/tennis). */
export const EXTRA_LEAGUES: ReadonlySet<string> = new Set([...[...SGO_LEAGUES, ...ODDSPAPI_TOURNAMENTS].map((l) => l.league), "TENNIS"]);

/** Books read from SportsGameOdds. Others it lists aren't US-legal or duplicate these. */
export const SGO_BOOKS = ["draftkings", "fanduel", "caesars", "betmgm", "espnbet", "bovada"] as const;
/** The book read from OddsPapi: one request per book, so the sharpest one. */
export const ODDSPAPI_BOOK = "pinnacle";
/** OddsPapi lists PrizePicks as a book too: one request reads its whole board (see lib/full-board). */
export const ODDSPAPI_BOARD = "prizepicks";

/** SportsGameOdds stat ids to PrizePicks stat names. */
const SGO_STATS: Record<Sport, Record<string, string>> = {
  basketball: {
    points: "Points",
    rebounds: "Rebounds",
    assists: "Assists",
    threePointersMade: "3-PT Made",
    threePointersAttempted: "3-PT Attempted",
    "points+rebounds+assists": "Pts+Rebs+Asts",
    "points+rebounds": "Pts+Rebs",
    "points+assists": "Pts+Asts",
    "rebounds+assists": "Rebs+Asts",
    blocks: "Blocked Shots",
    steals: "Steals",
    "blocks+steals": "Blks+Stls",
    turnovers: "Turnovers",
    fieldGoalsMade: "FG Made",
    fieldGoalsAttempted: "FG Attempted",
    twoPointersMade: "Two Pointers Made",
    twoPointersAttempted: "Two Pointers Attempted",
    freeThrowsMade: "Free Throws Made",
    freeThrowsAttempted: "Free Throws Attempted",
    defensiveRebounds: "Defensive Rebounds",
    offensiveRebounds: "Offensive Rebounds",
  },
  football: {
    passing_yards: "Pass Yards",
    passing_touchdowns: "Pass TDs",
    passing_attempts: "Pass Attempts",
    passing_completions: "Pass Completions",
    passing_interceptions: "INT",
    passing_longestCompletion: "Longest Completion",
    "passing+rushing_yards": "Pass+Rush Yds",
    rushing_yards: "Rush Yards",
    rushing_attempts: "Rush Attempts",
    rushing_longestRush: "Longest Rush",
    "rushing+receiving_yards": "Rush+Rec Yds",
    receiving_yards: "Receiving Yards",
    receiving_receptions: "Receptions",
    receiving_targets: "Rec Targets",
    receiving_longestReception: "Longest Reception",
    touchdowns: "Anytime TDs",
    fieldGoals_made: "FG Made",
    kicking_totalPoints: "Kicking Points",
    punting_numPunts: "Punts",
    defense_combinedTackles: "Tackles+Ast",
    defense_sacks: "Sacks",
  },
  hockey: {
    // SportsGameOdds counts a hockey goal as a "point" and goals+assists as points.
    points: "Goals",
    "goals+assists": "Points",
    assists: "Assists",
    shots_onGoal: "Shots On Goal",
    blocks: "Blocked Shots",
    hits: "Hits",
    faceOffs_won: "Faceoffs Won",
    goalie_saves: "Goalie Saves",
    goalie_goalsAgainst: "Goals Allowed",
    "powerPlay_goals+assists": "Power Play Points",
  },
};

/** OddsPapi market types (full game, overtime included) to PrizePicks stat names. */
const ODDSPAPI_STATS: Record<Sport, Record<string, string>> = {
  basketball: {
    "playertotals-points": "Points",
    "playertotals-rebounds": "Rebounds",
    "playertotals-assists": "Assists",
    "playertotals-3pointers": "3-PT Made",
    "playertotals-ptsassreb": "Pts+Rebs+Asts",
    "playertotals-ptsreb": "Pts+Rebs",
    "playertotals-ptsass": "Pts+Asts",
    "playertotals-assreb": "Rebs+Asts",
    "playertotals-steals": "Steals",
    "playertotals-blocks": "Blocked Shots",
    "playertotals-turnovers": "Turnovers",
    "playertotals-stlblo": "Blks+Stls",
  },
  football: {
    "playertotals-passyards": "Pass Yards",
    "playertotals-rushyards": "Rush Yards",
    "playertotals-receivingyards": "Receiving Yards",
    "playertotals-receptions": "Receptions",
    "playertotals-tdpasses": "Pass TDs",
    "playertotals-passattempts": "Pass Attempts",
    "playertotals-passcompletions": "Pass Completions",
    "playertotals-interceptions": "INT",
    "playertotals-interceptionsthrown": "INT",
    "playertotals-longestpasscomp": "Longest Completion",
    "playertotals-rushattempts": "Rush Attempts",
    "playertotals-longestrushyards": "Longest Rush",
    "playertotals-longestreception": "Longest Reception",
    "playertotals-fieldgoals": "FG Made",
    "playertotals-kickingpoints": "Kicking Points",
    "playertotals-rushrec": "Rush+Rec Yds",
    "playertotals-td": "Anytime TDs",
    "playertotals-tacass": "Tackles+Ast",
    "playertotals-sacks": "Sacks",
  },
  hockey: {
    "playertotals-shotsongoal": "Shots On Goal",
    "playertotals-goals": "Goals",
    "playertotals-points": "Points",
    "playertotals-assists": "Assists",
    "playertotals-blocks": "Blocked Shots",
    "playertotals-saves": "Goalie Saves",
    "playertotals-goalsagainst": "Goals Allowed",
    "playertotals-powerplaypoints": "Power Play Points",
  },
};

/** OddsPapi's full-game periods: "result" (overtime included, per its market names), and hockey's explicit one. */
const ODDSPAPI_PERIODS = new Set(["result", "fulltime+overtime"]);

const SPORT_IDS: Record<number, Sport> = { 11: "basketball", 14: "football", 15: "hockey" };

/** PrizePicks' name for the stat a listed market is about, in a league that plays that sport. */
export const oddsPapiStat = (sport: Sport, market: { type: string; sport: number }): string | null =>
  SPORT_IDS[market.sport] === sport ? (ODDSPAPI_STATS[sport][market.type] ?? null) : null;
/** Every stat OddsPapi's markets are mapped to in a league, as canonical keys. */
export const oddsPapiStats = (league: string): Set<string> => {
  const sport = ODDSPAPI_TOURNAMENTS.find((t) => t.league === league.toUpperCase())?.sport;
  return new Set(sport ? Object.values(ODDSPAPI_STATS[sport]).map(canonStatKey) : []);
};

const LEAGUE_SPORT = new Map<string, Sport>(SGO_LEAGUES.map((l) => [l.league, l.sport]));
const STAT_NAMES = Object.fromEntries(
  Object.entries(SGO_STATS).map(([sport, names]) => [sport, new Map(Object.values(names).map((n) => [canonStatKey(n), n]))]),
) as Record<Sport, Map<string, string>>;

/** PrizePicks' own name for a stat SportsGameOdds prices in a league ("Pts+Rebs+Asts"), from its canonical key. */
export function statName(league: string, stat: string): string | null {
  const sport = LEAGUE_SPORT.get(league.toUpperCase());
  return sport ? (STAT_NAMES[sport].get(stat) ?? null) : null;
}

/** SportsGameOdds odd ids to ask for: the over (or yes) side of every mapped stat; the opposing side comes with it. */
export function sgoOddIds(sport: Sport): string[] {
  return Object.keys(SGO_STATS[sport]).flatMap((stat) => [`${stat}-PLAYER_ID-game-ou-over`, `${stat}-PLAYER_ID-game-yn-yes`]);
}

// ---------------------------------------------------------------------------
// Matching keys.

const SUFFIX = /\b(jr|sr|ii|iii|iv|v)\b/g;

/** A player's name as a key: accents, punctuation, suffixes and spaced initials ("C.J." / "CJ") ignored. */
export function playerKey(name: string): string {
  const words = normName(name).replace(SUFFIX, " ").split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let initial = false;
  for (const w of words) {
    // Initials written apart ("c j stroud") join up ("cj stroud").
    if (w.length === 1 && initial) out[out.length - 1] += w;
    else out.push(w);
    initial = w.length === 1;
  }
  return out.join(" ");
}

export function extraKey(league: string, player: string, stat: string): string {
  return `${league.toUpperCase()}|${playerKey(player)}|${canonStatKey(stat)}`;
}

/** OddsPapi writes "Last, First". */
export function flipName(name: string): string {
  const i = name.indexOf(",");
  return i < 0 ? name.trim() : `${name.slice(i + 1).trim()} ${name.slice(0, i).trim()}`.trim();
}

// ---------------------------------------------------------------------------
// SportsGameOdds events to props.

interface SgoBookOdds {
  odds?: string;
  overUnder?: string;
  openOdds?: string;
  openOverUnder?: string;
  closeOdds?: string;
  closeOverUnder?: string;
  available?: boolean;
  lastUpdatedAt?: string;
}
interface SgoOdd {
  oddID?: string;
  opposingOddID?: string;
  statID?: string;
  periodID?: string;
  betTypeID?: string;
  sideID?: string;
  playerID?: string;
  /** The player's number, once the game is over. */
  score?: number;
  byBookmaker?: Record<string, SgoBookOdds>;
}
interface SgoTeam {
  teamID?: string;
  names?: { short?: string };
}
interface SgoEvent {
  eventID?: string;
  status?: { startsAt?: string; started?: boolean; cancelled?: boolean; ended?: boolean };
  teams?: { home?: SgoTeam; away?: SgoTeam };
  players?: Record<string, { name?: string; firstName?: string; lastName?: string; teamID?: string }>;
  results?: { game?: Record<string, { minutesPlayed?: number }> };
  odds?: Record<string, SgoOdd>;
}

const decimalOf = (american: string | undefined): number | null => {
  const a = Number(american);
  if (!Number.isFinite(a) || a === 0) return null;
  const d = americanToDecimal(a);
  return Number.isFinite(d) && d > 1 ? d : null;
};

const later = (a: string | null | undefined, b: string | null | undefined): string | null =>
  !a ? (b ?? null) : !b ? a : a > b ? a : b;

interface TwoWay {
  line: number;
  over: number;
  under: number;
}

/** A book's two sides as decimal odds, when both are at one number. "Any goals: yes" is over 0.5. */
function twoWay(
  over: { odds?: string; number?: string },
  under: { odds?: string; number?: string },
  yesNo: boolean,
): TwoWay | null {
  const line = yesNo ? 0.5 : Number(over.number);
  if (!Number.isFinite(line) || (!yesNo && Number(under.number) !== line)) return null;
  const o = decimalOf(over.odds);
  const u = decimalOf(under.odds);
  return o != null && u != null ? { line, over: o, under: u } : null;
}

const priceNow = (o: SgoBookOdds, u: SgoBookOdds, yesNo: boolean) =>
  o.available === false || u.available === false
    ? null
    : twoWay({ odds: o.odds, number: o.overUnder }, { odds: u.odds, number: u.overUnder }, yesNo);
const priceAtOpen = (o: SgoBookOdds, u: SgoBookOdds, yesNo: boolean) =>
  twoWay({ odds: o.openOdds, number: o.openOverUnder }, { odds: u.openOdds, number: u.openOverUnder }, yesNo);
const priceAtClose = (o: SgoBookOdds, u: SgoBookOdds, yesNo: boolean) =>
  twoWay({ odds: o.closeOdds, number: o.closeOverUnder }, { odds: u.closeOdds, number: u.closeOverUnder }, yesNo);

/** Where SportsGameOdds' short code for a team isn't PrizePicks'. */
const TEAM_CODES: Record<string, string> = { JAX: "JAC" };

/** A player's side and the other one. Nothing when the event doesn't say. */
function sidesIn(ev: SgoEvent, teamID: string | undefined): Pick<ExtraProp, "team" | "opponent"> {
  const { home, away } = ev.teams ?? {};
  const mine = teamID && home?.teamID === teamID ? home : teamID && away?.teamID === teamID ? away : null;
  const code = (t: SgoTeam | undefined) => (t?.names?.short ? (TEAM_CODES[t.names.short] ?? t.names.short) : null);
  const [team, opponent] = [code(mine ?? undefined), code(mine === home ? away : home)];
  return mine && team && opponent ? { team, opponent } : {};
}

/** Every full-game player prop the desk maps in one event, with each book's price as `read` takes it, and where it opened. */
function pairedProps(
  ev: SgoEvent,
  league: string,
  sport: Sport,
  read: (o: SgoBookOdds, u: SgoBookOdds, yesNo: boolean) => TwoWay | null,
): (ExtraProp & { playerID: string; score: number | null })[] {
  const stats = SGO_STATS[sport];
  const books = new Set<string>(SGO_BOOKS);
  const odds = ev.odds ?? {};
  const props = new Map<string, ExtraProp & { playerID: string; score: number | null }>();
  for (const odd of Object.values(odds)) {
    if (!odd?.playerID || odd.periodID !== "game" || !odd.statID) continue;
    const ou = odd.betTypeID === "ou" && odd.sideID === "over";
    const yn = odd.betTypeID === "yn" && odd.sideID === "yes";
    if (!ou && !yn) continue;
    const name = stats[odd.statID];
    if (!name) continue;
    const opposingId = odd.opposingOddID ?? odd.oddID?.replace(ou ? /-over$/ : /-yes$/, ou ? "-under" : "-no");
    const opposing = opposingId ? odds[opposingId] : undefined;
    const p = ev.players?.[odd.playerID];
    const player = p?.name ?? [p?.firstName, p?.lastName].filter(Boolean).join(" ");
    if (!player || !opposing) continue;
    const stat = canonStatKey(name);
    for (const [book, o] of Object.entries(odd.byBookmaker ?? {})) {
      const u = books.has(book) ? opposing.byBookmaker?.[book] : undefined;
      const price = u ? read(o, u, yn) : null;
      if (!u || !price) continue;
      const k = `${odd.playerID}|${stat}`;
      const score = typeof odd.score === "number" && Number.isFinite(odd.score) ? odd.score : null;
      const prop = props.get(k) ?? {
        league,
        player,
        stat,
        startsAt: ev.status?.startsAt ?? null,
        game: ev.eventID ?? null,
        ...sidesIn(ev, p?.teamID),
        prices: [],
        playerID: odd.playerID,
        score,
      };
      if (!prop.prices.some((x) => x.book === book && x.line === price.line)) {
        const open = priceAtOpen(o, u, yn);
        prop.prices.push({ book, ...price, changedAt: later(o.lastUpdatedAt, u.lastUpdatedAt), ...(open ? { open } : {}) });
      }
      props.set(k, prop);
    }
  }
  return [...props.values()];
}

/** What a SportsGameOdds answer says about one game (see lib/game-reads). No start: it's off, or under way. */
export function sgoGame(raw: unknown, league: string, sport: Sport): GameRead | null {
  const ev = raw as SgoEvent;
  if (!ev?.eventID) return null;
  const over = ev.status?.cancelled || ev.status?.started || ev.status?.ended;
  return { id: ev.eventID, startsAt: over ? null : (ev.status?.startsAt ?? null), props: sgoEventProps(raw, league, sport) };
}

/** Player props in one SportsGameOdds event still to start: full game, both sides from the same book at the same number. */
export function sgoEventProps(raw: unknown, league: string, sport: Sport): ExtraProp[] {
  const ev = raw as SgoEvent;
  if (!ev || typeof ev !== "object" || ev.status?.cancelled || ev.status?.started || ev.status?.ended) return [];
  return pairedProps(ev, league, sport, priceNow).map(({ league: l, player, stat, startsAt, game, team, opponent, prices }) => ({
    league: l,
    player,
    stat,
    startsAt,
    ...(game ? { game } : {}),
    ...(team && opponent ? { team, opponent } : {}),
    prices,
  }));
}

/** A finished prop: each book's closing price (with where it opened), and the player's number. */
export interface FinishedProp extends ExtraProp {
  score: number;
}

/** Player props in one finished SportsGameOdds event, leaving out players who didn't play. */
export function sgoFinishedProps(raw: unknown, league: string, sport: Sport): FinishedProp[] {
  const ev = raw as SgoEvent;
  if (!ev || typeof ev !== "object" || ev.status?.cancelled) return [];
  return pairedProps(ev, league, sport, priceAtClose).flatMap(({ playerID, score, ...p }) =>
    score == null || ev.results?.game?.[playerID]?.minutesPlayed === 0 ? [] : [{ ...p, score }],
  );
}

// ---------------------------------------------------------------------------
// OddsPapi fixtures to props.

/** The slice of OddsPapi's market list the desk reads: id → type, number and which outcome is over. */
export interface OddsPapiCatalogue {
  /** The highest market id listed. Ids only grow, so a higher one is a market added since. */
  maxId: number;
  markets: Record<string, { type: string; line: number; sport: number; sides: Record<string, Side> }>;
}

interface OpMarketEntry {
  marketId?: number;
  marketType?: string;
  playerProp?: boolean;
  sportId?: number;
  handicap?: number;
  period?: string;
  outcomes?: { outcomeId?: number; outcomeName?: string }[];
}

/** Keeps only full-game player props the desk maps, from OddsPapi's full market list. */
export function compactCatalogue(raw: unknown): OddsPapiCatalogue {
  const out: OddsPapiCatalogue = { maxId: 0, markets: {} };
  if (!Array.isArray(raw)) return out;
  for (const m of raw as OpMarketEntry[]) {
    if (typeof m?.marketId === "number" && m.marketId > out.maxId) out.maxId = m.marketId;
    const sport = SPORT_IDS[m?.sportId ?? -1];
    if (!sport || !m.playerProp || !m.marketType || !ODDSPAPI_PERIODS.has(m.period ?? "") || m.marketId == null) continue;
    if (!ODDSPAPI_STATS[sport][m.marketType] || typeof m.handicap !== "number") continue;
    const sides: Record<string, Side> = {};
    for (const o of m.outcomes ?? []) {
      const n = (o.outcomeName ?? "").toLowerCase();
      if (o.outcomeId == null) continue;
      if (n === "over") sides[String(o.outcomeId)] = "over";
      else if (n === "under") sides[String(o.outcomeId)] = "under";
    }
    if (Object.keys(sides).length !== 2) continue;
    out.markets[String(m.marketId)] = { type: m.marketType, line: m.handicap, sport: m.sportId!, sides };
  }
  return out;
}

interface OpPlayerPrice {
  active?: boolean;
  playerName?: string;
  price?: number;
  changedAt?: string;
}
interface OpFixture {
  tournamentId?: number;
  startTime?: string;
  statusId?: number;
  bookmakerOdds?: Record<
    string,
    {
      bookmakerIsActive?: boolean;
      suspended?: boolean;
      markets?: Record<string, { marketActive?: boolean; outcomes?: Record<string, { players?: Record<string, OpPlayerPrice> }> }>;
    }
  >;
}

export interface OddsPapiParse {
  props: ExtraProp[];
  /** Markets newer than the catalogue: it's out of date. */
  newMarkets: number;
}

/** Player props for one book across OddsPapi fixtures (one odds-by-tournaments answer). */
export function oddsPapiProps(raw: unknown, catalogue: OddsPapiCatalogue, book: string, now: number): OddsPapiParse {
  const leagueOf = new Map<number, (typeof ODDSPAPI_TOURNAMENTS)[number]>(ODDSPAPI_TOURNAMENTS.map((t) => [t.id, t]));
  const props = new Map<string, ExtraProp>();
  let newMarkets = 0;
  for (const f of Array.isArray(raw) ? (raw as OpFixture[]) : []) {
    const t = leagueOf.get(f?.tournamentId ?? -1);
    const start = Date.parse(f?.startTime ?? "");
    if (!t || !Number.isFinite(start) || start <= now) continue;
    const bm = f.bookmakerOdds?.[book];
    if (!bm || bm.bookmakerIsActive === false || bm.suspended) continue;
    for (const [marketId, m] of Object.entries(bm.markets ?? {})) {
      const c = catalogue.markets[marketId];
      if (!c) {
        // Most markets aren't player props the desk maps; only ids past the list's end are new.
        if (Number(marketId) > catalogue.maxId) newMarkets += 1;
        continue;
      }
      const stat = oddsPapiStat(t.sport, c);
      if (!stat || m.marketActive === false) continue;
      const sides = new Map<string, { name: string; over?: OpPlayerPrice; under?: OpPlayerPrice }>();
      for (const [outcomeId, o] of Object.entries(m.outcomes ?? {})) {
        const side = c.sides[outcomeId];
        if (!side) continue;
        for (const [playerId, p] of Object.entries(o.players ?? {})) {
          if (playerId === "0" || p.active === false || !p.playerName) continue;
          const s = sides.get(playerId) ?? { name: p.playerName };
          s[side] = p;
          sides.set(playerId, s);
        }
      }
      for (const [playerId, s] of sides) {
        const over = s.over?.price;
        const under = s.under?.price;
        if (!(typeof over === "number" && over > 1 && typeof under === "number" && under > 1)) continue;
        const player = flipName(s.name);
        const k = `${f.startTime}|${playerId}|${stat}`;
        const prop = props.get(k) ?? { league: t.league, player, stat: canonStatKey(stat), startsAt: f.startTime ?? null, prices: [] };
        // Hockey lists some props under two full-game periods; they're the same market.
        if (prop.prices.some((x) => x.book === book && x.line === c.line)) continue;
        prop.prices.push({ book, line: c.line, over, under, changedAt: later(s.over?.changedAt, s.under?.changedAt) });
        props.set(k, prop);
      }
    }
  }
  return { props: [...props.values()], newMarkets };
}

// ---------------------------------------------------------------------------
// Finding prices for a PrizePicks line.

/** How long a read stays usable: the rule every price follows (see pricing/fresh). */
export { usableFor };

export type ExtraIndex = Map<string, { startsAt: string | null; game?: string | null; prices: SourcedPrice[] }[]>;

/** Prices by player and stat, dropping ones too old to use and games already under way. */
export function indexFeeds(feeds: ExtraFeed[], now: number): ExtraIndex {
  const index: ExtraIndex = new Map();
  for (const f of feeds) {
    for (const p of f.props) {
      const start = Date.parse(p.startsAt ?? "");
      if (Number.isFinite(start) && start <= now) continue;
      const prices = p.prices.flatMap((x): SourcedPrice[] => {
        const fetchedAt = x.seenAt ?? p.fetchedAt ?? f.fetchedAt;
        const read = Date.parse(fetchedAt);
        const usable = Number.isFinite(read) && read <= now + 60_000 && now - read <= usableFor(read, Number.isFinite(start) ? start : null);
        return usable ? [{ ...x, source: p.source ?? f.source, fetchedAt }] : [];
      });
      if (prices.length === 0) continue;
      const k = extraKey(p.league, p.player, p.stat);
      const list = index.get(k) ?? [];
      list.push({ startsAt: p.startsAt, game: p.game ?? null, prices });
      index.set(k, list);
    }
  }
  return index;
}

/** Reads within this of a line's start time are the same game. */
export const SAME_GAME_MS = 4 * 3600_000;

/**
 * Every usable price for one PrizePicks line's player, stat and game: one per book and number. A book two sources
 * have counts as the one that saw it last does: the other may still have a number it has left. Where it opened,
 * which only SportsGameOdds says, goes along.
 */
export function findPrices(
  index: ExtraIndex,
  line: { league: string; player: string; stat: string; startsAt: string | null },
): SourcedPrice[] {
  const list = index.get(extraKey(line.league, line.player, line.stat));
  if (!list?.length) return [];
  const t = Date.parse(line.startsAt ?? "");
  let hits = list;
  if (Number.isFinite(t)) {
    hits = list.filter((e) => {
      const s = Date.parse(e.startsAt ?? "");
      return Number.isFinite(s) && Math.abs(s - t) <= SAME_GAME_MS;
    });
  } else {
    // No start time on the line: only safe when every read is of one game.
    const starts = list.map((e) => Date.parse(e.startsAt ?? "")).filter(Number.isFinite);
    if (starts.length !== list.length || Math.max(...starts) - Math.min(...starts) > SAME_GAME_MS) return [];
  }
  return [...Map.groupBy(hits.flatMap((e) => e.prices), (p) => p.book).values()].flatMap((all) => {
    const { source } = all.reduce((a, p) => (p.fetchedAt > a.fetchedAt ? p : a));
    const best = new Map<number, SourcedPrice>();
    for (const p of all) {
      const had = best.get(p.line);
      if (p.source === source && (!had || p.fetchedAt > had.fetchedAt)) best.set(p.line, p);
    }
    const own = [...best.values()];
    const open = own.some((p) => p.open) ? null : all.find((p) => p.open)?.open;
    const main = open ? mainPrice(own) : null;
    return main ? own.map((p) => (p === main ? { ...p, open } : p)) : own;
  });
}

/**
 * Prices as board quotes, both sides. observedAt is when the book last changed the price;
 * confirmedAt is the read that saw it, which is what makes it current.
 */
export function toQuotes(prices: SourcedPrice[], ppLine: number): Quote[] {
  const out: Quote[] = [];
  for (const p of prices) {
    for (const side of ["over", "under"] as const) {
      const decimal = side === "over" ? p.over : p.under;
      out.push({
        book: p.book,
        side,
        line: p.line,
        sameLine: p.line === ppLine,
        american: decimalToAmerican(decimal),
        decimal,
        // Two sides of an exchange are two people's offers, not one book's price with its margin on: fair is in the middle.
        contract: isExchange(p.book) ? 1 / decimal : null,
        implied: 1 / decimal,
        stale: false,
        observedAt: p.changedAt ?? p.fetchedAt,
        confirmedAt: p.fetchedAt,
        via: p.source,
      });
    }
  }
  return out;
}

/**
 * A board row with the extra books' prices added to its quotes. A book the API already quotes for the row
 * (FanDuel, say) counts once: by the API's quotes, unless they're known to be the older ones.
 */
export function withExtraQuotes(row: PropRow, prices: SourcedPrice[]): PropRow {
  const seen = new Map<string, number>();
  for (const q of row.quotes) seen.set(q.book, Math.max(seen.get(q.book) ?? 0, q.confirmedAt ? Date.parse(q.confirmedAt) : Infinity));
  const add = prices.filter((p) => !(seen.get(p.book)! >= Date.parse(p.fetchedAt)));
  const newer = new Set(add.map((p) => p.book));
  return add.length ? { ...row, quotes: [...row.quotes.filter((q) => !newer.has(q.book)), ...toQuotes(add, row.line)] } : row;
}

/** A line whose game's prices may be worth reading again, once they're `after` ms old (see repricePlan in lib/reread). */
export interface Again extends Pick<PropRow, "league" | "player" | "stat" | "startsAt"> {
  after: number;
}

export interface AgainGame extends Pick<Again, "league" | "startsAt"> {
  id: string;
}

/** The games to read again for these lines, in the lines' order. `index`: SportsGameOdds' prices, whose ids for the games these are. */
export function gamesAgain(index: ExtraIndex, lines: Again[], now: number): AgainGame[] {
  const out = new Map<string, AgainGame>();
  for (const l of lines) {
    const start = Date.parse(l.startsAt ?? "");
    const e = index.get(extraKey(l.league, l.player, l.stat))?.find((x) => Math.abs(Date.parse(x.startsAt ?? "") - start) <= SAME_GAME_MS);
    if (!e?.game || now - Math.max(...e.prices.map((p) => Date.parse(p.fetchedAt))) < l.after) continue;
    out.set(e.game, { league: l.league.toUpperCase(), id: e.game, startsAt: e.startsAt });
  }
  return [...out.values()];
}

/** Half of a day's games read again for one of their lines are kept until this close to the start: that's when prices move, and a pick is played. */
const CLOSE_MS = 2 * 3600_000;
/** One game's prices can be read again by themselves, for one unit: this many games at once, and in a day. */
const AGAIN_AT_ONCE = 4;
const AGAIN_A_DAY = 30;
/** Nor is the same game asked for again within this, whether or not there was an answer. */
const AGAIN_GAP_MS = 5 * 60_000;

/**
 * The ones there's room for now. Half of a day's are kept for games about to start, when a pick is played.
 * `today`: how many were read; `left`: what the month has for more; `asked`: when each was last asked for.
 */
export function againNow(games: AgainGame[], { today, left, asked, now }: { today: number; left: number; asked: Record<string, string>; now: number }): AgainGame[] {
  const out: AgainGame[] = [];
  for (const g of games) {
    const day = Date.parse(g.startsAt ?? "") - now <= CLOSE_MS ? AGAIN_A_DAY : AGAIN_A_DAY / 2;
    const room = Math.min(AGAIN_AT_ONCE, left, day - today) - out.length;
    if (room > 0 && now - (Date.parse(asked[g.id] ?? "") || 0) >= AGAIN_GAP_MS) out.push(g);
  }
  return out;
}

/** A price checked this long before a number went up is as good as one from after it: the checks are a minute or two apart themselves. */
const CHECKS_APART_MS = 3 * 60_000;

/** When a price is known to have stood: at SportsGameOdds' last check of it, or when OddsPapi was read, which only says when it changed. */
const stoodAt = (p: SourcedPrice): number => (p.source === "sgo" ? Date.parse(p.changedAt ?? "") : NaN) || Date.parse(p.fetchedAt);

/**
 * The prices to judge a number by that PrizePicks put up at `since`. When it changes one the sportsbooks have mostly
 * moved theirs too, which prices from before don't show: on Dec 21, 2026 it cut a player's lines when their minutes
 * were limited, and by prices read 14 minutes earlier seven of them looked good. In 424 NBA games, lines like that
 * said 58 in 100 and were worth 53. So only later prices count, when enough sportsbooks have one. Until then they
 * all do, and the line is `early`: its chance counts for less (see EARLY_KEEPS in pricing/trust). `quotes`: prices a
 * row came with.
 */
export function pricesSince(
  prices: SourcedPrice[],
  since: string | null | undefined,
  prop: Pick<CheatRow, "league" | "stat">,
  quotes: Quote[] = [],
): { prices: SourcedPrice[]; quotes: Quote[]; early: boolean } {
  const from = Date.parse(since ?? "") - CHECKS_APART_MS;
  const later = { prices: prices.filter((p) => !(stoodAt(p) < from)), quotes: quotes.filter((q) => !(Date.parse(q.confirmedAt ?? "") < from)), early: false };
  if (later.prices.length === prices.length && later.quotes.length === quotes.length) return later;
  const books = new Set([...later.prices, ...later.quotes].map((x) => x.book).filter(tradesProps));
  return books.size >= booksNeeded(prop) ? later : { prices, quotes, early: true };
}

/**
 * A board row priced by the extra books too: their quotes (see withExtraQuotes), the spread that moves prices to
 * its number, and where they opened. A page read from PrizePicks alone doesn't say when its numbers went up, so
 * there it's taken to be when the page was read.
 */
export function quotedRow(row: PropRow, all: SourcedPrice[], opts: PriceOptions = {}): PropRow {
  const since = row.tier === "standard" ? (row.since ?? (row.quotes.length ? null : row.observedAt)) : null;
  const { prices, quotes, early } = pricesSince(all, since, row, row.quotes);
  const spread = spreadFor(row.league, row.stat, opts.spreads);
  return {
    ...withExtraQuotes({ ...row, quotes }, prices),
    spread,
    opened: openedPrice(prices, row.line, { ...opts, spread }),
    ...(opts.fades ? { fades: opts.fades } : {}),
    ...(early ? { early, since: since! } : {}),
  };
}

/** How the desk prices: your book weights, de-vig method and switch for other numbers, plus what it has learned from results. */
export interface PriceOptions {
  weights?: Record<string, number>;
  method?: DevigMethod;
  /** Use prices at other numbers (your Settings switch; on unless it's off). */
  allowInterpolation?: boolean;
  /** Learned changes to the stats' spreads, and to how much of a sheet-only chance and of an early one counts (see lib/learn). */
  spreads?: SpreadTuning | null;
  sheetLean?: number | null;
  fades?: Fades | null;
}

/** No-vig chance of More at `line` from these prices: at that number, or moved to it. */
export function extraFair(
  prices: SourcedPrice[],
  line: number,
  opts: PriceOptions & { spread?: Spread | null } = {},
): FairEstimate | null {
  if (prices.length === 0) return null;
  const allowInterpolation = opts.allowInterpolation ?? true;
  const points = fairPoints(toQuotes(prices, line), {
    method: opts.method ?? DEFAULT_SETTINGS.devigMethod,
    weights: opts.weights ?? DEFAULT_SETTINGS.bookWeights,
    includeStale: true,
    allowInterpolation,
  });
  return fairAtLine(points, line, { allowInterpolation, spread: opts.spread });
}

/** An opening number this far from today's is a bad read, not a move. */
export const openIsSane = (open: number, now: number) => Math.abs(open - now) <= Math.max(3, now * 0.6);

/** Where the books opened on a prop against where they are now, at PrizePicks' number. Null when no source says. */
export function openedPrice(
  prices: SourcedPrice[],
  line: number,
  opts: PriceOptions & { spread?: Spread | null } = {},
): OpenedPrice | null {
  const both = prices.filter((p) => p.open && openIsSane(p.open.line, p.line));
  if (both.length === 0) return null;
  const then = extraFair(both.map((p) => ({ ...p, ...p.open! })), line, opts);
  const now = extraFair(both, line, opts);
  if (then?.typical == null || now?.typical == null) return null;
  return { from: then.typical, to: now.typical, over: then.over, now: now.over };
}

/**
 * A cheat-sheet line, priced. Whenever the extra books price the player's stat, at this number
 * or moved to it, they alone set the chance: next to them the sheet's own adds nothing (see
 * SHEET_LEAN in pricing/trust). The sheet's is kept in sheetFair to compare, and a standard
 * line shows the side the books favour. A line no extra book prices keeps the sheet's chance,
 * counted for the small part of it that holds up.
 */
export function priceSheetRow(row: CheatRow, all: SourcedPrice[], opts: PriceOptions = {}): CheatRow {
  const standard = row.tier === "standard";
  const { prices, early } = pricesSince(all, standard ? row.since : null, row);
  const spread = spreadFor(row.league, row.stat, opts.spreads);
  const read = extraFair(prices, row.line, { ...opts, spread });
  const est = read && standard && !believable(read) ? null : read;
  if (!est) {
    if (row.fair == null) return row;
    const fair = standard ? row.fair : sheetAlt(row.fair);
    return {
      ...row,
      fair,
      basis: "sheet",
      counted: standard ? sheetCounted(fair, opts.sheetLean ?? undefined) : fair,
      se: SHEET_SD,
    };
  }
  const asOf = prices
    .filter((p) => est.books.includes(p.book))
    .map((p) => p.fetchedAt)
    .sort()[0]!;
  // Goblins and demons only take More.
  const side: Side = standard ? (est.over >= 0.5 ? "over" : "under") : row.side;
  const flipped = side !== row.side;
  const fair = side === "over" ? est.over : est.under;
  const share = standard ? kept({ league: row.league, startsAt: row.startsAt, at: asOf, books: est.books.length }, opts.fades) : 1;
  return {
    ...row,
    side,
    fair,
    books: est.books,
    basis: "books",
    counted: standard ? leaning(countedOver(fair, est.se), share * (early ? EARLY_KEEPS : 1)) : fair,
    ...(early ? { early } : {}),
    ...(share < 1 ? { kept: share } : {}),
    se: est.se,
    sheetFair: row.fair == null ? null : flipped ? 1 - row.fair : row.fair,
    extra: {
      fair,
      books: est.books,
      asOf,
      number: est.typical ?? null,
      moved: est.method !== "exact",
      opened: openedPrice(prices, row.line, { ...opts, spread }),
    },
    pricesAsOf: asOf,
  };
}

// ---------------------------------------------------------------------------
// What the pages are told about the sources.

/** The newest usable read across sources, for "extra books as of". */
export function newestExtraRead(h: ExtraBooksHealth | null | undefined): string | null {
  return (h?.sources ?? []).map((s) => s.fetchedAt).filter((t): t is string => Boolean(t)).sort().pop() ?? null;
}
