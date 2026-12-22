import { oddsOfHits, picksToProve } from "@/lib/evidence";
import { monthDay } from "@/lib/format";
import { FEW, inHundred, needInHundred, type Bars } from "@/lib/plain";
import type { PregameRecord } from "@/lib/pregame";

/**
 * Is the desk any good? Answered the way "How to Use Statistics to Win on Prediction Markets" ranks
 * evidence, weakest first: how often the picks hit, whether that's more than luck, and where the
 * sportsbooks' prices were when the games started. The last says the most the soonest: results swing by
 * half a win a pick, closing prices by a few points. In plain words, and never better than it is.
 */

export type ProofLevel =
  /** Nothing scored yet by the rules in use. */
  | "none"
  | "early"
  /** The closing prices say its picks weren't good enough. */
  | "against"
  /** They say they were. */
  | "signs"
  | "strong";

export interface Proof {
  level: ProofLevel;
  title: string;
  why: string;
  facts: { label: string; text: string }[];
  /** How it did by the rules before these. */
  older: string | null;
}

/** Closing prices this few say nothing either way. */
const CLOSES_MIN = 20;
/** Averages this many errors from the bar are more than luck; from the second on, much more. */
const SURE_T = 2;
const STRONG = { t: 3, n: 100 };

const times = (p: number) => {
  const n = Math.round(p * 100);
  return n < 1 ? "less than once in 100 times" : n > 99 ? "nearly every time" : `${n} time${n === 1 ? "" : "s"} in 100`;
};

function hitWords({ hits, graded, expected }: PregameRecord["picks"]): string {
  const said = Math.round(expected);
  const off = Math.abs(hits - expected) <= Math.max(1, 0.05 * graded) ? "about what it said" : hits > expected ? `more than the ${said} it said` : `fewer than the ${said} it said`;
  return `${hits} of ${graded} good picks hit, ${off}.`;
}

/** Where the sportsbooks had the picks when the games started, next to what they need. */
function closeWords(c: NonNullable<PregameRecord["close"]>, need: number): string {
  const now = inHundred(c.closed, need);
  return `When the games started, the sportsbooks had them at ${now} in 100 on average. They need ${needInHundred(need)}.`;
}

/** "None of 4 entries hit." */
const entriesHit = ({ hit, scored }: Pick<PregameRecord, "hit" | "scored">) =>
  scored === 1 ? `The one entry ${hit ? "hit" : "missed"}.` : `${hit === 0 ? "None" : hit} of ${scored} entries hit.`;

/** Entries that hit, and how much of that is luck. */
function entryWords({ hit, scored, chances }: PregameRecord): string {
  const odds = oddsOfHits(chances, hit);
  const mean = chances.reduce((s, p) => s + p, 0);
  const [p, so] = hit < mean ? [odds.orFewer, hit === 0 ? "none" : `${hit} or fewer`] : [odds.orMore, `${hit} or more`];
  const each = `One like ${scored === 1 ? "it" : "these"} hits about ${times(mean / scored)}`;
  if (scored === 1) return `${entriesHit({ hit, scored })} ${each}.`;
  return `${entriesHit({ hit, scored })} ${each}, so ${so} out of ${scored} happens ${times(p)}.`;
}

/** What the record says about the picks the desk finds before games. `bars.trio` is what a good one needs. */
export function proofOf(r: PregameRecord, older: PregameRecord | null, bars: Bars): Proof {
  const need = bars.trio;
  const { graded } = r.picks;
  const facts: Proof["facts"] = [];
  if (graded > 0) facts.push({ label: "Hits", text: hitWords(r.picks) });
  if (r.close) facts.push({ label: "Last prices", text: closeWords(r.close, need) });
  if (r.scored > 0) facts.push({ label: "Entries", text: entryWords(r) });
  const edge = r.close && r.close.n >= CLOSES_MIN ? r.close.closed - need : graded > 0 ? r.picks.expected / graded - need : 0;
  const takes = picksToProve(edge, need);
  if (graded > 0 && takes != null) {
    facts.push({ label: "Proof", text: `At the edge these had, it takes about ${Number(takes.toPrecision(2)).toLocaleString("en-US")} picks before hits alone could rule out luck. This is ${graded}.` });
  }

  const before =
    older && older.picks.graded > 0
      ? [hitWords(older.picks), older.close ? closeWords(older.close, need) : null, older.scored > 0 ? entriesHit(older) : null].filter(Boolean).join(" ")
      : null;
  const out = (level: ProofLevel, title: string, why: string): Proof => ({ level, title, why, facts, older: before });

  if (graded === 0 && !r.close) {
    return older
      ? out("none", "Starting over, so nothing to show yet", `The desk changed how it chooses picks${r.since ? ` on ${monthDay(`${r.since}T18:00:00Z`)}` : ""}, and a record only says something about the rules that made it.`)
      : out("none", "Nothing to show yet", "Every good pick the desk finds before games is scored here the next day, hits and misses.");
  }
  const c = r.close && r.close.n >= CLOSES_MIN ? r.close : null;
  const t = c && c.se > 0 ? (c.closed - need) / c.se : 0;
  if (c && t <= -SURE_T) {
    return out("against", "Not good enough so far", "Its picks were short of what PrizePicks' payouts need by the time games started. Playing them loses money slowly, so hold off or keep it very small.");
  }
  if (c && t >= STRONG.t && c.n >= STRONG.n) {
    return out("strong", "Yes, going by the last prices", "The sportsbooks kept agreeing with its picks right up to the start. That's the best evidence there is short of years of results, and it can still lose on any night.");
  }
  if (c && t >= SURE_T) return out("signs", "Good signs, not proof", "So far the sportsbooks have agreed with its picks by the time games start. Keep bets small until there are more.");
  return out("early", "Too early to tell", graded < FEW ? "A few nights of picks can't tell skill from luck. Keep bets small until they can." : "What it has so far could still be luck, good or bad. Keep bets small until that changes.");
}
