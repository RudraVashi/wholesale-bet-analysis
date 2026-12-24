import { mayNotPlay, type Availability, type Who } from "@/lib/availability";
import { extraFair, findPrices, pricesSince, type ExtraIndex, type PriceOptions } from "@/lib/extra-books";
import { andList, timeOfDay } from "@/lib/format";
import { booksNeeded, gameKey, normName, PICK_DEFAULTS } from "@/lib/pick";
import { allHit, atLeast, backOnTen, bestSize, countWord, entryTitle, hitWords, marginFor, often, paysOff, PICK_ERROR, times, tooFew, worthAt } from "@/lib/plain";
import { isCurrent, seenOnList } from "@/lib/pricing/fresh";
import { spreadFor } from "@/lib/pricing/move";
import { invLogit, logit } from "@/lib/pricing/odds";
import { countedOver, EARLY_KEEPS, kept } from "@/lib/pricing/trust";
import { bookLabel, type GameHint, type PayoutEntry, type Side } from "@/lib/types";

/**
 * The other pick'em apps. Each sets its own numbers and says what a pick pays, so one PrizePicks has no edge on
 * may be worth playing there. The sportsbooks' prices are what they're judged by, as PrizePicks' numbers are; only
 * what a pick has to hit differs. PropLine has the lines. Pure and client-safe.
 */

export type AppId = "underdog" | "sleeper" | "dabble";

/** Where an entry was played, by name. Null when that isn't an app or a sportsbook. */
export const venueName = (venue: string): string | null =>
  venue === "prizepicks" ? "PrizePicks" : venue === "other" || venue === "game-lines" ? null : (APPS[venue as AppId]?.name ?? bookLabel(venue));

/** What an entry is called where it was played: Power and Flex are PrizePicks' own names. */
export const entryAt = (venue: string, e: Pick<PayoutEntry, "entryType" | "picks">): string => (venue in APPS ? `${e.picks}-pick` : entryTitle(e));

interface App {
  name: string;
  /** In Settings, after its name. */
  pays: string;
  /** What its buttons say. */
  press: Record<Side, string>;
  /** What it calls an entry that has to hit whole, where there's another kind. */
  entry?: string;
}

export const APPS: Record<AppId, App> = {
  underdog: { name: "Underdog", pays: "2 picks that both hit pay 3.5 times your money and 3 pay 6.5, more or less when a pick shows its own multiplier", press: { over: "Higher", under: "Lower" }, entry: "a Standard entry" },
  sleeper: { name: "Sleeper", pays: "every pick shows its own multiplier, and an entry pays them multiplied together", press: { over: "More", under: "Less" } },
  dabble: { name: "Dabble", pays: "2 picks that both hit pay 3 times your money and 3 pay 6, more or less by each pick's own price", press: { over: "More", under: "Less" }, entry: "an All-In entry" },
};
export const APP_IDS = Object.keys(APPS) as AppId[];

/** How many picks the desk puts in an entry at another app. */
const SIZES = [2, 3] as const;
/** What an entry pays when every pick hits, before its picks' own multipliers: Underdog and Dabble from their help pages (Dec 22, 2026). Sleeper has only the multipliers. */
const PAYS: Record<AppId, Record<(typeof SIZES)[number], number>> = {
  underdog: { 2: 3.5, 3: 6.5 },
  sleeper: { 2: 1, 3: 1 },
  dabble: { 2: 3, 3: 6 },
};
const product = (xs: number[]) => xs.reduce((a, x) => a * x, 1);
/** What 2 or 3 picks with these multipliers pay at an app when they all hit. */
export const appPays = (app: AppId, mults: number[]): number => PAYS[app][mults.length === 3 ? 3 : 2] * product(mults);

/** Sports with a page of their own in Underdog's Pick'em. */
const UNDERDOG_PAGES = new Set(["NBA", "NHL", "NFL", "CFB", "CBB", "MLB", "WNBA"]);

/**
 * Opens an app where its picks are, on a phone that has it. Apple lists every address under /pick-em/ as one of
 * Underdog's, and all of Dabble's as its own (Dec 22, 2026). Neither has one that fills picks in, as PrizePicks does,
 * and Sleeper's only open its chats.
 */
export const openLink = (app: AppId, league: string): string | null =>
  app === "underdog" ? `https://app.underdogfantasy.com/pick-em/higher-lower/all/${UNDERDOG_PAGES.has(league) ? league : "home"}` : app === "dabble" ? "https://play.dabble.com/" : null;

/** One side of an app's line. */
export interface AppSide {
  /** The app's price for it, as decimal odds. */
  pays: number;
  /** Underdog: what it multiplies the entry's payout by. 1 for a normal pick. */
  times?: number;
  /** The app's own id for it. */
  id?: string;
}

export interface AppLine {
  app: AppId;
  league: string;
  player: string;
  /** How the app itself writes the name, where PrizePicks has it another way: its search finds "Lu Dort", not "Luguentz Dort". */
  as?: string;
  /** How PropLine tells the player from others: the same in every answer, however a name is spelled. */
  who?: string;
  team?: string;
  opponent?: string;
  /** Its game, where nobody says which of the teams the player is on. */
  game?: GameHint;
  /** PrizePicks' name for the stat. */
  stat: string;
  line: number;
  startsAt: string;
  /** The sides it offers. */
  over?: AppSide;
  under?: AppSide;
  seenAt: string;
  /** When the app last changed it, its number or what it pays. */
  since?: string;
}

/** A pick worth playing at an app. */
export interface AppPick {
  app: AppId;
  key: string;
  league: string;
  player: string;
  /** The name as the app writes it, where that's another way. */
  as?: string;
  team: string | null;
  opponent: string | null;
  game?: GameHint;
  stat: string;
  line: number;
  side: Side;
  startsAt: string;
  /** How often it hits. */
  chance: number;
  /** What it multiplies an entry's payout by: 1 for a normal pick. */
  times: number;
  books: number;
  /** When the app was last seen with it, and the oldest sportsbook price behind the chance. */
  seenAt: string;
  pricesAsOf: string;
}

/** What the last read of the apps came to. */
export interface AppsSeen {
  /** Every pick worth playing, and those near enough for a strong one to carry, the best first. */
  picks: AppPick[];
  /** The lines each app had that the desk could judge, and when the first of them was seen. */
  read: { app: AppId; lines: number; at: string }[];
}

/** Dabble's price for a normal pick: even money. */
const EVEN = 2;
/**
 * What a side multiplies an entry's payout by. Null when that isn't known. Dabble says what it charges for each side,
 * with nothing added on top, and that sets the pick's part of the payout: one at even money counts as normal.
 */
const timesOf = (app: AppId, s: AppSide): number | null => (app === "sleeper" ? s.pays : app === "dabble" ? s.pays / EVEN : (s.times ?? null));

/** A pick there without a multiplier. */
export const normalPick = (app: AppId): Pick<AppPick, "app" | "times"> => ({ app, times: 1 });

/** What an app adds to a line's two prices together (1,236 of Underdog's lines, 1,182 of Sleeper's and 3,169 of Dabble's, Dec 22, 2026). For a line with one side up. */
const MARGIN: Record<AppId, number> = { underdog: 1.05, sleeper: 1.124, dabble: 1 };

/** The app's own opinion: what its prices say More hits. */
export function ownOver(l: Pick<AppLine, "app" | "over" | "under">): number {
  const [more, less] = [l.over, l.under].map((s) => (s ? 1 / s.pays : null));
  const p = more && less ? more / (more + less) : more ? more / MARGIN[l.app] : 1 - less! / MARGIN[l.app];
  return Math.min(0.98, Math.max(0.02, p));
}

/**
 * How often More hits on an app's line, going by the sportsbooks. Counted the way PrizePicks' numbers are (see
 * countedOver in pricing/trust), with one difference: PrizePicks sets a number near 50-50, and these apps say what
 * they think it is, so a price is held against that. Null with too few sportsbooks behind it.
 */
export function appChance(l: AppLine, index: ExtraIndex, opts: PriceOptions = {}): { over: number; books: number; pricesAsOf: string } | null {
  const { prices, early } = pricesSince(findPrices(index, l), l.since, l);
  const est = extraFair(prices, l.line, { ...opts, spread: spreadFor(l.league, l.stat, opts.spreads) });
  if (!est || est.books.length < booksNeeded(l)) return null;
  const pricesAsOf = prices.filter((p) => est.books.includes(p.book)).map((p) => p.fetchedAt).sort()[0]!;
  const own = logit(ownOver(l));
  const lean = logit(countedOver(invLogit(logit(est.over) - own), est.se));
  const share = kept({ league: l.league, startsAt: l.startsAt, at: pricesAsOf, books: est.books.length }, opts.fades);
  return { over: invLogit(own + share * (early ? EARLY_KEEPS : 1) * lean), books: est.books.length, pricesAsOf };
}

/**
 * How often a pick has to hit for an entry of picks like it to make money: about a point more than would break even,
 * for the desk's own error, whatever the pick pays (see marginFor in lib/plain). In an entry of so many (`inOf`), or
 * else in whichever size asks less: at Dabble that's three, as at PrizePicks, and the others ask the same in both.
 */
export const appNeeds = ({ app, times: mult }: Pick<AppPick, "app" | "times">, minEv: number, inOf?: number): number =>
  Math.min(
    ...SIZES.filter((n) => inOf == null || n === inOf).map((n) => {
      const even = PAYS[app][n] ** (-1 / n) / mult;
      return even * (1 + marginFor(Array(n).fill(even + PICK_ERROR), minEv)) ** (1 / n);
    }),
  );

/** The size that asks less of every pick, where the difference matters: three at Dabble. */
export const easierIn = (app: AppId, minEv: number): number | undefined => (appNeeds(normalPick(app), minEv, 2) - appNeeds(normalPick(app), minEv, 3) > 0.01 ? 3 : undefined);

/** How a pick's chance compares with what it needs, to put the best first whatever each pays. */
export const worthOf = (p: Pick<AppPick, "app" | "times" | "chance">): number => p.chance / appNeeds(p, 0);
/** A pick this near can still go next to strong ones. */
const NEAR = 0.95;
/** Long shots stay out, whatever they pay: with one of those in it an entry hardly ever hits. */
const LONG_SHOT = 0.4;
/** Kept of each app's. */
const MOST = 40;

/** Joins what several goes at judgeApps came to. */
export function joinApps(all: AppsSeen[]): AppsSeen {
  const picks = all.flatMap((a) => a.picks).sort((a, b) => worthOf(b) - worthOf(a));
  return {
    picks: APP_IDS.flatMap((app) => picks.filter((p) => p.app === app).slice(0, MOST)),
    read: APP_IDS.flatMap((app) => {
      const mine = all.flatMap((a) => a.read.filter((r) => r.app === app));
      return mine.length ? [{ app, lines: mine.reduce((n, r) => n + r.lines, 0), at: mine.map((r) => r.at).sort()[0]! }] : [];
    }),
  };
}

/** The picks worth playing among the apps' lines, each held against the sportsbooks' prices. */
export function judgeApps(all: Iterable<AppLine>, index: ExtraIndex, opts: PriceOptions | undefined, now: number): AppsSeen {
  const picks: AppPick[] = [];
  const read = new Map<AppId, { lines: number; at: string }>();
  for (const l of all) {
    const start = Date.parse(l.startsAt);
    if (!(start > now) || start - now > PICK_DEFAULTS.horizonHours * 3_600_000 || !seenOnList(l.seenAt, now)) continue;
    const got = appChance(l, index, opts);
    if (!got || !isCurrent(got.pricesAsOf, { now, startsAt: l.startsAt })) continue;
    const had = read.get(l.app);
    read.set(l.app, { lines: (had?.lines ?? 0) + 1, at: had && had.at < l.seenAt ? had.at : l.seenAt });
    for (const side of ["over", "under"] as const) {
      const offer = l[side];
      const mult = offer && timesOf(l.app, offer);
      if (!mult) continue;
      const chance = side === "over" ? got.over : 1 - got.over;
      if (chance < LONG_SHOT || worthOf({ app: l.app, times: mult, chance }) < NEAR) continue;
      picks.push({
        app: l.app,
        key: [l.app, l.league, normName(l.player), l.stat, l.line, side].join("|"),
        league: l.league,
        player: l.player,
        ...(l.as ? { as: l.as } : {}),
        team: l.team ?? null,
        opponent: l.opponent ?? null,
        ...(l.game ? { game: l.game } : {}),
        stat: l.stat,
        line: l.line,
        side,
        startsAt: l.startsAt,
        chance,
        times: mult,
        books: got.books,
        seenAt: l.seenAt,
        pricesAsOf: got.pricesAsOf,
      });
    }
  }
  return joinApps([{ picks, read: [...read].map(([app, r]) => ({ app, ...r })) }]);
}

/** Two or three picks at one app, which all have to hit. */
export interface AppEntry {
  app: AppId;
  /** From different games, the best first. */
  picks: [AppPick, AppPick, ...AppPick[]];
  /** What it pays when they all hit, times the money put in. */
  pays: number;
  /** How often they all hit. */
  all: number;
}

const gameOf = (p: AppPick) => gameKey(p.team, p.opponent, p.startsAt, p.player, p.game);

/** What an entry has to make over the money put in to be worth playing. */
export const appMargin = (picks: Pick<AppPick, "chance">[], minEv: number): number => marginFor(picks.map((p) => p.chance), minEv);

/**
 * The best entry among one app's picks: three of them, or two where the third adds too little. Each from its own game,
 * so none leans on another. Of two that make as much, the likelier one. Null when none makes money.
 */
export function appEntry(picks: AppPick[], minEv: number): AppEntry | null {
  const list = picks.toSorted((a, b) => worthOf(b) - worthOf(a)).map((p) => ({ p, game: gameOf(p), who: normName(p.player) }));
  type One = (typeof list)[number];
  const apart = (a: One, b: One) => a.game !== b.game && a.who !== b.who;
  const best = new Map<number, { entry: AppEntry; score: number }>();
  const weigh = (...of: [One, One, ...One[]]) => {
    let all = 1;
    let mult = 1;
    for (const { p } of of) {
      all *= p.chance;
      mult *= p.times;
    }
    const { app } = of[0].p;
    const pays = PAYS[app][of.length === 3 ? 3 : 2] * mult;
    const ev = all * pays - 1;
    // All or nothing, so what's safe to put on it is what it makes over what it pays.
    const score = (ev * ev) / (pays - 1);
    if (ev <= 0 || score <= (best.get(of.length)?.score ?? 0)) return;
    const these = of.map((x) => x.p) as AppEntry["picks"];
    if (paysOff(these.map((p) => p.chance), ev, minEv)) best.set(of.length, { entry: { app, picks: these, pays, all }, score });
  };
  list.forEach((a, i) => {
    const others = list.slice(i + 1).filter((b) => apart(a, b));
    others.forEach((b, j) => {
      weigh(a, b);
      for (let k = j + 1; k < others.length; k += 1) if (apart(b, others[k]!)) weigh(a, b, others[k]!);
    });
  });
  return bestSize([...best.values()], (e) => ({ picks: e.entry.picks.length, score: e.score }))?.entry ?? null;
}

/** One app as it stands. */
export interface AppNow {
  app: AppId;
  /** What to play there now. `yours`: the one you're in on, for as long as it's the best there is. */
  entry: AppEntry | null;
  yours?: AppEntry;
  /** The other picks good enough by themselves, one a player. */
  good: AppPick[];
  /** The nearest that aren't. */
  near: AppPick[];
  /** Lines judged, and when they were seen: null when the desk hasn't read the app lately. */
  lines: number;
  at: string | null;
}

/** Picks that can still be played: just seen, not started, prices that still count, and nobody who may sit out. */
export const playable = (picks: AppPick[], know: (p: Who) => Pick<Availability, "injury" | "goalie">, now: number): AppPick[] =>
  picks.filter((p) => Date.parse(p.startsAt) > now && seenOnList(p.seenAt, now) && isCurrent(p.pricesAsOf, { now, startsAt: p.startsAt }) && !mayNotPlay(know(p)));

/** What there is at each of the apps you use. */
export function appsNow(
  seen: AppsSeen | undefined,
  { chosen, minEv, know, now }: { chosen: readonly AppId[]; minEv: number; know: (p: Who) => Pick<Availability, "injury" | "goalie">; now: number },
): AppNow[] {
  const picks = playable(seen?.picks ?? [], know, now);
  return APP_IDS.filter((app) => chosen.includes(app)).map((app) => {
    const mine = picks.filter((p) => p.app === app);
    const entry = appEntry(mine, minEv);
    const taken = new Set(entry?.picks.map((p) => normName(p.player)));
    // One a player: a second one mostly hits or misses along with the first.
    const others = mine.filter((p) => {
      const who = normName(p.player);
      if (taken.has(who)) return false;
      taken.add(who);
      return true;
    });
    const [good, near] = [others.filter((p) => p.chance >= appNeeds(p, minEv)), others.filter((p) => p.chance < appNeeds(p, minEv)).slice(0, 3)];
    const read = seen?.read.find((r) => r.app === app && seenOnList(r.at, now));
    return { app, entry, good, near, lines: read?.lines ?? 0, at: read?.at ?? null };
  });
}

// ---------------------------------------------------------------------------
// In words

/** Why there's no entry with good picks up. */
export function shortWords(good: AppPick[]): { title: string; why: string } {
  if (good.length < 2) return { title: "One good pick, nothing to go with it", why: "An entry takes at least two, from different games." };
  if (new Set(good.map(gameOf)).size < 2) return { title: "Good ones, but all in one game", why: "An entry takes at least two, from different games." };
  return { title: "Two good picks, one short", why: "Two alone don't pay enough, and nothing in another game is good enough to make it three." };
}

const names = (apps: { app: AppId }[], word: "or" | "and") => apps.map((a) => APPS[a.app].name).join(` ${word} `);

/** "Underdog has two good picks right now", or that none has. */
export function appsTitle(apps: AppNow[]): string {
  const count = (a: AppNow) => (a.entry?.picks.length ?? 0) + a.good.length;
  const found = apps.filter((a) => count(a) > 0);
  if (apps.length === 0) return "No other apps chosen";
  if (found.length === 0) return apps.some((a) => a.at) ? `Nothing worth playing on ${names(apps, "or")} right now` : `The desk can't see ${names(apps, "or")} right now`;
  const n = found.reduce((s, a) => s + count(a), 0);
  return `${names(found, "and")} ${found.length > 1 ? "have" : "has"} ${n === 1 ? "one good pick" : `${countWord(n)} good picks`} right now`;
}

/** What was looked at: "926 lines on Underdog and 892 on Sleeper, from 1:05 PM". Null when the desk hasn't seen any of them lately. */
export function checkedWords(apps: AppNow[]): string | null {
  const read = apps.filter((a) => a.at);
  if (read.length === 0) return null;
  return `${andList(read.map((a, i) => `${a.lines.toLocaleString("en-US")}${i ? "" : " lines"} on ${APPS[a.app].name}`))}, from ${timeOfDay(read.map((a) => a.at!).sort()[0]!)}`;
}

/** What an entry comes to, and when to leave it. */
export function entryWords({ picks, all, pays }: AppEntry, minEv: number): [string, string] {
  return [
    `${allHit(picks.length)} ${often(all)}${all < 0.5 ? ", so it loses more often than it wins" : ""}. At about ${times(pays)}, every $10 gets back about ${backOnTen(all * pays)} on average.`,
    `Skip it if the app shows another number or pays less than ${atLeast(worthAt(all, appMargin(picks, minEv)))}.`,
  ];
}

/** How the picks at your other apps have done. Null before any has been scored. */
export function appsRecord(record: Partial<Record<AppId, { graded: number; hits: number; expected: number }>> | undefined, apps: AppId[]): string | null {
  const said = apps.flatMap((app) => {
    const r = record?.[app];
    return r ? [`On ${APPS[app].name} ${hitWords(r)}`] : [];
  });
  return said.length ? `${said.join(" ")}${tooFew(apps.reduce((n, app) => n + (record?.[app]?.graded ?? 0), 0))}` : null;
}
