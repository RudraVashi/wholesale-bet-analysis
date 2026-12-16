import { mayNotPlay, sitSentence, surelyOut } from "@/lib/availability";
import { bestEntries, buildEntry, type BuildReport, type BuiltEntry } from "@/lib/entry-builder";
import { money, startTime, timeOfDay } from "@/lib/format";
import type { GameMarket, LegPick } from "@/lib/gamelines";
import type { LedgerSummary } from "@/lib/ledger";
import {
  countedOf,
  inWindow,
  missReason,
  otherSide,
  usableCandidates,
  type MissReason,
  type PickCandidate,
  type ScoredPick,
  type TrackRecord,
} from "@/lib/pick";
import { findEntry, type EntryEval } from "@/lib/pricing/pickem";
import { statKey } from "@/lib/research";
import type { Stage } from "@/lib/slip-check";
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

// ---------------------------------------------------------------------------
// Is a pick good enough?

export interface Bars {
  /** How often each pick on a 2-pick Power has to hit to break even: the simplest entry, and the number the pages quote. */
  need: number;
  /** From here a pick is worth playing: `need` plus the margin set in Settings. */
  play: number;
  /** The least any entry asks of a pick (a big Flex). Under this, no entry is worth it. */
  least: number;
}

const PAIR = "power-2";

export function barsFrom(payouts: PayoutTable, minEdge: number): Bars {
  const need = findEntry(payouts, PAIR)?.breakEven ?? 0.57735;
  return { need, play: need + Math.max(0, minEdge), least: Math.min(need, ...payouts.entries.map((e) => e.breakEven)) };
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

export type Verdict = "play" | "check" | "close" | "skip" | "sit" | "unsure" | "started";

/** Best first, for sorting. */
const ORDER: Verdict[] = ["play", "check", "close", "skip", "sit", "unsure", "started"];

export const VERDICT_WORD: Record<Verdict, string> = {
  play: "Worth playing",
  check: "Check the payout",
  close: "Close, but skip",
  skip: "Skip",
  sit: "May not play",
  unsure: "Can't tell",
  started: "Started",
};

/** The same for the key at the top of the list. */
export const VERDICT_MEANS: Record<Exclude<Verdict, "started">, string> = {
  play: "Hits often enough to make money at what PrizePicks normally pays.",
  check: "Hits often enough, but PrizePicks may pay less on it. Worth it only if the app's payout is high enough.",
  close: "Good, but not enough on its own. It only pays off in a 5 or 6-pick Flex where every pick is as good.",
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
  const reason = missReason(c, { now, threshold: 0 });
  if (reason) return { c, verdict: "unsure", reason };
  const p = countedOf(c);
  if (p >= bars.play) return { c, verdict: c.adjusted === false ? "play" : "check", reason: null };
  // "Close" counts on the usual payout, which an odds-adjusted line may not get.
  return { c, verdict: p >= bars.least && c.adjusted !== true ? "close" : "skip", reason: null };
}

/** Why a pick got its verdict, in a sentence or two. */
export function whyVerdict({ c, verdict, reason }: Judged, bars: Bars): string {
  const said = `about ${inHundred(countedOf(c), bars.need)} times in 100`;
  const need = needInHundred(bars.need);
  switch (verdict) {
    case "play":
      return `The sportsbooks' prices say this hits ${said}. It needs ${need}, and PrizePicks pays its normal rate on it.`;
    case "check":
      return `The sportsbooks' prices say this hits ${said}, and it needs ${need}. ${
        c.adjusted ? "But PrizePicks may pay less than normal on this one" : "But the desk can't see what PrizePicks pays on this one"
      }, so check the payout in the app before you play it.`;
    case "close":
      return countedOf(c) >= bars.need
        ? `This hits ${said}, right around the ${need} it needs. That only breaks even, so there's nothing to gain.`
        : `This hits ${said} and needs ${need}. It only pays off in a 5 or 6-pick Flex where every other pick is as good.`;
    case "skip":
      if (countedOf(c) >= bars.need) return `This hits ${said}, right around the ${need} it needs, and PrizePicks may pay less than normal on it. There's nothing to gain.`;
      return `This hits ${said}${Math.abs(countedOf(c) - 0.5) < 0.03 ? ", a coin flip," : ""} and needs ${need}. Over time it loses money.${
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
      return reason ? UNSURE[reason] : "There isn't enough to judge it on.";
  }
}

/** Whose prices a pick's chance comes from, and from when. */
export function pricedBy(c: PickCandidate): string {
  const at = c.pricesAsOf ? `, ${timeOfDay(c.pricesAsOf)}` : "";
  if (c.basis === "sheet") return `Only the free cheat sheet${at}. It runs high, so the desk counts this a little lower.`;
  return `${c.books.length} sportsbook${c.books.length === 1 ? "" : "s"}${at}`;
}

/** How the player's recent games would have gone, and why the price wins when the two disagree. */
export function recentWords(c: PickCandidate): string | null {
  if (!c.lastGames || c.lastHits == null) return null;
  const said = `${c.lastHits} of the last ${c.lastGames} would have won.`;
  const apart = c.lastGames >= 5 && Math.abs(c.lastHits / c.lastGames - countedOf(c)) >= 0.25;
  return apart ? `${said} The sportsbooks know that, plus injuries and playing time, so go by the price.` : said;
}

const UNSURE: Record<MissReason, string> = {
  one_book: "Only one sportsbook has a price on it, so there's nothing to check that price against.",
  no_books: "No sportsbook has a price on it.",
  stale_prices: "Its prices are too old to trust this close to the game.",
  price_time_unknown: "There's no telling how old its prices are.",
  old_line: "The sportsbooks have moved their number, so PrizePicks may have changed this one too. Look at the app.",
  may_not_play: "The player may not play.",
  below_threshold: "It doesn't hit often enough.",
};

// ---------------------------------------------------------------------------
// The night's picks

/** The likelier side of every line starting in the window, judged. */
export function judgeAll<T extends PickCandidate>(candidates: T[], bars: Bars, now: number): Judged<T>[] {
  const best = new Map<string, T>();
  for (const c of candidates) {
    if (!inWindow(c, { now })) continue;
    // The cheat sheet lists one side, and the sportsbooks may like the other.
    const better = countedOf(c) < 0.5 ? (otherSide(c) as T) : c;
    const prev = best.get(c.propKey);
    if (!prev || countedOf(better) > countedOf(prev)) best.set(c.propKey, better);
  }
  return [...best.values()].map((c) => judge(c, bars, now)).sort(byVerdict);
}

export const byVerdict = (a: Judged, b: Judged) => ORDER.indexOf(a.verdict) - ORDER.indexOf(b.verdict) || countedOf(b.c) - countedOf(a.c);

export interface PlainGame<T extends PickCandidate = PickCandidate> {
  key: string;
  league: string;
  /** "DET vs PHX", or the player where there are no teams. */
  title: string;
  startsAt: string | null;
  picks: Judged<T>[];
}

/** Judged picks by game: soonest game first, best pick first in each. */
export function byGame<T extends PickCandidate>(judged: Judged<T>[]): PlainGame<T>[] {
  const games = new Map<string, PlainGame<T>>();
  for (const j of judged) {
    const { gameKey: key, league, team, opponent, player, startsAt } = j.c;
    const g = games.get(key) ?? {
      key,
      league,
      title: team && opponent ? [team, opponent].map((t) => t.toUpperCase()).sort().join(" vs ") : player,
      startsAt,
      picks: [],
    };
    g.picks.push(j);
    games.set(key, g);
  }
  const at = (g: PlainGame<T>) => Date.parse(g.startsAt ?? "") || Infinity;
  return [...games.values()].map((g) => ({ ...g, picks: g.picks.sort(byVerdict) })).sort((a, b) => at(a) - at(b) || a.title.localeCompare(b.title));
}

export function tally(judged: Judged[]): Record<Verdict, number> {
  const t: Record<Verdict, number> = { play: 0, check: 0, close: 0, skip: 0, sit: 0, unsure: 0, started: 0 };
  for (const j of judged) t[j.verdict] += 1;
  return t;
}

/** Hit at least this share of its recent games, over at least this many. */
const HOT = { share: 0.7, games: 5 };

/** Picks that look good on recent results alone, and aren't: the ones people get talked into. Most tempting first, one per player. */
export function tempting<T extends PickCandidate>(judged: Judged<T>[]): Judged<T>[] {
  const rate = (c: PickCandidate) => (c.lastHits ?? 0) / (c.lastGames ?? 1);
  const hot = judged
    .filter(({ c, verdict }) => (verdict === "skip" || verdict === "close") && (c.lastGames ?? 0) >= HOT.games && c.lastHits != null && rate(c) >= HOT.share)
    .sort((a, b) => rate(b.c) - rate(a.c) || (b.c.lastGames ?? 0) - (a.c.lastGames ?? 0));
  const first = new Map<string, Judged<T>>();
  for (const j of hot) if (!first.has(j.c.player)) first.set(j.c.player, j);
  return [...first.values()];
}

// ---------------------------------------------------------------------------
// Tonight's answer

export type CallKind =
  /** An entry from picks at the normal payout makes money. */
  | "play"
  /** Two picks would, if the app pays enough: PrizePicks may pay less on at least one. */
  | "check"
  /** One good pick, and nothing good enough to go with it. */
  | "one"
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
  /** Picks that could be judged. */
  judged: number;
  /** The closest to good enough first: the same line the desk's daily pick goes to. */
  closest: ScoredPick[];
}

export interface CallOptions {
  now: number;
  payouts: PayoutTable;
  minEdge: number;
  /** The least an entry has to return over the money put in: 0.02 is $10.20 back on $10. */
  minEv: number;
}

/** What each pick pays at the top of an entry. */
export const topPayout = (e: PayoutEntry) => e.payouts.find((p) => p.hits === e.picks)?.multiplier ?? 0;

/**
 * What to do tonight. Entries are built from picks in different games, so their chances multiply.
 * Any size counts when every pick pays the normal rate. Picks that may pay less are only ever offered
 * two at a time: one payout to read off the app, and one number to hold it against.
 */
export function tonightCall(candidates: PickCandidate[], { now, payouts, minEdge, minEv }: CallOptions): Call {
  const pair = findEntry(payouts, PAIR);
  const threshold = pair?.breakEven ?? 0.57735;
  const usable = usableCandidates(candidates, { now, threshold, pairMultiplier: pair ? topPayout(pair) : 3 });
  const clears = (c: PickCandidate) => countedOf(c) >= threshold + minEdge;
  // `usable` comes in the daily pick's order: normal payouts first (the others need to hit more), then the likelier.
  const closest = [...usable].sort((a, b) => Number(clears(b)) - Number(clears(a)));
  const opts = { minEdge, oneGamePerLeg: true, strict: true };
  const none = { entry: null, needs: null, normal: null, judged: usable.length, closest };

  const normal = bestEntries(usable.filter((c) => c.adjusted === false), payouts, opts)[0];
  if (normal?.result && normal.result.ev >= minEv) return { ...none, kind: "play", entry: normal };

  const two = pair ? buildEntry(usable, pair, opts) : null;
  if (pair && two?.result && two.result.ev >= minEv) {
    return { ...none, kind: "check", entry: two, needs: worthAt(two.result.pAll, minEv), normal: topPayout(pair) };
  }
  if (usable.length === 0) return { ...none, kind: candidates.some((c) => inWindow(c, { now })) ? "wait" : "empty" };
  return { ...none, kind: clears(closest[0]!) ? "one" : "nothing" };
}

const LOOK_AGAIN_MS = 60 * 60_000;

/** When to look again: an hour before the next game, once prices have settled. Null when nothing starts later than that. */
export function lookAgain(candidates: Pick<PickCandidate, "startsAt">[], now: number): { at: string; first: string } | null {
  const starts = candidates.map((c) => Date.parse(c.startsAt ?? "")).filter((t) => t - LOOK_AGAIN_MS > now);
  if (starts.length === 0) return null;
  const first = Math.min(...starts);
  return { at: new Date(first - LOOK_AGAIN_MS).toISOString(), first: new Date(first).toISOString() };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Tonight's answer as a headline and the reason for it. */
export function callWords(call: Call, bars: Bars): { title: string; why: string } {
  const need = needInHundred(bars.need);
  const best = call.closest[0];
  const hits = best ? inHundred(countedOf(best), bars.need) : null;
  switch (call.kind) {
    case "play":
      return {
        title: `Worth playing: ${call.entry!.entry.picks === 2 ? "these two picks" : `these ${call.entry!.entry.picks} picks`}`,
        why: "The sportsbooks' prices say they hit often enough to beat what PrizePicks pays.",
      };
    case "check":
      return {
        title: "Could be worth it: check the payout",
        why: `These two are good enough at PrizePicks' normal ${times(call.normal!)}, but it may pay less on them. Put them in the app and look at the payout before you play.`,
      };
    case "one":
      return {
        title: "Only one good pick so far",
        why: "PrizePicks needs at least two, and nothing else is good enough to go with it. Adding a weak pick turns a good one into a losing entry.",
      };
    case "nothing":
      return {
        title: "Nothing worth betting right now",
        why: `${plural(call.judged, "pick")} checked. The closest hits about ${hits} times in 100, and a pick needs about ${need} to make money. Skipping is the winning move.`,
      };
    case "wait":
      return {
        title: "Too early to tell",
        why: "There are games coming up, but the sportsbooks don't have enough fresh prices on them yet.",
      };
    case "empty":
      return { title: "No games to judge right now", why: "No PrizePicks lines the desk can see start in the next day and a half." };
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

const COUNT = ["none", "one", "two", "three", "four"];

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
  /** A game has started and it isn't logged: it's either in already or too late. */
  | "started"
  /** Logged as played. */
  | "in";

export interface SlipFacts {
  picks: number;
  stage: Stage;
  /** What has to be fixed first, in a sentence; null when nothing does. */
  fix: string | null;
  /** Every pick is on one team. */
  oneTeam: boolean;
  /** The entry as it would be played, at the payout in `shown` when there is one. */
  entry: EntryEval | null;
  /** What the app shows for every pick hitting, once it's typed in. */
  shown: number | null;
  /** Picks PrizePicks may not pay its normal rate on. */
  odd: number;
  /** Some of those are goblins or demons, which can pay more than normal too. */
  alts: boolean;
  /** The least an entry has to return over the money put in. */
  minEv: number;
}

/** Is this slip worth playing? The answer and the reason for it. */
export function slipCall(f: SlipFacts): { verdict: SlipVerdict; title: string; why: string } {
  if (f.stage === "logged") return { verdict: "in", title: "You're in on this one", why: "It's saved in Results and scores itself after the games." };
  if (f.stage === "under_way") {
    return { verdict: "started", title: "Games on this slip have started", why: "If you played it, its results show up below. If you didn't, it's too late to enter it like this." };
  }
  if (f.fix) return { verdict: "fix", title: f.fix, why: "What's wrong and what to do about it is just below." };
  if (f.picks < 2 || !f.entry) return { verdict: "one", title: "Add at least one more pick", why: "PrizePicks needs two or more picks in an entry." };
  if (f.oneTeam) return { verdict: "fix", title: "PrizePicks won't take this slip", why: "Every pick is on the same team. It needs players from at least two teams, so swap one out." };

  const { ev, pAll, entry } = f.entry;
  if (f.shown != null) return payoutCall({ ev, pAll, shown: f.shown, minEv: f.minEv });
  // A goblin or demon can pay more than normal, so the normal payout isn't the most it could be.
  if (f.odd > 0 && (f.alts || ev >= f.minEv)) {
    const who = f.odd === entry.picks ? (f.odd === 2 ? "both of these picks" : `all ${f.odd} of these picks`) : `${f.odd} of these ${entry.picks} picks`;
    return {
      verdict: "check",
      title: "Check the payout first",
      why: `${f.alts ? "Goblins and demons have their own payouts." : `PrizePicks may pay less than normal on ${who}.`} Put the picks in the app as a Power Play and type in what it shows.`,
    };
  }
  if (ev >= f.minEv) return { verdict: "play", title: "Worth playing", why: "These picks hit often enough to beat what PrizePicks pays." };
  if (ev >= 0 && f.odd === 0) {
    return { verdict: "even", title: "About even, so there's no reason to play it", why: "You'd get back about what you put in, so there's nothing to gain." };
  }
  return {
    verdict: "no",
    title: "Don't play this one",
    why:
      ev >= 0
        ? "It only breaks even at PrizePicks' normal payout, and the app may pay less than that on these picks."
        : `These picks don't hit often enough for what it pays${f.odd > 0 ? ", even at PrizePicks' normal payout" : ""}.`,
  };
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

/** How often an entry makes money, in a sentence. */
export function winWords({ entry, pProfit }: Pick<EntryEval, "entry" | "pProfit">): string {
  const only = entry.payouts.filter((p) => p.multiplier > 1).length === 1;
  return `${only ? allHit(entry.picks) : "You'd make money"} ${often(pProfit)}.`;
}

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
      title: "No bets saved yet",
      why: "When you play a slip, tap \"I played this\" on it. The desk scores it after the games and keeps your total here.",
    };
  }
  const waiting = s.open ? `${money(s.openStake)} on ${plural(s.open, "bet")} is still in play.` : "";
  if (s.settled === 0) return { title: "Nothing finished yet", why: `${waiting} ${s.open === 1 ? "It scores itself" : "They score themselves"} after the games.` };
  const back = s.settled - won - lost;
  const said = [`${plural(s.settled, "finished bet")}: ${won} won, ${lost} lost${back ? `, ${back} paid back` : ""}.`];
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
