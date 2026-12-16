"use client";

import { ChevronDown, ChevronRight, Plus, RefreshCw, Check, X } from "lucide-react";
import { Fragment, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { chip } from "@/components/ui/chip";
import { PageHead } from "@/components/ui/page-head";
import { FloatingBar } from "@/components/ui/floating-bar";
import { SitPill } from "@/components/research/sit-pill";
import { StreakStudyCard } from "@/components/research/streak-study";
import { Select } from "@/components/ui/select";
import { StatusPill } from "@/components/ui/status";
import { Term } from "@/components/ui/term";
import type { AltTier } from "@/lib/alt-lines";
import { UNUSED_WHY } from "@/lib/cheat-sheet";
import { marketOf, useAltRows, type AltRow as Row } from "@/lib/client/alt-rows";
import { useStreakStudy } from "@/lib/client/streaks";
import { ago, ageSeconds, lineFreshness, pct, startTime } from "@/lib/format";
import { spreadFor } from "@/lib/pricing/move";
import { researchNotes } from "@/lib/research";
import { bookLabel } from "@/lib/types";
import { cn } from "@/lib/utils";
import { GameContext, hitText, recentText, Strip, streakSentence } from "@/components/research/player-history";
import { usePlayerContext } from "@/lib/client/context";

const MINUTES_LABEL: Record<string, string> = { NBA: "Minutes", NHL: "Ice time" };
type SortKey = "desk" | "history" | "market" | "gap";

const marketCell = (x: Pick<Row, "l" | "desk">) => {
  const m = marketOf(x);
  return m == null ? "—" : `${x.desk!.from === "implied" ? "≈" : ""}${pct(m, 0)}`;
};
const labels = (books: string[]) => books.map(bookLabel).join(", ");

/** Where a row's market chance comes from, in one sentence. */
function priceSource({ l, desk }: Pick<Row, "l" | "desk">): string {
  if (desk?.from === "market") {
    if (l.basis === "sheet") return `Only the free cheat sheet prices it (${labels(l.books) || "books not named"}).`;
    return l.moved && l.number != null ? `Moved here from the books' ${l.number}: ${labels(l.books)}.` : `Priced by ${labels(l.books)}.`;
  }
  // A price the line does have can still be turned down: here, or by the server.
  const why = l.market != null ? UNUSED_WHY.order : l.unused ? UNUSED_WHY[l.unused] : "No book prices this line.";
  if (desk?.from === "implied" && desk.anchor) {
    return `${why} It's read off the ${desk.anchor.line} line instead (${pct(desk.anchor.over, 0)} More, ${labels(desk.anchor.books)}).`;
  }
  return `${why} There's no other line to read it off.`;
}

/** The research behind one line: reasons for and against, averages, and how the chance is built. */
function AltDetail({ row: { l, r, error, desk }, notes, minutesLabel }: { row: Row; notes: { good: string[]; bad: string[] } | null; minutesLabel: string }) {
  const study = useStreakStudy(r != null);
  const ctx = usePlayerContext({ league: l.league, player: l.player, team: l.team, opponent: l.opponent, startsAt: l.startsAt });
  if (!r) {
    return (
      <div className="space-y-2 py-2 text-[13px] text-[var(--fg-muted)]">
        <GameContext ctx={ctx} />
        <div>
          {error ?? "Reading logs…"} {priceSource({ l, desk })}
        </div>
      </div>
    );
  }
  const streaky = r.streak != null && r.streak.mark !== "push" && r.streak.length >= 3;
  const good = notes?.good ?? [];
  const bad = notes?.bad ?? [];
  return (
    <div className="grid gap-4 py-2 text-[13px] leading-relaxed md:grid-cols-3">
      <GameContext ctx={ctx} className="md:col-span-3" />
      <div className="space-y-1">
        <div className="font-medium text-[var(--fg)]">For</div>
        {good.length ? good.map((s) => <div key={s} className="text-[var(--fg-muted)]">+ {s}</div>) : <div className="text-[var(--fg-dim)]">Nothing stands out.</div>}
        <div className="pt-1 font-medium text-[var(--fg)]">Against</div>
        {bad.length ? bad.map((s) => <div key={s} className="text-[var(--fg-muted)]">− {s}</div>) : <div className="text-[var(--fg-dim)]">Nothing stands out.</div>}
        {streaky && r.streak ? (
          <>
            <div className="pt-1 font-medium text-[var(--fg)]">Streak check</div>
            <div className="text-[var(--fg-muted)]">
              {
                streakSentence(study, l.league, { side: r.streak.mark === "hit" ? "over" : "under", length: r.streak.length }, "over").text
              }
            </div>
          </>
        ) : null}
      </div>
      <div className="space-y-1 text-[var(--fg-muted)]">
        <div className="font-medium text-[var(--fg)]">Averages</div>
        <div className="num">
          Last 10 {r.avg.last10?.toFixed(1) ?? "—"} · {r.thisSeason.label ?? "this season"} {r.avg.thisSeason?.toFixed(1) ?? "—"} · two seasons{" "}
          {r.avg.twoSeasons?.toFixed(1) ?? "—"} (line {l.line})
        </div>
        <div className="num">Last 10, newest first: {r.last10Values.join(", ") || "—"}</div>
        <div className="num">
          {r.lastSeason.label ?? "Last season"}: {hitText(r.lastSeason)} over
        </div>
        <div className="num">
          Home {hitText(r.venue.home)} · away {hitText(r.venue.away)} over
          {ctx?.venue === "home" || ctx?.venue === "away" ? ` (tonight: ${ctx.venue})` : ""}
        </div>
        {r.h2h.values.length ? (
          <div className="num">
            vs {r.h2h.opp}: {r.h2h.values.join(", ")} ({hitText(r.h2h)} over)
          </div>
        ) : (
          <div>No games vs {r.h2h.opp || "this opponent"} in the last two seasons.</div>
        )}
        {r.minutes.last5 != null ? (
          <div className="num">
            {minutesLabel}: {r.minutes.last5.toFixed(1)} last 5 · {r.minutes.season?.toFixed(1) ?? "—"} this season
          </div>
        ) : null}
        <div>
          {r.restDays != null ? `${r.restDays} day${r.restDays === 1 ? "" : "s"} since the last game` : "Rest unknown"} · {r.games} games of history
        </div>
      </div>
      <div className="space-y-1 text-[var(--fg-muted)]">
        <div className="font-medium text-[var(--fg)]">Where the chance comes from</div>
        {!desk ? (
          <div>No chance to show. {priceSource({ l, desk })}</div>
        ) : desk.from !== "history" ? (
          <>
            <div>
              Desk{" "}
              <span className="num text-[var(--fg)]">
                {desk.from === "implied" ? "≈" : ""}
                {pct(desk.chance, 1)}
              </span>
              . {priceSource({ l, desk })}
              {!l.moved && desk.from !== "implied"
                ? ""
                : spreadFor(l.league, l.stat)
                  ? " The move uses how far players usually land from their average in this stat."
                  : " The move uses how far this player's own games land from their average."}
            </div>
            <div>
              History <span className="num text-[var(--fg)]">{pct(r.history, 1)}</span> is here to compare, and isn&apos;t counted: the books already know it,
              and on 78 finished NBA games adding it to their price made it no more accurate.
            </div>
          </>
        ) : (
          <div>
            Desk <span className="num text-[var(--fg)]">{pct(desk.chance, 1)}</span>, from history alone. {priceSource({ l, desk })} That&apos;s weaker evidence:
            logs can&apos;t see injuries, a new role or tonight&apos;s matchup.
          </div>
        )}
        <div>
          History blends the player&apos;s stat curve (recent average and spread, scaled to recent minutes) with the share of games over the line, recent games
          counting most.
        </div>
      </div>
    </div>
  );
}

export function AltsView() {
  const { lines, league, leagues, setLeague, rows, rl, players, logs, findPlayer, ready, now, sheetAsOf, checking, checkAgain } = useAltRows();
  const [tier, setTier] = useState<"all" | AltTier>("all");
  const [sort, setSort] = useState<SortKey>("desk");
  const [open, setOpen] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);

  const shown = rows
    .filter((x) => tier === "all" || x.l.tier === tier)
    .sort((a, b) => {
      // Lines with no price go after the priced ones: their chance is history alone.
      const v = (x: Row) =>
        sort === "desk"
          ? x.desk && x.desk.chance - (x.desk.from === "history" ? 1 : 0)
          : sort === "history"
            ? (x.r?.history ?? null)
            : sort === "market"
              ? marketOf(x)
              : x.r?.history != null && marketOf(x) != null
                ? x.r.history - marketOf(x)!
                : null;
      return (v(b) ?? -2) - (v(a) ?? -2);
    });

  const all = new Map(rows.map((x) => [x.l.key, x]));
  const picks = chosen.map((k) => all.get(k)).filter((x): x is Row => Boolean(x && x.desk != null));
  const hitAll = picks.reduce((p, x) => p * x.desk!.chance, 1);
  const unpriced = picks.filter((x) => x.desk!.from === "history").length;
  const sameGame = new Set(picks.map((x) => x.l.gameKey)).size < picks.length;
  const toggle = (k: string) => setChosen((c) => (c.includes(k) ? c.filter((x) => x !== k) : c.length >= 6 ? c : [...c, k]));

  const found = logs.data ? [...logs.data.byName.values()].filter((r) => !("error" in r)).length : 0;
  const sheetAge = now && sheetAsOf ? ageSeconds(sheetAsOf, now) : null;
  const minutesLabel = MINUTES_LABEL[league] ?? "Minutes";

  return (
    <div className="space-y-4">
      <PageHead title="Goblins & demons">
        A <span className="text-[var(--fg)]">goblin</span> is an easier number that pays less; a <span className="text-[var(--fg)]">demon</span> is a harder one
        that pays more. PrizePicks doesn&apos;t publish what they pay, so pick your lines and the desk tells you the payout that makes them worth it.
      </PageHead>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Sport">
          {leagues.map((l) => (
            <button
              key={l}
              role="tab"
              aria-selected={l === league}
              onClick={() => {
                setLeague(l);
                setOpen(null);
              }}
              className={chip(l === league)}
            >
              {l} <span className="text-[var(--fg-dim)]">{lines.filter((x) => x.league === l).length}</span>
            </button>
          ))}
        </div>
        <Select className="h-9 w-auto md:h-8 text-[13px]" aria-label="Tier" value={tier} onChange={(e) => setTier(e.target.value as typeof tier)}>
          <option value="all">Goblins and demons</option>
          <option value="goblin">Goblins only</option>
          <option value="demon">Demons only</option>
        </Select>
        <Select className="h-9 w-auto md:h-8 text-[13px]" aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
          <option value="desk">Most likely first</option>
          <option value="history">Best history first</option>
          <option value="market">Market favorite first</option>
          <option value="gap">History beats market most</option>
        </Select>
        <div className="ml-auto flex flex-wrap items-center gap-3 text-[12px] text-[var(--fg-dim)]">
          <StatusPill state={lineFreshness(sheetAge)} label={`Cheat sheet prices ${ago(sheetAge)}`} />
          {rl ? (
            <StatusPill
              state={logs.error ? "stale" : logs.loading && !logs.data ? "aging" : "fresh"}
              label={logs.error ? "ESPN logs unavailable" : logs.loading && !logs.data ? "Reading ESPN logs…" : `ESPN logs · ${found}/${players.length} players`}
              title={logs.error ?? undefined}
            />
          ) : null}
          <Button
            size="sm"
            variant="ghost"
            className="px-2"
            disabled={checking}
            onClick={checkAgain}
          >
            <RefreshCw size={12} className={checking ? "animate-spin" : undefined} /> Check again · free
          </Button>
        </div>
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Card className="min-w-0">
          {!ready ? (
            <CardBody className="text-[14px] text-[var(--fg-dim)]">Loading lines…</CardBody>
          ) : lines.length === 0 ? (
            <CardBody className="text-[14px] text-[var(--fg-muted)]">
              No goblin or demon lines yet. They come from your saved boards and the free cheat sheet; check again in a few minutes.
            </CardBody>
          ) : (
            <>
            {/* Phone: one card per line */}
            <ul className="divide-y divide-[var(--grid)] md:hidden">
              {shown.map(({ l, r, error, desk }) => {
                const isOpen = open === l.key;
                const sel = chosen.includes(l.key);
                const notes = r ? researchNotes(r, l.line, marketOf({ desk }), minutesLabel) : null;
                return (
                  <li key={l.key}>
                    <div className="px-3 py-3">
                      <button type="button" className="flex w-full items-start justify-between gap-3 text-left" onClick={() => setOpen(isOpen ? null : l.key)} aria-expanded={isOpen}>
                        <span className="min-w-0">
                          <span className="block truncate text-[14px] text-[var(--fg)]">{l.player}</span>
                          <span className="num block text-[13px] text-[var(--fg-muted)]">
                            More {l.line} {l.stat} <Badge tone={l.tier === "demon" ? "accent" : "muted"}>{l.tier}</Badge>
                          </span>
                          <span className="block text-[12px] text-[var(--fg-dim)]">
                            {l.team ?? "?"} vs {l.opponent ?? "?"} · {startTime(l.startsAt)}
                          </span>
                          <SitPill who={findPlayer(l)} startsAt={l.startsAt} />
                        </span>
                        <span className="shrink-0 text-right">
                          <span className="num block text-[22px] font-semibold leading-tight text-[var(--fg)]">{pct(desk?.chance, 0)}</span>
                          <span className="block text-[12px] text-[var(--fg-dim)]">{desk?.from === "history" ? "history only" : "desk chance"}</span>
                        </span>
                      </button>
                      <div className="mt-2 grid grid-cols-4 gap-2 text-[12px]">
                        {[
                          ["Market", marketCell({ l, desk })],
                          ["History", error ? "—" : pct(r?.history, 0)],
                          [r?.thisSeason.label ?? "Season", r ? hitText(r.thisSeason) : "—"],
                          [r?.h2h.opp ? `vs ${r.h2h.opp}` : "H2H", r ? hitText(r.h2h) : "—"],
                        ].map(([k, v]) => (
                          <div key={k}>
                            <div className="text-[var(--fg-dim)]">{k}</div>
                            <div className="num text-[13px] text-[var(--fg)]">{v}</div>
                          </div>
                        ))}
                      </div>
                      {r && r.last10.length ? (
                        <div className="mt-2 flex items-center gap-1.5 text-[12px] text-[var(--fg-muted)]">
                          <Strip marks={r.last10} values={r.last10Values} />
                          <span className="num">
                            {recentText(r.last10)} last 10
                          </span>
                        </div>
                      ) : error ? (
                        <div className="mt-2 text-[12px] text-[var(--fg-dim)]">{error}</div>
                      ) : null}
                      {notes?.good[0] ? <div className="mt-1 text-[12px] text-[var(--good-text)]">{notes.good[0]}</div> : null}
                      <div className="mt-2 flex items-center gap-2">
                        <button
                          type="button"
                          disabled={desk == null}
                          onClick={() => toggle(l.key)}
                          aria-pressed={sel}
                          className={cn(
                            "flex h-10 flex-1 items-center justify-center gap-1.5 rounded-md border text-[14px] disabled:opacity-40",
                            sel ? "border-[var(--accent)] bg-[var(--accent)] text-white" : "border-[var(--border)] text-[var(--fg-muted)] active:bg-[var(--panel-2)]",
                          )}
                        >
                          {sel ? <Check size={13} /> : <Plus size={13} />}
                          {sel ? "In your picks" : "Add to picks"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setOpen(isOpen ? null : l.key)}
                          aria-label={isOpen ? "Hide research" : "Show research"}
                          aria-expanded={isOpen}
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-[var(--border)] text-[var(--fg-dim)]"
                        >
                          {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                        </button>
                      </div>
                    </div>
                    {isOpen ? (
                      <div className="bg-[var(--panel-2)] px-3 py-2">
                        <AltDetail row={{ l, r, error, desk }} notes={notes} minutesLabel={minutesLabel} />
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
            <div className="hidden overflow-x-auto md:block">
              <table className="desk-table">
                <thead>
                  <tr>
                    <th aria-label="Expand" />
                    <th>Pick</th>
                    <th className="r">
                      <Term text="How often the sportsbooks' prices say this hits. Past games alone are used only when no book prices the stat.">Desk chance</Term>
                    </th>
                    <th className="r">
                      <Term text="The books' chance with their cut taken out, at this number or moved to it. The small number after it is how many books price it. ≈ means it's read off another line they price.">Market</Term>
                    </th>
                    <th className="r">
                      <Term text="The player's last two seasons, recent games counting most. Here to compare; the desk doesn't count it.">History</Term>
                    </th>
                    <th>Last 10</th>
                    <th className="r">This season</th>
                    <th aria-label="Add" className="sticky right-0 bg-[var(--panel)]" />
                  </tr>
                </thead>
                <tbody>
                  {shown.map(({ l, r, error, desk }) => {
                    const isOpen = open === l.key;
                    const sel = chosen.includes(l.key);
                    const notes = r ? researchNotes(r, l.line, marketOf({ desk }), minutesLabel) : null;
                    return (
                      <Fragment key={l.key}>
                        <tr>
                          <td className="w-6">
                            <button className="text-[var(--fg-dim)]" aria-label={isOpen ? "Collapse" : "Expand"} aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : l.key)}>
                              {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                            </button>
                          </td>
                          <td className="min-w-[260px]">
                            <div>
                              <span className="font-medium text-[var(--fg)]">{l.player}</span>{" "}
                              <span className="num text-[var(--fg-muted)]">
                                More {l.line} {l.stat}
                              </span>{" "}
                              <Badge tone={l.tier === "demon" ? "accent" : "muted"}>{l.tier}</Badge>
                              <SitPill who={findPlayer(l)} startsAt={l.startsAt} className="ml-1.5" />
                            </div>
                            <div className="text-[12px] text-[var(--fg-dim)]">
                              {l.team ?? "?"} vs {l.opponent ?? "?"} · {startTime(l.startsAt)}
                              {notes?.good[0] ? <span className="text-[var(--good-text)]"> · {notes.good[0]}</span> : null}
                            </div>
                          </td>
                          <td className="r num text-[16px] font-semibold text-[var(--fg)]">
                            {pct(desk?.chance, 0)}
                            {desk?.from === "history" ? <div className="text-[12px] font-normal text-[var(--fg-dim)]">history only</div> : null}
                          </td>
                          <td className="r num" title={priceSource({ l, desk })}>
                            {marketCell({ l, desk })}
                            {desk?.from === "market" && l.books.length ? <span className="text-[12px] text-[var(--fg-dim)]"> ·{l.books.length}</span> : null}
                          </td>
                          <td className="r num">{error ? <span className="text-[12px] text-[var(--fg-dim)]">{error}</span> : pct(r?.history, 0)}</td>
                          <td className="whitespace-nowrap">
                            {r && r.last10.length ? (
                              <span className="inline-flex items-center gap-1.5">
                                <Strip marks={r.last10} values={r.last10Values} />
                                <span className="num text-[12px] text-[var(--fg-muted)]">
                                  {recentText(r.last10)}
                                </span>
                              </span>
                            ) : (
                              <span className="text-[var(--fg-dim)]">—</span>
                            )}
                          </td>
                          <td className="r num">{r ? hitText(r.thisSeason) : "—"}</td>
                          <td className="sticky right-0 bg-[var(--panel)]">
                            <button
                              type="button"
                              disabled={desk == null}
                              onClick={() => toggle(l.key)}
                              aria-pressed={sel}
                              aria-label={sel ? `Remove ${l.player}` : `Add ${l.player}`}
                              className={cn(
                                "flex h-8 w-8 items-center justify-center rounded-lg disabled:opacity-40",
                                sel ? "bg-[var(--accent-strong)] text-[var(--accent-fg)]" : "bg-[var(--panel-3)] text-[var(--fg)] hover:brightness-125",
                              )}
                            >
                              {sel ? <Check size={14} /> : <Plus size={14} />}
                            </button>
                          </td>
                        </tr>
                        {isOpen ? (
                          <tr>
                            <td colSpan={8} className="bg-[var(--panel-2)]">
                              <div className="sticky left-0 w-[min(calc(100vw-5rem),72rem)]">
                                <AltDetail row={{ l, r, error, desk }} notes={notes} minutesLabel={minutesLabel} />
                              </div>
                            </td>
                          </tr>
                        ) : null}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            </>
          )}
        </Card>

        <div id="your-picks" className="scroll-mt-16 xl:sticky xl:top-16">
          <Card>
            <CardHeader className="flex items-center justify-between gap-2">
              <div>
                <div className="text-[16px] font-semibold">Your picks</div>
                <div className="text-[12px] text-[var(--fg-dim)]">{picks.length === 0 ? "Tap + on up to 6 lines" : `${picks.length} of 6`}</div>
              </div>
              {picks.length ? (
                <Button size="sm" variant="ghost" onClick={() => setChosen([])}>
                  Clear
                </Button>
              ) : null}
            </CardHeader>
            <CardBody className="space-y-3">
              {picks.length === 0 ? (
                <p className="text-[13px] leading-relaxed text-[var(--fg-muted)]">
                  Add the lines you&apos;re thinking of playing. The desk multiplies their chances and tells you the smallest Power payout that makes the entry
                  worth it, so you can check it against what PrizePicks shows.
                </p>
              ) : (
                <>
                  <ul className="space-y-1.5">
                    {picks.map((x) => (
                      <li key={x.l.key} className="flex items-center justify-between gap-2 text-[13px]">
                        <span className="min-w-0">
                          <span className="block truncate">
                            {x.l.player} <span className="num text-[var(--fg-muted)]">More {x.l.line} {x.l.stat}</span>
                          </span>
                          <SitPill who={findPlayer(x.l)} startsAt={x.l.startsAt} />
                        </span>
                        <span className="flex items-center gap-2">
                          <span className="num text-[var(--fg)]">{pct(x.desk?.chance, 0)}</span>
                          <button className="text-[var(--fg-dim)] hover:text-[var(--fg)]" onClick={() => toggle(x.l.key)} aria-label={`Remove ${x.l.player}`}>
                            <X size={13} />
                          </button>
                        </span>
                      </li>
                    ))}
                  </ul>
                  <div className="border-t border-[var(--border)] pt-3">
                    <div className="text-[12px] text-[var(--fg-dim)]">Chance all {picks.length} hit</div>
                    <div className="text-[28px] font-semibold leading-none text-[var(--fg)]">{pct(hitAll, hitAll < 0.1 ? 1 : 0)}</div>
                    <div className="mt-1 text-[12px] text-[var(--fg-dim)]">about 1 in {(1 / hitAll).toFixed(1)}</div>
                  </div>
                  {picks.length >= 2 ? (
                    <p className="text-[13px] leading-relaxed text-[var(--fg-muted)]">
                      As a {picks.length}-pick Power play it&apos;s worth it if PrizePicks shows at least{" "}
                      <span className="num text-[var(--fg)]">{(1 / hitAll).toFixed(2)}×</span>. Less than that and the payout is under the odds.
                    </p>
                  ) : (
                    <p className="text-[13px] text-[var(--fg-muted)]">Add at least one more: PrizePicks entries need two picks or more.</p>
                  )}
                  {sameGame ? (
                    <p className="text-[13px] text-[var(--fg-dim)]">Two of these are in the same game, so they move together and the chance above is only rough.</p>
                  ) : null}
                  {unpriced ? (
                    <p className="text-[13px] text-[var(--fg-dim)]">
                      {unpriced === 1 ? "One of these has" : `${unpriced} of these have`} no book price, only the player&apos;s history, so the chance above is
                      only rough.
                    </p>
                  ) : null}
                </>
              )}
            </CardBody>
          </Card>
        </div>
      </div>

      {picks.length > 0 ? (
        <FloatingBar targetId="your-picks">
          <span className="num">{picks.length}</span> pick{picks.length === 1 ? "" : "s"} · all hit <span className="num font-semibold">{pct(hitAll, 0)}</span>
          {picks.length >= 2 ? (
            <>
              {" "}· worth it at <span className="num font-semibold">{(1 / hitAll).toFixed(2)}×</span>+
            </>
          ) : null}
        </FloatingBar>
      ) : null}

      <StreakStudyCard league={rl} />

      <div className="grid gap-3 text-[13px] leading-relaxed text-[var(--fg-muted)] md:grid-cols-3">
        <p>
          <span className="text-[var(--fg)]">Desk chance</span> is the books&apos;, with their cut taken out: their price for that number, or for the
          number they hang moved to it. When none of them is on the line the desk reads it off another line priced for the same player and stat (shown with
          ≈). With no price at all it&apos;s history alone, marked &ldquo;history only&rdquo; and listed last. Polymarket&apos;s prices don&apos;t count, since
          almost nobody trades player props there, and neither does one that would make an easier number less likely than a harder one.
        </p>
        <p>
          <span className="text-[var(--fg)]">History</span> uses every regular-season and playoff game from this season and last (ESPN, free). It isn&apos;t
          mixed into a price any more: on 78 finished NBA games that made the price no more accurate. Head-to-head is a handful of games, mostly noise.
        </p>
        <p>
          <span className="text-[var(--fg)]">What history can&apos;t see:</span> injuries, a new role, a teammate back from injury, tonight&apos;s pace.
          When history and the market disagree by a lot, the market usually knows something.
        </p>
      </div>
    </div>
  );
}
