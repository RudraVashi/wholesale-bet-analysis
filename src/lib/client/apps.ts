"use client";

import { useMemo } from "react";
import { appsNow, type AppNow, type AppPick } from "@/lib/apps";
import { useYours } from "@/lib/client/candidates";
import { useLedger } from "@/lib/client/desk";
import type { useDeskLines } from "@/lib/client/desk-lines";
import { savedBet } from "@/lib/ledger";
import { against, playedBy } from "@/lib/shown";

/** What the other apps you use have worth playing right now, without the other side of anything you're on, or anyone you've played. */
export function useApps({ cheat, settings, lines, now }: Pick<ReturnType<typeof useDeskLines>, "cheat" | "settings" | "lines" | "now">): AppNow[] {
  const { find } = lines.availability;
  const seen = cheat.data?.apps;
  const yours = useYours();
  const { bets } = useLedger();
  const { apps: chosen, minEv } = settings;
  return useMemo(() => {
    const played = playedBy(yours);
    const of = (picks: AppPick[]) => appsNow(seen && { ...seen, picks }, { chosen, minEv, know: find, now });
    const all = (seen?.picks ?? []).filter((p) => !against(p, yours));
    const open = all.filter((p) => !played(p));
    if (open.length === all.length) return of(all);
    const whole = of(all);
    return of(open).map((a, i) => {
      const best = whole[i]!.entry;
      return best && savedBet(bets, best.picks) ? { ...a, yours: best } : a;
    });
  }, [seen, yours, bets, chosen, minEv, find, now]);
}
