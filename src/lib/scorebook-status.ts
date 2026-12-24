import { IDEAS, RULES_ID, type IdeaScore } from "@/lib/ideas";
import type { Finding } from "@/lib/night-check";
import { ideaScore, together, type AnyApp, type ScoredLeague, type Together } from "@/lib/scorebook";

/**
 * What the scored nights come to, for the pages: how every line did next to its chance, what the rules' picks were
 * worth by the time you'd have played them, how the ideas are doing, and what the desk found when it last checked
 * itself. Pure.
 */

/** A game day, gone over (see lib/server/scorebook). */
export interface ScoredDay {
  day: string;
  /** When that last began, and how many times it has. */
  at: string;
  tries: number;
  /** It's being gone over now, so what's here is from the time before. */
  open?: true;
  /** Everything's in: nothing failed, and no game is still to come. */
  done: boolean;
  failed: string[];
  leagues: Record<string, ScoredLeague>;
  findings: Finding[];
}

export interface ScorebookStatus {
  /** Nights scored, and the first of them. */
  nights: number;
  since: string | null;
  /** Every line in each app next to how often it hit. The same players are in all of them, so they don't add up to more proof. */
  apps: ({ app: AnyApp } & Together)[];
  /** PrizePicks' lines by the chance they were given when they were found. */
  bands: ({ from: number } & Together)[];
  /** What the rules' picks were worth when they were found, five minutes later and at the start, on those where all three are known. */
  picks: { n: number; found: number; later: number; close: number } | null;
  ideas: IdeaScore[];
  /** The last night the desk checked. */
  last: { day: string; done: boolean; findings: Finding[] } | null;
}

const APPS: AnyApp[] = ["prizepicks", "underdog", "sleeper", "dabble"];

/** `days`: the nights gone over, the oldest first. */
export function scorebookStatus(days: ScoredDay[]): ScorebookStatus {
  const scored = days.filter((d) => Object.keys(d.leagues).length);
  const leagues = scored.flatMap((d) => Object.values(d.leagues));
  const found = leagues.flatMap((l) => l.bands).filter((b) => b.when === "found");
  const picks = leagues.flatMap((l) => l.picks[RULES_ID] ?? []).flatMap((p) => (p.later == null || p.close == null ? [] : [{ found: p.said, later: p.later, close: p.close }]));
  const mean = (of: "found" | "later" | "close") => picks.reduce((s, p) => s + p[of], 0) / picks.length;
  const last = days.findLast((d) => d.findings.length);
  return {
    nights: scored.length,
    since: scored[0]?.day ?? null,
    apps: APPS.flatMap((app) => {
      const t = together(found.filter((b) => b.app === app && b.from === 0));
      return t ? [{ app, ...t }] : [];
    }),
    bands: [...Map.groupBy(found.filter((b) => b.app === "prizepicks" && b.from > 0), (b) => b.from)].map(([from, of]) => ({ from, ...together(of)! })).sort((a, b) => a.from - b.from),
    picks: picks.length ? { n: picks.length, found: mean("found"), later: mean("later"), close: mean("close") } : null,
    ideas: IDEAS.map((idea) => ideaScore(idea, leagues)),
    last: last ? { day: last.day, done: last.done, findings: last.findings } : null,
  };
}

/** Lines it takes before what they come to is worth a sentence. */
const ENOUGH = 500;

/** Every line in a sentence, for next to the picks' own record. Null while there are too few. */
export function everyLine({ apps }: Pick<ScorebookStatus, "apps">): string | null {
  const t = apps.find((a) => a.app === "prizepicks");
  if (!t || t.n < ENOUGH) return null;
  const [said, hit] = [Math.round(t.said * 100), Math.round(t.hit * 100)];
  const words = Math.abs(t.hit - t.said) <= 2 * t.se ? "so its chances come true" : t.hit > t.said ? "more than it said" : "less than it said";
  return `The desk said ${said} in 100 for all ${t.n.toLocaleString("en-US")} PrizePicks lines it judged, good or not, and ${hit} in 100 hit, ${words}.`;
}
