"use client";

import { useEffect, useMemo, useState } from "react";
import { fetchPlayerLogs, type LogsResult } from "@/lib/client/player-logs";
import { legCorrelations, linkedLegs, type CorrLeg, type LegPair } from "@/lib/correlation";
import { correlatedHitDistribution } from "@/lib/mvn";
import { normName } from "@/lib/pick";

const logKey = (l: CorrLeg) => `${l.league}|${normName(l.player)}`;
const legsKeyOf = (legs: CorrLeg[]) => legs.map((l) => [l.league, l.player, l.team, l.opponent, l.startsAt, l.stat, l.side].join("|")).join("~");

export interface LegCorrelations {
  /** Correlation of every two legs hitting (identity when nothing is linked). */
  R: number[][];
  /** Legs that share a game or a player, with how they move together. */
  pairs: LegPair[];
  /** Box scores still loading for a linked leg (the pooled values apply meanwhile). */
  loading: boolean;
  /** Some linked pair has a correlation, so entry math should use it. */
  active: boolean;
}

/**
 * How a set of legs move together. Box scores are fetched (free: ESPN, cached
 * on the server) only for legs that share a game or a player with another leg.
 */
export function useLegCorrelations(legs: CorrLeg[]): LegCorrelations {
  const key = legsKeyOf(legs);
  // Stable for one set of legs, so effects and memos don't run on every render.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stable = useMemo(() => legs, [key]);
  const linked = useMemo(() => linkedLegs(stable), [stable]);
  const [logs, setLogs] = useState<ReadonlyMap<string, LogsResult>>(new Map());

  useEffect(() => {
    let cancelled = false;
    const want = new Map<string, CorrLeg>();
    for (const i of linked) want.set(logKey(stable[i]!), stable[i]!);
    for (const [k, l] of want) {
      void fetchPlayerLogs(l.league, l.player, l.team).then((r) => {
        if (!cancelled) setLogs((prev) => (prev.get(k) === r ? prev : new Map(prev).set(k, r)));
      });
    }
    return () => {
      cancelled = true;
    };
  }, [linked, stable]);

  return useMemo(() => {
    const logsOf = (i: number) => {
      const r = logs.get(logKey(stable[i]!));
      return r && !("error" in r) ? r.logs : null;
    };
    const { R, pairs } = legCorrelations(stable, logsOf);
    return {
      R,
      pairs,
      loading: linked.some((i) => !logs.has(logKey(stable[i]!))),
      active: pairs.some((p) => p.rho !== 0),
    };
  }, [stable, linked, logs]);
}

/** P(exactly k legs hit) with the legs' links, or undefined when nothing links them (independent math applies). */
export function useCorrelatedHits(probs: number[], corr: LegCorrelations): number[] | undefined {
  const probsKey = probs.map((p) => p.toFixed(6)).join(",");
  return useMemo(
    () => (corr.active && probs.length === corr.R.length ? correlatedHitDistribution(probs, corr.R) : undefined),
    // probs by value: a new array with the same numbers needs no new math.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [probsKey, corr],
  );
}
