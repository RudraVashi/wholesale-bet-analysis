"use client";

import { ChevronDown } from "lucide-react";
import { PickRow } from "@/components/simple/pick-row";
import type { useSlip } from "@/lib/client/desk";
import { startTime } from "@/lib/format";
import { plainStat, sportName, tally, type Bars, type PlainGame } from "@/lib/plain";
import { cn } from "@/lib/utils";

/** One game's picks: a line when there's nothing in it for you, opened when there is. */
export function GamePicks({
  game,
  bars,
  slip,
  inPlay,
  open,
}: {
  game: PlainGame;
  bars: Bars;
  slip: ReturnType<typeof useSlip>;
  /** Picks in the entry at the top of the page, by key. */
  inPlay: Set<string>;
  open?: boolean;
}) {
  const t = tally(game.picks);
  const judged = game.picks.filter((j) => j.verdict !== "unsure");
  const unsure = game.picks.filter((j) => j.verdict === "unsure");
  const good = t.play + t.check;
  const played = game.picks.filter((j) => inPlay.has(j.c.key)).length;
  const said = [
    played ? `${played} in today's play` : null,
    t.play ? `${t.play} worth playing` : null,
    t.check ? `${t.check} to check` : null,
    t.close - (good ? 0 : played) > 0 ? `${t.close - (good ? 0 : played)} close` : null,
    t.skip ? `${t.skip} to skip` : null,
    t.sit ? `${t.sit} may not play` : null,
    judged.length === 0 ? "Too early to judge" : null,
  ].filter(Boolean);
  return (
    <details className="group/game rounded-xl bg-[var(--panel)]" open={open ?? (good > 0 || played > 0)}>
      <summary className="flex cursor-pointer list-none items-center gap-3 rounded-xl px-4 py-3.5 hover:bg-[var(--panel-2)] [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <span className="text-[16px] font-medium text-[var(--fg)]">{game.title}</span>
          <span className="text-[13px] text-[var(--fg-dim)]">
            {sportName(game.league)}, {startTime(game.startsAt)}
          </span>
        </span>
        <span className={cn("text-right text-[14px]", good || played ? "font-medium text-[var(--fg)]" : "text-[var(--fg-muted)]")}>{said.join(", ")}</span>
        <ChevronDown size={18} className="shrink-0 text-[var(--fg-dim)] transition-transform group-open/game:rotate-180" aria-hidden />
      </summary>
      {judged.map((j) => (
        <PickRow key={j.c.propKey} judged={j} bars={bars} slip={slip} inPlay={inPlay.has(j.c.key)} />
      ))}
      {unsure.length ? (
        <div className="border-t border-[var(--grid)] px-4 py-3.5">
          <p className="text-[14px] text-[var(--fg-muted)]">
            {judged.length ? `${unsure.length} more the desk can't judge yet` : `${unsure.length} pick${unsure.length === 1 ? "" : "s"} the desk can't judge yet`}: not enough sportsbooks have a
            fresh price on {unsure.length === 1 ? "it" : "them"}. Don&apos;t guess; look again closer to the game.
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
    </details>
  );
}
