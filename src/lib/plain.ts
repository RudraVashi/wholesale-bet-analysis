import { mayNotPlay, sitSentence, surelyOut } from "@/lib/availability";
import { bestEntries, fillLegs, type BuildReport, type BuiltEntry } from "@/lib/entry-builder";
import { FIRST_QUARTER_BOARD, isFirstQuarter } from "@/lib/first-quarter";
import { atTime, dayKey, money, monthDay, startTime, timeOfDay } from "@/lib/format";
import type { GameMarket, LegPick } from "@/lib/gamelines";
import type { LedgerSummary } from "@/lib/ledger";
import {
  countedOf,
  inWindow,
  missReason,
  normName,
  sideToShow,
  usableCandidates,
  type MissReason,
  type PickCandidate,
  teamsIn,
  type ScoredPick,
  type TrackRecord,
} from "@/lib/pick";
import { lookedSince, type PregameRecord, type PregameStatus } from "@/lib/pregame";
import { justSeen } from "@/lib/pricing/fresh";
import { findEntry, type EntryEval } from "@/lib/pricing/pickem";
import { recordAt, type Recent } from "@/lib/recent";
import { statKey } from "@/lib/research";
import type { PayoutEntry, PayoutTable, Side } from "@/lib/types";

/**
 * The desk in plain words, for someone who doesn't speak betting: which picks are worth
 * playing, which aren't, and why. The numbers are the ones the Analysis pages use (the
 * counted chance, the payout table, the injury report); only the words change. Most nights
 * the honest answer is "nothing", and it says so instead of pushing the next best thing.
 * Pure and client-safe.
 */

// ---------------------------------------------------------------------------
// Picks in words

const STAT_WORDS: Record<string, string> = {
  "1qpoints": "first-quarter points",
  "3ptmade": "3-pointers made",
  "3ptattempted": "3-pointers attempted",
  fgmade: "field goals made",
  fgattempted: "field goals attempted",
  fgmissed: "field goals missed",
  twopointersmade: "2-pointers made",
  twopointersattempted: "2-pointers attempted",
  passyards: "passing yards",
  passyds: "passing yards",
  rushyards: "rushing yards",
  rushyds: "rushing yards",
  recyards: "receiving yards",
  recyds: "receiving yards",
  rushrecyds: "rushing + receiving yards",
  rushrecyards: "rushing + receiving yards",
  passrushyds: "passing + rushing yards",
  passrushyards: "passing + rushing yards",
  passtds: "passing touchdowns",
  rushtds: "rushing touchdowns",
  rectds: "receiving touchdowns",
  rushrectds: "rushing + receiving touchdowns",
  int: "interceptions",
  ints: "interceptions",
  tacklesast: "tackles + assists",
  plusminus: "plus/minus",
};
const WORDS: Record<string, string> = {
  pts: "points",
  rebs: "rebounds",
  asts: "assists",
  ast: "assists",
  blks: "blocks",
  stls: "steals",
  yds: "yards",
  tds: "touchdowns",
  td: "touchdown",
};

/** PrizePicks' stat name with its short forms spelled out: "Pts+Rebs" is "points + rebounds". */
export function plainStat(stat: string): string {
  const known = STAT_WORDS[statKey(stat)];
  if (known) return known;
  return stat
    .split("+")
    .map((part) =>
      part
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .map((w) => WORDS[w] ?? w)
        .join(" "),
    )
    .join(" + ");
}

const SPORTS: Record<string, string> = {
  CFB: "College football",
  CBB: "College basketball",
  NCAAF: "College football",
  NCAAB: "College basketball",
  PGA: "Golf",
  UFC: "MMA",
};

/** A league code as people say it: "SOCCER" is "Soccer", "CFB" is "College football", "NBA" stays. */
export const sportName = (league: string) => SPORTS[league] ?? (/^[A-Z]{5,}$/.test(league) ? league.charAt(0) + league.slice(1).toLowerCase() : league);

export interface PickLike {
  side: Side;
  line: number;
  stat: string;
}

/** "Less" or "More": the button to press in the PrizePicks app. */
export const pressWord = (side: Side) => (side === "over" ? "More" : "Less");

/** "Less than 11.5 points". */
export const plainPick = (p: PickLike) => `${pressWord(p.side)} than ${p.line} ${plainStat(p.stat)}`;

type Placed = Pick<PickCandidate, "team" | "opponent" | "game" | "league" | "startsAt" | "stat">;

/** First-quarter points aren't with the player's other lines in the app. */
const underWords = ({ stat }: Pick<Placed, "stat">): string => (isFirstQuarter(stat) ? `, under ${FIRST_QUARTER_BOARD}` : "");

/** Where to find a player in the app: "OKC, 7:00 PM". */
export const whereWords = (p: Placed, now: number) => `${p.team ?? teamsIn(p)?.join(" vs ") ?? sportName(p.league)}, ${atTime(p.startsAt, now)}${underWords(p)}`;

/** Whose game it is and when: "PHX vs DET, Wed 6:00 PM". */
export const gameWords = (p: Placed) => `${teamsIn(p)?.join(" vs ") ?? sportName(p.league)}, ${startTime(p.startsAt)}${underWords(p)}`;

/** Stats that don't only come in whole numbers, or can go below zero. */
const UNEVEN = /fantasy|plusminus|timeonice|minutes/;

/** What makes the pick win: "11 or fewer points", "3 or more shots on goal". Null when it can't be said in whole numbers. */
export function winsWith(p: PickLike): string | null {
  if (UNEVEN.test(statKey(p.stat))) return null;
  const words = plainStat(p.stat);
  if (p.side === "over") return `${Number.isInteger(p.line) ? p.line + 1 : Math.ceil(p.line)} or more ${words}`;
  const most = Number.isInteger(p.line) ? p.line - 1 : Math.floor(p.line);
  if (most < 0) return null;
  return most === 0 ? `no ${words}` : `${most} or fewer ${words}`;
}

/** A whole number can be hit exactly, which neither wins nor loses. */
export const tieWords = (p: PickLike): string | null =>
  Number.isInteger(p.line) && !UNEVEN.test(statKey(p.stat)) ? `Exactly ${p.line} is a tie: PrizePicks takes the pick out and pays the entry as a smaller one.` : null;

/** Why a line is shown on its less likely side. */
export const oneWayWords = (c: PickCandidate): string | null =>
  c.oneWay && countedOf(c) < 0.5 ? `${pressWord(c.side === "over" ? "under" : "over")} is likelier, but the desk only sees ${pressWord(c.side)} offered on this one.` : null;

// ---------------------------------------------------------------------------
// Is a pick good enough?

export interface Bars {
  /** How often each pick on a 2-pick Power has to hit to break even. */
  need: number;
  /** From here a pick is good enough with just one other: `need` plus the margin set in Settings. */
  play: number;
  /**
   * From here three alike are worth playing as a 3-pick Power. It pays 6x against a 2-pick's 3x, so it
   * asks less of each pick (56 in 100, not 59), and it's the bar the pages quote.
   */
  trio: number;
}

/**
 * How far off a good pick usually turns out: by the start the desk's first ones were worth a point less than
 * it had said, and so were NBA lines like them all season (see BOOKS_NEEDED in lib/pick). An edge smaller
 * than the error in it isn't one, so an entry has to make money even if every pick is that much worse.
 */
export const PICK_ERROR = 0.01;
/**
 * What an entry has to return over the money put in: that error in each of its picks, or the margin in Settings when
 * it's more. From how many there are, for picks that hit about as often as each other, or from how often each hits.
 */
export const marginFor = (picks: number | number[], minEv: number): number =>
  Math.max(0, minEv, typeof picks === "number" ? (picks * PICK_ERROR) / 0.56 : picks.reduce((m, p) => m + PICK_ERROR / p, 0));

const PAIR = "power-2";
const TRIO = "power-3";

export function barsFrom(payouts: PayoutTable, minEdge: number, minEv: number): Bars {
  const need = findEntry(payouts, PAIR)?.breakEven ?? 0.57735;
  const three = findEntry(payouts, TRIO);
  const trio = three && topPayout(three) > 0 ? Math.cbrt((1 + marginFor(3, minEv)) / topPayout(three)) : need;
  return { need, play: need + Math.max(PICK_ERROR, minEdge), trio: Math.min(need, trio) };
}

/** A chance as "times in 100", never rounded across the number it's compared with. */
export function inHundred(p: number, need?: number): number {
  const n = Math.round(p * 100);
  if (need == null) return n;
  const bar = needInHundred(need);
  return p >= need ? Math.max(n, bar) : Math.min(n, bar - 1);
}

/** How many times in 100 a pick has to hit, rounded up: 57.7% is 58. */
export const needInHundred = (need: number) => Math.ceil(need * 100 - 1e-9);

export type Verdict = "play" | "check" | "trio" | "number" | "skip" | "sit" | "unsure" | "started";

/** Best first, for sorting. */
const ORDER: Verdict[] = ["play", "check", "trio", "number", "skip", "sit", "unsure", "started"];

export const VERDICT_WORD: Record<Verdict, string> = {
  play: "Worth playing",
  check: "Check the payout",
  trio: "Good in a 3-pick",
  number: "Check the number",
  skip: "Skip",
  sit: "May not play",
  unsure: "Can't tell",
  started: "Started",
};

/** The same for the key at the top of the list. */
export const VERDICT_MEANS: Record<Exclude<Verdict, "started">, string> = {
  play: "Hits often enough to make money at what PrizePicks normally pays.",
  check: "Hits often enough, but PrizePicks may pay less on it. Worth it only if the app's payout is high enough.",
  trio: "Good enough in a 3-pick with two others like it, which pays 6 times your money, but not in a 2-pick, which pays 3. PrizePicks may pay less, so check the payout.",
  number: "Would be good, but PrizePicks may have changed its number since the desk last saw it: half the good ones are gone within 10 minutes. If the app still shows the same one, it's a good pick.",
  skip: "Doesn't hit often enough. Over time it loses money.",
  sit: "The player is hurt or in doubt, so leave it alone.",
  unsure: "Not enough fresh prices to judge it, so don't guess.",
};

export interface Judged<T extends PickCandidate = PickCandidate> {
  c: T;
  verdict: Verdict;
  /** Why it can't be judged, when it can't. */
  reason: MissReason | null;
}

export function judge<T extends PickCandidate>(c: T, bars: Bars, now: number): Judged<T> {
  if (Date.parse(c.startsAt ?? "") <= now) return { c, verdict: "started", reason: null };
  if (mayNotPlay(c)) return { c, verdict: "sit", reason: "may_not_play" };
  const p = countedOf(c);
  const reason = missReason(c, { now, threshold: 0 });
  if (reason) return { c, verdict: reason === "old_line" && p >= bars.trio ? "number" : "unsure", reason };
  // PrizePicks takes good numbers down within minutes, so one that wasn't seen just now has to be looked up first.
  if (p >= bars.trio && !seenLately(c, now)) return { c, verdict: "number", reason: "old_line" };
  if (p >= bars.play) return { c, verdict: c.adjusted === false ? "play" : "check", reason: null };
  return { c, verdict: p >= bars.trio ? "trio" : "skip", reason: null };
}

/** Why a pick got its verdict, in a sentence or two. */
export function whyVerdict({ c, verdict, reason }: Judged, bars: Bars): string {
  const p = countedOf(c);
  const pair = needInHundred(bars.need);
  const trio = needInHundred(bars.trio);
  switch (verdict) {
    case "play":
      return `The sportsbooks' prices say this hits about ${inHundred(p, bars.need)} times in 100. It needs ${pair} in a 2-pick, and PrizePicks pays its normal rate on it.`;
    case "check":
      return `The sportsbooks' prices say this hits about ${inHundred(p, bars.need)} times in 100, and it needs ${pair} in a 2-pick. ${
        c.adjusted ? "But PrizePicks may pay less than normal on this one" : "But the desk can't see what PrizePicks pays on this one"
      }, so check the payout in the app before you play it.`;
    case "trio":
      return `This hits about ${inHundred(p, bars.trio)} times in 100. That's good enough in a 3-pick if the other two are as good, but ${
        p >= bars.need ? "in a 2-pick it only breaks even" : `not in a 2-pick, where it needs ${pair}`
      }.${c.adjusted === false ? "" : " PrizePicks may pay less than normal on it, so check the payout in the app."}`;
    case "number":
      return `${numberWords(c)} Look in the app: if it still says ${c.line}, this hits about ${inHundred(p, bars.trio)} times in 100, and it needs ${trio} in a 3-pick${
        p >= bars.play ? ` or ${pair} in a 2-pick` : ""
      }. If it's another number, leave it.`;
    case "skip":
      return `This hits about ${inHundred(p, bars.trio)} times in 100${Math.abs(p - 0.5) < 0.03 ? ", a coin flip" : ""}. Even in a 3-pick it needs ${trio}, so over time it loses money.${
        c.adjusted ? " PrizePicks may also pay less than normal on it." : ""
      }`;
    case "sit":
      return `${sitSentence(c)} ${
        surelyOut(c, c.startsAt)
          ? "If a player doesn't play, PrizePicks takes the pick out and the entry pays less."
          : "If they're cleared to play, the desk will judge this pick again."
      }`;
    case "started":
      return "The game has started, so it can't be played now.";
    case "unsure":
      if (reason === "moved_since") return newNumberWords(c);
      if (reason === "one_book" && isFirstQuarter(c.stat)) return FIRST_QUARTER_WAITS;
      return reason ? UNSURE[reason] : "There isn't enough to judge it on.";
  }
}

/** When it was said: "at 4:41 PM", with the day too when that isn't the same as `day`'s. */
export const saidAt = (at: string, day: string | null) => (dayKey(at) === dayKey(day) ? `at ${timeOfDay(at)}` : `on ${monthDay(at)} at ${timeOfDay(at)}`);

/**
 * What became of a pick since the desk first showed it, so its side never turns, and its chance never sinks,
 * without a word. `short` goes next to the pick. Null when there's nothing to say.
 */
export function sinceShown(c: PickCandidate): { short: string; why: string } | null {
  const { shown, mine } = c;
  if (!shown) return null;
  const under = countedOf(c) < 0.5;
  // On one of yours, only what was said of your side matters.
  const was = mine || (shown.side === c.side && under) ? under && [shown, shown.before].find((s) => s?.side === c.side) : shown.side === c.side ? shown.before : shown;
  if (!was) return null;
  const [when, moved, chance] = [saidAt(was.at, c.startsAt), was.line !== c.line, `${inHundred(was.p)} in 100`];
  if (was.side === c.side) {
    return {
      short: `Was ${chance} ${when}${moved ? `, with the number at ${was.line}` : ""}`,
      why: `It was ${chance} ${when}${moved ? `, when PrizePicks' number was ${was.line}` : ", and the sportsbooks' prices have turned against it since"}. If you've played it, leave it: taking ${pressWord(
        c.side === "over" ? "under" : "over",
      )} as well would only cancel it out.`,
    };
  }
  const had = `${pressWord(was.side)}${moved ? ` than ${was.line}` : ""}`;
  return {
    short: `Was ${had} ${when}`,
    why: `The desk had ${had} on this ${when}, at ${chance}. ${moved ? "PrizePicks has changed its number since" : "The sportsbooks' prices have turned since"}. If you played that, don't add this one: the two mostly cancel out.`,
  };
}

/**
 * Said next to a pick that goes against another of the player's: one you're on, or one that was near the top of the page
 * earlier, which you may have played. Less rebounds after More rebounds + assists, on Dec 23, 2026.
 */
export function relatedWords({ related, side, startsAt }: Pick<PickCandidate, "related" | "side" | "startsAt">): { short: string; why: string } | null {
  const other: Side = side === "over" ? "under" : "over";
  const r = related?.[other];
  if (!r) return null;
  const pick = plainPick({ side: other, line: r.line, stat: r.stat });
  if (r.mine) {
    const short = `You have ${pick} ${r.mine.played ? "in an entry" : "on your slip"}`;
    return { short, why: `${short}. Don't add this one: the two mostly cancel out.` };
  }
  const when = saidAt(r.said!.at, startsAt);
  return { short: `Had ${pick} ${when}`, why: `The desk had ${pick} ${when}, at ${inHundred(r.said!.p)} in 100. If you played that, don't add this one: the two mostly cancel out.` };
}

/** Said next to a pick you're already on. */
export function mineWords({ mine, side, line }: Pick<PickCandidate, "mine" | "side" | "line">): string | null {
  if (mine?.side !== side) return null;
  return `${mine.played ? "You played this" : "On your slip"}${mine.line === line ? "" : ` at ${mine.line}`}`;
}

/** Said next to a lowered number when you have the other side of the usual one. Only there: every other pick is kept on your side. */
export function otherSideWords({ mine, side }: Pick<PickCandidate, "mine" | "side">): string | null {
  return mine && mine.side !== side ? `You have ${pressWord(mine.side)} than ${mine.line} ${mine.played ? "in an entry" : "on your slip"}` : null;
}

/** What each pick of an entry has to hit when they're all alike. */
export const barIn = (e: PayoutEntry, bars: Bars) => (e.picks === 2 ? bars.need : e.entryType === "power" && e.picks === 3 ? bars.trio : e.breakEven);

/**
 * A pick inside an entry that's worth playing, when its own verdict would say to leave it: the chances
 * multiply, so a strong pick makes up for one a little short. Null when the pick's own words will do.
 */
export function inEntryWords({ c, verdict }: Judged, e: PayoutEntry, bars: Bars, where = "in today's entry"): { word: string; why: string } | null {
  if (!isGood(verdict) && verdict !== "skip") return null;
  const p = countedOf(c);
  const bar = barIn(e, bars);
  const pair = e.picks === 2;
  const others = pair ? `the other pick ${where} makes` : `the others ${where} make`;
  const say = (word: string, why: string) => ({
    word,
    why: `This hits about ${inHundred(p, bar)} times in 100. ${why}${c.adjusted === false ? "" : " PrizePicks may pay less than normal on it, so check the payout in the app."}`,
  });
  const leans = `Only with the other${pair ? "" : "s"}`;
  if (p < bar) {
    return say(leans, `By itself that's short of the ${needInHundred(bar)} it needs in a ${e.picks}-pick, but ${others} up for it. Don't play it without ${pair ? "that one" : "them"}.`);
  }
  if (pair && verdict === "trio") return say(leans, `By itself that only breaks even in a 2-pick, but ${others} the two worth playing.`);
  return isGood(verdict) ? null : say(`Good in a ${e.picks}-pick`, `That's enough in a ${e.picks}-pick, which pays more for its risk, but not in a smaller entry.`);
}

/** Said with an entry of `n` picks that leans on its stronger ones: `short` of them don't hit often enough by themselves. Null when each does. */
export function togetherWords(n: number, short: number): string | null {
  if (short === 0) return null;
  const some = short === 1 ? "One of these is a little short by itself" : `${short === 2 ? "Two" : "Some"} of these are a little short by themselves`;
  return `${some}, and the stronger ${n - short === 1 ? "one makes" : "ones make"} up for it. So play ${n === 2 ? "both or neither" : `all ${COUNT[n] ?? n} or none`}.`;
}

/** Whose prices a pick's chance comes from, and from when. */
export function pricedBy(c: PickCandidate): string {
  const at = c.pricesAsOf ? `, ${timeOfDay(c.pricesAsOf)}` : "";
  if (c.basis === "sheet") return `Only the free cheat sheet${at}. It runs high, so the desk counts this a little lower.`;
  return `${c.books.length} sportsbook${c.books.length === 1 ? "" : "s"}${at}`;
}

/** How a pick would have done in the player's last games. Null when box scores can't say, or haven't been read. */
export function lately(c: Pick<PickCandidate, "recent" | "line" | "side">): (ReturnType<typeof recordAt> & { won: number; lost: number }) | null {
  if (!c.recent?.values.length) return null;
  const r = recordAt(c.recent.values, c.line);
  return c.side === "over" ? { ...r, won: r.over, lost: r.under } : { ...r, won: r.under, lost: r.over };
}

/**
 * What the player did, whichever side is picked: "Went over 19.5 in 9 of the last 10 games". Only the
 * pick's own record would read backwards on a Less: "1 of 10" is nine big nights, not one.
 */
export function didWords(c: Pick<PickCandidate, "recent" | "line" | "side">): string | null {
  const r = lately(c);
  if (!r) return null;
  const last = r.games === 1 ? "the last game" : `the last ${r.games} games`;
  const of = (n: number) => (r.games === 1 ? last : n === r.games ? `all of ${last}` : `${n} of ${last}`);
  if (r.over === 0 && r.under === 0) return `Landed on exactly ${c.line} in ${of(r.ties)}`;
  const [way, most, other, least] = r.over >= r.under ? ["over", r.over, "under", r.under] : ["under", r.under, "over", r.over];
  return `Went ${way} ${c.line} in ${of(most)}${r.ties ? `, ${other} in ${least} and landed on it in ${r.ties}` : ""}`;
}

/** A break the last games straddle: the likeliest reason the sportsbooks don't go by them. */
function gapWords({ gap, latest }: Recent): string | null {
  if (!gap) return null;
  if (gap.since === 0) return `Hasn't played in ${gap.days} days, since ${monthDay(latest)}.`;
  const time = gap.minutes != null && gap.before != null ? `, playing ${Math.round(gap.minutes)} minutes a game (${Math.round(gap.before)} before)` : "";
  return `Only ${gap.since} game${gap.since === 1 ? "" : "s"} back after ${gap.days} days off${time}.`;
}

/** A record this far from the pick's chance, over this many games, needs explaining. */
const APART = { games: 5, by: 0.25 };

/** How the player has done lately, what that means for the pick, and why the price wins when the two disagree. */
export function recentWords(c: PickCandidate): string | null {
  const r = lately(c);
  const did = didWords(c);
  if (!r || !did) return null;
  const means = r.lost > r.won ? `, so ${pressWord(c.side)} would have won ${r.won === 0 ? (r.games === 1 ? "nothing" : "none") : `only ${r.won}`}` : "";
  const decided = r.won + r.lost;
  const apart = decided >= APART.games && Math.abs(r.won / decided - countedOf(c)) >= APART.by;
  return [`${did}${means}.`, gapWords(c.recent!), apart ? "The sportsbooks know all that, and count injuries, playing time and the opponent too, so go by the price." : null]
    .filter(Boolean)
    .join(" ");
}

const UNSURE: Record<Exclude<MissReason, "moved_since">, string> = {
  one_book: "Too few sportsbooks have a price on it to trust what they say. Picks only one to three of them price have missed far more than they should.",
  no_books: "No sportsbook has a price on it.",
  stale_prices: "Its prices are too old to trust this close to the game.",
  price_time_unknown: "There's no telling how old its prices are.",
  old_line: "The sportsbooks have moved their number since the desk last saw PrizePicks', so it may have changed too.",
  may_not_play: "The player may not play.",
  below_threshold: "It doesn't hit often enough.",
};

/** On the 125 games kept for the test BetRivers had its prices up 7 to 11 hours ahead, and FanDuel the night before. */
const FIRST_QUARTER_WAITS = "It takes FanDuel's price and BetRivers' to judge first-quarter points, and only one of them has it now. BetRivers usually puts its up 7 to 11 hours before the game.";

/** Why a pick that looks good has to wait: its number is newer than the prices. */
const newNumberWords = (c: PickCandidate): string =>
  `PrizePicks' number is newer than the sportsbooks' prices: it was new${c.since ? ` at ${timeOfDay(c.since)}` : ""}, after the desk read them. When PrizePicks changes a number the sportsbooks have mostly moved theirs too, so a pick that looks good next to their old prices usually isn't. Leave it until the desk has new ones.`;

/** Why PrizePicks' number on a pick can't be counted on. */
function numberWords(c: PickCandidate): string {
  const seen = `the desk last saw PrizePicks' number${c.lineAsOf ? ` at ${timeOfDay(c.lineAsOf)}` : ""}`;
  // Good back then too: it's only been a while.
  return c.was != null && c.was >= countedOf(c) - 0.015
    ? `${seen.charAt(0).toUpperCase()}${seen.slice(1)}, so it may have changed since.`
    : `The sportsbooks' prices moved after ${seen}, so PrizePicks has probably changed it too.`;
}

// ---------------------------------------------------------------------------
// The night's picks

/** Every line starting in the window, judged on the side to show: the likelier one, or the one the desk keeps to (see sideToShow). */
export function judgeAll<T extends PickCandidate>(candidates: T[], bars: Bars, now: number): Judged<T>[] {
  const best = new Map<string, T>();
  for (const c of candidates) {
    if (!inWindow(c, { now })) continue;
    // The cheat sheet lists one side, and the sportsbooks may like the other.
    const better = sideToShow(c);
    const prev = best.get(c.propKey);
    if (!prev || countedOf(better) > countedOf(prev)) best.set(c.propKey, better);
  }
  return [...best.values()].map((c) => judge(c, bars, now)).sort(byVerdict);
}

export const byVerdict = (a: Judged, b: Judged) => ORDER.indexOf(a.verdict) - ORDER.indexOf(b.verdict) || countedOf(b.c) - countedOf(a.c);

export interface PlainGame<T extends PickCandidate = PickCandidate> {
  key: string;
  league: string;
  /** "DET vs PHX", or whoever is in it where there are no teams. */
  title: string;
  startsAt: string | null;
  picks: Judged<T>[];
}

/** Judged picks by game: soonest game first, best pick first in each. */
export function byGame<T extends PickCandidate>(judged: Judged<T>[]): PlainGame<T>[] {
  const games = new Map<string, PlainGame<T>>();
  for (const j of judged) {
    const { gameKey: key, league, startsAt } = j.c;
    const g = games.get(key) ?? { key, league, title: teamsIn(j.c)?.map((t) => t.toUpperCase()).sort().join(" vs ") ?? "", startsAt, picks: [] };
    g.picks.push(j);
    games.set(key, g);
  }
  for (const g of games.values()) {
    if (g.title) continue;
    const players = [...new Set(g.picks.map((j) => j.c.player))].sort((a, b) => a.localeCompare(b));
    g.title = players.length > 1 ? `${players[0]}'s game` : players[0]!;
  }
  const at = (g: PlainGame<T>) => Date.parse(g.startsAt ?? "") || Infinity;
  return [...games.values()].map((g) => ({ ...g, picks: g.picks.sort(byVerdict) })).sort((a, b) => at(a) - at(b) || a.title.localeCompare(b.title));
}

export function tally(judged: Judged[]): Record<Verdict, number> {
  const t: Record<Verdict, number> = { play: 0, check: 0, trio: 0, number: 0, skip: 0, sit: 0, unsure: 0, started: 0 };
  for (const j of judged) t[j.verdict] += 1;
  return t;
}

/** Good enough for some entry: what the pages show first and in color. */
export const isGood = (v: Verdict) => v === "play" || v === "check" || v === "trio";

/** Hit at least this share of its recent games, over at least this many. */
const HOT = { share: 0.7, games: 5 };

/**
 * Picks that look good on recent results alone, and aren't: the ones people get talked into. Most
 * tempting first, one per player. `playing`: the picks in tonight's entry, which are worth playing with it.
 */
export function tempting<T extends PickCandidate>(judged: Judged<T>[], playing?: Pick<ReadonlyMap<string, unknown>, "has">): Judged<T>[] {
  const decided = (c: PickCandidate) => {
    const r = lately(c);
    return r ? r.won + r.lost : 0;
  };
  const rate = (c: PickCandidate) => (lately(c)?.won ?? 0) / Math.max(1, decided(c));
  const hot = judged
    .filter(({ c, verdict }) => verdict === "skip" && !playing?.has(c.key) && decided(c) >= HOT.games && rate(c) >= HOT.share)
    .sort((a, b) => rate(b.c) - rate(a.c) || decided(b.c) - decided(a.c));
  const first = new Map<string, Judged<T>>();
  for (const j of hot) if (!first.has(j.c.player)) first.set(j.c.player, j);
  return [...first.values()];
}

// ---------------------------------------------------------------------------
// Tonight's answer

export type CallKind =
  /** An entry from picks at the normal payout makes money. */
  | "play"
  /** An entry would, if the app pays enough: PrizePicks may pay less on at least one of its picks. */
  | "check"
  /** An entry would, but the desk reads PrizePicks' numbers again before showing it. */
  | "hold"
  /** Some picks are good enough, but there aren't enough of them for an entry. */
  | "short"
  /** Picks were judged, and none is good enough. */
  | "nothing"
  /** There are lines, but none can be judged yet. */
  | "wait"
  /** No lines in the window. */
  | "empty";

export interface Call {
  kind: CallKind;
  /** What to play ("play" and "check"). */
  entry: BuiltEntry<ScoredPick> | null;
  /** "check": the smallest payout for every pick hitting that makes it worth playing, and the normal one. */
  needs: number | null;
  normal: number | null;
  /** When PrizePicks' numbers in the entry were last seen: the oldest of them. `old`: over 15 minutes ago. */
  numbersAt: string | null;
  old: boolean;
  /** The entry leans on a number that isn't settled. */
  recheck: boolean;
  /** "hold": how many picks it would be. */
  held: number;
  /** Picks that could be judged, each line once. */
  judged: number;
  /** How many games have a pick good enough for a 3-pick, and how many players do. */
  good: number;
  goodPlayers: number;
  /** The likeliest first, one pick per player. */
  closest: ScoredPick[];
}

export interface CallOptions {
  now: number;
  payouts: PayoutTable;
  minEdge: number;
  /** The least an entry has to return over the money put in: 0.02 is $10.20 back on $10. It has to clear its picks' own error too (see marginFor). */
  minEv: number;
  /** Whether a pick's number can go in an entry as it is. An entry from such picks comes before any other. Usually: seen in the last 15 minutes. */
  settled?: (c: PickCandidate) => boolean;
}

/** What each pick pays at the top of an entry. */
export const topPayout = (e: PayoutEntry) => e.payouts.find((p) => p.hits === e.picks)?.multiplier ?? 0;

/**
 * How much better another size has to be than a 3-pick, and a bigger one than a smaller one. Each of three has to hit
 * 55 in 100, against 58 in a pair and 56 in a 4-pick, and all three still hit about one time in five. Every pick past
 * that can miss too, and may pay less than normal. On 424 past NBA games this lean changed none of the 21 entries:
 * 18 were three picks already.
 */
const OTHER_SIZE = 1.25;

/** An entry's size and how fast it grows a budget: what it makes times how much of a budget it's safe to put on it. */
export interface Sized {
  picks: number;
  flex?: boolean;
  score: number;
}

/**
 * Which of the entries worth playing to play: a 3-pick that has to hit whole, unless another size does a good deal
 * better. By what they make alone it would be the longest shot on the page, since a 6-pick's 37.5x multiplies every
 * small edge.
 */
export function bestSize<T>(entries: T[], sizeOf: (e: T) => Sized): T | null {
  const list = entries.map((e) => ({ e, ...sizeOf(e) })).sort((a, b) => a.picks - b.picks || b.score - a.score);
  const three = list.find((x) => x.picks === 3 && !x.flex);
  let other: (typeof list)[number] | undefined;
  for (const x of list) if (x !== three && (!other || x.score > OTHER_SIZE * other.score)) other = x;
  return (three && !(other && other.score > OTHER_SIZE * three.score) ? three : other)?.e ?? null;
}

/** Whether an entry returns enough to play. */
export const paysOff = (picks: number | number[], ev: number, minEv: number): boolean => ev >= marginFor(picks, minEv) - 1e-9;

const bestOf = (entries: BuiltEntry<ScoredPick>[], minEv: number): BuiltEntry<ScoredPick> | null =>
  bestSize(
    entries.filter(({ entry, result }) => result != null && paysOff(entry.picks, result.ev, minEv)),
    ({ entry, result }) => ({ picks: entry.picks, flex: entry.entryType === "flex", score: result!.ev * result!.kelly }),
  );

/**
 * What to do tonight: the best entry of 2 to 6 picks, or none. Picks come from different games, so
 * their chances multiply. Any entry counts when every pick pays the normal rate. Picks that may pay
 * less go into Power Plays only: one payout to read off the app, and one number to hold it against.
 */
export function tonightCall(candidates: PickCandidate[], { now, payouts, minEdge, minEv, settled = (c) => seenLately(c, now) }: CallOptions): Call {
  const pair = findEntry(payouts, PAIR);
  const bars = barsFrom(payouts, minEdge, minEv);
  const usable = usableCandidates(candidates, { now, threshold: bars.need, pairMultiplier: pair ? topPayout(pair) : 3 }).sort((a, b) => countedOf(b) - countedOf(a));
  const opts = { minEdge, oneGamePerLeg: true, strict: true };
  const players = new Map<string, ScoredPick>();
  for (const c of usable) if (!players.has(normName(c.player))) players.set(normName(c.player), c);
  const none = {
    entry: null,
    needs: null,
    normal: null,
    numbersAt: null,
    old: false,
    recheck: false,
    held: 0,
    judged: new Set(usable.map((c) => c.propKey)).size,
    good: fillLegs(usable.filter((c) => countedOf(c) >= bars.trio), opts).length,
    goodPlayers: [...players.values()].filter((c) => countedOf(c) >= bars.trio).length,
    closest: [...players.values()],
  };

  const powers = { ...payouts, entries: payouts.entries.filter((e) => e.entryType === "power") };
  const ready = usable.filter(settled);
  for (const from of ready.length < usable.length ? [ready, usable] : [usable]) {
    const seen = (b: BuiltEntry<ScoredPick>) => {
      const picks = b.legs.map((l) => l.c);
      const at = picks.flatMap((c) => (c.lineAsOf ? [c.lineAsOf] : [])).sort((x, y) => Date.parse(x) - Date.parse(y));
      return { entry: b, numbersAt: at[0] ?? null, old: !picks.every((c) => seenLately(c, now)), recheck: from !== ready && ready.length < usable.length };
    };
    const normal = bestOf(bestEntries(from.filter((c) => c.adjusted === false), payouts, opts), minEv);
    if (normal) return { ...none, kind: "play", ...seen(normal) };
    const any = bestOf(bestEntries(from, powers, opts), minEv);
    if (any) return { ...none, kind: "check", ...seen(any), needs: worthAt(any.result!.pAll, marginFor(any.entry.picks, minEv)), normal: topPayout(any.entry) };
  }
  if (usable.length === 0) return { ...none, kind: candidates.some((c) => inWindow(c, { now })) ? "wait" : "empty" };
  return { ...none, kind: none.good > 0 ? "short" : "nothing" };
}

/** PrizePicks was seen with the pick's number in the last 15 minutes. A source that doesn't say when is given the benefit. */
const seenLately = (c: PickCandidate, now: number) => c.lineAsOf == null || justSeen(c.lineAsOf, now);

/** An entry waits while the check before games can still check its numbers: it's shown once they hold. */
export const holdBack = (call: Call, p: Pick<PregameStatus, "confirms"> | null | undefined): Call =>
  call.entry && call.recheck && p?.confirms ? { ...call, kind: "hold", entry: null, needs: null, normal: null, held: call.entry.legs.length } : call;

const LOOK_AGAIN_MS = 60 * 60_000;

/** When to look again: an hour before the next game, once prices have settled. Null when nothing starts later than that. */
export function lookAgain(candidates: Pick<PickCandidate, "startsAt">[], now: number): { at: string; first: string } | null {
  const starts = candidates.map((c) => Date.parse(c.startsAt ?? "")).filter((t) => t - LOOK_AGAIN_MS > now);
  if (starts.length === 0) return null;
  const first = Math.min(...starts);
  return { at: new Date(first - LOOK_AGAIN_MS).toISOString(), first: new Date(first).toISOString() };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Every answer but something to play, which has its own words (see playTitle in lib/plays). */
export type NoEntry = Exclude<CallKind, "play" | "check">;

/**
 * Why there's nothing to play, as a headline and a sentence. `early`: the desk hasn't looked at tonight's games
 * close to their start yet, so finding nothing isn't the last word. `nextLookAt`: its next check.
 */
export function callWords(
  kind: NoEntry,
  call: Pick<Call, "closest" | "numbersAt" | "held" | "good" | "goodPlayers">,
  bars: Bars,
  { early = false, nextLookAt = null }: { early?: boolean; nextLookAt?: string | null } = {},
): { title: string; why: string } {
  switch (kind) {
    case "hold":
      return {
        title: `Checking ${countWord(call.held)} good ones first`,
        why: `The desk last saw PrizePicks' numbers on them at ${timeOfDay(call.numbersAt)}, so it reads them again before it shows them${
          nextLookAt ? `, around ${timeOfDay(nextLookAt)}` : ""
        }. This page updates by itself.`,
      };
    case "short":
      if (call.good > 1) return { title: "Two good picks, one short", why: "Two alone don't pay enough, and nothing in another game is good enough to make it three. A weak third turns it into a losing entry." };
      if (call.goodPlayers > 1) return { title: "The good ones are all in one game", why: "They mostly win or lose together, so an entry needs good ones from other games too, and there aren't any." };
      return { title: "One good pick, nothing to go with it", why: "An entry takes at least two, and a weak one turns it into a losing entry." };
    case "nothing": {
      const best = call.closest[0];
      return {
        title: early ? "Nothing good yet" : "Nothing worth playing right now",
        why: best ? `The closest hits ${inHundred(countedOf(best), bars.trio)} times in 100, and it needs ${needInHundred(bars.trio)}.` : "No pick comes close.",
      };
    }
    case "wait":
      return { title: "Too early to tell", why: "The sportsbooks don't have enough fresh prices on the next games yet." };
    case "empty":
      return { title: "No games to check", why: "Nothing the desk can see starts in the next day and a half." };
  }
}

// ---------------------------------------------------------------------------
// Entries and money

/** "2.8×": rounded up to a tenth (or a whole number, from 100 up), so a payout that meets it always pays off. */
export const atLeast = (m: number) => times(m >= 100 ? Math.ceil(m - 1e-9) : Math.ceil(m * 10 - 1e-9) / 10);
/** The payout that makes picks worth playing: what their chance calls for, plus the margin set in Settings. */
export const worthAt = (pAll: number, minEv: number) => (1 + Math.max(0, minEv)) / pAll;
/** "3×", "37.5×". */
export const times = (m: number) => `${Number(m.toFixed(2))}×`;

/** The entry as the app names it: "3-pick Power Play". */
export const entryTitle = (e: Pick<PayoutEntry, "entryType" | "picks">) => `${e.picks}-pick ${e.entryType === "power" ? "Power Play" : "Flex Play"}`;

const COUNT = ["none", "one", "two", "three", "four", "five", "six"];
/** "three", and "12" from where words get long. */
export const countWord = (n: number): string => COUNT[n] ?? String(n);

/** What an entry pays, in a sentence: "Pays 10× your money if all 5 hit, 2× if one misses, and gives 40% back if two miss." */
export function payWords(e: PayoutEntry): string {
  const tiers = [...e.payouts].sort((a, b) => b.hits - a.hits).filter((p) => p.multiplier > 0);
  const said = tiers.map(({ hits, multiplier: m }) => {
    const missed = e.picks - hits;
    if (missed === 0) return `pays ${times(m)} your money if ${e.picks === 2 ? "both" : `all ${e.picks}`} hit`;
    const when = `if ${COUNT[missed] ?? missed} ${missed === 1 ? "misses" : "miss"}`;
    return m > 1 ? `${times(m)} ${when}` : m === 1 ? `gives your money back ${when}` : `gives ${Math.round(m * 100)}% back ${when}`;
  });
  if (tiers.length < 2) said.push("nothing if one misses");
  const text = said.length > 1 ? `${said.slice(0, -1).join(", ")}${said.length > 2 ? "," : ""} and ${said[said.length - 1]}` : (said[0] ?? "pays nothing");
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

/** What you'd get back over time for every $10 played. */
export const backOnTen = (expectedReturn: number) => money(10 * expectedReturn);

/** Over the long run, in a sentence. */
export function overTime(expectedReturn: number): string {
  const back = `for every $10 you play, you'd get about ${backOnTen(expectedReturn)} back on average`;
  return expectedReturn >= 1 ? `Over time, ${back}.` : `Over time, ${back}, so it loses money.`;
}

/** "Suggested: $8" when sizing says so; a whole dollar, never rounded up past the size the desk worked out. */
export const wholeDollars = (stake: number) => Math.floor(stake + 1e-9);

/** How much the desk would put on an entry, in a sentence. `riding`: what's on its games already. */
export function stakeWords(stake: number, riding: number, bankroll: number): string {
  const budget = `${money(bankroll, 0)} budget`;
  if (stake >= 1) return `${money(wholeDollars(stake), 0)} or less, going by the ${budget} in Settings${riding > 0 ? ` and the ${money(riding, 0)} you already have on these games` : ""}.`;
  return riding > 0 ? `You already have ${money(riding, 0)} on these games, and that's enough on them.` : `Less than $1 on a ${budget}, so it's hardly worth the trouble.`;
}

// ---------------------------------------------------------------------------
// The slip

export type SlipVerdict =
  /** PrizePicks needs two picks. */
  | "one"
  /** It can't or shouldn't go in as it is. */
  | "fix"
  | "play"
  /** Only the payout in the app can say. */
  | "check"
  | "even"
  | "no"
  /** It's in your results. */
  | "in";

export interface SlipFacts {
  picks: number;
  /** It's in your results. */
  saved: boolean;
  /** Picks that can't go in as they are, and whether that's only because PrizePicks changed their numbers. Null when all can. */
  fix: { picks: number; numbers: boolean } | null;
  /** Every pick is on one team. */
  oneTeam: boolean;
  /** The entry as it would be played, at the payout in `shown` when there is one. */
  entry: EntryEval | null;
  /** How often each pick hits, and what each has to in an entry like this. */
  chances: number[];
  need: number;
  /** What the app shows for every pick hitting, once it's typed in. */
  shown: number | null;
  /** Picks PrizePicks may not pay its normal rate on. */
  odd: number;
  /** Some of those are goblins or demons, which can pay more than normal too. */
  alts: boolean;
  /** Picks whose number PrizePicks has probably changed since the desk last saw it. */
  changed: number;
  /** The least an entry has to return over the money put in. */
  minEv: number;
}

interface SlipAnswer {
  verdict: SlipVerdict;
  title: string;
  why: string;
}

/** "this pair", "these three". */
export const them = (n: number) => (n === 2 ? "this pair" : `these ${countWord(n)}`);

/** Said of an entry once it's in your results. */
export const SAVED = "It's in Results, and scores itself after the games.";

/** Is this slip worth playing? The answer and the reason for it. */
export function slipCall(f: SlipFacts): SlipAnswer {
  const said = answerTo(f);
  if (!f.changed || (said.verdict !== "play" && said.verdict !== "check")) return said;
  // The answer is for the numbers on the slip, so it only counts if the app still has them.
  const changed = `PrizePicks has probably changed ${f.changed === 1 ? "one of these numbers since the desk last saw it" : `${countWord(f.changed)} of these numbers since the desk last saw them`}.`;
  return said.verdict === "check"
    ? { ...said, title: "Check the numbers and the payout first", why: `${changed} If the app shows the same ones, type in what it pays for them as a Power Play.` }
    : { ...said, title: "Check the numbers first", why: `${changed} If the app still shows the same ones, it's worth playing${f.shown == null ? "" : ` at ${times(f.shown)}`}.` };
}

function answerTo(f: SlipFacts): SlipAnswer {
  if (f.saved) return { verdict: "in", title: `You're in on ${them(f.picks)}`, why: SAVED };
  if (f.fix) {
    const one = f.fix.picks === 1;
    return {
      verdict: "fix",
      title: `Fix ${countWord(f.fix.picks)} pick${one ? "" : "s"} first`,
      why: f.fix.numbers
        ? `PrizePicks changed ${one ? "a number" : "numbers"} since you took ${one ? "it" : "them"}. Already played it? Then leave it: you keep the ${one ? "one" : "ones"} you took.`
        : `${one ? "It" : "They"} can't go in like this. What to do about ${one ? "it" : "them"} is under \u201cBefore you play\u201d.`,
    };
  }
  if (f.picks < 2 || !f.entry) return { verdict: "one", title: "Add one more pick", why: "An entry takes at least two." };
  if (f.oneTeam) return { verdict: "fix", title: "PrizePicks won't take this slip", why: "All of these are on one team, and an entry needs players from at least two. Swap one out." };

  const { ev, pAll, entry } = f.entry;
  if (f.shown != null) return payoutCall({ ev, pAll, shown: f.shown, minEv: f.minEv });
  // A goblin or demon can pay more than normal, so the normal payout isn't the most it could be.
  if (f.odd > 0 && (f.alts || ev >= f.minEv)) {
    const all = f.odd === 2 ? "both" : `all ${countWord(f.odd)}`;
    return {
      verdict: "check",
      title: "Check the payout first",
      why: `${f.alts ? "Goblins and demons have their own payouts." : `PrizePicks may pay less than usual on ${f.odd === entry.picks ? all : countWord(f.odd)} of these.`} Put them in the app as a Power Play, and type in what it shows.`,
    };
  }
  const need = needInHundred(f.need);
  const hit = onAverage(f.entry, f.chances, f.need);
  if (ev >= f.minEv) {
    return { verdict: "play", title: "Play this slip", why: hit == null ? "These hit often enough to beat what PrizePicks pays." : `Each pick has to hit ${need} times in 100, and these hit about ${hit}.` };
  }
  if (ev >= 0 && f.odd === 0) return { verdict: "even", title: "About even, so skip it", why: "You'd get back about what you put in, so there's nothing to gain." };
  const usual = f.odd > 0 ? " even at the usual payout" : "";
  return {
    verdict: "no",
    title: "Skip this slip",
    why:
      ev >= 0
        ? "It only breaks even at PrizePicks' usual payout, and it may pay less than that on these."
        : hit == null
          ? `These don't hit often enough for what it pays${usual && `,${usual}`}.`
          : `You need ${need} in 100 on each pick${usual}, and these hit about ${hit}.`,
  };
}

/**
 * How often these picks hit, as one number to set next to what each of them needs. Null when it would say the
 * opposite of what the entry comes to, which a Flex Play of very unlike picks can.
 */
function onAverage({ entry, pAll, ev }: EntryEval, chances: number[], need: number): number | null {
  const p = entry.entryType === "power" ? pAll ** (1 / entry.picks) : chances.reduce((s, c) => s + c, 0) / chances.length;
  return (p >= need) === (ev >= 0) ? inHundred(p, need) : null;
}

/** A payout read off the app, against how often the picks all hit. */
export function payoutCall({ ev, pAll, shown, minEv }: { ev: number; pAll: number; shown: number; minEv: number }): { verdict: "play" | "even" | "no"; title: string; why: string } {
  const needs = `${atLeast(worthAt(pAll, minEv))} or more`;
  if (ev >= minEv) return { verdict: "play", title: `Worth playing at ${times(shown)}`, why: "That's enough for how often it hits." };
  if (ev >= 0) return { verdict: "even", title: `${times(shown)} only breaks even`, why: `You'd get back about what you put in. It's worth it at ${needs}.` };
  return { verdict: "no", title: `Skip it: ${times(shown)} isn't enough`, why: `It needs to pay ${needs} to be worth it.` };
}

/** How often, in words: "about 31 times in 100", or "about once in 350 tries" for a long shot. */
export function often(p: number): string {
  if (p >= 0.015) return `about ${Math.round(p * 100)} times in 100`;
  if (p <= 0) return "never";
  const n = Number((1 / p).toPrecision(2));
  return n > 1e6 ? "less than once in a million tries" : `about once in ${n.toLocaleString("en-US")} tries`;
}

/** "It hits", "Both hit", "All 5 hit". */
export const allHit = (n: number) => (n === 1 ? "It hits" : n === 2 ? "Both hit" : `All ${n} hit`);

// ---------------------------------------------------------------------------
// Bets on games

/** A bet on a game in words: "Lakers to win by 9 or more", "226 or fewer total points". */
export function gameBetWords(l: { market: GameMarket; pick: LegPick; line: number | null; team: string; league: string }): string {
  if (l.market === "moneyline" || l.line == null) return `${l.team} to win`;
  const whole = Number.isInteger(l.line);
  const size = Math.abs(l.line);
  if (l.market === "total") {
    const unit = l.league === "NHL" ? "goals" : "points";
    return l.pick === "over" ? `${whole ? size + 1 : Math.ceil(size)} or more total ${unit}` : `${whole ? size - 1 : Math.floor(size)} or fewer total ${unit}`;
  }
  if (l.line < 0) return `${l.team} to win by ${whole ? size + 1 : Math.ceil(size)} or more`;
  const most = whole ? size - 1 : Math.floor(size);
  return most < 1 ? `${l.team} not to lose` : `${l.team} to win, or lose by ${most === 1 ? "just 1" : `${most} or fewer`}`;
}

/** What "Build it for me" did. Whether the result is worth playing is the slip's own answer. */
export function buildWords(r: BuildReport): string {
  if (r.kind === "no_entry") return `PrizePicks doesn't have a ${r.asked}-pick entry.`;
  const where = r.league ? ` in ${r.league}` : "";
  if (r.kind === "nothing") {
    if (r.noLines) return "Nothing to choose from yet. Prices are still loading, so try again in a minute.";
    return `There ${r.found ? "is only one pick" : "are no picks"}${where} the desk can judge right now, and an entry needs two.${r.league ? " Try all sports." : ""}`;
  }
  const n = r.legs.length;
  const said = [
    n < r.asked
      ? `Found ${n} picks, not ${r.asked}: that's everyone${where} the desk can judge right now.`
      : `Added the ${n} likeliest picks the desk can find${where}.`,
  ];
  if (r.leftOut) said.push(r.leftOut);
  if (r.legs.some((l) => l.bent.includes("same_game"))) said.push("Some are in the same game, so they tend to win or lose together.");
  return said.join(" ");
}

// ---------------------------------------------------------------------------
// The desk's own score

/** Under this many results, a record says little. */
export const FEW = 30;

/** How the desk's daily pick has done, in a sentence. */
export function scoreWords(picks: Pick<TrackRecord, "hits" | "graded">, leans: Pick<TrackRecord, "hits" | "graded">): string {
  const said: string[] = [];
  if (picks.graded > 0) said.push(`On days with a good pick, the desk's top pick hit ${picks.hits} of ${picks.graded}.`);
  if (leans.graded > 0) said.push(`On days with nothing good, the closest one hit ${leans.hits} of ${leans.graded}.`);
  const n = picks.graded + leans.graded;
  if (n === 0) return "The desk saves its top pick every game day and checks it after the game, so you can see how it does before you trust it.";
  if (n < FEW) said.push("That's too few to prove anything yet.");
  return said.join(" ");
}

/** Your own bets, in a headline and a sentence or two. */
export function resultWords(s: Pick<LedgerSummary, "bets" | "settled" | "open" | "openStake" | "profit" | "expected">, won: number, lost: number): { title: string; why: string } {
  if (s.bets === 0) {
    return {
      title: "Nothing played yet",
      why: "When you've entered picks in the app, tap “I played it” under them here. The desk scores them after the games and keeps your total on this page.",
    };
  }
  const waiting = s.open ? `${money(s.openStake)} on ${plural(s.open, "bet")} is still in play.` : "";
  if (s.settled === 0) return { title: "Nothing finished yet", why: `${waiting} ${s.open === 1 ? "It scores itself" : "They score themselves"} after the games.` };
  const back = s.settled - won - lost;
  const said =
    s.settled === 1
      ? [`One finished bet, and it ${won ? "won" : lost ? "lost" : "was paid back"}.`]
      : [`${plural(s.settled, "finished bet")}: ${won} won, ${lost} lost${back ? `, ${back} paid back` : ""}.`];
  if (waiting) said.push(waiting);
  if (s.settled < FEW) said.push("That's too few to tell luck from good picks.");
  else {
    const e = s.expected;
    said.push(
      Math.abs(e) < 0.5
        ? "Going by the chances when you played, you'd expect to be about even, so the rest is luck."
        : `Going by the chances when you played, you'd expect to be ${e > 0 ? "up" : "down"} about ${money(Math.abs(e), 0)}. The rest is luck.`,
    );
  }
  const cents = Math.round(s.profit * 100);
  return { title: cents === 0 ? "You're even" : `You're ${cents > 0 ? "up" : "down"} ${money(Math.abs(s.profit))}`, why: said.join(" ") };
}

/** "Look again around Wed 5:00 PM, an hour before the first game." */
export const lookAgainWords = (l: { at: string }) => `Prices change until the games start. Look again around ${startTime(l.at)}, an hour before the next game.`;

// ---------------------------------------------------------------------------
// The check before games

/** True until the desk has had its own look at the next games: finding nothing before then isn't the last word. */
export const stillEarly = (p: PregameStatus | null | undefined, now: number): boolean => p != null && !p.off && Date.parse(p.opensAt ?? "") > now;

/** "every 2 minutes": how often the desk looks. */
export const everyWords = (ms: number): string => {
  const n = Math.max(1, Math.round(ms / 60_000));
  return n === 1 ? "every minute" : `every ${n} minutes`;
};
/** Without PropLine it looks this often, and only close to the games. */
const LOOKS_EVERY = 10 * 60_000;

/** An entry that came and went is worth a word for this long. */
const NEWS_MS = 2 * 3600_000;

/**
 * What the check before games is doing, and when to look again. `found`: the page has something to play right now,
 * or one it's making sure of. Null when it isn't running, or no games are left to check.
 */
export function eveningWords(p: PregameStatus, now: number, found: boolean): string | null {
  if (p.off || !p.opensAt) return null;
  const tell = p.alerts ? ", and your phone gets an alert" : "";
  if (stillEarly(p, now)) {
    const from = atTime(p.opensAt, now);
    return p.every == null
      ? `The desk checks ${everyWords(LOOKS_EVERY)} from ${from}${tell}.`
      : `The desk checks ${everyWords(p.every)}. Good ones come up all day, fastest after ${from}${tell}.`;
  }
  if (!lookedSince(p, p.opensAt)) return "The next games start soon, so the desk is checking them now. This page updates by itself.";
  const checks = `The desk checks ${everyWords(p.every ?? LOOKS_EVERY)} until the games start`;
  if (found) return `${checks}. This page updates by itself.`;
  return [`${checks}${tell}.`, eveningNews(p.today!, now)].filter(Boolean).join(" ");
}

/** Something that was here a while ago, or nearly was, and isn't now: it needs a word. */
function eveningNews({ entry, reread }: NonNullable<PregameStatus["today"]>, now: number): string | null {
  const isNews = (x: { at: string }) => now - Date.parse(x.at) < NEWS_MS;
  const changed = reread && isNews(reread) ? reread.asked - reread.stood : 0;
  if (reread && changed > 0 && !(Date.parse(entry?.at ?? "") > Date.parse(reread.at))) {
    return `At ${timeOfDay(reread.at)} it nearly had some, but PrizePicks had changed ${
      changed === reread.asked ? (changed === 1 ? "its number" : "its numbers") : `${changed} of its ${reread.asked} numbers`
    }.`;
  }
  return entry && isNews(entry) ? `The ${entry.entry.replace(/^\D+/, "")}-pick from ${timeOfDay(entry.at)} isn't worth it anymore: prices or a number moved, or a game started.` : null;
}

/** How the good picks it found have done, by the rules in use now or, until one of those is scored, by the ones before. Null before any has been. */
export function eveningScore({ record, older }: Pick<PregameStatus, "record" | "older">): string | null {
  if (record.picks.graded > 0) return `Good picks from the check before games: ${hitWords(record.picks)}${tooFew(record.picks.graded)}`;
  return older && older.picks.graded > 0 ? `The desk got stricter about what counts as good, so this starts over. Before that, ${hitWords(older.picks)}` : null;
}

/** "5 of 9 hit, and their chances said about 5." */
export const hitWords = (r: PregameRecord["picks"]): string => `${r.hits} of ${r.graded} hit, and their chances said about ${Math.round(r.expected)}.`;
/** Goes after a score that's still down to luck. */
export const tooFew = (graded: number): string => (graded < FEW ? " That's too few to prove anything yet." : "");
