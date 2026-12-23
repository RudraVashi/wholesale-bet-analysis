/**
 * Shared domain types. Server modules normalize API data into these shapes;
 * pricing runs on the client so settings (weights, devig method, entry type)
 * apply instantly without spending API credits.
 */

import type { AppsSeen } from "@/lib/apps";
import type { PregameStatus } from "@/lib/pregame";
import type { Spread } from "@/lib/pricing/move";
import type { Fades } from "@/lib/pricing/trust";
import type { Shown } from "@/lib/shown";

export type Side = "over" | "under";
export type Tier = "standard" | "goblin" | "demon" | "unknown";
export type BookId =
  | "fanduel"
  | "betrivers"
  | "novig"
  | "kalshi"
  | "polymarket"
  | "pinnacle"
  | "draftkings"
  | "caesars"
  | "betmgm"
  | "espnbet"
  | "bovada"
  | "fanatics"
  | "hardrock"
  | "prophetx";
export type VenueKind = "sportsbook" | "exchange";
export type DevigMethod = "multiplicative" | "additive" | "power";

export const BOOKS: Record<BookId, { label: string; short: string; kind: VenueKind }> = {
  novig: { label: "Novig", short: "NVG", kind: "exchange" },
  fanduel: { label: "FanDuel", short: "FD", kind: "sportsbook" },
  kalshi: { label: "Kalshi", short: "KAL", kind: "exchange" },
  polymarket: { label: "Polymarket", short: "PM", kind: "exchange" },
  betrivers: { label: "BetRivers", short: "BR", kind: "sportsbook" },
  // Extra books: read from PropLine, SportsGameOdds and OddsPapi when their keys are set.
  pinnacle: { label: "Pinnacle", short: "PIN", kind: "sportsbook" },
  draftkings: { label: "DraftKings", short: "DK", kind: "sportsbook" },
  caesars: { label: "Caesars", short: "CZR", kind: "sportsbook" },
  betmgm: { label: "BetMGM", short: "MGM", kind: "sportsbook" },
  // What ESPN BET became: some sources still call it that.
  espnbet: { label: "theScore Bet", short: "SCORE", kind: "sportsbook" },
  bovada: { label: "Bovada", short: "BOV", kind: "sportsbook" },
  fanatics: { label: "Fanatics", short: "FAN", kind: "sportsbook" },
  hardrock: { label: "Hard Rock", short: "HR", kind: "sportsbook" },
  prophetx: { label: "ProphetX", short: "PX", kind: "exchange" },
};

export function bookLabel(book: string): string {
  return (BOOKS as Record<string, { label: string }>)[book]?.label ?? book;
}

export function isExchange(book: string): boolean {
  return (BOOKS as Record<string, { kind: VenueKind }>)[book]?.kind === "exchange";
}

/**
 * Whether anyone trades player props at a venue. Almost nobody does on Polymarket: its props sit
 * with a 1¢ bid under an ask near the real price, so the middle of the two is no one's price (its
 * public order books, Dec 16 2026). Its game winners trade heavily, and don't go by this.
 */
export function tradesProps(book: string): boolean {
  return book !== "polymarket";
}

/** One offered price, as the venue quotes it. Missing values stay null (unknown), never zero. */
export interface Quote {
  book: string;
  side: Side;
  line: number;
  /** True when the venue line equals the PrizePicks line exactly. */
  sameLine: boolean;
  american: number | null;
  /** Offered decimal odds. For exchanges this is derived as 1 / contract. */
  decimal: number | null;
  /** Exchange contract price to take this side, dollars per $1 payout, before fees. */
  contract: number | null;
  implied: number | null;
  stale: boolean;
  /** When the API first saw this price at this value. */
  observedAt: string | null;
  /**
   * When the book was last seen offering this price: how current it is. A price can sit at one
   * value for hours and still be live. Unknown on prices saved before the desk kept it.
   */
  confirmedAt?: string | null;
  /**
   * Set on prices from the extra books (minutes to hours old, never live): they count toward
   * fair value but aren't offered as straight bets.
   */
  via?: ExtraSource;
}

/**
 * Where the extra books opened, next to where the same books are now, both judged at this
 * line's own number. Each book is set against its own opening price, so one joining never
 * looks like a move.
 */
export interface OpenedPrice {
  /** The number they opened at, and the one they hang now. */
  from: number;
  to: number;
  /** Their chance of More at this line's number at the open, and now. */
  over: number;
  now: number;
}

/** Which game a line is in, where PrizePicks' board says so but nobody says which of its teams the player is on. */
export interface GameHint {
  id: string;
  /** Both teams, when other players in the game are placed. */
  teams: [string, string] | null;
}

/** A PrizePicks projection with every matched venue price. */
export interface PropRow {
  id: string;
  league: string;
  player: string;
  team: string | null;
  opponent: string | null;
  /** Its game, when the player's team isn't known. */
  game?: GameHint;
  stat: string;
  period: string;
  line: number;
  tier: Tier;
  canMore: boolean;
  canLess: boolean;
  startsAt: string | null;
  /** When the PrizePicks line was last confirmed on the board. */
  observedAt: string | null;
  /** The chance the desk counted for More then (see lib/readings). Added by the server. */
  was?: number | null;
  /** When PrizePicks put this number up, as far as the desk knows, and whether its prices are from before that (see CheatRow). Added by the server. */
  since?: string;
  early?: boolean;
  fixtureId: string | null;
  playerId: string | null;
  matched: boolean;
  unmatchedReason: string | null;
  quotes: Quote[];
  /** The stat's spread, with what the desk has learned, for moving prices to this number (see pricing/move). Added by the server. */
  spread?: Spread | null;
  /** Where the extra books opened, when they say. Added by the server. */
  opened?: OpenedPrice | null;
  /** What the desk has learned about early prices, by league (see pricing/trust). Added by the server. */
  fades?: Fades | null;
  /** The API's own derived fair values, kept for cross-checking ours. */
  api: {
    noVig: { over: number; under: number; books: number | null } | null;
    novigFair: { over: number; under: number } | null;
  };
}

export interface BoardHealth {
  league: string;
  /** When this server last fetched from the API. */
  fetchedAt: string;
  /** Book prices are as they stood at this instant (Free plan: 5-10 min behind). */
  pricesAsOf: string | null;
  delaySeconds: number | null;
  nextUpdateAt: string | null;
  staleAfterSeconds: number | null;
  plan: string | null;
  pages: number;
  nextCursor: string | null;
  rowCount: number;
  matchedCount: number;
  comparedSources: string[];
  warnings: string[];
}

export interface ApiUsage {
  creditsRemaining: number | null;
  creditsLimit: number | null;
  resetAt: string | null;
  lastCost: number | null;
  usageUnit: string | null;
  updatedAt: string | null;
  /** Server-relayed notice from the API (quota warnings). Shown verbatim. */
  notice: string | null;
}

export interface ApiErrorInfo {
  code: string;
  message: string;
  upgradeUrl?: string | null;
  retryAfterSeconds?: number | null;
}

/**
 * One game time's standard PrizePicks lines, read from /projections (lines only, no book
 * prices, 1 credit per 100). The extra books price them when the board is read.
 */
export interface SlotRead {
  /** The start time asked for: the first game of the games starting together. */
  startsAt: string;
  /** The window sent to the API: lines starting at or after `from` and before `to`. */
  from: string;
  to: string;
  /** When this desk read it. */
  fetchedAt: string;
  /** PrizePicks' board as of, per the API. */
  asOf: string | null;
  pages: number;
  nextCursor: string | null;
  rows: PropRow[];
}

/** Up to 100 of one stat's standard lines for games starting in a window, bought by the check before games (see lib/pregame). */
export interface StatPage {
  stat: string;
  /** The window asked for: lines starting at or after `from` and before `to`. */
  from: string;
  to: string;
  /** When this desk read it. */
  fetchedAt: string;
  /** PrizePicks' board as of, per the API. */
  asOf: string | null;
  /** PrizePicks has more of them than fit on the page. */
  more: boolean;
  rows: PropRow[];
}

export interface BoardPayload {
  league: string;
  /** The paid board page (/compare): PrizePicks lines with live book prices. */
  rows: PropRow[];
  health: BoardHealth | null;
  usage: ApiUsage;
  /** True when this answer came from the local cache and spent nothing. */
  fromCache: boolean;
  note?: string;
  error?: ApiErrorInfo;
  /** Extra books added to the rows' quotes, when their keys are set. */
  books?: ExtraBooksHealth;
  /** Game times loaded by start time (standard lines only), still to start or under way. */
  slots?: SlotRead[];
  /** What the check before games bought, for games still to start or under way. */
  pages?: StatPage[];
}

export interface PayoutEntry {
  entryType: "power" | "flex";
  picks: number;
  payouts: { hits: number; multiplier: number }[];
  breakEven: number;
}

export interface PayoutTable {
  entries: PayoutEntry[];
  sourceUrl: string | null;
  retrievedAt: string | null;
  /** True when the live table could not be read and the bundled copy is in use. */
  fallback: boolean;
}

/**
 * One row of the API's free public cheat sheet (prizepicksapi.com/prizepicks-plays-today):
 * no key, no credits, refreshed every 10 minutes, top props per sport only.
 */
export interface CheatRow {
  /** Where the list files it. "board": it isn't on the list, but on PrizePicks' whole board (see lib/full-board). */
  section: string;
  /** PrizePicks' own id for the line, once the whole board has shown it: "pp_123". Added by the server, as are the next two. */
  id?: string;
  /** When PrizePicks was last seen with this number, when that's later than the list. */
  seenAt?: string;
  /** The sides PrizePicks offers, when known: the free list doesn't say. */
  sides?: Side[];
  /**
   * When PrizePicks put this number up: its own time where the whole board says, else when the desk first saw
   * it. Added by the server, as is `early`: the prices behind the chance are from before that, so it counts for
   * less, and it can't be called good until there are newer ones (see pricesSince in lib/extra-books).
   */
  since?: string;
  early?: boolean;
  /** Its game, when the player's team isn't known. Added by the server. */
  game?: GameHint;
  /** PrizePicks flags the line odds-adjusted: it pays differently from the standard table. Null when not stated. */
  adjustedPayout: boolean | null;
  league: string;
  player: string;
  team: string | null;
  opponent: string | null;
  startsAt: string | null;
  stat: string;
  line: number;
  tier: Tier;
  /** The side the books favour. */
  side: Side;
  /**
   * No-vig chance of that side: the extra books' when they price the player's stat (at this
   * number or moved to it), else the sheet's own. Null when unpriced.
   */
  fair: number | null;
  books: string[];
  /**
   * Why the sheet's own chance isn't used: "thin" when it leans on prices nobody trades at (see
   * lib/cheat-sheet), "order" when it can't be right next to a better-backed price at another of
   * the player's numbers (see pricing/ladder).
   */
  unused?: "thin" | "order";
  /** Who set `fair`: the extra books, or only the cheat sheet itself. Added by the server, as are the next two. */
  basis?: "books" | "sheet";
  /** The chance the desk counts for `side` (see pricing/trust), and the noise in `fair` (log-odds). */
  counted?: number;
  se?: number;
  /** Share of the lean `counted` counts, for how early the prices are. Absent when that's all of it. */
  kept?: number;
  /**
   * The first price the desk saved for this line (Track record), as the chance of `side`, and the
   * price now on the same footing (`to`): both from the cheat sheet's own books, so extra books
   * joining or dropping out never shows as a market move.
   */
  open?: { fair: number; at: string; to?: number };
  /** The chance counted for More when the list last saw PrizePicks' number, as far as the desk knows (see lib/readings). Added by the server. */
  was?: number;
  /** The sheet's own chance of `side`, kept for comparison; null when the sheet left it unpriced. Absent when no extra book priced it. */
  sheetFair?: number | null;
  /** The extra books' price: the chance of `side`, when the oldest of them was read, and where it came from. */
  extra?: {
    fair: number;
    books: string[];
    asOf: string;
    /** The number the books hang, and whether any of them hangs this line's. */
    number?: number | null;
    moved?: boolean;
    opened?: OpenedPrice | null;
  } | null;
  /** When the prices behind `fair` were read, when that isn't the sheet's own time. */
  pricesAsOf?: string;
}

export interface CheatSheet {
  sport: string;
  generatedAt: string | null;
  pricesAsOf: string | null;
  /** When this server last read it. */
  fetchedAt: string | null;
  rows: CheatRow[];
  error?: ApiErrorInfo;
}

/** A number PrizePicks has lowered for a promo (see lib/discount), as its board last showed it. */
export interface SeenDiscount {
  /** PrizePicks' id for it, as in its links. */
  id: string;
  league: string;
  player: string;
  team: string | null;
  opponent: string | null;
  /** Its game, when the player's team isn't known. */
  game?: GameHint;
  stat: string;
  line: number;
  startsAt: string;
  /** PrizePicks' normal number: the one up now, or else what it was lowered from. Null when the board says neither. */
  normal: number | null;
  /** Chance of More at the normal number, and the sportsbooks it's from. Null when nobody prices it. */
  over: number | null;
  books: string[];
  /** When the board was read. */
  seenAt: string;
}

export interface Discounts {
  list: SeenDiscount[];
  /** The leagues whose boards were just read, discounts included, and when the first of them was. */
  leagues: string[];
  at: string;
}

export interface CheatSheetPayload {
  sheets: CheatSheet[];
  attribution: string;
  sourceUrl: string;
  /** Extra books (PropLine, SportsGameOdds, OddsPapi) folded into the prices, when their keys are set. */
  books?: ExtraBooksHealth;
  /** How the check before games stands. */
  pregame?: PregameStatus;
  /** PrizePicks' discounts. Missing when no source that shows them was read lately. */
  discounts?: Discounts;
  /** What the other pick'em apps have worth playing. Missing when their lines weren't read. */
  apps?: AppsSeen;
  /** The side of each line the desk has been showing. */
  shown?: Shown;
}

export type ExtraSource = "propline" | "parlay" | "sgo" | "oddspapi";

export interface ExtraSourceHealth {
  source: ExtraSource;
  label: string;
  configured: boolean;
  /** Last successful read of any league. */
  fetchedAt: string | null;
  /** Each league's last read, and its oldest among the games still to come: they're read one at a time. */
  leagues: { league: string; fetchedAt: string; oldestAt?: string; props: number }[];
  books: string[];
  used: number | null;
  limit: number | null;
  unit: "objects" | "requests" | "credits";
  resetsAt: string | null;
  /** Next automatic read, when one is planned. */
  nextAt: string | null;
  /** Only asked when another source doesn't answer, and that one does. */
  standingBy?: boolean;
  error: ApiErrorInfo | null;
}

export interface ExtraBooksHealth {
  sources: ExtraSourceHealth[];
  refreshing: boolean;
}

export interface LeagueCoverage {
  league: string;
  projections: number;
  status: string;
  lastObservedAt: string | null;
  comparable: boolean;
}

export interface StatusPayload {
  configured: boolean;
  usage: ApiUsage;
  payouts: PayoutTable;
  coverage: LeagueCoverage[];
  coverageObservedAt: string | null;
  sourceStatus: string | null;
  cachedLeagues: { league: string; fetchedAt: string; rows: number }[];
  error?: ApiErrorInfo;
}
