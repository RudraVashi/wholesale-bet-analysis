"use client";

import { Link2 } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import type { LegCorrelations } from "@/lib/client/correlations";
import { describeRho, type CorrLeg, type LegPair, type Relation } from "@/lib/correlation";
import { pct } from "@/lib/format";
import { bothHit } from "@/lib/mvn";
import { countedOf } from "@/lib/pick";
import { cn } from "@/lib/utils";

export const RELATION_LABEL: Record<Relation, string> = { same: "Same player", teammates: "Teammates", opponents: "Opponents" };

/** A leg the links card can describe. */
export interface LinkLeg extends CorrLeg {
  line: number;
  /** Chance this pick hits, by the market. */
  fair: number;
  /** The chance it's judged by (the market's less price noise); the market's when missing. */
  counted?: number;
}

export const pickLabel = (l: { player: string; side: string; line: number; stat: string }) =>
  `${l.player} ${l.side === "over" ? "More" : "Less"} ${l.line} ${l.stat}`;

const signed = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x).toFixed(2)}`;

/** Where a pair's number comes from, in a sentence. */
export function pairSource(p: LegPair, league: string): string {
  if (!p.est) return p.missing ?? "Not estimated";
  const { shared, prior, weight } = p.est;
  const pooled = `the ${league}-wide link for these two stats`;
  if (!shared) return `From ${pooled} (too few ${p.relation === "same" ? "games" : "shared games"} of their own yet)`;
  const own = p.relation === "same" ? `${shared.n} of the player's games` : `${shared.n} games they've played together`;
  if (prior == null) return `From ${own}`;
  return `${Math.round(weight * 100)}% from ${own}, the rest from ${pooled}`;
}

/** One linked pair: who, how they move, and what it does to both hitting. */
export function PairRow({ a, b, pair }: { a: LinkLeg; b: LinkLeg; pair: LegPair }) {
  const linked = bothHit(countedOf(a), countedOf(b), pair.rho);
  const indep = countedOf(a) * countedOf(b);
  return (
    <li className="space-y-0.5 border-t border-[var(--border)] pt-2 first:border-t-0 first:pt-0">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-[var(--fg)]">{pickLabel(a)}</span>
        <span className="text-[var(--fg-dim)]">+</span>
        <span className="text-[var(--fg)]">{pickLabel(b)}</span>
        <Badge tone="outline">{RELATION_LABEL[pair.relation]}</Badge>
      </div>
      {pair.est ? (
        <div>
          <span className={cn(pair.rho > 0.05 ? "text-[var(--pos)]" : pair.rho < -0.05 ? "text-[var(--neg)]" : "")}>{describeRho(pair.rho)}</span>{" "}
          <span className="num text-[var(--fg-dim)]">({signed(pair.rho)})</span> · both hit <span className="num text-[var(--fg)]">{pct(linked)}</span>, vs{" "}
          <span className="num">{pct(indep)}</span> if unrelated
        </div>
      ) : (
        <div>Treated as unrelated: {pair.missing?.toLowerCase()}.</div>
      )}
      <div className="text-[11.5px] text-[var(--fg-dim)]">{pairSource(pair, a.league)}</div>
    </li>
  );
}

/**
 * Every pair of legs that share a game (or a player), and what the links do
 * to the chance that all of them hit.
 */
export function SameGameLinks({
  legs,
  corr,
  allHit,
  className,
}: {
  legs: LinkLeg[];
  corr: LegCorrelations;
  /** Chance every leg hits with the links, when they change anything. */
  allHit?: number;
  className?: string;
}) {
  if (!corr.pairs.length) return null;
  const indep = legs.reduce((s, l) => s * countedOf(l), 1);
  return (
    <div className={cn("rounded-lg border border-[var(--border)] bg-[var(--panel)]", className)}>
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] px-4 py-2.5 text-[13px] font-medium">
        <Link2 size={14} className="text-[var(--accent)]" aria-hidden />
        Same-game links
        <span className="text-[11.5px] font-normal text-[var(--fg-dim)]">
          {corr.pairs.length} pair{corr.pairs.length === 1 ? "" : "s"}
          {corr.loading ? " · loading box scores…" : ""}
        </span>
      </div>
      <div className="space-y-2.5 px-4 py-3 text-[12.5px] text-[var(--fg-muted)]">
        {allHit != null ? (
          <p>
            All {legs.length} hit: <span className="num font-medium text-[var(--fg)]">{pct(allHit)}</span> with these links, vs{" "}
            <span className="num">{pct(indep)}</span> if the picks were unrelated. The EV, stake and payout check use the linked figure.
          </p>
        ) : null}
        <ul className="space-y-2">
          {corr.pairs.map((p) => (
            <PairRow key={`${p.a}-${p.b}`} a={legs[p.a]!} b={legs[p.b]!} pair={p} />
          ))}
        </ul>
        <p className="text-[11.5px] text-[var(--fg-dim)]">
          Measured from ESPN box scores and checked against last season&apos;s results (
          <Link className="link" href="/guide#same-game">
            how
          </Link>
          ). PrizePicks can pay less than its standard table on some same-game combinations, so compare with the payout the app shows.
        </p>
      </div>
    </div>
  );
}
