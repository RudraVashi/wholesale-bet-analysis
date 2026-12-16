"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { availabilityFinder, type Availability, type AvailabilityPayload, type Who } from "@/lib/availability";

/** How often an open page asks again. The server keeps ESPN's report 10 minutes. */
const EVERY_MS = 5 * 60_000;
/** Parts of a page that ask within this of each other share one answer. */
const SHARE_MS = 30_000;
/** Nothing waits longer than this for the first report. */
const WAIT_MS = 8_000;

let shared: { at: number; p: Promise<AvailabilityPayload | null> } | null = null;

function ask(fresh: boolean): Promise<AvailabilityPayload | null> {
  if (!fresh && shared && Date.now() - shared.at < SHARE_MS) return shared.p;
  const p = fetch(fresh ? "/api/injuries?fresh=1" : "/api/injuries", { cache: "no-store", signal: AbortSignal.timeout(30_000) })
    .then((res) => (res.ok ? (res.json() as Promise<AvailabilityPayload>) : null))
    .catch(() => null);
  shared = { at: Date.now(), p };
  return p;
}

export interface AvailabilityState {
  /** What's known about a player in a game. Says "unknown", not "healthy", until a report is in. */
  find: (p: Who) => Availability;
  /** The first report is still on its way. */
  loading: boolean;
  /** A "Check again" is running. */
  checking: boolean;
  /** When the oldest report in use was read; null without one. */
  asOf: string | null;
  /** Reads ESPN's report again, at most every two minutes. Free. */
  recheck: () => Promise<void>;
}

/** Who may not play tonight: ESPN's injury reports and starting goalies, kept current while the page is in view. */
export function useAvailability(): AvailabilityState {
  const [data, setData] = useState<AvailabilityPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);

  const read = useCallback(async (fresh: boolean) => {
    const got = await ask(fresh);
    // A failed read keeps the last report, with its time.
    if (got) setData(got);
    setLoading(false);
  }, []);

  useEffect(() => {
    void read(false);
    const giveUp = setTimeout(() => setLoading(false), WAIT_MS);
    let last = Date.now();
    const again = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < EVERY_MS) return;
      last = Date.now();
      void read(false);
    };
    const t = setInterval(again, 60_000);
    document.addEventListener("visibilitychange", again);
    return () => {
      clearTimeout(giveUp);
      clearInterval(t);
      document.removeEventListener("visibilitychange", again);
    };
  }, [read]);

  const recheck = useCallback(async () => {
    setChecking(true);
    try {
      await read(true);
    } finally {
      setChecking(false);
    }
  }, [read]);

  const find = useMemo(() => availabilityFinder(data?.reports ?? []), [data]);
  const asOf = useMemo(() => (data?.reports ?? []).map((r) => r.at).filter((t): t is string => t != null).sort()[0] ?? null, [data]);
  return { find, loading, checking, asOf, recheck };
}
