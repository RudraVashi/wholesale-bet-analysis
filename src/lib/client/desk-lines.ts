"use client";

import { useCallback, useMemo, useState } from "react";
import { usePickCandidates } from "@/lib/client/candidates";
import { newestSheetPrices, useCheatSheet, useSettings, useStatus } from "@/lib/client/desk";
import { useNow } from "@/lib/client/use-now";
import { newestExtraRead } from "@/lib/extra-books";
import { barsFrom } from "@/lib/plain";

/**
 * Every line the desk can judge, from all sports, with the bars it's judged against: what the
 * Simple pages and the slip start from. Reading it, and reading it again, spends nothing.
 */
export function useDeskLines() {
  const { settings } = useSettings();
  const { status, payouts, loading: statusLoading } = useStatus();
  const cheat = useCheatSheet();
  const now = useNow(30_000);
  const cachedLeagues = useMemo(() => status?.cachedLeagues.map((c) => c.league) ?? null, [status]);
  const lines = usePickCandidates({
    cheat: cheat.data,
    settings,
    payouts,
    cachedLeagues,
    // Saved boards pick up the extra books' new prices when they're read again.
    boardVersion: newestExtraRead(cheat.data?.books),
    now,
  });
  const { recheck } = lines.availability;
  const { reload } = cheat;

  const [checking, setChecking] = useState(false);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);
  const checkAgain = useCallback(async () => {
    setChecking(true);
    try {
      await Promise.all([reload(true), recheck()]);
      setCheckedAt(new Date().toISOString());
    } finally {
      setChecking(false);
    }
  }, [reload, recheck]);

  return {
    settings,
    payouts,
    cheat,
    lines,
    candidates: lines.candidates,
    bars: useMemo(() => barsFrom(payouts, settings.minEdge, settings.minEv), [payouts, settings.minEdge, settings.minEv]),
    now,
    /** Saved boards, the cheat sheet and the injury report have all answered (or failed): until then nothing is called missing. */
    ready: now > 0 && (lines.boardsReady || (!statusLoading && !status)) && (cheat.data != null || !cheat.loading) && !lines.availability.loading,
    /** Newest prices behind the lines: the sportsbooks', or the free list's when it's newer. */
    pricesAsOf: [newestSheetPrices(cheat.data), newestExtraRead(cheat.data?.books)].filter((t) => t != null).sort().pop() ?? null,
    /** The server is still reading more sportsbooks; the page updates by itself. */
    readingBooks: cheat.data?.books?.refreshing === true,
    checking,
    checkedAt,
    checkAgain,
  };
}
