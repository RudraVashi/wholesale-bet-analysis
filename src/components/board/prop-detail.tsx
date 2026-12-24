"use client";

import { PlayerHistory } from "@/components/research/player-history";
import { behindOf, behindStory, earlyStory } from "@/lib/behind";
import type { BoardLine } from "@/lib/board-games";
import { UNUSED_WHY } from "@/lib/cheat-sheet";
import { Badge } from "@/components/ui/badge";
import { EdgeBar } from "@/components/ui/edge-bar";
import { Term } from "@/components/ui/term";
import { ago, ageSeconds, american, americanFromDecimal, clock, pct, signedPct } from "@/lib/format";
import { dedupeQuotes } from "@/lib/pricing/fair";
import { isCurrent } from "@/lib/pricing/fresh";
import { fairAsOf } from "@/lib/pricing/price-row";
import { noisePoints } from "@/lib/pricing/trust";
import { SOURCE_LABEL } from "@/lib/extra-books";
import { bookLabel, isExchange } from "@/lib/types";

/** Every price behind one projection, so a number can be checked by eye. */
export function PropDetail({ priced, now, loaded = false }: { priced: BoardLine; now: number; loaded?: boolean }) {
  const { row, fair } = priced;
  const oppByKey = new Map(
    priced.opportunities.map((o) => [`${o.quote.book}|${o.quote.side}|${o.quote.line}`, o]),
  );
  // History for the side worth playing: the better-priced one, or More where only More is offered.
  const side = !row.canLess ? "over" : (priced.bestLeg?.side ?? (fair && fair.under > fair.over ? "under" : "over"));
  const quotes = dedupeQuotes(row.quotes).sort(
    (a, b) => a.line - b.line || a.book.localeCompare(b.book) || a.side.localeCompare(b.side),
  );
  const fresh = { now, startsAt: row.startsAt };
  const old = quotes.filter((q) => !isCurrent(q.confirmedAt, fresh)).length;
  const more = priced.legs.find((l) => l.side === "over");
  const less = priced.legs.find((l) => l.side === "under");
  const best = priced.bestLeg;
  const behind =
    fair && best && row.tier === "standard" && !priced.started && !row.early
      ? behindOf({ side: best.side, chance: best.fair, line: row.line, number: fair.typical, opened: row.opened })
      : null;
  const story = behind ? behindStory(behind, { line: row.line, lineAsOf: row.observedAt, pricesAsOf: fairAsOf(priced), now }) : null;

  return (
    <div className="grid gap-4 bg-[var(--panel)] px-3 py-4 sm:px-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <PlayerHistory
        className="lg:col-span-2"
        league={row.league}
        player={row.player}
        team={row.team}
        opponent={row.opponent}
        stat={row.stat}
        line={row.line}
        side={side}
        startsAt={row.startsAt}
        market={fair ? (side === "over" ? fair.over : fair.under) : null}
      />
      <div className="overflow-x-auto">
        <div className="mb-2 text-[13px] text-[var(--fg-muted)]">
          Every matched price. EV uses a fair value built <em>without</em> that venue (leave-one-out), after fees. Prices marked PropLine,
          ParlayAPI, SGO or OddsPapi come from the extra books: they count toward fair value but get no EV, since they can be minutes to hours old.
          Polymarket&apos;s never count toward it, since almost nobody trades player props there.
          A price its book was last seen offering too long ago for this game (a third of the time left, between 30 minutes and 3 hours) doesn&apos;t
          count at all{old ? <>: <span className="text-[var(--fg)]">{old}</span> here {old === 1 ? "is" : "are"} marked too old</> : null}.
        </div>
        <table className="desk-table">
          <thead>
            <tr>
              <th>Venue</th>
              <th>Side</th>
              <th className="r">Line</th>
              <th className="r">
                <Term id="odds">Odds</Term>
              </th>
              <th className="r">
                <Term text="The odds once the venue's fees are taken out.">After fees</Term>
              </th>
              <th className="r">
                <Term id="fair">Fair</Term>
              </th>
              <th className="r">
                <Term id="ev">EV</Term>
              </th>
              <th>Price set</th>
            </tr>
          </thead>
          <tbody>
            {quotes.map((q) => {
              const o = oppByKey.get(`${q.book}|${q.side}|${q.line}`);
              return (
                <tr key={`${q.book}-${q.side}-${q.line}`}>
                  <td>
                    {bookLabel(q.book)}
                    {isExchange(q.book) ? <span className="ml-1 text-[12px] text-[var(--fg-dim)]">exch</span> : null}
                    {q.via ? (
                      <span className="ml-1 text-[12px] text-[var(--fg-dim)]" title={`Read from ${SOURCE_LABEL[q.via]}`}>
                        {q.via === "sgo" ? "SGO" : SOURCE_LABEL[q.via]}
                      </span>
                    ) : null}
                  </td>
                  <td>{q.side === "over" ? "Over" : "Under"}</td>
                  <td className="r num">
                    {q.line}
                    {q.line === row.line ? <span className="ml-1 text-[12px] text-[var(--fg-dim)]">PP</span> : null}
                  </td>
                  <td className="r num">
                    {q.contract != null ? `${(q.contract * 100).toFixed(1)}¢` : american(q.american)}
                  </td>
                  <td className="r num">{o ? americanFromDecimal(o.netDecimal) : "—"}</td>
                  <td className="r num">{o ? pct(o.fair) : "—"}</td>
                  <td className="r">
                    {o ? (
                      <EdgeBar value={o.ev} scale={0.1} text={signedPct(o.ev)} />
                    ) : (
                      <span className="text-[var(--fg-dim)]">{q.via ? "fair only" : "no fair"}</span>
                    )}
                  </td>
                  <td
                    className="text-[12px] text-[var(--fg-muted)]"
                    title={q.confirmedAt ? `Set ${clock(q.observedAt)} · last seen ${clock(q.confirmedAt)}` : `Set ${clock(q.observedAt)}`}
                  >
                    {q.stale ? <span className="text-[var(--fg)]">stale · </span> : null}
                    {!isCurrent(q.confirmedAt, fresh) ? <span className="text-[var(--fg)]">too old to count · </span> : null}
                    {ago(ageSeconds(q.observedAt, now))}
                  </td>
                </tr>
              );
            })}
            {quotes.length === 0 ? (
              <tr>
                <td colSpan={8} className="text-[var(--fg-dim)]">
                  No matched prices{row.unmatchedReason ? ` (${row.unmatchedReason.replaceAll("_", " ")})` : ""}.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <div className="space-y-3 text-[13px]">
        <div className="rounded-lg bg-[var(--panel-2)] p-3">
          <div className="mb-1 text-[13px] text-[var(--fg-muted)]">Fair value at {row.line}</div>
          {fair ? (
            <>
              <div className="num text-[16px]">
                Over {pct(fair.over)} · Under {pct(fair.under)}
              </div>
              <div className="mt-1 flex flex-wrap gap-1">
                <Badge
                  tone="outline"
                  title={
                    fair.method === "exact"
                      ? "At least one venue hangs this number; prices at other numbers are moved to it and count for less"
                      : fair.method === "moved"
                        ? "No venue hangs this number, so their prices are moved to it using how far players usually land from their average in this stat"
                        : "Read between the two nearest numbers the venues hang"
                  }
                >
                  {fair.method === "moved" && fair.typical != null ? `moved from ${fair.typical}` : fair.method}
                </Badge>
                <Badge tone="outline">{fair.confidence} confidence</Badge>
                <Badge tone="outline" title="How far the true chance could sit from this, given how many books price it, how far apart they are and how far their prices were moved">
                  noise ±{(noisePoints(fair.over, fair.se) * 100).toFixed(1)} pts
                </Badge>
              </div>
              {row.tier === "standard" && (more || less) ? (
                <div className="mt-1.5 text-[var(--fg-muted)]">
                  Counted after price noise:{" "}
                  <span className="num text-[var(--fg)]">
                    {[more ? `More ${pct(more.counted)}` : null, less ? `Less ${pct(less.counted)}` : null].filter(Boolean).join(" · ")}
                  </span>
                  . The edge uses it: PrizePicks sets lines near 50%, so a price far from that with few books behind it is more often
                  noise than a real edge.
                </div>
              ) : null}
              {row.early ? <div className="mt-1.5 text-[var(--warn)]">{earlyStory(row.since)}</div> : null}
              {story ? <div className="mt-1.5 text-[var(--fg-muted)]">{story.text}</div> : null}
              {story?.check ? <div className="mt-1.5 text-[var(--warn)]">{story.check}</div> : null}
              {fair.outliers.length ? (
                <div className="mt-1.5 text-[var(--fg-muted)]">
                  {fair.outliers.map(bookLabel).join(", ")} sat far from the other books, so {fair.outliers.length === 1 ? "it counts" : "they count"} for
                  less.
                </div>
              ) : null}
              <ul className="mt-2 space-y-0.5 text-[var(--fg-muted)]">
                {fair.sources.map((s) => (
                  <li key={`${s.book}-${s.line}`} className="num">
                    {bookLabel(s.book)} @ {s.line}: {pct(s.over)} over
                    {s.moved != null ? ` → ${pct(s.moved)} at ${row.line}` : ""} · w{s.weight}
                    {s.kind === "exchange_mid" ? ` · spread ${(s.margin * 100).toFixed(1)}¢` : ` · hold ${(s.margin * 100).toFixed(1)}%`}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <div className="text-[var(--fg-dim)]">
              {priced.crossed
                ? UNUSED_WHY.order
                : "No two-sided market for this stat close enough to price it, so no fair value. One-sided prices are not trusted on their own."}
            </div>
          )}
        </div>
        {loaded ? (
          <div className="rounded-lg bg-[var(--panel-2)] p-3 text-[var(--fg-muted)]">
            <div className="mb-1 text-[13px]">Loaded by game time</div>
            <div>
              PrizePicks&apos; line came without book prices (1 credit per 100 lines); every price here is an extra
              book&apos;s, read every 30 minutes to 3 hours.
            </div>
            <div className="mt-2 text-[12px]">
              Line observed {ago(ageSeconds(row.observedAt, now))} · {row.id}
            </div>
          </div>
        ) : (
        <div className="rounded-lg bg-[var(--panel-2)] p-3 text-[var(--fg-muted)]">
          <div className="mb-1 text-[13px]">API cross-check</div>
          <div className="num">
            Consensus no-vig:{" "}
            {row.api.noVig ? `${pct(row.api.noVig.over)} over (${row.api.noVig.books ?? "?"} books)` : "—"}
          </div>
          <div className="num">Novig mid: {row.api.novigFair ? `${pct(row.api.novigFair.over)} over` : "—"}</div>
          <div className="mt-2 text-[12px]">
            Line observed {ago(ageSeconds(row.observedAt, now))} · {row.id}
          </div>
        </div>
        )}
        {row.tier !== "standard" ? (
          <div className="rounded-lg bg-[var(--panel-2)] p-3 text-[var(--fg-muted)]">
            {row.tier === "unknown" ? "Tier unknown" : `${row.tier[0]!.toUpperCase()}${row.tier.slice(1)} line`}: PrizePicks
            does not publish this payout multiplier, so no edge is computed. Compare the fair price with the multiplier
            shown in the app before playing it.
          </div>
        ) : null}
      </div>
    </div>
  );
}
