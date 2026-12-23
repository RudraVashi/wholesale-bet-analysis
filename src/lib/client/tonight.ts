"use client";

import { useMemo } from "react";
import { useYours } from "@/lib/client/candidates";
import { useLedger } from "@/lib/client/desk";
import type { useDeskLines } from "@/lib/client/desk-lines";
import { savedBet } from "@/lib/ledger";
import type { PickCandidate } from "@/lib/pick";
import { holdBack, tonightCall, type Call } from "@/lib/plain";
import { settledBy } from "@/lib/readings";
import { playedBy } from "@/lib/shown";
import type { PayoutEntry } from "@/lib/types";

/**
 * Tonight's answer, and the entry each of its picks is in, by the pick's key. Every page that judges
 * picks asks here, so none calls a pick a skip that another says to play. While the check before games
 * can still check an entry's numbers, one that leans on older ones waits for that.
 *
 * Anyone you've played is left out of the answer: the next entry shouldn't lean on the same players. `whole` is the
 * answer with them still in it, so the pages can keep showing the one you're in on for as long as it's the best there is.
 */
export function useTonight({ candidates, now, payouts, cheat, settings: { minEdge, minEv } }: ReturnType<typeof useDeskLines>) {
  const evening = cheat.data?.pregame;
  const { bets } = useLedger();
  const yours = useYours();
  const played = useMemo(() => playedBy(yours), [yours]);
  const { call, whole } = useMemo(() => {
    const opts = { now, payouts, minEdge, minEv };
    const settled = evening?.confirms && settledBy(evening.today?.sure ?? [], now, evening.confirms === "any");
    const answer = (from: PickCandidate[]) => holdBack(tonightCall(from, settled ? { ...opts, settled } : opts), evening);
    const open = candidates.filter((c) => !played(c));
    const whole = answer(candidates);
    return { whole, call: open.length === candidates.length ? whole : answer(open) };
  }, [candidates, played, now, payouts, minEdge, minEv, evening]);
  const inEntry = useMemo(() => {
    const picksOf = ({ entry }: Call) => entry?.legs.map((l) => l.c) ?? [];
    const standing = whole !== call && savedBet(bets, picksOf(whole)) ? [whole, call] : [call];
    return new Map<string, PayoutEntry>(standing.flatMap((a) => picksOf(a).map((c) => [c.key, a.entry!.entry] as const)));
  }, [bets, whole, call]);
  return { call, whole, inEntry, played };
}
