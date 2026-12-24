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
import { SitPill } from "@/components/research/sit-pill";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { chip } from "@/components/ui/chip";
import { EdgeBar } from "@/components/ui/edge-bar";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { StatTile } from "@/components/ui/stat-tile";
import { Term } from "@/components/ui/term";
import { BestEntry } from "@/components/board/best-entry";
import { earlyStory } from "@/lib/behind";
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
  sureEdge,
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
import { cheatIndex, matchup, normName, propKey } from "@/lib/pick";
import { sizeStake } from "@/lib/pricing/ev";
import { entryKey, entryLabel } from "@/lib/pricing/pickem";
import { priceRow, uniqueOpportunities, type Opportunity, type PricedRow } from "@/lib/pricing/price-row";
import type { BoardPayload, Side } from "@/lib/types";
import { bookLabel, tradesProps } from "@/lib/types";
import { cn } from "@/lib/utils";
import { onlyOnBoard } from "@/lib/full-board";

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
  // "doncic" finds Dončić.
  const name = normName(q);
  return (
    p.row.player.toLowerCase().includes(s) ||
    (name !== "" && normName(p.row.player).includes(name)) ||
    p.row.stat.toLowerCase().includes(s) ||
    (p.row.team ?? "").toLowerCase().includes(s) ||
    (p.row.opponent ?? "").toLowerCase().includes(s)
  );
}

/** A time the board hasn't caught up with, or nothing. */
const newer = (at: string | null | undefined, have: string | null | undefined) => (at && (!have || at > have) ? at : "");

/** Unique per line across sources (a moved goblin line can share its projection id). */
const lineId = (p: BoardLine) => `${p.source}:${p.row.id}:${p.row.line}`;

/** Lines drawn before the rest are asked for, in each game and in one long list. The whole board is several hundred, and a phone feels every one. */
const FIRST = { game: 8, list: 60 };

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
  /** The games, and the long list, asked for in full. */
  const [inFull, setInFull] = useState<ReadonlySet<string>>(new Set());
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

  // The extra books are read while the desk is open (the cheat sheet asks for it), and the check before
  // games loads more lines. When either lands, read the saved board again (free) to pick them up.
  const boardBooksRead = newestExtraRead(payload?.books);
  const landed = [
    newer(newestExtraRead(cheat.data?.books), boardBooksRead),
    newer(cheat.data?.pregame?.today?.pages.filter((p) => p.league === league).at(-1)?.at, payload?.pages?.at(-1)?.fetchedAt),
  ].join("|");
  const rereadFor = useRef<string | null>(null);
  useEffect(() => {
    if (!payload || landed === "|" || rereadFor.current === landed) return;
    rereadFor.current = landed;
    let cancelled = false;
    readBoard(league).then((p) => {
      if (!cancelled) setPayload(p);
    });
    return () => {
      cancelled = true;
    };
  }, [payload, landed, league]);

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

  // Three sources, one line per prop: the paid page, lines loaded by game time or before games, the free sheet with PrizePicks' whole board.
  const allLines = useMemo(() => {
    const page: BoardLine[] = priced.map((p) => ({ ...p, source: "compare" }));
    const loaded: BoardLine[] = [...(payload?.slots ?? []), ...(payload?.pages ?? [])]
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
        .filter((p) => !playsOnly || (sureEdge(p) ?? -1) >= settings.minEdge)
        .filter((p) => !behindOnly || lineBehind(p) != null),
    [allLines, allTiers, hideStarted, showUnpriced, query, playsOnly, behindOnly, settings.minEdge],
  );

  const pickemRows = useMemo(() => {
    const edgeOf = (p: BoardLine) => sureEdge(p) ?? (p.fair ? -0.5 : -1);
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
          clearing: shown.filter((l) => (sureEdge(l) ?? -1) >= settings.minEdge).length,
          best: shown.reduce<number | null>((m, l) => {
            const edge = sureEdge(l);
            return edge != null ? Math.max(m ?? -1, edge) : m;
          }, null),
          slot: slots.find((s) => s.games.some((x) => x.key === g.key)) ?? null,
          read: readFor(g, reads),
        };
      }),
    [games, shownLines, gameOf, slots, reads, settings.minEdge],
  );
  const chipViews = views.filter((v) => !(hideStarted && v.game.started) || v.game.key === game);
  const selectedView = game === "all" ? null : (views.find((v) => v.game.key === game) ?? null);
  const sections = (
    game === "all" && grouped
      ? views.map((v) => ({ key: v.game.key, view: v as GameView | null, rows: pickemRows.filter((p) => gameOf.get(lineId(p)) === v.game.key) })).filter((s) => s.rows.length > 0)
      : [{ key: `list|${game}`, view: null, rows: pickemRows }]
  ).map((s) => {
    const first = s.view && !query.trim() ? FIRST.game : FIRST.list;
    // Not for the sake of two or three.
    const more = inFull.has(s.key) || s.rows.length <= first + 3 ? 0 : s.rows.length - first;
    return { ...s, rows: more ? s.rows.slice(0, first) : s.rows, more };
  });
  // A game's heading gives its start, so its rows needn't: without the column the table fits a laptop.
  const showStart = game === "all" && !grouped;
  const columns = showStart ? 12 : 11;
  const showRest = (s: (typeof sections)[number]) => (
    <Button variant="ghost" size="sm" className="h-10 md:h-8" onClick={() => setInFull((x) => new Set(x).add(s.key))}>
      Show {s.more} more{s.view ? ` in ${s.view.game.label}` : ""}
    </Button>
  );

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
  const legsPlus = live.filter((p) => (sureEdge(p) ?? -1) >= settings.minEdge);
  const bestEdge = legsPlus.reduce<number | null>((m, p) => Math.max(m ?? -1, p.bestLeg!.edge!), null);
  const behindCount = live.filter((p) => lineBehind(p) != null).length;
  const betsPlus = uniqueOpportunities(live).filter(({ o }) => o.ev >= settings.minEv);
  const withFair = allLines.filter((p) => p.fair).length;

  const payoutIndex = useMemo(() => cheatIndex(cheat.data?.sheets ?? []), [cheat.data]);
  const isAdjusted = (p: PricedRow) => payoutIndex.get(propKey(p.row.player, p.row.stat, p.row.line)) === true;
  const adjustedShown = pickemRows.filter(isAdjusted).length;
  const cachedLeagueList = useMemo(() => status?.cachedLeagues.map((c) => c.league) ?? null, [status]);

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
  const wholeBoard = cheat.data?.pregame?.board ?? null;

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
    slip.fill(legs);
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
  const fromBoard = (p: BoardLine) => p.sheet != null && onlyOnBoard(p.sheet.row);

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
        ? fromBoard(p)
          ? "The line is from PrizePicks' whole board, which the desk reads without credits as games get close."
          : "The line is from the free cheat sheet (top props only, no credits)."
        : p.source === "slot"
          ? "The line was loaded from PrizePicks and is priced by the extra books."
          : "The line is from the paid page.";
    if (sheetOnly(p)) return `${from} No sportsbook prices it, only the sheet, whose chances have run high: the edge counts about a quarter of its lean.`;
    const books = p.fair.books.map(bookLabel).join(", ");
    return p.fair.method === "exact"
      ? `${from} Priced by ${books}.`
      : p.fair.method === "moved" && p.fair.typical != null
        ? `${from} None of the books hangs ${p.row.line}, so their ${p.fair.typical} price is moved to it: ${books}.`
        : `${from} Read between the numbers the books hang: ${books}.`;
  }

  /** What stands where a line's edge would while it has none to count on. */
  function noEdge(p: BoardLine, unpriced: string) {
    const waits = p.bestLeg?.edge != null;
    return (
      <span className="text-[12px] text-[var(--fg-dim)]" title={waits ? earlyStory(p.row.since) : undefined}>
        {waits ? "waits for new prices" : p.fair ? (p.row.tier === "standard" ? "—" : "payout unpublished") : unpriced}
      </span>
    );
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

  /** Marks a player the injury report says may not play. */
  const sitPill = (p: BoardLine, className?: string) =>
    p.started ? null : <SitPill who={lines.availability.find(p.row)} startsAt={p.row.startsAt} className={className} />;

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
              <span className="block truncate text-[15px] font-medium text-[var(--fg)]">{p.row.player}</span>
              <span className="num block text-[14px] text-[var(--fg-muted)]">
                {p.row.stat} {p.row.line}
                {p.moved ? <span className="ml-1.5 text-[12px] text-[var(--fg-dim)]">was {p.moved.from}</span> : null}
              </span>
              <span className="block text-[12px] text-[var(--fg-dim)]">
                {matchup(p.row)} · {p.started ? "Started" : startTime(p.row.startsAt)}
              </span>
            </span>
            <span className="shrink-0 text-right">
              {p.bestLeg?.edge != null && sureEdge(p) != null ? (
                <>
                  <span className="block text-[12px] text-[var(--fg-dim)]">
                    {p.bestLeg.side === "over" ? "More" : "Less"} {pct(p.bestLeg.counted, 1)} counted
                  </span>
                  <EdgeBar value={p.bestLeg.edge} scale={0.08} text={pts(p.bestLeg.edge)} />
                </>
              ) : (
                noEdge(p, "no fair price")
              )}
            </span>
          </button>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {sitPill(p)}
            {behindBadge(p)}
            {p.row.tier !== "standard" ? <Badge tone="default">{p.row.tier}</Badge> : null}
            {isAdjusted(p) ? <span className="text-[13px] text-[var(--fg-dim)]">Adj. payout</span> : null}
            {p.source !== "compare" ? (
              <Badge tone="outline">{p.source === "slot" ? "loaded" : sheetOnly(p) && p.fair ? "sheet price only" : fromBoard(p) ? "whole board" : "free sheet"}</Badge>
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
                      "flex h-11 flex-1 items-center justify-center gap-1.5 rounded-lg text-[14px] font-medium",
                      inSlip ? "bg-[var(--accent-strong)] text-[var(--accent-fg)]" : "bg-[var(--panel-3)] text-[var(--fg)] active:brightness-125",
                    )}
                  >
                    {inSlip ? <Check size={13} /> : <Plus size={13} />}
                    {leg.side === "over" ? "More" : "Less"} <span className="num">{pct(chance, 0)}</span>
                  </button>
                );
              })
            ) : (
              <span className="flex-1 text-[13px] text-[var(--fg-dim)]">No fair price, so nothing to add.</span>
            )}
            <button
              type="button"
              onClick={() => setExpanded(open ? null : id)}
              aria-label={open ? "Hide details" : "Show history and prices"}
              aria-expanded={open}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[var(--panel-2)] text-[var(--fg-muted)]"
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
          {showStart ? (
            <td className="whitespace-nowrap text-[var(--fg-muted)]">
              {p.started ? <Badge tone="outline">Started</Badge> : startTime(p.row.startsAt)}
            </td>
          ) : null}
          <td className="whitespace-nowrap">
            <div>
              {p.row.player}
              {sitPill(p, "ml-1.5")}
            </div>
            <div className="text-[12px] text-[var(--fg-dim)]">
              {matchup(p.row)}
            </div>
          </td>
          <td className="whitespace-nowrap">{p.row.stat}</td>
          <td className="r num">
            {p.row.line}
            {p.moved ? (
              <div className="text-[12px] text-[var(--fg-dim)]" title={`The ${p.moved.source === "compare" ? "paid page" : p.moved.source === "slot" ? "loaded line" : "free sheet"} saw ${p.moved.from} ${clock(p.moved.at)}`}>
                was {p.moved.from}
              </div>
            ) : null}
          </td>
          <td>
            {p.row.tier === "standard" ? (
              <span
                className="whitespace-nowrap text-[13px] text-[var(--fg-dim)]"
                title={isAdjusted(p) ? "PrizePicks marks this line odds-adjusted: the app may pay less than the standard table, so the edge shown assumes a payout it may not get." : undefined}
              >
                {isAdjusted(p) ? "Adj. payout" : "Standard"}
              </span>
            ) : (
              <Badge>{p.row.tier}</Badge>
            )}
            {behindBadge(p, "ml-1 whitespace-nowrap")}
          </td>
          <td className="r num">{pct(p.fair?.over)}</td>
          <td className="r num">{pct(p.fair?.under)}</td>
          <td className="r">
            {p.bestLeg?.edge != null && sureEdge(p) != null ? (
              <span
                className="inline-flex items-center gap-1.5"
                title={`${sheetOnly(p) ? "Cheat sheet" : "Market"} ${pct(p.bestLeg.fair)} · counted ${pct(p.bestLeg.counted)}${p.breakEven != null ? ` · break-even ${pct(p.breakEven)}` : ""}`}
              >
                <span className="text-[12px] text-[var(--fg-dim)]">{p.bestLeg.side === "over" ? "More" : "Less"}</span>
                <EdgeBar value={p.bestLeg.edge} scale={0.08} text={pts(p.bestLeg.edge)} />
              </span>
            ) : (
              noEdge(p, "no fair")
            )}
          </td>
          <td className="whitespace-nowrap text-[12px] text-[var(--fg-muted)]" title={basisTitle(p)}>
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
                        "mr-1 inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-[13px]",
                        inSlip ? "bg-[var(--accent-strong)] text-[var(--accent-fg)]" : "bg-[var(--panel-3)] text-[var(--fg)] hover:brightness-125",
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
            <td colSpan={columns} className="p-0">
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
        availability={lines.availability}
        now={now}
        inSlip={slip.has}
        addToSlip={slip.add}
      />

      <AiAnalyst candidates={lines.candidates} payouts={payouts} now={now} inSlip={slip.has} addToSlip={slip.add} />

      {/* League tabs */}
      <div className="-mx-3 flex gap-1.5 overflow-x-auto px-3 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0" role="tablist" aria-label="League">
        {leagues.map((l) => (
          <button
            key={l.league}
            role="tab"
            aria-selected={l.league === league}
            onClick={() => setLeague(l.league)}
            className={chip(l.league === league)}
          >
            {l.league}
            {l.count != null ? <span className={`num text-[12px] ${l.league === league ? "" : "text-[var(--fg-dim)]"}`}>{l.count}</span> : null}
            {cachedSet.has(l.league) ? <span className="text-[var(--accent)]" title="Cached locally">•</span> : null}
          </button>
        ))}
      </div>

      {/* Source health */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl bg-[var(--panel)] px-4 py-2.5 text-[13px]">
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
        {wholeBoard ? (
          <StatusPill
            state={lineFreshness(ageSeconds(wholeBoard.at, now))}
            label={`Whole board ${ago(ageSeconds(wholeBoard.at, now))}`}
            title={`${wholeBoard.lines.toLocaleString()} normal PrizePicks lines, read ${clock(wholeBoard.at)} without credits. ${wholeBoard.whole ? "Only goblins and demons aren't on it" : "It leaves out whole numbers, goblins and demons"}.`}
          />
        ) : null}
        {health?.nextUpdateAt ? (
          <span className="hidden text-[var(--fg-muted)] sm:inline">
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
          <span className="hidden text-[var(--fg-dim)] sm:inline">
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
        <div className="rounded-lg bg-[var(--panel-2)] px-3 py-2 text-[13px]">
          <StatusPill state="warn" label="PrizePicks API" /> {usage.notice}
        </div>
      ) : null}
      {err ? (
        <div className="flex flex-wrap items-center gap-3 rounded-lg bg-[var(--panel-2)] px-3 py-2 text-[13px]">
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
        <div className="rounded-lg bg-[var(--panel-2)] px-3 py-2 text-[13px] text-[var(--fg-muted)]">{payload.note}</div>
      ) : null}
      {flash ? (
        <div className="rounded-lg bg-[var(--tint)] px-3 py-2 text-[13px]">{flash}</div>
      ) : null}

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        <StatTile
          brief
          label={
            <>
              Picks that clear <Term id="breakEven">break-even</Term>
            </>
          }
          value={legsPlus.length}
          sub={entry ? `Each needs ${pct(entry.breakEven, 1)} on a ${entryLabel(entry)}, plus your ${pts(settings.minEdge)} pt margin. At the standard payout` : undefined}
          onClick={legsPlus.length > 0 ? () => showOnly("clearing") : undefined}
          action={`Show ${legsPlus.length === 1 ? "it" : "them"}`}
        />
        <StatTile
          brief
          label={
            <>
              Best <Term id="edge">edge</Term> on one pick
            </>
          }
          value={bestEdge != null ? `${pts(bestEdge)} pts` : "—"}
          sub={`How far its chance is from what it needs. ${withFair} of ${allLines.length} lines have a price`}
        />
        <StatTile
          brief
          label={<Term id="behind">PrizePicks behind the books</Term>}
          value={behindCount}
          sub="The books moved and PrizePicks hasn't. Check the app still shows its number"
          onClick={behindCount > 0 ? () => showOnly("behind") : undefined}
          action={`Show ${behindCount === 1 ? "it" : "them"}`}
        />
        <StatTile
          brief
          label={
            <>
              <Term id="ev">+EV</Term> bets at sportsbooks
            </>
          }
          value={betsPlus.length}
          sub={`FanDuel, BetRivers, Novig, Kalshi, Polymarket. EV of ${signedPct(settings.minEv, 0)} or more after fees`}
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
        <div className="flex rounded-lg bg-[var(--panel)] p-0.5" role="tablist" aria-label="View">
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
                "h-9 rounded-md px-3 text-[13px] md:h-8",
                lens === k ? "bg-[var(--panel-3)] font-medium text-[var(--fg)]" : "text-[var(--fg-muted)] hover:text-[var(--fg)]",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        {lens === "pickem" ? (
          <Select
            className="h-9 w-auto md:h-8 text-[13px]"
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
          className="h-8 w-52 text-[13px]"
          placeholder="Player, team or stat"
          aria-label="Search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <label className="flex items-center gap-1.5 text-[13px] text-[var(--fg-muted)]">
          <input type="checkbox" checked={playsOnly} onChange={(e) => setPlaysOnly(e.target.checked)} />
          Plays only
        </label>
        {lens === "pickem" ? (
          <label
            className="flex items-center gap-1.5 text-[13px] text-[var(--fg-muted)]"
            title="Only lines where the books' number, or their price on it, has moved past PrizePicks'"
          >
            <input type="checkbox" checked={behindOnly} onChange={(e) => setBehindOnly(e.target.checked)} />
            PrizePicks behind
          </label>
        ) : null}
        <label className="flex items-center gap-1.5 text-[13px] text-[var(--fg-muted)]">
          <input type="checkbox" checked={hideStarted} onChange={(e) => setHideStarted(e.target.checked)} />
          Hide started
        </label>
        {lens === "pickem" ? (
          <>
            <label className="flex items-center gap-1.5 text-[13px] text-[var(--fg-muted)]">
              <input type="checkbox" checked={allTiers} onChange={(e) => setAllTiers(e.target.checked)} />
              Show goblins &amp; demons
            </label>
            <label
              className="flex items-center gap-1.5 text-[13px] text-[var(--fg-muted)]"
              title="Lines no book prices at or near PrizePicks' number (often stats books don't offer)"
            >
              <input type="checkbox" checked={showUnpriced} onChange={(e) => setShowUnpriced(e.target.checked)} />
              Lines without a fair price
            </label>
            <label className="flex items-center gap-1.5 text-[13px] text-[var(--fg-muted)]">
              <input type="checkbox" checked={grouped} onChange={(e) => setGrouped(e.target.checked)} />
              Group by game
            </label>
          </>
        ) : null}
        <span className="text-[13px] text-[var(--fg-dim)] lg:ml-auto">
          <Term
            title="How the fair chance is set"
            text={`Each book's cut comes out (${settings.devigMethod} method), then the prices are averaged. Weights: ${Object.entries(settings.bookWeights)
              .filter(([b]) => tradesProps(b))
              .map(([b, w]) => `${bookLabel(b)} ${w}`)
              .join(", ")}. Polymarket's don't count: almost nobody trades player props there.`}
          >
            Book weights
          </Term>{" "}
          ·{" "}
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
            <div className="rounded-xl bg-[var(--panel)]">{gameHeader(selectedView)}</div>
          ) : null}
          {game === "all" && canLoad && reads.length === 0 ? (
            <p className="text-[13px] leading-relaxed text-[var(--fg-muted)]">
              Pick a game to load every standard line starting at its time, 100 per credit.{" "}
              <Term
                title="Credits buy rows, not games"
                text="The paid page is 100 rows of the API's choosing for 5 credits. They arrive one game at a time and are mostly goblins and demons, so loading a game's start time gets you more for less."
              >
                Why not the paid page?
              </Term>
            </p>
          ) : null}
        </div>
      ) : null}

      {lens === "pickem" && adjustedShown > 0 ? (
        <p className="text-[13px] leading-relaxed text-[var(--fg-muted)]">
          <StatusPill state="warn" label="Payout check" /> {adjustedShown} line{adjustedShown === 1 ? " is" : "s are"} marked{" "}
          <Term id="adjusted">odds-adjusted</Term>, so the app may pay less than the edge here assumes. Check the payout it shows before you enter.
        </p>
      ) : null}

      {/* Table */}
      <div className="overflow-x-auto rounded-xl bg-[var(--panel)]">
        {loading ? (
          <div className="p-6 text-[14px] text-[var(--fg-dim)]">Loading cached board…</div>
        ) : allLines.length === 0 && !health ? (
          status && !status.configured ? (
            <div className="p-6 text-[14px]">
              Add <code className="num">PRIZEPICKS_API_KEY</code> to <code className="num">.env.local</code> and restart the dev
              server.
            </div>
          ) : (
            <div className="space-y-3 p-6 text-[14px]">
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
              <Fragment key={s.key}>
                {s.view ? <li className="bg-[var(--panel-2)]">{gameHeader(s.view)}</li> : null}
                {s.rows.map(card)}
                {s.more ? <li className="px-1 py-1">{showRest(s)}</li> : null}
              </Fragment>
            ))}
            {pickemRows.length === 0 ? <li className="p-6 text-[14px] text-[var(--fg-dim)]">{noRows}</li> : null}
          </ul>
          <table className="desk-table hidden md:table">
            <thead>
              <tr>
                <th aria-label="Expand" />
                {showStart ? <th>Start</th> : null}
                <th>Player</th>
                <th>Stat</th>
                <th className="r">Line</th>
                <th>
                  <Term id="altLines">Type</Term>
                </th>
                <th className="r">
                  <Term id="fair">Fair: More</Term>
                </th>
                <th className="r">
                  <Term id="fair">Fair: Less</Term>
                </th>
                <th className="r">
                  <Term id="edge">Edge</Term>
                </th>
                <th>
                  <Term id="confidence">Priced by</Term>
                </th>
                <th>
                  <Term id="stale">Line seen</Term>
                </th>
                <th>Add to slip</th>
              </tr>
            </thead>
            <tbody>
              {sections.map((s) => (
                <Fragment key={s.key}>
                  {s.view ? (
                    <tr>
                      <td colSpan={columns} className="bg-[var(--panel-2)] p-0">
                        {gameHeader(s.view)}
                      </td>
                    </tr>
                  ) : null}
                  {s.rows.map(tableRow)}
                  {s.more ? (
                    <tr>
                      <td colSpan={columns} className="px-1 py-1">
                        {showRest(s)}
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              ))}
              {pickemRows.length === 0 ? (
                <tr>
                  <td colSpan={columns} className="p-6 text-[var(--fg-dim)]">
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
                      <div className="num text-[13px] text-[var(--fg-muted)]">
                        {o.quote.side === "over" ? "Over" : "Under"} {o.quote.line} at {bookLabel(o.quote.book)} ·{" "}
                        {o.quote.contract != null ? `${(o.quote.contract * 100).toFixed(1)}¢` : american(o.quote.american)}
                      </div>
                      <div className="text-[12px] text-[var(--fg-dim)]">
                        {startTime(p.row.startsAt)} · fair {pct(o.fair)} from {o.fairBooks.map(bookLabel).join(", ")} · price{" "}
                        {o.quote.stale ? "stale, " : ""}
                        {ago(now ? ageSeconds(o.quote.observedAt, now) : null)}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <EdgeBar value={o.ev} scale={0.1} text={signedPct(o.ev)} />
                      <div className="text-[12px] text-[var(--fg-dim)]">EV per $1</div>
                    </div>
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="text-[13px] text-[var(--fg-muted)]">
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
              <li className="p-6 text-[14px] text-[var(--fg-dim)]">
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
                <th className="r">
                  <Term id="odds">Odds</Term>
                </th>
                <th className="r">
                  <Term text="The odds once the venue's fees are taken out.">After fees</Term>
                </th>
                <th className="r">
                  <Term id="fair">Fair</Term>
                </th>
                <th className="r">
                  <Term id="ev">EV</Term>
                </th>
                <th className="r">
                  <Term id="kelly">Stake</Term>
                </th>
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
                    <td className="whitespace-nowrap text-[12px] text-[var(--fg-muted)]">
                      {o.fairBooks.map(bookLabel).join(", ")}
                      {o.fairMethod === "moved" ? " · moved" : o.fairMethod === "interpolated" ? " · between numbers" : ""} · {o.fairConfidence}
                    </td>
                    <td className="whitespace-nowrap text-[12px] text-[var(--fg-muted)]">
                      {o.quote.stale ? "stale · " : ""}
                      {ago(now ? ageSeconds(o.quote.observedAt, now) : null)}
                    </td>
                    <td>
                      <Button size="sm" variant="ghost" className="px-2" onClick={() => logBet(p, o)}>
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
        <ul className="text-[12px] text-[var(--fg-dim)]">
          {health.warnings.map((w) => (
            <li key={w}>API note: {w}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
