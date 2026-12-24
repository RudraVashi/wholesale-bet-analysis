"use client";

import { ChevronDown } from "lucide-react";
import { PickRow } from "@/components/simple/pick-row";
import { Details } from "@/components/ui/details";
import type { useSlip } from "@/lib/client/desk";
import { startTime } from "@/lib/format";
import { countedOf } from "@/lib/pick";
import { inHundred, isGood, plainStat, sportName, type Bars, type Judged, type PlainGame } from "@/lib/plain";
import type { PayoutEntry } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Picks shown before the rest are folded away, when fewer than this many are good. */
const SHOWN = 3;

/** One game's picks: a line when there's nothing in it for you, opened when there is. The good ones first, or the closest. */
export function GamePicks({
  game,
  bars,
  slip,
  inEntry,
  open,
}: {
  game: PlainGame;
  bars: Bars;
  slip: ReturnType<typeof useSlip>;
  /** Picks in the entry at the top of the page, by key. */
  inEntry: ReadonlyMap<string, PayoutEntry>;
  open?: boolean;
}) {
  const judged = game.picks.filter((j) => j.verdict !== "unsure");
  const unsure = game.picks.filter((j) => j.verdict === "unsure");
  const stands = (j: Judged) => isGood(j.verdict) || inEntry.has(j.c.key);
  const good = judged.filter(stands).length;
  const look = judged.filter((j) => j.verdict === "number" && !stands(j)).length;
  const top = judged.filter((j, i) => stands(j) || j.verdict === "number" || (i < SHOWN && j.verdict === "skip"));
  const rest = judged.filter((j) => !top.includes(j));
  const played = judged.filter((j) => inEntry.has(j.c.key)).length;
  const closest = judged.find((j) => j.verdict === "skip");
  const said = [
    played ? `${played} in today's entry` : null,
    good - played > 0 ? `${good - played} ${played ? "more " : ""}good` : null,
    look ? `${look} to check in the app` : null,
    good + look === 0 && closest ? `closest ${inHundred(countedOf(closest.c), bars.trio)} in 100` : null,
    judged.length === 0 ? "Too early to judge" : good + look === 0 && !closest ? "Nothing to play" : null,
  ].filter(Boolean);
  const row = (j: Judged) => <PickRow key={j.c.propKey} judged={j} bars={bars} slip={slip} inEntry={inEntry.get(j.c.key)} />;
  return (
    <Details
      className="group/game overflow-hidden rounded-xl bg-[var(--panel)]"
      open={open ?? good > 0}
      summary={
        <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-3 hover:bg-[var(--panel-2)] lg:px-5 [&::-webkit-details-marker]:hidden">
          <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-0.5">
            <span className="text-[17px] font-bold">{game.title}</span>
            <span className="text-[14px] text-[var(--fg-dim)]">
              {sportName(game.league)}, {startTime(game.startsAt)}
            </span>
          </span>
          <span className={cn("max-w-[45%] text-balance text-right text-[14px] leading-[18px]", good ? "font-bold text-[var(--good-text)]" : "text-[var(--fg-muted)]")}>{said.join(", ")}</span>
          <ChevronDown size={18} className="shrink-0 text-[var(--fg-dim)] transition-transform group-open/game:rotate-180" aria-hidden />
        </summary>
      }
    >
      {top.length ? <div className="border-t border-[var(--grid)]">{top.map(row)}</div> : null}
      {rest.length ? (
        <Details
          className="group/rest border-t border-[var(--grid)]"
          summary={
            <summary className="flex min-h-12 cursor-pointer list-none items-center gap-1.5 px-4 text-[15px] text-[var(--fg-muted)] hover:bg-[var(--panel-2)] hover:text-[var(--fg)] lg:px-5 [&::-webkit-details-marker]:hidden">
              {rest.length} more to leave alone
              <ChevronDown size={16} className="shrink-0 text-[var(--fg-dim)] transition-transform group-open/rest:rotate-180" aria-hidden />
            </summary>
          }
        >
          <div className="border-t border-[var(--grid)]">{rest.map(row)}</div>
        </Details>
      ) : null}
      {unsure.length ? (
        <div className="border-t border-[var(--grid)] px-4 py-3.5 lg:px-5">
          <p className="text-[15px] leading-relaxed text-[var(--fg-muted)]">
            {judged.length ? `${unsure.length} more the desk can't judge yet` : `${unsure.length} pick${unsure.length === 1 ? "" : "s"} the desk can't judge yet`}: only one
            sportsbook has {unsure.length === 1 ? "it" : "them"}, or what the desk last saw is too old. Don&apos;t guess; look again closer to the game.
          </p>
          <ul className="mt-2 grid gap-x-6 gap-y-1 text-[14px] sm:grid-cols-2">
            {unsure.map(({ c }) => (
              <li key={c.propKey} className="text-[var(--fg-dim)]">
                <span className="text-[var(--fg-muted)]">{c.player}</span>, {c.line} {plainStat(c.stat)}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </Details>
  );
}
