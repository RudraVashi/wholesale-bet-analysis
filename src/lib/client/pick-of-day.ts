"use client";

import { useEffect, useMemo } from "react";
import type { AvailabilityState } from "@/lib/client/availability";
import { usePickHistory } from "@/lib/client/desk";
import { useAutoGrade } from "@/lib/client/grade";
import {
  activeRecord,
  alreadyLocked,
  choosePick,
  kindOf,
  lockWait,
  marketMove,
  recordFrom,
  trackRecord,
  type PickCandidate,
} from "@/lib/pick";
import { findEntry } from "@/lib/pricing/pickem";
import type { CheatSheetPayload, PayoutTable } from "@/lib/types";

const STANDARD_PAIR_BE = 0.57735;
const STANDARD_PAIR_PAYOUT = 3;

/**
 * The day's pick and its record: chooses it, saves the first one of each game day, grades the
 * finished ones and notes their closing prices. Whichever home page is open runs it (the Board's
 * Pick of the Day card or the Simple view's Tonight page), so the record fills in either way.
 */
export function usePickOfDay({
  cheat,
  cheatLoading,
  payouts,
  candidates,
  boardsReady,
  availability,
  now,
}: {
  cheat: CheatSheetPayload | null;
  cheatLoading: boolean;
  payouts: PayoutTable;
  /** Every priced line from saved boards and the free cheat sheet. */
  candidates: PickCandidate[];
  /** Saved boards have been read (a lean waits for every source). */
  boardsReady: boolean;
  /** Who may not play, from the injury report. */
  availability: AvailabilityState;
  now: number;
}) {
  const history = usePickHistory();
  const { records, hydrated, lock, autoGrade, noteClose } = history;

  const pair = findEntry(payouts, "power-2");
  const threshold = pair?.breakEven ?? STANDARD_PAIR_BE;
  const pairPayout = pair?.payouts.find((p) => p.hits === 2)?.multiplier ?? STANDARD_PAIR_PAYOUT;
  const opts = useMemo(() => ({ now, threshold, pairMultiplier: pairPayout }), [now, threshold, pairPayout]);
  const outcome = useMemo(() => choosePick(candidates, opts), [candidates, opts]);

  // The day's first pick (or, when none qualifies, its first lean) is locked so the
  // track record can't be rewritten later.
  const pending = useMemo(() => {
    if (!now) return null;
    const rec = recordFrom(outcome, threshold, new Date(now).toISOString());
    return rec && !alreadyLocked(records, rec) ? rec : null;
  }, [outcome, threshold, now, records]);

  // Results fill in from ESPN box scores once each game is over.
  const grading = useAutoGrade(records, hydrated, now, autoGrade);
  const waiting = pending
    ? lockWait(pending, {
        loaded: Boolean(cheat) && !cheatLoading && boardsReady,
        booksOn: cheat?.books?.sources.some((s) => s.configured) ?? false,
        booksReading: cheat?.books?.refreshing === true,
        injuriesReading: availability.loading,
      })
    : null;
  useEffect(() => {
    if (hydrated && pending && !waiting) lock(pending);
  }, [hydrated, lock, pending, waiting]);

  // The newest pre-game price of every open record is kept as its "close", to see whether the market moved toward it.
  // Like with like: a pick the books priced is followed by the books, never by the cheat sheet.
  const byKey = useMemo(() => new Map(candidates.map((c) => [c.key, c])), [candidates]);
  useEffect(() => {
    if (!hydrated || !now) return;
    const updates = records.flatMap((r) => {
      const c = r.result === "open" ? byKey.get(r.key) : undefined;
      return c && c.basis === r.basis ? [{ id: r.id, fair: c.fair, pricesAsOf: c.pricesAsOf }] : [];
    });
    if (updates.length) noteClose(updates, now);
  }, [hydrated, records, byKey, now, noteClose]);

  const shown = now ? activeRecord(pending ? [pending, ...records] : records, now) : null;
  return {
    history,
    outcome,
    threshold,
    pairPayout,
    opts,
    /** What the pick still waits for before it's saved. */
    waiting,
    /** The pick or lean to show, saved or about to be. */
    shown,
    /** The same, once it's saved. */
    active: shown && shown !== pending ? shown : null,
    byKey,
    grading,
    /** Days with a pick that cleared the bar, and days with only a closest one. */
    record: trackRecord(records.filter((r) => kindOf(r) === "pick")),
    leanRecord: trackRecord(records.filter((r) => kindOf(r) === "lean")),
    moved: marketMove(records, now),
  };
}
