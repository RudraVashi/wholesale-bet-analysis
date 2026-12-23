"use client";

import { useCallback } from "react";
import { useStored } from "@/lib/client/store";
import { samePicks } from "@/lib/ledger";
import { keep, type KeptPlay, type Play } from "@/lib/plays";

/** This device only: it's where they were opened. */
const KEY = "desk.opened.v1";
/** More than this many opened and not answered are more than anyone wants to be asked about. */
const MOST = 5;

export interface Opened {
  at: string;
  play: KeptPlay;
}

const NONE: Opened[] = [];
const without = (all: Opened[], { play }: Pick<Opened, "play">) => all.filter((o) => !samePicks(o.play.legs, play.legs));

/**
 * The plays you opened in their app. Prices move while you're in there, so by the time you're back the page can have
 * another one, and "I played it" has to mean the one you opened.
 */
export function useOpened() {
  const [opened, set] = useStored<Opened[]>(KEY, NONE);
  const add = useCallback((o: Opened) => set((had) => [o, ...without(had, o)].slice(0, MOST)), [set]);
  const open = useCallback((play: Play) => add({ at: new Date().toISOString(), play: keep(play) }), [add]);
  const drop = useCallback((o: Opened) => set((had) => without(had, o)), [set]);
  return { opened, open, add, drop };
}
