"use client";

import { PlayerHistory } from "@/components/research/player-history";
import { behindStory, earlyStory } from "@/lib/behind";
import { lineBehind, type BoardLine } from "@/lib/board-games";
import { UNUSED_WHY } from "@/lib/cheat-sheet";
import { ago, ageSeconds, clock, pct } from "@/lib/format";
import { noisePoints } from "@/lib/pricing/trust";
import { bookLabel } from "@/lib/types";
import { onlyOnBoard } from "@/lib/full-board";

/** One line from the free cheat sheet: what sportsbooks price it at, or only the sheet, for lines the paid sources haven't loaded. */
export function SheetLineDetail({ line, now, canLoad }: { line: BoardLine; now: number; canLoad: boolean }) {
  const info = line.sheet;
  if (!info) return null;
  const r = info.row;
  const side = r.side === "over" ? "More" : "Less";
  const leg = line.legs[0] ?? null;
  const se = line.fair?.se ?? null;
  const books = r.basis === "books" ? r.extra : null;
  const behind = lineBehind(line);
  const story = behind ? behindStory(behind, { line: r.line, lineAsOf: line.row.observedAt, pricesAsOf: info.pricesAsOf, now }) : null;
  return (
    <div className="grid gap-4 bg-[var(--panel)] px-3 py-4 sm:px-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <PlayerHistory
        className="lg:col-span-2"
        league={r.league}
        player={r.player}
        team={r.team}
        opponent={r.opponent}
        stat={r.stat}
        line={r.line}
        side={r.side}
        startsAt={r.startsAt}
        market={r.fair}
      />
      <div className="space-y-1.5 rounded-lg bg-[var(--panel-2)] p-3 text-[13px]">
        <div className="text-[13px] text-[var(--fg-muted)]">
          {onlyOnBoard(r)
            ? "Line from PrizePicks' whole board, priced by sportsbooks (no credits)"
            : books
              ? "Line from the free cheat sheet, priced by sportsbooks (no credits)"
              : "From the free cheat sheet (no credits)"}
        </div>
        {r.fair != null ? (
          <div className="num text-[16px]">
            {side} {pct(r.fair)}
            <span className="ml-2 text-[13px] text-[var(--fg-muted)]">from {r.books.map(bookLabel).join(", ")}</span>
          </div>
        ) : (
          <div className="text-[var(--fg-dim)]">{r.unused ? UNUSED_WHY[r.unused] : "No book prices this line, so there's no fair price."}</div>
        )}
        {books ? (
          <>
            {books.moved && books.number != null && books.number !== r.line ? (
              <div className="text-[var(--fg-muted)]">
                None of them hangs <span className="num">{r.line}</span>, so their <span className="num text-[var(--fg)]">{books.number}</span> price is
                moved to it.
              </div>
            ) : null}
            {leg && se != null && r.tier === "standard" ? (
              <div className="text-[var(--fg-muted)]">
                Counted <span className="num text-[var(--fg)]">{pct(leg.counted)}</span> after price noise (
                <span className="num">±{(noisePoints(r.fair!, se) * 100).toFixed(1)} pts</span>).
              </div>
            ) : null}
            {r.early ? <div className="text-[var(--warn)]">{earlyStory(r.since)}</div> : null}
            {story ? <div className="text-[var(--fg-muted)]">{story.text}</div> : null}
            {story?.check ? <div className="text-[var(--warn)]">{story.check}</div> : null}
            <div className="text-[var(--fg-muted)]">
              Books read {ago(ageSeconds(books.asOf, now))}.{" "}
              {r.sheetFair != null ? (
                <>
                  The sheet&apos;s own chance is <span className="num">{pct(r.sheetFair)}</span>; it isn&apos;t used when sportsbooks price the line.
                </>
              ) : r.unused ? (
                UNUSED_WHY[r.unused]
              ) : (
                "The sheet itself doesn't price this line."
              )}
            </div>
          </>
        ) : r.fair != null && leg && r.tier === "standard" ? (
          <div className="text-[var(--fg-muted)]">
            Counted <span className="num text-[var(--fg)]">{pct(leg.counted)}</span>: no sportsbook the desk reads has this line, only the sheet.
            Lines the sheet called 54% or better hit about half the time, so the desk keeps about a quarter of its lean.
          </div>
        ) : null}
        <div className="text-[var(--fg-muted)]">
          Payout:{" "}
          {r.adjustedPayout === true
            ? "odds-adjusted, so PrizePicks may pay less than the standard table and the edge shown may overstate it"
            : r.adjustedPayout === false
              ? "standard"
              : "not stated"}
        </div>
        <div className="text-[12px] text-[var(--fg-dim)]">
          Sheet built {ago(ageSeconds(info.generatedAt, now))} · prices as of {clock(info.pricesAsOf)}
        </div>
      </div>
      <div className="rounded-lg bg-[var(--panel-2)] p-3 text-[13px] leading-relaxed text-[var(--fg-muted)]">
        The sheet lists top props only and prices the side the books favour, so that&apos;s the only side offered here.
        {canLoad
          ? " Load this game's start time to see every standard line, priced by the extra books."
          : ""}
      </div>
    </div>
  );
}
