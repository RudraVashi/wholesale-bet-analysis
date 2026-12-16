"use client";

import { ChevronDown, ChevronRight, Plus, RefreshCw, Check, X } from "lucide-react";
import { Fragment, useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { FloatingBar } from "@/components/ui/floating-bar";
import { StreakStudyCard } from "@/components/research/streak-study";
import { Select } from "@/components/ui/select";
import { StatusPill } from "@/components/ui/status";
import { readBoard, useCheatSheet, useSettings, useStatus } from "@/lib/client/desk";
import { useStreakStudy } from "@/lib/client/streaks";
import { useNow } from "@/lib/client/use-now";
import {
  altChance,
  altLinesFromBoard,
  altLinesFromCheatSheet,
  anchorKey,
  marketAnchors,
  mergeAltLines,
  playersOf,
  type AltChance,
  type AltLine,
  type AltTier,
} from "@/lib/alt-lines";
import { ago, ageSeconds, lineFreshness, pct, startTime } from "@/lib/format";
import { normName } from "@/lib/pick";
import { spreadFor } from "@/lib/pricing/move";
import { priceRow } from "@/lib/pricing/price-row";
import {
  impliedMarket,
  researchLeague,
  researchLine,
  researchNotes,
  type LineResearch,
  type PlayerLogs,
} from "@/lib/research";
import { bookLabel, type BoardPayload } from "@/lib/types";
import { cn } from "@/lib/utils";
import { GameContext, hitText, recentText, Strip, streakSentence } from "@/components/research/player-history";
import { usePlayerContext } from "@/lib/client/context";

type LogsResult = PlayerLogs | { name: string; error: string };
type Fetched = { fetchedAt: string; byName: Map<string, LogsResult> };

const MINUTES_LABEL: Record<string, string> = { NBA: "Minutes", NHL: "Ice time" };
type SortKey = "desk" | "history" | "market" | "gap";

interface Row {
  l: AltLine;
  r: LineResearch | null;
  error: string | null;
  /** The chance the desk goes by, and what it rests on. Null when there's neither a price nor any history. */
  desk: AltChance | null;
}

/** The market's chance for a row: the books' price, else one read off another line (marked ≈). */
const marketOf = (x: Pick<Row, "desk">) => (x.desk && x.desk.from !== "history" ? x.desk.chance : null);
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
  if (desk?.from === "implied" && desk.anchor) {
    return `No book prices this line: read off their ${desk.anchor.line} line (${pct(desk.anchor.over, 0)} More, ${labels(desk.anchor.books)}).`;
  }
  return "No book prices this line or any other for this stat.";
}

/** Saved PrizePicks boards plus the free cheat sheet: every goblin and demon line the desk can see. */
export function useAltLines(now: number) {
  const { settings } = useSettings();
  const { status, payouts } = useStatus();
  const cheat = useCheatSheet();
  const leaguesKey = (status?.cachedLeagues ?? []).map((c) => c.league).sort().join(",");
  const [boards, setBoards] = useState<{ key: string; data: BoardPayload[] } | null>(null);
  useEffect(() => {
    let cancelled = false;
    const leagues = leaguesKey.split(",").filter(Boolean);
    Promise.all(leagues.map((l) => readBoard(l))).then((b) => {
      if (!cancelled) setBoards({ key: leaguesKey, data: b });
    });
    return () => {
      cancelled = true;
    };
  }, [leaguesKey]);
  const priced = useMemo(
    () => (now ? (boards?.data ?? []).map((b) => ({ b, rows: (b.rows ?? []).map((r) => priceRow(r, settings, payouts, now)) })) : []),
    [boards, settings, payouts, now],
  );
  const lines = useMemo(() => {
    if (!now) return [];
    const fromBoards = priced.map(({ b, rows }) => altLinesFromBoard(rows, b.health?.pricesAsOf ?? null));
    const fromSheet = (cheat.data?.sheets ?? []).map(altLinesFromCheatSheet);
    return mergeAltLines([...fromBoards, ...fromSheet]).filter((l) => {
      const t = Date.parse(l.startsAt ?? "");
      return !Number.isFinite(t) || t > now;
    });
  }, [priced, cheat.data, now]);
  // Every line the books do price, to read unpriced goblins and demons off.
  const anchors = useMemo(() => marketAnchors(priced.flatMap((p) => p.rows), cheat.data?.sheets ?? []), [priced, cheat.data]);
  const sheetAsOf = (cheat.data?.sheets ?? []).map((s) => s.pricesAsOf).filter(Boolean).sort().pop() ?? null;
  return { lines, anchors, ready: !cheat.loading && boards?.key === leaguesKey && status != null, sheetAsOf, reloadCheat: cheat.reload, cheatLoading: cheat.loading };
}

/** Two seasons of logs for every player on the chosen league's board (ESPN, free, cached on the server). */
function useLogs(league: string, players: { name: string; team: string | null }[], enabled: boolean) {
  const [store, setStore] = useState<Record<string, Fetched | { error: string }>>({});
  const [nonce, setNonce] = useState(0);
  const key = `${league}|${players.map((p) => normName(p.name)).sort().join(",")}|${nonce}`;
  const rl = researchLeague(league);
  useEffect(() => {
    if (!enabled || !rl || players.length === 0 || store[key]) return;
    let cancelled = false;
    fetch("/api/research", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ league: rl, players }),
    })
      .then((res) => res.json())
      .then((body: { fetchedAt?: string; results?: LogsResult[]; error?: { message?: string } }) => {
        if (cancelled) return;
        if (!body.results) {
          setStore((s) => ({ ...s, [key]: { error: body.error?.message ?? "Research failed" } }));
          return;
        }
        const byName = new Map(body.results.map((r) => [normName(r.name), r]));
        setStore((s) => ({ ...s, [key]: { fetchedAt: body.fetchedAt ?? new Date().toISOString(), byName } }));
      })
      .catch(() => {
        if (!cancelled) setStore((s) => ({ ...s, [key]: { error: "Couldn't reach the server" } }));
      });
    return () => {
      cancelled = true;
    };
    // store is read only to skip work already done.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled, rl]);
  const got = store[key];
  // Keep showing the last result for this league while a bigger player list loads.
  const fallback = Object.entries(store)
    .filter(([k, v]) => k.startsWith(`${league}|`) && "byName" in v)
    .map(([, v]) => v as Fetched)
    .pop();
  return {
    data: got && "byName" in got ? got : (fallback ?? null),
    error: got && "error" in got ? got.error : null,
    loading: Boolean(enabled && rl && players.length > 0 && !got),
    refresh: () => setNonce((n) => n + 1),
  };
}


/** The research behind one line: reasons for and against, averages, and how the chance is built. */
function AltDetail({ row: { l, r, error, desk }, notes, minutesLabel }: { row: Row; notes: { good: string[]; bad: string[] } | null; minutesLabel: string }) {
  const study = useStreakStudy(r != null);
  const ctx = usePlayerContext({ league: l.league, player: l.player, team: l.team, opponent: l.opponent, startsAt: l.startsAt });
  if (!r) {
    return (
      <div className="space-y-2 py-2 text-[12px] text-[var(--fg-muted)]">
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
    <div className="grid gap-4 py-2 text-[12px] leading-relaxed md:grid-cols-3">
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
            vs {r.h2h.opp}: {r.h2h.values.join(", ")}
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
        {desk && desk.from !== "history" ? (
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
            Desk <span className="num text-[var(--fg)]">{pct(desk?.chance, 1)}</span>, from history alone. {priceSource({ l, desk })} That&apos;s weaker evidence:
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
  const now = useNow(60_000);
  const { lines, anchors, ready, sheetAsOf, reloadCheat, cheatLoading } = useAltLines(now);
  const leagues = useMemo(() => [...new Set(lines.map((l) => l.league))].sort((a, b) => Number(!researchLeague(a)) - Number(!researchLeague(b)) || a.localeCompare(b)), [lines]);
  const [picked, setPicked] = useState<string | null>(null);
  const league = picked && leagues.includes(picked) ? picked : (leagues[0] ?? "NBA");
  const [tier, setTier] = useState<"all" | AltTier>("all");
  const [sort, setSort] = useState<SortKey>("desk");
  const [open, setOpen] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);

  const inLeague = useMemo(() => lines.filter((l) => l.league === league), [lines, league]);
  const players = useMemo(() => playersOf(inLeague), [inLeague]);
  const rl = researchLeague(league);
  const logs = useLogs(league, players, ready);

  const rows: Row[] = useMemo(
    () =>
      inLeague.map((l) => {
        const res = logs.data?.byName.get(normName(l.player));
        const near = anchors.get(anchorKey(l.league, l.player, l.stat));
        if (!rl || !res) return { l, r: null, error: rl ? null : "No game logs for this sport yet", desk: altChance(l, near) };
        if ("error" in res) return { l, r: null, error: res.error, desk: altChance(l, near) };
        const r = researchLine(rl, l.stat, l.line, res.logs, l.opponent, l.startsAt);
        return {
          l,
          r,
          error: r.supported ? null : "No logs for this stat",
          desk: altChance(l, near, {
            byLogs: r.supported ? (a) => impliedMarket(rl, l.stat, res.logs, a, l.line) : undefined,
            history: r.history,
          }),
        };
      }),
    [inLeague, logs.data, rl, anchors],
  );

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
      <div>
        <h1 className="text-[18px] font-semibold">Goblins &amp; demons</h1>
        <p className="max-w-4xl text-[12.5px] leading-relaxed text-[var(--fg-muted)]">
          PrizePicks&apos; alternate lines. A <span className="text-[var(--fg)]">goblin</span> is an easier line that pays less; a{" "}
          <span className="text-[var(--fg)]">demon</span> is a harder line that pays more. Both are More only. Each one is priced off the books: their own
          price for that number, or theirs for the player&apos;s usual number moved to it. The player&apos;s last two seasons, last 10, head-to-head, minutes
          and rest sit next to it for context. PrizePicks doesn&apos;t publish goblin and demon payouts, so pick legs and the desk tells you the payout that
          makes them worth it.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Sport">
          {leagues.map((l) => (
            <button
              key={l}
              role="tab"
              aria-selected={l === league}
              onClick={() => {
                setPicked(l);
                setOpen(null);
              }}
              className={cn(
                "rounded border px-2.5 py-1 text-[12.5px]",
                l === league ? "border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--fg)]" : "border-[var(--border)] text-[var(--fg-muted)] hover:text-[var(--fg)]",
              )}
            >
              {l} <span className="text-[var(--fg-dim)]">{lines.filter((x) => x.league === l).length}</span>
            </button>
          ))}
        </div>
        <Select className="h-8 w-auto text-[12.5px]" aria-label="Tier" value={tier} onChange={(e) => setTier(e.target.value as typeof tier)}>
          <option value="all">Goblins and demons</option>
          <option value="goblin">Goblins only</option>
          <option value="demon">Demons only</option>
        </Select>
        <Select className="h-8 w-auto text-[12.5px]" aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
          <option value="desk">Most likely first</option>
          <option value="history">Best history first</option>
          <option value="market">Market favorite first</option>
          <option value="gap">History beats market most</option>
        </Select>
        <div className="ml-auto flex flex-wrap items-center gap-3 text-[11.5px] text-[var(--fg-dim)]">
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
            className="h-7 px-2 text-[11.5px]"
            disabled={cheatLoading || logs.loading}
            onClick={() => {
              void reloadCheat(true);
              logs.refresh();
            }}
          >
            <RefreshCw size={12} className={cheatLoading || logs.loading ? "animate-spin" : undefined} /> Check again · free
          </Button>
        </div>
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Card className="min-w-0">
          {!ready ? (
            <CardBody className="text-[13px] text-[var(--fg-dim)]">Loading lines…</CardBody>
          ) : lines.length === 0 ? (
            <CardBody className="text-[13px] text-[var(--fg-muted)]">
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
                          <span className="num block text-[12.5px] text-[var(--fg-muted)]">
                            More {l.line} {l.stat} <Badge tone={l.tier === "demon" ? "accent" : "muted"}>{l.tier}</Badge>
                          </span>
                          <span className="block text-[11px] text-[var(--fg-dim)]">
                            {l.team ?? "?"} vs {l.opponent ?? "?"} · {startTime(l.startsAt)}
                          </span>
                        </span>
                        <span className="shrink-0 text-right">
                          <span className="num block text-[20px] font-semibold leading-tight text-[var(--fg)]">{pct(desk?.chance, 0)}</span>
                          <span className="block text-[10.5px] text-[var(--fg-dim)]">{desk?.from === "history" ? "history only" : "desk chance"}</span>
                        </span>
                      </button>
                      <div className="mt-2 grid grid-cols-4 gap-2 text-[11px]">
                        {[
                          ["Market", marketCell({ l, desk })],
                          ["History", error ? "—" : pct(r?.history, 0)],
                          [r?.thisSeason.label ?? "Season", r ? hitText(r.thisSeason) : "—"],
                          [r?.h2h.opp ? `vs ${r.h2h.opp}` : "H2H", r ? hitText(r.h2h) : "—"],
                        ].map(([k, v]) => (
                          <div key={k}>
                            <div className="text-[var(--fg-dim)]">{k}</div>
                            <div className="num text-[12.5px] text-[var(--fg)]">{v}</div>
                          </div>
                        ))}
                      </div>
                      {r && r.last10.length ? (
                        <div className="mt-2 flex items-center gap-1.5 text-[11.5px] text-[var(--fg-muted)]">
                          <Strip marks={r.last10} values={r.last10Values} />
                          <span className="num">
                            {recentText(r.last10)} last 10
                          </span>
                        </div>
                      ) : error ? (
                        <div className="mt-2 text-[11.5px] text-[var(--fg-dim)]">{error}</div>
                      ) : null}
                      {notes?.good[0] ? <div className="mt-1 text-[11.5px] text-[var(--good-text)]">{notes.good[0]}</div> : null}
                      <div className="mt-2 flex items-center gap-2">
                        <button
                          type="button"
                          disabled={desk == null}
                          onClick={() => toggle(l.key)}
                          aria-pressed={sel}
                          className={cn(
                            "flex h-10 flex-1 items-center justify-center gap-1.5 rounded-md border text-[13px] disabled:opacity-40",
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
                    <th className="r" title="The books' chance of this line. History alone only when no book prices the stat">
                      Desk chance
                    </th>
                    <th className="r" title="No-vig chance from the books, at this number or moved to it. ≈ is read off another line they price">
                      Market
                    </th>
                    <th className="r" title="Two seasons, recent games weighted most, shrunk toward 50% on small samples. Shown to compare, not counted">
                      History
                    </th>
                    <th>Last 10</th>
                    <th className="r">This season</th>
                    <th className="r">Last season</th>
                    <th className="r">Head-to-head</th>
                    <th aria-label="Add" />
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
                          <td className="whitespace-nowrap">
                            <div>
                              <span className="text-[var(--fg)]">{l.player}</span>{" "}
                              <span className="num text-[var(--fg-muted)]">
                                More {l.line} {l.stat}
                              </span>{" "}
                              <Badge tone={l.tier === "demon" ? "accent" : "muted"}>{l.tier}</Badge>
                            </div>
                            <div className="text-[11px] text-[var(--fg-dim)]">
                              {l.team ?? "?"} vs {l.opponent ?? "?"} · {startTime(l.startsAt)}
                              {notes?.good[0] ? <span className="text-[var(--good-text)]"> · {notes.good[0]}</span> : null}
                            </div>
                          </td>
                          <td className="r num text-[15px] font-semibold text-[var(--fg)]">
                            {pct(desk?.chance, 0)}
                            {desk?.from === "history" ? <div className="text-[10.5px] font-normal text-[var(--fg-dim)]">history only</div> : null}
                          </td>
                          <td className="r num" title={priceSource({ l, desk })}>
                            {marketCell({ l, desk })}
                            {l.books.length ? <span className="text-[11px] text-[var(--fg-dim)]"> ·{l.books.length}</span> : null}
                          </td>
                          <td className="r num">{error ? <span className="text-[11px] text-[var(--fg-dim)]">{error}</span> : pct(r?.history, 0)}</td>
                          <td className="whitespace-nowrap">
                            {r && r.last10.length ? (
                              <span className="inline-flex items-center gap-1.5">
                                <Strip marks={r.last10} values={r.last10Values} />
                                <span className="num text-[11.5px] text-[var(--fg-muted)]">
                                  {recentText(r.last10)}
                                </span>
                              </span>
                            ) : (
                              <span className="text-[var(--fg-dim)]">—</span>
                            )}
                          </td>
                          <td className="r num">{r ? hitText(r.thisSeason) : "—"}</td>
                          <td className="r num">{r ? hitText(r.lastSeason) : "—"}</td>
                          <td className="r num" title={r?.h2h.values.length ? `vs ${r.h2h.opp}: ${r.h2h.values.join(", ")}` : undefined}>
                            {r ? hitText(r.h2h) : "—"}
                          </td>
                          <td>
                            <button
                              type="button"
                              disabled={desk == null}
                              onClick={() => toggle(l.key)}
                              aria-pressed={sel}
                              aria-label={sel ? `Remove ${l.player}` : `Add ${l.player}`}
                              className={cn(
                                "flex h-6 w-6 items-center justify-center rounded border disabled:opacity-40",
                                sel ? "border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--accent)]" : "border-[var(--border)] text-[var(--fg-dim)] hover:text-[var(--fg)]",
                              )}
                            >
                              {sel ? <Check size={12} /> : <Plus size={12} />}
                            </button>
                          </td>
                        </tr>
                        {isOpen ? (
                          <tr>
                            <td colSpan={10} className="bg-[var(--panel-2)]">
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
                <div className="text-[14px] font-semibold">Your picks</div>
                <div className="text-[11.5px] text-[var(--fg-dim)]">{picks.length === 0 ? "Tap + on up to 6 lines" : `${picks.length} of 6`}</div>
              </div>
              {picks.length ? (
                <Button size="sm" variant="ghost" onClick={() => setChosen([])}>
                  Clear
                </Button>
              ) : null}
            </CardHeader>
            <CardBody className="space-y-3">
              {picks.length === 0 ? (
                <p className="text-[12.5px] leading-relaxed text-[var(--fg-muted)]">
                  Add the lines you&apos;re thinking of playing. The desk multiplies their chances and tells you the smallest Power payout that makes the entry
                  worth it, so you can check it against what PrizePicks shows.
                </p>
              ) : (
                <>
                  <ul className="space-y-1.5">
                    {picks.map((x) => (
                      <li key={x.l.key} className="flex items-center justify-between gap-2 text-[12.5px]">
                        <span className="min-w-0 truncate">
                          {x.l.player} <span className="num text-[var(--fg-muted)]">More {x.l.line} {x.l.stat}</span>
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
                    <div className="text-[11.5px] text-[var(--fg-dim)]">Chance all {picks.length} hit</div>
                    <div className="text-[28px] font-semibold leading-none text-[var(--fg)]">{pct(hitAll, hitAll < 0.1 ? 1 : 0)}</div>
                    <div className="mt-1 text-[11.5px] text-[var(--fg-dim)]">about 1 in {(1 / hitAll).toFixed(1)}</div>
                  </div>
                  {picks.length >= 2 ? (
                    <p className="text-[12.5px] leading-relaxed text-[var(--fg-muted)]">
                      As a {picks.length}-pick Power play it&apos;s worth it if PrizePicks shows at least{" "}
                      <span className="num text-[var(--fg)]">{(1 / hitAll).toFixed(2)}×</span>. Less than that and the payout is under the odds.
                    </p>
                  ) : (
                    <p className="text-[12.5px] text-[var(--fg-muted)]">Add at least one more: PrizePicks entries need two picks or more.</p>
                  )}
                  {sameGame ? (
                    <p className="text-[12px] text-[var(--fg-dim)]">Two of these are in the same game, so they move together and the chance above is only rough.</p>
                  ) : null}
                  {unpriced ? (
                    <p className="text-[12px] text-[var(--fg-dim)]">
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

      <div className="grid gap-3 text-[12px] leading-relaxed text-[var(--fg-muted)] md:grid-cols-3">
        <p>
          <span className="text-[var(--fg)]">Desk chance</span> is the books&apos;, with their cut taken out: their price for that number, or for the
          number they hang moved to it. When none of them is on the line the desk reads it off another line priced for the same player and stat (shown with
          ≈). With no price at all it&apos;s history alone, marked &ldquo;history only&rdquo; and listed last.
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
