import type { Alert, SentAlert } from "@/lib/alerts";
import { playerKey } from "@/lib/extra-books";
import { atTime, timeOfDay } from "@/lib/format";
import { inHundred, plainStat, pressWord } from "@/lib/plain";
import { LEAD_MS, type NightPick } from "@/lib/pregame";
import { canonStatKey } from "@/lib/research";
import { together, type LineScore, type ScoredLeague } from "@/lib/scorebook";
import type { TrackLine } from "@/lib/track";

/**
 * The desk checks itself. While games are near it says when prices stop coming, since what a page shows is old within
 * minutes then. And the morning after, once the night has been gone over again from the saved prices (see
 * lib/scorebook), it holds what it did against what it should have done: every fault found by hand so far, a number that
 * wasn't PrizePicks' any more, a pick that changed sides, a night of one player, is looked for here. Pure.
 */

const MIN = 60_000;

// ---------------------------------------------------------------------------
// Prices that stopped

/** With a game near they're read every two minutes. The spare steps in after five, and reads each game every ten. */
export const STOPPED_MS = 15 * MIN;
/** After saying so once, this long before saying it again. */
const AGAIN_MS = 60 * MIN;

export interface Silence {
  league: string;
  /** When the last prices came in, ms. Null when there were none today. */
  last: number | null;
  /** The next game's start, ms. */
  start: number;
}

/**
 * The leagues whose prices have stopped with a game near, the one that starts the soonest first.
 * `last`: when each league last had new ones. `awake`: since when the desk has been running without a break, as a PC that
 * just woke up has old prices and nothing's wrong.
 */
export function silentLeagues(games: Iterable<readonly [string, readonly number[]]>, last: ReadonlyMap<string, number>, awake: number, now: number): Silence[] {
  const out: Silence[] = [];
  for (const [league, starts] of games) {
    const start = Math.min(...starts.filter((t) => t > now));
    if (!(start - now <= LEAD_MS)) continue;
    const read = last.get(league) ?? null;
    if (now - Math.max(read ?? 0, start - LEAD_MS, awake) >= STOPPED_MS) out.push({ league, last: read, start });
  }
  return out.sort((a, b) => a.start - b.start);
}

const iso = (t: number) => new Date(t).toISOString();

/** What to say about prices now, given what went out today: that they stopped, that they're back, or nothing. `last`: when each league last had new ones. */
export function alarmDue(sent: SentAlert[], silent: Silence[], last: ReadonlyMap<string, number>, now: number): Alert | null {
  // The last thing said of each league. One whose games ran out before its prices came back stays as it was, and is nothing to the others.
  const told = new Map(sent.flatMap((s) => {
    const [kind, what, league] = s.key.split("|");
    return kind === "prices" ? [[league!, { what, at: Date.parse(s.at) }] as const] : [];
  }));
  const say = (state: "stopped" | "back", league: string, title: string, message: string): Alert => ({ kind: "prices", key: `prices|${state}|${league}|${iso(now)}`, title, message, url: null, who: [] });
  for (const [league, { what, at }] of told) {
    const read = last.get(league) ?? 0;
    if (what === "stopped" && read > at) return say("back", league, "Prices are back", `New ${league} prices came in at ${timeOfDay(iso(read))}. What the desk shows for them is up to date again.`);
  }
  const silence = silent.find(({ league }) => told.get(league)?.what !== "stopped");
  if (!silence || sent.some((s) => s.key.startsWith("prices|stopped") && now - Date.parse(s.at) < AGAIN_MS)) return null;
  const { league, last: read, start } = silence;
  const since = read == null ? `The desk has no ${league} prices` : `No new ${league} prices since ${atTime(iso(read), now)}`;
  return say("stopped", league, "Prices have stopped", `${since}, and the next game starts at ${timeOfDay(iso(start))}. What the desk shows for ${league} may be out of date, so hold off on those until you hear they're back.`);
}

// ---------------------------------------------------------------------------
// The morning after

/** A league's night as the desk had it at the time, next to what going over it again gives. Counted while its lines are at hand. */
export interface NightFacts {
  /** Picks it noted while prices were being saved, and those going over them again doesn't give. */
  noted: number;
  missing: string[];
  /** PrizePicks' numbers on its free list, held against PropLine's at the same minute, and those that weren't the same. */
  compared: number;
  differ: string[];
  /** Results held against the player's own log, and those that weren't the same. */
  results: number;
  wrong: string[];
  /** Picked on one side and then on the other. */
  turned: string[];
  /** The player with the most picks. */
  most: { player: string; picks: number } | null;
}

/** The free list and PropLine are read at different moments: a number that changes in between is on one of them first. */
const APART_MS = 5 * MIN;

const said = (p: Pick<NightPick, "player" | "side" | "line" | "stat">) => `${p.player} ${pressWord(p.side).toLowerCase()} than ${p.line} ${plainStat(p.stat)}`;

/** `noted`: the picks the desk noted that night. `listed`: the free list's lines for it. Both this league's only. */
export function nightFacts({ scored, lines, noted, listed }: { scored: ScoredLeague; lines: LineScore[]; noted: NightPick[]; listed: TrackLine[] }): NightFacts {
  const propOf = (p: { player: string; stat: string }) => `${playerKey(p.player)}|${canonStatKey(p.stat)}`;
  const mine = Map.groupBy(lines.filter((l) => l.app === "prizepicks"), propOf);
  const again = new Set((scored.picks.rules ?? []).map((p) => `${propOf(p)}|${p.line}|${p.side}`));
  const from = Date.parse(scored.from ?? "");
  const live = noted.filter((p) => Date.parse(p.at) >= from);

  const held = listed.flatMap((l) => {
    const t = Date.parse(l.last.at);
    if (l.tier !== "standard") return [];
    const theirs = mine.get(propOf(l)) ?? [];
    const up = (x: LineScore, room: number) => Date.parse(x.at) - room <= t && t <= Date.parse(x.until) + room;
    if (theirs.some((x) => x.line === l.line && up(x, APART_MS))) return [null];
    // Only where PropLine clearly had another number, well before and well after.
    const other = theirs.find((x) => up(x, -APART_MS));
    return other ? [`${l.player} ${l.line} ${plainStat(l.stat)}, where PropLine had ${other.line}`] : [];
  });
  const results = noted.flatMap((p) => {
    const l = mine.get(propOf(p))?.find((x) => x.line === p.line);
    return p.actual == null || l?.actual == null ? [] : [{ p, box: l.actual }];
  });
  const turned = [...Map.groupBy(noted, propOf).values()].filter((ps) => new Set(ps.map((p) => p.side)).size > 1);
  const most = [...Map.groupBy(noted, (p) => playerKey(p.player)).values()].sort((a, b) => b.length - a.length)[0];
  return {
    noted: live.length,
    missing: live.filter((p) => !again.has(`${propOf(p)}|${p.line}|${p.side}`)).map(said),
    compared: held.length,
    differ: held.filter((d) => d != null),
    results: results.length,
    wrong: results.filter(({ p, box }) => p.actual !== box).map(({ p, box }) => `${p.player} had ${box} ${plainStat(p.stat)} in the box score and ${p.actual} in the player's log`),
    turned: turned.map((ps) => `${ps[0]!.player}, ${plainStat(ps[0]!.stat)}`),
    most: most ? { player: most[0]!.player, picks: most.length } : null,
  };
}

/** `note`: worth knowing. `wrong`: a fault in the desk, which goes to the phone. */
export type Level = "fine" | "note" | "wrong";
export interface Finding {
  id: string;
  level: Level;
  text: string;
}

/**
 * Shares of a night that are more than the odd one out, and how many it takes to say so. A few picks may differ with
 * nothing wrong: at the time a pick of yours keeps its side, and one in an entry comes before a player's others.
 */
const MISSED = { some: 0.2, share: 0.5, least: 4 };
const DIFFERS = { share: 0.15, least: 30 };
const UNSCORED = 0.25;
/** Picks on one player that are too many for a night. */
const SAME_PLAYER = 4;
/** Chances are held against hits over this many nights: one says little. */
export const CHANCE_NIGHTS = 14;
const CHANCE = { lines: 500, games: 10, errors: 3 };

const some = (xs: string[]) => `${xs.slice(0, 3).join("; ")}${xs.length > 3 ? `; and ${xs.length - 3} more` : ""}`;
const many = (n: number) => n.toLocaleString("en-US");

/** What the desk has to say about a night. `before`: the nights before it, for what takes more than one to see. `last`: it won't be tried again. */
export function nightCheck(tonight: ScoredLeague[], before: ScoredLeague[] = [], failed: string[] = [], last = true): Finding[] {
  const out: Finding[] = [];
  const add = (id: string, level: Level, text: string) => out.push({ id, level, text });
  if (failed.length) add("failed", "wrong", `Part of the night couldn't be gone over: ${some(failed)}.`);
  const facts = tonight.flatMap((s) => (s.facts ? [s.facts] : []));
  const all = <K extends "missing" | "differ" | "wrong" | "turned">(k: K) => facts.flatMap((f) => f[k]);
  const sum = (k: "noted" | "compared" | "results") => facts.reduce((n, f) => n + f[k], 0);

  const gap = tonight.flatMap((s) => (s.gap ? [{ ...s.gap, league: s.league }] : [])).sort((a, b) => b.minutes - a.minutes)[0];
  if (gap && gap.minutes * MIN >= STOPPED_MS) add("prices", "note", `No new ${gap.league} prices for ${Math.round(gap.minutes)} minutes from ${timeOfDay(gap.from)}, with games about to start.`);
  else if (gap) add("prices", "fine", `Before games, prices never came more than ${Math.ceil(gap.minutes)} minutes apart.`);

  const [noted, missing] = [sum("noted"), all("missing")];
  if (missing.length >= MISSED.least && missing.length >= MISSED.some * noted)
    add("again", missing.length >= MISSED.share * noted ? "wrong" : "note", `Going over the saved prices again doesn't give ${missing.length} of the ${noted} picks the desk noted: ${some(missing)}.`);
  else if (noted) add("again", "fine", missing.length ? `Going over the saved prices again gave ${noted - missing.length} of its ${noted} picks.` : `Going over the saved prices again gave ${noted === 1 ? "the same pick" : `the same ${noted} picks`}.`);

  const [compared, differ] = [sum("compared"), all("differ")];
  if (compared >= DIFFERS.least) {
    if (differ.length >= DIFFERS.share * compared) add("numbers", "wrong", `${differ.length} of ${compared} numbers weren't what PrizePicks' free list had at the time: ${some(differ)}.`);
    else add("numbers", "fine", `PrizePicks' numbers matched its free list: ${compared - differ.length} of ${compared}.`);
  }

  const turned = all("turned");
  // The desk only turns once the other side is good (see lib/shown), so it's the prices that did.
  if (turned.length) add("sides", "note", `Picked one way and later the other, as the prices turned: ${some(turned)}.`);
  else if (facts.some((f) => f.most)) add("sides", "fine", "No pick changed sides.");
  const most = facts.flatMap((f) => (f.most ? [f.most] : [])).sort((a, b) => b.picks - a.picks)[0];
  if (most && most.picks >= SAME_PLAYER) add("player", "note", `${most.player} was in ${most.picks} of the night's picks.`);

  const [results, wrong] = [sum("results"), all("wrong")];
  if (wrong.length) add("results", "wrong", `Two sources don't agree on a result: ${some(wrong)}.`);
  else if (results) add("results", "fine", `${results === 1 ? "The pick's result was" : `All ${results} results were`} the same from a second source.`);

  const lines = tonight.reduce((n, s) => n + s.lines, 0);
  // A player who sat out has no result to find.
  const lost = tonight.reduce((n, s) => n + Object.entries(s.left).reduce((m, [why, x]) => m + (why === "player out" ? 0 : x), 0), 0);
  const waiting = last ? 0 : tonight.reduce((n, s) => n + (s.waiting ?? 0), 0);
  if (waiting) add("scored", "note", `${waiting === 1 ? "A game wasn't" : `${waiting} games weren't`} over yet when it looked. It tries again later: ${many(lines - lost)} of ${many(lines)} lines scored so far.`);
  else if (lines) add("scored", lost > UNSCORED * lines ? "wrong" : "fine", lost > UNSCORED * lines ? `${many(lost)} of ${many(lines)} lines couldn't be scored.` : `${many(lines - lost)} of ${many(lines)} lines scored.`);

  const nights = [...before, ...tonight];
  const t = together(nights.flatMap((s) => s.bands).filter((b) => b.app === "prizepicks" && b.when === "found" && b.from === 0));
  if (t && t.n >= CHANCE.lines && t.games >= CHANCE.games) {
    const over = new Set(nights.map((s) => s.day)).size;
    const words = `${over === 1 ? "That night" : `Over ${over} nights`} the likelier side of ${many(t.n)} lines was to hit ${inHundred(t.said)} times in 100, and hit ${inHundred(t.hit)}`;
    const off = Math.abs(t.hit - t.said) >= CHANCE.errors * t.se;
    add("chances", off ? "wrong" : "fine", off ? `${words}. That's further off than luck explains.` : `${words}: ${Math.abs(t.hit - t.said) <= t.se ? "as good as the same" : "within what luck does"}.`);
  }
  return out;
}

/** What to say when the prices it reads can't be saved, since `at`. */
export const logFinding = (at: string): Finding => ({ id: "log", level: "wrong", text: `The prices it reads haven't been saved since ${timeOfDay(at)}, so games since then can't be scored. The PC's disk may be full.` });

/** For the phone, when something's wrong. Null when nothing is. */
export function checkAlert(day: string, findings: Finding[]): Alert | null {
  const wrong = findings.filter((f) => f.level === "wrong");
  if (!wrong.length) return null;
  return { kind: "check", key: `check|${day}`, title: "The desk found a fault in itself", message: [...wrong.map((f) => f.text), "It's about how the desk works, not about a bet. Ask Claude to look at it."].join("\n"), url: null, who: [] };
}
