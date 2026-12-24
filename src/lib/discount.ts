import { mayNotPlay } from "@/lib/availability";
import { findPrices, playerKey, priceSheetRow, type ExtraIndex, type PriceOptions } from "@/lib/extra-books";
import type { BoardPromo, FullBoard } from "@/lib/full-board";
import { countedOf, gameKey, normName, type PickCandidate } from "@/lib/pick";
import { fittedSpreads, moveChance, spreadFor, statName } from "@/lib/pricing/move";
import { evaluateEntry, findEntry } from "@/lib/pricing/pickem";
import { bestSize, inHundred, marginFor, needInHundred, paysOff, times, topPayout, type Bars, type Judged, type Verdict } from "@/lib/plain";
import { lineupLink } from "@/lib/readings";
import { canonStatKey } from "@/lib/research";
import type { CheatRow, Discounts, PayoutTable, SeenDiscount } from "@/lib/types";

/**
 * PrizePicks' discounts: Flash Sales and, on Tuesdays, "Tacos". For a few hours it lowers one player's
 * number, so More hits far more often than it has to. PropLine shows them on PrizePicks' board, so in its
 * leagues the desk finds them by itself; anywhere else they're typed in from the app. Pure and client-safe.
 *
 * From its pages (read Dec 22 2026): each one goes in one lineup a person, usually with a limit on the
 * entry ("up to $20" is its example), and not with another promo. The Flash Sale page says it pays the
 * same, and the payout rules say a discount can change what a lineup pays, so what the app shows counts.
 */

/**
 * On 424 finished NBA games (16,000 normal lines, each lowered by 10 to 50%) More hit 1 to 2.5 points less
 * often than the move says, so a discount counts this much lower. NFL yards and NHL saves came out within 4.
 */
const READ_HIGH = 0.02;

/*
 * The same sums came within a point of what sportsbooks charge for the lowered number itself, where at least two
 * price it both ways (NBA and NFL, Dec 22, 2026): 65 and 60 in 100 for numbers lowered by 15 to 22%, against 66 and 61.
 */

/** PrizePicks sets its normal numbers near 50-50. In those games, starting from that came out as close as starting from the books' prices. */
const EVEN = 0.5;

/** However low the number, a player can leave after five minutes. */
const SUREST = 0.97;

export interface Discount {
  league: string;
  stat: string;
  /** The number `over` is for: PrizePicks' normal one. */
  normal: number;
  /** The discounted number. */
  line: number;
  /** Chance of More at the normal number. Null when nobody prices it. */
  over: number | null;
}

/** How often More hits at a discounted number. Null when it isn't lower, or the stat's spread hasn't been tested. */
export function discountChance({ league, stat, normal, line, over }: Discount): number | null {
  const spread = spreadFor(league, stat);
  if (!spread || !(line > 0) || !(line < normal)) return null;
  return Math.min(SUREST, moveChance(normal, over ?? EVEN, line, spread) - READ_HIGH);
}

/** The sports and stats a discount can be judged on, for typing one in without a player. `stat` is what discountChance takes. */
export const discountStats = (): Map<string, { stat: string; name: string }[]> => {
  const out = new Map<string, { stat: string; name: string }[]>();
  for (const { league, stat } of fittedSpreads()) out.set(league, [...(out.get(league) ?? []), { stat, name: statName(stat) }]);
  return out;
};

/** Which of a player's lines a discount is on. */
export interface LineChoice {
  stat: string;
  startsAt: string | null;
  line: number;
}

/**
 * The chosen line in the list as it is now: prices come and go while someone types, so its place in the
 * list won't do. The first until one is chosen, the same stat at its new number once that moves, and null
 * once it's gone, never another stat.
 */
export function chosenLine<T extends LineChoice>(lines: T[], picked: LineChoice | null): T | null {
  if (!picked) return lines[0] ?? null;
  const same = lines.filter((x) => x.stat === picked.stat && x.startsAt === picked.startsAt);
  return same.find((x) => x.line === picked.line) ?? same[0] ?? null;
}

/** What so many picks pay when they all hit, as a Power Play. */
export const powerPays = (payouts: PayoutTable, picks: 2 | 3): number => {
  const entry = findEntry(payouts, `power-${picks}`);
  return (entry && topPayout(entry)) || { 2: 3, 3: 6 }[picks];
};

export interface DiscountCall {
  /** "any": carries a 2-pick next to a 50-50 pick. "good": needs a better one next to it. "trio": only enough in a 3-pick. */
  verdict: "any" | "good" | "trio" | "no";
  /** How often the other pick of a 2-pick has to hit for the two to make money. */
  partner: number;
  title: string;
  why: string;
}

/**
 * Is a discount big enough, and what does it need next to it? `pays` is what the app shows for a 2-pick
 * with it in, null for the normal payout. One that pays a tenth less is worth what it would be at the
 * normal payout with this pick hitting a tenth less often.
 */
export function discountCall(p: number, { bars, payouts, minEv, pays = null }: { bars: Bars; payouts: PayoutTable; minEv: number; pays?: number | null }): DiscountCall {
  const normal = powerPays(payouts, 2);
  const shown = pays ?? normal;
  const less = shown < normal - 1e-9;
  const partner = (1 + marginFor(2, minEv)) / (shown * p);
  const need = needInHundred(bars.need);
  const other = needInHundred(partner);
  if (p * (shown / normal) >= bars.play) {
    const title = `Worth using: it hits about ${inHundred(p)} in 100`;
    return partner <= EVEN
      ? {
          verdict: "any",
          partner,
          title,
          why: `Each pick in a 2-pick normally has to hit ${need} in 100. Next to this one, ${less ? `even at ${times(shown)}, ` : ""}the other only has to hit ${other}, so nearly any normal pick will do.`,
        }
      : { verdict: "good", partner, title, why: `It still needs a good pick next to it: in a 2-pick${less ? ` at ${times(shown)}` : ""}, the other one has to hit ${other} in 100.` };
  }
  if (p < bars.trio) {
    return {
      verdict: "no",
      partner,
      title: `Skip it: it only hits about ${inHundred(p, bars.trio)} in 100`,
      why: `That discount is too small. A pick has to hit ${needInHundred(bars.trio)} in 100 in a 3-pick, or ${need} in a 2-pick.`,
    };
  }
  if (less) {
    return {
      verdict: "no",
      partner,
      title: `Skip it: ${times(shown)} is too little`,
      why: `It hits about ${inHundred(p)} in 100, but at ${times(shown)} ${other < 100 ? `the other pick would have to hit ${other}, and few do` : "no pick next to it makes up for that"}.`,
    };
  }
  return {
    verdict: "trio",
    partner,
    title: `Good in a 3-pick: it hits about ${inHundred(p)} in 100`,
    why: "That's enough with two others like it, but too close to breaking even in a 2-pick.",
  };
}

const USABLE: ReadonlySet<Verdict> = new Set<Verdict>(["play", "check", "trio", "number", "skip"]);

/** Who's in an entry already, as far as it's known. */
interface Taken {
  player?: string | null;
  gameKey?: string | null;
}

/**
 * The best pick to put next to these: from another game, and hitting at least so often. `judged` is sorted best
 * first, so a good one comes before one the desk would skip by itself.
 */
export function partnerFor<T extends PickCandidate>(judged: Judged<T>[], taken: Taken[], need: number): Judged<T> | null {
  const who = new Set(taken.flatMap((t) => (t.player ? [normName(t.player)] : [])));
  return judged.find((j) => USABLE.has(j.verdict) && countedOf(j.c) >= need && !who.has(normName(j.c.player)) && !taken.some((t) => t.gameKey === j.c.gameKey)) ?? null;
}

/** What to put next to a discount worth using: one pick, or two when that does about as well or better (see bestSize in lib/plain). None when nothing's good enough. */
function nextTo<T extends PickCandidate>(judged: Judged<T>[], d: Taken, p: number, call: DiscountCall, { payouts, minEv }: { payouts: PayoutTable; minEv: number }): Judged<T>[] {
  const one = partnerFor(judged, [d], call.partner);
  const two = one && partnerFor(judged, [d, one.c], 0);
  const entries = [one ? [one] : [], one && two ? [one, two] : []].flatMap((next) => {
    const entry = next.length ? findEntry(payouts, `power-${next.length + 1}`) : undefined;
    if (!entry) return [];
    const { ev, kelly } = evaluateEntry([p, ...next.map((j) => countedOf(j.c))], entry);
    return paysOff(entry.picks, ev, minEv) ? [{ next, picks: entry.picks, score: ev * kelly }] : [];
  });
  return bestSize(entries, (e) => e)?.next ?? [];
}

// ---------------------------------------------------------------------------
// The ones on PrizePicks' board

/** They come and go within hours, so one the board had longer ago than this isn't counted on. */
export const DISCOUNT_KEEP_MS = 30 * 60_000;
const SAME_GAME_MS = 4 * 3600_000;

/**
 * The discounts on PrizePicks' board, each with what the sportsbooks say about its normal number. `rows`: every
 * line as priced now, where the normal number is when it's still up. Null when no board that shows discounts was
 * read lately, which isn't the same as there being none.
 */
export function discountsOn({ board, rows, index, opts, now }: { board: FullBoard; rows: CheatRow[]; index: ExtraIndex | null; opts?: PriceOptions; now: number }): Discounts | null {
  const reads = Object.entries(board).flatMap(([league, b]) => (b.promos && now - Date.parse(b.at) <= DISCOUNT_KEEP_MS ? [{ league, at: b.at, promos: b.promos }] : []));
  if (reads.length === 0) return null;
  const list = reads.flatMap(({ at, promos }) => promos.filter((o) => o.sides.includes("over") && Date.parse(o.startsAt) > now).map((o) => seenDiscount(o, at, rows, index, opts)));
  return { list, leagues: reads.map((r) => r.league).sort(), at: reads.map((r) => r.at).sort()[0]! };
}

function seenDiscount(o: BoardPromo, seenAt: string, rows: CheatRow[], index: ExtraIndex | null, opts?: PriceOptions): SeenDiscount {
  const [who, stat, start] = [playerKey(o.player), canonStatKey(o.stat), Date.parse(o.startsAt)];
  const up = rows.find((r) => r.tier === "standard" && r.league.toUpperCase() === o.league && canonStatKey(r.stat) === stat && playerKey(r.player) === who && Math.abs(Date.parse(r.startsAt ?? "") - start) <= SAME_GAME_MS);
  const { id, league, player, line, startsAt } = o;
  const place = {
    team: up?.team ?? o.team ?? null,
    opponent: up?.opponent ?? o.opponent ?? null,
    ...(up?.game ? { game: up.game } : !o.team && o.game ? { game: { id: o.game, teams: o.teams ?? null } } : {}),
  };
  const was = (): CheatRow | null =>
    o.from == null ? null : { section: "board", adjustedPayout: null, league, player, team: null, opponent: null, startsAt, stat: o.stat, line: o.from, tier: "standard", side: "over", fair: null, books: [] };
  const lone = up ? null : was();
  const at = up ?? (lone && index ? priceSheetRow(lone, findPrices(index, lone), opts) : lone);
  const p = at?.fair == null ? null : (at.counted ?? at.fair);
  return { id, league, player: up?.player ?? player, ...place, stat: o.stat, line, startsAt, normal: at?.line ?? null, over: p == null ? null : at!.side === "over" ? p : 1 - p, books: at?.books ?? [], seenAt };
}

/** A discount on the board, judged. */
export interface FoundDiscount<T extends PickCandidate = PickCandidate> {
  d: SeenDiscount;
  /** How often More hits. Null when the desk can't say: a stat it hasn't tested, or no normal number to start from. */
  p: number | null;
  call: DiscountCall | null;
  /** What to put next to it when it's worth using: one pick from another game, or two. */
  next: Judged<T>[];
  /** The player as the desk's own lines have them, which is where word that they may not play is. */
  known: T | null;
}

const RANK: Record<DiscountCall["verdict"], number> = { any: 0, good: 1, trio: 2, no: 3 };

/** Whether a 2-pick with it can make money. */
export const carriesPair = (call: Pick<DiscountCall, "verdict"> | null): boolean => call?.verdict === "any" || call?.verdict === "good";

/** Whether it can be played as it is: worth using, with something to put next to it, and nobody who may sit out. */
export const canPlay = (f: Pick<FoundDiscount, "call" | "next" | "known">): boolean => carriesPair(f.call) && f.next.length > 0 && !(f.known && mayNotPlay(f.known));

/** The discounts still to play, the best first. `judged`: every line the desk has, best first (see judgeAll in lib/plain). */
export function foundDiscounts<T extends PickCandidate>(
  list: SeenDiscount[],
  judged: Judged<T>[],
  { bars, payouts, minEv, now }: { bars: Bars; payouts: PayoutTable; minEv: number; now: number },
): FoundDiscount<T>[] {
  return list
    .filter((d) => Date.parse(d.startsAt) > now && now - Date.parse(d.seenAt) <= DISCOUNT_KEEP_MS)
    .map((d): FoundDiscount<T> => {
      const who = normName(d.player);
      const mine = judged.filter((j) => j.c.league === d.league && normName(j.c.player) === who && Math.abs(Date.parse(j.c.startsAt ?? "") - Date.parse(d.startsAt)) <= SAME_GAME_MS);
      const known = (mine.find((j) => canonStatKey(j.c.stat) === canonStatKey(d.stat)) ?? mine[0])?.c ?? null;
      if (d.normal != null && d.line >= d.normal) return { d, p: null, call: { verdict: "no", partner: 1, title: "Skip it: that isn't a discount anymore", why: `PrizePicks' normal number is down to ${d.normal} now.` }, next: [], known };
      const p = d.normal == null ? null : discountChance({ ...d, normal: d.normal });
      const call = p == null ? null : discountCall(p, { bars, payouts, minEv });
      const own = { player: d.player, gameKey: known?.gameKey ?? gameKey(d.team, d.opponent, d.startsAt, d.player, d.game) };
      return { d, p, call, next: p != null && call && carriesPair(call) ? nextTo(judged, own, p, call, { payouts, minEv }) : [], known };
    })
    .sort((a, b) => (a.call ? RANK[a.call.verdict] : RANK.no) - (b.call ? RANK[b.call.verdict] : RANK.no) || (b.p ?? 0) - (a.p ?? 0));
}

/** The pick that's next to more than one of these, and next to how many: when it misses, each of those entries loses. Null when they all have their own. */
export function sharedPartner(found: Pick<FoundDiscount, "next">[]): { player: string; entries: number } | null {
  const beside = new Map<string, number>();
  for (const { next } of found) for (const { c } of next) beside.set(c.player, (beside.get(c.player) ?? 0) + 1);
  const [player, entries] = [...beside].sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
  return entries > 1 ? { player, entries } : null;
}

/** Opens PrizePicks with the discount filled in, and what goes next to it (see lineupLink). `byHand`: who has to be added there. */
export function discountLink(d: Pick<SeenDiscount, "id" | "player" | "line">, next: PickCandidate[]): { url: string; byHand: string[] } {
  const link = lineupLink<Pick<PickCandidate, "rowId" | "player" | "side" | "line">>([{ rowId: `pp_${d.id}`, player: d.player, side: "over", line: d.line }, ...next])!;
  return { url: link.url, byHand: link.missing.map((c) => c.player) };
}

/** Tuesday where the reader is: PrizePicks has discounts up all day. */
export const isTacoTuesday = (now: number): boolean => now > 0 && new Date(now).getDay() === 2;
