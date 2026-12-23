import { mayNotPlay, type Availability, type Who } from "@/lib/availability";
import { extraFair, findPrices, pricesSince, type ExtraIndex, type PriceOptions } from "@/lib/extra-books";
import { andList, timeOfDay } from "@/lib/format";
import { booksNeeded, gameKey, normName, PICK_DEFAULTS } from "@/lib/pick";
import { allHit, atLeast, backOnTen, countWord, hitWords, marginFor, often, times, tooFew, worthAt } from "@/lib/plain";
import { isCurrent, seenOnList } from "@/lib/pricing/fresh";
import { spreadFor } from "@/lib/pricing/move";
import { invLogit, logit } from "@/lib/pricing/odds";
import { countedOver, EARLY_KEEPS, kept } from "@/lib/pricing/trust";
import { bookLabel, type GameHint, type Side } from "@/lib/types";

/**
 * The other pick'em apps. Each sets its own numbers and says what a pick pays, so one PrizePicks has no edge on
 * may be worth playing there. The sportsbooks' prices are what they're judged by, as PrizePicks' numbers are; only
 * what a pick has to hit differs. PropLine has the lines. Pure and client-safe.
 */

export type AppId = "underdog" | "sleeper";

/** Where an entry was played, by name. Null when that isn't an app or a sportsbook. */
export const venueName = (venue: string): string | null =>
  venue === "prizepicks" ? "PrizePicks" : venue === "other" || venue === "game-lines" ? null : (APPS[venue as AppId]?.name ?? bookLabel(venue));

export const APPS: Record<AppId, { name: string; pays: string; /** What its buttons say. */ press: Record<Side, string> }> = {
  // Its Standard entries, from its help pages (Dec 22, 2026).
  underdog: { name: "Underdog", pays: "2 picks that both hit pay 3.5 times your money, more or less when a pick shows its own multiplier", press: { over: "Higher", under: "Lower" } },
  sleeper: { name: "Sleeper", pays: "every pick shows its own multiplier, and an entry pays them multiplied together", press: { over: "More", under: "Less" } },
};
export const APP_IDS = Object.keys(APPS) as AppId[];

/** Sports with a page of their own in Underdog's Pick'em. */
const UNDERDOG_PAGES = new Set(["NBA", "NHL", "NFL", "CFB", "CBB", "MLB", "WNBA"]);

/**
 * Opens an app where its picks are, on a phone that has it. Apple lists every address under /pick-em/ as one of
 * Underdog's (Dec 22, 2026). It has none that fills picks in, as PrizePicks does, and Sleeper's only open its chats.
 */
export const openLink = (app: AppId, league: string): string | null =>
  app === "underdog" ? `https://app.underdogfantasy.com/pick-em/higher-lower/all/${UNDERDOG_PAGES.has(league) ? league : "home"}` : null;

/** What 2 normal picks pay at Underdog. */
const UNDERDOG_PAIR = 3.5;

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
  team?: string;
  opponent?: string;
  /** For telling games apart where the teams have no code. */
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
  team: string | null;
  opponent: string | null;
  game?: GameHint;
  stat: string;
  line: number;
  side: Side;
  startsAt: string;
  /** How often it hits. */
  chance: number;
  /** What it brings to a 2-pick: the entry pays its two picks' shares multiplied together. */
  share: number;
  /** Underdog's multiplier, when it isn't a normal pick. */
  times?: number;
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

const shareOf = (app: AppId, s: AppSide): number | null => (app === "sleeper" ? s.pays : s.times == null ? null : Math.sqrt(UNDERDOG_PAIR) * s.times);

/** A pick there without a multiplier. */
export const NORMAL_UNDERDOG = { share: Math.sqrt(UNDERDOG_PAIR) };

/** What an app adds to a line's two prices together (1,236 of Underdog's lines and 1,182 of Sleeper's, Dec 22, 2026). For a line with one side up. */
const MARGIN: Record<AppId, number> = { underdog: 1.05, sleeper: 1.124 };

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
  const { prices, early } = pricesSince(findPrices(index, l), l.since, l.league);
  const est = extraFair(prices, l.line, { ...opts, spread: spreadFor(l.league, l.stat, opts.spreads) });
  if (!est || est.books.length < booksNeeded(l.league)) return null;
  const pricesAsOf = prices.filter((p) => est.books.includes(p.book)).map((p) => p.fetchedAt).sort()[0]!;
  const own = logit(ownOver(l));
  const lean = logit(countedOver(invLogit(logit(est.over) - own), est.se));
  const share = kept({ league: l.league, startsAt: l.startsAt, at: pricesAsOf, books: est.books.length }, opts.fades);
  return { over: invLogit(own + share * (early ? EARLY_KEEPS : 1) * lean), books: est.books.length, pricesAsOf };
}

/** How often a pick has to hit for two like it to make money, the desk's own error allowed for (see marginFor in lib/plain). */
export const appNeeds = (p: Pick<AppPick, "share">, minEv: number): number => Math.sqrt(1 + marginFor(2, minEv)) / p.share;

/** What a pick returns on its half of a 2-pick: over 1 makes money. */
const worth = (p: Pick<AppPick, "chance" | "share">) => p.chance * p.share;
/** A pick this near can still go next to a strong one. */
const NEAR = 0.97;
/** Kept of each app's. */
const MOST = 40;

/** Joins what several goes at judgeApps came to. */
export function joinApps(all: AppsSeen[]): AppsSeen {
  const picks = all.flatMap((a) => a.picks).sort((a, b) => worth(b) - worth(a));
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
      const share = offer && shareOf(l.app, offer);
      if (!share) continue;
      const chance = side === "over" ? got.over : 1 - got.over;
      if (chance * share < NEAR) continue;
      picks.push({
        app: l.app,
        key: [l.app, l.league, normName(l.player), l.stat, l.line, side].join("|"),
        league: l.league,
        player: l.player,
        team: l.team ?? null,
        opponent: l.opponent ?? null,
        ...(l.game ? { game: l.game } : {}),
        stat: l.stat,
        line: l.line,
        side,
        startsAt: l.startsAt,
        chance,
        share,
        ...(offer.times != null && offer.times !== 1 ? { times: offer.times } : {}),
        books: got.books,
        seenAt: l.seenAt,
        pricesAsOf: got.pricesAsOf,
      });
    }
  }
  return joinApps([{ picks, read: [...read].map(([app, r]) => ({ app, ...r })) }]);
}

/** A 2-pick at one app. */
export interface AppEntry {
  app: AppId;
  picks: [AppPick, AppPick];
  /** What it pays when both hit, times the money put in. */
  pays: number;
  /** How often both hit. */
  both: number;
}

const gameOf = (p: AppPick) => gameKey(p.team, p.opponent, p.startsAt, p.player, p.game);

/**
 * The best 2-pick among one app's picks, from two games so neither leans on the other. Null when it wouldn't make
 * money. Never more than two: at Underdog a third pick adds nothing (6.5 times for three), and it loses more often.
 */
export function appEntry(picks: AppPick[], minEv: number): AppEntry | null {
  // The best pick is in the best pair: whatever another is paired with is in another game than one of the two.
  const [first, ...rest] = picks.toSorted((a, b) => worth(b) - worth(a));
  const second = first && rest.find((p) => gameOf(p) !== gameOf(first) && normName(p.player) !== normName(first.player));
  if (!second || worth(first) * worth(second) < 1 + marginFor(2, minEv)) return null;
  return { app: first.app, picks: [first, second], pays: first.share * second.share, both: first.chance * second.chance };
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

const names = (apps: { app: AppId }[], word: "or" | "and") => apps.map((a) => APPS[a.app].name).join(` ${word} `);

/** "Underdog has two good picks right now", or that none has. */
export function appsTitle(apps: AppNow[]): string {
  const count = (a: AppNow) => (a.entry ? 2 : 0) + a.good.length;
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

/** What a 2-pick comes to, and when to leave it. */
export function entryWords({ both, pays }: AppEntry, minEv: number): [string, string] {
  return [
    `${allHit(2)} ${often(both)}${both < 0.5 ? ", so it loses more often than it wins" : ""}. At about ${times(pays)}, every $10 gets back about ${backOnTen(both * pays)} on average.`,
    `Skip it if the app shows another number or pays less than ${atLeast(worthAt(both, marginFor(2, minEv)))}.`,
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
