"use client";

import { ArrowLeft, ChevronDown, Search } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import type { AltChance } from "@/lib/alt-lines";
import { useAltLines } from "@/lib/client/alt-rows";
import { DiscountCheck } from "@/components/research/discount-check";
import { Discounts } from "@/components/research/discounts";
import { Heading, LabelKey, Panel, PricesAsOf } from "@/components/simple/parts";
import { PickRow } from "@/components/simple/pick-row";
import { useSlip } from "@/lib/client/desk";
import { useDeskLines } from "@/lib/client/desk-lines";
import { useTonight } from "@/lib/client/tonight";
import { startTime } from "@/lib/format";
import { byVerdict, inHundred, judgeAll, needInHundred, plainStat, sportName } from "@/lib/plain";
import { buildPlayerIndex, searchPlayers, type PlayerEntry } from "@/lib/players";

const matchup = (e: Pick<PlayerEntry, "league" | "team" | "opponent">) => (e.team && e.opponent ? `${e.team} vs ${e.opponent}` : sportName(e.league));

/** Is that pick any good? Search a player, and every line they have comes with the desk's answer. */
export function SimpleLookup() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const desk = useDeskLines();
  const { candidates, bars, now, ready } = desk;
  const forDiscounts = { seen: desk.cheat.data?.discounts, candidates, payouts: desk.payouts, settings: desk.settings, now };
  const { inEntry } = useTonight(desk);
  const slip = useSlip();
  const alts = useAltLines(now);
  const [query, setQuery] = useState(params.get("q") ?? "");
  const selectedId = params.get("p");
  const discount = params.get("discount") != null;

  const index = useMemo(
    () => (now ? buildPlayerIndex(candidates.filter((c) => !(Date.parse(c.startsAt ?? "") <= now)), alts.lines, []) : []),
    [candidates, alts.lines, now],
  );
  const results = useMemo(() => searchPlayers(index, query, 12), [index, query]);
  // One match needs no second tap.
  const selected = (selectedId ? index.find((e) => e.id === selectedId) : results.length === 1 ? results[0] : null) ?? null;
  const picks = useMemo(
    () => (selected ? judgeAll(selected.props.flatMap((p) => [p.over, p.under].filter((c) => c != null)), bars, now).sort(byVerdict) : []),
    [selected, bars, now],
  );

  const go = (next: { p?: string; q?: string }, replace = false) => {
    const sp = new URLSearchParams();
    if (next.p) sp.set("p", next.p);
    if (next.q) sp.set("q", next.q);
    if (discount) sp.set("discount", "1");
    const to = sp.size ? `${pathname}?${sp}` : pathname;
    if (replace) router.replace(to, { scroll: false });
    else router.push(to);
  };

  return (
    <div className="mx-auto grid max-w-[1120px] gap-x-8 gap-y-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="space-y-5">
        <div>
          <h1 className="text-[24px] font-semibold leading-tight text-[var(--fg)]">Look up a player</h1>
          <p className="mt-1 max-w-[62ch] text-[15px] leading-relaxed text-[var(--fg-muted)]">
            Got a tip, or a pick in mind? See what the desk makes of it. To make money a pick has to hit about {needInHundred(bars.trio)} times in 100 in a 3-pick, or{" "}
            {needInHundred(bars.need)} in a 2-pick.
          </p>
        </div>
        <div className="relative">
          <label htmlFor="lookup" className="sr-only">
            Player or team
          </label>
          <Search size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--fg-dim)]" aria-hidden />
          <input
            id="lookup"
            type="search"
            autoFocus={!selectedId}
            value={query}
            placeholder="Player or team, e.g. Tatum or BOS"
            onChange={(e) => {
              setQuery(e.target.value);
              go({ q: e.target.value }, true);
            }}
            className="h-12 w-full rounded-xl bg-[var(--panel)] pl-11 pr-4 text-[16px] text-[var(--fg)] placeholder:text-[var(--fg-dim)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
          />
        </div>

        {selected ? (
          <section aria-labelledby="player" className="space-y-3">
            {selectedId || results.length !== 1 ? (
              <button type="button" onClick={() => go({ q: query })} className="inline-flex h-9 items-center gap-1.5 text-[14px] text-[var(--fg-muted)] hover:text-[var(--fg)]">
                <ArrowLeft size={16} aria-hidden /> Back to the list
              </button>
            ) : null}
            <Heading note={`${matchup(selected)}, ${startTime(selected.startsAt)}`}>
              <span id="player">{selected.name}</span>
            </Heading>
            <Discounts {...forDiscounts} ready={ready} player={selected.name} />
            {picks.length ? (
              <Panel className="overflow-hidden [&>details:first-child]:border-t-0">
                {picks.map((j) => (
                  <PickRow key={j.c.propKey} judged={j} bars={bars} slip={slip} inEntry={inEntry.get(j.c.key)} unnamed />
                ))}
              </Panel>
            ) : (
              <p className="text-[15px] text-[var(--fg-muted)]">The desk has no price on this player&apos;s normal picks right now, so it can&apos;t judge them.</p>
            )}
            {picks.length ? (
              <p className="max-w-[62ch] text-[14px] leading-relaxed text-[var(--fg-dim)]">
                Each shows the likelier side, or the only one offered. The other side hits the rest of the time: if Less is 52 in 100, More is about 48.
              </p>
            ) : null}
            <DiscountCheck key={selected.id} {...forDiscounts} player={selected} open={discount} loading={!ready} />
            {selected.alts.length ? <AltList alts={selected.alts} chances={alts.chances} /> : null}
          </section>
        ) : selectedId ? (
          <p className="text-[15px] text-[var(--fg-muted)]" role="status">
            {ready && alts.ready ? "That player has no picks up right now: the game may have started, or PrizePicks pulled the line." : "Looking…"}
          </p>
        ) : query.trim() ? (
          results.length ? (
            <Panel>
              <ul className="divide-y divide-[var(--grid)]">
                {results.map((e) => (
                  <li key={e.id}>
                    <button
                      type="button"
                      onClick={() => go({ p: e.id, q: query })}
                      className="flex min-h-14 w-full flex-wrap items-center justify-between gap-x-4 gap-y-0.5 px-4 py-2.5 text-left hover:bg-[var(--panel-2)]"
                    >
                      <span className="text-[16px] font-medium text-[var(--fg)]">{e.name}</span>
                      <span className="text-[14px] text-[var(--fg-muted)]">
                        {matchup(e)}, {startTime(e.startsAt)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : ready && alts.ready ? (
            <p className="max-w-[62ch] text-[15px] leading-relaxed text-[var(--fg-muted)]">
              No one called &ldquo;{query}&rdquo; has a pick the desk can see right now. If PrizePicks shows one and the desk doesn&apos;t, there&apos;s nothing to judge it
              on, so treat it as a guess.
            </p>
          ) : (
            <p className="text-[15px] text-[var(--fg-muted)]" role="status">
              Loading players…
            </p>
          )
        ) : null}
        {selected || selectedId ? null : <DiscountCheck {...forDiscounts} player={null} open={discount} loading={!ready} />}
        <PricesAsOf desk={desk} />
      </div>
      <aside className="space-y-4">
        <LabelKey />
      </aside>
    </div>
  );
}

/** Goblins and demons: easier or harder numbers with payouts of their own. */
function AltList({ alts, chances }: { alts: PlayerEntry["alts"]; chances: Map<string, AltChance | null> }) {
  const hits = (a: PlayerEntry["alts"][number]) => {
    const c = chances.get(a.key);
    return c ? `hits about ${inHundred(c.chance)} in 100` : "no price";
  };
  return (
    <details className="group/alts rounded-xl bg-[var(--panel)] px-4 py-3.5">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[15px] font-medium text-[var(--fg)] [&::-webkit-details-marker]:hidden">
        {alts.length} goblin or demon pick{alts.length === 1 ? "" : "s"}
        <ChevronDown size={18} className="shrink-0 text-[var(--fg-dim)] transition-transform group-open/alts:rotate-180" aria-hidden />
      </summary>
      <p className="mt-2 max-w-[62ch] text-[14px] leading-relaxed text-[var(--fg-muted)]">
        Goblins are easier to hit and pay less. Demons are harder and pay more. The app doesn&apos;t share those payouts, so only you can see whether one is worth it.{" "}
        <Link className="link" href="/alts">
          More on goblins &amp; demons
        </Link>
      </p>
      <ul className="mt-3 space-y-1.5">
        {alts.map((a) => (
          <li key={a.key} className="flex flex-wrap items-baseline justify-between gap-x-4 text-[14px]">
            <span className="text-[var(--fg-muted)]">
              <span className="font-semibold text-[var(--fg)]">More</span> than {a.line} {plainStat(a.stat)}, {a.tier}
            </span>
            <span className="tabular-nums text-[var(--fg-muted)]">{hits(a)}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
