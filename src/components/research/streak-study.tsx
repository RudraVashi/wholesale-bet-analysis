"use client";

import { useState } from "react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { useStreakStudy } from "@/lib/client/streaks";
import { pct, stamp } from "@/lib/format";
import type { StreakCell } from "@/lib/streaks";
import { cn } from "@/lib/utils";

function Cell({ c }: { c: StreakCell | undefined }) {
  if (!c || c.continued == null || c.usual == null) return <td className="text-[var(--fg-dim)]">—</td>;
  const diff = (c.continued - c.usual) * 100;
  return (
    <td className="num sm:whitespace-nowrap">
      <div>
        <span className="text-[var(--fg)]">{pct(c.continued, 0)}</span>
        <span className="text-[var(--fg-dim)]"> vs {pct(c.usual, 0)} usual</span>
      </div>
      <div className="text-[12px] text-[var(--fg-dim)]">
        <span className={Math.abs(diff) < 2 ? undefined : "text-[var(--fg-muted)]"}>
          {diff >= 0 ? "+" : "−"}
          {Math.abs(diff).toFixed(1)} pts
        </span>{" "}
        · {c.events.toLocaleString()} streaks
      </div>
    </td>
  );
}

/**
 * Does a streak predict the next game? For runs of 3–6 straight overs or
 * unders, how often the next game went the same way, next to how often those
 * players went that way in all their games.
 */
export function StreakStudyCard({ league }: { league: string | null }) {
  const study = useStreakStudy();
  const [picked, setPicked] = useState<string | null>(null);
  const groups = study?.groups ?? [];
  const shown = groups.find((g) => g.league === (picked ?? league)) ?? groups[0] ?? null;

  return (
    <Card>
      <CardHeader className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-[16px] font-semibold">Do streaks predict the next game?</div>
          <div className="mt-0.5 text-[13px] text-[var(--fg-dim)]">
            After a run of straight overs or unders, how often the next game went the same way, vs how often those players went that way at all.
          </div>
        </div>
        {groups.length > 1 ? (
          <div className="flex gap-1" role="group" aria-label="League">
            {groups.map((g) => (
              <button
                key={g.league}
                type="button"
                onClick={() => setPicked(g.league)}
                aria-pressed={g.league === shown?.league}
                className={cn(
                  "h-8 rounded px-2.5 text-[13px]",
                  g.league === shown?.league ? "bg-[var(--panel-3)] text-[var(--fg)]" : "text-[var(--fg-muted)] hover:text-[var(--fg)]",
                )}
              >
                {g.league === "ALL" ? "All" : g.league}
              </button>
            ))}
          </div>
        ) : null}
      </CardHeader>
      <CardBody className="space-y-2 text-[13px]">
        {!study ? (
          <div className="text-[var(--fg-dim)]">Running the study over today&apos;s lines… (first run reads game logs, about a minute)</div>
        ) : !shown ? (
          <div className="text-[var(--fg-dim)]">No NBA, NFL or NHL lines with enough games to study yet.</div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="desk-table w-full">
                <thead>
                  <tr>
                    <th className="text-left">In a row</th>
                    <th className="text-left">After overs: next over</th>
                    <th className="text-left">After unders: next under</th>
                  </tr>
                </thead>
                <tbody>
                  {[...new Set(shown.cells.map((c) => c.k))].map((k) => (
                    <tr key={k}>
                      <td className="num whitespace-nowrap">{k}+</td>
                      <Cell c={shown.cells.find((c) => c.k === k && c.side === "over")} />
                      <Cell c={shown.cells.find((c) => c.k === k && c.side === "under")} />
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-[13px] leading-relaxed text-[var(--fg-muted)]">
              A streak doesn&apos;t make a miss &ldquo;due&rdquo;: the next game goes the streak&apos;s way about as often as that player usually does,
              sometimes a point or two more. What matters is the player&apos;s usual rate against the line and the market price, not the last five games.
            </p>
            <div className="text-[12px] text-[var(--fg-dim)]">
              {shown.lines} lines, {shown.games.toLocaleString()} games
              {study.missingPlayers ? `, ${study.missingPlayers} players not found on ESPN` : ""}. Built {stamp(study.observedAt)}. {study.note}
            </div>
          </>
        )}
      </CardBody>
    </Card>
  );
}
