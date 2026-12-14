import { realizedProfit, type LedgerBet } from "@/lib/ledger";
import type { DeskSettings } from "@/lib/settings";
import type { PayoutTable } from "@/lib/types";

/**
 * Limits the user sets for themself: a cap on losses over the last 7 days,
 * a cap on bets logged per day, and breaks. The desk can't stop anyone
 * entering on PrizePicks; it says when a limit is reached and asks before
 * logging more.
 */

export type LimitState = "off" | "ok" | "near" | "over";

export interface LimitStatus {
  /** Net result of bets placed in the last 7 days (settled ones only). */
  net7: number;
  weeklyLossLimit: number;
  lossState: LimitState;
  /** Bets and entries logged since midnight, device time. */
  entriesToday: number;
  dailyEntryLimit: number;
  entryState: LimitState;
  onBreak: boolean;
  breakUntil: string | null;
}

const WEEK = 7 * 86_400_000;
/** "Near" a loss limit from this share of it. */
export const NEAR = 0.8;

function midnight(now: number): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function limitStatus(
  bets: LedgerBet[],
  payouts: PayoutTable,
  s: Pick<DeskSettings, "weeklyLossLimit" | "dailyEntryLimit" | "breakUntil">,
  now: number,
): LimitStatus {
  let net7 = 0;
  let entriesToday = 0;
  const today = midnight(now);
  for (const b of bets) {
    const t = Date.parse(b.placedAt);
    if (!Number.isFinite(t)) continue;
    if (now - t <= WEEK) net7 += realizedProfit(b, payouts) ?? 0;
    if (t >= today) entriesToday += 1;
  }
  const loss = Math.max(0, -net7);
  const lossLimit = Math.max(0, s.weeklyLossLimit || 0);
  const entryLimit = Math.max(0, Math.floor(s.dailyEntryLimit || 0));
  const breakEnd = Date.parse(s.breakUntil ?? "");
  const onBreak = Number.isFinite(breakEnd) && breakEnd > now;
  return {
    net7,
    weeklyLossLimit: lossLimit,
    lossState: !lossLimit ? "off" : loss >= lossLimit ? "over" : loss >= NEAR * lossLimit ? "near" : "ok",
    entriesToday,
    dailyEntryLimit: entryLimit,
    entryState: !entryLimit ? "off" : entriesToday >= entryLimit ? "over" : entryLimit > 1 && entriesToday >= entryLimit - 1 ? "near" : "ok",
    onBreak,
    breakUntil: onBreak ? s.breakUntil : null,
  };
}

const dollars = (x: number) => `$${Math.round(x).toLocaleString("en-US")}`;

/** Why logging another bet now goes past what the user set, in plain words; null when it doesn't. */
export function limitWarning(st: LimitStatus, when: (iso: string) => string): string | null {
  const parts: string[] = [];
  if (st.onBreak && st.breakUntil) parts.push(`you're on a break until ${when(st.breakUntil)}`);
  if (st.lossState === "over") parts.push(`you're down ${dollars(-st.net7)} in the last 7 days, past your ${dollars(st.weeklyLossLimit)} limit`);
  if (st.entryState === "over") parts.push(`you've logged ${st.entriesToday} today and your limit is ${st.dailyEntryLimit}`);
  if (!parts.length) return null;
  const text = parts.join(", and ");
  return text[0]!.toUpperCase() + text.slice(1) + ".";
}

/** A gentler note before a limit is reached; null when there's nothing to say. */
export function limitNudge(st: LimitStatus): string | null {
  const parts: string[] = [];
  if (st.lossState === "near") parts.push(`down ${dollars(-st.net7)} in the last 7 days, close to your ${dollars(st.weeklyLossLimit)} limit`);
  if (st.entryState === "near") parts.push(`${st.entriesToday} logged today, one short of your limit of ${st.dailyEntryLimit}`);
  if (!parts.length) return null;
  const text = `You're ${parts.join(", and ")}.`;
  return text;
}
