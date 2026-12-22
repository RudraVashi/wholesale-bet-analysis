"use client";

import { useMemo } from "react";
import type { useDeskLines } from "@/lib/client/desk-lines";
import { holdBack, tonightCall } from "@/lib/plain";
import { settledBy } from "@/lib/readings";
import type { PayoutEntry } from "@/lib/types";

/**
 * Tonight's answer, and the entry each of its picks is in, by the pick's key. Every page that judges
 * picks asks here, so none calls a pick a skip that another says to play. While the check before games
 * can still check an entry's numbers, one that leans on older ones waits for that.
 */
export function useTonight({ candidates, now, payouts, cheat, settings: { minEdge, minEv } }: ReturnType<typeof useDeskLines>) {
  const evening = cheat.data?.pregame;
  const call = useMemo(() => {
    const opts = { now, payouts, minEdge, minEv };
    const settled = evening?.confirms && settledBy(evening.today?.sure ?? [], now, evening.confirms === "any");
    return holdBack(tonightCall(candidates, settled ? { ...opts, settled } : opts), evening);
  }, [candidates, now, payouts, minEdge, minEv, evening]);
  const inEntry = useMemo(() => new Map<string, PayoutEntry>(call.entry?.legs.map((l) => [l.c.key, call.entry!.entry])), [call]);
  return { call, inEntry };
}
