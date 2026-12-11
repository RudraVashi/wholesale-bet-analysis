import type { CheatRow, Side, Tier } from "@/lib/types";

/**
 * The API's free public cheat sheet. Keyless, costs no credits, refreshed
 * every 10 minutes. It lists the top props per sport, not the whole board.
 */

export const CHEAT_SPORTS = ["nba", "nfl", "nhl", "cfb", "cbb", "soccer", "tennis", "mlb"] as const;
export const CHEAT_SOURCE_URL = "https://prizepicksapi.com/prizepicks-plays-today";
export const CHEAT_ATTRIBUTION = "PrizePicks API free cheat sheet";

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim().length > 0 ? v.trim() : null);

function tierOf(v: unknown): Tier {
  return v === "standard" || v === "goblin" || v === "demon" ? v : "unknown";
}

function sideOf(v: unknown): Side | null {
  if (v === "more" || v === "over") return "over";
  if (v === "less" || v === "under") return "under";
  return null;
}

export function normalizeCheatRow(r: Record<string, unknown>): CheatRow | null {
  const player = str(r.player);
  const stat = str(r.stat);
  const line = num(r.line);
  const side = sideOf(r.side);
  const league = str(r.league);
  if (!player || !stat || line == null || !side || !league) return null;
  const fair = num(r.fair_probability);
  return {
    section: str(r.section) ?? "unknown",
    adjustedPayout: typeof r.adjusted_payout === "boolean" ? r.adjusted_payout : null,
    league,
    player,
    team: str(r.team),
    opponent: str(r.opponent),
    startsAt: str(r.starts_at),
    stat,
    line,
    tier: tierOf(r.tier),
    side,
    fair: fair != null && fair > 0 && fair < 1 ? fair : null,
    books: (str(r.books) ?? "").split("|").map((b) => b.trim()).filter(Boolean),
    lastGames: num(r.last_games),
    lastHits: num(r.last_hits),
  };
}
