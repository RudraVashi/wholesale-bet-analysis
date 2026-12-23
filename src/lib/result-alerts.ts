import { hourIn, type Alert } from "@/lib/alerts";
import { entryAt, venueName } from "@/lib/apps";
import { readyToGrade, type GradeOutcome } from "@/lib/grade";
import { applyLegGrades, gradableLegs, legGradeId, type LedgerBet, type LedgerLeg } from "@/lib/ledger";
import { plainPick, times } from "@/lib/plain";
import { findEntry } from "@/lib/pricing/pickem";
import { scoreTitle, slipScore } from "@/lib/slip-score";
import type { PayoutTable } from "@/lib/types";

/**
 * How an entry did, sent to your phone once its games are over. Only for one you've tapped "I played it" on, and
 * only once. It says the picks, their numbers and what the entry pays times your money, never how much went on it:
 * alerts go through someone else's server.
 * Pure: lib/server/alerts looks the scores up and sends it.
 */

const HOUR = 3600_000;

/** West Coast games end after midnight, US Central, and a result is worth waiting up for. Later than this it comes in the morning. */
export const RESULT_HOURS = { from: 9, to: 25 };
/** Older than this it isn't news: an entry from before alerts were on, or the desk was off for days. */
const NEWS_MS = 40 * HOUR;
/** How long to wait on a player with no box score. One who sat out never gets one, and the rest shouldn't wait for that. */
const WAIT_MS = 12 * HOUR;

const keyOf = (bet: LedgerBet) => `result|${bet.id}`;
const lastStart = (bet: LedgerBet) => Math.max(...(bet.legs ?? []).map((l) => Date.parse(l.prop?.startsAt ?? "")));

/**
 * The saved entries to look up: all of their games are over and nothing was said yet. Not the ones you'd have
 * seen already: the pages have scored them, or they were saved once the games were over. `told`: keys of what went out.
 */
export function resultsDue(bets: LedgerBet[], told: readonly string[], now: number): LedgerBet[] {
  if (!hourIn(now, RESULT_HOURS)) return [];
  const had = new Set(told);
  return bets.filter((b) => {
    const open = gradableLegs(b);
    // NaN for a pick with no start time, or that isn't a player's: neither can be looked up.
    const last = lastStart(b);
    if (had.has(keyOf(b)) || !open.length || !(now - last < NEWS_MS)) return false;
    const over = (at: number) => open.every(({ prop }) => readyToGrade(prop, at));
    return over(now) && !over(Date.parse(b.placedAt));
  });
}

const SAID = { hit: "Hit", miss: "Missed", push: "Tied", void: "Didn't count", open: "Not scored" } as const;

function legLine(l: LedgerLeg): string {
  const p = l.prop!;
  const said = l.result === "void" ? "didn't play" : l.result === "open" ? "no box score, so check the app" : l.actual;
  return `${SAID[l.result]}: ${p.player}, ${plainPick(p).replace(/^./, (c) => c.toLowerCase())}${said == null ? "" : ` (${said})`}`;
}

/** What to say about one, from what the lookups found (keyed by legGradeId). Null while a score can still come in. */
export function resultAlert(bet: LedgerBet, found: ReadonlyMap<string, GradeOutcome>, payouts: PayoutTable, now: number): Alert | null {
  const legs = applyLegGrades(bet, new Map(found))?.legs ?? bet.legs ?? [];
  const waiting = legs.some((l, i) => l.result === "open" && found.get(legGradeId(bet.id, i))?.retry !== false);
  if (waiting && now - lastStart(bet) < WAIT_MS) return null;
  if (legs.every((l) => l.result === "open")) return null;
  const score = slipScore(legs.map((l) => l.result), bet, payouts);
  const pays =
    score.pays == null ? null : score.pays === 0 ? "pays nothing" : score.open ? `pays ${times(score.pays)} if the rest hit` : score.pays === 1 ? "you get your money back" : `pays ${times(score.pays)}`;
  const entry = bet.entryKey ? findEntry(payouts, bet.entryKey) : undefined;
  return {
    kind: "result",
    key: keyOf(bet),
    title: `${scoreTitle(score)}${pays ? `: ${pays}` : ""}`,
    message: [...legs.map(legLine), `${entry ? `Your ${entryAt(bet.venue, entry)}` : "Your entry"} on ${venueName(bet.venue) ?? "PrizePicks"}.`].join("\n"),
    url: null,
    who: [],
  };
}
