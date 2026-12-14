import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LedgerBet } from "@/lib/ledger";
import { limitNudge, limitStatus, limitWarning } from "@/lib/limits";
import { FALLBACK_PAYOUTS } from "@/lib/pricing/pickem";

const NOW = Date.parse("2026-12-14T18:00:00");
const bet = (daysAgo: number, result: LedgerBet["result"], stake = 10): LedgerBet => ({
  id: `b${daysAgo}${result}${stake}`,
  placedAt: new Date(NOW - daysAgo * 86_400_000).toISOString(),
  kind: "straight",
  venue: "fanduel",
  label: "x",
  stake,
  decimal: 2,
  result,
});
const off = { weeklyLossLimit: 0, dailyEntryLimit: 0, breakUntil: null };
const when = (iso: string) => iso.slice(0, 10);

describe("limits", () => {
  it("is off until the user sets something", () => {
    const st = limitStatus([bet(0, "lost", 500)], FALLBACK_PAYOUTS, off, NOW);
    assert.equal(st.lossState, "off");
    assert.equal(st.entryState, "off");
    assert.equal(limitWarning(st, when), null);
    assert.equal(limitNudge(st), null);
  });

  it("counts settled losses from the last 7 days only", () => {
    const bets = [bet(1, "lost", 40), bet(2, "won", 10), bet(3, "open", 100), bet(9, "lost", 500)];
    const st = limitStatus(bets, FALLBACK_PAYOUTS, { ...off, weeklyLossLimit: 50 }, NOW);
    assert.equal(st.net7, -30);
    assert.equal(st.lossState, "ok");
    const near = limitStatus([...bets, bet(1, "lost", 12)], FALLBACK_PAYOUTS, { ...off, weeklyLossLimit: 50 }, NOW);
    assert.equal(near.lossState, "near");
    assert.match(limitNudge(near)!, /close to your \$50 limit/);
    const over = limitStatus([...bets, bet(1, "lost", 25)], FALLBACK_PAYOUTS, { ...off, weeklyLossLimit: 50 }, NOW);
    assert.equal(over.lossState, "over");
    assert.match(limitWarning(over, when)!, /down \$55 in the last 7 days/);
  });

  it("caps entries per calendar day", () => {
    const today = [bet(0, "open"), bet(0, "open"), bet(1.5, "open")];
    const st = limitStatus(today, FALLBACK_PAYOUTS, { ...off, dailyEntryLimit: 3 }, NOW);
    assert.equal(st.entriesToday, 2);
    assert.equal(st.entryState, "near");
    const over = limitStatus([...today, bet(0, "open")], FALLBACK_PAYOUTS, { ...off, dailyEntryLimit: 3 }, NOW);
    assert.equal(over.entryState, "over");
  });

  it("knows when a break is on", () => {
    const st = limitStatus([], FALLBACK_PAYOUTS, { ...off, breakUntil: new Date(NOW + 3_600_000).toISOString() }, NOW);
    assert.equal(st.onBreak, true);
    assert.match(limitWarning(st, when)!, /^You're on a break until/);
    const ended = limitStatus([], FALLBACK_PAYOUTS, { ...off, breakUntil: new Date(NOW - 1).toISOString() }, NOW);
    assert.equal(ended.onBreak, false);
  });
});
