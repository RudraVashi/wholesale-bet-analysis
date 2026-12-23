"use client";

import { useCallback, useMemo } from "react";
import { newId, useLedger } from "@/lib/client/desk";
import type { useDeskLines } from "@/lib/client/desk-lines";
import { useLimitCheck } from "@/lib/client/limits";
import { useTonight } from "@/lib/client/tonight";
import { foundDiscounts } from "@/lib/discount";
import { savedBet } from "@/lib/ledger";
import { judgeAll } from "@/lib/plain";
import { betOf, prizePlays, stakeOn, usualStake, type Play } from "@/lib/plays";

type Desk = ReturnType<typeof useDeskLines>;

/** What there is to play at PrizePicks now, the best first, and every line it was chosen from. */
export function usePrizePlays(desk: Desk) {
  const { call, inEntry } = useTonight(desk);
  const { candidates, bars, payouts, now } = desk;
  const { minEv } = desk.settings;
  const seen = desk.cheat.data?.discounts;
  const judged = useMemo(() => judgeAll(candidates, bars, now), [candidates, bars, now]);
  const plays = useMemo(() => {
    const from = { bars, payouts, minEv, now };
    return prizePlays({ call, found: seen?.list.length && now ? foundDiscounts(seen.list, judged, from) : [], ...from });
  }, [call, seen, judged, bars, payouts, minEv, now]);
  return { call, inEntry, judged, plays };
}

/** A play in your results: whether it's there, what "I played it" would save, and saving it. */
export function usePlayed(play: Play, { payouts, settings }: Pick<Desk, "payouts" | "settings">) {
  const { bets, add } = useLedger();
  const okToLog = useLimitCheck();
  const { stake, riding } = useMemo(() => stakeOn(play, { bets, payouts, settings }), [play, bets, payouts, settings]);
  const save = useCallback(
    (amount: number) => {
      if (amount > 0 && okToLog()) add(betOf(play, amount, { id: newId("entry"), at: new Date().toISOString() }));
    },
    [play, okToLog, add],
  );
  return { saved: useMemo(() => savedBet(bets, play.legs), [bets, play.legs]), amount: usualStake(bets, stake), stake, riding, save };
}
