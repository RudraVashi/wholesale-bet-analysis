"use client";

import { Trash2, Wand2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { SlipResults } from "@/components/slip/slip-results";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EdgeBar } from "@/components/ui/edge-bar";
import { Input } from "@/components/ui/input";
import { ResultBadge } from "@/components/ui/result-badge";
import { Select } from "@/components/ui/select";
import { StatTile } from "@/components/ui/stat-tile";
import { StatusPill } from "@/components/ui/status";
import { candidateSlipLeg, SHEET_ROW, usePickCandidates } from "@/lib/client/candidates";
import {
  MAX_LEGS,
  newId,
  readBoard,
  useCheatSheet,
  useLedger,
  useSettings,
  useSlip,
  useStatus,
  type SlipLeg,
} from "@/lib/client/desk";
import { useLegGrades } from "@/lib/client/grade";
import { useLimitCheck } from "@/lib/client/limits";
import { useStored } from "@/lib/client/store";
import { useNow } from "@/lib/client/use-now";
import { SameGameLinks } from "@/components/correlation/same-game-links";
import { useCorrelatedHits, useLegCorrelations } from "@/lib/client/correlations";
import { buildEntry, oneTeam } from "@/lib/entry-builder";
import { money, pct, pts, signedPct, startTime } from "@/lib/format";
import { entryExpectedReturn, type LegResult, type PropRef } from "@/lib/ledger";
import { countedOf, usableCandidates } from "@/lib/pick";
import { sizeStake } from "@/lib/pricing/ev";
import { entryKey, entryLabel, findEntry, powerCheck, rankEntries } from "@/lib/pricing/pickem";
import { priceRow, type PricedRow } from "@/lib/pricing/price-row";
import { cn } from "@/lib/utils";

const LEAGUE_KEY = "desk.league.v1";
const DEFAULT_LEAGUE = "NBA";

/**
 * Odds-adjusted lines change what PrizePicks pays and the payouts aren't
 * published, so the user types in what the app shows for a Power play and the
 * desk says whether it's worth it.
 */
function PayoutCheck({
  probs,
  standard,
  adjustedLegs,
  allHit,
}: {
  probs: number[];
  standard: number | null;
  adjustedLegs: number;
  /** Chance all legs hit, when same-game links change it. */
  allHit?: number;
}) {
  const [raw, setRaw] = useState("");
  const shown = raw.trim() === "" ? null : Number(raw.replace(/x$/i, ""));
  const c = powerCheck(probs, shown != null && Number.isFinite(shown) ? shown : null, allHit);
  const n = probs.length;
  return (
    <Card>
      <CardHeader className="text-[13px] font-medium">Payout check · {n}-pick Power</CardHeader>
      <CardBody className="space-y-2 text-[12.5px] text-[var(--fg-muted)]">
        <p>
          {adjustedLegs > 0
            ? `${adjustedLegs} of these ${n} picks ${adjustedLegs === 1 ? "is" : "are"} odds-adjusted, so the app may pay less than the standard ${standard ?? "?"}×. `
            : ""}
          Build the same picks as a Power play in the PrizePicks app and type the payout it shows.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2">
            <span>App pays</span>
            <Input
              className="h-8 w-[84px]"
              inputMode="decimal"
              placeholder={standard ? String(standard) : "3"}
              value={raw}
              onChange={(e) => setRaw(e.target.value)}
              aria-label="Payout the PrizePicks app shows, as a multiplier"
            />
            <span>×</span>
          </label>
          <span>
            All {n} hit{allHit != null ? " (with same-game links)" : ""}: <span className="num text-[var(--fg)]">{pct(c.pAll)}</span> · worth it at{" "}
            <span className="num text-[var(--fg)]">{Number.isFinite(c.worthAt) ? c.worthAt.toFixed(2) : "—"}×</span> or more
          </span>
        </div>
        {c.ev != null && shown != null ? (
          <p role="status" className={cn("font-medium", c.ev > 0 ? "text-[var(--pos)]" : "text-[var(--neg)]")}>
            At {shown}×: {signedPct(c.ev)} per $1.{" "}
            {c.ev > 0 ? "Worth playing at the market's odds." : "Skip it: the payout is below what these chances need."}
          </p>
        ) : null}
      </CardBody>
    </Card>
  );
}

/** Once every game has started, the pregame numbers fold away under the results. */
function Pregame({ folded, children }: { folded: boolean; children: React.ReactNode }) {
  if (!folded) return <>{children}</>;
  return (
    <details className="rounded-lg border border-[var(--border)] bg-[var(--panel)] px-4 py-3">
      <summary className="cursor-pointer text-[13px] text-[var(--fg-muted)]">Before the games: EV, entry types and stake</summary>
      <div className="mt-3 space-y-4">{children}</div>
    </details>
  );
}

export function SlipView() {
  const { settings } = useSettings();
  const { status, payouts } = useStatus();
  const cheat = useCheatSheet();
  const slip = useSlip();
  const ledger = useLedger();
  const [boardLeague] = useStored(LEAGUE_KEY, DEFAULT_LEAGUE);
  const [rowsById, setRowsById] = useState<Map<string, PricedRow>>(new Map());
  const [autoN, setAutoN] = useState(5);
  const [oneGameOnce, setOneGameOnce] = useState(true);
  const [stdOnly, setStdOnly] = useState(true);
  const [scope, setScope] = useState("all");
  const [stakeInput, setStakeInput] = useState("");
  const [chosenEntry, setChosenEntry] = useState<string>("");
  const [flash, setFlash] = useState<string | null>(null);
  const now = useNow(30_000);
  const okToLog = useLimitCheck();
  const cachedLeagues = useMemo(() => (status?.cachedLeagues ?? []).map((c) => c.league), [status]);
  // Every priced line the desk knows: saved boards plus the free cheat sheet.
  const lines = usePickCandidates({ cheat: cheat.data, settings, payouts, cachedLeagues, boardVersion: null, now });
  const byKey = useMemo(() => new Map(lines.candidates.map((c) => [c.key, c])), [lines.candidates]);
  const byRow = useMemo(
    () => new Map(lines.candidates.filter((c) => c.rowId).map((c) => [c.rowId as string, c])),
    [lines.candidates],
  );
  /** Whether PrizePicks marks a slip leg's line odds-adjusted (unknown: null). */
  const adjustedOf = (rowId: string) =>
    (rowId.startsWith(SHEET_ROW) ? byKey.get(rowId.slice(SHEET_ROW.length)) : byRow.get(rowId))?.adjusted ?? null;

  const leaguesKey = useMemo(
    () => [...new Set([boardLeague, ...slip.legs.map((l) => l.league)])].sort().join(","),
    [boardLeague, slip.legs],
  );

  // Re-price every leg from the cached boards (reading the cache is free).
  useEffect(() => {
    let cancelled = false;
    const leagues = leaguesKey.split(",").filter(Boolean);
    Promise.all(leagues.map((l) => readBoard(l))).then((payloads) => {
      if (cancelled) return;
      const map = new Map<string, PricedRow>();
      const t = Date.now();
      for (const p of payloads) {
        const priced = (p.rows ?? []).map((r) => priceRow(r, settings, payouts, t));
        for (const pr of priced) map.set(pr.row.id, pr);
      }
      setRowsById(map);
    });
    return () => {
      cancelled = true;
    };
  }, [leaguesKey, settings, payouts]);

  // Once games start, each leg is graded from its box score (free).
  const gradeReqs = useMemo(
    () =>
      slip.legs.map((l) => ({
        id: l.id,
        league: l.league,
        player: l.player,
        team: l.team,
        opponent: l.opponent,
        stat: l.stat,
        line: l.line,
        side: l.side,
        startsAt: l.startsAt,
      })),
    [slip.legs],
  );
  const graded = useLegGrades(gradeReqs, now);
  const isStarted = (l: SlipLeg) => now > 0 && Number.isFinite(Date.parse(l.startsAt ?? "")) && Date.parse(l.startsAt!) <= now;
  const anyStarted = slip.legs.some(isStarted);
  const allStarted = slip.legs.length > 0 && slip.legs.every(isStarted);
  const loggedFromSlip = ledger.bets.some((b) => b.fromSlip?.some((id) => slip.legs.some((l) => l.id === id)));
  const propOf = (l: SlipLeg): PropRef => ({
    league: l.league,
    player: l.player,
    team: l.team,
    opponent: l.opponent,
    stat: l.stat,
    line: l.line,
    side: l.side,
    startsAt: l.startsAt,
  });

  const legs = slip.legs.map((leg) => {
    const pr = rowsById.get(leg.rowId);
    const sheet = leg.rowId.startsWith(SHEET_ROW) ? byKey.get(leg.rowId.slice(SHEET_ROW.length)) : undefined;
    const live = pr?.fair ? (leg.side === "over" ? pr.fair.over : pr.fair.under) : (sheet?.fair ?? null);
    // The chance the entry is priced with: the market's less price noise (a leg off the board keeps its chance at add).
    const counted = pr?.fair ? (pr.legs.find((x) => x.side === leg.side)?.counted ?? live) : sheet ? countedOf(sheet) : null;
    const source: "board" | "sheet" | null = pr?.fair ? "board" : sheet ? "sheet" : null;
    return { leg, pr, fair: live ?? leg.fairAtAdd, counted: counted ?? live ?? leg.fairAtAdd, onBoard: live != null, source };
  });
  const probs = legs.map((l) => l.counted);
  // Legs that share a game (or a player) move together: price the entry with that.
  const corr = useLegCorrelations(slip.legs);
  const hits = useCorrelatedHits(probs, corr);
  const ranked = probs.length >= 2 ? rankEntries(probs, payouts, hits) : [];
  const best = ranked[0] ?? null;
  const selected =
    ranked.find((r) => entryKey(r.entry) === chosenEntry) ?? best;
  const suggested = selected
    ? sizeStake(selected.kelly, settings.bankroll, settings.kellyMultiplier, settings.maxEntryPct)
    : 0;
  const stake = stakeInput === "" ? Math.round(suggested * 100) / 100 : Number(stakeInput);

  // Warnings that break the independence assumption or the payout table.
  const warnings: string[] = [];
  for (const p of corr.pairs) {
    if (p.est) continue;
    warnings.push(
      `${slip.legs[p.a]!.player} + ${slip.legs[p.b]!.player} share a game, but the desk can't measure how they move together (${p.missing?.toLowerCase()}), so the EV below treats them as unrelated and may be off.`,
    );
  }
  if (oneTeam(slip.legs)) {
    warnings.push(`Every pick is on ${slip.legs[0]!.team}: PrizePicks needs picks from at least two teams, so it won't take this entry as is.`);
  }
  const players = legs.map((l) => l.leg.player);
  const dupes = players.filter((p, i) => players.indexOf(p) !== i);
  if (dupes.length) {
    warnings.push(
      `Two picks on ${[...new Set(dupes)].join(", ")}: PrizePicks only takes this in some lineups (its Stacks allow up to three stats for one player). Their link is priced below.`,
    );
  }
  if (legs.some((l) => l.leg.tier !== "standard")) {
    warnings.push("Goblin/demon legs pay adjusted multipliers that PrizePicks does not publish; standard-payout EV here is not valid for them.");
  }
  const everyStarted = now > 0 && legs.length > 0 && legs.every((l) => l.leg.startsAt && Date.parse(l.leg.startsAt) <= now);
  if (now && !everyStarted && legs.some((l) => l.leg.startsAt && Date.parse(l.leg.startsAt) <= now)) {
    warnings.push("A leg's game has started; pregame prices no longer apply.");
  }
  if (!everyStarted && legs.some((l) => !l.onBoard)) {
    warnings.push("Some legs are not on a saved board or the cheat sheet any more (pulled, moved or not refreshed); their fair value is from when you added them.");
  }

  const autoLeagues = useMemo(() => [...new Set(lines.candidates.map((c) => c.league))].sort(), [lines.candidates]);

  /**
   * The best N picks the desk can price (same rules as the Board's best entry):
   * most likely first, one per player and (by default) one per game, standard
   * payout only unless asked. It always builds; it says how many clear the bar.
   */
  function autoBuild() {
    const [type] = settings.entryKey.split("-");
    const entry = findEntry(payouts, `${type}-${autoN}`) ?? payouts.entries.find((e) => e.picks === autoN);
    if (!entry) {
      setFlash(`No ${autoN}-pick entry in the payout table.`);
      return;
    }
    const usable = usableCandidates(lines.candidates, { now: Date.now(), threshold: entry.breakEven, pairMultiplier: 3 });
    const scoped = scope === "all" ? usable : usable.filter((c) => c.league === scope);
    const pool = stdOnly ? scoped.filter((c) => c.adjusted !== true) : scoped;
    const built = buildEntry(pool, entry, { minEdge: settings.minEdge, oneGamePerLeg: oneGameOnce });
    const where = scope === "all" ? "all sports" : scope;
    if (built.legs.length < 2) {
      setFlash(
        lines.candidates.length === 0
          ? "Nothing priced yet: load a board or wait for the free cheat sheet."
          : `Only ${built.legs.length} usable pick${built.legs.length === 1 ? "" : "s"} in ${where} (two or more books, recent prices${stdOnly ? ", standard payout" : ""}). Try All sports${stdOnly ? " or allow odds-adjusted picks" : ""}.`,
      );
      return;
    }
    slip.clear();
    for (const { c } of built.legs) slip.add(candidateSlipLeg(c));
    setChosenEntry("");
    setStakeInput("");
    const r = built.result;
    setFlash(
      `Built the ${built.legs.length} most likely picks in ${where}${built.legs.length < autoN ? ` (only ${built.legs.length} qualified)` : ""}. ${built.clearing} of ${built.legs.length} clear the ${pct(entry.breakEven, 1)} each pick needs for a ${entryLabel(entry)}${r ? `; at the standard payout it's ${signedPct(r.ev)} per $1` : ""}. Compare entry types below.`,
    );
  }

  function logEntry() {
    if (!selected || !(stake > 0) || !okToLog()) return;
    ledger.add({
      id: newId("entry"),
      placedAt: new Date().toISOString(),
      kind: "pickem",
      venue: "prizepicks",
      label: `${entryLabel(selected.entry)}: ${legs.map((l) => `${l.leg.player.split(" ").slice(-1)[0]} ${l.leg.side === "over" ? "o" : "u"}${l.leg.line}`).join(", ")}`,
      stake,
      entryKey: entryKey(selected.entry),
      expectedReturn: selected.expectedReturn,
      legs: legs.map((l) => ({
        label: `${l.leg.player} ${l.leg.stat} ${l.leg.side === "over" ? "More" : "Less"} ${l.leg.line}`,
        fair: l.fair,
        closingFair: null,
        result: "open",
        prop: propOf(l.leg),
      })),
      result: "open",
      fromSlip: slip.legs.map((l) => l.id),
    });
    setFlash(`Logged a ${entryLabel(selected.entry)} for ${money(stake)}. Enter it on PrizePicks yourself; nothing is placed from here.`);
  }

  /** A finished slip, logged with its results. */
  function logResult(key: string, amount: number, results: LegResult[]) {
    const entry = findEntry(payouts, key);
    if (!entry) return;
    const placed = slip.legs.map((l) => Date.parse(l.addedAt)).filter(Number.isFinite);
    ledger.add({
      id: newId("entry"),
      placedAt: placed.length ? new Date(Math.max(...placed)).toISOString() : new Date().toISOString(),
      kind: "pickem",
      venue: "prizepicks",
      label: `${entryLabel(entry)}: ${legs.map((l) => `${l.leg.player.split(" ").slice(-1)[0]} ${l.leg.side === "over" ? "o" : "u"}${l.leg.line}`).join(", ")}`,
      stake: amount,
      entryKey: key,
      expectedReturn: entryExpectedReturn(legs.map((l) => l.leg.fairAtAdd), key, payouts) ?? undefined,
      legs: legs.map((l, i) => ({
        label: `${l.leg.player} ${l.leg.stat} ${l.leg.side === "over" ? "More" : "Less"} ${l.leg.line}`,
        fair: l.leg.fairAtAdd,
        closingFair: null,
        result: results[i] ?? "open",
        actual: graded.grades[l.leg.id]?.actual ?? null,
        prop: propOf(l.leg),
      })),
      result: "open",
      fromSlip: slip.legs.map((l) => l.id),
    });
    setFlash(`Logged the result to your ledger: ${money(amount)} on a ${entryLabel(entry)}.`);
  }

  const be = (key: string) => findEntry(payouts, key)?.breakEven ?? null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[18px] font-semibold">PrizePicks slip</h1>
          <p className="text-[12.5px] text-[var(--fg-muted)]">
            Legs are re-priced from the cached board. EV uses the official standard payout table, and picks that share a game are priced with how they move together.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
          <span className="text-[var(--fg-muted)]">Auto-build</span>
          <Select className="h-8 w-auto" aria-label="Legs" value={autoN} onChange={(e) => setAutoN(Number(e.target.value))}>
            {[2, 3, 4, 5, 6].map((n) => (
              <option key={n} value={n}>
                {n} legs
              </option>
            ))}
          </Select>
          <Select className="h-8 w-auto" aria-label="Sports" value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value="all">All sports</option>
            {autoLeagues.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </Select>
          <label className="flex items-center gap-1.5 text-[var(--fg-muted)]">
            <input type="checkbox" checked={oneGameOnce} onChange={(e) => setOneGameOnce(e.target.checked)} />
            One leg per game
          </label>
          <label className="flex items-center gap-1.5 text-[var(--fg-muted)]" title="Leave out odds-adjusted lines: PrizePicks pays less on them than the standard table">
            <input type="checkbox" checked={stdOnly} onChange={(e) => setStdOnly(e.target.checked)} />
            Standard payout only
          </label>
          <Button size="sm" variant="secondary" onClick={autoBuild} disabled={!lines.boardsReady && !cheat.data}>
            <Wand2 size={13} /> Build best {autoN}
          </Button>
          {slip.legs.length ? (
            <Button size="sm" variant="ghost" onClick={() => slip.clear()}>
              Clear
            </Button>
          ) : null}
        </div>
      </div>

      {flash ? (
        <div className="rounded-md border border-[var(--accent)]/50 bg-[var(--accent)]/10 px-3 py-2 text-[12.5px]">{flash}</div>
      ) : null}

      <Card>
        <CardHeader className="flex items-center justify-between">
          <span className="text-[13px] font-medium">
            Legs {slip.legs.length}/{MAX_LEGS}
          </span>
          <span className="text-[11.5px] text-[var(--fg-dim)]">
            Edge column vs {selected ? entryLabel(selected.entry) : "the chosen entry"}
          </span>
        </CardHeader>
        {slip.hydrated && slip.legs.length === 0 ? (
          <CardBody className="text-[13px] text-[var(--fg-muted)]">
            No legs yet. Add More/Less picks from the{" "}
            <Link className="link" href="/">
              board
            </Link>
            , or auto-build from the best fair probabilities.
          </CardBody>
        ) : (
          <div className="overflow-x-auto">
            <table className="desk-table">
              <thead>
                <tr>
                  <th>Player</th>
                  <th>Pick</th>
                  <th>Start</th>
                  <th className="r">Fair at add</th>
                  <th className="r">Fair now</th>
                  <th className="r" title="Fair now less the noise in its prices (fewer books, or books further apart, count for less). The entry's EV uses it.">
                    Counted
                  </th>
                  <th className="r">Edge</th>
                  <th>{anyStarted ? "Result" : "Status"}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {legs.map(({ leg, fair, counted, source }) => {
                  const breakEven = selected ? be(entryKey(selected.entry)) : null;
                  return (
                    <tr key={leg.id}>
                      <td className="whitespace-nowrap">
                        {leg.player}
                        <div className="text-[11px] text-[var(--fg-dim)]">
                          {leg.league} · {leg.team ?? "?"} vs {leg.opponent ?? "?"}
                        </div>
                      </td>
                      <td className="num whitespace-nowrap">
                        {leg.side === "over" ? "More" : "Less"} {leg.line} {leg.stat}
                        {leg.tier !== "standard" ? <Badge className="ml-1.5" tone="default">{leg.tier}</Badge> : null}
                        {graded.grades[leg.id] ? (
                          <div className="sm:hidden">
                            <ResultBadge result={graded.grades[leg.id]!.result} actual={graded.grades[leg.id]!.actual} />
                          </div>
                        ) : null}
                      </td>
                      <td className="whitespace-nowrap text-[var(--fg-muted)]">{startTime(leg.startsAt)}</td>
                      <td className="r num">{pct(leg.fairAtAdd)}</td>
                      <td className="r num">{pct(fair)}</td>
                      <td className="r num text-[var(--fg)]">{pct(counted)}</td>
                      <td className="r">
                        {breakEven != null && leg.tier === "standard" ? (
                          <EdgeBar value={counted - breakEven} scale={0.08} text={pts(counted - breakEven)} />
                        ) : (
                          "—"
                        )}
                      </td>
                      <td>
                        {graded.grades[leg.id] ? (
                          <ResultBadge result={graded.grades[leg.id]!.result} actual={graded.grades[leg.id]!.actual} title={graded.grades[leg.id]!.note} />
                        ) : isStarted(leg) ? (
                          <ResultBadge result="open" title={graded.notes[leg.id] ?? "Graded from the box score once the game is over"} />
                        ) : (
                          <StatusPill
                            state={source ? "fresh" : "warn"}
                            label={source === "board" ? "On board" : source === "sheet" ? "Cheat sheet" : "Not found"}
                            title={source === "sheet" ? "On the free cheat sheet, not a saved board; enter it in the PrizePicks app by searching the player" : undefined}
                          />
                        )}
                      </td>
                      <td>
                        <Button size="sm" variant="ghost" className="h-6 px-2" aria-label={`Remove ${leg.player}`} onClick={() => slip.remove(leg.id)}>
                          <Trash2 size={13} />
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {anyStarted ? (
        <SlipResults
          legs={slip.legs}
          grades={graded.grades}
          due={graded.due}
          running={graded.running}
          check={graded.check}
          onCheck={graded.checkNow}
          payouts={payouts}
          now={now}
          preferredEntry={chosenEntry || (selected ? entryKey(selected.entry) : null)}
          logged={loggedFromSlip}
          onLog={logResult}
          onClearFinished={() => {
            for (const l of slip.legs) if (graded.grades[l.id]) slip.remove(l.id);
          }}
          onClearAll={() => slip.clear()}
        />
      ) : null}

      {warnings.length ? (
        <ul className="space-y-1 rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-3 py-2 text-[12.5px]">
          {warnings.map((w) => (
            <li key={w} className="flex gap-2">
              <StatusPill state="warn" label="" />
              <span>{w}</span>
            </li>
          ))}
        </ul>
      ) : null}

      {ranked.length ? (
        <Pregame folded={allStarted}>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile hero label={`EV of ${selected ? entryLabel(selected.entry) : "entry"}`} value={signedPct(selected?.ev ?? null)} sub="Expected profit per $1 entered" />
            <StatTile label="Chance to profit" value={pct(selected?.pProfit ?? null)} sub={`All ${probs.length} hit: ${pct(selected?.pAll ?? null)}`} />
            <StatTile
              label="Suggested stake"
              value={money(suggested)}
              sub={`${settings.kellyMultiplier}× Kelly on ${money(settings.bankroll, 0)}, capped at ${pct(settings.maxEntryPct, 1)}`}
            />
            <StatTile
              label="Best entry type"
              value={best ? entryLabel(best.entry) : "—"}
              sub={best && best.ev <= 0 ? "No entry type is +EV with these legs" : "Highest EV for this many legs"}
            />
          </div>

          <SameGameLinks
            legs={legs.map((l) => ({ ...l.leg, fair: l.counted }))}
            corr={corr}
            allHit={hits ? hits[probs.length] : undefined}
          />

          <PayoutCheck
            probs={probs}
            standard={findEntry(payouts, `power-${probs.length}`)?.payouts.find((p) => p.hits === probs.length)?.multiplier ?? null}
            adjustedLegs={legs.filter((l) => adjustedOf(l.leg.rowId) === true).length}
            allHit={hits ? hits[probs.length] : undefined}
          />

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader className="text-[13px] font-medium">Entry types for {probs.length} legs</CardHeader>
              <div className="overflow-x-auto">
              <table className="desk-table">
                <thead>
                  <tr>
                    <th>Entry</th>
                    <th className="r">Break-even</th>
                    <th className="r">Return / $1</th>
                    <th className="r">EV</th>
                    <th className="r">Full Kelly</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {ranked.map((r) => {
                    const k = entryKey(r.entry);
                    const isSel = selected && entryKey(selected.entry) === k;
                    return (
                      <tr key={k}>
                        <td>{entryLabel(r.entry)}</td>
                        <td className="r num">{pct(r.entry.breakEven, 2)}</td>
                        <td className="r num">{r.expectedReturn.toFixed(3)}</td>
                        <td className="r">
                          <EdgeBar value={r.ev} scale={0.2} text={signedPct(r.ev)} />
                        </td>
                        <td className="r num">{pct(r.kelly, 2)}</td>
                        <td>
                          <Button
                            size="sm"
                            variant={isSel ? "secondary" : "ghost"}
                            className="h-6 px-2 text-[11.5px]"
                            aria-pressed={Boolean(isSel)}
                            onClick={() => {
                              setChosenEntry(k);
                              setStakeInput("");
                            }}
                          >
                            {isSel ? "Selected" : "Select"}
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              </div>
            </Card>

            {selected ? (
              <Card>
                <CardHeader className="text-[13px] font-medium">Outcomes · {entryLabel(selected.entry)}</CardHeader>
                <div className="overflow-x-auto"><table className="desk-table">
                  <thead>
                    <tr>
                      <th>Hits</th>
                      <th>Chance</th>
                      <th className="r">Pays</th>
                      <th className="r">Net on {money(stake)}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...selected.dist.keys()].reverse().map((k) => {
                      const m = selected.entry.payouts.find((x) => x.hits === k)?.multiplier ?? 0;
                      const p = selected.dist[k] ?? 0;
                      return (
                        <tr key={k}>
                          <td className="num">
                            {k}/{probs.length}
                          </td>
                          <td>
                            <span className="flex items-center gap-2">
                              <span className="relative inline-block h-2 w-24 rounded-full bg-[var(--panel-3)]" aria-hidden>
                                <span className="absolute inset-y-0 left-0 rounded-full bg-[var(--pos)]" style={{ width: `${Math.max(p * 100, p > 0 ? 2 : 0)}%` }} />
                              </span>
                              <span className="num">{pct(p)}</span>
                            </span>
                          </td>
                          <td className="r num">{m ? `${m}×` : "0"}</td>
                          <td className="r num">{money(stake * (m - 1))}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table></div>
                <CardBody className="flex flex-wrap items-center gap-2 border-t border-[var(--border)]">
                  <label className="text-[12.5px] text-[var(--fg-muted)]" htmlFor="stake">
                    Stake
                  </label>
                  <Input
                    id="stake"
                    type="number"
                    min={0}
                    step="0.5"
                    className="h-8 w-28"
                    value={stakeInput === "" ? String(Math.round(suggested * 100) / 100) : stakeInput}
                    onChange={(e) => setStakeInput(e.target.value)}
                  />
                  <Button size="sm" disabled={!(stake > 0)} onClick={logEntry}>
                    Log entry to ledger
                  </Button>
                  <span className="text-[11.5px] text-[var(--fg-dim)]">Enter it on PrizePicks yourself; this app places nothing.</span>
                </CardBody>
              </Card>
            ) : null}
          </div>
        </Pregame>
      ) : slip.legs.length === 1 ? (
        <div className="text-[12.5px] text-[var(--fg-muted)]">Add at least one more leg to price an entry.</div>
      ) : null}
    </div>
  );
}
