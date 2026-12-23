"use client";

import { Button } from "@/components/ui/button";
import type { BoardLine, Game, Slot } from "@/lib/board-games";
import { loadedFor, sourceCounts } from "@/lib/board-games";
import { ago, ageSeconds, pts, startTime, until } from "@/lib/format";
import type { SlotRead } from "@/lib/types";
import { cn } from "@/lib/utils";

/** One game as the Board shows it: its lines that pass the filters, and what's loaded for its start time. */
export interface GameView {
  game: Game;
  shown: BoardLine[];
  /** Shown lines clearing the break-even by the minimum edge. */
  clearing: number;
  best: number | null;
  slot: Slot | null;
  read: SlotRead | null;
}

export function GameChips({
  views,
  total,
  selected,
  onSelect,
}: {
  views: GameView[];
  total: number;
  selected: string;
  onSelect: (key: string) => void;
}) {
  const chip = (active: boolean) =>
    cn(
      "flex shrink-0 flex-col items-start gap-0.5 rounded-lg px-3 py-1.5 text-left text-[13px] leading-tight transition-colors",
      active ? "bg-[var(--tint)] font-medium text-[var(--fg)]" : "bg-[var(--panel)] text-[var(--fg-muted)] hover:bg-[var(--panel-2)] hover:text-[var(--fg)]",
    );
  const count = (active: boolean) => cn("num whitespace-nowrap text-[12px]", active ? "text-[var(--fg-muted)]" : "text-[var(--fg-dim)]");
  return (
    <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Game">
      <button type="button" role="tab" aria-selected={selected === "all"} onClick={() => onSelect("all")} className={chip(selected === "all")}>
        <span>All games</span>
        <span className={count(selected === "all")}>
          {views.length} game{views.length === 1 ? "" : "s"} · {total}
        </span>
      </button>
      {views.map((v) => (
        <button
          key={v.game.key}
          type="button"
          role="tab"
          aria-selected={selected === v.game.key}
          onClick={() => onSelect(v.game.key)}
          className={chip(selected === v.game.key)}
        >
          <span className="whitespace-nowrap">{v.game.label}</span>
          <span className={count(selected === v.game.key)}>
            {v.game.started ? "Started" : startTime(v.game.startsAt)} · {v.shown.length}
            {v.clearing ? <span className="text-[var(--accent)]"> · {v.clearing} clear</span> : null}
          </span>
        </button>
      ))}
    </div>
  );
}

const SOURCE_NAME = { compare: "paid page", slot: "loaded", sheet: "free" } as const;

/**
 * A game's heading: its time, where its lines came from, and the load button for its start
 * time. The API can't read one game, so a load covers every game starting with it.
 */
export function GameHeader({
  view,
  canLoad,
  busy,
  now,
  pricing,
  onLoad,
}: {
  view: GameView;
  canLoad: boolean;
  busy: boolean;
  now: number;
  /** Why loaded lines show no fair price, when none of them does. */
  pricing: string | null;
  onLoad: (slot: Slot, more: boolean) => void;
}) {
  const { game, shown, slot, read } = view;
  const counts = sourceCounts(game.lines);
  const together = slot ? slot.games.filter((g) => g.key !== game.key) : [];
  const loadedAgo = read && now ? ago(ageSeconds(read.fetchedAt, now)) : null;
  const mine = read ? loadedFor(game, read) : 0;
  // The read stopped before reaching this game: PrizePicks sends lines in its own order, not game by game.
  const missed = Boolean(read && read.nextCursor && mine < 5);

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-3 py-2">
      <div className="min-w-0">
        <div className="text-[14px] text-[var(--fg)]">{game.label}</div>
        <div className="num text-[12px] text-[var(--fg-dim)]">
          {game.started ? "Started" : `${startTime(game.startsAt)}${now && game.startsAt ? ` · in ${until(game.startsAt, now)}` : ""}`}
        </div>
      </div>
      <div className="text-[12px] text-[var(--fg-muted)]">
        {shown.length} line{shown.length === 1 ? "" : "s"}
        {(Object.keys(counts) as (keyof typeof counts)[])
          .filter((k) => counts[k] > 0)
          .map((k) => ` · ${counts[k]} ${SOURCE_NAME[k]}`)
          .join("")}
        {view.best != null ? (
          <>
            {" "}
            · best <span className="num text-[var(--fg)]">{pts(view.best)} pts</span>
          </>
        ) : null}
      </div>
      <div className="ml-auto flex flex-wrap items-center gap-2">
        {slot && canLoad ? (
          read ? (
            <>
              <span
                className="text-[12px] text-[var(--fg-dim)]"
                title={`${read.rows.length} standard line${read.rows.length === 1 ? "" : "s"} across the games starting at ${startTime(slot.startsAt)}${read.nextCursor ? ", with more left to load" : ""}`}
              >
                Loaded {loadedAgo} · <span className="num">{mine}</span> of this game&apos;s
              </span>
              {read.nextCursor ? (
                <Button size="sm" variant={missed ? "default" : "secondary"} disabled={busy} onClick={() => onLoad(slot, true)}>
                  Next 100 · 1 cr
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => onLoad(slot, false)}
                title="Reads the same lines again for their current numbers. Unchanged pages cost nothing."
              >
                Reload · {read.pages} cr
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => onLoad(slot, false)}
              title="Reads every standard PrizePicks line starting at this time, 100 per credit, and prices them with the extra books."
            >
              Load every standard line · 1 cr
            </Button>
          )
        ) : null}
      </div>
      {slot && canLoad && together.length ? (
        <div className="basis-full text-[12px] text-[var(--fg-dim)]">
          One load covers every game starting at {startTime(slot.startsAt)}: it also reads {together.map((g) => g.label).join(", ")}.
        </div>
      ) : null}
      {slot && canLoad && read && missed ? (
        <div className="basis-full text-[12px] text-[var(--fg-muted)]">
          {mine === 0 ? "None" : `Only ${mine}`} of the {read.rows.length} lines loaded for {startTime(slot.startsAt)} {mine === 1 ? "is" : "are"} this
          game&apos;s: PrizePicks sends lines in its own order, not game by game. Next 100 reads further.
        </div>
      ) : null}
      {pricing ? <div className="basis-full text-[12px] text-[var(--fg-muted)]">{pricing}</div> : null}
    </div>
  );
}
