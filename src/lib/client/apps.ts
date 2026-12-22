"use client";

import { useMemo } from "react";
import { appsNow, type AppNow } from "@/lib/apps";
import { useYours } from "@/lib/client/candidates";
import type { useDeskLines } from "@/lib/client/desk-lines";
import { against } from "@/lib/shown";

/** What the other apps you use have worth playing right now, without the other side of anything you're on. */
export function useApps({ cheat, settings, lines, now }: Pick<ReturnType<typeof useDeskLines>, "cheat" | "settings" | "lines" | "now">): AppNow[] {
  const { find } = lines.availability;
  const seen = cheat.data?.apps;
  const yours = useYours();
  const { apps: chosen, minEv } = settings;
  return useMemo(() => appsNow(seen && { ...seen, picks: seen.picks.filter((p) => !against(p, yours)) }, { chosen, minEv, know: find, now }), [seen, yours, chosen, minEv, find, now]);
}
