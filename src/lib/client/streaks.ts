"use client";

import { useEffect, useState } from "react";
import type { StreakStudy } from "@/lib/streaks";

/** One study per session: the server rebuilds it at most every 6 hours. */
let memo: { at: number; p: Promise<StreakStudy | null> } | null = null;
const FRESH_MS = 60 * 60_000;

export function fetchStreakStudy(): Promise<StreakStudy | null> {
  if (memo && Date.now() - memo.at < FRESH_MS) return memo.p;
  const p = fetch("/api/streaks", { cache: "no-store" })
    .then((res) => (res.ok ? (res.json() as Promise<StreakStudy>) : null))
    .catch(() => null);
  memo = { at: Date.now(), p };
  void p.then((s) => {
    if (!s) memo = null;
  });
  return p;
}

/** The streak study, or null while loading or when it couldn't be built. */
export function useStreakStudy(enabled = true): StreakStudy | null {
  const [study, setStudy] = useState<StreakStudy | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void fetchStreakStudy().then((s) => {
      if (!cancelled) setStudy(s);
    });
    return () => {
      cancelled = true;
    };
  }, [enabled]);
  return study;
}
