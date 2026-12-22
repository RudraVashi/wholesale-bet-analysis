import type { Quote } from "@/lib/types";
import { isExchange } from "@/lib/types";

export interface FeeSettings {
  /** Kalshi taker fee per contract = coef × price × (1 − price). */
  kalshiCoef: number;
  /** Fee as a share of the contract price paid. */
  polymarketPct: number;
  novigPct: number;
}

export const DEFAULT_FEES: FeeSettings = {
  kalshiCoef: 0.07,
  polymarketPct: 0,
  novigPct: 0,
};

/** Expected profit per 1 unit staked. */
export function evFromDecimal(p: number, decimal: number): number {
  return p * decimal - 1;
}

/** Full-Kelly fraction of bankroll for a binary bet. Never negative. */
export function kellyFraction(p: number, decimal: number): number {
  const b = decimal - 1;
  if (!(b > 0)) return 0;
  return Math.max(0, (p * decimal - 1) / b);
}

/** Per-contract fee in dollars for taking an exchange price. */
export function exchangeFee(book: string, contract: number, fees: FeeSettings): number {
  if (book === "kalshi") {
    // Kalshi rounds the total up to the cent; per-contract this is a fair approximation.
    return fees.kalshiCoef * contract * (1 - contract);
  }
  if (book === "polymarket") return fees.polymarketPct * contract;
  if (book === "novig") return fees.novigPct * contract;
  return 0;
}

/**
 * Decimal odds you actually get after fees. Exchanges pay $1 per contract,
 * so the all-in decimal is 1 / (price + fee).
 */
export function netDecimal(q: Quote, fees: FeeSettings): number | null {
  if (isExchange(q.book) && q.contract != null) {
    const cost = q.contract + exchangeFee(q.book, q.contract, fees);
    return cost > 0 && cost < 1 ? 1 / cost : null;
  }
  return q.decimal != null && q.decimal > 1 ? q.decimal : null;
}

/** All the money on one game, across entries, stays under this many times the cap for a single one. */
export const GAME_CAP = 2;

/** Stake in currency: fractional Kelly, then capped. */
export function sizeStake(
  fullKelly: number,
  bankroll: number,
  kellyMultiplier: number,
  capPct: number,
): number {
  const raw = fullKelly * kellyMultiplier * bankroll;
  return Math.max(0, Math.min(raw, capPct * bankroll));
}
