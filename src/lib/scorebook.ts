import { appChance, type AppId, type AppLine } from "@/lib/apps";
import { outcomeOf, type BoxScore, type Outcome } from "@/lib/box-scores";
import { averageOf } from "@/lib/evidence";
import { extraFair, findPrices, playerKey, type ExtraIndex, type PriceOptions } from "@/lib/extra-books";
import { onePerPlayer } from "@/lib/good-picks";
import { BAR, IDEAS, RULES_ID, type Idea, type IdeaScore } from "@/lib/ideas";
import { booksNeeded, countedOf } from "@/lib/pick";
import { isGood } from "@/lib/plain";
import { spreadFor } from "@/lib/pricing/move";
import { seenOnList } from "@/lib/pricing/fresh";
import { LEAD_MS } from "@/lib/pregame";
import type { NightFacts } from "@/lib/night-check";
import type { Look } from "@/lib/replay";
import { canonStatKey } from "@/lib/research";
import type { Side } from "@/lib/types";

/**
 * Everything the desk judged in a day, scored: every line in every app, and not only the few it liked. Each is held
 * against the sportsbooks' prices when it was first seen, five minutes later and at the start, and against what the
 * player did. A night has some thirty picks and thousands of lines, so this says within weeks whether the chances are
 * right, where the picks alone take a season. What the ideas would have picked is worked out in the same go (see
 * lib/ideas). Made from the price log the morning after (see lib/server/scorebook), so nothing here costs a look any
 * time. Pure.
 */

const MIN = 60_000;
/** A price this long before the start still counts as the last one. */
const CLOSE_WITHIN_MS = 12 * MIN;
/** What a line is worth this long after it was first seen: about when someone gets to it. */
export const LATER_MS = 5 * MIN;
/** With no look near that time there's no telling. */
const LATER_BY_MS = 12 * MIN;
/** Good for this long is good at two looks in a row: the desk's own are two minutes apart. */
const STOOD_MS = 100_000;

export type AnyApp = "prizepicks" | AppId;

/** One line: a player's number at one app. The chances are of More. */
export interface LineScore {
  app: AnyApp;
  player: string;
  team: string | null;
  opponent: string | null;
  stat: string;
  line: number;
  startsAt: string;
  /** When it was first judged, what the sportsbooks said, what the desk counted, and how many there were. */
  at: string;
  over: number;
  counted: number;
  books: number;
  /** The last look that still had it. */
  until: string;
  /** What the sportsbooks said of this number five minutes later, and in their last prices before the start. Null when there's no telling. */
  later: number | null;
  close: number | null;
  /** The player's number. Null when the player was out or there's no telling. */
  actual?: number | null;
}

/** A pick the rules or an idea would have made. */
export interface PickScore {
  player: string;
  team: string | null;
  opponent: string | null;
  stat: string;
  line: number;
  side: Side;
  startsAt: string;
  at: string;
  /** What the desk counted for it, and what the sportsbooks said: then, five minutes later and at the start. */
  chance: number;
  said: number;
  later: number | null;
  close: number | null;
  /** How long it stayed up, in minutes. */
  up: number;
  books: number;
  result?: "hit" | "miss" | "push" | "out" | null;
}

/** Lines whose likelier side the sportsbooks gave about the same chance, and all of them together. */
export interface Band {
  app: AnyApp;
  league: string;
  when: "found" | "start";
  /** From this chance up, to the next (see BANDS). 0 for every line. */
  from: number;
  n: number;
  /** Their chances added up, the desk's own for the same sides, and how many hit. */
  said: number;
  counted: number;
  hit: number;
  /** Games they're from, and each game's (hits - chances) squared, added up: lines of one game aren't separate tests. */
  games: number;
  off: number;
}

/** A league's game day, scored. */
export interface ScoredLeague {
  v: 1;
  league: string;
  day: string;
  /** When it was scored. */
  at: string;
  /** Games in the log, and those of the day with a box score. */
  games: number;
  over: number;
  /** Games that weren't over, or couldn't be read, the last time. */
  waiting?: number;
  looks: number;
  /** The first look: the prices weren't being saved before it. */
  from: string | null;
  /** The longest the desk went without new prices while one of its games was an hour and a half away or less. */
  gap: { from: string; minutes: number } | null;
  lines: number;
  /** Lines without a result, by why. */
  left: Record<string, number>;
  bands: Band[];
  picks: Record<string, PickScore[]>;
  /** What the desk had at the time next to this (see lib/night-check). */
  facts?: NightFacts;
}

export const BANDS = [0.5, 0.52, 0.54, 0.56, 0.58, 0.6, 0.65] as const;
const bandOf = (p: number): number => BANDS.findLast((b) => p >= b) ?? BANDS[0];

const lineKey = (l: { app: AnyApp; player: string; stat: string; line: number }) => `${l.app}|${playerKey(l.player)}|${canonStatKey(l.stat)}|${l.line}`;
const gameOf = (l: { team: string | null; opponent: string | null; startsAt: string; player: string }) => (l.team && l.opponent ? [l.team, l.opponent].sort().join("-") : l.startsAt);
const round = (p: number) => Number(p.toFixed(4));

/** What the sportsbooks say of More at a number, whoever has it up. */
export function saidOver(index: ExtraIndex, l: { league: string; player: string; stat: string; line: number; startsAt: string }, opts: PriceOptions): number | null {
  const est = extraFair(findPrices(index, l), l.line, { ...opts, spread: spreadFor(l.league, l.stat, opts.spreads) });
  return est ? round(est.over) : null;
}

const onSide = (over: number, side: Side): number => (side === "over" ? over : round(1 - over));

function resultOf(o: Outcome, p: { line: number; side: Side }): PickScore["result"] {
  if ("unknown" in o) return null;
  if ("out" in o) return "out";
  return o.actual === p.line ? "push" : o.actual > p.line === (p.side === "over") ? "hit" : "miss";
}

type Found = Omit<PickScore, "close" | "up" | "result">;

/** One league's game day as its looks go by. `ideas`: those that count for the day, next to the rules. */
export function scorebook(league: string, day: string, ideas: Idea[] = IDEAS.filter((i) => i.since <= day)) {
  const lines = new Map<string, LineScore>();
  const picks = new Map<string, Map<string, Found>>([RULES_ID, ...ideas.map((i) => i.id)].map((id) => [id, new Map()]));
  /** Those whose worth five minutes on has been looked up, or can't be. */
  const later = new WeakSet<LineScore | Found>();
  let before: Look | null = null;
  /** Since when each good line has been good without a break. */
  let good = new Map<string, number>();
  let looks = 0;
  let from: string | null = null;
  let gap: ScoredLeague["gap"] = null;

  /** The last prices before the games that started since then. */
  const settle = (until: number) => {
    if (!before) return;
    for (const l of lines.values()) {
      const start = Date.parse(l.startsAt);
      if (l.close != null || start > until || start <= before.at || start - before.at > CLOSE_WITHIN_MS) continue;
      l.close = saidOver(before.index, { ...l, league }, before.opts);
    }
  };
  const see = (key: string, at: string, startsAt: string, first: () => Omit<LineScore, "until" | "later" | "close"> | null) => {
    const had = lines.get(key);
    // A start that was put off takes its line along.
    if (had) return void Object.assign(had, { until: at, startsAt });
    const l = first();
    if (l) lines.set(key, { ...l, until: at, later: null, close: null });
  };

  const ofApp = (l: AppLine, look: Look, at: string) =>
    see(lineKey(l), at, l.startsAt, () => {
      const [got, over] = [appChance(l, look.index, look.opts), saidOver(look.index, l, look.opts)];
      if (!got || over == null) return null;
      return { app: l.app, player: l.player, team: l.team ?? null, opponent: l.opponent ?? null, stat: l.stat, line: l.line, startsAt: l.startsAt, at, over, counted: round(got.over), books: got.books };
    });

  return {
    look(look: Look): void {
      const now = look.at;
      const at = new Date(now).toISOString();
      settle(now);
      const near = look.judged.some((j) => Date.parse(j.c.startsAt ?? "") - now <= LEAD_MS) || [...lines.values()].some((l) => Date.parse(l.startsAt) > (before?.at ?? now) && Date.parse(l.startsAt) - now <= LEAD_MS);
      const minutes = before ? (now - before.at) / MIN : 0;
      if (before && near && minutes > (gap?.minutes ?? 0)) gap = { from: new Date(before.at).toISOString(), minutes: Math.round(minutes * 10) / 10 };
      looks += 1;
      from ??= at;

      for (const { c } of look.judged) {
        if (c.basis !== "books" || !c.startsAt) continue;
        const over = (p: number) => onSide(round(p), c.side);
        const l = { app: "prizepicks" as const, player: c.player, team: c.team, opponent: c.opponent, stat: c.stat, line: c.line, startsAt: c.startsAt };
        see(lineKey(l), at, c.startsAt, () => ({ ...l, at, over: over(c.fair), counted: over(countedOf(c)), books: c.books.length }));
      }
      for (const l of look.apps) if (Date.parse(l.startsAt) > now && seenOnList(l.seenAt, now)) ofApp(l, look, at);
      for (const l of [...lines.values(), ...[...picks.values()].flatMap((of) => [...of.values()])]) {
        const since = now - Date.parse(l.at);
        if (later.has(l) || since < LATER_MS || Date.parse(l.startsAt) <= now) continue;
        later.add(l);
        const over = since <= LATER_BY_MS ? saidOver(look.index, { ...l, league }, look.opts) : null;
        l.later = over != null && "side" in l ? onSide(over, l.side) : over;
      }

      good = new Map(look.judged.filter((j) => isGood(j.verdict)).map((j) => [j.c.key, good.get(j.c.key) ?? now]));
      const stood = (key: string) => now - (good.get(key) ?? now) >= STOOD_MS;
      for (const idea of [null, ...ideas]) {
        const mine = picks.get(idea?.id ?? RULES_ID)!;
        const takes = look.judged.filter((j) => (idea ? idea.takes(j, { bars: look.bars, stood: stood(j.c.key), index: look.index, opts: look.opts }) : isGood(j.verdict)));
        // As the desk notes them: one a player, and the one it had for as long as it's good.
        for (const { lead } of onePerPlayer(takes, (j) => Number(mine.has(j.c.key)))) {
          const { c } = lead;
          if (mine.has(c.key) || !c.startsAt) continue;
          mine.set(c.key, { player: c.player, team: c.team, opponent: c.opponent, stat: c.stat, line: c.line, side: c.side, startsAt: c.startsAt, at, chance: round(countedOf(c)), said: round(c.fair), later: null, books: c.books.length });
        }
      }
      before = look;
    },

    /** The day with its results. `now`: when it's scored. */
    done(games: BoxScore[], now: number): { scored: ScoredLeague; lines: LineScore[] } {
      settle(Infinity);
      const left: Record<string, number> = {};
      const outcomes = new Map<string, Outcome>();
      const done = [...lines.entries()].map(([key, l]): LineScore => {
        const o = outcomeOf(l, games);
        outcomes.set(key, o);
        const why = "actual" in o ? null : "out" in o ? "player out" : o.unknown;
        if (why) left[why] = (left[why] ?? 0) + 1;
        return { ...l, actual: "actual" in o ? o.actual : null };
      });
      const ofIdea = (id: string): PickScore[] =>
        [...picks.get(id)!.values()].map((p) => {
          const key = lineKey({ app: "prizepicks", ...p });
          const [l, o] = [lines.get(key), outcomes.get(key)];
          const up = l ? Math.max(0, Math.round((Date.parse(l.until) - Date.parse(p.at)) / MIN)) : 0;
          return { ...p, startsAt: l?.startsAt ?? p.startsAt, close: l?.close == null ? null : onSide(l.close, p.side), up, result: o ? resultOf(o, p) : null };
        });
      const inLog = new Set(done.map(gameOf));
      return {
        scored: {
          v: 1,
          league,
          day,
          at: new Date(now).toISOString(),
          games: inLog.size,
          over: games.filter((g) => g.final).length,
          looks,
          from,
          gap,
          lines: done.length,
          left,
          bands: bandsOf(league, done),
          picks: Object.fromEntries([...picks.keys()].map((id) => [id, ofIdea(id)])),
        },
        lines: done,
      };
    },
  };
}

/** How often lines hit next to the chance they were given, when they were found and at the start. Only those with enough sportsbooks for the desk to judge. */
export function bandsOf(league: string, lines: LineScore[]): Band[] {
  const bands = new Map<string, Band & { by: Map<string, number> }>();
  const add = (l: LineScore, when: Band["when"], over: number, counted: number) => {
    const side: Side = over >= 0.5 ? "over" : "under";
    const p = onSide(over, side);
    const hit = Number(l.actual! > l.line === (side === "over"));
    for (const from of [0, bandOf(p)]) {
      const key = `${l.app}|${when}|${from}`;
      const b = bands.get(key) ?? { app: l.app, league, when, from, n: 0, said: 0, counted: 0, hit: 0, games: 0, off: 0, by: new Map() };
      b.n += 1;
      b.said += p;
      b.counted += onSide(counted, side);
      b.hit += hit;
      b.by.set(gameOf(l), (b.by.get(gameOf(l)) ?? 0) + hit - p);
      bands.set(key, b);
    }
  };
  for (const l of lines) {
    if (l.actual == null || l.actual === l.line || l.books < booksNeeded({ league, stat: l.stat })) continue;
    add(l, "found", l.over, l.counted);
    if (l.close != null) add(l, "start", l.close, l.close);
  }
  return [...bands.values()].map(({ by, ...b }) => ({ ...b, said: round(b.said), counted: round(b.counted), games: by.size, off: round([...by.values()].reduce((s, x) => s + x * x, 0)) }));
}

/** The same band of several nights or leagues together: how many lines, how often they said they'd hit and did, and the error in the difference. */
export interface Together {
  n: number;
  games: number;
  said: number;
  counted: number;
  hit: number;
  se: number;
}
export function together(bands: Band[]): Together | null {
  const sum = (of: (b: Band) => number) => bands.reduce((s, b) => s + of(b), 0);
  const n = sum((b) => b.n);
  if (n === 0) return null;
  return { n, games: sum((b) => b.games), said: sum((b) => b.said) / n, counted: sum((b) => b.counted) / n, hit: sum((b) => b.hit) / n, se: Math.sqrt(sum((b) => b.off)) / n };
}

/** What a pick has to hit in an entry of three to get its money back. */
const EVEN = Math.cbrt(1 / 6);

/**
 * How an idea is doing against the rules, on the nights since it was written down. It's settled once: by the first
 * picks that fill the bar, so looking every night doesn't give a lucky week its chance.
 */
export function ideaScore(idea: Idea, days: ScoredLeague[]): IdeaScore {
  const nights = days.filter((d) => d.day >= idea.since && d.picks[idea.id]);
  const priced = (id: string) =>
    nights
      .flatMap((d) => (d.picks[id] ?? []).flatMap((p) => (p.close == null ? [] : [{ key: `${d.day}|${d.league}|${playerKey(p.player)}|${canonStatKey(p.stat)}|${p.line}|${p.side}`, at: p.at, x: p.close, group: `${d.day}|${gameOf(p)}` }])))
      .sort((a, b) => (a.at < b.at ? -1 : 1));
  const [rules, mine] = [priced(RULES_ID), priced(idea.id)];
  const score: IdeaScore = { id: idea.id, nights: new Set(nights.map((d) => d.day)).size, picks: mine.length, close: averageOf(mine)?.mean ?? null, seen: 0, gap: null, se: null, verdict: "waiting" };
  const [had, has] = [new Set(rules.map((p) => p.key)), new Set(mine.map((p) => p.key))];

  if (idea.kind === "more") {
    const added = mine.filter((p) => !had.has(p.key));
    const got = averageOf(added.slice(0, BAR.picks));
    if (!got) return score;
    const gap = got.mean - EVEN;
    return { ...score, seen: Math.min(added.length, BAR.picks), gap, se: got.se, verdict: added.length < BAR.picks ? "waiting" : gap >= BAR.errors * got.se ? "passed" : "failed" };
  }
  // The first ones that fill it: enough in all, and enough of each kind to compare.
  let [n, kept, out] = [0, 0, 0];
  while (n < rules.length && (n < BAR.picks || Math.min(kept, out) < BAR.least)) {
    if (has.has(rules[n]!.key)) kept += 1;
    else out += 1;
    n += 1;
  }
  const full = n >= BAR.picks && Math.min(kept, out) >= BAR.least;
  const [a, b] = [averageOf(rules.slice(0, n).filter((p) => has.has(p.key))), averageOf(rules.slice(0, n).filter((p) => !has.has(p.key)))];
  const seen = Math.min(n, BAR.picks);
  if (!a || !b) return { ...score, seen };
  const [gap, se] = [a.mean - b.mean, Math.hypot(a.se, b.se)];
  return { ...score, seen, gap, se, verdict: !full ? "waiting" : gap >= Math.max(BAR.better, BAR.errors * se) ? "passed" : "failed" };
}
