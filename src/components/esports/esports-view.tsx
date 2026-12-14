"use client";

import { ArrowDown, ArrowUp, Flame } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { StatTile } from "@/components/ui/stat-tile";
import { StatusPill } from "@/components/ui/status";
import { useSettings } from "@/lib/client/desk";
import { useNow } from "@/lib/client/use-now";
import {
  ESPORTS_LABEL,
  firstSeenMove,
  hasMoved,
  isClosed,
  isOpen,
  isWatch,
  lineMove,
  summarize,
  watchRule,
  type EsportsLeague,
  type EsportsLine,
  type WatchRule,
} from "@/lib/esports";
import { ageSeconds, ago, clock, lineFreshness, startTime } from "@/lib/format";
import type { EsportsPayload } from "@/lib/server/esports";
import { cn } from "@/lib/utils";

type Filter = "all" | "moved" | "still" | "watch";
type Sort = "picks" | "picks1h" | "move" | "soon";

export function useEsports() {
  const { settings } = useSettings();
  const [data, setData] = useState<EsportsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    fetch("/api/esports", { cache: "no-store" })
      .then((r) => r.json() as Promise<EsportsPayload>)
      .then((d) => live && setData(d))
      .catch(() => undefined)
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, []);
  const check = useCallback(
    async (force = false) => {
      setBusy(true);
      try {
        const res = await fetch("/api/esports", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reserve: settings.creditReserve, force }),
        });
        setData((await res.json()) as EsportsPayload);
      } catch {
        // Server briefly unreachable: keep what's shown.
      } finally {
        setBusy(false);
      }
    },
    [settings.creditReserve],
  );
  return { data, loading, busy, check };
}

const fmt = (n: number | null | undefined) => (n == null ? "—" : Number.isInteger(n) ? String(n) : n.toFixed(1));
const count = (n: number | null | undefined) => (n == null ? "—" : Math.round(n).toLocaleString("en-US"));

function Move({ l }: { l: EsportsLine }) {
  const m = lineMove(l);
  if (m == null) return <span className="text-[var(--fg-dim)]">—</span>;
  if (m === 0) return <span className="text-[var(--fg-dim)]">{l.lineMoves > 0 ? "back to open" : "none"}</span>;
  const Icon = m > 0 ? ArrowUp : ArrowDown;
  return (
    <span className="num inline-flex items-center gap-0.5 font-medium text-[var(--fg)]" title={m > 0 ? "Raised: More got harder" : "Lowered: Less got harder"}>
      <Icon size={13} strokeWidth={2.5} aria-hidden />
      {m > 0 ? "+" : "−"}
      {fmt(Math.abs(m))}
    </span>
  );
}

function why(l: EsportsLine, rule: WatchRule | null): string {
  if (isWatch(l, rule)) return "Picked as much as lines PrizePicks already moved, still at its opening number";
  const m = lineMove(l);
  const seen = firstSeenMove(l);
  const when = seen ? ` (you saw it move by ${clock(seen.at)})` : "";
  if (m != null && m > 0) return `Raised: More was the easier side at the open${when}`;
  if (m != null && m < 0) return `Lowered: Less was the easier side at the open${when}`;
  if (l.lineMoves > 0) return "Moved and came back to its opening number";
  return "";
}

export function EsportsView() {
  const now = useNow(30_000);
  const { data, loading, busy, check } = useEsports();
  const [picked, setPicked] = useState<EsportsLeague | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("picks");

  const tabs = useMemo(() => {
    const tracked = new Set((data?.lines ?? []).map((l) => l.league));
    return (data?.leagues ?? []).filter((l) => (l.onBoard ?? 0) > 0 || tracked.has(l.league));
  }, [data]);
  const league = picked && tabs.some((t) => t.league === picked) ? picked : (tabs[0]?.league ?? null);
  const info = tabs.find((t) => t.league === league) ?? null;
  const liveLeagues = (data?.leagues ?? []).filter((l) => (l.onBoard ?? 0) > 0).length;

  const inLeague = useMemo(() => (data?.lines ?? []).filter((l) => l.league === league), [data, league]);
  const open = useMemo(() => (now ? inLeague.filter((l) => isOpen(l, now)) : []), [inLeague, now]);
  const closed = useMemo(
    () => (now ? inLeague.filter((l) => isClosed(l, now)).sort((a, b) => (b.startsAt ?? "").localeCompare(a.startsAt ?? "")) : []),
    [inLeague, now],
  );
  const rule = useMemo(() => watchRule(open), [open]);
  const summary = useMemo(() => summarize(open), [open]);
  const closedSummary = useMemo(() => summarize(closed), [closed]);
  const watching = open.filter((l) => isWatch(l, rule)).length;

  const shown = useMemo(() => {
    const keep = open.filter((l) =>
      filter === "moved" ? hasMoved(l) : filter === "still" ? !hasMoved(l) : filter === "watch" ? isWatch(l, rule) : true,
    );
    const key = (l: EsportsLine): number =>
      sort === "picks"
        ? (l.picks ?? -1)
        : sort === "picks1h"
          ? (l.picks1h ?? -1)
          : sort === "move"
            ? Math.abs(lineMove(l) ?? 0)
            : -(Date.parse(l.startsAt ?? "") || Infinity);
    return [...keep].sort((a, b) => key(b) - key(a) || a.player.localeCompare(b.player));
  }, [open, filter, sort, rule]);

  const err = data?.error;
  const asOfAge = now && info?.read?.asOf ? ageSeconds(info.read.asOf, now) : null;
  const readAge = now && info?.read?.readAt ? ageSeconds(info.read.readAt, now) : null;
  const cost = liveLeagues;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[18px] font-semibold">Esports lines</h1>
        <p className="max-w-3xl text-[12.5px] text-[var(--fg-muted)]">
          No book prices esports player props, so the desk can&apos;t tell you what&apos;s likely to hit. What it can watch is PrizePicks: where each line
          opened, where it is now, and how many people are picking it. A line PrizePicks moves was usually off when it opened, and the crowd tends to find
          those first.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Game">
          {tabs.map((t) => (
            <button
              key={t.league}
              role="tab"
              aria-selected={t.league === league}
              onClick={() => setPicked(t.league)}
              className={cn(
                "rounded border px-2.5 py-1 text-[12.5px]",
                t.league === league
                  ? "border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--fg)]"
                  : "border-[var(--border)] text-[var(--fg-muted)] hover:text-[var(--fg)]",
              )}
            >
              {ESPORTS_LABEL[t.league]}
              <span className="num ml-1.5 text-[11px] text-[var(--fg-dim)]">{t.onBoard ?? "?"}</span>
            </button>
          ))}
        </div>
        <Button size="sm" onClick={() => void check()} disabled={busy || loading || (data != null && cost === 0)}>
          {busy ? "Checking…" : cost === 0 && data ? "Nothing to check" : `Check now · ${cost || 1} credit${cost === 1 || !cost ? "" : "s"}`}
        </Button>
        {data?.usage.creditsRemaining != null ? (
          <span className="text-[12px] text-[var(--fg-dim)]">
            <span className="num">{data.usage.creditsRemaining}</span> credits left
          </span>
        ) : null}
      </div>

      {err ? (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[var(--warn)]/40 bg-[var(--warn)]/10 px-4 py-2.5 text-[12.5px]">
          <span>{err.message}</span>
          {err.code === "budget_guard" ? (
            <Button size="sm" variant="ghost" onClick={() => void check(true)} disabled={busy}>
              Spend it anyway
            </Button>
          ) : null}
        </div>
      ) : data?.note ? (
        <div className="text-[12px] text-[var(--fg-dim)]">{data.note}</div>
      ) : null}

      {info?.read ? (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-4 py-2.5 text-[12px]">
          <StatusPill
            state={lineFreshness(asOfAge)}
            label={`PrizePicks lines ${info.read.asOf ? ago(asOfAge) : "time unknown"}`}
            title={info.read.asOf ? `Board as of ${clock(info.read.asOf)}` : undefined}
          />
          <span className="text-[var(--fg-dim)]">
            Your last check {ago(readAge)} · {info.read.rows} lines
            {info.read.truncated ? " (the first 100; there are more)" : ""}
          </span>
          <span className="text-[var(--fg-dim)]">Free plan: lines are about 5 minutes behind. Moves here took 30 minutes to hours, so that&apos;s enough.</span>
        </div>
      ) : null}

      {!loading && !tabs.length ? (
        <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)] px-4 py-6 text-[13px] text-[var(--fg-muted)]">
          No esports lines on PrizePicks right now. When matches are posted they&apos;ll show up here; checking costs nothing while there are none.
        </div>
      ) : null}

      {league && !info?.read && !loading ? (
        <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)] px-4 py-6 text-[13px] text-[var(--fg-muted)]">
          {ESPORTS_LABEL[league]} has {info?.onBoard ?? "some"} lines on PrizePicks. Press Check now to start tracking them (1 credit per game with lines).
        </div>
      ) : null}

      {league && open.length ? (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <StatTile
              label="Moved since opening"
              value={
                <span className="num">
                  {summary.moved} <span className="text-[14px] font-normal text-[var(--fg-dim)]">of {summary.lines}</span>
                </span>
              }
              sub={`${summary.raised} raised (More got harder), ${summary.lowered} lowered${summary.avgMove != null ? ` · average move ${fmt(summary.avgMove)}` : ""}`}
            />
            <StatTile
              label="Median picks: moved vs not"
              value={
                <span className="num">
                  {count(summary.movedPicks)} <span className="text-[14px] font-normal text-[var(--fg-dim)]">vs {count(summary.unmovedPicks)}</span>
                </span>
              }
              sub="When the moved lines draw far more picks, PrizePicks is moving the ones people pile on."
            />
            <StatTile
              label="Crowd building, line unmoved"
              value={<span className="num">{watching}</span>}
              sub={
                rule
                  ? `At least ${count(rule.threshold)} picks${rule.basis === "moved" ? ", the median of lines already moved" : ", the top quarter of the board"}, still at the opening number. The count doesn't say which side.`
                  : "Not enough pick counts to set a bar yet."
              }
              onClick={watching ? () => setFilter("watch") : undefined}
              action={watching ? "Show them" : undefined}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Select value={filter} onChange={(e) => setFilter(e.target.value as Filter)} className="h-8 w-auto text-[12.5px]" aria-label="Show">
              <option value="all">All open lines</option>
              <option value="moved">Moved since opening</option>
              <option value="still">Still at the opening line</option>
              <option value="watch">Crowd building, unmoved</option>
            </Select>
            <Select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="h-8 w-auto text-[12.5px]" aria-label="Sort">
              <option value="picks">Most picked first</option>
              <option value="picks1h">Most picked in the last hour</option>
              <option value="move">Biggest move first</option>
              <option value="soon">Starting soonest</option>
            </Select>
            <span className="text-[12px] text-[var(--fg-dim)]">{shown.length} lines</span>
          </div>

          {/* Phone: cards */}
          <div className="space-y-2 md:hidden">
            {shown.map((l) => {
              const watch = isWatch(l, rule);
              return (
                <div key={l.id} className="rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate text-[14px] font-medium">
                        {l.player} <span className="font-normal text-[var(--fg-muted)]">{l.stat}</span>
                      </div>
                      <div className="text-[11px] text-[var(--fg-dim)]">
                        {l.team ?? "?"} vs {l.opponent ?? "?"} · {startTime(l.startsAt)}
                      </div>
                    </div>
                    {watch ? (
                      <Badge tone="accent" className="shrink-0">
                        <Flame size={12} aria-hidden /> Watch
                      </Badge>
                    ) : null}
                  </div>
                  <div className="mt-2 grid grid-cols-4 gap-2 text-[11px]">
                    {(
                      [
                        ["Opened", <span key="o" className="num">{fmt(l.openingLine)}</span>],
                        ["Now", <span key="n" className="num font-medium text-[var(--fg)]">{fmt(l.line)}</span>],
                        ["Move", <Move key="m" l={l} />],
                        ["Picks", <span key="p" className="num">{count(l.picks)}</span>],
                      ] as const
                    ).map(([k, v]) => (
                      <div key={k}>
                        <div className="text-[var(--fg-dim)]">{k}</div>
                        <div className="text-[13px]">{v}</div>
                      </div>
                    ))}
                  </div>
                  {why(l, rule) ? <div className="mt-1.5 text-[11px] text-[var(--fg-dim)]">{why(l, rule)}</div> : null}
                </div>
              );
            })}
          </div>

          {/* Desktop: table */}
          <div className="hidden overflow-x-auto rounded-lg border border-[var(--border)] md:block">
            <table className="w-full text-[12.5px]">
              <thead className="bg-[var(--panel-2)] text-left text-[11px] text-[var(--fg-dim)]">
                <tr>
                  <th className="px-3 py-2 font-medium">Player</th>
                  <th className="px-3 py-2 font-medium">Stat</th>
                  <th className="px-3 py-2 text-right font-medium">Opened</th>
                  <th className="px-3 py-2 text-right font-medium">Now</th>
                  <th className="px-3 py-2 text-right font-medium">Move</th>
                  <th className="px-3 py-2 text-right font-medium" title="Times the API saw the line change">
                    Moves
                  </th>
                  <th className="px-3 py-2 text-right font-medium" title="Pick count PrizePicks reports; what it counts is unverified">
                    Picks
                  </th>
                  <th className="px-3 py-2 text-right font-medium">Last hour</th>
                  <th className="px-3 py-2 font-medium">What it means</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((l) => {
                  const watch = isWatch(l, rule);
                  return (
                    <tr key={l.id} className="border-t border-[var(--border)] bg-[var(--panel)]">
                      <td className="px-3 py-2">
                        <div className="font-medium">{l.player}</div>
                        <div className="text-[11px] text-[var(--fg-dim)]">
                          {l.team ?? "?"} vs {l.opponent ?? "?"} · {startTime(l.startsAt)}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-[var(--fg-muted)]">{l.stat}</td>
                      <td className="num px-3 py-2 text-right text-[var(--fg-muted)]">{fmt(l.openingLine)}</td>
                      <td className="num px-3 py-2 text-right text-[14px] font-semibold">{fmt(l.line)}</td>
                      <td className="px-3 py-2 text-right">
                        <Move l={l} />
                      </td>
                      <td className="num px-3 py-2 text-right text-[var(--fg-muted)]">{l.lineMoves}</td>
                      <td className="num px-3 py-2 text-right">{count(l.picks)}</td>
                      <td className="num px-3 py-2 text-right text-[var(--fg-muted)]">{l.picks1h == null ? "—" : `+${count(l.picks1h)}`}</td>
                      <td className="px-3 py-2 text-[11.5px] text-[var(--fg-muted)]">
                        {watch ? (
                          <Badge tone="accent" className="mr-1.5">
                            <Flame size={12} aria-hidden /> Watch
                          </Badge>
                        ) : null}
                        {why(l, rule)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      ) : null}

      {league && closed.length ? (
        <details className="rounded-lg border border-[var(--border)] bg-[var(--panel)] px-4 py-3 text-[12.5px]">
          <summary className="cursor-pointer text-[var(--fg)]">
            How {ESPORTS_LABEL[league]} lines closed: {closedSummary.moved} of {closedSummary.lines} moved after opening ({closedSummary.raised} raised,{" "}
            {closedSummary.lowered} lowered)
          </summary>
          <p className="mt-2 max-w-3xl text-[var(--fg-muted)]">
            The last line before each match started, against where it opened, from your checks over the last two weeks. There&apos;s no free source for{" "}
            {ESPORTS_LABEL[league]} results yet, so these aren&apos;t graded; they show how much PrizePicks adjusts after opening.
          </p>
          <div className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
            {closed.slice(0, 60).map((l) => (
              <div key={l.id} className="flex items-baseline justify-between gap-3 border-b border-[var(--border)]/60 py-1">
                <span className="min-w-0 truncate">
                  {l.player} <span className="text-[var(--fg-dim)]">{l.stat}</span>
                </span>
                <span className="num shrink-0 text-[var(--fg-muted)]">
                  {fmt(l.openingLine)} → {fmt(l.line)} <Move l={l} />
                </span>
              </div>
            ))}
          </div>
        </details>
      ) : null}

      <div className="grid gap-3 text-[12px] leading-relaxed text-[var(--fg-muted)] md:grid-cols-3">
        <p>
          <span className="text-[var(--fg)]">Raised or lowered.</span> PrizePicks raises a line when More looks too easy and lowers it when Less does,
          usually after people pile on. By then the easy side is gone, so a move tells you about the opening line, not today&apos;s.
        </p>
        <p>
          <span className="text-[var(--fg)]">Watch.</span> Lines drawing as many picks as the ones already moved, still at the opening number. The pick
          count doesn&apos;t say which side people are taking, and lines that draw picks don&apos;t always move: treat it as a lead to look into, not a pick.
        </p>
        <p>
          <span className="text-[var(--fg)]">Pick counts</span> are what PrizePicks reports; the API hasn&apos;t verified what they count, and a line with no
          count shows a dash (unknown, not zero). Each check costs 1 credit per game with lines and adds to the history above.
        </p>
      </div>
    </div>
  );
}
