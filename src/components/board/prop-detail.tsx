"use client";

import { PlayerHistory } from "@/components/research/player-history";
import { Badge } from "@/components/ui/badge";
import { EdgeBar } from "@/components/ui/edge-bar";
import { ago, ageSeconds, american, americanFromDecimal, pct, signedPct } from "@/lib/format";
import { dedupeQuotes } from "@/lib/pricing/fair";
import type { PricedRow } from "@/lib/pricing/price-row";
import { SOURCE_LABEL } from "@/lib/extra-books";
import { bookLabel, isExchange } from "@/lib/types";

/** Every price behind one projection, so a number can be checked by eye. */
export function PropDetail({ priced, now }: { priced: PricedRow; now: number }) {
  const { row, fair } = priced;
  const oppByKey = new Map(
    priced.opportunities.map((o) => [`${o.quote.book}|${o.quote.side}|${o.quote.line}`, o]),
  );
  // History for the side worth playing: the better-priced one, or More where only More is offered.
  const side = !row.canLess ? "over" : (priced.bestLeg?.side ?? (fair && fair.under > fair.over ? "under" : "over"));
  const quotes = dedupeQuotes(row.quotes).sort(
    (a, b) => a.line - b.line || a.book.localeCompare(b.book) || a.side.localeCompare(b.side),
  );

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
        <div className="mb-2 text-[12px] text-[var(--fg-muted)]">
          Every matched price. EV uses a fair value built <em>without</em> that venue (leave-one-out), after fees. Prices marked SGO or
          OddsPapi come from the extra books: they count toward fair value but get no EV, since they&apos;re read every 30 minutes to 3 hours.
        </div>
        <table className="desk-table">
          <thead>
            <tr>
              <th>Venue</th>
              <th>Side</th>
              <th className="r">Line</th>
              <th className="r">Quoted</th>
              <th className="r">All-in</th>
              <th className="r">Fair</th>
              <th className="r">EV</th>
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
                    {isExchange(q.book) ? <span className="ml-1 text-[10.5px] text-[var(--fg-dim)]">exch</span> : null}
                    {q.via ? (
                      <span className="ml-1 text-[10.5px] text-[var(--fg-dim)]" title={`Read from ${SOURCE_LABEL[q.via]}`}>
                        {q.via === "sgo" ? "SGO" : "OddsPapi"}
                      </span>
                    ) : null}
                  </td>
                  <td>{q.side === "over" ? "Over" : "Under"}</td>
                  <td className="r num">
                    {q.line}
                    {q.line === row.line ? <span className="ml-1 text-[10px] text-[var(--fg-dim)]">PP</span> : null}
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
                  <td className="text-[11.5px] text-[var(--fg-muted)]">
                    {q.stale ? <span className="text-[var(--fg)]">stale · </span> : null}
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

      <div className="space-y-3 text-[12.5px]">
        <div className="rounded-md border border-[var(--border)] p-3">
          <div className="mb-1 text-[12px] text-[var(--fg-muted)]">Fair value at {row.line}</div>
          {fair ? (
            <>
              <div className="num text-[15px]">
                Over {pct(fair.over)} · Under {pct(fair.under)}
              </div>
              <div className="mt-1 flex flex-wrap gap-1">
                <Badge tone="outline">{fair.method}</Badge>
                <Badge tone="outline">{fair.confidence} confidence</Badge>
              </div>
              <ul className="mt-2 space-y-0.5 text-[var(--fg-muted)]">
                {fair.sources.map((s) => (
                  <li key={`${s.book}-${s.line}`} className="num">
                    {bookLabel(s.book)} @ {s.line}: {pct(s.over)} over · w{s.weight}
                    {s.kind === "exchange_mid" ? ` · spread ${(s.margin * 100).toFixed(1)}¢` : ` · hold ${(s.margin * 100).toFixed(1)}%`}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <div className="text-[var(--fg-dim)]">
              No two-sided market at or around this line, so no fair value. One-sided prices are not trusted on their
              own.
            </div>
          )}
        </div>
        <div className="rounded-md border border-[var(--border)] p-3 text-[var(--fg-muted)]">
          <div className="mb-1 text-[12px]">API cross-check</div>
          <div className="num">
            Consensus no-vig:{" "}
            {row.api.noVig ? `${pct(row.api.noVig.over)} over (${row.api.noVig.books ?? "?"} books)` : "—"}
          </div>
          <div className="num">Novig mid: {row.api.novigFair ? `${pct(row.api.novigFair.over)} over` : "—"}</div>
          <div className="mt-2 text-[11.5px]">
            Line observed {ago(ageSeconds(row.observedAt, now))} · {row.id}
          </div>
        </div>
        {row.tier !== "standard" ? (
          <div className="rounded-md border border-[var(--border)] p-3 text-[var(--fg-muted)]">
            {row.tier === "unknown" ? "Tier unknown" : `${row.tier[0]!.toUpperCase()}${row.tier.slice(1)} line`}: PrizePicks
            does not publish this payout multiplier, so no edge is computed. Compare the fair price with the multiplier
            shown in the app before playing it.
          </div>
        ) : null}
      </div>
    </div>
  );
}
