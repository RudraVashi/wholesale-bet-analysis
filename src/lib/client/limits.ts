"use client";

import { useCallback, useMemo } from "react";
import { useLedger, useSettings, useStatus } from "@/lib/client/desk";
import { useNow } from "@/lib/client/use-now";
import { startTime } from "@/lib/format";
import { limitStatus, limitWarning, type LimitStatus } from "@/lib/limits";

/** Where the user stands against the limits they set. Null until mounted. */
export function useLimits(): LimitStatus | null {
  const { bets } = useLedger();
  const { settings } = useSettings();
  const { payouts } = useStatus();
  const now = useNow(60_000);
  return useMemo(() => (now ? limitStatus(bets, payouts, settings, now) : null), [bets, payouts, settings, now]);
}

/**
 * Asks before logging another bet when a limit is reached or a break is on.
 * Returns true to go ahead.
 */
export function useLimitCheck(): () => boolean {
  const st = useLimits();
  return useCallback(() => {
    const w = st ? limitWarning(st, startTime) : null;
    return !w || window.confirm(`${w}\n\nLog it anyway?`);
  }, [st]);
}
