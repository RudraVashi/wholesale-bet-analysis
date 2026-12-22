"use client";

import { ArrowLeft, Check, Plus, Search } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { useEsports } from "@/components/esports/esports-view";
import { DiscountCheck } from "@/components/research/discount-check";
import { Discounts } from "@/components/research/discounts";
import { PlayerHistory } from "@/components/research/player-history";
import type { AltChance } from "@/lib/alt-lines";
import { useAltLines } from "@/lib/client/alt-rows";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHead } from "@/components/ui/page-head";
import { Input } from "@/components/ui/input";
import { candidateSlipLeg, usePickCandidates } from "@/lib/client/candidates";
import { MAX_LEGS, useCheatSheet, useSettings, useSlip, useStatus } from "@/lib/client/desk";
import { useNow } from "@/lib/client/use-now";
import { ageSeconds, ago, pct, startTime } from "@/lib/format";
import type { PickCandidate } from "@/lib/pick";
import { buildPlayerIndex, lean, lineCount, searchPlayers, type PlayerEntry, type PlayerProp } from "@/lib/players";
import { researchLeague } from "@/lib/research";
import { cn } from "@/lib/utils";

const fmt = (n: number | null | undefined) => (n == null ? "—" : Number.isInteger(n) ? String(n) : n.toFixed(1));
const started = (iso: string | null, now: number) => {
  const v = Date.parse(iso ?? "");
  return Number.isFinite(v) && v <= now;
};

function matchup(e: Pick<PlayerEntry, "team" | "opponent">) {
  if (e.team && e.opponent) return `${e.team} vs ${e.opponent}`;
  return e.team ?? "";
}

function ResultRow({ e, onPick }: { e: PlayerEntry; onPick: (e: PlayerEntry) => void }) {
  const parts = [e.props.length ? `${e.props.length} line${e.props.length === 1 ? "" : "s"}` : null, e.alts.length ? `${e.alts.length} goblin/demon` : null, e.esports.length ? `${e.esports.length} esports` : null].filter(Boolean);
  return (
    <li>
      <button
        type="button"
        onClick={() => onPick(e)}
        className="flex w-full flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 rounded-md px-3 py-2.5 text-left hover:bg-[var(--panel-2)] focus-visible:bg-[var(--panel-2)]"
      >
        <span>
          <span className="font-medium text-[var(--fg)]">{e.name}</span>{" "}
          <span className="text-[13px] text-[var(--fg-dim)]">
            {e.league}
            {matchup(e) ? ` · ${matchup(e)}` : ""}
          </span>
        </span>
        <span className="text-[13px] text-[var(--fg-muted)]">
          {parts.join(" · ")} · {startTime(e.startsAt)}
        </span>
      </button>
    </li>
  );
}

function SideCell({
  c,
  leads,
  inSlip,
  full,
  now,
  onAdd,
}: {
  c: PickCandidate | null;
  leads: boolean;
  inSlip: boolean;
  full: boolean;
  now: number;
  onAdd: (c: PickCandidate) => void;
}) {
  if (!c) return <td className="r text-[var(--fg-dim)]">—</td>;
  const word = c.side === "over" ? "More" : "Less";
  const gone = started(c.startsAt, now);
  return (
    <td className="r">
      <span className="inline-flex items-center justify-end gap-2">
        <span className={cn("num", leads ? "font-semibold text-[var(--fg)]" : "text-[var(--fg-muted)]")}>{pct(c.fair, 1)}</span>
        <Button
          size="sm"
          variant={inSlip ? "secondary" : "ghost"}
          className="px-2.5"
          disabled={inSlip || gone || full}
          title={gone ? "The game has started" : full && !inSlip ? `The slip holds ${MAX_LEGS} legs` : `Add ${word} to the slip`}
          onClick={() => onAdd(c)}
        >
          {inSlip ? <Check size={12} /> : <Plus size={12} />} {word}
        </Button>
      </span>
    </td>
  );
}

/** A goblin's or demon's chance, marked ≈ when it's read off another of the player's numbers. */
function AltCell({ c }: { c: AltChance | null | undefined }) {
  if (!c) return <td className="r text-[var(--fg-dim)]">Not priced</td>;
  return (
    <td className="r num" title={c.anchor ? `No usable price at this number, so it's read off their ${fmt(c.anchor.line)} line` : undefined}>
      {c.anchor ? "≈" : ""}
      {pct(c.chance, 0)}
    </td>
  );
}

function PlayerDetail({ e, chances, now, onBack, discount }: { e: PlayerEntry; chances: Map<string, AltChance | null>; now: number; onBack: () => void; discount: React.ReactNode }) {
  const slip = useSlip();
  const [chosen, setChosen] = useState<{ prop: number; side: "over" | "under" | null }>({ prop: 0, side: null });
  const prop: PlayerProp | undefined = e.props[chosen.prop];
  const side = chosen.side ?? (prop ? (lean(prop)?.side ?? "over") : "over");
  const market = prop ? ((side === "over" ? prop.over?.fair : prop.under?.fair) ?? null) : null;
  const full = slip.legs.length >= MAX_LEGS;
  const sheetOnly = e.props.length > 0 && e.props.every((p) => (p.over ?? p.under)?.source === "cheatsheet");
  const pricesAsOf = e.props.map((p) => (p.over ?? p.under)?.pricesAsOf ?? null).filter(Boolean).sort().pop() ?? null;
  const canResearch = researchLeague(e.league) != null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <button type="button" onClick={onBack} className="mb-1 inline-flex items-center gap-1 text-[13px] text-[var(--fg-muted)] hover:text-[var(--fg)]">
            <ArrowLeft size={13} /> All players
          </button>
          <h1 className="text-[22px] font-semibold">{e.name}</h1>
          <p className="text-[13px] text-[var(--fg-muted)]">
            {e.league}
            {matchup(e) ? ` · ${matchup(e)}` : ""} · {startTime(e.startsAt)}
          </p>
        </div>
        {pricesAsOf ? (
          <span className="text-[12px] text-[var(--fg-dim)]">
            Book prices from {ago(ageSeconds(pricesAsOf, now))}
            {sheetOnly ? " (free cheat sheet)" : ""}
          </span>
        ) : null}
      </div>

      {e.props.length ? (
        <Card>
          <CardHeader className="text-[16px] font-semibold">PrizePicks lines, priced by the books</CardHeader>
          <div className="overflow-x-auto">
            <table className="desk-table">
              <thead>
                <tr>
                  <th>Stat</th>
                  <th className="r">Line</th>
                  <th className="r">More · chance</th>
                  <th className="r">Less · chance</th>
                  <th className="r">Books</th>
                  <th aria-label="Research" />
                </tr>
              </thead>
              <tbody>
                {e.props.map((p, i) => {
                  const l = lean(p);
                  const c = p.over ?? p.under;
                  const isChosen = i === chosen.prop;
                  return (
                    <tr key={`${p.stat}|${p.line}`} className={cn(isChosen && canResearch && "bg-[var(--panel-2)]")}>
                      <td>
                        {p.stat}
                        {c?.adjusted ? (
                          <Badge tone="outline" className="ml-2" title="PrizePicks marks this line odds-adjusted: it pays differently from the standard table">
                            Adjusted
                          </Badge>
                        ) : null}
                      </td>
                      <td className="r num">{fmt(p.line)}</td>
                      {(["over", "under"] as const).map((s) => {
                        const cand = s === "over" ? p.over : p.under;
                        return (
                          <SideCell
                            key={s}
                            c={cand}
                            leads={l?.side === s}
                            inSlip={cand ? slip.has(candidateSlipLeg(cand).id) : false}
                            full={full}
                            now={now}
                            onAdd={(x) => slip.add(candidateSlipLeg(x))}
                          />
                        );
                      })}
                      <td className="r num text-[var(--fg-muted)]">{c?.books.length ?? "—"}</td>
                      <td>
                        {canResearch ? (
                          <Button size="sm" variant={isChosen ? "secondary" : "ghost"} className="px-2" aria-pressed={isChosen} onClick={() => setChosen({ prop: i, side: null })}>
                            History
                          </Button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <CardBody className="border-t border-[var(--border)] text-[12px] text-[var(--fg-dim)]">
            Chance is the books&apos; no-vig price for each side; the bold one is where the market leans. A standard pick needs about 54–58% to pay
            off depending on the entry, so most lines are close to a coin flip.
          </CardBody>
        </Card>
      ) : null}

      {discount}

      {prop && canResearch ? (
        <div>
          <div className="mb-2 flex flex-wrap items-center gap-2 text-[13px]">
            <span className="text-[var(--fg-muted)]">History for {prop.stat} {fmt(prop.line)}:</span>
            {(["over", "under"] as const).map((s) => (
              <Button key={s} size="sm" variant={side === s ? "secondary" : "ghost"} aria-pressed={side === s} onClick={() => setChosen({ prop: chosen.prop, side: s })}>
                {s === "over" ? "More" : "Less"}
              </Button>
            ))}
          </div>
          <PlayerHistory
            key={`${prop.stat}|${prop.line}|${side}`}
            league={e.league}
            player={e.name}
            team={e.team}
            opponent={e.opponent}
            stat={prop.stat}
            line={prop.line}
            side={side}
            startsAt={prop.startsAt}
            market={market}
          />
        </div>
      ) : null}

      {e.alts.length ? (
        <Card>
          <CardHeader className="flex flex-wrap items-center justify-between gap-2 text-[16px] font-semibold">
            <span>Goblins and demons</span>
            <Link className="link text-[13px] font-normal" href="/alts">
              Full research on Goblins &amp; demons
            </Link>
          </CardHeader>
          <div className="overflow-x-auto">
            <table className="desk-table">
              <thead>
                <tr>
                  <th>Stat</th>
                  <th className="r">Line</th>
                  <th>Type</th>
                  <th className="r">Books&apos; chance of More</th>
                </tr>
              </thead>
              <tbody>
                {e.alts.map((a) => (
                  <tr key={a.key}>
                    <td>{a.stat}</td>
                    <td className="r num">{fmt(a.line)}</td>
                    <td className="capitalize text-[var(--fg-muted)]">{a.tier === "goblin" ? "Goblin (easier, pays less)" : "Demon (harder, pays more)"}</td>
                    <AltCell c={chances.get(a.key)} />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {e.alts.some((a) => chances.get(a.key)?.anchor) ? (
            <CardBody className="border-t border-[var(--border)] text-[12px] text-[var(--fg-dim)]">
              ≈ means there&apos;s no usable price at that number, so the chance is read off another of this player&apos;s lines.
            </CardBody>
          ) : null}
        </Card>
      ) : null}

      {e.esports.length ? (
        <Card>
          <CardHeader className="flex flex-wrap items-center justify-between gap-2 text-[16px] font-semibold">
            <span>Esports lines</span>
            <Link className="link text-[13px] font-normal" href="/esports">
              Open the esports tracker
            </Link>
          </CardHeader>
          <div className="overflow-x-auto">
            <table className="desk-table">
              <thead>
                <tr>
                  <th>Stat</th>
                  <th className="r">Opened</th>
                  <th className="r">Now</th>
                  <th className="r">Moves</th>
                  <th className="r">Picks</th>
                </tr>
              </thead>
              <tbody>
                {e.esports.map((x) => (
                  <tr key={x.id}>
                    <td>{x.stat}</td>
                    <td className="r num text-[var(--fg-muted)]">{fmt(x.openingLine)}</td>
                    <td className="r num">{fmt(x.line)}</td>
                    <td className="r num">{x.lineMoves}</td>
                    <td className="r num">{x.picks == null ? "—" : Math.round(x.picks).toLocaleString("en-US")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <CardBody className="border-t border-[var(--border)] text-[12px] text-[var(--fg-dim)]">
            No sportsbook prices esports props, so there&apos;s no fair chance here; the tracker shows how the line has moved since PrizePicks posted it.
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}

/** Search every player the desk can see, then everything about one of them on one page. */
export function PlayersView() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const selectedId = params.get("p");
  const wantsDiscount = params.get("discount") != null;
  const [query, setQuery] = useState(params.get("q") ?? "");
  const now = useNow(30_000);
  const { settings } = useSettings();
  const { status, payouts } = useStatus();
  const cheat = useCheatSheet();
  const cachedLeagues = useMemo(() => status?.cachedLeagues.map((c) => c.league) ?? null, [status]);
  const lines = usePickCandidates({ cheat: cheat.data, settings, payouts, cachedLeagues, boardVersion: null, now });
  const alts = useAltLines(now);
  const esports = useEsports();

  const index = useMemo(
    () => (now ? buildPlayerIndex(lines.candidates.filter((c) => !started(c.startsAt, now)), alts.lines, esports.data?.lines ?? []) : []),
    [lines.candidates, alts.lines, esports.data, now],
  );
  const results = useMemo(() => searchPlayers(index, query), [index, query]);
  const popular = useMemo(() => [...index].sort((a, b) => lineCount(b) - lineCount(a)).slice(0, 12), [index]);
  const selected = selectedId ? (index.find((e) => e.id === selectedId) ?? null) : null;
  const ready = lines.boardsReady && !cheat.loading && alts.ready && !esports.loading;

  const go = (next: { p?: string | null; q?: string | null }) => {
    const sp = new URLSearchParams();
    if (next.p) sp.set("p", next.p);
    if (next.q) sp.set("q", next.q);
    if (wantsDiscount) sp.set("discount", "1");
    const qs = sp.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: true });
  };

  const forDiscounts = { seen: cheat.data?.discounts, candidates: lines.candidates, payouts, settings, now };
  const discount = (
    <div className="space-y-4">
      {selected ? <Discounts {...forDiscounts} ready={ready} player={selected.name} /> : null}
      <DiscountCheck {...forDiscounts} player={selected} open={wantsDiscount} loading={!ready} />
    </div>
  );

  if (selectedId) {
    if (selected) return <PlayerDetail key={selected.id} e={selected} chances={alts.chances} now={now} onBack={() => go({ q: query || null })} discount={discount} />;
    return (
      <div className="space-y-3 text-[14px]">
        <button type="button" onClick={() => go({ q: query || null })} className="inline-flex items-center gap-1 text-[13px] text-[var(--fg-muted)] hover:text-[var(--fg)]">
          <ArrowLeft size={13} /> All players
        </button>
        <p className="text-[var(--fg-muted)]">
          {ready
            ? "That player has no lines up right now: their game may have started, or the line was pulled."
            : "Loading every board the desk has saved…"}
        </p>
      </div>
    );
  }

  const leagues = [...new Set(index.map((e) => e.league))].sort();

  return (
    <div className="space-y-4">
      <PageHead title="Players">
        Find anyone with a line up: every prop the books price, goblins and demons, esports and two seasons of history. It searches what the desk already has, so
        it costs no credits.
      </PageHead>

      <label className="relative block max-w-xl">
        <span className="sr-only">Search players or teams</span>
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--fg-dim)]" aria-hidden />
        <Input
          autoFocus
          className="h-10 pl-9 text-[14px]"
          placeholder="Player or team, e.g. Tatum or BOS"
          value={query}
          onChange={(ev) => {
            setQuery(ev.target.value);
            const sp = new URLSearchParams();
            if (ev.target.value) sp.set("q", ev.target.value);
            if (wantsDiscount) sp.set("discount", "1");
            router.replace(sp.size ? `${pathname}?${sp}` : pathname, { scroll: false });
          }}
          onKeyDown={(ev) => {
            if (ev.key === "Enter" && results[0]) go({ p: results[0].id, q: query });
          }}
        />
      </label>

      {!ready && index.length === 0 ? (
        <div className="text-[13px] text-[var(--fg-dim)]">Loading every board the desk has saved…</div>
      ) : query.trim() ? (
        results.length ? (
          <Card>
            <ul className="divide-y divide-[var(--border)]">
              {results.map((e) => (
                <ResultRow key={e.id} e={e} onPick={(x) => go({ p: x.id, q: query })} />
              ))}
            </ul>
          </Card>
        ) : (
          <p className="text-[13px] text-[var(--fg-muted)]">
            No one called &ldquo;{query}&rdquo; has a line up. The search covers {index.length.toLocaleString()} players on your saved boards
            ({cachedLeagues?.length ? cachedLeagues.join(", ") : "none yet"}) and the free cheat sheet. Refresh a league on the{" "}
            <Link className="link" href="/">
              Board
            </Link>{" "}
            to add its players.
          </p>
        )
      ) : (
        <Card>
          <CardHeader className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[16px] font-semibold">Most lines up right now</span>
            <span className="text-[12px] text-[var(--fg-dim)]">
              {index.length.toLocaleString()} players{leagues.length ? ` · ${leagues.join(", ")}` : ""}
            </span>
          </CardHeader>
          {popular.length ? (
            <ul className="divide-y divide-[var(--border)]">
              {popular.map((e) => (
                <ResultRow key={e.id} e={e} onPick={(x) => go({ p: x.id })} />
              ))}
            </ul>
          ) : (
            <CardBody className="text-[13px] text-[var(--fg-muted)]">
              Nothing saved yet. Refresh a league on the{" "}
              <Link className="link" href="/">
                Board
              </Link>{" "}
              and its players show up here.
            </CardBody>
          )}
        </Card>
      )}
      {discount}
    </div>
  );
}
