"use client";

import { Check, Plus, RefreshCw, X } from "lucide-react";
import { useId, useState } from "react";
import { Chips } from "@/components/simple/chips";
import { Panel } from "@/components/simple/parts";
import { FIELD, PayoutCheck } from "@/components/simple/payout-check";
import { VerdictChip } from "@/components/simple/verdict";
import { Button } from "@/components/ui/button";
import { FloatingBar } from "@/components/ui/floating-bar";
import type { AltTier } from "@/lib/alt-lines";
import { mayNotPlay } from "@/lib/availability";
import { marketOf, useAltRows, type AltRow } from "@/lib/client/alt-rows";
import { MAX_LEGS, useSettings } from "@/lib/client/desk";
import { startTime, timeOfDay } from "@/lib/format";
import { parsePayout } from "@/lib/gamelines";
import { normName } from "@/lib/pick";
import { allHit, marginFor, often, plainStat, sportName } from "@/lib/plain";
import { cn } from "@/lib/utils";

/** How many to show before "Show more". */
const PAGE = 15;

/** Goblins and demons in plain words: how often each hits, and what a group of them has to pay. */
export function SimpleAlts() {
  const { lines, league, leagues, setLeague, rows, findPlayer, ready, sheetAsOf, checking, checkAgain } = useAltRows();
  const { settings } = useSettings();
  const [tier, setTier] = useState<"all" | AltTier>("all");
  const [query, setQuery] = useState("");
  const [many, setMany] = useState(PAGE);
  const [raw, setRaw] = useState("");
  // Kept with their row, so picks from another sport stay put when you switch.
  const [chosen, setChosen] = useState<AltRow[]>([]);
  const search = useId();

  const q = normName(query);
  const inTier = rows.filter((x) => (tier === "all" || x.l.tier === tier) && (!q || normName(x.l.player).includes(q)));
  const priced = inTier.filter((x) => marketOf(x) != null).sort((a, b) => marketOf(b)! - marketOf(a)!);
  const unpriced = inTier.length - priced.length;

  const now = new Map(rows.map((x) => [x.l.key, x]));
  const picks = chosen.map((x) => now.get(x.l.key) ?? x).filter((x) => marketOf(x) != null);
  const has = (key: string) => picks.some((x) => x.l.key === key);
  const pAll = picks.reduce((p, x) => p * marketOf(x)!, 1);
  const sameGame = new Set(picks.map((x) => x.l.gameKey)).size < picks.length;
  const toggle = (x: AltRow) => setChosen((c) => (c.some((y) => y.l.key === x.l.key) ? c.filter((y) => y.l.key !== x.l.key) : c.length >= MAX_LEGS ? c : [...c, x]));

  return (
    <div className="mx-auto grid max-w-[1120px] items-start gap-x-8 gap-y-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-5">
        <div>
          <h1 className="text-[24px] font-semibold leading-tight text-[var(--fg)]">Goblins &amp; demons</h1>
          <p className="mt-1 max-w-[62ch] text-[15px] leading-relaxed text-[var(--fg-muted)]">
            A <span className="font-medium text-[var(--fg)]">goblin</span> is an easier number that pays less. A <span className="font-medium text-[var(--fg)]">demon</span> is a
            harder one that pays more. PrizePicks doesn&apos;t share those payouts, so choose the ones you like here and the desk tells you what the app has to pay.
          </p>
        </div>

        <div className="space-y-3">
          {leagues.length > 1 ? (
            <Chips
              label="Sport"
              options={leagues.map((l) => ({ id: l, label: sportName(l) }))}
              value={league}
              onChange={(l) => {
                setLeague(l);
                setMany(PAGE);
              }}
            />
          ) : null}
          <Chips
            label="Goblins or demons"
            options={[
              { id: "all", label: "Both" },
              { id: "goblin", label: "Goblins" },
              { id: "demon", label: "Demons" },
            ]}
            value={tier}
            onChange={(t) => {
              setTier(t);
              setMany(PAGE);
            }}
          />
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <label htmlFor={search} className="sr-only">
              Find a player
            </label>
            <input id={search} type="search" className={cn(FIELD, "w-full sm:w-64")} placeholder="Find a player" value={query} onChange={(e) => setQuery(e.target.value)} />
            <span className="flex items-center gap-x-2 text-[13px] text-[var(--fg-dim)]">
              {sheetAsOf ? `Prices from ${timeOfDay(sheetAsOf)}` : null}
              <Button variant="ghost" size="sm" className="h-9 px-2 text-[13px]" disabled={checking} onClick={checkAgain}>
                <RefreshCw size={14} className={checking ? "animate-spin" : undefined} aria-hidden /> Check again (free)
              </Button>
            </span>
          </div>
        </div>

        {!ready ? (
          <p className="text-[15px] text-[var(--fg-muted)]" role="status">
            Loading…
          </p>
        ) : priced.length === 0 ? (
          <p className="text-[15px] leading-relaxed text-[var(--fg-muted)]">
            {lines.length === 0
              ? "No goblins or demons right now. They usually show up on game day."
              : q
                ? `No ${tier === "all" ? "goblins or demons" : `${tier}s`} for “${query.trim()}” with a price.`
                : "None of these has a price, so there's no telling how often they hit."}
          </p>
        ) : (
          <Panel className="overflow-hidden">
            <ul className="divide-y divide-[var(--grid)]">
              {priced.slice(0, many).map((x) => (
                <AltItem key={x.l.key} row={x} on={has(x.l.key)} full={picks.length >= MAX_LEGS} sits={mayNotPlay(findPlayer(x.l))} onToggle={() => toggle(x)} />
              ))}
            </ul>
            {priced.length > many ? (
              <button type="button" onClick={() => setMany((m) => m + 3 * PAGE)} className="h-12 w-full border-t border-[var(--grid)] text-[15px] text-[var(--fg-muted)] hover:bg-[var(--panel-2)] hover:text-[var(--fg)]">
                Show more ({priced.length - many} left)
              </button>
            ) : null}
          </Panel>
        )}
        {ready && unpriced && priced.length ? (
          <p className="text-[14px] leading-relaxed text-[var(--fg-dim)]">
            {unpriced} more {unpriced === 1 ? "isn't" : "aren't"} listed: there&apos;s no price to go by, so there&apos;s no telling how often {unpriced === 1 ? "it hits" : "they hit"}.
          </p>
        ) : null}
      </div>

      <div id="alt-picks" className="min-w-0 scroll-mt-20 lg:sticky lg:top-20">
        <Panel className="px-4 py-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[16px] font-semibold text-[var(--fg)]">What should they pay?</h2>
            {picks.length ? (
              <Button variant="ghost" size="sm" className="-mr-2 h-9 px-2 text-[13px]" onClick={() => setChosen([])}>
                Clear
              </Button>
            ) : null}
          </div>
          {picks.length === 0 ? (
            <p className="mt-1 text-[15px] leading-relaxed text-[var(--fg-muted)]">
              Tap two or more. You&apos;ll see how often they all hit, and the least the app has to pay for them to be worth playing.
            </p>
          ) : (
            <>
              <ul className="mt-1.5 divide-y divide-[var(--grid)]">
                {picks.map((x) => (
                  <li key={x.l.key} className="flex items-center gap-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="text-[15px] leading-snug text-[var(--fg)]">{x.l.player}</div>
                      <div className="text-[14px] leading-snug text-[var(--fg-muted)]">
                        More than {x.l.line} {plainStat(x.l.stat)}
                      </div>
                      {mayNotPlay(findPlayer(x.l)) ? <VerdictChip verdict="sit" className="mt-1" /> : null}
                    </div>
                    <Often p={marketOf(x)!} />
                    <Button variant="ghost" size="icon" className="-mr-2 h-10 w-10 shrink-0" aria-label={`Remove ${x.l.player}`} onClick={() => toggle(x)}>
                      <X size={16} />
                    </Button>
                  </li>
                ))}
              </ul>
              <div className="border-t border-[var(--grid)] pt-4">
                {picks.length === 1 ? (
                  <p className="text-[15px] leading-relaxed text-[var(--fg-muted)]">Add at least one more: PrizePicks needs two or more picks in an entry.</p>
                ) : (
                  <PayoutCheck
                    n={picks.length}
                    pAll={pAll}
                    minEv={marginFor(picks.length, settings.minEv)}
                    raw={raw}
                    onRaw={setRaw}
                    payout={parsePayout(raw)}
                    placeholder="As a Power Play, e.g. 2.2x"
                    rough={sameGame ? "Some of these are in the same game, so they tend to win or lose together and this is only rough." : null}
                  />
                )}
              </div>
            </>
          )}
        </Panel>
      </div>
      {picks.length ? (
        <FloatingBar targetId="alt-picks" action="Open">
          {picks.length} pick{picks.length === 1 ? "" : "s"}
          {picks.length > 1 ? <span className="block text-[var(--fg-muted)]">{`${allHit(picks.length)} ${often(pAll)}`}</span> : null}
        </FloatingBar>
      ) : null}
    </div>
  );
}

const Often = ({ p }: { p: number }) => (
  <span className="shrink-0 whitespace-nowrap text-[14px] tabular-nums text-[var(--fg-muted)]">
    <span className="font-medium text-[var(--fg)]">{Math.round(p * 100)}</span> in 100
  </span>
);

function AltItem({ row, on, full, sits, onToggle }: { row: AltRow; on: boolean; full: boolean; sits: boolean; onToggle: () => void }) {
  const { l } = row;
  return (
    <li>
      <button
        type="button"
        aria-pressed={on}
        disabled={full && !on}
        onClick={onToggle}
        className={cn("flex w-full items-center gap-3 px-4 py-3 text-left transition-colors disabled:opacity-50", on ? "bg-[var(--accent)]/12" : "hover:bg-[var(--panel-2)]")}
      >
        {on ? <Check size={18} className="shrink-0 text-[var(--accent)]" aria-hidden /> : <Plus size={18} className="shrink-0 text-[var(--fg-dim)]" aria-hidden />}
        <span className="min-w-0 flex-1">
          <span className="block text-[16px] font-medium leading-snug text-[var(--fg)]">{l.player}</span>
          <span className="block text-[15px] leading-snug text-[var(--fg-muted)]">
            <span className="font-semibold text-[var(--fg)]">More</span> than {l.line} {plainStat(l.stat)}
          </span>
          <span className="block text-[13px] text-[var(--fg-dim)]">
            {l.tier === "goblin" ? "Goblin" : "Demon"}, {l.team && l.opponent ? `${l.team} vs ${l.opponent}, ` : ""}
            {startTime(l.startsAt)}
          </span>
          {sits ? <VerdictChip verdict="sit" className="mt-1.5" /> : null}
        </span>
        <Often p={marketOf(row)!} />
      </button>
    </li>
  );
}
