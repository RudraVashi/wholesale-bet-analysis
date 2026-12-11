/**
 * Shared domain types. Server modules normalize API data into these shapes;
 * pricing runs on the client so settings (weights, devig method, entry type)
 * apply instantly without spending API credits.
 */

export type Side = "over" | "under";
export type Tier = "standard" | "goblin" | "demon" | "unknown";
export type BookId = "fanduel" | "betrivers" | "novig" | "kalshi" | "polymarket";
export type VenueKind = "sportsbook" | "exchange";
export type DevigMethod = "multiplicative" | "additive" | "power";

export const BOOKS: Record<BookId, { label: string; short: string; kind: VenueKind }> = {
  novig: { label: "Novig", short: "NVG", kind: "exchange" },
  fanduel: { label: "FanDuel", short: "FD", kind: "sportsbook" },
  kalshi: { label: "Kalshi", short: "KAL", kind: "exchange" },
  polymarket: { label: "Polymarket", short: "PM", kind: "exchange" },
  betrivers: { label: "BetRivers", short: "BR", kind: "sportsbook" },
};

export function bookLabel(book: string): string {
  return (BOOKS as Record<string, { label: string }>)[book]?.label ?? book;
}

export function isExchange(book: string): boolean {
  return (BOOKS as Record<string, { kind: VenueKind }>)[book]?.kind === "exchange";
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
}

/** A PrizePicks projection with every matched venue price. */
export interface PropRow {
  id: string;
  league: string;
  player: string;
  team: string | null;
  opponent: string | null;
  stat: string;
  period: string;
  line: number;
  tier: Tier;
  canMore: boolean;
  canLess: boolean;
  startsAt: string | null;
  /** When the PrizePicks line was last confirmed on the board. */
  observedAt: string | null;
  fixtureId: string | null;
  playerId: string | null;
  matched: boolean;
  unmatchedReason: string | null;
  quotes: Quote[];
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

export interface BoardPayload {
  league: string;
  rows: PropRow[];
  health: BoardHealth | null;
  usage: ApiUsage;
  /** True when this answer came from the local cache and spent nothing. */
  fromCache: boolean;
  note?: string;
  error?: ApiErrorInfo;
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
