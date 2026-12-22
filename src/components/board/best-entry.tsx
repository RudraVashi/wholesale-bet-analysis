"use client";

import { Check } from "lucide-react";
import { useMemo, useState } from "react";
import { BehindBadge } from "@/components/board/behind-badge";
import { Standing } from "@/components/simple/pick-row";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { chip } from "@/components/ui/chip";
import { EdgeBar } from "@/components/ui/edge-bar";
import { Fold } from "@/components/ui/fold";
import { Term } from "@/components/ui/term";
import { SameGameLinks } from "@/components/correlation/same-game-links";
import { leftOutNote } from "@/lib/availability";
import { behindOf } from "@/lib/behind";
import { candidateSlipLeg } from "@/lib/client/candidates";
import { useLegCorrelations } from "@/lib/client/correlations";
import type { SlipLeg } from "@/lib/client/desk";
import { bentNote, bestEntries, buildEntry, byValue, tookAdjusted, type BuiltEntry } from "@/lib/entry-builder";
import { pct, signedPct, startTime, timeOfDay, unbroken } from "@/lib/format";
import { correlatedHitDistribution } from "@/lib/mvn";
import { BOOKS_NEEDED, countedOf, matchup, usableCandidates, type PickCandidate } from "@/lib/pick";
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
  // Odds-adjusted lines pay less than the standard table, so EV at the standard payout overstates them: they only fill spots standard lines can't.
  const [stdFirst, setStdFirst] = useState(true);

  const key = chosen ?? entryKeySetting;
  const entry = payouts.entries.find((e) => entryKey(e) === key) ?? payouts.entries[0];
  const usable = useMemo(
    () => (now && entry ? usableCandidates(candidates, { now, threshold: entry.breakEven, pairMultiplier: 3 }) : []),
    [candidates, now, entry],
  );
  const leagues = useMemo(() => [...new Set(usable.map((c) => c.league))].sort(), [usable]);
  const scoped = useMemo(() => (scope === "all" ? usable : usable.filter((c) => c.league === scope)), [usable, scope]);
  const opts = useMemo(() => ({ minEdge, oneGamePerLeg: oneGame, standardFirst: stdFirst }), [minEdge, oneGame, stdFirst]);
  const built = useMemo(() => (entry ? buildEntry(scoped, entry, opts) : null), [scoped, entry, opts]);
  const ranked = useMemo(() => bestEntries(scoped, payouts, opts), [scoped, payouts, opts]);
  // Who it would have taken but for the injury report.
  const leftOut = useMemo(() => {
    if (!now || !entry) return null;
    const all = usableCandidates(candidates, { now, threshold: entry.breakEven, pairMultiplier: 3, anyHealth: true });
    return leftOutNote(buildEntry(scope === "all" ? all : all.filter((c) => c.league === scope), entry, opts).legs.map((l) => l.c));
  }, [candidates, now, entry, scope, opts]);
  // When standard lines fill the entry: the same entry from the most likely lines whatever they pay, to show what those would need to pay.
  const withAdj = useMemo(
    () => (entry && stdFirst && built && !tookAdjusted(built) && scoped.some((c) => c.adjusted === true) ? buildEntry(scoped, entry, { ...opts, standardFirst: false }) : null),
    [entry, stdFirst, built, scoped, opts],
  );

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
    () => ranked.map((b) => ({ ...b, result: priced(b).result })).sort(byValue),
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
  const over = built.legs.filter((l) => countedOf(l.c) >= entry.breakEven).length;
  const ids = built.legs.map((l) => candidateSlipLeg(l.c).id);
  const loaded = ids.length > 0 && ids.length === slipIds.length && ids.every((id) => slipIds.includes(id));
  const took = tookAdjusted(built);
  const why = bentNote(built.legs, opts);
  const skipped = stdFirst && !took ? scoped.filter((c) => c.adjusted === true).length : 0;
  const adjR = withAdj?.result ?? null;
  const adjMinTop = adjR && top ? top / adjR.expectedReturn : null;
  const adjUnders = withAdj ? withAdj.legs.filter((l) => l.c.side === "under").length : 0;
  const sameGame = new Set(built.legs.map((l) => l.c.gameKey)).size < built.legs.length;
  // Entries filled from standard lines come first, so the top one is the best whose payout is known.
  const better = best && entryKey(best.entry) !== key && ((took && !tookAdjusted(best)) || best.result!.ev > (r?.ev ?? -Infinity));

  return (
    <section aria-labelledby="best-entry-title" className="rounded-xl bg-[var(--panel)]">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-[var(--grid)] px-4 py-3">
        <h2 id="best-entry-title" className="text-[16px] font-semibold">
          Best {entryLabel(entry)} right now
        </h2>
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Sports">
          {["all", ...leagues].map((l) => (
            <button
              key={l}
              onClick={() => setScope(l)}
              aria-pressed={scope === l}
              className={chip(scope === l, "panel")}
            >
              {l === "all" ? "All sports" : l}
            </button>
          ))}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1">
          <label className="flex items-center gap-1.5 text-[13px] text-[var(--fg-muted)]" title="PrizePicks pays less than the standard table on odds-adjusted lines, and most lines are. Standard ones are used first; the rest fill the spots left.">
            <input type="checkbox" checked={stdFirst} onChange={(e) => setStdFirst(e.target.checked)} />
            Standard payout first
          </label>
          <label className="flex items-center gap-1.5 text-[13px] text-[var(--fg-muted)]" title="One pick per game while there are games left, so picks don't move together. A second pick from a game is used only when nothing else can fill the entry.">
            <input type="checkbox" checked={oneGame} onChange={(e) => setOneGame(e.target.checked)} />
            Different games first
          </label>
        </div>
      </div>

      <div className="grid gap-x-6 gap-y-5 px-4 py-4 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-2">
          {skipped > 0 || why || leftOut ? (
            <p className="text-[13px] leading-relaxed text-[var(--fg-muted)]">
              {[
                skipped > 0 ? `${skipped} odds-adjusted line${skipped === 1 ? " is" : "s are"} left out (PrizePicks pays less on them).` : null,
                why,
                leftOut,
              ]
                .filter(Boolean)
                .join(" ")}
            </p>
          ) : null}
          {built.legs.length === 0 ? (
            <p className="text-[14px] text-[var(--fg-muted)]">No lines with {BOOKS_NEEDED} books behind them are starting in the next 36 hours.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="desk-table">
                <thead>
                  <tr>
                    <th>Pick</th>
                    <th className="r max-sm:hidden">
                      <Term id="fair">Market chance</Term>
                    </th>
                    <th className="r">
                      <Term id="counted">Counted</Term>
                    </th>
                    <th className="r">
                      <Term id="breakEven">vs {pct(entry.breakEven, 1)}</Term>
                    </th>
                    <th className="max-sm:hidden">Books</th>
                  </tr>
                </thead>
                <tbody>
                  {built.legs.map(({ c }) => {
                    const diff = countedOf(c) - entry.breakEven;
                    const behind = behindOf({ side: c.side, chance: c.fair, line: c.line, number: c.number, opened: c.opened });
                    return (
                      <tr key={c.key}>
                        <td className="sm:min-w-[240px]">
                          <span className="font-medium text-[var(--fg)]">{c.player}</span>{" "}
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
                          <Standing pick={c} className="text-[12px]" />
                          <div className="text-[12px] text-[var(--fg-dim)]">
                            {c.league} · {matchup(c)} · {unbroken(startTime(c.startsAt))}
                            {c.lineAsOf ? (
                              <span title="When PrizePicks was last seen with this number. Check it in the app: if it's another one, the pick is off.">
                                {" "}
                                · number seen {unbroken(timeOfDay(c.lineAsOf))}
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td className="r num max-sm:hidden">{pct(c.fair)}</td>
                        <td className="r num text-[var(--fg)]">{pct(countedOf(c))}</td>
                        <td className="r">
                          <span className="num inline-flex items-center gap-1">
                            {diff >= 0 ? <Check size={12} className="text-[var(--good-text)]" aria-label="clears the break-even" /> : null}
                            {(diff >= 0 ? "+" : "−") + Math.abs(diff * 100).toFixed(1)}
                          </span>
                        </td>
                        <td className="text-[13px] text-[var(--fg-dim)] max-sm:hidden">
                          {c.basis === "sheet" ? "Cheat sheet only" : c.books.map(bookLabel).join(", ")}
                          {c.basis !== "sheet" && c.moved && c.number != null && c.number !== c.line ? (
                            <span title={`None of them hangs ${c.line}, so their ${c.number} price is moved to it`}>
                              {" "}
                              · from <span className="num">{c.number}</span>
                            </span>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <Fold label="How these are chosen">
            <p className="max-w-[72ch] text-[13px] leading-relaxed text-[var(--fg-muted)]">
              A {entryLabel(entry)} needs {n} picks, so this takes the best {n} from every line the desk can price, in every sport: saved boards and the free
              cheat sheet, with {BOOKS_NEEDED} or more books behind each, prices recent enough for its start time, and a number PrizePicks probably still has. They&apos;re
              ranked and judged by their counted chance. A line only the cheat sheet prices keeps about a quarter of its lean, because the sheet&apos;s chances have run high. The tile above
              counts single picks on your {boardLeague} board alone: <span className="num text-[var(--fg)]">{boardClearing}</span> beat the{" "}
              <span className="num text-[var(--fg)]">{pct(entry.breakEven, 2)}</span> each pick needs.
            </p>
          </Fold>
        </div>

        <div className="space-y-3">
          {r ? (
            <>
              <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
                <div>
                  <div className="text-[13px] text-[var(--fg-dim)]">
                    <Term id="ev">EV per $1</Term>
                    {adjusted + unknownPayout > 0 ? " (standard payout)" : ""}
                  </div>
                  <EdgeBar value={r.ev} scale={0.1} text={signedPct(r.ev)} className="justify-start text-[22px]" />
                </div>
                <div>
                  <div className="text-[13px] text-[var(--fg-dim)]">Chance you profit</div>
                  <div className="num text-[22px] text-[var(--fg)]">{pct(r.pProfit, 0)}</div>
                </div>
                <div>
                  <div className="text-[13px] text-[var(--fg-dim)]">All {n} hit</div>
                  <div className="num text-[22px] text-[var(--fg)]">{pct(r.pAll, 1)}</div>
                </div>
              </div>
              <p className="text-[13px] leading-relaxed text-[var(--fg-muted)]">
                <span className="num text-[var(--fg)]">
                  {over} of {n}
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
                ) : adjusted > 0 ? (
                  <>
                    Even at the standard payout it loses about <span className="num text-[var(--fg)]">{(-r.ev * 100).toFixed(1)}%</span> per $1 on average,
                    and the app pays less than that on the {adjusted === 1 ? "odds-adjusted pick" : `${adjusted} odds-adjusted picks`}. Skipping it is the winning move
                    right now.
                  </>
                ) : (
                  <>
                    The weaker picks drag it down, so it loses about <span className="num text-[var(--fg)]">{(-r.ev * 100).toFixed(1)}%</span> per $1 on
                    average. Skipping it is the winning move right now.
                  </>
                )}
              </p>
              {sameGame && !corr.active && !corr.loading ? (
                <p className="text-[13px] text-[var(--fg-dim)]">
                  Some picks share a game, and the desk can&apos;t measure how they move together, so the numbers above treat them as unrelated.
                </p>
              ) : null}
              {r.ev > 0 ? (
                <p className="text-[13px] text-[var(--fg-dim)]">
                  Even when it&apos;s worth it, it loses {pct(1 - r.pProfit, 0)} of the time. Keep each entry to a small share of your bankroll.
                </p>
              ) : null}
              <Button size="sm" variant={loaded || r.ev <= 0 ? "secondary" : "default"} disabled={loaded} onClick={() => replaceSlip(built.legs.map((l) => candidateSlipLeg(l.c)))}>
                {loaded ? <Check size={13} /> : null}
                {loaded ? "These are in your slip" : "Put these in my slip"}
              </Button>
            </>
          ) : (
            <p className="text-[13px] text-[var(--fg-muted)]">
              Only {built.legs.length} usable pick{built.legs.length === 1 ? "" : "s"} right now, not enough for a {entryLabel(entry)}: every other line has
              started, has old prices or a number that has probably changed, has fewer than {BOOKS_NEEDED} books behind it, or is on a player who may not play.
            </p>
          )}

          {withAdj && adjR && adjR.ev > (r?.ev ?? -Infinity) ? (
            <div className="rounded-lg bg-[var(--panel-2)] p-3 text-[13px] leading-relaxed text-[var(--fg-muted)]">
              <div className="mb-1 font-medium text-[var(--fg)]">With odds-adjusted picks</div>
              The best {entryLabel(entry)} would be <span className="num text-[var(--fg)]">{signedPct(adjR.ev)}</span> at the standard payout
              {adjUnders > 0 ? ` (${adjUnders} of its ${withAdj.legs.length} picks are Less)` : ""}, but PrizePicks pays less on those lines. It&apos;s only worth it if
              the app shows at least <span className="num text-[var(--fg)]">{adjMinTop?.toFixed(1)}×</span> for all {n} correct (standard: <span className="num">{top}×</span>).{" "}
              <button className="text-[var(--accent)] hover:underline" onClick={() => setStdFirst(false)}>
                Show those picks
              </button>
            </div>
          ) : null}

          {sameGame && builtCorr?.pairs.length ? <SameGameLinks legs={built.legs.map((l) => l.c)} corr={builtCorr} allHit={linked.allHit} /> : null}

          {rankedLinked.length > 0 ? (
            <Fold label="Every entry type" aside={best ? `best: ${entryLabel(best.entry)} ${signedPct(best.result!.ev)}` : undefined}>
              <div className="grid grid-cols-2 gap-1">
                {rankedLinked.map((b) => {
                  const k = entryKey(b.entry);
                  return (
                    <button
                      key={k}
                      onClick={() => setChosen(k)}
                      aria-pressed={k === key}
                      className={cn(
                        "flex min-h-9 items-center justify-between gap-2 rounded-lg px-3 py-1 text-left text-[13px] md:min-h-8",
                        k === key ? "bg-[var(--accent)]/30" : "bg-[var(--panel-2)] hover:bg-[var(--panel-3)]",
                      )}
                    >
                      <span className="text-[var(--fg-muted)]">{entryLabel(b.entry)}</span>
                      <span className="num text-[var(--fg)]">
                        {signedPct(b.result!.ev)}
                        {tookAdjusted(b) ? (
                          <span className="font-sans text-[12px] text-[var(--fg-dim)]" title="Needs odds-adjusted picks, so the app pays less than this">
                            {" "}
                            adj.
                          </span>
                        ) : null}
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="mt-1.5 text-[13px] text-[var(--fg-dim)]">
                EV per $1, best first{better && took && !tookAdjusted(best) ? `. The ${entryLabel(best.entry)} uses standard payouts only` : ""}. Tap one to see its picks.
              </p>
            </Fold>
          ) : null}
        </div>
      </div>
    </section>
  );
}
