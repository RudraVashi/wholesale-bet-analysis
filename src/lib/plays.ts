import { appMargin, APPS, appNeeds, appPays, easierIn, entryAt, openLink, type AppEntry, type AppId, type AppPick } from "@/lib/apps";
import { canPlay, discountLink, type FoundDiscount } from "@/lib/discount";
import { andList, atTime, timeOfDay } from "@/lib/format";
import { legLabel, legsLabel, ridingOn, savedBet, settledResult, type LedgerBet, type PropRef } from "@/lib/ledger";
import { surname } from "@/lib/names";
import { countedOf, gameKey, normName, slipIds, type PickCandidate } from "@/lib/pick";
import {
  allHit,
  atLeast,
  backOnTen,
  barIn,
  countWord,
  entryTitle,
  inEntryWords,
  inHundred,
  isGood,
  judge,
  marginFor,
  needInHundred,
  often,
  SAVED,
  saidAt,
  them,
  times,
  topPayout,
  wholeDollars,
  whyVerdict,
  worthAt,
  type Bars,
  type Call,
} from "@/lib/plain";
import { GAME_CAP, sizeStake } from "@/lib/pricing/ev";
import { justSeen } from "@/lib/pricing/fresh";
import { entryKey, entryLabel, evaluateEntry, findEntry } from "@/lib/pricing/pickem";
import { lineupLink } from "@/lib/readings";
import { canonStatKey } from "@/lib/research";
import type { DeskSettings } from "@/lib/settings";
import { slipScore } from "@/lib/slip-score";
import type { GameHint, PayoutEntry, PayoutTable } from "@/lib/types";

/**
 * Everything worth playing now in one shape, so a page shows it the same way wherever it came from: the desk's
 * own entry, a PrizePicks discount with what goes next to it, or an entry at another app. Pure and client-safe.
 */

/** Where a play goes in. */
export type PlayApp = "prizepicks" | AppId;
export const appName = (app: PlayApp): string => (app === "prizepicks" ? "PrizePicks" : APPS[app].name);

export interface PlayLeg extends PropRef {
  /** Its id on the slip. */
  id: string;
  game?: GameHint;
  /** The name as the app writes it, where that's another way: what its search finds. */
  as?: string;
  /** What the app's button says. */
  press: string;
  /** How often it hits, less what the desk takes off for doubt, and before that. */
  chance: number;
  fair: number;
  /** What each pick in an entry like this has to hit. Null when this one is short of it, and the others make up for that. */
  need: number | null;
  /** PrizePicks' usual number, when this one is lowered. */
  usual?: number;
  /** The multiplier next to it in the app: "Shows 1.06×". */
  shows?: string;
  /** At another app: what the entry pays when this one doesn't count and the rest hit. */
  without?: number;
  why: string;
  /** The desk's own line for it, with the last games and who prices it. */
  c: PickCandidate | null;
}

export interface Play {
  key: string;
  app: PlayApp;
  kind: "entry" | "discount" | "app";
  legs: PlayLeg[];
  entry: PayoutEntry;
  /** How often every pick hits, and how often it makes money. Only a Flex Play makes some with a miss in it. */
  all: number;
  wins: number;
  /** What it pays when every pick hits, times the money put in, and the least that's worth it. */
  pays: number;
  least: number;
  /** PrizePicks may pay less than usual on it, so what the app shows decides. */
  mayPayLess: boolean;
  /** What $1 comes back as, on average. */
  back: number;
  kelly: number;
  /** When the app was last seen with these numbers. `old`: too long ago to count on. */
  seenAt: string | null;
  old: boolean;
  /** Opens the app. `byHand`: the players that have to be added there, as the app writes them. */
  link: { url: string; byHand: string[] } | null;
}

/** A play put by: enough to show it and to save it once it's been played, after the page has moved on to another. */
export interface KeptPlay extends Pick<Play, "app" | "entry" | "pays" | "back" | "kelly"> {
  legs: (PropRef & Pick<PlayLeg, "id" | "game" | "press" | "fair" | "without">)[];
}

export const keep = ({ app, entry, pays, back, kelly, legs }: Play): KeptPlay => ({
  app,
  entry,
  pays,
  back,
  kelly,
  legs: legs.map((l) => ({ ...refOf(l), id: l.id, ...(l.game ? { game: l.game } : {}), press: l.press, fair: l.fair, ...(l.without ? { without: l.without } : {}) })),
});

const refOf = ({ league, player, team, opponent, stat, line, side, startsAt }: PropRef): PropRef => ({ league, player, team, opponent, stat, line, side, startsAt });
const oldest = (at: (string | null | undefined)[]) => at.filter((t) => t != null).sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? null;

function lineLeg(c: PickCandidate, bar: number, why: string): PlayLeg {
  const chance = countedOf(c);
  return { ...refOf(c), id: slipIds(c).id, ...(c.game ? { game: c.game } : {}), press: c.side === "over" ? "More" : "Less", chance, fair: c.fair, need: chance >= bar ? bar : null, why, c };
}

/** The desk's own entry. */
export function entryPlay({ kind, entry: built, numbersAt, old }: Call, bars: Bars, minEv: number, now: number): Play | null {
  if (!built?.result) return null;
  const { entry, result } = built;
  const picks = built.legs.map((l) => l.c);
  const link = lineupLink(picks);
  const pays = topPayout(entry);
  return {
    key: picks.map((c) => c.key).sort().join("+"),
    app: "prizepicks",
    kind: "entry",
    legs: picks.map((c) => {
      const judged = judge(c, bars, now);
      return lineLeg(c, barIn(entry, bars), inEntryWords(judged, entry, bars, "in this entry")?.why ?? whyVerdict(judged, bars));
    }),
    entry,
    all: result.pAll,
    wins: result.pProfit,
    pays,
    // A Flex Play pays several ways, so any cut is one too many.
    least: entry.entryType === "power" ? worthAt(result.pAll, marginFor(picks.length, minEv)) : pays,
    mayPayLess: kind === "check",
    back: result.expectedReturn,
    kelly: result.kelly,
    seenAt: numbersAt,
    old,
    link: link && { url: link.url, byHand: link.missing.map((c) => c.player) },
  };
}

/** A player's own line at a discount's number. What the desk said of the usual number before isn't about this one. */
function atDiscount(known: PickCandidate, line: number): PickCandidate {
  const c: PickCandidate = { ...known, line, side: "over" };
  delete c.shown;
  return c;
}

/** A discount with what goes next to it. They're in different games, so their chances multiply. */
export function discountPlay({ d, p, call, next, known }: FoundDiscount, { bars, payouts, minEv, now }: { bars: Bars; payouts: PayoutTable; minEv: number; now: number }): Play | null {
  const entry = findEntry(payouts, `power-${next.length + 1}`);
  if (p == null || !call || !next.length || !entry) return null;
  const beside = next.map((j) => j.c);
  const n = entry.picks;
  const result = evaluateEntry([p, ...beside.map(countedOf)], entry);
  const seenAt = oldest([d.seenAt, ...beside.map((c) => c.lineAsOf)]);
  const bar = barIn(entry, bars);
  /** What one of the others has to hit, with the rest as good as they are. */
  const helped = (c: PickCandidate) =>
    `This hits about ${inHundred(countedOf(c))} times in 100. Next to ${andList([d.player, ...beside.filter((x) => x !== c).map((x) => x.player)])} it only has to hit ${needInHundred((worthAt(result.pAll, marginFor(n, minEv)) * countedOf(c)) / topPayout(entry))}.`;
  const more: PickCandidate = { ...beside[0]!, rowId: `pp_${d.id}`, side: "over" };
  return {
    key: [d.id, ...beside.map((c) => c.key)].join("+"),
    app: "prizepicks",
    kind: "discount",
    legs: [
      {
        ...refOf({ ...d, side: "over" }),
        id: slipIds(more).id,
        ...(d.game ? { game: d.game } : {}),
        press: "More",
        chance: p,
        fair: p,
        need: p >= bar ? bar : null,
        ...(d.normal != null ? { usual: d.normal } : {}),
        why: n === 2 ? call.why : `Each pick in a 3-pick normally has to hit ${needInHundred(bars.trio)} in 100. This one hits about ${inHundred(p)}, which makes up for a lot in the other two.`,
        // Its last games are on the desk's own line for the same stat.
        c: known && canonStatKey(known.stat) === canonStatKey(d.stat) ? atDiscount(known, d.line) : null,
      },
      ...next.map((j) => lineLeg(j.c, bar, isGood(j.verdict) ? whyVerdict(j, bars) : helped(j.c))),
    ],
    entry,
    all: result.pAll,
    wins: result.pProfit,
    pays: topPayout(entry),
    least: worthAt(result.pAll, marginFor(n, minEv)),
    mayPayLess: false,
    back: result.expectedReturn,
    kelly: result.kelly,
    seenAt,
    old: !justSeen(seenAt, now),
    link: discountLink(d, beside),
  };
}

/** What it makes times how much of a budget it's safe to put on it: by what it makes alone, the longest shot would come first. */
const worth = (p: Play) => (p.back - 1) * p.kelly;

/** What to play at PrizePicks, the best first. */
export function prizePlays({ call, found, ...from }: { call: Call; found: FoundDiscount[]; bars: Bars; payouts: PayoutTable; minEv: number; now: number }): Play[] {
  const own = entryPlay(call, from.bars, from.minEv, from.now);
  return [...(own ? [own] : []), ...found.filter(canPlay).flatMap((f) => discountPlay(f, from) ?? [])].sort((a, b) => worth(b) - worth(a));
}

/**
 * The other apps move a good number within minutes: of 16 Underdog picks on the morning of Dec 23, 2026 seven had
 * another one or were gone by noon, the first after 19 seconds. With PropLine read every 3 minutes, and a minute or
 * two behind the app itself, one seen longer ago than this is one to look at first.
 */
const APP_OLD_MS = 7 * 60_000;

/** An entry at another app. Nothing fills it in there, so everyone is added by hand. */
export function appPlay({ app, picks, pays, all }: AppEntry, minEv: number, now: number): Play {
  const n = picks.length;
  const entry: PayoutEntry = { entryType: "power", picks: n, breakEven: pays ** (-1 / n), payouts: [{ hits: n, multiplier: pays }] };
  const result = evaluateEntry(picks.map((p) => p.chance), entry);
  const url = openLink(app, picks[0].league);
  const seenAt = oldest(picks.map((p) => p.seenAt));
  return {
    key: picks.map((p) => p.key).join("+"),
    app,
    kind: "app",
    legs: picks.map((p) => ({ ...appLeg(p, minEv, n), ...(n > 2 ? { without: appPays(app, picks.filter((x) => x !== p).map((x) => x.times)) } : {}) })),
    entry,
    all,
    wins: all,
    pays,
    least: worthAt(all, appMargin(picks, minEv)),
    mayPayLess: false,
    back: all * pays,
    kelly: result.kelly,
    seenAt,
    old: !(now - Date.parse(seenAt ?? "") <= APP_OLD_MS),
    link: url ? { url, byHand: picks.map((p) => p.as ?? p.player) } : null,
  };
}

/** One of its picks. `inOf`: how many are in the entry. */
export function appLeg(p: AppPick, minEv: number, inOf?: number): PlayLeg {
  const need = appNeeds(p, minEv, inOf);
  const n = inOf ?? easierIn(p.app, minEv);
  const shows = p.times === 1 ? null : times(p.times);
  return {
    ...refOf(p),
    id: p.key,
    ...(p.game ? { game: p.game } : {}),
    ...(p.as ? { as: p.as } : {}),
    press: APPS[p.app].press[p.side],
    chance: p.chance,
    fair: p.chance,
    need: p.chance >= need ? need : null,
    // Dabble's is worked out from its price, so the app may round it another way.
    ...(shows ? { shows: `${p.app === "dabble" ? "About" : "Shows"} ${shows}` } : {}),
    why: `The prices of ${p.books} sportsbooks from ${timeOfDay(p.pricesAsOf)} say this hits about ${inHundred(p.chance, need)} times in 100. ${
      shows ? `At ${shows} it` : `A normal pick on ${APPS[p.app].name}`
    } has to hit ${needInHundred(need)}${n ? ` in a ${n}-pick` : ""}.`,
    c: null,
  };
}

// ---------------------------------------------------------------------------
// Played

/** Games by their teams and start, as the slip tells them apart. */
export const gameOf = (p: Pick<PropRef, "team" | "opponent" | "startsAt" | "player">) => gameKey(p.team, p.opponent, p.startsAt, p.player);

/** Money already on these picks' games, and the room left: entries on one game win and lose together, so they count toward one limit. */
export function roomOn(
  picks: PropRef[],
  { bets, payouts, settings }: { bets: LedgerBet[]; payouts: PayoutTable; settings: Pick<DeskSettings, "bankroll" | "maxEntryPct"> },
): { riding: number; room: number } {
  const riding = ridingOn(bets, new Set(picks.map(gameOf)), payouts, gameOf);
  return { riding, room: Math.max(0, GAME_CAP * settings.maxEntryPct * settings.bankroll - riding) };
}

type Budget = Pick<DeskSettings, "bankroll" | "maxEntryPct" | "kellyMultiplier">;

/** The most the desk would put on it, in whole dollars, and what's already on its games. */
export function stakeOn(p: { legs: PropRef[]; kelly: number }, from: { bets: LedgerBet[]; payouts: PayoutTable; settings: Budget }): { stake: number; riding: number } {
  const { bankroll, kellyMultiplier, maxEntryPct } = from.settings;
  const { riding, room } = roomOn(p.legs, from);
  return { stake: wholeDollars(Math.min(room, sizeStake(p.kelly, bankroll, kellyMultiplier, maxEntryPct))), riding };
}

/** With no bet to go by and nothing suggested. */
const FIRST_STAKE = 5;

/** What "I played it" saves until it's changed: what went on the last entry, or what the desk suggests before there is one. */
export function usualStake(bets: Pick<LedgerBet, "kind" | "placedAt" | "stake">[], suggested: number): number {
  const last = bets.filter((b) => b.kind === "pickem" && b.stake > 0).reduce<(typeof bets)[number] | null>((a, b) => (a && a.placedAt >= b.placedAt ? a : b), null);
  return last?.stake ?? (suggested >= 1 ? suggested : FIRST_STAKE);
}

/** The play as a bet, for the results. */
export function betOf(p: KeptPlay, stake: number, { id, at }: { id: string; at: string }): LedgerBet {
  return {
    id,
    placedAt: at,
    kind: "pickem",
    venue: p.app,
    label: `${p.app === "prizepicks" ? entryLabel(p.entry) : entryAt(p.app, p.entry)}: ${legsLabel(p.legs)}`,
    stake,
    entryKey: entryKey(p.entry),
    // PrizePicks' usual payouts are looked up when it's scored; another app's aren't in that table.
    ...(p.app === "prizepicks" ? {} : { allHitPays: p.pays }),
    expectedReturn: p.back,
    legs: p.legs.map((l) => ({ label: legLabel(l, l.press), fair: l.fair, closingFair: null, result: "open", ...(l.without ? { without: l.without } : {}), prop: refOf(l) })),
    result: "open",
    fromSlip: p.legs.map((l) => l.id),
  };
}

/** The bet with what really went on it, and what the app really pays when every pick hits. Null keeps the usual payout. */
export function amend(bet: LedgerBet, stake: number, pays: number | null, usual: number): Partial<LedgerBet> {
  const had = bet.allHitPays ?? usual;
  if (pays == null || pays === had) return { stake };
  return { stake, allHitPays: pays, ...(bet.expectedReturn == null ? {} : { expectedReturn: (bet.expectedReturn * pays) / had }) };
}

/** How long after its last game starts one still counts as tonight's. By then it's scored, or it waits in your results. */
const TONIGHT_MS = 12 * 3600_000;

/** What you're in on tonight that can still win and isn't on the page as a ticket. `showing`: the picks of the ones that are. */
export function alsoIn(bets: LedgerBet[], showing: PropRef[][], payouts: PayoutTable, now: number): LedgerBet[] {
  const lastAt = ({ placedAt, legs = [] }: LedgerBet) => Math.max(...[placedAt, ...legs.map((l) => l.prop?.startsAt)].map((t) => Date.parse(t ?? "") || 0));
  const lost = (b: LedgerBet) => slipScore((b.legs ?? []).map((l) => l.result), b, payouts).pays === 0;
  return bets.filter((b) => settledResult(b, payouts) === "open" && !lost(b) && now - lastAt(b) < TONIGHT_MS && !showing.some((picks) => savedBet([b], picks)));
}

// ---------------------------------------------------------------------------
// When nothing is worth it

/** The likeliest two or three from different games, whichever gets more back, and what $1 on them comes back as. Null without two. */
export function bestAnyway(closest: PickCandidate[], payouts: PayoutTable): { picks: PickCandidate[]; back: number } | null {
  const apart = closest.filter((c, i) => closest.findIndex((x) => x.gameKey === c.gameKey) === i);
  return [2, 3].reduce<ReturnType<typeof bestAnyway>>((best, n) => {
    const [picks, entry] = [apart.slice(0, n), findEntry(payouts, `power-${n}`)];
    if (picks.length < n || !entry) return best;
    const back = evaluateEntry(picks.map(countedOf), entry).expectedReturn;
    return best && best.back >= back ? best : { picks, back };
  }, null);
}

// ---------------------------------------------------------------------------
// In words

/** What those would make, said with them when nothing is worth it. */
export const anywayWords = ({ picks, back }: { picks: unknown[]; back: number }): string =>
  back < 1
    ? `Play the best ${countWord(picks.length)} anyway and $10 becomes about ${backOnTen(back)} on average.`
    : `The best ${countWord(picks.length)} would turn $10 into about ${backOnTen(back)} on average: too close for the desk to call.`;

/** Over one you've played. */
export const inOnTitle = ({ app, legs }: Pick<KeptPlay, "app" | "legs">): string => `You're in on ${them(legs.length)}${onApp(app)}`;
const onApp = (app: PlayApp) => (app === "prizepicks" ? "" : ` on ${appName(app)}`);

/** Up to this many are said by name. */
const NAMED = 3;
/** Over the page, for the ones that aren't on it: who's in it, or how many there are. */
export function inOnWords(bets: LedgerBet[]): string {
  const legs = bets.length === 1 ? (bets[0]!.legs ?? []) : [];
  const who = legs.flatMap((l) => (l.prop ? [surname(l.prop.player)] : []));
  if (who.length && who.length === legs.length && who.length <= NAMED) return `You're in on ${andList(who)}`;
  return `You're in on ${bets.length} ${bets.length === 1 ? "entry" : "entries"}`;
}

/** The page's headline when there's something to play. `saved`: it's played already. `again`: on top of another you're in on. */
export function playTitle(play: Play, saved = false, again = false): string {
  const { app, legs, old, mayPayLess, least } = play;
  const n = legs.length;
  if (saved) return inOnTitle(play);
  if (old) return `Check ${n === 2 ? "these two" : them(n)} in the app first`;
  return `Play ${them(n)}${onApp(app)}${again ? " too" : ""}${mayPayLess ? ` if it pays ${atLeast(least)}` : ""}`;
}

/** When the first of its games starts: it has to be in by then. Null when that isn't known. */
const inBy = ({ legs }: { legs: Pick<PlayLeg, "startsAt">[] }, now: number): string | null => {
  const first = oldest(legs.map((l) => l.startsAt));
  return first && atTime(first, now);
};

/** Under the headline: how fresh it is, and by when it has to go in. `again`: the other apps' numbers are being read again (see useCheatSheet). */
export function playLine(play: Play, now: number, saved = false, again = false): string {
  const { app, seenAt, old } = play;
  if (saved) return SAVED;
  if (again && app !== "prizepicks") return `Checking that ${appName(app)} still has these…`;
  if (old) return `${appName(app)} had these numbers at ${timeOfDay(seenAt)}, and they may have changed since. If the app shows others, skip it.`;
  const by = inBy(play, now);
  return [seenAt ? `Checked at ${timeOfDay(seenAt)}.` : null, by ? `Enter it before ${by}.` : null].filter(Boolean).join(" ");
}

/** How often it hits, and what it pays. */
export function comesTo({ entry, all, wins, pays, app }: Pick<Play, "entry" | "all" | "wins" | "pays" | "app">): string {
  // A long shot takes more words: "about once in 350 tries".
  const rate = (p: number) => (p < 0.015 ? often(p) : `about ${inHundred(p)} in 100`);
  if (entry.entryType === "power") return `${allHit(entry.picks)} ${rate(all)}. Pays ${app === "prizepicks" ? "" : "about "}${times(pays)}.`;
  return `You'd make money ${rate(wins)}. Pays ${times(pays)} if all ${entry.picks} hit.`;
}

/** On the button that opens a play's app. Where nothing fills the picks in, it's for one player after the other: `at` is how many have been looked up. */
export function openWords({ app, link }: Pick<Play, "app" | "link">, at: number): { says: string; copies: string | null } {
  const all = app === "prizepicks" ? [] : (link?.byHand ?? []);
  const name = all[at];
  if (!name) return { says: `Open in ${appName(app)}`, copies: null };
  const last = surname(name);
  return { says: `Find ${all.filter((n) => surname(n) === last).length > 1 ? name : last} in ${appName(app)}`, copies: name };
}

/** Who the link can't fill in. Null when it does them all. */
export function byHandWords({ app, link }: Pick<Play, "app" | "link">): string | null {
  if (app !== "prizepicks") {
    const none = `${appName(app)} has no link that fills picks in`;
    return link ? `${none}. The button copies a name and opens it: paste that in the search there, then come back for the next one.` : `${none}. Tap a name to copy it for the search there.`;
  }
  if (!link) return "The desk can't open these in PrizePicks for you, so look them up in the app.";
  return link.byHand.length ? `Add ${andList(link.byHand)} yourself: the link can't fill ${link.byHand.length === 1 ? "that one" : "those"} in.` : null;
}

/** How to enter it, where there's a choice, and when to leave it. `now`: say by when, too. */
export function leaveWords(play: Pick<Play, "app" | "entry" | "least"> & { legs: Pick<PlayLeg, "startsAt">[] }, now?: number): string {
  const { app, entry, least } = play;
  const kind = app === "prizepicks" ? (entry.picks > 2 ? `a ${entryTitle(entry)}` : null) : APPS[app].entry;
  const as = kind ? ` as ${kind}` : "";
  const by = now == null ? null : inBy(play, now);
  return `${as || by ? `Enter it${as}${by ? ` before ${by}` : ""}. ` : ""}Skip it if the app shows other numbers, or pays less than ${atLeast(least)}.`;
}

/** Over the plays after the first. */
export const moreTitle = (rest: Pick<Play, "kind">[]): string =>
  `${rest.length} more ${rest.every((p) => p.kind === "discount") ? `discount${rest.length === 1 ? "" : "s"}` : "to play"}`;

/** How long after its last game starts the desk still asks about one you opened. */
const ASK_MS = 24 * 3600_000;
export const canAsk = ({ legs }: Pick<KeptPlay, "legs">, now: number): boolean => now - Math.max(...legs.map((l) => Date.parse(l.startsAt ?? ""))) < ASK_MS;

/** Asked when you opened one in its app and the page has another by the time you're back. */
export const askTitle = ({ app, legs }: Pick<KeptPlay, "app" | "legs">): string => `Did you play ${them(legs.length)}${onApp(app)}?`;
export const askLine = (at: string, now: number): string => `You opened it ${saidAt(at, new Date(now).toISOString())}. The page has changed since.`;

/** Someone more than one of these leans on: one miss loses all of those. Null when nobody is. */
export function leansOn(plays: Pick<Play, "legs">[]): string | null {
  const by = new Map<string, { player: string; n: number }>();
  for (const { legs } of plays) for (const { player } of legs) by.set(normName(player), { player, n: (by.get(normName(player))?.n ?? 0) + 1 });
  const [most] = [...by.values()].sort((a, b) => b.n - a.n);
  if (!most || most.n < 2) return null;
  const all = most.n === plays.length;
  return `${most.player} is in ${all ? (most.n === 2 ? "both" : `all ${countWord(most.n)}`) : countWord(most.n)} of these, so if that pick misses, ${most.n === 2 ? "both" : `all ${countWord(most.n)}`} lose.`;
}
