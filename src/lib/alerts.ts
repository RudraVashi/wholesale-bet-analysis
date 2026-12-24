import { APP_IDS, appEntry, APPS, entryWords, openLink, type AppEntry, type AppId, type AppPick } from "@/lib/apps";
import { canPlay, discountLink, foundDiscounts, powerPays, type FoundDiscount } from "@/lib/discount";
import { andList, gameDay, hourOf, startTime } from "@/lib/format";
import { countedOf, normName, type PickCandidate, type ScoredPick } from "@/lib/pick";
import { allHit, atLeast, backOnTen, barsFrom, entryTitle, inHundred, marginFor, often, payWords, plainStat, pressWord, relatedWords, sinceShown, times, tonightCall, worthAt, type Bars, type Call, type CallOptions, type Judged } from "@/lib/plain";
import { appPlay, discountPlay, entryPlay, keep, type KeptPlay, type Play } from "@/lib/plays";
import { justSeen } from "@/lib/pricing/fresh";
import { lineupLink } from "@/lib/readings";
import type { SeenDiscount } from "@/lib/types";

/**
 * Alerts on your phone. Good numbers are gone within minutes, so the desk says so when it finds one instead
 * of waiting for a page to be opened. They go through ntfy (ntfy.sh), a free app that shows whatever is sent
 * to a name you subscribe to. Nobody signs up, so the name is all that keeps it private: the desk makes one
 * nobody could guess, and an alert says the picks and nothing about you.
 *
 * Only what can be played as it is gets sent: an entry, at PrizePicks or another app you use, or a discount with
 * what to put next to it. A player is in one alert a day at most, so playing every one of them never puts the
 * same pick in two entries. How an entry you played did is sent too (see lib/result-alerts).
 * Pure: lib/server/alerts sends them.
 */

const MIN = 60_000;

export interface Alert {
  /** `prices`: they stopped coming, or are back. `check`: the desk found a fault in itself (see lib/night-check). */
  kind: "discount" | "entry" | "result" | "prices" | "check";
  /** What it's about: each goes out once. */
  key: string;
  title: string;
  message: string;
  /** Opens PrizePicks with the picks filled in, as far as they can be, or another app where its picks are. */
  url: string | null;
  /** The players in it. */
  who: string[];
  /** The app it's for, when that isn't PrizePicks. */
  app?: AppId;
  /** What it says to play, so the pages can save it once you have. */
  play?: KeptPlay;
}

/** One that went out. */
export type SentAlert = Pick<Alert, "kind" | "key" | "title" | "who" | "app" | "play"> & { at: string };

/** How the alerts stand, for the pages. */
export interface AlertStatus {
  on: boolean;
  /** What to subscribe to in the ntfy app. Made when alerts are first turned on. */
  topic: string | null;
  /** Today's. */
  sent: SentAlert[];
  /** The last one, when it didn't go through. */
  failed: { at: string; why: string } | null;
}

/** ntfy gives 250 a day. More than this many entries in a day is more than anyone should play. */
export const ALERTS_A_DAY = 12;
/** For each of the other apps, this far apart: good ones stay up for hours there, so a day's alerts would all go out in its first minutes. */
export const APP_ALERTS_A_DAY = 3;
export const APP_APART_MS = 3 * 60 * MIN;
/** Nothing to play goes out at night, US Central. */
export const ALERT_HOURS = { from: 9, to: 23 };
/** Too close to the start to get it in. */
const SOONEST_MS = 4 * MIN;

/** Whether it's between two hours, US Central. An end past 24 is that far into the night. */
export function hourIn(now: number, { from, to }: { from: number; to: number }): boolean {
  const h = hourOf(new Date(now).toISOString());
  return (h >= from && h < to) || h + 24 < to;
}

export interface AlertInput {
  candidates: PickCandidate[];
  /** The same lines judged, the best first. */
  judged: Judged[];
  /** The discounts on PrizePicks' board. */
  discounts: SeenDiscount[];
  /** What can be played at the other apps they use. */
  apps: AppPick[];
  opts: Omit<CallOptions, "now" | "settled">;
  /** Whether a pick's number was just seen (see settledBy in lib/readings). */
  settled: NonNullable<CallOptions["settled"]>;
  /** What went out today. */
  sent: SentAlert[];
  now: number;
}

/** What to send now. */
export function alertsDue({ candidates, judged, discounts, apps, opts, settled, sent: all, now }: AlertInput): Alert[] {
  const sent = all.filter((s) => s.kind === "discount" || s.kind === "entry");
  if (!hourIn(now, ALERT_HOURS) || sent.length >= ALERTS_A_DAY) return [];
  const used = new Set(sent.flatMap((s) => s.who));
  const had = new Set(sent.map((s) => s.key));
  const open = (c: Pick<PickCandidate, "player" | "startsAt">) => !used.has(normName(c.player)) && Date.parse(c.startsAt ?? "") - now > SOONEST_MS;
  const bars = barsFrom(opts.payouts, opts.minEdge, opts.minEv);
  const out: Alert[] = [];
  const add = (a: Alert, play: Play | null) => {
    out.push(play ? { ...a, play: keep(play) } : a);
    for (const w of a.who) used.add(w);
  };

  // One at a time, so two discounts don't get the same pick next to them.
  for (const d of discounts) {
    if (had.has(discountKey(d)) || !open(d)) continue;
    const [f] = foundDiscounts([d], judged.filter((j) => open(j.c)), { bars, ...opts, now });
    if (f && canPlay(f)) add(discountAlert(f, bars, opts), discountPlay(f, { bars, ...opts, now }));
  }

  const call = tonightCall(candidates.filter(open), { ...opts, now, settled });
  if (call.entry?.result && !call.recheck && !call.old) add(entryAlert(call, bars, opts.minEv), entryPlay(call, bars, opts.minEv, now));

  // Tomorrow's games can wait: more is known about them then.
  const today = gameDay(new Date(now).toISOString());
  for (const app of APP_IDS) {
    const theirs = sent.filter((s) => s.app === app);
    if (theirs.length >= APP_ALERTS_A_DAY || theirs.some((s) => now - Date.parse(s.at) < APP_APART_MS)) continue;
    const entry = appEntry(apps.filter((p) => p.app === app && open(p) && justSeen(p.seenAt, now) && gameDay(p.startsAt) === today), opts.minEv);
    if (entry) add(appAlert(entry, opts.minEv), appPlay(entry, opts.minEv, now));
  }
  return out.slice(0, ALERTS_A_DAY - sent.length);
}

const discountKey = (d: Pick<SeenDiscount, "id" | "line">) => `discount|${d.id}|${d.line}`;
/** "More than 32.5 points + rebounds". `press`: what the app's button says. */
const words = (c: Pick<ScoredPick, "side" | "line" | "stat">, press = pressWord(c.side)) => `${press} than ${c.line} ${plainStat(c.stat)}`;
const firstGame = (starts: (string | null)[]) => `First game ${startTime(starts.filter((t) => t != null).sort()[0])}.`;
/** Said every time: an alert makes a pick look surer than it is. */
const odds = (p: number) => (p < 0.5 ? ", so it loses more often than it wins" : "");
const onAverage = (back: number) => `every $10 gets back about ${backOnTen(back)} on average`;

export function discountAlert({ d, p, next }: FoundDiscount, bars: Bars, { payouts, minEv }: Pick<CallOptions, "payouts" | "minEv">): Alert {
  const beside = next.map((j) => j.c);
  const n = beside.length > 1 ? 3 : 2;
  const all = beside.reduce((x, c) => x * countedOf(c), p!);
  const pays = powerPays(payouts, n);
  return {
    kind: "discount",
    key: discountKey(d),
    title: `Discount: ${d.player}`,
    message: [
      `${words({ ...d, side: "over" })}, normally ${d.normal}. Hits about ${inHundred(p!)} in 100.`,
      `Put next to it: ${andList(beside.map((c) => `${c.player}, ${words(c)} (${inHundred(countedOf(c), bars.trio)} in 100)`))}.`,
      `${allHit(n)} ${often(all)}${odds(all)}. At ${times(pays)}, ${onAverage(all * pays)}.`,
      `${firstGame([d.startsAt, ...beside.map((c) => c.startsAt)])} Skip it if the app shows another number or pays less than ${atLeast(worthAt(all, marginFor(n, minEv)))}.`,
    ].join("\n"),
    url: discountLink(d, beside).url,
    who: [d, ...beside].map((x) => normName(x.player)),
  };
}

export function entryAlert(call: Call, bars: Bars, minEv: number): Alert {
  const { entry, legs, result } = call.entry!;
  const picks = legs.map((l) => l.c);
  const power = entry.entryType === "power";
  const least = atLeast(call.needs ?? worthAt(result!.pAll, marginFor(entry.picks, minEv)));
  return {
    kind: "entry",
    key: `entry|${picks.map((c) => c.key).sort().join("|")}`,
    title: `Worth playing: a ${entryTitle(entry)}`,
    message: [
      ...picks.map((c, i) => {
        const since = sinceShown(c) ?? relatedWords(c);
        return `${i + 1}. ${c.player}: ${words(c)} (${inHundred(countedOf(c), picks.length > 1 ? undefined : bars.trio)} in 100)${since ? `. ${since.short}` : ""}`;
      }),
      `${allHit(picks.length)} ${often(result!.pAll)}${odds(result!.pAll)}. ${power ? "" : `${payWords(entry)} `}Played over and over, ${onAverage(result!.expectedReturn)}.`,
      `${firstGame(picks.map((c) => c.startsAt))} Skip it if the app shows another number${power ? ` or pays less than ${least}` : " or pays less than that"}.`,
    ].join("\n"),
    url: lineupLink(picks)?.url ?? null,
    who: picks.map((c) => normName(c.player)),
  };
}

export function appAlert(entry: AppEntry, minEv: number): Alert {
  const { app, picks } = entry;
  const [comes, skip] = entryWords(entry, minEv);
  const url = openLink(app, picks[0].league);
  return {
    kind: "entry",
    key: `${app}|${picks.map((p) => p.key).sort().join("|")}`,
    title: `Worth playing on ${APPS[app].name}: ${picks.length} picks`,
    message: [
      ...picks.map((p, i) => `${i + 1}. ${p.player}: ${words(p, APPS[app].press[p.side])} (${inHundred(p.chance)} in 100)`),
      comes,
      `${firstGame(picks.map((p) => p.startsAt))} ${skip}`,
      ...(url ? [`Tap to open ${APPS[app].name}, then search for each player.`] : []),
    ].join("\n"),
    url,
    who: picks.map((p) => normName(p.player)),
    app,
  };
}

/** For the button that checks it all works. */
export const TEST_ALERT: Pick<Alert, "title" | "message"> = {
  title: "The desk can reach your phone",
  message: "This is only a test. A real one names the picks and says how often they hit. Tapping it should open PrizePicks with them filled in, as far as PrizePicks allows.",
};

/** Easy to type from another screen: nothing that looks like something else. */
const LETTERS = "abcdefghjkmnpqrstuvwxyz23456789";
/** A name to subscribe to that nobody could guess: "desk-k7mt-w3xp-9hqd". `pick`: a random whole number below n. */
export const newTopic = (pick: (n: number) => number): string => `desk-${Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => LETTERS[pick(LETTERS.length)]).join("")).join("-")}`;
