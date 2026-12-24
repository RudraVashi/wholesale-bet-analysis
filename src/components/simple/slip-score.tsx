"use client";

import { RefreshCw } from "lucide-react";
import { EntryChoice } from "@/components/simple/entry-choice";
import { Headline } from "@/components/simple/parts";
import { PlayedIt } from "@/components/simple/played-it";
import { SmallLeg, Stub, Tear, Ticket, Total } from "@/components/simple/ticket";
import { Button } from "@/components/ui/button";
import { ResultBadge } from "@/components/ui/result-badge";
import { useLedger } from "@/lib/client/desk";
import type { SlipDesk } from "@/lib/client/slip-desk";
import { money, timeOfDay } from "@/lib/format";
import { entryTitle, pressWord, topPayout } from "@/lib/plain";
import { usualStake } from "@/lib/plays";
import { entryKey, findEntry } from "@/lib/pricing/pickem";
import { scoreLine, scoreTitle, slipScore } from "@/lib/slip-score";

/** How a slip is doing once its games start, each pick scored from the box score (free, ESPN). */
export function SlipScore({ desk, said, onClear }: { desk: SlipDesk; said: React.ReactNode; onClear: () => void }) {
  const { slip, graded, payouts, saved, now, board } = desk;
  const { bets } = useLedger();
  const results = slip.legs.map((l) => graded.grades[l.id]?.result ?? "open");
  const key = saved?.entryKey ?? (desk.selected ? entryKey(desk.selected.entry) : undefined);
  const entry = key ? findEntry(payouts, key) : undefined;
  const score = slipScore(results, { entryKey: key, allHitPays: saved?.allHitPays }, payouts);
  const over = score.open === 0;
  // What went on it, or $10 to go by.
  const put = saved?.stake ?? 10;
  const yours = `${saved ? "Your " : ""}${money(put, Number.isInteger(put) ? 0 : 2)}`;
  const comes = !over ? "can come back as" : saved ? "came back as" : "would have come back as";
  const { check } = graded;
  return (
    <section aria-labelledby="slip-score">
      <Headline id="slip-score" title={scoreTitle(score)}>
        {scoreLine(score, entry?.entryType === "power")}
      </Headline>
      {said}
      <Ticket className="mt-3.5 lg:mt-6" aria-label="Your slip">
        <ol>
          {slip.legs.map((l) => {
            const grade = graded.grades[l.id];
            return (
              <li key={l.id} className="mx-[18px] border-t border-[var(--grid)] py-[13px] first:border-t-0 lg:mx-[26px] lg:py-4">
                <SmallLeg
                  leg={{ ...l, press: pressWord(l.side) }}
                  now={now}
                  note={
                    grade ? (
                      <ResultBadge plain result={grade.result} actual={grade.actual} title={grade.note} className="text-[15px] font-bold" />
                    ) : (
                      <span className="text-[var(--fg-muted)]">{desk.isStarted(l) ? "Playing, or waiting on the final score" : "Not started yet"}</span>
                    )
                  }
                />
              </li>
            );
          })}
        </ol>
        <Tear />
        <Stub>
          {entry && score.pays != null ? (
            <>
              {saved ? null : <EntryChoice desk={desk} past />}
              <Total said={`As a ${entryTitle(entry)}`} label={`${yours} ${comes}`} value={money(put * score.pays)} loses={score.pays < 1} />
              <PlayedIt
                saved={saved}
                amount={usualStake(bets, 0)}
                pays={entry.entryType === "power" ? topPayout(entry) : null}
                tells={board.cheat.data?.pregame?.alerts}
                over={over}
                onSave={(amount) => desk.logResult(key!, amount, results)}
              />
            </>
          ) : null}
          {over ? (
            <Button size="big" className="w-full" onClick={onClear}>
              Clear it and start a new one
            </Button>
          ) : null}
        </Stub>
      </Ticket>
      {over ? null : (
        <div className="mt-2 flex flex-wrap items-center gap-x-3 text-[14px] text-[var(--fg-dim)]">
          {check ? <span>{check.failed ? "ESPN can't be reached for the scores right now" : `Scores checked at ${timeOfDay(check.at)}`}</span> : null}
          <Button variant="ghost" size="sm" className="-ml-2 h-11 px-2 text-[14px]" disabled={graded.running || graded.due === 0} onClick={graded.checkNow}>
            <RefreshCw size={14} className={graded.running ? "animate-spin" : undefined} aria-hidden /> Check again (free)
          </Button>
        </div>
      )}
    </section>
  );
}
