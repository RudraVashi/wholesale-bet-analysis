"use client";

import { RefreshCw } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import type { SlipLeg } from "@/lib/client/desk";
import type { GradeCheck, LegGrade } from "@/lib/client/grade";
import { clock, money, signedMoney } from "@/lib/format";
import { entryPayout, type LegResult } from "@/lib/ledger";
import { entryLabel, findEntry } from "@/lib/pricing/pickem";
import type { PayoutTable } from "@/lib/types";
import { cn } from "@/lib/utils";

export interface SlipResultsProps {
  legs: SlipLeg[];
  grades: Record<string, LegGrade>;
  due: number;
  running: boolean;
  check: GradeCheck | null;
  onCheck: () => void;
  payouts: PayoutTable;
  now: number;
  /** The entry type picked on the slip, e.g. "flex-6". */
  preferredEntry: string | null;
  /** Already logged to the ledger from this slip. */
  logged: boolean;
  /** `paid`: what the app paid per $1, when it wasn't the standard payout. */
  onLog: (entryKey: string, stake: number, results: LegResult[], paid: number | null) => void;
  onClearFinished: () => void;
  onClearAll: () => void;
  /** The Simple view's words and sizes. */
  plain?: boolean;
}

const started = (l: SlipLeg, now: number) => {
  const t = Date.parse(l.startsAt ?? "");
  return Number.isFinite(t) && t <= now;
};

/**
 * How a slip did, once its games start: each leg graded from the box score,
 * and what Flex and Power would pay. Results are free (ESPN).
 */
export function SlipResults(p: SlipResultsProps) {
  const n = p.legs.length;
  const results: LegResult[] = p.legs.map((l) => p.grades[l.id]?.result ?? "open");
  const types = (["flex", "power"] as const).filter((t) => findEntry(p.payouts, `${t}-${n}`));
  const pref = p.preferredEntry && p.preferredEntry.endsWith(`-${n}`) && types.some((t) => p.preferredEntry!.startsWith(t)) ? p.preferredEntry : null;
  const [entryKey, setEntryKey] = useState<string | null>(null);
  const key = entryKey ?? pref ?? (types[0] ? `${types[0]}-${n}` : null);
  const [stakeRaw, setStakeRaw] = useState("");
  const stake = Number(stakeRaw);
  const [paidRaw, setPaidRaw] = useState("");

  const hits = results.filter((r) => r === "hit").length;
  const misses = results.filter((r) => r === "miss").length;
  const out = results.filter((r) => r === "void" || r === "push").length;
  const open = results.filter((r) => r === "open").length;
  const playing = p.legs.filter((l, i) => results[i] === "open" && started(l, p.now)).length;
  const finishedLegs = n - open;
  const allDone = open === 0;
  const anyAlt = p.legs.some((l) => l.tier !== "standard");

  const pay = key ? entryPayout(results, key, p.payouts) : null;
  const best = key ? entryPayout(results.map((r) => (r === "open" ? "hit" : r)), key, p.payouts) : null;

  // The app pays less on odds-adjusted picks, and only the player saw by how much.
  const typed = Number(paidRaw.trim().replace(/[x×]$/i, ""));
  const paid = paidRaw.trim() !== "" && Number.isFinite(typed) && typed >= 0 && typed !== pay?.multiplier ? typed : null;
  const back = paid ?? pay?.multiplier ?? null;
  const field = p.plain ? "h-11 text-[16px]" : "h-8";

  let headline: string;
  if (allDone) headline = `${hits} of ${hits + misses} hit${out ? ` (${out} ${p.plain ? "didn't count" : "void or push"}, so it pays as a smaller entry)` : ""}`;
  else if (finishedLegs === 0) headline = playing ? `${playing} game${playing === 1 ? "" : "s"} under way; nothing ${p.plain ? "finished" : "graded"} yet` : "Waiting on the first results";
  else headline = `${hits} hit, ${misses} missed so far · ${open} still to ${playing ? "finish" : "play"}`;

  return (
    <Card>
      <CardHeader className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[16px] font-semibold">Results</span>
        <span className="flex flex-wrap items-center gap-x-2 text-[13px] text-[var(--fg-dim)]">
          {p.check ? (
            <span>
              {p.check.failed ? "Couldn't reach ESPN" : `Checked ${clock(p.check.at)}`}
              {p.check.waiting && !p.check.failed ? ` · ${p.check.waiting} not final yet` : ""}
            </span>
          ) : null}
          <Button size="sm" variant="ghost" className="px-2" disabled={p.running || p.due === 0} onClick={p.onCheck}>
            <RefreshCw size={12} className={p.running ? "animate-spin" : undefined} /> Check results · free
          </Button>
        </span>
      </CardHeader>
      <CardBody className="space-y-3 text-[14px]">
        {p.plain ? (
          <h1 className="text-[24px] font-semibold leading-tight text-[var(--fg)]">{headline}</h1>
        ) : (
          <div className="text-[20px] font-semibold leading-tight text-[var(--fg)]">{headline}</div>
        )}

        {key && pay ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {types.length > 1 ? (
              <Select className={cn("w-auto", p.plain ? "h-11 text-[15px]" : "h-8 text-[13px]")} aria-label="Entry type you played" value={key} onChange={(e) => setEntryKey(e.target.value)}>
                {types.map((t) => {
                  const e = findEntry(p.payouts, `${t}-${n}`)!;
                  return (
                    <option key={t} value={`${t}-${n}`}>
                      As a {entryLabel(e)}
                    </option>
                  );
                })}
              </Select>
            ) : null}
            {allDone ? (
              <span className={cn("text-[14px] font-medium", (pay.multiplier ?? 0) > 1 ? "text-[var(--good-text)]" : (pay.multiplier ?? 0) === 1 ? "" : "text-[var(--neg)]")}>
                Pays {pay.multiplier ? `${pay.multiplier}×` : "nothing"}
                {pay.counted !== n ? ` (as a ${pay.counted}-pick)` : ""}
              </span>
            ) : best?.multiplier ? (
              <span className="text-[var(--fg-muted)]">
                Still alive: pays <span className="num text-[var(--fg)]">{best.multiplier}×</span> if the rest hit
              </span>
            ) : (
              <span className="text-[var(--neg)]">Already lost{key.startsWith("power") ? ": one miss ends a Power play" : ": too many misses for this Flex"}</span>
            )}
          </div>
        ) : null}

        {allDone && key && pay ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
            {p.logged ? null : (
              <>
                <label className="flex items-center gap-2 text-[var(--fg-muted)]">
                  You entered $
                  <Input type="number" min={0} step="1" inputMode="decimal" className={cn(field, "w-24")} placeholder="10" value={stakeRaw} onChange={(e) => setStakeRaw(e.target.value)} />
                </label>
                {pay.multiplier ? (
                  <label className="flex items-center gap-2 text-[var(--fg-muted)]" title="Odds-adjusted picks, goblins and demons don't pay the standard amount: use what the app showed">
                    App paid
                    <Input inputMode="decimal" className={cn(field, "w-20")} placeholder={String(pay.multiplier)} value={paidRaw} onChange={(e) => setPaidRaw(e.target.value)} />×
                  </label>
                ) : null}
              </>
            )}
            {stake > 0 && back != null ? (
              <span>
                Back <span className="font-medium tabular-nums">{money(stake * back)}</span>,{" "}
                <span className={cn("font-medium tabular-nums", back > 1 ? "text-[var(--good-text)]" : back < 1 ? "text-[var(--neg)]" : "")}>{signedMoney(stake * (back - 1))}</span>
              </span>
            ) : null}
            {p.logged ? (
              <span className="text-[var(--fg-dim)]">
                {p.plain ? "Saved in your" : "Already in your"} <Link className="link" href="/ledger">{p.plain ? "results" : "ledger"}</Link>; it {p.plain ? "scores" : "grades"} itself there.
              </span>
            ) : (
              <Button size={p.plain ? "default" : "sm"} className={p.plain ? "h-11" : undefined} disabled={!(stake > 0)} onClick={() => p.onLog(key, stake, results, paid)}>
                {p.plain ? "Save to my results" : "Log result to ledger"}
              </Button>
            )}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          {finishedLegs > 0 && !allDone ? (
            <Button size={p.plain ? "default" : "sm"} variant="ghost" onClick={p.onClearFinished}>
              Clear finished {p.plain ? "picks" : "legs"}
            </Button>
          ) : null}
          {allDone ? (
            <Button size={p.plain ? "default" : "sm"} className={p.plain ? "h-11" : undefined} variant="secondary" onClick={p.onClearAll}>
              Clear slip and start a new one
            </Button>
          ) : null}
        </div>

        <p className="text-[13px] text-[var(--fg-dim)]">
          {p.plain ? "Scored" : "Graded"} from ESPN box scores once each game is over (free; NBA, NFL and NHL).{" "}
          {p.plain ? "A player who doesn't play doesn't count" : "A player who doesn't play is void"}, and the entry pays as a smaller one, the way PrizePicks
          does it.
          {anyAlt ? ` Goblin and demon ${p.plain ? "picks" : "legs"} have their own payouts, so check the app for those.` : ""}
        </p>
      </CardBody>
    </Card>
  );
}
