"use client";

import { CircleHelp, RefreshCw, X } from "lucide-react";
import { Fold } from "@/components/simple/parts";
import { Button } from "@/components/ui/button";
import type { SlipDesk } from "@/lib/client/slip-desk";
import { startTime, timeOfDay } from "@/lib/format";
import { countedOf } from "@/lib/pick";
import { inHundred, plainPick, pressWord } from "@/lib/plain";
import type { LegCheck } from "@/lib/slip-check";

/** Takes a pick off the slip. */
export function RemovePick({ player, onClick }: { player: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={`Remove ${player}`} className="-my-3 -mr-3 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-[var(--fg-dim)] hover:text-[var(--fg)]">
      <X size={20} aria-hidden />
    </button>
  );
}

/**
 * The last look at a slip before it goes in: who may sit, which numbers PrizePicks moved and which chances
 * dropped, each with the next best pick to swap in. Once it's in, only who plays still matters.
 */
export function SlipChecks({ desk, open, then }: { desk: SlipDesk; open: boolean; then: <A extends unknown[]>(fn: (...args: A) => void) => (...args: A) => void }) {
  const { check, ready, checking, checkedAt, stage, linesAsOf, lines, swaps, lineOf } = desk;
  const n = check.flagged.length;
  const unsure = [...check.legs.values()].filter((c) => c.level === "unknown").length;
  const asOf = [
    lines.availability.asOf ? `Injuries from ${timeOfDay(lines.availability.asOf)}` : null,
    stage !== "logged" && linesAsOf ? `numbers from ${timeOfDay(linesAsOf)}` : null,
    checkedAt ? `checked ${timeOfDay(checkedAt)}` : null,
  ].filter(Boolean);
  return (
    <Fold
      id="before"
      title={stage === "before" ? "Before you play" : "Injury news"}
      note={!ready ? "Checking\u2026" : n ? `${n} to look at` : unsure ? `${unsure} not checked` : stage === "before" ? "Nothing has changed" : "None"}
      open={open}
    >
      <div className="space-y-3.5 text-[15px] leading-[21px] text-[var(--fg-muted)]">
        {!ready ? (
          <p>Checking injuries, numbers and prices.</p>
        ) : n ? (
          <ul className="space-y-4">
            {check.flagged.map((c) => (
              <Flagged key={c.leg.id} c={c} moved={lineOf.get(c.leg.id)?.moved?.pick ?? null} swap={swaps.get(c.leg.id) ?? null} locked={check.stage !== "before"} onUse={then(desk.putIn)} />
            ))}
          </ul>
        ) : (
          <p className="max-w-[62ch]">{check.headline}.</p>
        )}
        {ready && check.moving ? (
          <p className="max-w-[62ch]">Already played it? Then there&apos;s nothing to fix. Numbers and prices move both ways once you&apos;re in, and you keep the ones you took.</p>
        ) : null}
        {ready && check.ifOut ? (
          <p className="max-w-[62ch]">
            {check.ifOut}{" "}
            <a className="link" href="https://www.prizepicks.com/help-center/dnps-reboots-and-ties" target="_blank" rel="noreferrer">
              PrizePicks&apos; rule
            </a>
          </p>
        ) : null}
        {ready
          ? check.unknowns.map((u) => (
              <p key={u} className="flex max-w-[62ch] gap-2">
                <CircleHelp size={16} className="mt-[3px] shrink-0 text-[var(--fg-dim)]" aria-label="Couldn't check" />
                <span>{u}</span>
              </p>
            ))
          : null}
        <div className="flex flex-wrap items-center gap-x-3 text-[14px] text-[var(--fg-dim)]">
          {ready && asOf.length ? <span>{asOf.join(", ")}</span> : null}
          <Button variant="ghost" size="sm" className="-ml-2 h-11 px-2 text-[14px]" disabled={checking || !ready} onClick={desk.checkAgain}>
            <RefreshCw size={14} className={checking ? "animate-spin" : undefined} aria-hidden /> Check again (free)
          </Button>
        </div>
      </div>
    </Fold>
  );
}

const lastName = (name: string) => name.replace(/ (jr|sr|ii|iii|iv)\.?$/i, "").split(" ").slice(-1)[0] ?? name;

function Flagged({
  c: { leg, findings },
  moved,
  swap,
  locked,
  onUse,
}: {
  c: LegCheck;
  /** The same pick at PrizePicks' new number, and the next best one to put in its place. */
  moved: Parameters<SlipDesk["putIn"]>[1] | null;
  swap: { c: Parameters<SlipDesk["putIn"]>[1]; bent: string[] } | null;
  /** The entry is in, so there's nothing left to change. */
  locked: boolean;
  onUse: SlipDesk["putIn"];
}) {
  return (
    <li>
      <h3 className="text-[16px] font-bold text-[var(--fg)]">{leg.player}</h3>
      {findings.map((f) => (
        <p key={f.kind} className="max-w-[62ch]">
          {f.text}
          {f.detail ? <span className="text-[var(--fg-dim)]"> ESPN: {f.detail}</span> : null}
        </p>
      ))}
      {locked ? null : (
        <>
          {swap ? (
            <p className="mt-1 max-w-[62ch]">
              Next best: <strong className="text-[var(--fg)]">{swap.c.player}</strong>, {plainPick(swap.c)} ({startTime(swap.c.startsAt)}). It hits about {inHundred(countedOf(swap.c))} times in 100.
              {swap.bent.includes("same_game") ? " It's in the same game as another of your picks." : ""}
            </p>
          ) : null}
          <div className="mt-2 flex flex-wrap gap-2">
            {moved ? (
              <Button variant="secondary" size="mid" className="px-4 text-[15px]" onClick={() => onUse(leg, moved)}>
                Use {pressWord(moved.side)} {moved.line}
              </Button>
            ) : null}
            {swap ? (
              <Button variant="secondary" size="mid" className="px-4 text-[15px]" onClick={() => onUse(leg, swap.c)}>
                Swap in {lastName(swap.c.player)}
              </Button>
            ) : null}
          </div>
        </>
      )}
    </li>
  );
}
