"use client";

import { Check, ListChecks } from "lucide-react";
import { useMemo, useState } from "react";
import { BehindBadge } from "@/components/board/behind-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EdgeBar } from "@/components/ui/edge-bar";
import { SameGameLinks } from "@/components/correlation/same-game-links";
import { behindOf } from "@/lib/behind";
import { candidateSlipLeg } from "@/lib/client/candidates";
import { useLegCorrelations } from "@/lib/client/correlations";
import type { SlipLeg } from "@/lib/client/desk";
import { bestEntries, buildEntry, type BuiltEntry } from "@/lib/entry-builder";
import { pct, signedPct, startTime } from "@/lib/format";
import { correlatedHitDistribution } from "@/lib/mvn";
import { countedOf, usableCandidates, type PickCandidate } from "@/lib/pick";
import { entryKey, entryLabel, evaluateEntry, type EntryEval } from "@/lib/pricing/pickem";
import type { PayoutTable } from "@/lib/types";
import { bookLabel } from "@/lib/types";
import { cn } from "@/lib/utils";

const pickWord = (side: string) => (side === "over" ? "More" : "Less");

export function BestEntry({
  candidates,
  now,
  payouts,
  entryKeySetting,
  minEdge,
  boardLeague,
  boardClearing,
  slipIds,
  replaceSlip,
}: {
  candidates: PickCandidate[];
  now: number;
  payouts: PayoutTable;
  entryKeySetting: string;
  minEdge: number;
  boardLeague: string;
  /** Single picks on the open board that clear the break-even (the tile's number). */
  boardClearing: number;
  slipIds: string[];
  replaceSlip: (legs: SlipLeg[]) => void;
}) {
  const [chosen, setChosen] = useState<string | null>(null);
  const [scope, setScope] = useState<string>("all");
  const [oneGame, setOneGame] = useState(true);
  // Odds-adjusted lines pay less than the standard table, so EV at the standard payout overstates them.
  const [stdOnly, setStdOnly] = useState(true);

  const key = chosen ?? entryKeySetting;
  const entry = payouts.entries.find((e) => entryKey(e) === key) ?? payouts.entries[0];
  const usable = useMemo(
    () => (now && entry ? usableCandidates(candidates, { now, threshold: entry.breakEven, pairMultiplier: 3 }) : []),
    [candidates, now, entry],
  );
  const leagues = useMemo(() => [...new Set(usable.map((c) => c.league))].sort(), [usable]);
  const scoped = useMemo(() => (scope === "all" ? usable : usable.filter((c) => c.league === scope)), [usable, scope]);
  const pool = useMemo(() => (stdOnly ? scoped.filter((c) => c.adjusted !== true) : scoped), [scoped, stdOnly]);
  const opts = useMemo(() => ({ minEdge, oneGamePerLeg: oneGame }), [minEdge, oneGame]);
  const built = useMemo(() => (entry ? buildEntry(pool, entry, opts) : null), [pool, entry, opts]);
  const ranked = useMemo(() => bestEntries(pool, payouts, opts), [pool, payouts, opts]);
  // The same entry with odds-adjusted picks allowed, to show what they'd need to pay.
  const withAdj = useMemo(() => (entry && stdOnly && scoped.length > pool.length ? buildEntry(scoped, entry, opts) : null), [entry, stdOnly, scoped, pool, opts]);

  // Picks that share a game move together (only possible with "One pick per game" off).
  const linkLegs = useMemo(() => {
    const m = new Map<string, PickCandidate>();
    for (const b of [built, ...ranked]) for (const l of b?.legs ?? []) m.set(l.c.key, l.c);
    return [...m.values()];
  }, [built, ranked]);
  const corr = useLegCorrelations(linkLegs);
  const priced = useMemo(() => {
    const at = new Map(linkLegs.map((c, i) => [c.key, i]));
    return (b: BuiltEntry<PickCandidate>): { result: EntryEval | null; allHit?: number } => {
      if (!b.result || !corr.active) return { result: b.result };
      const ix = b.legs.map((l) => at.get(l.c.key)!);
      const R = ix.map((i) => ix.map((j) => corr.R[i]![j]!));
      if (!R.some((row, i) => row.some((v, j) => i !== j && v !== 0))) return { result: b.result };
      const probs = b.legs.map((l) => countedOf(l.c));
      const hits = correlatedHitDistribution(probs, R);
      return { result: evaluateEntry(probs, b.entry, hits), allHit: hits[probs.length] };
    };
  }, [linkLegs, corr]);
  const rankedLinked = useMemo(
    () => ranked.map((b) => ({ ...b, result: priced(b).result })).sort((a, b) => (b.result?.ev ?? -Infinity) - (a.result?.ev ?? -Infinity)),
    [ranked, priced],
  );
  // The links among this entry's own picks, numbered by its legs.
  const builtCorr = useMemo(() => {
    if (!built) return null;
    const pos = new Map(built.legs.map((l, i) => [l.c.key, i]));
    const pairs = corr.pairs.flatMap((p) => {
      const a = pos.get(linkLegs[p.a]!.key);
      const b = pos.get(linkLegs[p.b]!.key);
      return a == null || b == null ? [] : [{ ...p, a, b }];
    });
    return { ...corr, pairs };
  }, [built, corr, linkLegs]);
  if (!entry || !built) return null;

  const linked = priced(built);
  const r = linked.result;
  const n = entry.picks;
  const adjusted = built.legs.filter((l) => l.c.adjusted === true).length;
  const unknownPayout = built.legs.filter((l) => l.c.adjusted == null).length;
  const top = entry.payouts.find((p) => p.hits === n)?.multiplier ?? null;
  // PrizePicks shows the payout for your exact picks. If it scales every tier alike, this is the smallest top payout that still breaks even.
  const minTop = r && top ? top / r.expectedReturn : null;
  const best = rankedLinked[0] ?? null;
  const ids = built.legs.map((l) => candidateSlipLeg(l.c).id);
  const loaded = ids.length > 0 && ids.length === slipIds.length && ids.every((id) => slipIds.includes(id));
  const skipped = scoped.length - pool.length;
  const adjR = withAdj?.result ?? null;
  const adjMinTop = adjR && top ? top / adjR.expectedReturn : null;
  const adjUnders = withAdj ? withAdj.legs.filter((l) => l.c.side === "under").length : 0;
  const sameGame = !oneGame && new Set(built.legs.map((l) => l.c.gameKey)).size < built.legs.length;

  return (
    <section aria-labelledby="best-entry-title" className="rounded-lg border border-[var(--border)] bg-[var(--panel)]">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-[var(--border)] px-4 py-2.5">
        <ListChecks size={15} className="text-[var(--accent)]" aria-hidden />
        <h2 id="best-entry-title" className="text-[14px] font-semibold">
          Best {entryLabel(entry)} right now
        </h2>
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Sports">
          {["all", ...leagues].map((l) => (
            <button
              key={l}
              onClick={() => setScope(l)}
              aria-pressed={scope === l}
              className={cn(
                "rounded border px-2 py-0.5 text-[11.5px]",
                scope === l ? "border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--fg)]" : "border-[var(--border)] text-[var(--fg-muted)]",
              )}
            >
              {l === "all" ? "All sports" : l}
            </button>
          ))}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1">
          <label className="flex items-center gap-1.5 text-[12px] text-[var(--fg-muted)]" title="Leave out lines PrizePicks marks odds-adjusted: they pay less than the standard table this math uses">
            <input type="checkbox" checked={stdOnly} onChange={(e) => setStdOnly(e.target.checked)} />
            Standard payout only
          </label>
          <label className="flex items-center gap-1.5 text-[12px] text-[var(--fg-muted)]">
            <input type="checkbox" checked={oneGame} onChange={(e) => setOneGame(e.target.checked)} />
            One pick per game
          </label>
        </div>
      </div>

      <div className="grid gap-5 px-4 py-4 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-2">
          <p className="text-[12.5px] leading-relaxed text-[var(--fg-muted)]">
            The tile above counts <span className="text-[var(--fg)]">single picks</span> on your {boardLeague} board that beat the{" "}
            <span className="num text-[var(--fg)]">{pct(entry.breakEven, 2)}</span> each pick needs (
            <span className="num text-[var(--fg)]">{boardClearing}</span> there). A {entryLabel(entry)} needs {n} picks, so this builds the best {n} from
            every line the desk can price: saved boards plus the free cheat sheet, with two or more books behind each and prices recent enough for its
            start time. Picks are ranked and judged by their counted chance: the market&apos;s, less the noise in its prices. A line only the cheat sheet
            prices keeps about a quarter of its lean, because the sheet&apos;s chances have run high.
            {stdOnly && skipped > 0 ? (
              <>
                {" "}
                <span className="text-[var(--fg)]">{skipped}</span> odds-adjusted line{skipped === 1 ? " is" : "s are"} left out (PrizePicks pays less on them).
              </>
            ) : null}
          </p>
          {built.legs.length === 0 ? (
            <p className="text-[13px] text-[var(--fg-muted)]">No standard lines with two books behind them are starting in the next 36 hours.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="desk-table">
                <thead>
                  <tr>
                    <th>Pick</th>
                    <th className="r">Market chance</th>
                    <th className="r" title="The market's chance less the noise in its prices: fewer books, or books further apart, count for less. Picks are ranked and judged by it.">
                      Counted
                    </th>
                    <th className="r">vs {pct(entry.breakEven, 1)}</th>
                    <th>Books</th>
                    <th>Game</th>
                  </tr>
                </thead>
                <tbody>
                  {built.legs.map(({ c, clears }) => {
                    const diff = countedOf(c) - entry.breakEven;
                    const behind = behindOf({ side: c.side, chance: c.fair, line: c.line, number: c.number, opened: c.opened });
                    return (
                      <tr key={c.key}>
                        <td className="whitespace-nowrap">
                          <span className="text-[var(--fg)]">{c.player}</span>{" "}
                          <span className="num text-[var(--fg-muted)]">
                            {pickWord(c.side)} {c.line} {c.stat}
                          </span>
                          {c.adjusted ? (
                            <Badge tone="muted" className="ml-1" title="PrizePicks marks this line odds-adjusted: it pays differently from the standard table">
                              adj.
                            </Badge>
                          ) : null}
                          {behind ? (
                            <BehindBadge b={behind} line={c.line} lineAsOf={c.lineAsOf} pricesAsOf={c.pricesAsOf} now={now} className="ml-1" />
                          ) : null}
                        </td>
                        <td className="r num">{pct(c.fair)}</td>
                        <td className="r num text-[var(--fg)]">{pct(countedOf(c))}</td>
                        <td className="r">
                          <span className="num inline-flex items-center gap-1">
                            {clears ? <Check size={12} className="text-[var(--good-text)]" aria-label="clears the break-even" /> : null}
                            {(diff >= 0 ? "+" : "−") + Math.abs(diff * 100).toFixed(1)}
                          </span>
                        </td>
                        <td className="whitespace-nowrap text-[var(--fg-dim)]">
                          {c.basis === "sheet" ? "Cheat sheet only" : c.books.map(bookLabel).join(", ")}
                          {c.basis !== "sheet" && c.moved && c.number != null && c.number !== c.line ? (
                            <span title={`None of them hangs ${c.line}, so their ${c.number} price is moved to it`}>
                              {" "}
                              · from <span className="num">{c.number}</span>
                            </span>
                          ) : null}
                        </td>
                        <td className="whitespace-nowrap text-[var(--fg-dim)]">
                          {c.league} · {c.team ?? "?"} vs {c.opponent ?? "?"} · {startTime(c.startsAt)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="space-y-3">
          {r ? (
            <>
              <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
                <div>
                  <div className="text-[11.5px] text-[var(--fg-dim)]">Value per $1{adjusted + unknownPayout > 0 ? " (standard payout)" : ""}</div>
                  <EdgeBar value={r.ev} scale={0.1} text={signedPct(r.ev)} className="justify-start text-[20px]" />
                </div>
                <div>
                  <div className="text-[11.5px] text-[var(--fg-dim)]">Chance you profit</div>
                  <div className="num text-[20px] text-[var(--fg)]">{pct(r.pProfit, 0)}</div>
                </div>
                <div>
                  <div className="text-[11.5px] text-[var(--fg-dim)]">All {n} hit</div>
                  <div className="num text-[20px] text-[var(--fg)]">{pct(r.pAll, 1)}</div>
                </div>
              </div>
              <p className="text-[12.5px] leading-relaxed text-[var(--fg-muted)]">
                <span className="num text-[var(--fg)]">
                  {built.clearing} of {n}
                </span>{" "}
                picks clear the break-even.{" "}
                {r.ev > 0 && adjusted + unknownPayout > 0 ? (
                  <>
                    At the standard payout it would return <span className="num">{signedPct(r.ev)}</span> per $1, but{" "}
                    {adjusted > 0 ? `${adjusted} of these ${adjusted === 1 ? "is" : "are"} odds-adjusted` : "some payouts are unknown"}, so the app
                    may pay less. It&apos;s worth it if PrizePicks shows at least{" "}
                    <span className="num text-[var(--fg)]">{minTop?.toFixed(1)}×</span> for all {n} correct (standard:{" "}
                    <span className="num">{top}×</span>
                    {entry.entryType === "flex" ? ", with the smaller prizes cut by the same share" : ""}).
                  </>
                ) : r.ev > 0 ? (
                  <>
                    At the standard payout this entry is <span className="text-[var(--fg)]">worth playing</span>: it returns{" "}
                    <span className="num">{signedPct(r.ev)}</span> per $1 on average.
                  </>
                ) : (
                  <>
                    The weaker picks drag it down, so it loses about <span className="num text-[var(--fg)]">{(-r.ev * 100).toFixed(1)}%</span> per $1 on
                    average. Skipping it is the winning move right now.
                  </>
                )}
              </p>
              {sameGame && !corr.active && !corr.loading ? (
                <p className="text-[12px] text-[var(--fg-dim)]">
                  Some picks share a game, and the desk can&apos;t measure how they move together, so the numbers above treat them as unrelated.
                </p>
              ) : null}
              {r.ev > 0 ? (
                <p className="text-[12px] text-[var(--fg-dim)]">
                  Even when it&apos;s worth it, it loses {pct(1 - r.pProfit, 0)} of the time. Keep each entry to a small share of your bankroll.
                </p>
              ) : null}
              <Button size="sm" variant={loaded ? "secondary" : "default"} disabled={loaded} onClick={() => replaceSlip(built.legs.map((l) => candidateSlipLeg(l.c)))}>
                {loaded ? <Check size={13} /> : null}
                {loaded ? "These are in your slip" : "Put these in my slip"}
              </Button>
            </>
          ) : (
            <p className="text-[12.5px] text-[var(--fg-muted)]">
              Only {built.legs.length} usable pick{built.legs.length === 1 ? "" : "s"}
              {oneGame ? " from different games" : ""} right now, not enough for a {entryLabel(entry)}.
            </p>
          )}

          {withAdj && adjR && adjR.ev > (r?.ev ?? -Infinity) ? (
            <div className="rounded-md border border-[var(--border)] p-2.5 text-[12px] leading-relaxed text-[var(--fg-muted)]">
              <div className="mb-1 font-medium text-[var(--fg)]">With odds-adjusted picks</div>
              The best {entryLabel(entry)} would be <span className="num text-[var(--fg)]">{signedPct(adjR.ev)}</span> at the standard payout
              {adjUnders > 0 ? ` (${adjUnders} of its ${withAdj.legs.length} picks are Less)` : ""}, but PrizePicks pays less on those lines. It&apos;s only worth it if
              the app shows at least <span className="num text-[var(--fg)]">{adjMinTop?.toFixed(1)}×</span> for all {n} correct (standard: <span className="num">{top}×</span>).{" "}
              <button className="text-[var(--accent)] hover:underline" onClick={() => setStdOnly(false)}>
                Show those picks
              </button>
            </div>
          ) : null}

          {sameGame && builtCorr?.pairs.length ? <SameGameLinks legs={built.legs.map((l) => l.c)} corr={builtCorr} allHit={linked.allHit} /> : null}

          {rankedLinked.length > 0 ? (
            <div>
              <div className="mb-1 text-[11.5px] font-medium uppercase tracking-wide text-[var(--fg-dim)]">Every entry type, best first</div>
              <div className="grid grid-cols-2 gap-1">
                {rankedLinked.map((b) => {
                  const k = entryKey(b.entry);
                  return (
                    <button
                      key={k}
                      onClick={() => setChosen(k)}
                      aria-pressed={k === key}
                      className={cn(
                        "flex items-center justify-between gap-2 rounded border px-2 py-1 text-left text-[12px]",
                        k === key ? "border-[var(--accent)] bg-[var(--accent)]/10" : "border-[var(--border)] hover:bg-[var(--panel-2)]",
                      )}
                    >
                      <span className="text-[var(--fg-muted)]">{entryLabel(b.entry)}</span>
                      <span className="num text-[var(--fg)]">{signedPct(b.result!.ev)}</span>
                    </button>
                  );
                })}
              </div>
              {best && best.result!.ev > (r?.ev ?? -Infinity) ? (
                <p className="mt-1.5 text-[11.5px] text-[var(--fg-dim)]">
                  Best right now: {entryLabel(best.entry)} at <span className="num">{signedPct(best.result!.ev)}</span>. Tap one to see its picks.
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
