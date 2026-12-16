"use client";

import { Link2, Plus } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { pairSource, pickLabel, RELATION_LABEL } from "@/components/correlation/same-game-links";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EdgeBar } from "@/components/ui/edge-bar";
import { candidateSlipLeg, usePickCandidates } from "@/lib/client/candidates";
import { useLegCorrelations } from "@/lib/client/correlations";
import { MAX_LEGS, useCheatSheet, useSettings, useSlip, useStatus } from "@/lib/client/desk";
import { useNow } from "@/lib/client/use-now";
import { describeRho, type LegPair, type Relation } from "@/lib/correlation";
import { PRIORS_INFO } from "@/lib/correlation-priors";
import { pct, signedPct, startTime } from "@/lib/format";
import { findPairs, priceIdea, type PairIdea } from "@/lib/pairs";
import { countedOf, usableCandidates, type ScoredPick } from "@/lib/pick";
import { RESEARCH_LEAGUES } from "@/lib/research";
import { cn } from "@/lib/utils";

/** The best pairs get their own box scores (free, from ESPN); the rest use the league-wide values. */
const REFINE = 12;
/** Listed pairs must be at least "slightly likely to hit together". */
const MIN_RHO = 0.05;
const KINDS: Relation[] = ["opponents", "teammates", "same"];

interface Row {
  idea: PairIdea<ScoredPick>;
  pair: LegPair | null;
  /** One of the top pairs, whose own box scores are being used. */
  checked: boolean;
}

export function PairsView() {
  const { settings } = useSettings();
  const { status, payouts } = useStatus();
  const cheat = useCheatSheet();
  const slip = useSlip();
  const now = useNow(30_000);
  const [league, setLeague] = useState("all");
  const [kinds, setKinds] = useState<Relation[]>(["opponents", "teammates"]);
  const [stdOnly, setStdOnly] = useState(true);
  const [flash, setFlash] = useState<string | null>(null);
  const cachedLeagues = useMemo(() => (status?.cachedLeagues ?? []).map((c) => c.league), [status]);
  const lines = usePickCandidates({ cheat: cheat.data, settings, payouts, cachedLeagues, boardVersion: null, now });

  const usable = useMemo(
    () => (now ? usableCandidates(lines.candidates, { now, threshold: 0.5, pairMultiplier: 3 }) : []),
    [lines.candidates, now],
  );
  const leagues = useMemo(
    () => [...new Set(usable.map((c) => c.league))].filter((l) => (RESEARCH_LEAGUES as string[]).includes(l.toUpperCase())).sort(),
    [usable],
  );
  const scoped = useMemo(() => usable.filter((c) => league === "all" || c.league === league), [usable, league]);
  const pool = useMemo(() => (stdOnly ? scoped.filter((c) => c.adjusted !== true) : scoped), [scoped, stdOnly]);
  // Odds-adjusted lines left out by "Standard payout only".
  const skipped = scoped.length - pool.length;
  const ideas = useMemo(() => findPairs(pool, payouts, { relations: kinds, limit: 30, minRho: MIN_RHO }), [pool, payouts, kinds]);

  // The best pairs, re-measured from the games those players actually shared.
  const refineLegs = useMemo(() => {
    const m = new Map<string, ScoredPick>();
    for (const i of ideas.slice(0, REFINE)) for (const l of [i.a, i.b]) m.set(l.key, l);
    return [...m.values()];
  }, [ideas]);
  const corr = useLegCorrelations(refineLegs);
  const rows = useMemo((): Row[] => {
    const at = new Map(refineLegs.map((l, i) => [l.key, i]));
    return ideas
      .map((idea, n): Row => {
        if (n >= REFINE) return { idea, pair: null, checked: false };
        const i = at.get(idea.a.key);
        const j = at.get(idea.b.key);
        const pair = corr.pairs.find((p) => (p.a === i && p.b === j) || (p.a === j && p.b === i)) ?? null;
        if (!pair?.est) return { idea, pair, checked: true };
        return { idea: priceIdea(idea.a, idea.b, idea.relation, pair.rho, idea.third, payouts) ?? idea, pair, checked: true };
      })
      .filter((r) => r.idea.rho >= MIN_RHO)
      .sort((x, y) => y.idea.ev - x.idea.ev);
  }, [ideas, refineLegs, corr, payouts]);

  function addToSlip(idea: PairIdea<ScoredPick>) {
    const legs = [idea.a, idea.b, ...(idea.third ? [idea.third] : [])].map(candidateSlipLeg);
    const fresh = legs.filter((l) => !slip.has(l.id));
    if (slip.legs.length + fresh.length > MAX_LEGS) {
      setFlash(`Your slip has ${slip.legs.length} picks and holds ${MAX_LEGS} at most, so there's no room for ${fresh.length} more. Clear it on the Slip page first.`);
      return;
    }
    for (const l of fresh) slip.add(l);
    setFlash(`Added ${fresh.length} pick${fresh.length === 1 ? "" : "s"} to your slip. The Slip prices them with this link and checks the payout the app shows.`);
  }

  const toggle = (k: Relation) => setKinds((prev) => (prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k]));
  // One player's stats pay PrizePicks' own (unpublished) rates, so they're listed apart, without an EV.
  const pairRows = rows.filter((r) => r.idea.relation !== "same");
  const stackRows = rows.filter((r) => r.idea.relation === "same").sort((x, y) => x.idea.worthAt - y.idea.worthAt);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="flex items-center gap-2 text-[18px] font-semibold">
          <Link2 size={17} className="text-[var(--accent)]" aria-hidden /> Same-game pairs
        </h1>
        <p className="max-w-[78ch] text-[12.5px] leading-relaxed text-[var(--fg-muted)]">
          Two picks from one game that tend to hit together are worth more than their chances multiplied, and a fixed payout table assumes they&apos;re
          unrelated. These are the best such pairs on the lines the desk can price right now. Opponents make a 2-pick Power on their own; teammates need a
          pick from another team, so they come with the likeliest pick from another game. Build it in the PrizePicks app: if it shows at least the{" "}
          <span className="text-[var(--fg)]">Worth it at</span> payout, it&apos;s worth playing.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[12.5px]">
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Sports">
          {["all", ...leagues].map((l) => (
            <button
              key={l}
              onClick={() => setLeague(l)}
              aria-pressed={league === l}
              className={cn(
                "rounded border px-2 py-0.5 text-[11.5px]",
                league === l ? "border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--fg)]" : "border-[var(--border)] text-[var(--fg-muted)]",
              )}
            >
              {l === "all" ? "All sports" : l}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3" role="group" aria-label="Kinds of pair">
          {KINDS.map((k) => (
            <label
              key={k}
              className="flex items-center gap-1.5 text-[var(--fg-muted)]"
              title={k === "same" ? "PrizePicks may pay different rates on one player's stats together (Stacks): check the app's payout" : undefined}
            >
              <input type="checkbox" checked={kinds.includes(k)} onChange={() => toggle(k)} />
              {RELATION_LABEL[k]}
            </label>
          ))}
        </div>
        <label className="flex items-center gap-1.5 text-[var(--fg-muted)]" title="Leave out lines PrizePicks marks odds-adjusted: they pay less than the standard table">
          <input type="checkbox" checked={stdOnly} onChange={(e) => setStdOnly(e.target.checked)} />
          Standard payout only
        </label>
      </div>

      {flash ? (
        <div role="status" className="rounded-md border border-[var(--accent)]/50 bg-[var(--accent)]/10 px-3 py-2 text-[12.5px]">
          {flash}{" "}
          <Link className="link" href="/slip">
            Open the Slip
          </Link>
        </div>
      ) : null}

      <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)]">
        {pairRows.length > 0 ? <Headline row={pairRows[0]!} /> : null}
        {rows.length > 0 && skipped > 0 ? (
          <p className="border-b border-[var(--border)] px-4 py-2 text-[12px] text-[var(--fg-dim)]">
            {skipped} odds-adjusted line{skipped === 1 ? " is" : "s are"} left out (PrizePicks pays less on them).
          </p>
        ) : null}
        {pairRows.length === 0 ? (
          <p className="px-4 py-4 text-[13px] text-[var(--fg-muted)]">
            {lines.candidates.length === 0 ? (
              "Nothing priced yet: load a board or wait for the free cheat sheet."
            ) : pool.length === 0 && skipped > 0 ? (
              <>
                All {skipped} line{skipped === 1 ? "" : "s"} the desk can use right now {skipped === 1 ? "is" : "are"} odds-adjusted, which PrizePicks pays
                less on, so &ldquo;Standard payout only&rdquo; leaves nothing to pair.{" "}
                <button className="text-[var(--accent)] hover:underline" onClick={() => setStdOnly(false)}>
                  Include them
                </button>
              </>
            ) : (
              `No ${kinds.includes("opponents") || kinds.includes("teammates") ? "opponent or teammate " : ""}pairs that hit together among the priced ${league === "all" ? "NBA, NFL and NHL" : league} lines starting in the next 36 hours (two or more books behind each, and prices recent enough for the start time).`
            )}
          </p>
        ) : (
          <PairsTable rows={pairRows} stack={false} loading={corr.loading} onAdd={addToSlip} />
        )}
      </div>

      {stackRows.length > 0 ? (
        <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)]">
          <div className="border-b border-[var(--border)] px-4 py-2.5">
            <div className="text-[13px] font-medium">One player&apos;s stats (Stacks)</div>
            <p className="mt-0.5 text-[12px] leading-relaxed text-[var(--fg-muted)]">
              PrizePicks may pay different rates when you pick several stats of one player, and doesn&apos;t publish them, so there&apos;s no EV here.
              Build it in the app and play it only if the payout is at least the <span className="text-[var(--fg)]">Worth it at</span> figure.
            </p>
          </div>
          <PairsTable rows={stackRows} stack loading={corr.loading} onAdd={addToSlip} />
        </div>
      ) : null}

      <p className="max-w-[78ch] text-[11.5px] leading-relaxed text-[var(--fg-dim)]">
        Links come from ESPN box scores: the league-wide link for each pair of stats (from {PRIORS_INFO.games.toLocaleString()} player-games
        {PRIORS_INFO.built ? `, built ${PRIORS_INFO.built}` : ""}), blended with the games each pair actually shared for the top {REFINE}. Tested on this
        season&apos;s games after learning from last season&apos;s, they predict both-hit chances better than treating picks as unrelated (
        <Link className="link" href="/guide#same-game">
          details
        </Link>
        ). PrizePicks says payouts can vary when you pick several players from one game, so always compare with the payout the app shows. Pairs that
        pull apart (one hits when the other misses) aren&apos;t listed.
      </p>
    </div>
  );
}

const topOf = (idea: PairIdea<ScoredPick>) => idea.entry.payouts.find((p) => p.hits === idea.entry.picks)?.multiplier ?? null;

/** The one-line answer: the best pair and the payout that makes it worth it. */
function Headline({ row }: { row: Row }) {
  const { idea } = row;
  const top = topOf(idea);
  return (
    <p role="status" className="border-b border-[var(--border)] px-4 py-2.5 text-[13px] leading-relaxed text-[var(--fg-muted)]">
      {idea.ev > 0 ? (
        <>
          Best right now: <span className="text-[var(--fg)]">{pickLabel(idea.a)}</span> with <span className="text-[var(--fg)]">{pickLabel(idea.b)}</span>
          {idea.third ? <> (plus {idea.third.player} from another game)</> : null}. Worth playing if the app pays at least{" "}
          <span className="num font-medium text-[var(--fg)]">{idea.worthAt.toFixed(2)}×</span> for the {idea.entry.picks}-pick Power; the standard table pays{" "}
          <span className="num">{top ?? "?"}×</span>, which would be <span className="num text-[var(--pos)]">{signedPct(idea.ev)}</span> per $1.
        </>
      ) : (
        <>
          None is worth playing at the standard payout right now. The closest needs the app to pay at least{" "}
          <span className="num text-[var(--fg)]">{idea.worthAt.toFixed(2)}×</span> for a {idea.entry.picks}-pick Power (standard{" "}
          <span className="num">{top ?? "?"}×</span>).
        </>
      )}
    </p>
  );
}

function PairsTable({ rows, stack, loading, onAdd }: { rows: Row[]; stack: boolean; loading: boolean; onAdd: (idea: PairIdea<ScoredPick>) => void }) {
  return (
    <div className="overflow-x-auto">
      <table className="desk-table">
        <thead>
          <tr>
            <th>Picks</th>
            <th>Link</th>
            <th className="r">Both hit</th>
            <th>Entry</th>
            <th className="r">Worth it at</th>
            {stack ? null : <th className="r">At the standard payout</th>}
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map(({ idea, pair, checked }) => (
            <tr key={`${idea.a.key}+${idea.b.key}`}>
              <td className="min-w-[260px]">
                <div className="text-[var(--fg)]">{pickLabel(idea.a)}</div>
                <div className="text-[var(--fg)]">{pickLabel(idea.b)}</div>
                {idea.third ? (
                  <div className="text-[var(--fg-muted)]">
                    + {pickLabel(idea.third)} <span className="text-[var(--fg-dim)]">(another game, {pct(countedOf(idea.third), 0)} counted)</span>
                  </div>
                ) : null}
                <div className="text-[11px] text-[var(--fg-dim)]">
                  {idea.a.league} · {idea.a.team ?? "?"} vs {idea.a.opponent ?? "?"} · {startTime(idea.a.startsAt)}
                </div>
              </td>
              <td className="min-w-[200px]">
                <Badge tone="outline">{RELATION_LABEL[idea.relation]}</Badge> <span className="text-[var(--pos)]">{describeRho(idea.rho)}</span>{" "}
                <span className="num text-[var(--fg-dim)]">(+{idea.rho.toFixed(2)})</span>
                <div className="text-[11px] text-[var(--fg-dim)]">
                  {pair?.est ? pairSource(pair, idea.a.league) : `From the ${idea.a.league}-wide link for these two stats`}
                  {checked && loading ? " · checking box scores…" : ""}
                </div>
              </td>
              <td className="r num whitespace-nowrap">
                <span className="text-[var(--fg)]">{pct(idea.both)}</span>
                <div className="text-[11px] text-[var(--fg-dim)]">vs {pct(idea.unrelated)} unrelated</div>
              </td>
              <td className="whitespace-nowrap">
                {idea.entry.picks}-pick Power
                <div className="text-[11px] text-[var(--fg-dim)]">all hit {pct(idea.pAll)}</div>
              </td>
              <td className="r num whitespace-nowrap text-[14px] text-[var(--fg)]">≥ {idea.worthAt.toFixed(2)}×</td>
              {stack ? null : (
                <td className="r whitespace-nowrap">
                  <EdgeBar value={idea.ev} scale={0.2} text={signedPct(idea.ev)} />
                  <div className="text-[11px] text-[var(--fg-dim)]">if it pays {topOf(idea) ?? "?"}×</div>
                </td>
              )}
              <td>
                <Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => onAdd(idea)} aria-label={`Add ${idea.a.player} and ${idea.b.player} to the slip`}>
                  <Plus size={13} /> Slip
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
