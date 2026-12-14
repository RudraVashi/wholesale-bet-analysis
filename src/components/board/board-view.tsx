"use client";

import { ChevronDown, ChevronRight, Plus, RefreshCw, Check } from "lucide-react";
import Link from "next/link";
import { Fragment, useEffect, useMemo, useState } from "react";
import { AiAnalyst } from "@/components/board/ai-analyst";
import { IntroCard } from "@/components/board/intro-card";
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
const DEFAULT_LEAGUE = "NBA";
const FALLBACK_LEAGUES = ["NBA", "NFL", "NHL", "CBB"];
const CREDITS_PER_PAGE = 5;

type Lens = "pickem" | "straight";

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

export function BoardView() {
  const { settings, update } = useSettings();
  const { status, payouts, reload: reloadStatus } = useStatus();
  const slip = useSlip();
  const ledger = useLedger();
  const cheat = useCheatSheet();
  const [league, setLeague] = useStored(LEAGUE_KEY, DEFAULT_LEAGUE);
  const [payload, setPayload] = useState<BoardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [lens, setLens] = useState<Lens>("pickem");
  const [query, setQuery] = useState("");
  const [allTiers, setAllTiers] = useState(false);
  const [playsOnly, setPlaysOnly] = useState(false);
  const [hideStarted, setHideStarted] = useState(true);
  const [expanded, setExpanded] = useState<string | null>(null);
  const now = useNow(15_000);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setExpanded(null);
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

  async function spend(action: "reload" | "more", force: boolean) {
    setBusy(true);
    setFlash(null);
    try {
      const p = await refreshBoard(league, action, settings.creditReserve, force);
      setPayload(p);
      void reloadStatus();
    } finally {
      setBusy(false);
    }
  }

  const priced = useMemo(
    () => (payload?.rows ?? []).map((r) => priceRow(r, settings, payouts, now)),
    [payload, settings, payouts, now],
  );

  const pickemRows = useMemo(() => {
    return priced
      .filter((p) => allTiers || p.row.tier === "standard")
      .filter((p) => !hideStarted || !p.started)
      .filter((p) => matches(p, query))
      .filter((p) => !playsOnly || (p.bestLeg?.edge ?? -1) >= settings.minEdge)
      .sort((a, b) => {
        const ea = a.bestLeg?.edge ?? (a.fair ? -0.5 : -1);
        const eb = b.bestLeg?.edge ?? (b.fair ? -0.5 : -1);
        return eb - ea;
      });
  }, [priced, allTiers, hideStarted, query, playsOnly, settings.minEdge]);

  const straightRows = useMemo(() => {
    return uniqueOpportunities(priced.filter((p) => (!hideStarted || !p.started) && matches(p, query)))
      .filter(({ o }) => !playsOnly || o.ev >= settings.minEv)
      .sort((a, b) => b.o.ev - a.o.ev)
      .slice(0, 300);
  }, [priced, hideStarted, query, playsOnly, settings.minEv]);

  const live = priced.filter((p) => !p.started);
  const legsPlus = live.filter((p) => (p.bestLeg?.edge ?? -1) >= settings.minEdge);
  const bestEdge = legsPlus.reduce<number | null>((m, p) => Math.max(m ?? -1, p.bestLeg!.edge!), null);
  const betsPlus = uniqueOpportunities(live).filter(({ o }) => o.ev >= settings.minEv);
  const withFair = priced.filter((p) => p.fair).length;

  const payoutIndex = useMemo(() => cheatIndex(cheat.data?.sheets ?? []), [cheat.data]);
  const isAdjusted = (p: PricedRow) => payoutIndex.get(propKey(p.row.player, p.row.stat, p.row.line))?.adjusted === true;
  const adjustedShown = pickemRows.filter(isAdjusted).length;
  const cachedLeagueList = useMemo(() => (status?.cachedLeagues ?? []).map((c) => c.league), [status]);

  const entry = payouts.entries.find((e) => entryKey(e) === settings.entryKey);
  const health = payload?.health ?? null;
  const lines = usePickCandidates({
    cheat: cheat.data,
    settings,
    payouts,
    cachedLeagues: cachedLeagueList,
    boardVersion: health?.fetchedAt ?? null,
    now,
  });
  const usage = payload?.usage ?? status?.usage ?? null;
  const newestLine = (payload?.rows ?? []).reduce<string | null>(
    (m, r) => (r.observedAt && (!m || r.observedAt > m) ? r.observedAt : m),
    null,
  );
  const lineAge = now ? ageSeconds(newestLine, now) : null;
  const priceAge = now ? ageSeconds(health?.pricesAsOf, now) : null;
  const nextDue = health?.nextUpdateAt && now ? Date.parse(health.nextUpdateAt) > now : false;
  const reloadCost = Math.max(1, health?.pages ?? 1) * CREDITS_PER_PAGE;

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

  function showClearing() {
    setLens("pickem");
    setPlaysOnly(true);
    document.getElementById("board-table")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function replaceSlip(legs: SlipLeg[]) {
    slip.clear();
    for (const l of legs) slip.add(l);
    setFlash(`Your slip now holds these ${legs.length} picks. Open the Slip page to compare entry types and size the stake.`);
  }

  const err = payload?.error;
  const canForce = err?.code === "not_due" || err?.code === "budget_guard";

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
        <StatusPill
          state={health?.pricesAsOf ? (priceAge != null && priceAge > (health.staleAfterSeconds ?? 600) * 2 ? "stale" : "fresh") : "unknown"}
          label={`Book prices as of ${health?.pricesAsOf ? `${clock(health.pricesAsOf)} (${ago(priceAge)})` : "—"}`}
          title={health?.delaySeconds ? `${health.plan ?? ""} plan: prices run ${health.delaySeconds / 60}+ minutes behind real time` : undefined}
        />
        <ExtraBooksPill health={payload?.books} now={now} />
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
            {health.rowCount} rows · {health.pages} page{health.pages === 1 ? "" : "s"} · fetched {ago(now ? ageSeconds(health.fetchedAt, now) : null)}
          </span>
        ) : null}
        <div className="ml-auto flex items-center gap-2">
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => spend("reload", false)}>
            <RefreshCw size={13} className={busy ? "animate-spin" : undefined} />
            {health ? `Refresh · ${reloadCost} cr` : `Fetch · ${CREDITS_PER_PAGE} cr`}
          </Button>
          {health?.nextCursor ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => spend("more", false)}>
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
            <Button size="sm" variant="outline" disabled={busy} onClick={() => spend("reload", true)}>
              Spend anyway · {reloadCost} cr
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
          sub={entry ? `Single picks over the ${pct(entry.breakEven, 2)} each pick needs (edge ≥ ${pts(settings.minEdge)} pts) · assumes the standard payout` : undefined}
          onClick={legsPlus.length > 0 ? showClearing : undefined}
          action={`Show ${legsPlus.length === 1 ? "it" : "them"}`}
        />
        <StatTile label="Best leg edge" value={bestEdge != null ? `${pts(bestEdge)} pts` : "—"} sub="Fair probability minus break-even" />
        <StatTile
          label="+EV straight bets"
          value={betsPlus.length}
          sub={`FanDuel, BetRivers, Novig, Kalshi, Polymarket · EV ≥ ${signedPct(settings.minEv, 0)} after fees`}
        />
        <StatTile
          label="Rows with a fair price"
          value={`${withFair} / ${priced.length}`}
          sub="Needs a two-sided market at or around the line"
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
        <label className="flex items-center gap-1.5 text-[12.5px] text-[var(--fg-muted)]">
          <input type="checkbox" checked={hideStarted} onChange={(e) => setHideStarted(e.target.checked)} />
          Hide started
        </label>
        {lens === "pickem" ? (
          <label className="flex items-center gap-1.5 text-[12.5px] text-[var(--fg-muted)]">
            <input type="checkbox" checked={allTiers} onChange={(e) => setAllTiers(e.target.checked)} />
            Show goblins &amp; demons
          </label>
        ) : null}
        <span className="ml-auto text-[11.5px] text-[var(--fg-dim)]">
          Fair = {settings.devigMethod} de-vig, weighted {Object.entries(settings.bookWeights).map(([b, w]) => `${bookLabel(b)} ${w}`).join(" · ")}{" "}
          <Link className="link" href="/settings">
            change
          </Link>
        </span>
      </div>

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
        ) : status && !status.configured ? (
          <div className="p-6 text-[13px]">
            Add <code className="num">PRIZEPICKS_API_KEY</code> to <code className="num">.env.local</code> and restart the dev
            server.
          </div>
        ) : !health ? (
          <div className="space-y-3 p-6 text-[13px]">
            <div>Nothing cached for {league} yet. The first page holds 100 priced props.</div>
            <Button size="sm" disabled={busy} onClick={() => spend("reload", false)}>
              Fetch {league} · {CREDITS_PER_PAGE} credits
            </Button>
          </div>
        ) : lens === "pickem" ? (
          <>
          {/* Phone: one card per line */}
          <ul className="divide-y divide-[var(--grid)] md:hidden">
            {pickemRows.map((p) => {
              const open = expanded === p.row.id;
              const seen = now ? ageSeconds(p.row.observedAt, now) : null;
              return (
                <li key={p.row.id}>
                  <div className="px-3 py-3">
                    <button
                      type="button"
                      className="flex w-full items-start justify-between gap-3 text-left"
                      onClick={() => setExpanded(open ? null : p.row.id)}
                      aria-expanded={open}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-[14px] text-[var(--fg)]">{p.row.player}</span>
                        <span className="num block text-[12.5px] text-[var(--fg-muted)]">
                          {p.row.stat} {p.row.line}
                        </span>
                        <span className="block text-[11px] text-[var(--fg-dim)]">
                          {p.row.team ?? "?"} vs {p.row.opponent ?? "?"} · {p.started ? "Started" : startTime(p.row.startsAt)}
                        </span>
                      </span>
                      <span className="shrink-0 text-right">
                        {p.bestLeg?.edge != null ? (
                          <>
                            <span className="block text-[10.5px] text-[var(--fg-dim)]">
                              {p.bestLeg.side === "over" ? "More" : "Less"} vs break-even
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
                      {p.row.tier !== "standard" ? <Badge tone="default">{p.row.tier}</Badge> : null}
                      {isAdjusted(p) ? <Badge tone="muted">adj. payout</Badge> : null}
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
                        onClick={() => setExpanded(open ? null : p.row.id)}
                        aria-label={open ? "Hide details" : "Show history and prices"}
                        aria-expanded={open}
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-[var(--border)] text-[var(--fg-dim)]"
                      >
                        {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                      </button>
                    </div>
                  </div>
                  {open ? <PropDetail priced={p} now={now} /> : null}
                </li>
              );
            })}
            {pickemRows.length === 0 ? <li className="p-6 text-[13px] text-[var(--fg-dim)]">No rows match these filters.</li> : null}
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
                <th className="r">Edge vs BE</th>
                <th>Basis</th>
                <th>Line seen</th>
                <th>Add to slip</th>
              </tr>
            </thead>
            <tbody>
              {pickemRows.map((p) => {
                const open = expanded === p.row.id;
                const seen = now ? ageSeconds(p.row.observedAt, now) : null;
                return (
                  <Fragment key={p.row.id}>
                    <tr className="cursor-pointer" onClick={() => setExpanded(open ? null : p.row.id)}>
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
                      <td className="r num">{p.row.line}</td>
                      <td>
                        <Badge tone={p.row.tier === "standard" ? "outline" : "default"}>{p.row.tier}</Badge>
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
                          <span className="inline-flex items-center gap-1.5">
                            <span className="text-[11px] text-[var(--fg-dim)]">{p.bestLeg.side === "over" ? "More" : "Less"}</span>
                            <EdgeBar value={p.bestLeg.edge} scale={0.08} text={pts(p.bestLeg.edge)} />
                          </span>
                        ) : (
                          <span className="text-[11px] text-[var(--fg-dim)]">
                            {p.fair ? (p.row.tier === "standard" ? "—" : "payout unpublished") : "no fair"}
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap text-[11.5px] text-[var(--fg-muted)]">
                        {p.fair ? `${p.fair.books.length} bk · ${p.fair.method === "exact" ? "exact" : "interp"} · ${p.fair.confidence}` : "—"}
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
                          <PropDetail priced={p} now={now} />
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
              {pickemRows.length === 0 ? (
                <tr>
                  <td colSpan={12} className="p-6 text-[var(--fg-dim)]">
                    No rows match these filters.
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
            {straightRows.length === 0 ? <li className="p-6 text-[13px] text-[var(--fg-dim)]">No priced bets match these filters.</li> : null}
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
                      {o.fairMethod === "interpolated" ? " · interp" : ""} · {o.fairConfidence}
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
                    No priced bets match these filters.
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
