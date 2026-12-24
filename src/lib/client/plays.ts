"use client";

import { useCallback, useMemo } from "react";
import { newId, useLedger } from "@/lib/client/desk";
import type { useDeskLines } from "@/lib/client/desk-lines";
import { useLimitCheck } from "@/lib/client/limits";
import { useTonight } from "@/lib/client/tonight";
import { foundDiscounts } from "@/lib/discount";
import { savedBet } from "@/lib/ledger";
import { judgeAll, type Call } from "@/lib/plain";
import { betOf, prizePlays, stakeOn, usualStake, type KeptPlay } from "@/lib/plays";
import type { SeenDiscount } from "@/lib/types";

type Desk = ReturnType<typeof useDeskLines>;

const NONE: SeenDiscount[] = [];

/** What there is to play at PrizePicks now, the best first, and every line it was chosen from. */
export function usePrizePlays(desk: Desk) {
  const { call, whole, inEntry, played } = useTonight(desk);
  const { bets } = useLedger();
  const { candidates, bars, payouts, now } = desk;
  const { minEv } = desk.settings;
  const seen = desk.cheat.data?.discounts?.list ?? NONE;
  const judged = useMemo(() => judgeAll(candidates, bars, now), [candidates, bars, now]);
  const plays = useMemo(() => {
    const from = { bars, payouts, minEv, now };
    const of = (answer: Call, lowered: SeenDiscount[], lines: typeof judged) => prizePlays({ call: answer, found: lowered.length && now ? foundDiscounts(lowered, lines, from) : [], ...from });
    const all = of(whole, seen, judged);
    const [open, lines] = [seen.filter((d) => !played(d)), judged.filter((j) => !played(j.c))];
    if (open.length === seen.length && lines.length === judged.length) return all;
    // One you're in on stays in sight for as long as it's among the best, and the rest are without its players.
    return [...all.filter((p) => savedBet(bets, p.legs)), ...of(call, open, lines)];
  }, [call, whole, seen, judged, played, bets, bars, payouts, minEv, now]);
  /** The best one you're not in on yet. */
  const next = useMemo(() => plays.find((p) => !savedBet(bets, p.legs)) ?? null, [plays, bets]);
  return { call, inEntry, judged, plays, next };
}

/** A play in your results: whether it's there, what "I played it" would save, and saving it. */
export function usePlayed(play: KeptPlay, { payouts, settings }: Pick<Desk, "payouts" | "settings">) {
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
