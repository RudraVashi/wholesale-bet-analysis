import { pickemOutcome, type LedgerBet, type LegResult } from "@/lib/ledger";
import { countWord, times } from "@/lib/plain";
import type { PayoutTable } from "@/lib/types";

/** How a slip is doing once its games start: what's hit so far, and what the entry pays, or still can. Pure and client-safe. */

export interface SlipScore {
  hits: number;
  misses: number;
  /** Picks that don't count: the player sat, or landed right on the number. */
  out: number;
  open: number;
  /** What it pays times the money put in, with everything left hitting. Null without an entry to go by. */
  pays: number | null;
}

export function slipScore(results: LegResult[], entry: Pick<LedgerBet, "entryKey" | "allHitPays" | "legs">, payouts: PayoutTable): SlipScore {
  const count = (...of: LegResult[]) => results.filter((r) => of.includes(r)).length;
  return {
    hits: count("hit"),
    misses: count("miss"),
    out: count("void", "push"),
    open: count("open"),
    pays: pickemOutcome({ ...entry, legs: results.map((r, i) => ({ ...entry.legs?.[i], result: r === "open" ? "hit" : r })) }, payouts).multiplier,
  };
}

export function scoreTitle({ hits, misses, out, open }: SlipScore): string {
  const counted = hits + misses;
  if (open === 0) return counted ? `${hits} of ${counted} hit` : "None of these counted";
  return counted + out === 0 ? "Nothing finished yet" : `${hits} hit, ${misses} missed so far`;
}

/** Under it: what that comes to. */
export function scoreLine({ hits, misses, out, open, pays }: SlipScore, power: boolean): string {
  if (pays == null) return "Each pick is scored once its game is over.";
  const left = hits + misses + open;
  const didnt = `${out === 1 ? "One" : countWord(out).replace(/^./, (c) => c.toUpperCase())} didn't count`;
  if (out && left === 1) return `${didnt}, and that leaves too few for an entry, so you get your money back.`;
  const smaller = out && left ? ` ${didnt}, so it's scored as a ${left}-pick.` : "";
  if (open === 0) return `${pays === 0 ? "It pays nothing." : pays === 1 ? "You get your money back." : `It pays ${times(pays)} your money.`}${smaller}`;
  if (pays === 0) return `It has already lost: ${power ? "one miss ends a Power Play" : "that's too many misses for a Flex Play"}.`;
  if (hits + misses + out === 0) return `It pays ${times(pays)} if they all hit. Each is scored once its game is over.`;
  return `Still alive: it pays ${times(pays)} if ${open === 1 ? "the last one hits" : "the rest hit"}.${smaller}`;
}
