import type { AppId, AppLine } from "@/lib/apps";
import { mainPrice, playerKey, type ExtraFeed, type ExtraPrice, type ExtraProp } from "@/lib/extra-books";
import { FIRST_QUARTER_POINTS } from "@/lib/first-quarter";
import { hourOf } from "@/lib/format";
import { withGameReads, type BoardOffer, type BoardPromo, type BoardRead } from "@/lib/full-board";
import { withGames } from "@/lib/game-reads";
import { americanToDecimal } from "@/lib/pricing/odds";
import { canonStatKey } from "@/lib/research";
import { isExchange, type BookId, type ExtraSource, type Side } from "@/lib/types";

/**
 * PropLine: one request reads a league's player props from ten US sportsbooks and exchanges, PrizePicks'
 * board with its discounts, and the other pick'em apps, all as of the last minute or two. That's what the
 * other two sources can't do: SportsGameOdds' prices are ten minutes old and count by the game, and
 * OddsPapi has 250 requests a month. Free: 1,000 requests a day.
 *
 * Checked on Dec 22, 2026 against the board OddsPapi gave three minutes earlier: 1,145 PrizePicks lines in
 * the NBA, NHL, NFL and college football had the same id and number in both, and one had just moved. PropLine
 * also has the whole numbers OddsPapi leaves out. Kalshi is one of its books, and is never asked for: its
 * terms don't allow this use. Pure: lib/server/propline reads it.
 */

type Sport = "basketball" | "football" | "hockey";

/** The leagues read. College basketball isn't: sportsbooks price hardly any of its players both ways (4 props with three of them on Dec 22, 2026). */
export const PROPLINE_LEAGUES = [
  { league: "NBA", key: "basketball_nba", sport: "basketball" },
  { league: "NHL", key: "hockey_nhl", sport: "hockey" },
  { league: "NFL", key: "football_nfl", sport: "football" },
  { league: "CFB", key: "football_ncaaf", sport: "football" },
] as const satisfies readonly { league: string; key: string; sport: Sport }[];
export type PropLineLeague = (typeof PROPLINE_LEAGUES)[number];

/**
 * Its sportsbooks and exchanges, by the desk's names. Unibet, BallyBet and betPARX run on BetRivers' prices, so
 * they'd be one opinion counted four times. theScore Bet is what ESPN BET became.
 */
export const PROPLINE_BOOKS: Record<string, BookId> = {
  draftkings: "draftkings",
  fanduel: "fanduel",
  betmgm: "betmgm",
  betrivers: "betrivers",
  fanatics: "fanatics",
  thescorebet: "espnbet",
  hardrock: "hardrock",
  bovada: "bovada",
  pinnacle: "pinnacle",
  novig: "novig",
  prophetx: "prophetx",
};
/** With Caesars, which PropLine doesn't have. The spare does, and its answers are read the same way (see lib/parlay). */
const BOOKS: Record<string, BookId> = { ...PROPLINE_BOOKS, caesars: "caesars" };
const PRIZEPICKS = "prizepicks";
/** The other pick'em apps it has. Their prices are what they pay, never a sportsbook's opinion. */
const APPS: ReadonlySet<string> = new Set(["underdog", "sleeper", "dabble"] satisfies AppId[]);

/** Its market keys to PrizePicks' stat names. */
const STATS: Record<Sport, Record<string, string>> = {
  basketball: {
    player_points: "Points",
    player_rebounds: "Rebounds",
    player_assists: "Assists",
    player_threes: "3-PT Made",
    player_threes_attempted: "3-PT Attempted",
    player_points_rebounds_assists: "Pts+Rebs+Asts",
    player_points_rebounds: "Pts+Rebs",
    player_points_assists: "Pts+Asts",
    player_rebounds_assists: "Rebs+Asts",
    player_blocks: "Blocked Shots",
    player_steals: "Steals",
    player_blocks_steals: "Blks+Stls",
    player_turnovers: "Turnovers",
    player_field_goals_made: "FG Made",
    player_field_goals_attempted: "FG Attempted",
    player_twos_made: "Two Pointers Made",
    player_twos_attempted: "Two Pointers Attempted",
    player_free_throws_made: "Free Throws Made",
    player_free_throws_attempted: "Free Throws Attempted",
    player_defensive_rebounds: "Defensive Rebounds",
    player_offensive_rebounds: "Offensive Rebounds",
    player_fantasy_score: "Fantasy Score",
  },
  football: {
    player_pass_yds: "Pass Yards",
    player_pass_tds: "Pass TDs",
    player_pass_attempts: "Pass Attempts",
    player_pass_completions: "Pass Completions",
    player_pass_interceptions: "INT",
    player_longest_completion: "Longest Completion",
    player_pass_rush_yds: "Pass+Rush Yds",
    player_rush_yds: "Rush Yards",
    player_rush_attempts: "Rush Attempts",
    player_rush_longest: "Longest Rush",
    player_rush_reception_yds: "Rush+Rec Yds",
    player_reception_yds: "Receiving Yards",
    player_receptions: "Receptions",
    player_reception_longest: "Longest Reception",
    player_anytime_td: "Anytime TDs",
    player_field_goals_made: "FG Made",
    player_kicking_points: "Kicking Points",
    player_tackles_assists: "Tackles+Ast",
    player_sacks: "Sacks",
    player_fantasy_score: "Fantasy Score",
  },
  hockey: {
    player_goals: "Goals",
    player_points: "Points",
    player_assists: "Assists",
    player_shots_on_goal: "Shots On Goal",
    player_blocked_shots: "Blocked Shots",
    player_hits: "Hits",
    player_faceoffs_won: "Faceoffs Won",
    goalie_saves: "Goalie Saves",
    goalie_goals_against: "Goals Allowed",
    player_power_play_points: "Power Play Points",
  },
};

/**
 * Who counts for first-quarter points: PrizePicks for the number, and the two sportsbooks that set their own prices.
 * Hard Rock has them too, half as far from FanDuel's as BetRivers' are, so it would be the same opinion twice. Hardly
 * anyone prices the rest of PrizePicks' quarters and halves both ways (see lib/tested).
 */
const QUARTER_BOOKS: ReadonlySet<string> = new Set(["fanduel", "betrivers", PRIZEPICKS]);
/** PrizePicks' name for the stat a market is on. Null for one the desk doesn't use. */
const statOf = (league: string, names: Record<string, string>, book: string, m: Pick<PlMarket, "key" | "period">): string | null => {
  if (!m.period) return names[m.key ?? ""] ?? null;
  return league === "NBA" && m.period === "q1" && m.key === "player_points" && QUARTER_BOOKS.has(book) ? FIRST_QUARTER_POINTS : null;
};

const codes = (s: string) => new Map(s.split("|").map((x) => [x.slice(0, x.lastIndexOf(" ")), x.slice(x.lastIndexOf(" ") + 1)]));
/** PrizePicks' short code for each team, by its full name. College teams have no shared codes: those come from the free list. */
const TEAMS: Record<string, Map<string, string>> = {
  NBA: codes(
    "Atlanta Hawks ATL|Boston Celtics BOS|Brooklyn Nets BKN|Charlotte Hornets CHA|Chicago Bulls CHI|Cleveland Cavaliers CLE|Dallas Mavericks DAL|Denver Nuggets DEN|Detroit Pistons DET|Golden State Warriors GSW|Houston Rockets HOU|Indiana Pacers IND|Los Angeles Clippers LAC|LA Clippers LAC|Los Angeles Lakers LAL|Memphis Grizzlies MEM|Miami Heat MIA|Milwaukee Bucks MIL|Minnesota Timberwolves MIN|New Orleans Pelicans NOP|New York Knicks NYK|Oklahoma City Thunder OKC|Orlando Magic ORL|Philadelphia 76ers PHI|Phoenix Suns PHX|Portland Trail Blazers POR|Sacramento Kings SAC|San Antonio Spurs SAS|Toronto Raptors TOR|Utah Jazz UTA|Washington Wizards WAS",
  ),
  NHL: codes(
    "Anaheim Ducks ANA|Boston Bruins BOS|Buffalo Sabres BUF|Calgary Flames CGY|Carolina Hurricanes CAR|Chicago Blackhawks CHI|Colorado Avalanche COL|Columbus Blue Jackets CBJ|Dallas Stars DAL|Detroit Red Wings DET|Edmonton Oilers EDM|Florida Panthers FLA|Los Angeles Kings LA|Minnesota Wild MIN|Montreal Canadiens MTL|Nashville Predators NSH|New Jersey Devils NJ|New York Islanders NYI|New York Rangers NYR|Ottawa Senators OTT|Philadelphia Flyers PHI|Pittsburgh Penguins PIT|San Jose Sharks SJ|Seattle Kraken SEA|St. Louis Blues STL|Tampa Bay Lightning TB|Toronto Maple Leafs TOR|Utah Mammoth UTA|Vancouver Canucks VAN|Vegas Golden Knights VGK|Washington Capitals WSH|Winnipeg Jets WPG",
  ),
  NFL: codes(
    "Arizona Cardinals ARI|Atlanta Falcons ATL|Baltimore Ravens BAL|Buffalo Bills BUF|Carolina Panthers CAR|Chicago Bears CHI|Cincinnati Bengals CIN|Cleveland Browns CLE|Dallas Cowboys DAL|Denver Broncos DEN|Detroit Lions DET|Green Bay Packers GB|Houston Texans HOU|Indianapolis Colts IND|Jacksonville Jaguars JAC|Kansas City Chiefs KC|Las Vegas Raiders LV|Los Angeles Chargers LAC|Los Angeles Rams LAR|Miami Dolphins MIA|Minnesota Vikings MIN|New England Patriots NE|New Orleans Saints NO|New York Giants NYG|New York Jets NYJ|Philadelphia Eagles PHI|Pittsburgh Steelers PIT|San Francisco 49ers SF|Seattle Seahawks SEA|Tampa Bay Buccaneers TB|Tennessee Titans TEN|Washington Commanders WAS",
  ),
};

/** PrizePicks' code for a team, or its name in a league without those. */
export const teamCode = (league: string, name: string): string => TEAMS[league]?.get(name) ?? name;

/** A price its book hasn't been seen offering for this long is left out of the answer. */
export const MAX_AGE_S = 15 * 60;

/** Less than everything of a league. */
export interface PropLinePart {
  /** Just the other apps' lines, which take half a second where everything takes fifteen. */
  appsOnly?: boolean;
  /** One share of the stats out of so many, about as heavy as the others. */
  share?: { at: number; of: number };
  /** One game by itself, by its id: two or three seconds, with everything on it. */
  game?: string;
}

/** What to ask for: every mapped stat, from the books, PrizePicks and the other apps. Its base address and the key are the server's. */
export function propLineQuery(l: PropLineLeague, { appsOnly, share, game }: PropLinePart = {}): string {
  const stats = Object.keys(STATS[l.sport]).filter((_, i) => !share || i % share.of === share.at);
  const q = new URLSearchParams({
    markets: stats.join(","),
    bookmakers: (appsOnly ? [...APPS] : [...Object.keys(PROPLINE_BOOKS), PRIZEPICKS, ...APPS]).join(","),
    // PrizePicks' and the apps' own ids for their lines, and which sides PrizePicks takes.
    includeBookIds: "true",
    includeRestricted: "true",
    max_age: String(MAX_AGE_S),
    // Whole games are all it sends unless asked, and there's no asking for those and one quarter: only for everything.
    // In the NBA that makes the answer a tenth bigger, and it's still one request.
    ...(l.league === "NBA" && !appsOnly && stats.includes("player_points") ? { period: "all" } : {}),
  });
  return `/sports/${l.key}/${game ? `events/${encodeURIComponent(game)}/` : ""}odds?${q}`;
}

// ---------------------------------------------------------------------------
// One game of an answer.

interface PlOutcome {
  name?: string;
  /** The player. */
  description?: string | null;
  price?: number | null;
  /** Exchanges' price, before it was rounded to American odds. */
  price_decimal?: number | null;
  point?: number | null;
  player_id?: string | null;
  /** One of the event's two teams. */
  player_team?: string | null;
  last_change_at?: string | null;
  last_seen_at?: string | null;
  dfs_odds_type?: string | null;
  payout_multiplier?: number | null;
  allowed_wager_types?: string | null;
  book_outcome_id?: string | null;
}
interface PlMarket {
  key?: string;
  description?: string | null;
  last_update?: string | null;
  /** Set for a half, a quarter or a period. */
  period?: string | null;
  suspended_at?: string | null;
  outcomes?: PlOutcome[];
}
export interface PropLineEvent {
  id?: string;
  home_team?: string;
  away_team?: string;
  commence_time?: string;
  live?: boolean;
  bookmakers?: { key?: string; markets?: PlMarket[] }[] | null;
}

/** What one game's answer holds. */
export interface PropLineGame {
  id: string;
  startsAt: string;
  props: ExtraProp[];
  /** When PrizePicks was last looked at for this game, and what it had up then. */
  boardAt: string | null;
  offers: BoardOffer[];
  promos: BoardPromo[];
  apps: AppLine[];
  /** Who it's from, when that isn't PropLine. */
  source?: ExtraSource;
}

const ms = (iso: string | null | undefined) => {
  const t = Date.parse(iso ?? "");
  return Number.isFinite(t) ? t : 0;
};
/** The same, for a list where one moment is on many entries in a row. */
const clock = () => {
  let said: string | null | undefined;
  let t = 0;
  return (iso: string | null | undefined) => {
    if (iso !== said) t = ms((said = iso));
    return t;
  };
};
const earlier = (a: string | null | undefined, b: string | null | undefined) => (!a ? (b ?? null) : !b ? a : a < b ? a : b);
const latest = (a: string | null | undefined, b: string | null | undefined) => (!a ? (b ?? null) : !b ? a : a > b ? a : b);

/** Within one market a selection seen this much before the others is being taken down. */
const WITHDRAWN_MS = 2_000;
/** PrizePicks' lines on a game are all read within seconds: one last seen this long before the rest is off the board. */
const TAKEN_DOWN_MS = 30_000;
/**
 * An exchange's price is the middle of what's bid and asked. With the two within 10 points it sat as close to the
 * sportsbooks as they do to each other; 10 to 15 apart it was 3 to 5 points off, always to Less (965 prices, Dec 22, 2026).
 */
const EXCHANGE_GAP = 0.1;

const decimalOf = (o: PlOutcome): number | null => {
  if (typeof o.price_decimal === "number" && o.price_decimal > 1) return o.price_decimal;
  const d = typeof o.price === "number" && o.price !== 0 ? americanToDecimal(o.price) : NaN;
  return Number.isFinite(d) && d > 1 ? d : null;
};

/** "Trey Murphy III (NOP)" is a book's way of saying which team. */
const plainName = (name: string) => name.replace(/\s*\([A-Z]{2,4}\)\s*$/, "").trim();

/** One market's two sides on one player at one number. */
interface Pair {
  player: string;
  name: string;
  stat: string;
  line: number;
  over?: PlOutcome;
  under?: PlOutcome;
  /** When the older of the two was last seen. */
  seenAt: string;
}

const round = (d: number) => Math.round(d * 1000) / 1000;

/**
 * A game's lines from one event of an answer. Null once it's under way. A price counts from when its book was
 * last seen offering it, not from when PropLine was asked. `appsOnly`: that's all the answer has (see propLineQuery).
 */
export function propLineGame(raw: unknown, { league, sport }: Pick<PropLineLeague, "league" | "sport">, now: number, appsOnly = false): PropLineGame | null {
  const ev = raw as PropLineEvent;
  const start = ms(ev?.commence_time);
  if (!ev?.id || ev.live || start <= now) return null;
  const startsAt = new Date(start).toISOString();
  const names = STATS[sport];

  // A big game has 15,000 prices on a few dozen players, so each name is worked out once.
  const called = new Map<string, { name: string; key: string }>();
  const nameOf = (said: string) => {
    let n = called.get(said);
    if (!n) {
      const name = plainName(said);
      called.set(said, (n = { name, key: playerKey(name) }));
    }
    return n;
  };
  const seen = clock();
  // The league's own id says who a player is, whatever the book calls them. A book without it goes by the name.
  const ids = new Map<string, string>();
  for (const b of ev.bookmakers ?? []) for (const m of b.markets ?? []) for (const o of m.outcomes ?? []) if (o.player_id && o.description) ids.set(nameOf(o.description).key, o.player_id);
  const spelled = new Map<string, string>();
  const teams = new Map<string, string>();

  const pairsIn = (m: PlMarket, stat: string): Pair[] => {
    const out = new Map<string, Pair>();
    const newest = ms(m.last_update);
    for (const o of m.outcomes ?? []) {
      const side = o.name === "Over" ? "over" : o.name === "Under" ? "under" : null;
      if (!side || typeof o.point !== "number" || !o.description || !o.last_seen_at || newest - seen(o.last_seen_at) > WITHDRAWN_MS) continue;
      const { name, key } = nameOf(o.description);
      const player = o.player_id ?? ids.get(key) ?? key;
      if (o.player_team && !teams.has(player)) teams.set(player, o.player_team);
      const k = `${player}|${o.point}|${o.dfs_odds_type ?? ""}`;
      const had = out.get(k);
      if (!had) out.set(k, { player, name, stat, line: o.point, seenAt: o.last_seen_at, [side]: o });
      else {
        had[side] = o;
        if (o.last_seen_at < had.seenAt) had.seenAt = o.last_seen_at;
      }
    }
    return [...out.values()];
  };

  const mine = (ev.bookmakers ?? []).filter((b) => b.key === PRIZEPICKS);
  const boardAt = Math.max(0, ...mine.flatMap((b) => (b.markets ?? []).flatMap((m) => (m.outcomes ?? []).map((o) => seen(o.last_seen_at)))));

  const booked = new Map<string, { player: string; name: string; stat: string; prices: Map<string, ExtraPrice> }>();
  const offers = new Map<string, BoardOffer & { player_: string }>();
  const promos: (BoardPromo & { player_: string })[] = [];
  const apps: (AppLine & { player_: string })[] = [];
  for (const b of ev.bookmakers ?? []) {
    const book = BOOKS[b.key ?? ""];
    const app = APPS.has(b.key ?? "") ? (b.key as AppId) : null;
    if (!book && !app && b.key !== PRIZEPICKS) continue;
    for (const m of b.markets ?? []) {
      const stat = statOf(league, names, b.key!, m);
      if (!stat || m.suspended_at) continue;
      for (const p of pairsIn(m, stat)) {
        const either = p.over ?? p.under!;
        if (book) {
          const over = p.over && decimalOf(p.over);
          const under = p.under && decimalOf(p.under);
          if (!over || !under || (isExchange(book) && 1 / over + 1 / under - 1 > EXCHANGE_GAP)) continue;
          const k = `${p.player}|${stat}`;
          const prop = booked.get(k) ?? { player: p.player, name: p.name, stat, prices: new Map() };
          // Now and then a book's old row stays up next to its new one: the one seen last is the price.
          const had = prop.prices.get(`${book}|${p.line}`);
          if (!had || had.seenAt! < p.seenAt)
            prop.prices.set(`${book}|${p.line}`, { book, line: p.line, over: round(over), under: round(under), changedAt: latest(p.over!.last_change_at, p.under!.last_change_at), seenAt: p.seenAt });
          booked.set(k, prop);
        } else if (app) {
          const side = (o: PlOutcome | undefined) => {
            const d = o && decimalOf(o);
            return o && d ? { pays: round(d), ...(typeof o.payout_multiplier === "number" ? { times: o.payout_multiplier } : {}), ...(o.book_outcome_id ? { id: o.book_outcome_id } : {}) } : undefined;
          };
          const [over, under] = [side(p.over), side(p.under)];
          const since = latest(p.over?.last_change_at, p.under?.last_change_at);
          if (over || under) apps.push({ app, league, player: p.name, player_: p.player, stat, line: p.line, startsAt, ...(over ? { over } : {}), ...(under ? { under } : {}), seenAt: p.seenAt, ...(since ? { since } : {}) });
        } else {
          const id = either.book_outcome_id;
          if (!spelled.has(p.player)) spelled.set(p.player, p.name);
          if (!id || boardAt - ms(p.seenAt) > TAKEN_DOWN_MS) continue;
          // It says which sides are taken, and nothing about most stats few people play, where it's both.
          const sides: Side[] = either.allowed_wager_types === "over" ? ["over"] : either.allowed_wager_types === "under" ? ["under"] : ["over", "under"];
          const since = earlier(p.over?.last_change_at, p.under?.last_change_at);
          const offer = { id, league, player: p.name, player_: p.player, stat, line: p.line, sides, startsAt, game: ev.id, ...(since ? { since: new Date(ms(since)).toISOString() } : {}) };
          if (either.dfs_odds_type === "standard") offers.set(id, offer);
          else if (either.dfs_odds_type === "promo") {
            const from = Number(/ from (\d+(?:\.\d+)?)\)/.exec(m.description ?? "")?.[1]);
            promos.push({ ...offer, from: Number.isFinite(from) ? from : null });
          }
        }
      }
    }
  }

  // Who PrizePicks doesn't have goes by the sportsbooks' spelling: an app's line is looked up in their prices by name.
  for (const p of booked.values()) if (!spelled.has(p.player)) spelled.set(p.player, p.name);

  // PrizePicks' spelling of a player, and its code for the team, on everything.
  const sideOf = (player: string): { team: string; opponent: string } | null => {
    const own = teams.get(player);
    const other = own === ev.home_team ? ev.away_team : own === ev.away_team ? ev.home_team : null;
    const [team, opponent] = [TEAMS[league]?.get(own ?? ""), TEAMS[league]?.get(other ?? "")];
    return team && opponent ? { team, opponent } : null;
  };
  const known = <T extends { player: string; player_: string }>({ player_, ...x }: T): Omit<T, "player_"> => ({ ...x, player: spelled.get(player_) ?? x.player, ...(sideOf(player_) ?? {}) });
  // By their codes, so a player nobody places is in the same game as one who is.
  const both = ev.away_team && ev.home_team ? ([teamCode(league, ev.away_team), teamCode(league, ev.home_team)] as [string, string]) : null;

  /** The numbers anyone but the sportsbooks has for a prop. */
  const wanted = new Map<string, Set<number>>();
  for (const x of [...offers.values(), ...promos, ...apps]) {
    const k = `${x.player_}|${x.stat}`;
    wanted.set(k, (wanted.get(k) ?? new Set()).add(x.line));
  }
  const props = [...booked].map(([k, p]): ExtraProp => ({
    league,
    player: spelled.get(p.player) ?? p.name,
    stat: canonStatKey(p.stat),
    startsAt,
    game: ev.id!,
    ...(sideOf(p.player) ?? {}),
    prices: usefulPrices([...p.prices.values()], wanted.get(k) ?? new Set()),
  }));
  return {
    id: ev.id,
    startsAt,
    props,
    boardAt: boardAt ? new Date(boardAt).toISOString() : null,
    offers: [...offers.values()].map((o) => ({ ...known(o), ...(both ? { teams: both } : {}) })),
    promos: promos.map((o) => ({ ...known(o), ...(both ? { teams: both } : {}) })),
    // A line no sportsbook prices can't be judged, whichever app it's on. Without the sportsbooks there's no telling which those are.
    apps: apps.filter((a) => appsOnly || booked.has(`${a.player_}|${a.stat}`)).map((a) => {
      const line = writtenAs({ ...known(a), who: a.player_ }, a.player);
      return line.team ? line : { ...line, game: { id: ev.id!, teams: both } };
    }),
  };
}

/** One league's games out of several answers, each with its own share of the stats. */
export const joinShares = (shares: PropLineGame[][]): PropLineGame[] =>
  [...Map.groupBy(shares.flat(), (g) => g.id).values()].map((own) => ({
    ...own[0]!,
    props: own.flatMap((g) => g.props),
    boardAt: own.reduce<string | null>((at, g) => latest(at, g.boardAt), null),
    offers: own.flatMap((g) => g.offers),
    promos: own.flatMap((g) => g.promos),
    apps: own.flatMap((g) => g.apps),
  }));

/** Keeps how the app writes the name, when that isn't the name it goes by here. */
const writtenAs = (l: AppLine, name: string): AppLine => (l.player === name ? l : { ...l, as: name });

/**
 * The apps' lines from an answer with only those in it, under the names the last whole one had (`was`): PrizePicks'
 * spelling of a player, and what every book says about who plays where.
 */
export function namedAs(lines: AppLine[], was: AppLine[]): AppLine[] {
  const knew = new Map(was.flatMap((l) => (l.who ? [[l.who, l] as const] : [])));
  return lines.map((l) => {
    const k = knew.get(l.who ?? "");
    if (!k) return l;
    const { game, ...line } = l;
    return writtenAs({ ...line, player: k.player, ...(k.team ? { team: k.team, opponent: k.opponent } : game ? { game } : {}) }, l.player);
  });
}

/** PrizePicks' board for a league, from its games: null when the answer had none of it, which says nothing about what's up. `known`: stats sportsbooks price, whether or not these games show it. */
export function boardOf(games: PropLineGame[], known: Iterable<string> = []): BoardRead | null {
  const at = games.reduce<string | null>((a, g) => latest(a, g.boardAt), null);
  if (!at) return null;
  const priced = new Set([...known, ...games.flatMap((g) => g.props.map((p) => p.stat))]);
  return {
    at: new Date(ms(at)).toISOString(),
    whole: true,
    offers: games.flatMap((g) => g.offers.map((o) => (priced.has(canonStatKey(o.stat)) ? o : { ...o, unpriced: true }))),
    promos: games.flatMap((g) => g.promos),
  };
}

// ---------------------------------------------------------------------------
// What's saved of a league.

/** The sportsbooks' prices and PrizePicks' board. */
export interface SavedLeague {
  feed: ExtraFeed | undefined;
  board: BoardRead | undefined;
}

/** A league with these games, each read by itself at `at`, in place of what it had on them. `id`: what a game is saved under. */
export function withOwnReads({ feed, board }: SavedLeague, league: string, games: { id: string; game: PropLineGame }[], at: string): SavedLeague {
  const had = feed ?? { source: "propline", league, fetchedAt: at, props: [] };
  const read = games.map(({ id, game }) => ({ id, startsAt: game.startsAt, readAt: at, ...(game.source ? { source: game.source } : {}) }));
  // An answer without any prices doesn't take away the ones there were: they run out by themselves.
  const answer = games.flatMap(({ id, game }) => (game.props.length ? [{ id, startsAt: game.startsAt, props: game.props }] : []));
  const priced = (board?.offers ?? []).flatMap((o) => (o.unpriced ? [] : [canonStatKey(o.stat)]));
  const boards = games.flatMap(({ id, game }) => {
    const own = boardOf([game], priced);
    return own ? [{ id, read: own }] : [];
  });
  return { feed: withGames({ ...had, games: [...(had.games ?? []), ...read] }, answer, [], at), board: boards.length ? withGameReads(board, boards) : board };
}

/**
 * A whole read of a league, as it's to be saved. It takes a quarter of a minute to come in, so a game that was read by
 * itself since it began stays the way that read had it.
 */
export function withNewerGames(read: { feed: ExtraFeed; board: BoardRead | undefined }, had: SavedLeague): SavedLeague {
  const own = new Set((had.feed?.games ?? []).flatMap((g) => (g.readAt > read.feed.fetchedAt ? [g.id] : [])));
  if (own.size === 0) return read;
  /** `of` with those games as `was` has them. */
  const kept = <T>(of: T[] | undefined, was: T[] | undefined, id: (x: T) => string | null | undefined): T[] => {
    const theirs = (x: T) => own.has(id(x) ?? "");
    return [...(of ?? []).filter((x) => !theirs(x)), ...(was ?? []).filter(theirs)];
  };
  return {
    feed: { ...read.feed, games: kept(read.feed.games, had.feed?.games, (g) => g.id), props: kept(read.feed.props, had.feed?.props, (p) => p.game) },
    board: read.board && { ...read.board, offers: kept(read.board.offers, had.board?.offers, (o) => o.game) },
  };
}

/**
 * A book may hang thirty numbers for a prop. Kept are its main one (the closest to even) and, for each number
 * PrizePicks or an app has, that same number or the nearest on either side: what a chance is worked out from.
 */
export function usefulPrices(prices: ExtraPrice[], wanted: Iterable<number>): ExtraPrice[] {
  const want = [...wanted];
  return [...Map.groupBy(prices, (p) => p.book).values()].flatMap((own) => {
    const sorted = own.toSorted((a, b) => a.line - b.line);
    const keep = new Set([mainPrice(sorted)]);
    for (const line of want) {
      const at = sorted.find((p) => p.line === line);
      for (const p of at ? [at] : [sorted.findLast((x) => x.line < line), sorted.find((x) => x.line > line)]) if (p) keep.add(p);
    }
    return sorted.filter((p) => keep.has(p));
  });
}

// ---------------------------------------------------------------------------
// An answer as it arrives.

/**
 * Cuts a JSON list into its entries as the text arrives. An answer can be over 100 MB: this way only one game of it
 * is in memory at a time. `whole`: the list has ended, so nothing's missing.
 */
export function listSplitter(): { push: (chunk: string) => unknown[]; whole: () => boolean } {
  let depth = 0;
  let begunAny = false;
  let quoted = false;
  /** The chunk ended in a string, on a backslash that belongs to the next one's first character. */
  let escaped = false;
  /** The entry begun and not ended, without what's in the chunk at hand. */
  let begun: string[] = [];
  const push = (chunk: string) => {
    const out: unknown[] = [];
    let from = depth >= 2 ? 0 : -1;
    let i = escaped && chunk ? 1 : 0;
    if (chunk) escaped = false;
    while (i < chunk.length) {
      if (quoted) {
        // Straight to the next quote: it ends the string unless an odd number of backslashes come right before it.
        const quote = chunk.indexOf('"', i);
        const end = quote < 0 ? chunk.length : quote;
        let slashes = 0;
        while (end - slashes > i && chunk.charCodeAt(end - slashes - 1) === 92) slashes += 1;
        if (quote < 0) escaped = slashes % 2 === 1;
        else if (slashes % 2 === 0) quoted = false;
        i = end + 1;
        continue;
      }
      const c = chunk.charCodeAt(i);
      if (c === 34) quoted = true;
      else if (c === 123 || c === 91) {
        begunAny = true;
        depth += 1;
        if (depth === 2) from = i;
      } else if (c === 125 || c === 93) {
        depth -= 1;
        if (depth === 1) {
          begun.push(chunk.slice(from, i + 1));
          out.push(JSON.parse(begun.join("")));
          begun = [];
          from = -1;
        }
      }
      i += 1;
    }
    if (from >= 0) begun.push(chunk.slice(from));
    return out;
  };
  return { push, whole: () => begunAny && depth === 0 };
}

// ---------------------------------------------------------------------------
// When to read

const MIN = 60_000;
const HOUR = 60 * MIN;

/**
 * From this long before a league's next game it's read the most: of 674 good numbers PrizePicks had up in 326 NBA games
 * (Oct 20 to Dec 20, 2026) a third first showed up then, and half of those were gone in 3 minutes.
 */
export const FAST_LEAD_MS = 100 * MIN;
export const FAST_MS = 2 * MIN;
/** The other two thirds showed up earlier in the day, hardly any before 8 AM (US Central), and half of them lasted 5 minutes. */
export const DAY_MS = 3 * MIN;
const DAYTIME = { from: 8, to: 23 };
/** At night, and by day when the requests run short. */
const SLOW_MS = 20 * MIN;
/** At night with a page open. */
const WATCHED_MS = 10 * MIN;
/** Kept back of a day's requests, for "Read now" and a few tries that fail. */
export const RESERVE = 40;
/** How much of the rest is planned with. */
const SHARE = 0.9;
/** The hours ahead are gone through in steps of this. */
const STEP_MS = 5 * MIN;

export interface ReadPlan {
  now: number;
  /** When each league's games ahead start, ms. */
  starts: ReadonlyMap<string, readonly number[]>;
  /** When each league was last read, ms. */
  read: Readonly<Record<string, number | undefined>>;
  /** Requests left today; null when unknown. */
  left: number | null;
  /** When there are a day's more, ms. */
  resetsAt: number;
  /** Someone has a page open. */
  watched?: boolean;
  /** How many requests a read of a league takes, where that's more than one. */
  requests?: Readonly<Record<string, number>>;
}

/**
 * How often each league with a game in the next 12 hours is read now, ms, the soonest game's first. A day short on
 * requests keeps them for the last 100 minutes before games: the rest of the day is read less often, and only then those.
 */
export function readEvery({ now, starts, left, resetsAt, watched, requests }: Omit<ReadPlan, "read">): { league: PropLineLeague; every: number; next: number }[] {
  const open = PROPLINE_LEAGUES.flatMap((league) => {
    const ahead = (starts.get(league.league) ?? []).filter((t) => t > now && t <= now + 12 * HOUR);
    return ahead.length ? [{ league, ahead, next: Math.min(...ahead), last: Math.max(...ahead) }] : [];
  }).sort((a, b) => a.next - b.next);
  if (open.length === 0) return [];
  const hour = hourOf(new Date(now).toISOString());
  const paceAt = ({ ahead }: { ahead: number[] }, t: number): "fast" | "day" | "slow" => {
    if (ahead.some((s) => s > t && s - t <= FAST_LEAD_MS)) return "fast";
    const h = (hour + Math.floor(((now % HOUR) + t - now) / HOUR)) % 24;
    return h >= DAYTIME.from && h < DAYTIME.to ? "day" : "slow";
  };
  const every = { fast: FAST_MS, day: DAY_MS, slow: SLOW_MS };
  let stretch = 1;
  if (left != null) {
    // What's left has to last until the last game starts, or until there's more.
    const spare = Math.max(0, left - RESERVE) * SHARE;
    const time = { fast: 0, day: 0, slow: 0 };
    for (const o of open) for (let t = now; t < Math.min(resetsAt, o.last); t += STEP_MS) time[paceAt(o, t)] += STEP_MS * (requests?.[o.league.league] ?? 1);
    const set = time.fast / FAST_MS + time.slow / SLOW_MS;
    if (time.day) every.day = Math.min(SLOW_MS, Math.max(DAY_MS, time.day / Math.max(1, spare - set)));
    stretch = Math.max(1, (set + time.day / every.day) / spare);
  }
  return open.map((o) => {
    const pace = paceAt(o, now);
    return { league: o.league, every: stretch * (pace === "slow" && watched ? WATCHED_MS : every[pace]), next: o.next };
  });
}

/** The leagues to read now. */
export function leaguesDue(p: ReadPlan): PropLineLeague[] {
  if (p.left != null && p.left <= RESERVE) return [];
  return readEvery(p)
    .filter(({ league, every }) => p.now - (p.read[league.league] ?? -Infinity) >= every - 5_000)
    .map((x) => x.league);
}

/** When a league is next read, ms. Null when none has a game soon, or today's requests are used up. */
export function nextRead(p: ReadPlan): number | null {
  if (p.left != null && p.left <= RESERVE) return p.starts.size ? p.resetsAt : null;
  const times = readEvery(p).map(({ league, every }) => (p.read[league.league] ?? p.now) + every);
  return times.length ? Math.max(p.now, Math.min(...times)) : null;
}
