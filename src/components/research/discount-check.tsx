"use client";

import { ChevronDown, CircleAlert, CircleCheck, CircleMinus, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { FIELD } from "@/components/simple/payout-check";
import { PickWords } from "@/components/simple/pick-row";
import { mayNotPlay, sitSentence } from "@/lib/availability";
import { carriesPair, chosenLine, discountCall, discountChance, discountStats, isTacoTuesday, partnerFor, powerPays, type DiscountCall, type LineChoice } from "@/lib/discount";
import { andList, timeOfDay } from "@/lib/format";
import { parsePayout } from "@/lib/gamelines";
import { countedOf, type PickCandidate } from "@/lib/pick";
import { allHit, barsFrom, gameWords, inHundred, judgeAll, often, overTime, plainStat, sportName, times, type Bars, type Judged } from "@/lib/plain";
import type { PlayerEntry } from "@/lib/players";
import { spreadFor } from "@/lib/pricing/move";
import type { DeskSettings } from "@/lib/settings";
import type { Discounts, PayoutTable } from "@/lib/types";
import { cn } from "@/lib/utils";

const LOOK: Record<DiscountCall["verdict"], { Icon: LucideIcon; color: string }> = {
  any: { Icon: CircleCheck, color: "var(--good)" },
  good: { Icon: CircleCheck, color: "var(--good)" },
  trio: { Icon: CircleAlert, color: "var(--warn)" },
  no: { Icon: CircleMinus, color: "var(--fg-dim)" },
};

const read = (raw: string): number | null => {
  const n = Number(raw.trim().replace(",", "."));
  return raw.trim() && Number.isFinite(n) && n > 0 ? n : null;
};

const STATS = discountStats();
/** The stat a sport starts on: the first in its list is rarely the one on sale. */
const FIRST: Record<string, string> = { NBA: "points", NFL: "rushyards", NHL: "shotsongoal" };

function Field({ label, className, children }: { label: string; className?: string; children: (id: string) => React.ReactNode }) {
  const id = useId();
  return (
    <div className={cn("min-w-0", className)}>
      <label htmlFor={id} className="text-[14px] text-[var(--fg-muted)]">
        {label}
      </label>
      {children(id)}
    </div>
  );
}

/** The leagues in words: "the NBA, NHL and college football". */
const leaguesIn = (seen: Discounts) => `the ${andList(seen.leagues.map((l) => sportName(l).replace(/^College/, "college")))}`;

/** What to put next to a discount, one pick or two, and what it all comes to. */
export function NextToIt({
  p,
  next,
  pays,
  payouts,
  bars,
  anyGame,
  loading,
}: {
  p: number;
  next: Judged[];
  /** What the app shows for a 2-pick, when it's typed in. */
  pays: number | null;
  payouts: PayoutTable;
  bars: Bars;
  /** The discounted player isn't known, so neither is the game to stay out of. */
  anyGame?: boolean;
  loading: boolean;
}) {
  if (!next.length) {
    return (
      <p className="max-w-[62ch] text-[14px] leading-relaxed text-[var(--fg-muted)]">
        {loading ? "Looking for a pick to put next to it…" : "The desk has no pick good enough to put next to it right now. They come and go all day, so look again later."}
      </p>
    );
  }
  const n = next.length > 1 ? 3 : 2;
  const all = next.reduce((x, j) => x * countedOf(j.c), p);
  return (
    <div className="rounded-lg bg-[var(--panel-2)] px-4 py-3">
      <p className="text-[13px] text-[var(--fg-dim)]">Best to put next to it{anyGame ? ", if it's another game" : ""}</p>
      {next.map(({ c }) => (
        <div key={c.key} className="mt-0.5 [&+&]:mt-2">
          <p className="text-[16px] font-medium leading-snug text-[var(--fg)]">{c.player}</p>
          <PickWords pick={c} className="block text-[15px] leading-snug text-[var(--fg-muted)]" />
          <p className="mt-0.5 text-[13px] leading-snug text-[var(--fg-dim)]">
            {gameWords(c)}. {inHundred(countedOf(c), bars.trio)} in 100, if your app still shows that number
          </p>
        </div>
      ))}
      <p className="mt-2 max-w-[62ch] text-[14px] leading-relaxed text-[var(--fg-muted)]">
        {allHit(n)} {often(all)}. {overTime(all * (pays ?? powerPays(payouts, n)))}
      </p>
    </div>
  );
}

/** What PrizePicks' rules say about using one. `typed`: what a 2-pick pays was typed in, so nothing hangs on the usual amount. */
export function DiscountRules({ payouts, typed, change, className }: { payouts: PayoutTable; typed?: boolean; /** The payout can be typed in above. */ change?: boolean; className?: string }) {
  return (
    <ul className={cn("max-w-[62ch] list-disc space-y-1 pl-5 text-[14px] leading-relaxed text-[var(--fg-muted)] marker:text-[var(--fg-dim)]", className)}>
      {typed ? null : (
        <li>
          This counts on your app still paying {times(powerPays(payouts, 2))} for a 2-pick with it, or {times(powerPays(payouts, 3))} for a 3-pick. PrizePicks says a discount pays the same, but its payout rules say it can
          change that. If your app shows something else,{" "}
          {change ? (
            "type it in above."
          ) : (
            <Link className="link" href="/players?discount=1">
              check it here first.
            </Link>
          )}
        </li>
      )}
      <li>Each discount goes in one entry, usually up to a small amount ($20 is PrizePicks&apos; example), and not with another promo.</li>
    </ul>
  );
}

/**
 * What a discounted number is worth, typed in from the app. With a player it starts from the
 * sportsbooks' price on them; without one, from PrizePicks' normal number, which is near 50-50.
 */
export function DiscountCheck({
  seen,
  player,
  candidates,
  payouts,
  settings,
  now,
  open,
  loading,
}: {
  /** The ones the desk found by itself, where it can. */
  seen: Discounts | undefined;
  player: PlayerEntry | null;
  candidates: PickCandidate[];
  payouts: PayoutTable;
  settings: Pick<DeskSettings, "minEdge" | "minEv">;
  now: number;
  open?: boolean;
  /** Prices are still on their way, so "nothing to put next to it" isn't known yet. */
  loading: boolean;
}) {
  const props = useMemo(() => player?.props.filter((p) => (p.over ?? p.under) && spreadFor(player.league, p.stat)) ?? [], [player]);
  const [picked, setPicked] = useState<LineChoice | "other" | null>(null);
  const [sport, setSport] = useState("NBA");
  const [stat, setStat] = useState(FIRST[player?.league ?? "NBA"] ?? "");
  const [was, setWas] = useState("");
  const [is, setIs] = useState("");
  const [paid, setPaid] = useState("");
  const bars = useMemo(() => barsFrom(payouts, settings.minEdge, settings.minEv), [payouts, settings.minEdge, settings.minEv]);

  const league = player?.league ?? sport;
  const stats = STATS.get(league) ?? [];
  // The app may show the discount in place of the normal number, and then the desk has no such line: "Another stat" takes both by hand.
  const prop = picked === "other" ? null : chosenLine(props, picked);
  const known = prop?.over ?? prop?.under ?? null;
  const any = props[0]?.over ?? props[0]?.under ?? player?.alts[0];
  const gameKey = known?.gameKey ?? any?.gameKey;
  const normal = prop ? prop.line : read(was);
  const line = read(is);
  const over = prop?.over ? countedOf(prop.over) : prop?.under ? 1 - countedOf(prop.under) : null;
  const chosen = stats.find((s) => s.stat === stat) ?? stats[0];
  const p = normal != null && line != null && (prop || chosen) ? discountChance({ league, stat: prop?.stat ?? chosen!.stat, normal, line, over }) : null;
  const pays = parsePayout(paid);
  const call = p != null ? discountCall(p, { bars, payouts, minEv: settings.minEv, pays }) : null;
  const pairs = carriesPair(call);
  const partner = useMemo(
    () => (pairs && call ? partnerFor(judgeAll(candidates, bars, now), [{ player: player?.name, gameKey }], call.partner) : null),
    // The call is made anew on every render; what it needs next to it is what counts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pairs, call?.partner, candidates, bars, now, player?.name, gameKey],
  );
  // Nothing tested to judge it by: tennis, soccer and the college sports.
  if (!stats.length) return null;

  const look = call ? LOOK[call.verdict] : null;
  const typed = { inputMode: "decimal" as const, autoComplete: "off", className: cn(FIELD, "mt-1 block w-full") };
  return (
    <details id="discount" open={open} className="group/discount scroll-mt-16 rounded-xl bg-[var(--panel)] px-4 py-3.5">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[15px] font-medium text-[var(--fg)] [&::-webkit-details-marker]:hidden">
        <span>
          Discounted in your app? <span className="font-normal text-[var(--fg-muted)]">Taco Tuesday, Flash Sale</span>
        </span>
        <ChevronDown size={18} className="shrink-0 text-[var(--fg-dim)] transition-transform group-open/discount:rotate-180" aria-hidden />
      </summary>
      <p className="mt-2 max-w-[62ch] text-[14px] leading-relaxed text-[var(--fg-muted)]">
        Sometimes PrizePicks lowers one player&apos;s number for a few hours, so More gets easier.{" "}
        {seen ? `The desk finds the ones in ${leaguesIn(seen)} by itself. For any other, ` : "The desk can't see which ones, so "}
        {prop ? "type in the number your app shows." : player ? "type in both numbers." : "look the player up first, or type in both numbers here."}
      </p>
      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {props.length ? (
          <Field label="Normally">
            {(id) => (
              <select id={id} value={prop ? props.indexOf(prop) : -1} onChange={(e) => setPicked(props[Number(e.target.value)] ?? "other")} className={cn(FIELD, "mt-1 block w-full")}>
                {props.map((x, i) => (
                  <option key={`${x.stat}|${x.line}|${x.startsAt}`} value={i}>
                    {x.line} {plainStat(x.stat)}
                  </option>
                ))}
                <option value={-1}>Another stat</option>
              </select>
            )}
          </Field>
        ) : null}
        {prop ? null : (
          <>
            {player ? null : (
              <Field label="Sport">
                {(id) => (
                  <select
                    id={id}
                    value={sport}
                    onChange={(e) => {
                      setSport(e.target.value);
                      setStat(FIRST[e.target.value] ?? "");
                    }}
                    className={cn(FIELD, "mt-1 block w-full")}
                  >
                    {[...STATS.keys()].map((l) => (
                      <option key={l} value={l}>
                        {sportName(l)}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
            )}
            <Field label="Stat">
              {(id) => (
                <select id={id} value={chosen?.stat} onChange={(e) => setStat(e.target.value)} className={cn(FIELD, "mt-1 block w-full")}>
                  {stats.map((s) => (
                    <option key={s.stat} value={s.stat}>
                      {plainStat(s.name)}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Normal number">{(id) => <input id={id} {...typed} placeholder="19.5" value={was} onChange={(e) => setWas(e.target.value)} />}</Field>
          </>
        )}
        <Field label="Discounted to">
          {(id) => (
            <input
              id={id}
              {...typed}
              placeholder="14.5"
              value={is}
              onChange={(e) => {
                setIs(e.target.value);
                // The number is for the line on show, so it stays that one when more prices come in.
                if (prop) setPicked(prop);
              }}
            />
          )}
        </Field>
        <Field label="What a 2-pick with it pays" className="col-span-2 sm:col-span-1">
          {(id) => <input id={id} {...typed} inputMode="text" placeholder={times(powerPays(payouts, 2))} value={paid} onChange={(e) => setPaid(e.target.value)} />}
        </Field>
      </div>
      {paid.trim() && pays == null ? <p className="mt-1.5 text-[14px] text-[var(--fg-muted)]">Can&apos;t read that payout. Try 3x or +200.</p> : null}

      {call && look && line != null ? (
        <div className="mt-4 space-y-3" role="status">
          <div className="flex items-start gap-3">
            <look.Icon size={22} className="mt-0.5 shrink-0" style={{ color: look.color }} aria-hidden />
            <div className="min-w-0">
              <p className="text-[16px] font-semibold leading-snug text-[var(--fg)]">{call.title}</p>
              <p className="mt-0.5 max-w-[62ch] text-[14px] leading-relaxed text-[var(--fg-muted)]">{call.why}</p>
              {known && mayNotPlay(known) ? (
                <p className="mt-1 max-w-[62ch] text-[14px] leading-relaxed text-[var(--fg)]">{sitSentence(known)} If they don&apos;t play, a 2-pick is refunded.</p>
              ) : null}
            </div>
          </div>
          {pairs && p != null ? <NextToIt p={p} next={partner ? [partner] : []} pays={pays} payouts={payouts} bars={bars} anyGame={!player} loading={loading} /> : null}
          {call.verdict === "no" ? null : <DiscountRules payouts={payouts} typed={pays != null} change />}
        </div>
      ) : normal != null && line != null && line >= normal ? (
        <p className="mt-3 text-[14px] text-[var(--fg-muted)]" role="status">
          That isn&apos;t lower than the normal number, {normal}, so it&apos;s no discount.
        </p>
      ) : null}
    </details>
  );
}

/** Points to the check from the pages that list picks, louder on Tuesdays. `seen`: the desk can see the board's own, and has none to show. */
export function DiscountHint({ now, seen, className }: { now: number; seen?: Discounts; className?: string }) {
  const tacos = isTacoTuesday(now);
  return (
    <p className={cn("max-w-[62ch] text-[14px] leading-relaxed text-[var(--fg-muted)]", className)}>
      {seen
        ? `${tacos ? "It's Taco Tuesday, but at" : "At"} ${timeOfDay(seen.at)} PrizePicks had no lowered numbers up in ${leaguesIn(seen)}. This page shows them as they come. See one in your app?`
        : tacos
          ? "It's Taco Tuesday: PrizePicks lowers a few players' numbers today. If your app still pays the usual amount, one of those can beat any normal pick."
          : "A discounted number in your app (a Flash Sale) is easier. If it still pays the usual amount, it can beat any normal pick."}{" "}
      <Link className="link whitespace-nowrap" href="/players?discount=1">
        Check what {seen ? "it's" : "one's"} worth
      </Link>
    </p>
  );
}
