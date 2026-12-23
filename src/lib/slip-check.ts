import { backBy, isGoalieStat, listingMeans, oldReport, type Availability } from "@/lib/availability";
import { pricedAt, type BoardLine } from "@/lib/board-games";
import { injuryLabel } from "@/lib/context";
import { nextBest, oneTeam, type Bent, type BuildOptions } from "@/lib/entry-builder";
import { ageSeconds, ago, andList as list, dayLabel, pct, stamp, timeOfDay } from "@/lib/format";
import { countedOf, gameKey, goodOnOldPrices, normName, numberHolds, otherSide, turnedGood, type PickCandidate } from "@/lib/pick";
import { isCurrent } from "@/lib/pricing/fresh";
import { entryLabel, entryWith } from "@/lib/pricing/pickem";
import type { Side, Tier } from "@/lib/types";

/**
 * "Before you play": what may have changed on a slip since its picks went in. For each pick, is the
 * player expected to play, does PrizePicks still have that number, and has its chance dropped? What
 * the desk can't see is said as "couldn't check", never as fine. Once the entry is in, only who plays
 * still matters. Pure and client-safe.
 */

/** A slip leg, as far as checking it goes. */
export interface CheckLeg {
  id: string;
  league: string;
  player: string;
  team: string | null;
  opponent: string | null;
  stat: string;
  line: number;
  side: Side;
  tier: Tier;
  startsAt: string | null;
  fairAtAdd: number;
  addedAt: string;
}

/** A pick's market chance this much lower than when it was added is worth a look; less is price noise. */
export const FELL_BY = 0.02;
const SAME_GAME_MS = 12 * 3600_000;

const ms = (iso: string | null | undefined) => {
  const t = Date.parse(iso ?? "");
  return Number.isFinite(t) ? t : 0;
};
const sideWord = (s: Side) => (s === "over" ? "More" : "Less");

// ---------------------------------------------------------------------------
// What became of a pick's line

export interface PriceNow {
  /** The market's chance, and the one the pick is judged by. */
  fair: number;
  counted: number;
  source: "board" | "sheet";
  /** When the prices behind it were read. */
  asOf: string | null;
  /** When PrizePicks was last seen with this number. */
  seen: string | null;
  adjusted: boolean | null;
  /** The desk's line it came from, which says whether the number can still be counted on. None for goblins and demons. */
  pick?: PickCandidate;
}

export interface LineNow {
  /** The pick's own number and side, priced now. */
  price: PriceNow | null;
  /** The number is still up, priced or not. */
  listed: boolean;
  /** PrizePicks' number now, when it's another one; `pick` is the same side of it, when it's priced. */
  moved: { line: number; seen: string | null; pick: PickCandidate | null } | null;
  /** The only side PrizePicks offers at this number, when it isn't the pick's. */
  only?: Side;
}

export type LineIndex = Map<string, PickCandidate[]>;

const statOf = (l: { league: string; player: string; stat: string }) => `${l.league.toUpperCase()}|${normName(l.player)}|${normName(l.stat)}`;

/** Every standard line the desk can price, by player and stat. */
export function lineIndex(cands: PickCandidate[]): LineIndex {
  const out: LineIndex = new Map();
  for (const c of cands) out.set(statOf(c), [...(out.get(statOf(c)) ?? []), c]);
  return out;
}

/** The pick's side of a line. The cheat sheet lists only the side it leans to, so the other is read off it. Null when PrizePicks doesn't offer it. */
const onSide = (cs: PickCandidate[], side: Side): PickCandidate | null => cs.find((c) => c.side === side) ?? (cs[0] && !cs[0].oneWay ? otherSide(cs[0]) : null);

/** The desk's lines for a pick's player and stat, in the same game. */
function linesOf(leg: CheckLeg, index: LineIndex): PickCandidate[] {
  const start = Date.parse(leg.startsAt ?? "");
  return (index.get(statOf(leg)) ?? []).filter((c) => !(Math.abs(Date.parse(c.startsAt ?? "") - start) > SAME_GAME_MS));
}

/** A pick as the desk has it now: its own number and side, priced. Null for goblins and demons, and once the number moves. */
export function pickNow(leg: CheckLeg, index: LineIndex): PickCandidate | null {
  if (leg.tier !== "standard") return null;
  return onSide(
    linesOf(leg, index).filter((c) => c.line === leg.line),
    leg.side,
  );
}

/** `row`: the board line the pick was added from, if it's still there. Goblins and demons are only priced there. */
export function lineNow(leg: CheckLeg, index: LineIndex, row: BoardLine | undefined): LineNow {
  const sameTier = row?.row.tier === leg.tier;
  const up = sameTier && row.row.line === leg.line ? row : undefined;
  // The same board line at another number.
  const rowMoved = sameTier && !up ? { line: row.row.line, seen: row.row.observedAt, pick: null } : null;
  if (leg.tier !== "standard") {
    const side = up?.legs.find((l) => l.side === leg.side);
    const price: PriceNow | null =
      up && side
        ? { fair: side.fair, counted: side.counted, source: up.source === "sheet" ? "sheet" : "board", asOf: pricedAt(up), seen: up.row.observedAt, adjusted: null }
        : null;
    return { price, listed: up != null, moved: rowMoved };
  }

  const mine = linesOf(leg, index);
  const same = pickNow(leg, index);
  if (same) {
    const price: PriceNow = {
      fair: same.fair,
      counted: countedOf(same),
      source: same.rowId ? "board" : "sheet",
      asOf: same.pricesAsOf,
      seen: same.lineAsOf ?? null,
      adjusted: same.adjusted,
      pick: same,
    };
    return { price, listed: true, moved: null };
  }
  const other = mine.find((c) => c.line === leg.line);
  if (other) return { price: null, listed: true, moved: null, only: other.side };

  const newest = mine.reduce<PickCandidate | null>((m, c) => (!m || ms(c.lineAsOf) > ms(m.lineAsOf) ? c : m), null);
  // Still on the board at this number, seen later than any other: only its price is missing.
  if (up && ms(up.row.observedAt) >= ms(newest?.lineAsOf)) return { price: null, listed: true, moved: null };
  if (newest) {
    const pick = onSide(
      mine.filter((c) => c.line === newest.line),
      leg.side,
    );
    return { price: null, listed: false, moved: { line: newest.line, seen: newest.lineAsOf ?? null, pick } };
  }
  return { price: null, listed: false, moved: rowMoved };
}

// ---------------------------------------------------------------------------
// One pick

/** stop: don't play it as it is. look: think again. unknown: the desk couldn't check. */
export type CheckLevel = "stop" | "look" | "unknown";
const ORDER: CheckLevel[] = ["stop", "look", "unknown"];

export type FindingKind = "started" | "sits" | "moved" | "gone" | "fell" | "unpriced" | "old_prices" | "new_number" | "old_line" | "unconfirmed" | "old_report" | "no_report";

/** Findings that stop mattering once the entry is in. */
const MOVES: ReadonlySet<FindingKind> = new Set<FindingKind>(["moved", "gone", "fell", "new_number", "old_line"]);

export interface Finding {
  kind: FindingKind;
  level: CheckLevel;
  /** A few words to go next to the pick. Null when it's about the whole sport. */
  short: string | null;
  text: string;
  /** ESPN's own note. */
  detail?: string;
}

export interface LegCheck {
  leg: CheckLeg;
  /** Most serious first. */
  findings: Finding[];
  /** The worst of them; null when the pick is clear. */
  level: CheckLevel | null;
}

/**
 * before: nothing has started. under_way: a game has, so the entry is either in or can't be played as it is.
 * logged: the entry is in the ledger. After "before", numbers and prices don't matter any more.
 */
export type Stage = "before" | "under_way" | "logged";

export function stageOf(legs: CheckLeg[], logged: boolean, now: number): Stage {
  if (logged) return "logged";
  return legs.some((l) => hasStarted(l, now)) ? "under_way" : "before";
}

export const hasStarted = (l: { startsAt: string | null }, now: number) => ms(l.startsAt) > 0 && ms(l.startsAt) <= now;

export function checkLeg(leg: CheckLeg, line: LineNow, who: Availability, opts: { now: number; stage: Stage }): LegCheck {
  const { now, stage } = opts;
  const findings: Finding[] = [];
  const add: Add = (kind, level, short, text, detail) => findings.push({ kind, level, short, text, ...(detail ? { detail } : {}) });

  if (hasStarted(leg, now)) {
    if (stage !== "logged") add("started", "look", "The game has started", `The game started at ${timeOfDay(leg.startsAt)}, so PrizePicks won't take it now. If this entry is already in, ignore this.`);
  } else {
    whoPlays(leg, who, now, add);
    if (stage === "before") numberAndPrice(leg, line, now, add);
  }
  findings.sort((a, b) => ORDER.indexOf(a.level) - ORDER.indexOf(b.level));
  return { leg, findings, level: findings[0]?.level ?? null };
}

type Add = (kind: FindingKind, level: CheckLevel, short: string | null, text: string, detail?: string | null) => void;

function whoPlays(leg: CheckLeg, who: Availability, now: number, add: Add) {
  const i = who.injury;
  const means = listingMeans(i, leg.startsAt);
  if (i && means) {
    // Listed out, but due back for this game. Someone questionable is "due back" the same day, which says nothing new.
    const back = i.level === "questionable" || i.level === "day-to-day" ? null : backBy(i, leg.startsAt);
    add(
      "sits",
      means === "out" ? "stop" : "look",
      `Listed ${injuryLabel(i)}`,
      // Noon UTC: the same calendar day everywhere in the US.
      `Listed ${injuryLabel(i)}${i.updated ? ` as of ${stamp(i.updated)}` : ""}.${back ? ` Due back by ${dayLabel(`${back}T12:00:00Z`)}.` : ""}`,
      i.note,
    );
  }
  const g = who.goalie;
  if (g && !g.starts) {
    add(
      "sits",
      g.confirmed ? "stop" : "look",
      g.confirmed ? `${g.starter} is in goal instead` : `${g.starter} may be in goal instead`,
      g.confirmed ? `${g.starter} is confirmed in goal for ${leg.team}, so this player shouldn't play.` : `ESPN expects ${g.starter} in goal for ${leg.team} instead.`,
    );
  } else if (who.asOf && isGoalieStat(leg.league, leg.stat) && !g?.confirmed) {
    add("unconfirmed", "unknown", "Not confirmed in goal yet", g ? "Expected to start in goal, but not confirmed yet." : `ESPN doesn't say yet who starts in goal for ${leg.team ?? "this team"}.`);
  }
  if (!who.asOf) add("no_report", "unknown", null, `No injury report the desk can read for ${leg.league}.`);
  else if (oldReport(who.asOf, now)) add("old_report", "unknown", null, `The ${leg.league} injury report is from ${ago(ageSeconds(who.asOf, now))}: ESPN can't be reached for a newer one.`);
}

function numberAndPrice(leg: CheckLeg, line: LineNow, now: number, add: Add) {
  const { price, moved, listed, only } = line;
  if (only) {
    add("gone", "look", `PrizePicks only shows ${sideWord(only)} on it now`, `The desk only sees ${sideWord(only)} offered on this line now, not ${sideWord(leg.side)}: check the app still takes it.`);
    return;
  }
  if (moved) {
    const seen = moved.seen ? ` (seen ${timeOfDay(moved.seen)})` : "";
    // Last seen before the pick went in: the number may have come back since.
    if (ms(moved.seen) < ms(leg.addedAt)) {
      add("moved", "look", `PrizePicks had ${moved.line} earlier`, `The desk can't see ${leg.line} any more, and earlier PrizePicks had ${moved.line}${seen}. Check the number in the app.`);
      return;
    }
    const easier = leg.side === "over" ? moved.line < leg.line : moved.line > leg.line;
    const chance = moved.pick ? ` The sportsbooks give ${sideWord(leg.side)} ${moved.line} a ${pct(moved.pick.fair)} chance.` : "";
    add("moved", "stop", `PrizePicks has ${moved.line} now`, `PrizePicks has ${moved.line} now, not ${leg.line}${seen}: ${easier ? "easier" : "harder"} for a ${sideWord(leg.side)}.${chance}`);
    return;
  }
  if (!price && !listed) {
    add("gone", "look", "The desk can't see it any more", "The desk can't see this line any more. PrizePicks may have pulled it, or it only dropped off the free sheet: check the app still has it.");
    return;
  }
  if (!price) {
    add("unpriced", "unknown", "No price now, so that's from when you took it", "No book has a recent price on this number, so its chance is the one from when you added it.");
    return;
  }
  if (leg.fairAtAdd - price.fair >= FELL_BY) {
    const was = `${pct(leg.fairAtAdd)} when you added it`;
    add("fell", "look", `It was ${Math.round(leg.fairAtAdd * 100)} when you took it`, price.fair < 0.5 ? `The sportsbooks now lean the other way: a ${pct(price.fair)} chance, from ${was}.` : `Its chance is down to ${pct(price.fair)}, from ${was}.`);
  }
  const at = { now, startsAt: leg.startsAt };
  if (!isCurrent(price.asOf, at)) add("old_prices", "unknown", `Its prices are from ${ago(ageSeconds(price.asOf, now))}`, `Its prices are from ${ago(ageSeconds(price.asOf, now))}, too old this close to the start.`);
  if (price.pick && goodOnOldPrices(price.pick)) {
    const at = price.pick.since ? ` at ${timeOfDay(price.pick.since)}` : "";
    add("new_number", "look", "A new number, so wait for newer prices", `This number was new${at}, after the sportsbooks' prices were read. Most that look good on older prices don't on new ones, so wait for those.`);
  }
  if (price.pick && turnedGood(price.pick)) {
    const seen = price.seen ? ` (at ${timeOfDay(price.seen)})` : "";
    add("old_line", "look", "PrizePicks has probably changed this number", `The sportsbooks' prices moved after the desk last saw PrizePicks with ${leg.line}${seen}, so it has probably changed. Keep this pick only if the app still shows ${leg.line}.`);
  } else if (!isCurrent(price.seen, at) || (price.pick && !numberHolds(price.pick, now))) {
    add("old_line", "unknown", `Last seen in PrizePicks ${ago(ageSeconds(price.seen, now))}`, `PrizePicks' number was last seen ${ago(ageSeconds(price.seen, now))}: check the app still shows ${leg.line}.`);
  }
}

/** What became of a pick since it was taken, next to it. Null when nothing did; what couldn't be checked only counts when that's all there is. */
export function legNews({ findings }: LegCheck): string | null {
  const said = findings.filter((f) => f.short != null);
  const found = said.filter((f) => f.level !== "unknown");
  return (found.length ? found : said.slice(0, 1)).map((f) => f.short).join(". ") || null;
}

// ---------------------------------------------------------------------------
// The whole slip

export interface SlipCheck {
  /** Every pick, as it was checked, by its id. */
  legs: Map<string, LegCheck>;
  stage: Stage;
  /** The worst thing found: null when every pick is clear. */
  level: CheckLevel | null;
  headline: string;
  /** Picks to fix or look at, most serious first. */
  flagged: LegCheck[];
  /** Something here only matters while the entry isn't in: a number or a price that moved. */
  moving: boolean;
  /** What couldn't be checked, a line each. */
  unknowns: string[];
  /** What the entry pays if a player in doubt sits. */
  ifOut: string | null;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** `entry`: the entry type picked on the slip, e.g. "flex-5". */
export function checkSlip(checks: LegCheck[], opts: { stage: Stage; entry: string | null }): SlipCheck {
  const flagged = checks
    .filter((c) => c.level === "stop" || c.level === "look")
    .sort((a, b) => ORDER.indexOf(a.level!) - ORDER.indexOf(b.level!));
  const unsure = checks.filter((c) => c.level === "unknown");
  const sitting = flagged.filter((c) => c.findings.some((f) => f.kind === "sits")).map((c) => c.leg);
  return {
    legs: new Map(checks.map((c) => [c.leg.id, c])),
    stage: opts.stage,
    level: flagged[0]?.level ?? (unsure.length ? "unknown" : null),
    headline: headlineOf(flagged, unsure.length, opts.stage),
    flagged,
    moving: opts.stage === "before" && flagged.some((c) => c.findings.some((f) => MOVES.has(f.kind))),
    unknowns: unknownsOf(checks),
    ifOut: ifTheySit(
      opts.entry,
      checks.map((c) => c.leg),
      sitting,
    ),
  };
}

function headlineOf(flagged: LegCheck[], unsure: number, stage: Stage): string {
  const started = flagged.filter((c) => c.findings.some((f) => f.kind === "started")).length;
  const rest = flagged.length - started;
  if (stage === "logged") return rest ? `${plural(rest, "player")} in this entry may not play` : "No injury news on this entry's players";
  if (stage === "under_way") {
    return `${plural(started, "game has", "games have")} started${rest ? `, and ${plural(rest, "player")} may not play` : ""}`;
  }
  const stop = flagged.filter((c) => c.level === "stop").length;
  const look = flagged.length - stop;
  if (stop) return `Fix ${plural(stop, "pick")} before you play${look ? `, and look at ${look} more` : ""}`;
  if (look) return `${plural(look, "pick")} to look at before you play`;
  if (unsure) return `Nothing found, but ${plural(unsure, "pick")} couldn't be fully checked`;
  return "Nothing to fix: everyone is expected to play, PrizePicks had the same numbers at the last look, and no chance has dropped";
}

/** One line per thing the desk couldn't check; a missing or old injury report is said once for the sport. */
function unknownsOf(checks: LegCheck[]): string[] {
  const out: string[] = [];
  const noReport = new Map<string, { text: string; players: Set<string> }>();
  for (const c of checks) {
    for (const f of c.findings) {
      if (f.level !== "unknown") continue;
      if (f.kind === "no_report" || f.kind === "old_report") {
        const text = f.kind === "old_report" ? f.text : `Injuries couldn't be checked for ${c.leg.league}.`;
        const g = noReport.get(c.leg.league) ?? { text, players: new Set<string>() };
        noReport.set(c.leg.league, { text: g.text, players: g.players.add(c.leg.player) });
      }
      // A flagged pick says its own.
      else if (c.level === "unknown") out.push(`${c.leg.player}: ${f.text}`);
    }
  }
  for (const { text, players } of noReport.values()) out.push(`${text} Look for news on ${list([...players])} before you play.`);
  return out;
}

const label = (key: string) => {
  const [type, picks] = key.split("-");
  return entryLabel({ entryType: type === "power" ? "power" : "flex", picks: Number(picks) });
};

/** PrizePicks' no-show rule for this entry: a player who doesn't play comes out, and the entry pays as the next size down. */
export function ifTheySit(entry: string | null, legs: CheckLeg[], sitting: CheckLeg[]): string | null {
  if (!entry || legs.length < 2 || sitting.length === 0) return null;
  const rule = (out: CheckLeg[]): string => {
    const left = legs.filter((l) => !out.includes(l));
    const pays = entryWith(entry, left.length);
    if (!pays) return "is refunded";
    return oneTeam(left) ? "is refunded, because the picks left are all on one team" : `pays as a ${label(pays)}`;
  };
  if (sitting.length === 1) return `If ${sitting[0]!.player} doesn't play, PrizePicks takes that pick out and this ${label(entry)} ${rule(sitting)}.`;
  return `PrizePicks takes out any player who doesn't play: without ${sitting[0]!.player} this ${label(entry)} ${rule(sitting.slice(0, 1))}, and without ${
    sitting.length === 2 ? "both" : `all ${sitting.length}`
  } it ${rule(sitting)}.`;
}

// ---------------------------------------------------------------------------
// Swaps

export interface Swap {
  c: PickCandidate;
  bent: Bent[];
}

/**
 * The flagged picks a swap is worth offering for. One that may not play, has started or can't be found
 * takes any line that fits; one that can still be played (its number moved, its chance fell) only a likelier one.
 */
export function toReplace(flagged: LegCheck[], lines: Map<string, LineNow>): { id: string; beat: number | null }[] {
  return flagged.map((c) => {
    const playable = c.findings.every((f) => f.level === "unknown" || f.kind === "moved" || f.kind === "fell");
    const line = lines.get(c.leg.id);
    const now = line?.moved?.pick ? countedOf(line.moved.pick) : (line?.price?.counted ?? null);
    return { id: c.leg.id, beat: playable ? now : null };
  });
}

/**
 * The best line to put in for each pick in `replace`, by the rules the builder uses. `beat`: the chance
 * the pick still has, when it can be played: a worse line isn't offered. Nobody already on the slip is
 * offered, and each suggestion fits whichever of the others you take: it's checked against the slip as
 * it stands and the suggestions before it.
 */
export function swapsFor(
  slip: CheckLeg[],
  replace: { id: string; beat: number | null }[],
  usable: PickCandidate[],
  opts: Omit<BuildOptions, "minEdge">,
): Map<string, Swap> {
  const spots = slip.map((l) => ({ id: l.id, player: l.player, team: l.team, gameKey: gameKey(l.team, l.opponent, l.startsAt, l.player) }));
  const onSlip = new Set(slip.map((l) => normName(l.player)));
  const out = new Map<string, Swap>();
  for (const { id, beat } of replace) {
    const others = spots.filter((s) => s.id !== id);
    if (others.length === spots.length) continue;
    const best = nextBest(
      usable.filter((c) => !onSlip.has(normName(c.player)) && (beat == null || countedOf(c) > beat) && !oneTeam([...others, c])),
      [...others, ...[...out.values()].map((s) => s.c)],
      opts,
    );
    if (!best) continue;
    // In the same game as another suggestion only: taken on its own, it shares a game with nothing.
    const shares = others.some((s) => s.gameKey === best.c.gameKey);
    out.set(id, shares ? best : { ...best, bent: best.bent.filter((b) => b !== "same_game") });
  }
  return out;
}
