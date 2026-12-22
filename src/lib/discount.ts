import { countedOf, normName, type PickCandidate } from "@/lib/pick";
import { fittedSpreads, moveChance, spreadFor, statName } from "@/lib/pricing/move";
import { findEntry } from "@/lib/pricing/pickem";
import { inHundred, marginFor, needInHundred, times, topPayout, type Bars, type Judged, type Verdict } from "@/lib/plain";
import type { PayoutTable } from "@/lib/types";

/**
 * PrizePicks' discounts: Flash Sales and, on Tuesdays, "Tacos". For a few hours it lowers one player's
 * number, so More hits far more often than it has to. None of the desk's sources say which numbers are
 * discounted, so they're typed in from the app. Pure and client-safe.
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

const PAIR = "power-2";

/** What a 2-pick pays when both hit. */
export const pairPays = (payouts: PayoutTable): number => {
  const pair = findEntry(payouts, PAIR);
  return (pair && topPayout(pair)) || 3;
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
  const normal = pairPays(payouts);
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

/**
 * The best pick to put next to a discount: from another game, and likely enough for the two to make
 * money. `judged` is sorted best first, so a good one comes before one the desk would skip by itself.
 */
export function partnerFor<T extends PickCandidate>(judged: Judged<T>[], { player, gameKey }: { player?: string | null; gameKey?: string | null }, need: number): Judged<T> | null {
  const who = player ? normName(player) : null;
  return judged.find((j) => USABLE.has(j.verdict) && countedOf(j.c) >= need && j.c.gameKey !== gameKey && normName(j.c.player) !== who) ?? null;
}

/** Tuesday where the reader is: PrizePicks has discounts up all day. */
export const isTacoTuesday = (now: number): boolean => now > 0 && new Date(now).getDay() === 2;
