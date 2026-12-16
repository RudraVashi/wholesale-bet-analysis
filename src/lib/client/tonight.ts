"use client";

import { useMemo } from "react";
import type { useDeskLines } from "@/lib/client/desk-lines";
import { tonightCall } from "@/lib/plain";
import type { PayoutEntry } from "@/lib/types";

/**
 * Tonight's answer, and the entry each of its picks is in, by the pick's key. Every page that judges
 * picks asks here, so none calls a pick a skip that another says to play.
 */
export function useTonight({ candidates, now, payouts, settings: { minEdge, minEv } }: ReturnType<typeof useDeskLines>) {
  const call = useMemo(() => tonightCall(candidates, { now, payouts, minEdge, minEv }), [candidates, now, payouts, minEdge, minEv]);
  const inEntry = useMemo(() => new Map<string, PayoutEntry>(call.entry?.legs.map((l) => [l.c.key, call.entry!.entry])), [call]);
  return { call, inEntry };
}
