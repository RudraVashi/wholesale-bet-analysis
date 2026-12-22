"use client";

import { useCallback, useMemo, useState } from "react";
import { leftOutNote } from "@/lib/availability";
import { candidateSlipLeg } from "@/lib/client/candidates";
import { useCorrelatedHits, useLegCorrelations } from "@/lib/client/correlations";
import { newId, useLedger, useSlip, type SlipLeg } from "@/lib/client/desk";
import { useDeskLines } from "@/lib/client/desk-lines";
import { useLegGrades } from "@/lib/client/grade";
import { useLimitCheck } from "@/lib/client/limits";
import { bentNote, buildEntry, tookAdjusted, type BuildReport } from "@/lib/entry-builder";
import { entryExpectedReturn, isSaved, ridingOn, type LegResult, type PropRef } from "@/lib/ledger";
import { countedOf, gameKey, usableCandidates, type PickCandidate } from "@/lib/pick";
import { GAME_CAP, sizeStake } from "@/lib/pricing/ev";
import { entryKey, entryLabel, evaluateEntry, findEntry, rankEntries, type EntryEval } from "@/lib/pricing/pickem";
import { checkLeg, checkSlip, hasStarted, lineIndex, lineNow, pickNow, stageOf, swapsFor, toReplace, type CheckLeg, type Swap } from "@/lib/slip-check";
import type { PayoutEntry } from "@/lib/types";

const refOf = (l: SlipLeg): PropRef => ({
  league: l.league,
  player: l.player,
  team: l.team,
  opponent: l.opponent,
  stat: l.stat,
  line: l.line,
  side: l.side,
  startsAt: l.startsAt,
});

const legLabel = (l: SlipLeg) => `${l.player} ${l.stat} ${l.side === "over" ? "More" : "Less"} ${l.line}`;
const shortLabel = (legs: SlipLeg[]) => legs.map((l) => `${l.player.split(" ").slice(-1)[0]} ${l.side === "over" ? "o" : "u"}${l.line}`).join(", ");

/**
 * Everything the slip page knows and does, for both views of it: each pick's line and chance now, the
 * entry types priced on them, what to check before playing, the builder, and logging to the ledger.
 */
export function useSlipDesk() {
  const { settings, payouts, cheat, lines, now, ready, checking, checkedAt, checkAgain } = useDeskLines();
  const slip = useSlip();
  const ledger = useLedger();
  const okToLog = useLimitCheck();
  const [oneGamePerLeg, setOneGamePerLeg] = useState(true);
  const [standardFirst, setStandardFirst] = useState(true);
  const [chosenEntry, setChosenEntry] = useState("");
  // The last change to the slip, for as long as it can be undone.
  const [change, setChange] = useState<{ text: string; undo: () => void } | null>(null);
  const forget = useCallback(() => setChange(null), []);
  // What the app shows for every pick hitting. It belongs to the picks it was read for.
  const [shownFor, setShownFor] = useState({ picks: "", raw: "" });

  const { find: findPlayer } = lines.availability;
  const index = useMemo(() => lineIndex(lines.candidates), [lines.candidates]);

  // Once games start, each leg is graded from its box score (free).
  const gradeReqs = useMemo(() => slip.legs.map((l) => ({ id: l.id, ...refOf(l) })), [slip.legs]);
  const graded = useLegGrades(gradeReqs, now);
  const isStarted = (l: SlipLeg) => now > 0 && hasStarted(l, now);
  const anyStarted = slip.legs.some(isStarted);
  const allStarted = slip.legs.length > 0 && slip.legs.every(isStarted);
  const logged = isSaved(ledger.bets, slip.legs.map(refOf));

  const legs = slip.legs.map((leg) => {
    const line = lineNow(leg, index, lines.rows.get(leg.rowId));
    return {
      leg,
      line,
      /** The desk's own line for it, when it's priced at this number. */
      pick: pickNow(leg, index),
      fair: line.price?.fair ?? leg.fairAtAdd,
      // The chance the entry is priced with: the market's less price noise (a leg with no price now keeps its chance at add).
      counted: line.price?.counted ?? leg.fairAtAdd,
    };
  });
  const probs = legs.map((l) => l.counted);
  // Legs that share a game (or a player) move together: price the entry with that.
  const corr = useLegCorrelations(slip.legs);
  const hits = useCorrelatedHits(probs, corr);
  const ranked = probs.length >= 2 ? rankEntries(probs, payouts, hits) : [];
  const best = ranked[0] ?? null;
  const adjustedLegs = legs.filter((l) => l.line.price?.adjusted === true).length;
  const selected = ranked.find((r) => entryKey(r.entry) === chosenEntry) ?? best;
  // Entries on the same games win and lose together, so what's already on them counts toward one limit.
  const gameOf = (p: Pick<PropRef, "team" | "opponent" | "startsAt" | "player">) => gameKey(p.team, p.opponent, p.startsAt, p.player);
  const riding = logged ? 0 : ridingOn(ledger.bets, new Set(slip.legs.map(gameOf)), payouts, gameOf);
  const room = Math.max(0, GAME_CAP * settings.maxEntryPct * settings.bankroll - riding);
  const stakeFor = (e: EntryEval) => Math.min(room, sizeStake(e.kelly, settings.bankroll, settings.kellyMultiplier, settings.maxEntryPct));

  // PrizePicks doesn't publish what odds-adjusted picks pay, so the payout is read off the app: the Power play at that number.
  const picksKey = slip.legs.map((l) => `${l.id}@${l.line}`).join("|");
  const shownRaw = shownFor.picks === picksKey ? shownFor.raw : "";
  const typed = Number(shownRaw.trim().replace(/[x×]$/i, ""));
  const shown = shownRaw.trim() !== "" && Number.isFinite(typed) && typed > 0 ? typed : null;
  const power = ranked.find((r) => r.entry.entryType === "power")?.entry ?? null;
  const atShown =
    shown != null && power ? evaluateEntry(probs, { ...power, payouts: [{ hits: power.picks, multiplier: shown }] }, hits) : null;

  // Before the entry goes in: who may sit, which numbers moved and which chances dropped, and what to swap in.
  const stage = stageOf(slip.legs, logged, now);
  const check = checkSlip(
    legs.map((l) => checkLeg(l.leg, l.line, findPlayer(l.leg), { now, stage })),
    { stage, entry: selected ? entryKey(selected.entry) : null },
  );
  const lineOf = new Map(legs.map((l) => [l.leg.id, l.line]));
  const swaps: Map<string, Swap> =
    ready && stage !== "logged" && check.flagged.length
      ? swapsFor(slip.legs, toReplace(check.flagged, lineOf), usableCandidates(lines.candidates, { now, threshold: 0.5, pairMultiplier: 3 }), {
          oneGamePerLeg,
          standardFirst,
        })
      : new Map();
  // PrizePicks' numbers are only as fresh as the one seen longest ago.
  const linesAsOf =
    legs
      .filter((l) => !isStarted(l.leg))
      .map((l) => l.line.price?.seen ?? l.line.moved?.seen ?? null)
      .filter((t): t is string => t != null)
      .sort()[0] ?? null;

  /** Says what just changed, with a way back to the slip as it was. */
  function changed(text: string) {
    const before = slip.legs;
    setChange({ text, undo: () => slip.fill(before) });
  }

  function putIn(out: CheckLeg, c: PickCandidate) {
    const leg = candidateSlipLeg(c);
    slip.replace(out.id, leg);
    const same = out.player === leg.player;
    changed(
      `${same ? `${out.player} is now` : `Swapped ${out.player} for ${leg.player},`} ${leg.side === "over" ? "More" : "Less"} ${leg.line} ${leg.stat}.`,
    );
  }

  function takeOut(out: CheckLeg) {
    slip.remove(out.id);
    changed(`Removed ${out.player}.`);
  }

  function clearAll() {
    slip.clear();
    changed(`Cleared ${slip.legs.length} pick${slip.legs.length === 1 ? "" : "s"}.`);
  }

  const clearFinished = () => {
    for (const l of slip.legs) if (graded.grades[l.id]) slip.remove(l.id);
  };

  const leagues = useMemo(() => [...new Set(lines.candidates.map((c) => c.league))].sort(), [lines.candidates]);

  /**
   * The best N picks the desk can price (same rules as the Board's best entry): most likely
   * first, one per player. Lines at the standard payout and from different games come first;
   * when those run out it still fills all N, and says what it took instead.
   */
  function build(asked: number, league: string | null): BuildReport {
    const [type] = settings.entryKey.split("-");
    const entry = findEntry(payouts, `${type}-${asked}`) ?? payouts.entries.find((e) => e.picks === asked);
    if (!entry) return { kind: "no_entry", asked };
    const opts = { minEdge: settings.minEdge, oneGamePerLeg, standardFirst };
    const pickFrom = (anyHealth: boolean) => {
      const usable = usableCandidates(lines.candidates, { now: Date.now(), threshold: entry.breakEven, pairMultiplier: 3, anyHealth });
      return buildEntry(league ? usable.filter((c) => c.league === league) : usable, entry, opts);
    };
    const built = pickFrom(false);
    if (built.legs.length < 2) return { kind: "nothing", asked, found: built.legs.length, league, noLines: lines.candidates.length === 0 };
    slip.fill(built.legs.map((l) => candidateSlipLeg(l.c)));
    if (slip.legs.length) changed(`Replaced the ${slip.legs.length} pick${slip.legs.length === 1 ? "" : "s"} you had.`);
    setChosenEntry("");
    // Judged by the entry type these picks do best in, the one the slip selects.
    const chances = built.legs.map((l) => countedOf(l.c));
    const fits = rankEntries(chances, payouts)[0]?.entry ?? entry;
    return {
      kind: "built",
      asked,
      league,
      legs: built.legs,
      leftOut: leftOutNote(pickFrom(true).legs.map((l) => l.c)),
      bent: bentNote(built.legs, opts),
      fits,
      clearing: chances.filter((p) => p >= fits.breakEven).length,
      adjusted: tookAdjusted(built),
    };
  }

  /** Logs the slip as played. `asShown`: a Power play at the payout typed in from the app. False when a limit stopped it. */
  function logEntry(e: EntryEval, stake: number, asShown = false): boolean {
    if (!(stake > 0) || !okToLog()) return false;
    ledger.add({
      id: newId("entry"),
      placedAt: new Date().toISOString(),
      kind: "pickem",
      venue: "prizepicks",
      label: `${entryLabel(e.entry)}: ${shortLabel(slip.legs)}`,
      stake,
      entryKey: entryKey(e.entry),
      ...(asShown && shown != null ? { allHitPays: shown } : {}),
      expectedReturn: e.expectedReturn,
      legs: legs.map((l) => ({ label: legLabel(l.leg), fair: l.fair, closingFair: null, result: "open", prop: refOf(l.leg) })),
      result: "open",
      fromSlip: slip.legs.map((l) => l.id),
    });
    return true;
  }

  /** A finished slip, logged with its results. `paid`: what the app paid per $1, when it wasn't the standard payout. */
  function logResult(key: string, amount: number, results: LegResult[], paid: number | null = null): PayoutEntry | null {
    const entry = findEntry(payouts, key);
    if (!entry) return null;
    const placed = slip.legs.map((l) => Date.parse(l.addedAt)).filter(Number.isFinite);
    ledger.add({
      id: newId("entry"),
      placedAt: placed.length ? new Date(Math.max(...placed)).toISOString() : new Date().toISOString(),
      kind: "pickem",
      venue: "prizepicks",
      label: `${entryLabel(entry)}: ${shortLabel(slip.legs)}`,
      stake: amount,
      entryKey: key,
      expectedReturn: entryExpectedReturn(slip.legs.map((l) => l.fairAtAdd), key, payouts) ?? undefined,
      legs: slip.legs.map((l, i) => ({
        label: legLabel(l),
        fair: l.fairAtAdd,
        closingFair: null,
        result: results[i] ?? "open",
        actual: graded.grades[l.id]?.actual ?? null,
        prop: refOf(l),
      })),
      result: "open",
      ...(paid != null ? { payoutOverride: Math.round(amount * paid * 100) / 100 } : {}),
      fromSlip: slip.legs.map((l) => l.id),
    });
    return entry;
  }

  return {
    settings,
    payouts,
    now,
    slip,
    lines,
    /** Enough has loaded for "Build best N" to choose from. */
    canBuild: (lines.boardsReady || cheat.data != null) && !lines.availability.loading,
    /** Every source has answered: until then nothing is called missing, or clear. */
    ready,
    legs,
    probs,
    corr,
    /** P(exactly k hit) when picks move together; undefined when they don't. */
    hits,
    ranked,
    best,
    selected,
    chosenEntry,
    choose: setChosenEntry,
    stakeFor,
    /** Money on open bets that share a game with this slip. */
    riding,
    adjustedLegs,
    shownRaw,
    setShownRaw: (raw: string) => setShownFor({ picks: picksKey, raw }),
    shown,
    /** The Power play at the payout typed in from the app. */
    atShown,
    findPlayer,
    stage,
    isStarted,
    anyStarted,
    allStarted,
    logged,
    graded,
    check,
    lineOf,
    swaps,
    linesAsOf,
    checking,
    checkedAt,
    checkAgain,
    change,
    forget,
    putIn,
    takeOut,
    clearAll,
    clearFinished,
    leagues,
    rules: { oneGamePerLeg, setOneGamePerLeg, standardFirst, setStandardFirst },
    build,
    logEntry,
    logResult,
  };
}

export type SlipDesk = ReturnType<typeof useSlipDesk>;
