"use client";

import { Trash2, Wand2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { SameGameLinks } from "@/components/correlation/same-game-links";
import { SitPill } from "@/components/research/sit-pill";
import { BeforeYouPlay } from "@/components/slip/before-you-play";
import { SlipResults } from "@/components/slip/slip-results";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EdgeBar } from "@/components/ui/edge-bar";
import { Fold } from "@/components/ui/fold";
import { Input } from "@/components/ui/input";
import { PageHead } from "@/components/ui/page-head";
import { ResultBadge } from "@/components/ui/result-badge";
import { Select } from "@/components/ui/select";
import { StatTile } from "@/components/ui/stat-tile";
import { Term } from "@/components/ui/term";
import { StatusPill } from "@/components/ui/status";
import { UndoBar } from "@/components/ui/undo-bar";
import { MAX_LEGS } from "@/lib/client/desk";
import { useSlipDesk } from "@/lib/client/slip-desk";
import { oneTeam, type BuildReport } from "@/lib/entry-builder";
import { money, pct, pts, signedPct, startTime } from "@/lib/format";
import { entryKey, entryLabel, findEntry, powerCheck } from "@/lib/pricing/pickem";
import { cn } from "@/lib/utils";
import { BOOKS_NEEDED } from "@/lib/pick";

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
  raw,
  shown,
  onType,
}: {
  probs: number[];
  standard: number | null;
  adjustedLegs: number;
  /** Chance all legs hit, when same-game links change it. */
  allHit?: number;
  raw: string;
  /** The same as a number; null until it's a payout. */
  shown: number | null;
  onType: (raw: string) => void;
}) {
  const c = powerCheck(probs, shown, allHit);
  const n = probs.length;
  return (
    <Card>
      <CardHeader className="text-[16px] font-semibold">Payout check · {n}-pick Power</CardHeader>
      <CardBody className="space-y-2 text-[13px] text-[var(--fg-muted)]">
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
              onChange={(e) => onType(e.target.value)}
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
    <Fold label="Before the games" aside="EV, entry types and stake" className="rounded-xl bg-[var(--panel)] px-4 py-2">
      <div className="space-y-4 pb-2">{children}</div>
    </Fold>
  );
}

/** What "Build best N" did. */
function buildWords(r: BuildReport): string {
  const where = "league" in r && r.league ? r.league : "all sports";
  if (r.kind === "no_entry") return `No ${r.asked}-pick entry in the payout table.`;
  if (r.kind === "nothing") {
    return r.noLines
      ? "Nothing priced yet: load a board or wait for the free cheat sheet."
      : `${r.found ? "Only 1 line" : "No lines"} in ${where} can be used right now: a pick needs ${BOOKS_NEEDED} or more books behind it, recent prices, a game that hasn't started and a player who's expected to play.${r.league ? " Try All sports." : ""}`;
  }
  const n = r.legs.length;
  return [
    n < r.asked
      ? `Built ${n} picks, not ${r.asked}: that's every player left in ${where} who's expected to play, with ${BOOKS_NEEDED} or more books, recent prices and a game still to start.`
      : `Built ${n} picks from ${where}.`,
    r.leftOut,
    r.bent,
    `${r.clearing === 0 ? "None clears" : `${r.clearing} of ${n} clear${r.clearing === 1 ? "s" : ""}`} the ${pct(r.fits.breakEven, 1)} each pick needs for a ${entryLabel(r.fits)}.`,
    r.adjusted
      ? "Odds-adjusted picks pay less than the standard table, so type what the app shows under Payout check before you play."
      : "Compare entry types below.",
  ]
    .filter(Boolean)
    .join(" ");
}

export function SlipView() {
  const desk = useSlipDesk();
  const { settings, payouts, now, slip, lines, ready, legs, probs, corr, hits, ranked, best, adjustedLegs, stage, isStarted, anyStarted, allStarted, graded, check } = desk;
  const [autoN, setAutoN] = useState(5);
  const [scope, setScope] = useState("all");
  const [stakeInput, setStakeInput] = useState("");
  const [flash, setFlash] = useState<string | null>(null);

  // With the app's own payout typed in, a Power play is judged (and logged) at that.
  const asShown = desk.atShown != null && desk.selected?.entry.entryType === "power";
  const selected = asShown ? desk.atShown : desk.selected;
  const suggested = selected ? desk.stakeFor(selected) : 0;
  const stake = stakeInput === "" ? Math.round(suggested * 100) / 100 : Number(stakeInput);

  // "Nothing to fix" mustn't read as "good bet".
  const losing =
    stage !== "logged" && check.flagged.length === 0 && selected && selected.ev < 0
      ? `That doesn't make it worth playing: at these chances a ${entryLabel(selected.entry)} loses about ${pct(-selected.ev)} per $1 on average${
          asShown ? ` at the ${desk.shown}× the app shows` : adjustedLegs ? ", even at the standard payout" : ""
        }.`
      : null;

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

  /** Once the slip changes, what the last build said no longer describes it. */
  const then = <A extends unknown[]>(fn: (...args: A) => void) => (...args: A) => {
    setFlash(null);
    fn(...args);
  };

  function autoBuild() {
    setFlash(buildWords(desk.build(autoN, scope === "all" ? null : scope)));
    setStakeInput("");
  }

  function logEntry() {
    if (!selected || !desk.logEntry(selected, stake, asShown)) return;
    setFlash(`Logged a ${entryLabel(selected.entry)} for ${money(stake)}. Enter it on PrizePicks yourself; nothing is placed from here.`);
  }

  const be = (key: string) => findEntry(payouts, key)?.breakEven ?? null;

  /** How a pick did, or whether it's still on PrizePicks at this number. */
  function legState({ leg, line }: (typeof legs)[number]) {
    const grade = graded.grades[leg.id];
    if (grade) return <ResultBadge result={grade.result} actual={grade.actual} title={grade.note} />;
    if (isStarted(leg)) return <ResultBadge result="open" title={graded.notes[leg.id] ?? "Graded from the box score once the game is over"} />;
    if (!ready) return <StatusPill state="unknown" label="Checking" />;
    if (line.price) {
      return line.price.source === "board" ? (
        <StatusPill state="fresh" label="On board" />
      ) : (
        <StatusPill state="fresh" label="Cheat sheet" title="On the free cheat sheet, not a saved board; enter it in the PrizePicks app by searching the player" />
      );
    }
    if (line.moved) return <StatusPill state="warn" label={`Now ${line.moved.line}`} />;
    if (line.only) return <StatusPill state="warn" label={line.only === "over" ? "More only" : "Less only"} />;
    return line.listed ? <StatusPill state="unknown" label="No price" /> : <StatusPill state="warn" label="Not found" />;
  }

  return (
    <div className="space-y-4">
      <PageHead title="PrizePicks slip">
        Your picks at today&apos;s prices. EV uses PrizePicks&apos; standard payouts, and picks that share a game are priced with how they move together.
      </PageHead>
      <div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px]">
          <Select className="h-9 w-auto md:h-8" aria-label="Legs" value={autoN} onChange={(e) => setAutoN(Number(e.target.value))}>
            {[2, 3, 4, 5, 6].map((n) => (
              <option key={n} value={n}>
                {n} picks
              </option>
            ))}
          </Select>
          <Select className="h-9 w-auto md:h-8" aria-label="Sports" value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value="all">All sports</option>
            {desk.leagues.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </Select>
          <label className="flex items-center gap-1.5 text-[var(--fg-muted)]" title="One pick per game while there are games left, so picks don't move together. A second pick from a game is used only when nothing else can fill the entry.">
            <input type="checkbox" checked={desk.rules.oneGamePerLeg} onChange={(e) => desk.rules.setOneGamePerLeg(e.target.checked)} />
            Different games first
          </label>
          <label className="flex items-center gap-1.5 text-[var(--fg-muted)]" title="PrizePicks pays less than the standard table on odds-adjusted lines, and most lines are. Standard ones are used first; the rest fill the spots left.">
            <input type="checkbox" checked={desk.rules.standardFirst} onChange={(e) => desk.rules.setStandardFirst(e.target.checked)} />
            Standard payout first
          </label>
          <Button size="sm" variant="secondary" onClick={autoBuild} disabled={!desk.canBuild}>
            <Wand2 size={13} /> Build best {autoN}
          </Button>
          {slip.legs.length ? (
            <Button size="sm" variant="ghost" onClick={then(desk.clearAll)}>
              Clear
            </Button>
          ) : null}
        </div>
      </div>

      {flash ? (
        <div role="status" className="rounded-lg bg-[var(--accent)]/20 px-3 py-2 text-[13px]">
          {flash}
        </div>
      ) : null}

      <Card>
        <CardHeader className="flex items-center justify-between">
          <span className="text-[16px] font-semibold">
            Picks {slip.legs.length}/{MAX_LEGS}
          </span>
          <span className="text-[13px] text-[var(--fg-dim)]">Edge is against {selected ? `a ${entryLabel(selected.entry)}` : "the chosen entry"}</span>
        </CardHeader>
        {slip.hydrated && slip.legs.length === 0 ? (
          <CardBody className="text-[14px] text-[var(--fg-muted)]">
            No picks yet. Add More or Less picks from the{" "}
            <Link className="link" href="/">
              Board
            </Link>
            , or let the desk build from its best ones.
          </CardBody>
        ) : (
          <>
            <ul className="divide-y divide-[var(--grid)] md:hidden">
              {legs.map((x) => {
                const { leg, fair, counted } = x;
                const edge = selected && leg.tier === "standard" ? counted - selected.entry.breakEven : null;
                return (
                  <li key={leg.id} className="flex items-start gap-2 py-3 pl-4 pr-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-[15px] font-medium text-[var(--fg)]">
                        {leg.player}
                        {isStarted(leg) ? null : <SitPill who={desk.findPlayer(leg)} startsAt={leg.startsAt} className="ml-1.5 font-normal" />}
                      </div>
                      <div className="text-[14px] text-[var(--fg-muted)]">
                        {leg.side === "over" ? "More" : "Less"} {leg.line} {leg.stat}
                        {leg.tier !== "standard" ? ` (${leg.tier})` : x.line.price?.adjusted === true ? " (adj. payout)" : ""}
                      </div>
                      <div className="text-[12px] text-[var(--fg-dim)]">
                        {leg.league} · {leg.team ?? "?"} vs {leg.opponent ?? "?"} · {startTime(leg.startsAt)}
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-[var(--fg-muted)]">
                        <span>
                          <Term id="fair">Fair</Term> <span className="num text-[var(--fg)]">{pct(fair)}</span>
                        </span>
                        <span>
                          <Term id="counted">Counted</Term> <span className="num text-[var(--fg)]">{pct(counted)}</span>
                        </span>
                        {edge != null ? (
                          <span>
                            <Term id="edge">Edge</Term> <span className="num text-[var(--fg)]">{pts(edge)}</span>
                          </span>
                        ) : null}
                        {legState(x)}
                      </div>
                    </div>
                    <Button variant="ghost" className="h-11 w-11 shrink-0 px-0" aria-label={`Remove ${leg.player}`} onClick={() => then(desk.takeOut)(leg)}>
                      <Trash2 size={16} />
                    </Button>
                  </li>
                );
              })}
            </ul>
            <div className="hidden overflow-x-auto md:block">
              <table className="desk-table">
                <thead>
                  <tr>
                    <th>Player</th>
                    <th>Pick</th>
                    <th>Start</th>
                    <th className="r">
                      <Term id="fair">Fair at add</Term>
                    </th>
                    <th className="r">
                      <Term id="fair">Fair now</Term>
                    </th>
                    <th className="r">
                      <Term id="counted">Counted</Term>
                    </th>
                    <th className="r">
                      <Term id="edge">Edge</Term>
                    </th>
                    <th>{anyStarted ? "Result" : "Status"}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {legs.map((x) => {
                    const { leg, line, fair, counted } = x;
                    const breakEven = selected ? be(entryKey(selected.entry)) : null;
                    return (
                      <tr key={leg.id}>
                        <td className="whitespace-nowrap">
                          {leg.player}
                          {isStarted(leg) ? null : <SitPill who={desk.findPlayer(leg)} startsAt={leg.startsAt} className="ml-1.5" />}
                          <div className="text-[12px] text-[var(--fg-dim)]">
                            {leg.league} · {leg.team ?? "?"} vs {leg.opponent ?? "?"}
                          </div>
                        </td>
                        <td className="num whitespace-nowrap">
                          {leg.side === "over" ? "More" : "Less"} {leg.line} {leg.stat}
                          {leg.tier !== "standard" ? <Badge className="ml-1.5" tone="default">{leg.tier}</Badge> : null}
                          {line.price?.adjusted === true ? (
                            <Badge tone="muted" className="ml-1.5" title="PrizePicks marks this line odds-adjusted: the app pays less on it than the standard table">
                              adj.
                            </Badge>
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
                        <td>{legState(x)}</td>
                        <td>
                          <Button size="sm" variant="ghost" className="px-2" aria-label={`Remove ${leg.player}`} onClick={() => then(desk.takeOut)(leg)}>
                            <Trash2 size={13} />
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>

      {slip.hydrated && slip.legs.length > 0 && now > 0 && !allStarted ? (
        <BeforeYouPlay
          check={check}
          lines={desk.lineOf}
          swaps={desk.swaps}
          ready={ready}
          checking={desk.checking}
          checkedAt={desk.checkedAt}
          losing={losing}
          injuriesAsOf={lines.availability.asOf}
          linesAsOf={stage === "logged" ? null : desk.linesAsOf}
          onCheck={desk.checkAgain}
          onUse={then(desk.putIn)}
          onRemove={then(desk.takeOut)}
        />
      ) : null}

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
          preferredEntry={desk.chosenEntry || (selected ? entryKey(selected.entry) : null)}
          logged={desk.logged}
          onLog={(key, amount, results, paid) => {
            const entry = desk.logResult(key, amount, results, paid);
            if (entry) setFlash(`Logged the result to your ledger: ${money(amount)} on a ${entryLabel(entry)}.`);
          }}
          onClearFinished={desk.clearFinished}
          onClearAll={then(desk.clearAll)}
        />
      ) : null}

      {warnings.length ? (
        <ul className="space-y-1 rounded-lg bg-[var(--panel-2)] px-3 py-2 text-[13px]">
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
          <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
            <StatTile
              hero
              label={
                <>
                  <Term id="ev">EV</Term> as a {selected ? entryLabel(selected.entry) : "entry"}
                </>
              }
              value={signedPct(selected?.ev ?? null)} sub={asShown ? `Per $1 at the ${desk.shown}× the app shows` : adjustedLegs ? `Per $1 at the standard payout; the ${adjustedLegs === 1 ? "odds-adjusted pick pays" : `${adjustedLegs} odds-adjusted picks pay`} less` : "Expected profit per $1 entered"} />
            <StatTile label="Chance to profit" value={pct(selected?.pProfit ?? null)} sub={`All ${probs.length} hit: ${pct(selected?.pAll ?? null)}`} />
            <StatTile
              label={<Term id="kelly">Suggested stake</Term>}
              value={money(suggested)}
              sub={`${settings.kellyMultiplier}× Kelly on ${money(settings.bankroll, 0)}, capped at ${pct(settings.maxEntryPct, 1)}${desk.riding > 0 ? `, and ${money(desk.riding, 0)} is already on these games` : ""}`}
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
            adjustedLegs={adjustedLegs}
            allHit={hits ? hits[probs.length] : undefined}
            raw={desk.shownRaw}
            shown={desk.shown}
            onType={desk.setShownRaw}
          />

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader className="text-[16px] font-semibold">Entry types for {probs.length} picks</CardHeader>
              <div className="overflow-x-auto">
              <table className="desk-table">
                <thead>
                  <tr>
                    <th>Entry</th>
                    <th className="r max-sm:hidden">
                      <Term id="breakEven">Break-even</Term>
                    </th>
                    <th className="r max-sm:hidden">
                      <Term text="What each $1 comes back as on average. Over $1.00 makes money.">Return per $1</Term>
                    </th>
                    <th className="r">
                      <Term id="ev">EV</Term>
                    </th>
                    <th className="r max-sm:hidden">
                      <Term id="kelly">Full Kelly</Term>
                    </th>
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
                        <td className="r num max-sm:hidden">{pct(r.entry.breakEven, 2)}</td>
                        <td className="r num max-sm:hidden">{r.expectedReturn.toFixed(3)}</td>
                        <td className="r">
                          <EdgeBar value={r.ev} scale={0.2} text={signedPct(r.ev)} />
                        </td>
                        <td className="r num max-sm:hidden">{pct(r.kelly, 2)}</td>
                        <td>
                          <Button
                            size="sm"
                            variant={isSel ? "secondary" : "ghost"}
                            className="px-2.5"
                            aria-pressed={Boolean(isSel)}
                            onClick={() => {
                              desk.choose(k);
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
                <CardHeader className="text-[16px] font-semibold">Outcomes · {entryLabel(selected.entry)}</CardHeader>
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
                              <span className="relative inline-block h-2 w-14 rounded-full bg-[var(--panel-3)] sm:w-24" aria-hidden>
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
                  <label className="text-[13px] text-[var(--fg-muted)]" htmlFor="stake">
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
                  <span className="text-[12px] text-[var(--fg-dim)]">Enter it on PrizePicks yourself; this app places nothing.</span>
                </CardBody>
              </Card>
            ) : null}
          </div>
        </Pregame>
      ) : slip.legs.length === 1 ? (
        <div className="text-[13px] text-[var(--fg-muted)]">Add at least one more leg to price an entry.</div>
      ) : null}

      {desk.change ? <UndoBar change={desk.change} onClose={desk.forget} /> : null}
    </div>
  );
}
