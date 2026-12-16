"use client";

import { Check, ChevronDown, Plus, RefreshCw, X } from "lucide-react";
import { useId, useState } from "react";
import { Chips } from "@/components/simple/chips";
import { Panel } from "@/components/simple/parts";
import { FIELD, PayoutCheck } from "@/components/simple/payout-check";
import { Button } from "@/components/ui/button";
import { FloatingBar } from "@/components/ui/floating-bar";
import { MAX_COMBO_LEGS, useSettings } from "@/lib/client/desk";
import { useComboDesk, useGameDesk, type ChanceNow } from "@/lib/client/game-desk";
import { dayKey, dayLabel, money, startTime, timeOfDay } from "@/lib/format";
import { GAME_LEAGUES, legChance, mainLine, type GameLine, type LegPick, type TeamSide } from "@/lib/gamelines";
import { allHit, gameBetWords, often, times } from "@/lib/plain";
import { cn } from "@/lib/utils";

type Desk = ReturnType<typeof useGameDesk>;

/** Who's likely to win, and whether a bet on it pays enough: the Game lines page in plain words. */
export function SimpleGames() {
  const desk = useGameDesk();
  const { league, setLeague, query, setQuery, shown, games, loading, reload, errors, combo, comboAll, chance, now } = desk;
  const search = useId();
  const days: { key: string; label: string; games: GameLine[] }[] = [];
  for (const g of games) {
    const key = dayKey(g.startsAt) ?? g.date;
    const last = days[days.length - 1];
    if (last?.key === key) last.games.push(g);
    else days.push({ key, label: dayLabel(g.startsAt), games: [g] });
  }

  return (
    <div className="mx-auto grid max-w-[1120px] items-start gap-x-8 gap-y-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-5">
        <div>
          <h1 className="text-[24px] font-semibold leading-tight text-[var(--fg)]">Who&apos;s likely to win</h1>
          <p className="mt-1 max-w-[62ch] text-[15px] leading-relaxed text-[var(--fg-muted)]">
            How often each team should win, going by people betting real money on Kalshi and Polymarket. A likely winner isn&apos;t a good bet by itself: it depends on what
            your app pays. Tap a team to check that.
          </p>
        </div>

        <div className="space-y-3">
          <Chips label="Sport" options={GAME_LEAGUES.map((l) => ({ id: l.id, label: l.label }))} value={league} onChange={setLeague} />
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <label htmlFor={search} className="sr-only">
              Find a team
            </label>
            <input id={search} type="search" className={cn(FIELD, "w-full sm:w-64")} placeholder="Find a team" value={query} onChange={(e) => setQuery(e.target.value)} />
            <span className="flex items-center gap-x-2 text-[13px] text-[var(--fg-dim)]">
              {shown?.fetchedAt ? `Odds from ${timeOfDay(shown.fetchedAt)}` : null}
              <Button variant="ghost" size="sm" className="h-9 px-2 text-[13px]" disabled={loading} onClick={() => void reload()}>
                <RefreshCw size={14} className={loading ? "animate-spin" : undefined} aria-hidden /> Check again (free)
              </Button>
            </span>
          </div>
          {errors.length ? <p className="text-[14px] text-[var(--fg-muted)]">Some prices didn&apos;t load, so a few games may be missing. Check again in a minute.</p> : null}
        </div>

        {!shown && loading ? (
          <p className="text-[15px] text-[var(--fg-muted)]" role="status">
            Loading games…
          </p>
        ) : games.length === 0 ? (
          <p className="text-[15px] text-[var(--fg-muted)]">{desk.q ? `No ${league} team matches “${query.trim()}”.` : `No ${league} games in the next four days.`}</p>
        ) : (
          days.map((d) => (
            <section key={d.key} className="space-y-3">
              <h2 className="text-[16px] font-semibold text-[var(--fg)]">{d.label}</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {d.games.map((g) => (
                  <GameCard key={g.id} g={g} desk={desk} />
                ))}
              </div>
            </section>
          ))
        )}
      </div>

      <div id="check-bet" className="min-w-0 scroll-mt-20 lg:sticky lg:top-20">
        <CheckBet chance={chance} now={now} />
      </div>
      {combo.legs.length ? (
        <FloatingBar targetId="check-bet" action="Open">
          {combo.legs.length === 1 ? "1 bet you picked" : `${combo.legs.length} bets you picked`}
          {comboAll != null ? <span className="block text-[var(--fg-muted)]">{`${allHit(combo.legs.length)} ${often(comboAll)}`}</span> : null}
        </FloatingBar>
      ) : null}
    </div>
  );
}

function GameCard({ g, desk }: { g: GameLine; desk: Desk }) {
  const fair = desk.fairs.get(g.id) ?? null;
  const live = desk.now > 0 && Date.parse(g.startsAt ?? "") <= desk.now;
  const spread = mainLine(g, "spread");
  const total = mainLine(g, "total");
  const more: { market: "spread" | "total"; pick: LegPick; line: number }[] = [];
  if (spread) {
    const fav = spread.pick as TeamSide;
    more.push({ market: "spread", pick: fav, line: spread.line }, { market: "spread", pick: fav === "home" ? "away" : "home", line: -spread.line });
  }
  if (total) more.push({ market: "total", pick: "over", line: total.line }, { market: "total", pick: "under", line: total.line });
  const name = (p: LegPick) => (p === "home" ? g.home.name : p === "away" ? g.away.name : "");
  const picked = more.some((m) => desk.selected(g.id, m.market, m.pick));
  return (
    <Panel className="p-3" aria-label={`${g.away.name} at ${g.home.name}`}>
      <div className="flex items-baseline justify-between gap-3 px-1 text-[13px] text-[var(--fg-dim)]">
        <span>{live ? "Playing now, odds move fast" : `${g.startExact ? "" : "About "}${timeOfDay(g.startsAt)}`}</span>
        <span>{g.home.name} at home</span>
      </div>
      {fair ? (
        <div className="mt-2 space-y-1.5">
          {(["away", "home"] as const).map((side) => (
            <BetButton
              key={side}
              label={name(side)}
              chance={fair[side]}
              on={desk.selected(g.id, "moneyline", side)}
              onClick={() => desk.pick({ g, market: "moneyline", pick: side, line: null })}
              big
            />
          ))}
        </div>
      ) : (
        <p className="mt-2 px-1 text-[14px] text-[var(--fg-muted)]">No usable price on this game yet.</p>
      )}
      {more.length ? (
        <details className="group/more mt-1.5" open={picked || undefined}>
          <summary className="flex h-10 cursor-pointer list-none items-center gap-1.5 px-1 text-[14px] text-[var(--fg-muted)] hover:text-[var(--fg)] [&::-webkit-details-marker]:hidden">
            Bets on the score
            <ChevronDown size={16} className="transition-transform group-open/more:rotate-180" aria-hidden />
          </summary>
          <div className="space-y-1.5">
            {more.map((m) => (
              <BetButton
                key={`${m.market}-${m.pick}`}
                label={gameBetWords({ ...m, team: name(m.pick), league: g.league })}
                chance={legChance(g, m.market, m.pick, m.line)?.win ?? null}
                on={desk.selected(g.id, m.market, m.pick)}
                onClick={() => desk.pick({ g, market: m.market, pick: m.pick, line: m.line })}
              />
            ))}
          </div>
        </details>
      ) : null}
    </Panel>
  );
}

/** One bet: its chance as words and a bar, and a tap to check it. */
function BetButton({ label, chance, on, onClick, big }: { label: string; chance: number | null; on: boolean; onClick: () => void; big?: boolean }) {
  const p = Math.round((chance ?? 0) * 100);
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={chance == null}
      onClick={onClick}
      className={cn(
        "relative flex w-full items-center gap-2.5 overflow-hidden rounded-lg px-3 text-left transition-colors disabled:opacity-50",
        big ? "min-h-12 py-2" : "min-h-11 py-1.5",
        on ? "bg-[var(--accent)]/15 ring-1 ring-inset ring-[var(--accent)]" : "bg-[var(--panel-2)] hover:bg-[var(--panel-3)]",
      )}
    >
      {on ? <Check size={16} className="shrink-0 text-[var(--accent)]" aria-hidden /> : <Plus size={16} className="shrink-0 text-[var(--fg-dim)]" aria-hidden />}
      <span className={cn("min-w-0 flex-1 leading-snug", big ? "text-[16px] font-medium text-[var(--fg)]" : "text-[14px] text-[var(--fg-muted)]")}>{label}</span>
      <span className="shrink-0 whitespace-nowrap text-[14px] tabular-nums text-[var(--fg-muted)]">
        {chance == null ? (
          "no price"
        ) : (
          <>
            <span className={cn("font-medium text-[var(--fg)]", big && "text-[16px]")}>{p}</span> in 100
          </>
        )}
      </span>
      {big && chance != null ? (
        <span className="absolute inset-x-0 bottom-0 h-[3px] bg-[var(--panel-3)]" aria-hidden>
          <span className="block h-full bg-[var(--accent)]" style={{ width: `${p}%` }} />
        </span>
      ) : null}
    </button>
  );
}

/** The bet being checked: what's in it, how often it wins, and whether the app pays enough. */
function CheckBet({ chance, now }: { chance: ChanceNow; now: number }) {
  const { settings } = useSettings();
  const { combo, legs, math, sameGame, pushes, save, saved, clearAll, remove, setComboPayout, setStake } = useComboDesk(chance);
  const [savedFor, setSavedFor] = useState<number | null>(null);
  const amountId = useId();
  if (legs.length === 0) {
    return (
      <Panel className="px-4 py-4">
        <h2 className="text-[16px] font-semibold text-[var(--fg)]">Check a bet</h2>
        <p className="mt-1 text-[15px] leading-relaxed text-[var(--fg-muted)]">
          Tap a team, or a few of them for a combo. You&apos;ll see how often it wins and how much your app has to pay for it to be worth it.
        </p>
      </Panel>
    );
  }
  const started = (l: (typeof legs)[number]) => now > 0 && Date.parse(l.leg.startsAt ?? "") <= now;
  const begun = legs.filter(started).length;
  const old = legs.some((l) => !l.live && !started(l));
  const rough = [
    sameGame ? "Some of these are on the same game, so they tend to win or lose together and this is only rough." : null,
    old ? "Some odds are from when you added the bet. Open that sport to update them." : null,
    pushes ? "A tie is counted as a loss here; most apps just take that bet out." : null,
  ].filter(Boolean);
  return (
    <Panel className="px-4 py-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[16px] font-semibold text-[var(--fg)]">{legs.length === 1 ? "Check this bet" : `Check these ${legs.length} together`}</h2>
        <Button variant="ghost" size="sm" className="-mr-2 h-9 px-2 text-[13px]" onClick={clearAll}>
          Clear
        </Button>
      </div>
      {begun ? (
        <p className="mt-1.5 rounded-lg bg-[var(--panel-2)] px-3.5 py-3 text-[14px] leading-relaxed text-[var(--fg-muted)]">
          {begun === legs.length ? "These games have all started" : `${begun} of these games ${begun === 1 ? "has" : "have"} started`}, so it&apos;s too late to bet this now. The numbers are from before.
        </p>
      ) : null}
      <ul className="mt-1.5 divide-y divide-[var(--grid)]">
        {legs.map(({ leg, key, fair }) => (
          <li key={key} className="flex items-center gap-3 py-2.5">
            <div className="min-w-0 flex-1">
              <div className="text-[15px] leading-snug text-[var(--fg)]">{gameBetWords(leg)}</div>
              <div className="text-[13px] text-[var(--fg-dim)]">
                {leg.away} at {leg.home}, {startTime(leg.startsAt)}
              </div>
            </div>
            <span className="shrink-0 whitespace-nowrap text-[14px] tabular-nums text-[var(--fg-muted)]">
              <span className="font-medium text-[var(--fg)]">{Math.round(fair * 100)}</span> in 100
            </span>
            <Button variant="ghost" size="icon" className="-mr-2 h-10 w-10 shrink-0" aria-label={`Remove ${gameBetWords(leg)}`} onClick={() => remove(key)}>
              <X size={16} />
            </Button>
          </li>
        ))}
      </ul>
      {legs.length >= MAX_COMBO_LEGS ? <p className="pb-2 text-[13px] text-[var(--fg-dim)]">That&apos;s the most it can check at once.</p> : null}
      <div className="border-t border-[var(--grid)] pt-4">
        <PayoutCheck
          n={legs.length}
          pAll={math.hitAll}
          minEv={settings.minEv}
          raw={combo.comboPayout}
          onRaw={setComboPayout}
          payout={math.payout}
          placeholder={math.legProduct != null ? times(math.legProduct) : "2.5x or +150"}
          rough={rough.join(" ") || null}
        />
      </div>
      {math.payout != null ? (
        saved ? (
          <p className="mt-4 text-[15px] leading-relaxed text-[var(--fg-muted)]" role="status">
            Saved{savedFor ? `: ${money(savedFor)} on this bet` : ""}. It scores itself after the games, in Results.
          </p>
        ) : (
          <form
            className="mt-4 flex flex-wrap items-center gap-2.5 border-t border-[var(--grid)] pt-4"
            onSubmit={(e) => {
              e.preventDefault();
              const amount = Number(combo.stake);
              if (save(amount)) setSavedFor(amount);
            }}
          >
            <label htmlFor={amountId} className="text-[15px] text-[var(--fg-muted)]">
              Placed it? Amount, $
            </label>
            <input id={amountId} className={cn(FIELD, "w-20")} inputMode="decimal" value={combo.stake} onChange={(e) => setStake(e.target.value)} />
            <Button type="submit" variant="secondary" className="h-11" disabled={!(Number(combo.stake) > 0)}>
              Save it
            </Button>
          </form>
        )
      ) : null}
    </Panel>
  );
}
