"use client";

import { ChevronDown, ChevronRight, Plus, RefreshCw, Check } from "lucide-react";
import Link from "next/link";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { AiAnalyst } from "@/components/board/ai-analyst";
import { BehindBadge } from "@/components/board/behind-badge";
import { GameChips, GameHeader, type GameView } from "@/components/board/game-strip";
import { IntroCard } from "@/components/board/intro-card";
import { SheetLineDetail } from "@/components/board/sheet-line-detail";
import { SinceLastVisit } from "@/components/board/since-last-visit";
import { PickOfDay } from "@/components/board/pick-of-day";
import { PropDetail } from "@/components/board/prop-detail";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EdgeBar } from "@/components/ui/edge-bar";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { StatTile } from "@/components/ui/stat-tile";
import { BestEntry } from "@/components/board/best-entry";
import { usePickCandidates } from "@/lib/client/candidates";
import { StatusPill } from "@/components/ui/status";
import { ExtraBooksPill } from "@/components/board/extra-books-pill";
import {
  groupGames,
  lineBehind,
  mergeLines,
  pricedAt,
  readFor,
  sheetLine,
  slotsOf,
  type BoardLine,
  type Slot,
} from "@/lib/board-games";
import {
  loadSlot,
  newId,
  readBoard,
  refreshBoard,
  useCheatSheet,
  useLedger,
  useSettings,
  useSlip,
  useStatus,
  type SlipLeg,
} from "@/lib/client/desk";
import { useStored } from "@/lib/client/store";
import { useNow } from "@/lib/client/use-now";
import { EXTRA_LEAGUES, newestExtraRead } from "@/lib/extra-books";
import {
  ago,
  ageSeconds,
  american,
  americanFromDecimal,
  clock,
  lineFreshness,
  money,
  pct,
  pts,
  signedPct,
  startTime,
  until,
  utcDate,
} from "@/lib/format";
import { cheatIndex, propKey } from "@/lib/pick";
import { sizeStake } from "@/lib/pricing/ev";
import { entryKey, entryLabel } from "@/lib/pricing/pickem";
import { priceRow, uniqueOpportunities, type Opportunity, type PricedRow } from "@/lib/pricing/price-row";
import type { BoardPayload, Side } from "@/lib/types";
import { bookLabel } from "@/lib/types";
import { cn } from "@/lib/utils";

const LEAGUE_KEY = "desk.league.v1";
const GROUP_KEY = "desk.board.grouped.v1";
const DEFAULT_LEAGUE = "NBA";
const FALLBACK_LEAGUES = ["NBA", "NFL", "NHL", "CBB"];
const CREDITS_PER_PAGE = 5;

type Lens = "pickem" | "straight";
/** What a credit button asked for, so "Spend anyway" can repeat it. */
type PaidAction = { kind: "page"; action: "reload" | "more" } | { kind: "slot"; startsAt: string; more: boolean };

function matches(p: PricedRow, q: string) {
  if (!q) return true;
  const s = q.toLowerCase();
  return (
    p.row.player.toLowerCase().includes(s) ||
    p.row.stat.toLowerCase().includes(s) ||
    (p.row.team ?? "").toLowerCase().includes(s) ||
    (p.row.opponent ?? "").toLowerCase().includes(s)
  );
}

/** Unique per line across sources (a moved goblin line can share its projection id). */
const lineId = (p: BoardLine) => `${p.source}:${p.row.id}:${p.row.line}`;

const PAGE_TITLE =
  "The paid board page: 100 rows the API picks (in practice one game at a time, mostly goblins and demons) with live prices from FanDuel, BetRivers, Novig, Kalshi and Polymarket. It's the only source of straight bets.";

export function BoardView() {
  const { settings, update } = useSettings();
  const { status, payouts, reload: reloadStatus } = useStatus();
  const slip = useSlip();
  const ledger = useLedger();
  const cheat = useCheatSheet();
  const [league, setLeague] = useStored(LEAGUE_KEY, DEFAULT_LEAGUE);
  const [grouped, setGrouped] = useStored(GROUP_KEY, true);
  const [payload, setPayload] = useState<BoardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [lens, setLens] = useState<Lens>("pickem");
  const [query, setQuery] = useState("");
  const [allTiers, setAllTiers] = useState(false);
  const [playsOnly, setPlaysOnly] = useState(false);
  const [behindOnly, setBehindOnly] = useState(false);
  const [hideStarted, setHideStarted] = useState(true);
  const [showUnpriced, setShowUnpriced] = useState(false);
  const [game, setGame] = useState("all");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [lastPaid, setLastPaid] = useState<PaidAction | null>(null);
  const now = useNow(15_000);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setExpanded(null);
    setGame("all");
    readBoard(league)
      .then((p) => {
        if (!cancelled) setPayload(p);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [league]);

  // The extra books are read while the desk is open (the cheat sheet asks for it). When a newer
  // read lands, read the saved board again (free) so loaded lines pick up the new prices.
  const sheetBooksRead = newestExtraRead(cheat.data?.books);
  const boardBooksRead = newestExtraRead(payload?.books);
  const rereadFor = useRef<string | null>(null);
  useEffect(() => {
    if (!payload || !sheetBooksRead || rereadFor.current === sheetBooksRead) return;
    if (boardBooksRead && boardBooksRead >= sheetBooksRead) return;
    rereadFor.current = sheetBooksRead;
    let cancelled = false;
    readBoard(league).then((p) => {
      if (!cancelled) setPayload(p);
    });
    return () => {
      cancelled = true;
    };
  }, [payload, sheetBooksRead, boardBooksRead, league]);

  async function run(a: PaidAction, force: boolean) {
    setBusy(true);
    setFlash(null);
    setLastPaid(a);
    try {
      const p =
        a.kind === "page"
          ? await refreshBoard(league, a.action, settings.creditReserve, force)
          : await loadSlot(league, a.startsAt, a.more, settings.creditReserve, force);
      setPayload(p);
      void reloadStatus();
    } finally {
      setBusy(false);
    }
  }
  const spend = (action: "reload" | "more", force: boolean) => run({ kind: "page", action }, force);
  const loadGame = (slot: Slot, more: boolean) => run({ kind: "slot", startsAt: slot.startsAt, more }, false);

  const entry = payouts.entries.find((e) => entryKey(e) === settings.entryKey);

  const priced = useMemo(
    () => (payload?.rows ?? []).map((r) => priceRow(r, settings, payouts, now)),
    [payload, settings, payouts, now],
  );

  // Three sources, one line per prop: the paid page, game times loaded by start time, the free sheet.
  const allLines = useMemo(() => {
    const page: BoardLine[] = priced.map((p) => ({ ...p, source: "compare" }));
    const loaded: BoardLine[] = (payload?.slots ?? [])
      .flatMap((s) => s.rows)
      .map((r) => ({ ...priceRow(r, settings, payouts, now), source: "slot" }));
    const free: BoardLine[] = [];
    for (const s of cheat.data?.sheets ?? []) {
      for (const r of s.rows) {
        if (r.league.toUpperCase() === league) free.push(sheetLine(r, s, entry?.breakEven ?? null, now));
      }
    }
    return mergeLines([page, loaded, free]);
  }, [priced, payload, cheat.data, league, settings, payouts, entry, now]);

  const games = useMemo(() => groupGames(allLines, now), [allLines, now]);
  const slots = useMemo(() => slotsOf(games), [games]);
  const gameOf = useMemo(() => {
    const m = new Map<string, string>();
    for (const g of games) for (const l of g.lines) m.set(lineId(l), g.key);
    return m;
  }, [games]);

  const shownLines = useMemo(
    () =>
      allLines
        .filter((p) => allTiers || p.row.tier === "standard")
        .filter((p) => !hideStarted || !p.started)
        .filter((p) => showUnpriced || p.fair != null)
        .filter((p) => matches(p, query))
        .filter((p) => !playsOnly || (p.bestLeg?.edge ?? -1) >= settings.minEdge)
        .filter((p) => !behindOnly || lineBehind(p) != null),
    [allLines, allTiers, hideStarted, showUnpriced, query, playsOnly, behindOnly, settings.minEdge],
  );

  const pickemRows = useMemo(() => {
    const edgeOf = (p: BoardLine) => p.bestLeg?.edge ?? (p.fair ? -0.5 : -1);
    return shownLines
      .filter((p) => game === "all" || gameOf.get(lineId(p)) === game)
      .sort((a, b) => edgeOf(b) - edgeOf(a));
  }, [shownLines, game, gameOf]);

  const reads = useMemo(() => payload?.slots ?? [], [payload]);
  const views = useMemo<GameView[]>(
    () =>
      games.map((g) => {
        const shown = shownLines.filter((l) => gameOf.get(lineId(l)) === g.key);
        return {
          game: g,
          shown,
          clearing: shown.filter((l) => (l.bestLeg?.edge ?? -1) >= settings.minEdge).length,
          best: shown.reduce<number | null>((m, l) => (l.bestLeg?.edge != null ? Math.max(m ?? -1, l.bestLeg.edge) : m), null),
          slot: slots.find((s) => s.games.some((x) => x.key === g.key)) ?? null,
          read: readFor(g, reads),
        };
      }),
    [games, shownLines, gameOf, slots, reads, settings.minEdge],
  );
  const chipViews = views.filter((v) => !(hideStarted && v.game.started) || v.game.key === game);
  const selectedView = game === "all" ? null : (views.find((v) => v.game.key === game) ?? null);
  const sections: { view: GameView | null; rows: BoardLine[] }[] =
    game === "all" && grouped
      ? views
          .map((v) => ({ view: v, rows: pickemRows.filter((p) => gameOf.get(lineId(p)) === v.game.key) }))
          .filter((s) => s.rows.length > 0)
      : [{ view: null, rows: pickemRows }];

  const hiddenInGame = selectedView ? selectedView.game.lines.length - pickemRows.length : 0;
  const noRows =
    hiddenInGame > 0
      ? `No lines match these filters. ${hiddenInGame} for ${selectedView!.game.label} ${hiddenInGame === 1 ? "is" : "are"} hidden: try ${behindOnly ? 'turning off "PrizePicks behind"' : '"Lines without a fair price" or "Show goblins & demons"'}.`
      : behindOnly
        ? "The books haven't moved past PrizePicks on any line here right now. Turn off \"PrizePicks behind\" to see every line."
        : "No rows match these filters.";

  const canLoad =
    Boolean(status?.configured) &&
    EXTRA_LEAGUES.has(league) &&
    (payload?.books?.sources.some((s) => s.configured) ?? false);

  /** Why a loaded game time's lines show no fair price, when none of them has one. */
  function pricingNote(v: GameView): string | null {
    if (!v.read) return null;
    const loaded = v.game.lines.filter((l) => l.source === "slot");
    if (v.read.rows.length === 0) {
      return `PrizePicks listed no standard lines starting at ${startTime(v.read.startsAt)} when they were loaded.`;
    }
    if (loaded.length === 0 || loaded.some((l) => l.fair)) return null;
    const next = (payload?.books?.sources ?? [])
      .map((s) => s.nextAt)
      .filter((t): t is string => Boolean(t))
      .sort()[0];
    return `No loaded line has a usable extra-book price right now: a read counts for 30 minutes to 3 hours, less as the game nears.${next ? ` The next read is due ${clock(next)}.` : ""}`;
  }

  const straightRows = useMemo(() => {
    return uniqueOpportunities(
      priced.filter(
        (p) =>
          (!hideStarted || !p.started) &&
          matches(p, query) &&
          (game === "all" || gameOf.get(`compare:${p.row.id}:${p.row.line}`) === game),
      ),
    )
      .filter(({ o }) => !playsOnly || o.ev >= settings.minEv)
      .sort((a, b) => b.o.ev - a.o.ev)
      .slice(0, 300);
  }, [priced, hideStarted, query, playsOnly, settings.minEv, game, gameOf]);

  const live = allLines.filter((p) => !p.started);
  const legsPlus = live.filter((p) => (p.bestLeg?.edge ?? -1) >= settings.minEdge);
  const bestEdge = legsPlus.reduce<number | null>((m, p) => Math.max(m ?? -1, p.bestLeg!.edge!), null);
  const behindCount = live.filter((p) => lineBehind(p) != null).length;
  const betsPlus = uniqueOpportunities(live).filter(({ o }) => o.ev >= settings.minEv);
  const withFair = allLines.filter((p) => p.fair).length;

  const payoutIndex = useMemo(() => cheatIndex(cheat.data?.sheets ?? []), [cheat.data]);
  const isAdjusted = (p: PricedRow) => payoutIndex.get(propKey(p.row.player, p.row.stat, p.row.line))?.adjusted === true;
  const adjustedShown = pickemRows.filter(isAdjusted).length;
  const cachedLeagueList = useMemo(() => (status?.cachedLeagues ?? []).map((c) => c.league), [status]);

  const health = payload?.health ?? null;
  const lines = usePickCandidates({
    cheat: cheat.data,
    settings,
    payouts,
    cachedLeagues: cachedLeagueList,
    // Saved boards are read again whenever this one changes: a page, a game time or an extra-book read.
    boardVersion: [health?.fetchedAt, ...reads.map((s) => s.fetchedAt), boardBooksRead].join("|"),
    now,
  });
  const usage = payload?.usage ?? status?.usage ?? null;
  const newestLine = allLines.reduce<string | null>(
    (m, l) => (l.row.observedAt && (!m || l.row.observedAt > m) ? l.row.observedAt : m),
    null,
  );
  const lineAge = now ? ageSeconds(newestLine, now) : null;
  const priceAge = now ? ageSeconds(health?.pricesAsOf, now) : null;
  const nextDue = health?.nextUpdateAt && now ? Date.parse(health.nextUpdateAt) > now : false;
  const reloadCost = Math.max(1, health?.pages ?? 1) * CREDITS_PER_PAGE;
  const sheetBuilt = (cheat.data?.sheets ?? [])
    .filter((s) => s.rows.some((r) => r.league.toUpperCase() === league))
    .map((s) => s.generatedAt)
    .filter((t): t is string => Boolean(t))
    .sort()
    .pop();
  const sheetAge = now ? ageSeconds(sheetBuilt, now) : null;

  const leagues = useMemo(() => {
    const fromCoverage = (status?.coverage ?? [])
      .filter((c) => c.comparable && c.projections > 0)
      .map((c) => ({ league: c.league, count: c.projections as number | null }));
    const list = fromCoverage.length > 0 ? fromCoverage : FALLBACK_LEAGUES.map((l) => ({ league: l, count: null }));
    if (!list.some((l) => l.league === league)) list.unshift({ league, count: null });
    return list;
  }, [status, league]);
  const cachedSet = new Set((status?.cachedLeagues ?? []).map((c) => c.league));

  function toggleLeg(p: PricedRow, side: Side) {
    const id = `${p.row.id}:${side}`;
    if (slip.has(id)) {
      slip.remove(id);
      return;
    }
    const fair = side === "over" ? p.fair?.over : p.fair?.under;
    if (fair == null) return;
    slip.add({
      id,
      rowId: p.row.id,
      league: p.row.league,
      side,
      player: p.row.player,
      team: p.row.team,
      opponent: p.row.opponent,
      stat: p.row.stat,
      line: p.row.line,
      tier: p.row.tier,
      fixtureId: p.row.fixtureId,
      startsAt: p.row.startsAt,
      fairAtAdd: fair,
      addedAt: new Date().toISOString(),
    });
  }

  function logBet(p: PricedRow, o: Opportunity) {
    const stake = Math.round(sizeStake(o.kelly, settings.bankroll, settings.kellyMultiplier, settings.maxBetPct) * 100) / 100;
    ledger.add({
      id: newId("bet"),
      placedAt: new Date().toISOString(),
      kind: "straight",
      venue: o.quote.book,
      label: `${p.row.player} ${p.row.stat} ${o.quote.side === "over" ? "o" : "u"}${o.quote.line}`,
      stake,
      side: o.quote.side,
      line: o.quote.line,
      decimal: Math.round(o.netDecimal * 10000) / 10000,
      fairAtPlacement: o.fair,
      closingFair: null,
      result: "open",
    });
    setFlash(`Logged ${p.row.player} ${o.quote.side} ${o.quote.line} at ${bookLabel(o.quote.book)}, stake ${money(stake)}. Edit it in the Ledger.`);
  }

  function showOnly(what: "clearing" | "behind") {
    setLens("pickem");
    setPlaysOnly(what === "clearing");
    setBehindOnly(what === "behind");
    setGame("all");
    document.getElementById("board-table")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function replaceSlip(legs: SlipLeg[]) {
    slip.clear();
    for (const l of legs) slip.add(l);
    setFlash(`Your slip now holds these ${legs.length} picks. Open the Slip page to compare entry types and size the stake.`);
  }

  const err = payload?.error;
  const canForce = (err?.code === "not_due" || err?.code === "budget_guard") && lastPaid != null;
  const forceCost =
    lastPaid?.kind === "slot"
      ? lastPaid.more
        ? 1
        : (reads.find((s) => s.startsAt === lastPaid.startsAt)?.pages ?? 1)
      : lastPaid?.action === "more"
        ? CREDITS_PER_PAGE
        : reloadCost;

  const sheetOnly = (p: BoardLine) => p.sheet != null && p.sheet.row.basis !== "books";

  /** Where a line's price came from, for the Basis column. */
  function basis(p: BoardLine): string {
    if (!p.fair) return "—";
    if (sheetOnly(p)) return "cheat sheet only · low";
    const how =
      p.fair.method === "exact" ? "exact" : p.fair.method === "moved" && p.fair.typical != null ? `from ${p.fair.typical}` : "between numbers";
    return `${p.fair.books.length} bk · ${how} · ${p.fair.confidence}`;
  }

  function basisTitle(p: BoardLine): string | undefined {
    if (!p.fair) return undefined;
    const from =
      p.source === "sheet"
        ? "The line is from the free cheat sheet (top props only, no credits)."
        : p.source === "slot"
          ? "The line was loaded by game time and is priced by the extra books."
          : "The line is from the paid page.";
    if (sheetOnly(p)) return `${from} No sportsbook prices it, only the sheet, whose chances have run high: the edge counts about a quarter of its lean.`;
    const books = p.fair.books.map(bookLabel).join(", ");
    return p.fair.method === "exact"
      ? `${from} Priced by ${books}.`
      : p.fair.method === "moved" && p.fair.typical != null
        ? `${from} None of the books hangs ${p.row.line}, so their ${p.fair.typical} price is moved to it: ${books}.`
        : `${from} Read between the numbers the books hang: ${books}.`;
  }

  function behindBadge(p: BoardLine, className?: string) {
    const b = lineBehind(p);
    return b ? <BehindBadge b={b} line={p.row.line} lineAsOf={p.row.observedAt} pricesAsOf={pricedAt(p)} now={now} className={className} /> : null;
  }

  function detail(p: BoardLine) {
    return p.source === "sheet" ? (
      <SheetLineDetail line={p} now={now} canLoad={canLoad} />
    ) : (
      <PropDetail priced={p} now={now} loaded={p.source === "slot"} />
    );
  }

  function gameHeader(v: GameView) {
    return (
      <GameHeader view={v} canLoad={canLoad} busy={busy} now={now} pricing={pricingNote(v)} onLoad={loadGame} />
    );
  }

  function card(p: BoardLine) {
    const id = lineId(p);
    const open = expanded === id;
    const seen = now ? ageSeconds(p.row.observedAt, now) : null;
    return (
      <li key={id}>
        <div className="px-3 py-3">
          <button
            type="button"
            className="flex w-full items-start justify-between gap-3 text-left"
            onClick={() => setExpanded(open ? null : id)}
            aria-expanded={open}
          >
            <span className="min-w-0">
              <span className="block truncate text-[14px] text-[var(--fg)]">{p.row.player}</span>
              <span className="num block text-[12.5px] text-[var(--fg-muted)]">
                {p.row.stat} {p.row.line}
                {p.moved ? <span className="ml-1.5 text-[11px] text-[var(--fg-dim)]">was {p.moved.from}</span> : null}
              </span>
              <span className="block text-[11px] text-[var(--fg-dim)]">
                {p.row.team ?? "?"} vs {p.row.opponent ?? "?"} · {p.started ? "Started" : startTime(p.row.startsAt)}
              </span>
            </span>
            <span className="shrink-0 text-right">
              {p.bestLeg?.edge != null ? (
                <>
                  <span className="block text-[10.5px] text-[var(--fg-dim)]">
                    {p.bestLeg.side === "over" ? "More" : "Less"} {pct(p.bestLeg.counted, 1)} counted
                  </span>
                  <EdgeBar value={p.bestLeg.edge} scale={0.08} text={pts(p.bestLeg.edge)} />
                </>
              ) : (
                <span className="text-[11px] text-[var(--fg-dim)]">
                  {p.fair ? (p.row.tier === "standard" ? "—" : "payout unpublished") : "no fair price"}
                </span>
              )}
            </span>
          </button>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {behindBadge(p)}
            {p.row.tier !== "standard" ? <Badge tone="default">{p.row.tier}</Badge> : null}
            {isAdjusted(p) ? <Badge tone="muted">adj. payout</Badge> : null}
            {p.source !== "compare" ? (
              <Badge tone="outline">{p.source === "slot" ? "game load" : sheetOnly(p) && p.fair ? "sheet price only" : "free sheet"}</Badge>
            ) : null}
            <StatusPill state={lineFreshness(seen)} label={`Line ${seen != null ? ago(seen) : "age unknown"}`} title={clock(p.row.observedAt)} />
          </div>
          <div className="mt-2 flex items-center gap-2">
            {p.fair ? (
              p.legs.map((leg) => {
                const inSlip = slip.has(`${p.row.id}:${leg.side}`);
                const chance = leg.side === "over" ? p.fair!.over : p.fair!.under;
                return (
                  <button
                    key={leg.side}
                    onClick={() => toggleLeg(p, leg.side)}
                    aria-pressed={inSlip}
                    className={cn(
                      "flex h-10 flex-1 items-center justify-center gap-1.5 rounded-md border text-[13px]",
                      inSlip
                        ? "border-[var(--accent)] bg-[var(--accent)] text-white"
                        : "border-[var(--border)] text-[var(--fg-muted)] active:bg-[var(--panel-2)]",
                    )}
                  >
                    {inSlip ? <Check size={13} /> : <Plus size={13} />}
                    {leg.side === "over" ? "More" : "Less"} <span className="num">{pct(chance, 0)}</span>
                  </button>
                );
              })
            ) : (
              <span className="flex-1 text-[12px] text-[var(--fg-dim)]">No two-sided price, so nothing to add.</span>
            )}
            <button
              type="button"
              onClick={() => setExpanded(open ? null : id)}
              aria-label={open ? "Hide details" : "Show history and prices"}
              aria-expanded={open}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-[var(--border)] text-[var(--fg-dim)]"
            >
              {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            </button>
          </div>
        </div>
        {open ? detail(p) : null}
      </li>
    );
  }

  function tableRow(p: BoardLine) {
    const id = lineId(p);
    const open = expanded === id;
    const seen = now ? ageSeconds(p.row.observedAt, now) : null;
    return (
      <Fragment key={id}>
        <tr className="cursor-pointer" onClick={() => setExpanded(open ? null : id)}>
          <td className="w-6 text-[var(--fg-dim)]">{open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</td>
          <td className="whitespace-nowrap text-[var(--fg-muted)]">
            {p.started ? <Badge tone="outline">Started</Badge> : startTime(p.row.startsAt)}
          </td>
          <td className="whitespace-nowrap">
            <div>{p.row.player}</div>
            <div className="text-[11px] text-[var(--fg-dim)]">
              {p.row.team ?? "?"} vs {p.row.opponent ?? "?"}
            </div>
          </td>
          <td className="whitespace-nowrap">{p.row.stat}</td>
          <td className="r num">
            {p.row.line}
            {p.moved ? (
              <div className="text-[10.5px] text-[var(--fg-dim)]" title={`The ${p.moved.source === "compare" ? "paid page" : p.moved.source === "slot" ? "game load" : "free sheet"} saw ${p.moved.from} ${clock(p.moved.at)}`}>
                was {p.moved.from}
              </div>
            ) : null}
          </td>
          <td>
            <Badge tone={p.row.tier === "standard" ? "outline" : "default"}>{p.row.tier}</Badge>
            {behindBadge(p, "ml-1 whitespace-nowrap")}
            {isAdjusted(p) ? (
              <Badge
                tone="muted"
                className="ml-1"
                title="PrizePicks marks this line odds-adjusted: the app may pay less than the standard table, so the edge shown assumes a payout it may not get."
              >
                adj. payout
              </Badge>
            ) : null}
          </td>
          <td className="r num">{pct(p.fair?.over)}</td>
          <td className="r num">{pct(p.fair?.under)}</td>
          <td className="r">
            {p.bestLeg?.edge != null ? (
              <span
                className="inline-flex items-center gap-1.5"
                title={`${sheetOnly(p) ? "Cheat sheet" : "Market"} ${pct(p.bestLeg.fair)} · counted ${pct(p.bestLeg.counted)}${p.breakEven != null ? ` · break-even ${pct(p.breakEven)}` : ""}`}
              >
                <span className="text-[11px] text-[var(--fg-dim)]">{p.bestLeg.side === "over" ? "More" : "Less"}</span>
                <EdgeBar value={p.bestLeg.edge} scale={0.08} text={pts(p.bestLeg.edge)} />
              </span>
            ) : (
              <span className="text-[11px] text-[var(--fg-dim)]">
                {p.fair ? (p.row.tier === "standard" ? "—" : "payout unpublished") : "no fair"}
              </span>
            )}
          </td>
          <td className="whitespace-nowrap text-[11.5px] text-[var(--fg-muted)]" title={basisTitle(p)}>
            {basis(p)}
          </td>
          <td>
            <StatusPill state={lineFreshness(seen)} label={seen != null ? ago(seen) : "unknown"} title={clock(p.row.observedAt)} />
          </td>
          <td className="whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
            {p.fair
              ? p.legs.map((leg) => {
                  const inSlip = slip.has(`${p.row.id}:${leg.side}`);
                  return (
                    <button
                      key={leg.side}
                      onClick={() => toggleLeg(p, leg.side)}
                      aria-pressed={inSlip}
                      className={cn(
                        "mr-1 inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11.5px]",
                        inSlip
                          ? "border-[var(--accent)] bg-[var(--accent)] text-white"
                          : "border-[var(--border)] text-[var(--fg-muted)] hover:text-[var(--fg)]",
                      )}
                    >
                      {inSlip ? <Check size={11} /> : <Plus size={11} />}
                      {leg.side === "over" ? "More" : "Less"}
                    </button>
                  );
                })
              : null}
          </td>
        </tr>
        {open ? (
          <tr>
            <td colSpan={12} className="p-0">
              {detail(p)}
            </td>
          </tr>
        ) : null}
      </Fragment>
    );
  }

  return (
    <div className="space-y-4">
      <IntroCard />
      <SinceLastVisit now={now} />
      <PickOfDay
        cheat={cheat.data}
        cheatLoading={cheat.loading}
        onReloadCheat={() => void cheat.reload(true)}
        lastCheck={cheat.lastCheck}
        payouts={payouts}
        candidates={lines.candidates}
        boardsReady={lines.boardsReady}
        now={now}
        inSlip={slip.has}
        addToSlip={slip.add}
      />

      <AiAnalyst candidates={lines.candidates} payouts={payouts} now={now} inSlip={slip.has} addToSlip={slip.add} />

      {/* League tabs */}
      <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="League">
        {leagues.map((l) => (
          <button
            key={l.league}
            role="tab"
            aria-selected={l.league === league}
            onClick={() => setLeague(l.league)}
            className={cn(
              "rounded border px-2.5 py-1 text-[12.5px]",
              l.league === league
                ? "border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--fg)]"
                : "border-[var(--border)] text-[var(--fg-muted)] hover:text-[var(--fg)]",
            )}
          >
            {l.league}
            {l.count != null ? <span className="num ml-1.5 text-[11px] text-[var(--fg-dim)]">{l.count}</span> : null}
            {cachedSet.has(l.league) ? <span className="ml-1 text-[var(--accent)]" title="Cached locally">•</span> : null}
          </button>
        ))}
      </div>

      {/* Source health */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-4 py-2.5 text-[12px]">
        <StatusPill
          state={lineFreshness(lineAge)}
          label={`PrizePicks lines ${newestLine ? ago(lineAge) : "not loaded"}`}
          title={newestLine ? `Newest line observed ${clock(newestLine)}` : undefined}
        />
        {health ? (
          <StatusPill
            state={health.pricesAsOf ? (priceAge != null && priceAge > (health.staleAfterSeconds ?? 600) * 2 ? "stale" : "fresh") : "unknown"}
            label={`Paid page prices as of ${health.pricesAsOf ? `${clock(health.pricesAsOf)} (${ago(priceAge)})` : "—"}`}
            title={health.delaySeconds ? `${health.plan ?? ""} plan: prices run ${health.delaySeconds / 60}+ minutes behind real time` : undefined}
          />
        ) : null}
        <ExtraBooksPill health={payload?.books} now={now} />
        {sheetBuilt ? (
          <StatusPill
            state={lineFreshness(sheetAge)}
            label={`Free sheet ${ago(sheetAge)}`}
            title={`The free cheat sheet was built ${clock(sheetBuilt)}. It refreshes about every 10 minutes and lists top props only.`}
          />
        ) : null}
        {health?.nextUpdateAt ? (
          <span className="text-[var(--fg-muted)]">
            Next price update <span className="num text-[var(--fg)]">{nextDue ? `in ${until(health.nextUpdateAt, now)}` : "available"}</span>
          </span>
        ) : null}
        <span className="text-[var(--fg-muted)]">
          Credits{" "}
          <span className="num text-[var(--fg)]">
            {usage?.creditsRemaining ?? "?"}/{usage?.creditsLimit ?? "?"}
          </span>
          {usage?.resetAt ? <span className="text-[var(--fg-dim)]"> · reset {utcDate(usage.resetAt)} UTC</span> : null}
        </span>
        {health ? (
          <span className="text-[var(--fg-dim)]">
            Paid page: {health.rowCount} rows · {health.pages} page{health.pages === 1 ? "" : "s"} · fetched{" "}
            {ago(now ? ageSeconds(health.fetchedAt, now) : null)}
          </span>
        ) : null}
        <div className="ml-auto flex items-center gap-2">
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => spend("reload", false)} title={PAGE_TITLE}>
            <RefreshCw size={13} className={busy ? "animate-spin" : undefined} />
            {health ? `Refresh page · ${reloadCost} cr` : `Paid page · ${CREDITS_PER_PAGE} cr`}
          </Button>
          {health?.nextCursor ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => spend("more", false)} title={PAGE_TITLE}>
              More rows · {CREDITS_PER_PAGE} cr
            </Button>
          ) : null}
        </div>
      </div>

      {usage?.notice ? (
        <div className="rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-3 py-2 text-[12.5px]">
          <StatusPill state="warn" label="PrizePicks API" /> {usage.notice}
        </div>
      ) : null}
      {err ? (
        <div className="flex flex-wrap items-center gap-3 rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-3 py-2 text-[12.5px]">
          <StatusPill state="warn" label={err.code.replaceAll("_", " ")} />
          <span>
            {payload?.note ? `${payload.note} ` : ""}
            {err.message}
          </span>
          {err.upgradeUrl ? (
            <a className="link" href={err.upgradeUrl} target="_blank" rel="noreferrer">
              Plan options
            </a>
          ) : null}
          {canForce ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => lastPaid && run(lastPaid, true)}>
              Spend anyway · {forceCost} cr
            </Button>
          ) : null}
        </div>
      ) : payload?.note ? (
        <div className="rounded-md border border-[var(--border)] px-3 py-2 text-[12.5px] text-[var(--fg-muted)]">{payload.note}</div>
      ) : null}
      {flash ? (
        <div className="rounded-md border border-[var(--accent)]/50 bg-[var(--accent)]/10 px-3 py-2 text-[12.5px]">{flash}</div>
      ) : null}

      {/* KPIs */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          label={`PrizePicks legs clearing ${entry ? entryLabel(entry) : "break-even"}`}
          value={legsPlus.length}
          sub={entry ? `Single picks whose counted chance beats the ${pct(entry.breakEven, 2)} each pick needs (edge ≥ ${pts(settings.minEdge)} pts) · assumes the standard payout` : undefined}
          onClick={legsPlus.length > 0 ? () => showOnly("clearing") : undefined}
          action={`Show ${legsPlus.length === 1 ? "it" : "them"}`}
        />
        <StatTile
          label="Best leg edge"
          value={bestEdge != null ? `${pts(bestEdge)} pts` : "—"}
          sub={`Counted chance (the market's, less price noise) minus break-even · ${withFair} of ${allLines.length} lines have a fair price`}
        />
        <StatTile
          label="PrizePicks behind the books"
          value={behindCount}
          sub="Lines where the books hang a better number than PrizePicks', or their price has moved toward one side. Check the app still shows PrizePicks' number"
          onClick={behindCount > 0 ? () => showOnly("behind") : undefined}
          action={`Show ${behindCount === 1 ? "it" : "them"}`}
        />
        <StatTile
          label="+EV straight bets"
          value={betsPlus.length}
          sub={`FanDuel, BetRivers, Novig, Kalshi, Polymarket (paid page) · EV ≥ ${signedPct(settings.minEv, 0)} after fees`}
        />
      </div>

      {lens === "pickem" && entry ? (
        <BestEntry
          candidates={lines.candidates}
          now={now}
          payouts={payouts}
          entryKeySetting={settings.entryKey}
          minEdge={settings.minEdge}
          boardLeague={league}
          boardClearing={legsPlus.length}
          slipIds={slip.legs.map((l) => l.id)}
          replaceSlip={replaceSlip}
        />
      ) : null}

      {/* Controls */}
      <div id="board-table" className="flex scroll-mt-16 flex-wrap items-center gap-2">
        <div className="flex rounded-md border border-[var(--border)] p-0.5" role="tablist" aria-label="View">
          {(
            [
              ["pickem", "PrizePicks legs"],
              ["straight", "Straight bets"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              role="tab"
              aria-selected={lens === k}
              onClick={() => setLens(k)}
              className={cn(
                "rounded px-3 py-1 text-[12.5px]",
                lens === k ? "bg-[var(--panel-3)] text-[var(--fg)]" : "text-[var(--fg-muted)]",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        {lens === "pickem" ? (
          <Select
            className="h-8 w-auto text-[12.5px]"
            aria-label="Entry type for break-even"
            value={settings.entryKey}
            onChange={(e) => update({ entryKey: e.target.value })}
          >
            {payouts.entries.map((e) => (
              <option key={entryKey(e)} value={entryKey(e)}>
                {entryLabel(e)} · BE {pct(e.breakEven, 2)}
              </option>
            ))}
          </Select>
        ) : null}
        <Input
          className="h-8 w-52 text-[12.5px]"
          placeholder="Player, team or stat"
          aria-label="Search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <label className="flex items-center gap-1.5 text-[12.5px] text-[var(--fg-muted)]">
          <input type="checkbox" checked={playsOnly} onChange={(e) => setPlaysOnly(e.target.checked)} />
          Plays only
        </label>
        {lens === "pickem" ? (
          <label
            className="flex items-center gap-1.5 text-[12.5px] text-[var(--fg-muted)]"
            title="Only lines where the books' number, or their price on it, has moved past PrizePicks'"
          >
            <input type="checkbox" checked={behindOnly} onChange={(e) => setBehindOnly(e.target.checked)} />
            PrizePicks behind
          </label>
        ) : null}
        <label className="flex items-center gap-1.5 text-[12.5px] text-[var(--fg-muted)]">
          <input type="checkbox" checked={hideStarted} onChange={(e) => setHideStarted(e.target.checked)} />
          Hide started
        </label>
        {lens === "pickem" ? (
          <>
            <label className="flex items-center gap-1.5 text-[12.5px] text-[var(--fg-muted)]">
              <input type="checkbox" checked={allTiers} onChange={(e) => setAllTiers(e.target.checked)} />
              Show goblins &amp; demons
            </label>
            <label
              className="flex items-center gap-1.5 text-[12.5px] text-[var(--fg-muted)]"
              title="Lines no book prices at or near PrizePicks' number (often stats books don't offer)"
            >
              <input type="checkbox" checked={showUnpriced} onChange={(e) => setShowUnpriced(e.target.checked)} />
              Lines without a fair price
            </label>
            <label className="flex items-center gap-1.5 text-[12.5px] text-[var(--fg-muted)]">
              <input type="checkbox" checked={grouped} onChange={(e) => setGrouped(e.target.checked)} />
              Group by game
            </label>
          </>
        ) : null}
        <span className="ml-auto text-[11.5px] text-[var(--fg-dim)]">
          Fair = {settings.devigMethod} de-vig, weighted {Object.entries(settings.bookWeights).map(([b, w]) => `${bookLabel(b)} ${w}`).join(" · ")}{" "}
          <Link className="link" href="/settings">
            change
          </Link>
        </span>
      </div>

      {/* Games */}
      {!loading && games.length > 0 ? (
        <div className="space-y-2">
          <GameChips
            views={chipViews}
            total={shownLines.length}
            selected={game}
            onSelect={(k) => {
              setGame(k);
              setExpanded(null);
            }}
          />
          {selectedView ? (
            <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)]">{gameHeader(selectedView)}</div>
          ) : null}
          {game === "all" && canLoad && reads.length === 0 ? (
            <p className="text-[12px] leading-relaxed text-[var(--fg-muted)]">
              Credits buy rows, not games: the paid page is 100 rows of the API&apos;s choosing for 5 credits, which
              arrive one game at a time and are mostly goblins and demons. Pick a game to load every standard line
              starting at its time instead, 100 per credit, priced by the extra books.
            </p>
          ) : null}
        </div>
      ) : null}

      {lens === "pickem" && adjustedShown > 0 ? (
        <p className="text-[12px] leading-relaxed text-[var(--fg-muted)]">
          <StatusPill state="warn" label="Payout check" /> {adjustedShown} line{adjustedShown === 1 ? " is" : "s are"} marked
          odds-adjusted by PrizePicks (per the free cheat sheet, which lists top props only; the rest are unknown). Edge here
          assumes the standard payout and the app may pay less, so check the payout it shows before you enter.
        </p>
      ) : null}

      {/* Table */}
      <div className="overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--panel)]">
        {loading ? (
          <div className="p-6 text-[13px] text-[var(--fg-dim)]">Loading cached board…</div>
        ) : allLines.length === 0 && !health ? (
          status && !status.configured ? (
            <div className="p-6 text-[13px]">
              Add <code className="num">PRIZEPICKS_API_KEY</code> to <code className="num">.env.local</code> and restart the dev
              server.
            </div>
          ) : (
            <div className="space-y-3 p-6 text-[13px]">
              <div>
                Nothing loaded for {league} yet, and the free cheat sheet lists no {league} lines right now. The paid page
                holds 100 rows with live book prices.
              </div>
              <Button size="sm" disabled={busy} onClick={() => spend("reload", false)} title={PAGE_TITLE}>
                Fetch {league} · {CREDITS_PER_PAGE} credits
              </Button>
            </div>
          )
        ) : lens === "pickem" ? (
          <>
          {/* Phone: one card per line */}
          <ul className="divide-y divide-[var(--grid)] md:hidden">
            {sections.map((s) => (
              <Fragment key={s.view?.game.key ?? "all"}>
                {s.view ? <li className="bg-[var(--panel-2)]">{gameHeader(s.view)}</li> : null}
                {s.rows.map(card)}
              </Fragment>
            ))}
            {pickemRows.length === 0 ? <li className="p-6 text-[13px] text-[var(--fg-dim)]">{noRows}</li> : null}
          </ul>
          <table className="desk-table hidden md:table">
            <thead>
              <tr>
                <th aria-label="Expand" />
                <th>Start</th>
                <th>Player</th>
                <th>Stat</th>
                <th className="r">Line</th>
                <th>Tier</th>
                <th className="r">Fair over</th>
                <th className="r">Fair under</th>
                <th
                  className="r"
                  title="The counted chance minus the break-even each pick needs. Counted: the market's chance less the noise in its prices, so a line one book prices high doesn't outrank one six books agree on."
                >
                  Edge vs BE
                </th>
                <th>Basis</th>
                <th>Line seen</th>
                <th>Add to slip</th>
              </tr>
            </thead>
            <tbody>
              {sections.map((s) => (
                <Fragment key={s.view?.game.key ?? "all"}>
                  {s.view ? (
                    <tr>
                      <td colSpan={12} className="bg-[var(--panel-2)] p-0">
                        {gameHeader(s.view)}
                      </td>
                    </tr>
                  ) : null}
                  {s.rows.map(tableRow)}
                </Fragment>
              ))}
              {pickemRows.length === 0 ? (
                <tr>
                  <td colSpan={12} className="p-6 text-[var(--fg-dim)]">
                    {noRows}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
          </>
        ) : (
          <>
          {/* Phone: one card per bet */}
          <ul className="divide-y divide-[var(--grid)] md:hidden">
            {straightRows.map(({ p, o }) => {
              const stake = sizeStake(o.kelly, settings.bankroll, settings.kellyMultiplier, settings.maxBetPct);
              return (
                <li key={`${p.row.id}-${o.quote.book}-${o.quote.side}-${o.quote.line}`} className="px-3 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate text-[14px] text-[var(--fg)]">
                        {p.row.player} <span className="text-[var(--fg-muted)]">· {p.row.stat}</span>
                      </div>
                      <div className="num text-[12.5px] text-[var(--fg-muted)]">
                        {o.quote.side === "over" ? "Over" : "Under"} {o.quote.line} at {bookLabel(o.quote.book)} ·{" "}
                        {o.quote.contract != null ? `${(o.quote.contract * 100).toFixed(1)}¢` : american(o.quote.american)}
                      </div>
                      <div className="text-[11px] text-[var(--fg-dim)]">
                        {startTime(p.row.startsAt)} · fair {pct(o.fair)} from {o.fairBooks.map(bookLabel).join(", ")} · price{" "}
                        {o.quote.stale ? "stale, " : ""}
                        {ago(now ? ageSeconds(o.quote.observedAt, now) : null)}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <EdgeBar value={o.ev} scale={0.1} text={signedPct(o.ev)} />
                      <div className="text-[10.5px] text-[var(--fg-dim)]">EV per $1</div>
                    </div>
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="text-[12px] text-[var(--fg-muted)]">
                      Kelly stake <span className="num text-[var(--fg)]">{stake > 0 ? money(stake) : "—"}</span>
                    </span>
                    <Button size="sm" variant="ghost" className="h-9 px-3" onClick={() => logBet(p, o)}>
                      Log bet
                    </Button>
                  </div>
                </li>
              );
            })}
            {straightRows.length === 0 ? (
              <li className="p-6 text-[13px] text-[var(--fg-dim)]">
                No priced bets match these filters.{health ? "" : " Straight bets need the paid page's live book prices."}
              </li>
            ) : null}
          </ul>
          <table className="desk-table hidden md:table">
            <thead>
              <tr>
                <th>Start</th>
                <th>Player · stat</th>
                <th>Venue</th>
                <th>Bet</th>
                <th className="r">Quoted</th>
                <th className="r">All-in</th>
                <th className="r">Fair</th>
                <th className="r">EV</th>
                <th className="r">Stake</th>
                <th>Fair from</th>
                <th>Price set</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {straightRows.map(({ p, o }) => {
                const stake = sizeStake(o.kelly, settings.bankroll, settings.kellyMultiplier, settings.maxBetPct);
                return (
                  <tr key={`${p.row.id}-${o.quote.book}-${o.quote.side}-${o.quote.line}`}>
                    <td className="whitespace-nowrap text-[var(--fg-muted)]">{startTime(p.row.startsAt)}</td>
                    <td className="whitespace-nowrap">
                      {p.row.player} <span className="text-[var(--fg-muted)]">· {p.row.stat}</span>
                    </td>
                    <td>{bookLabel(o.quote.book)}</td>
                    <td className="num whitespace-nowrap">
                      {o.quote.side === "over" ? "Over" : "Under"} {o.quote.line}
                    </td>
                    <td className="r num">{o.quote.contract != null ? `${(o.quote.contract * 100).toFixed(1)}¢` : american(o.quote.american)}</td>
                    <td className="r num">{americanFromDecimal(o.netDecimal)}</td>
                    <td className="r num">{pct(o.fair)}</td>
                    <td className="r">
                      <EdgeBar value={o.ev} scale={0.1} text={signedPct(o.ev)} />
                    </td>
                    <td className="r num">{stake > 0 ? money(stake) : "—"}</td>
                    <td className="whitespace-nowrap text-[11.5px] text-[var(--fg-muted)]">
                      {o.fairBooks.map(bookLabel).join(", ")}
                      {o.fairMethod === "moved" ? " · moved" : o.fairMethod === "interpolated" ? " · between numbers" : ""} · {o.fairConfidence}
                    </td>
                    <td className="whitespace-nowrap text-[11.5px] text-[var(--fg-muted)]">
                      {o.quote.stale ? "stale · " : ""}
                      {ago(now ? ageSeconds(o.quote.observedAt, now) : null)}
                    </td>
                    <td>
                      <Button size="sm" variant="ghost" className="h-6 px-2 text-[11.5px]" onClick={() => logBet(p, o)}>
                        Log
                      </Button>
                    </td>
                  </tr>
                );
              })}
              {straightRows.length === 0 ? (
                <tr>
                  <td colSpan={12} className="p-6 text-[var(--fg-dim)]">
                    No priced bets match these filters.{health ? "" : " Straight bets need the paid page's live book prices."}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
          </>
        )}
      </div>
      {health?.warnings.length ? (
        <ul className="text-[11.5px] text-[var(--fg-dim)]">
          {health.warnings.map((w) => (
            <li key={w}>API note: {w}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
