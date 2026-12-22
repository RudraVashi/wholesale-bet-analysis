"use client";

import { useMemo } from "react";
import { appsNow, type AppNow } from "@/lib/apps";
import type { useDeskLines } from "@/lib/client/desk-lines";

/** What the other apps you use have worth playing right now. */
export function useApps({ cheat, settings, lines, now }: Pick<ReturnType<typeof useDeskLines>, "cheat" | "settings" | "lines" | "now">): AppNow[] {
  const { find } = lines.availability;
  const seen = cheat.data?.apps;
  const { apps: chosen, minEv } = settings;
  return useMemo(() => appsNow(seen, { chosen, minEv, know: find, now }), [seen, chosen, minEv, find, now]);
}
