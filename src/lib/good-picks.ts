import { dayKey, dayLabel, timeOfDay } from "@/lib/format";
import { countedOf, kindOf, normName, type PickCandidate, type PickRecord, type PickResult } from "@/lib/pick";
import { byVerdict, callWords, countWord, entryTitle, inHundred, isGood, needInHundred, plainPick, whyVerdict, type Bars, type Call, type Judged } from "@/lib/plain";
import type { NightPick, PregameStatus } from "@/lib/pregame";

/**
 * The day's good picks in one list: the ones to play now, the ones to check in the app first, and the
 * ones that were good earlier with what became of them. A pick stays on it once its game starts, so the
 * list can't quietly drop the ones that missed. A player is on it once: on Dec 21, 2026 all of its seven
 * picks were one player's, which is one bet that looked like seven. Pure and client-safe.
 */

/** A pick on the list. `top`: it's its day's pick of the day. `also`: the player's others that day, which mostly win or lose with it. */
export type GoodPick<T extends PickCandidate = PickCandidate> = Judged<T> & { top: boolean; also: GoodPick<T>[] };

const whoOf = (c: PickCandidate) => `${c.league}|${normName(c.player)}|${dayKey(c.startsAt)}`;

/** Picks by player and day, in order: the one `rank` puts highest leads, else the first. */
export function onePerPlayer<J extends Judged>(picks: J[], rank: (j: J) => number = () => 0): { lead: J; also: J[] }[] {
  const by = new Map<string, J[]>();
  for (const j of picks) by.set(whoOf(j.c), [...(by.get(whoOf(j.c)) ?? []), j]);
  return [...by.values()].map((own) => {
    const lead = own.reduce((a, b) => (rank(b) > rank(a) ? b : a));
    return { lead, also: own.filter((j) => j !== lead) };
  });
}

/** What became of a pick that was good. */
export type PastState =
  | Exclude<PickResult, "open">
  /** Its game is on. */
  | "playing"
  /** It should be over, and there's no result yet. */
  | "waiting"
  /** Box scores can't say. */
  | "unscored"
  /** Not started, and not good anymore. */
  | "left";

export interface PastPick extends Pick<NightPick, "league" | "player" | "team" | "opponent" | "stat" | "line" | "side" | "startsAt" | "chance" | "at"> {
  key: string;
  state: PastState;
  /** The player's number, from the box score. */
  actual: number | null;
  /** A little short by itself: it was good as part of that day's entry. */
  carried: boolean;
  /** "left": why it isn't good anymore. */
  why: string | null;
  top: boolean;
}

interface Day<P> {
  /** YYYY-MM-DD. */
  day: string;
  /** "Today", "Yesterday", "Mon, Dec 14". */
  label: string;
  picks: P[];
}

export interface GoodPicks<T extends PickCandidate = PickCandidate> {
  /** Good right now: the soonest day first, and in each the pick of the day, then the best. */
  now: Day<GoodPick<T>>[];
  /** A little short by itself, and in the entry the desk would play now: only good with the others. */
  carried: GoodPick<T>[];
  /** Good if the app still shows the number. */
  look: GoodPick<T>[];
  /** Good only next to prices older than PrizePicks' number, on players with nothing better: the desk waits for new ones. */
  waiting: T[];
  /** Good before and not now, latest day first. */
  past: Day<PastPick>[];
}

export interface GoodInput<T extends PickCandidate> {
  judged: Judged<T>[];
  /** Picks in the entry the desk would play now. */
  inEntry: Pick<ReadonlyMap<string, unknown>, "has">;
  pregame: Pick<PregameStatus, "today" | "before"> | null | undefined;
  /** Every saved pick of the day, and the one to show now, saved or not. */
  records: PickRecord[];
  shown: PickRecord | null;
  bars: Bars;
  now: number;
}

const HOUR = 3600_000;
/** A game is taken to be on for this long when nothing has said how the pick went. */
const ON_FOR_MS = 4 * HOUR;

const dayOf = (ms: number) => dayKey(new Date(ms).toISOString())!;

function dayName(day: string, now: number): string {
  if (day === dayOf(now)) return "Today";
  if (day === dayOf(now + 24 * HOUR)) return "Tomorrow";
  if (day === dayOf(now - 24 * HOUR)) return "Yesterday";
  return dayLabel(`${day}T18:00:00Z`);
}

const GONE = "PrizePicks changed its number or took it down.";

/** What took a pick's place: PrizePicks' line on the same player and stat that day at another number. The one seen last, on the pick's side where both are listed. */
export function numberNow<T>(p: Pick<PickCandidate, "league" | "player" | "stat" | "startsAt" | "line" | "side">, lines: Iterable<T>, of: (x: T) => PickCandidate): T | null {
  // There are thousands of lines on a few hundred players, so each name is looked at once.
  const names = new Map<string, boolean>();
  const same = (player: string) => names.get(player) ?? names.set(player, normName(player) === normName(p.player)).get(player)!;
  const order = (c: PickCandidate) => `${c.lineAsOf ?? ""}|${Number(c.side === p.side)}`;
  let best: T | null = null;
  for (const x of lines) {
    const c = of(x);
    if (c.league !== p.league || c.line === p.line || !same(c.player) || normName(c.stat) !== normName(p.stat) || dayKey(c.startsAt) !== dayKey(p.startsAt)) continue;
    if (!best || order(c) > order(of(best))) best = x;
  }
  return best;
}

/** "PrizePicks changed it to 12.5 at 5:12 PM". The time is left out when the number was up before `at`: it went back and forth. */
export const changedWords = (now: Pick<PickCandidate, "line" | "since">, at: string): string =>
  `PrizePicks changed it to ${now.line}${now.since && Date.parse(now.since) > Date.parse(at) ? ` at ${timeOfDay(now.since)}` : ""}`;

/** Why a pick that was good isn't anymore, going by how its line is judged now, or the one that took its place. `listed`: whether that one's on the list. */
function leftWhy(p: Omit<PastPick, "state" | "why" | "carried">, j: Judged | undefined, judged: Judged[], bars: Bars, listed: (j: Judged) => boolean): string {
  const now = j ?? numberNow(p, judged, (x) => x.c);
  if (!now) return GONE;
  const changed = j ? "" : `${changedWords(now.c, p.at)}. `;
  if (now.c.side === p.side) {
    if (changed && listed(now)) return `${changed}It's still good at ${now.c.line}, so that one's on the list now.`;
    if (now.verdict !== "skip") return `${changed}${whyVerdict(now, bars)}`;
  }
  const chance = inHundred(now.c.side === p.side ? countedOf(now.c) : 1 - countedOf(now.c), bars.trio);
  return `${changed ? `${changed}At ${now.c.line} it` : "Prices moved: it"} hits about ${chance} times in 100${changed ? "" : " now"}, and it needs ${needInHundred(bars.trio)}.`;
}

export function goodPicks<T extends PickCandidate>({ judged, inEntry, pregame, records, shown, bars, now }: GoodInput<T>): GoodPicks<T> {
  // The same line can be up again the next day, so a pick is its key and its day.
  const idOf = (key: string, startsAt: string | null) => `${dayKey(startsAt) ?? "?"}|${key}`;
  const daily = records.filter((r) => kindOf(r) === "pick");
  const tops = new Set([...daily, ...(shown && kindOf(shown) === "pick" ? [shown] : [])].map((r) => idOf(r.key, r.startsAt)));
  const mark = (j: Judged<T>): GoodPick<T> => ({ ...j, top: tops.has(idOf(j.c.key, j.c.startsAt)), also: [] });
  const order = (a: GoodPick, b: GoodPick) => Number(b.top) - Number(a.top) || byVerdict(a, b);
  const only = (want: (j: Judged<T>) => boolean) => judged.filter(want).map(mark).sort(order);
  // The one to play leads its player's, then the one the check noted, for as long as it's good: that's the one with a result to come.
  const noted = new Set(pregame?.today?.picks.map((p) => idOf(p.id, p.startsAt)));
  const rank = (g: GoodPick<T>) => 4 * Number(g.top) + 2 * Number(inEntry.has(g.c.key)) + Number(noted.has(idOf(g.c.key, g.c.startsAt)));
  const each = (picks: GoodPick<T>[]) => onePerPlayer(picks, rank).map(({ lead, also }) => ({ ...lead, also }));
  const good = each(only((j) => isGood(j.verdict)));
  const carried = only((j) => !isGood(j.verdict) && inEntry.has(j.c.key));
  const look = each(only((j) => j.verdict === "number" && !inEntry.has(j.c.key)));
  const shownFor = new Set([...good, ...carried, ...look].map((g) => whoOf(g.c)));
  const waiting = onePerPlayer(judged.filter((j) => j.reason === "moved_since" && !shownFor.has(whoOf(j.c)))).map((w) => w.lead.c);

  const days = new Map<string, GoodPick<T>[]>();
  for (const g of good) {
    const day = dayKey(g.c.startsAt)!;
    days.set(day, [...(days.get(day) ?? []), g]);
  }

  const listed = new Set([...good, ...carried, ...look].flatMap((g) => [g, ...g.also]).map((g) => idOf(g.c.key, g.c.startsAt)));
  const lines = new Map(judged.map((j) => [idOf(j.c.propKey, j.c.startsAt), j]));
  const isListed = (j: Judged) => listed.has(idOf(j.c.key, j.c.startsAt));
  const today = dayOf(now);
  const past = new Map<string, PastPick>();
  const put = (p: Omit<PastPick, "state" | "why" | "carried">, result?: PickResult, unscored?: boolean) => {
    const id = idOf(p.key, p.startsAt);
    if (listed.has(id)) return;
    const start = Date.parse(p.startsAt ?? "");
    const state: PastState = result && result !== "open" ? result : start > now ? "left" : unscored ? "unscored" : now - start < ON_FOR_MS ? "playing" : "waiting";
    const next: PastPick = { ...p, state, carried: p.chance < bars.trio, why: state === "left" ? leftWhy(p, lines.get(idOf(p.key.slice(0, p.key.lastIndexOf("|")), p.startsAt)), judged, bars, isListed) : null };
    const had = past.get(id);
    // Noted by the check before games and saved as the pick of the day: whichever knows how it went says so.
    past.set(id, had ? { ...(hasResult(had) || !hasResult(next) ? had : next), at: had.at < p.at ? had.at : p.at, top: had.top || p.top } : next);
  };
  for (const { id, result, skip, actual = null, ...p } of [...(pregame?.today?.picks ?? []), ...(pregame?.before?.picks ?? [])]) {
    put({ ...p, key: id, actual, top: tops.has(idOf(id, p.startsAt)) }, result, skip);
  }
  // The pick of the day can be from before the check started. Days without any other good pick don't come back for it.
  const recent = new Set([today, ...[...past.values()].map((p) => dayKey(p.startsAt))]);
  for (const r of daily) {
    if (!recent.has(r.day)) continue;
    const { league, player, team, opponent, stat, line, side, startsAt, actual = null } = r;
    put({ key: r.key, league, player, team, opponent, stat, line, side, startsAt, chance: countedOf(r), at: r.lockedAt, actual, top: true }, r.result);
  }
  const before = new Map<string, PastPick[]>();
  for (const p of [...past.values()].sort(byStart)) {
    // One for a later day was good earlier today.
    const day = [dayKey(p.startsAt) ?? today, today].sort()[0]!;
    before.set(day, [...(before.get(day) ?? []), p]);
  }

  const named = <P>(m: Map<string, P[]>): Day<P>[] => [...m].map(([day, picks]) => ({ day, label: dayName(day, now), picks }));
  return {
    now: named(days).sort((a, b) => a.day.localeCompare(b.day)),
    carried,
    look,
    waiting,
    past: named(before).sort((a, b) => b.day.localeCompare(a.day)),
  };
}

const hasResult = (p: PastPick) => p.state === "hit" || p.state === "miss" || p.state === "push" || p.state === "void";
const byStart = (a: PastPick, b: PastPick) => (a.startsAt ?? "").localeCompare(b.startsAt ?? "") || a.player.localeCompare(b.player) || a.stat.localeCompare(b.stat);

// ---------------------------------------------------------------------------
// In words

/** Players with a good pick now: one player's count as one. */
export const goodCount = (g: GoodPicks): number => g.now.reduce((n, d) => n + d.picks.length, 0);

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const asMany = (n: number) => (n === 1 ? "it" : n === 2 ? "both" : `all ${countWord(n)}`);

/** Which of the good picks the desk would play now, and with what. `n`: how many there are. */
function entryWords({ entry, legs }: NonNullable<Call["entry"]>, short: number, n: number): string {
  const as = `, as a ${entryTitle(entry)}.`;
  const own = legs.length - short;
  if (own === 0) return `But ${countWord(short)} that are a little short by themselves are worth playing together${as}`;
  const which = own === n ? asMany(n) : `${countWord(own)} of them`;
  return short === 0
    ? `The desk would play ${which} together${as}`
    : `The desk would play ${which} with ${countWord(short)} more ${short === 1 ? "that's a little short by itself" : "that are a little short by themselves"}${as}`;
}

/**
 * The top of the page: how many there are and what that means. `then`: what they add up to, when the
 * desk would play them or is about to. `entry`: that's an entry, on the Picks page. `again`: the numbers are being looked
 * at again (see useCheatSheet).
 */
export function goodWords(list: GoodPicks, call: Call, bars: Bars, opts: { early?: boolean; nextLookAt?: string | null; again?: boolean } = {}): { title: string; why: string; then: string | null; entry: boolean } {
  const n = goodCount(list);
  const said = call.kind === "play" || call.kind === "check" ? null : callWords(call.kind, call, bars, opts);
  if (n > 0 || !said) {
    return {
      title: n > 0 ? (opts.again ? `Checking ${plural(n, "good pick")}\u2026` : `${plural(n, "good pick")} right now`) : "No pick is good by itself right now",
      why: `A pick is good when it should hit at least ${needInHundred(bars.trio)} times in 100, enough to make money in a 3-pick over time. Good isn't safe: it still misses about 4 times in 10.`,
      then: call.entry ? entryWords(call.entry, list.carried.length, n) : (said?.why ?? null),
      entry: call.entry != null,
    };
  }
  const look = list.look.length;
  if (look > 0) {
    return {
      title: `No sure ones right now, ${look} to check`,
      why: `${look === 1 ? "One pick" : `${look} picks`} would be good, but PrizePicks has probably changed the number since the desk last saw it. Only play ${look === 1 ? "it" : "one"} if the app still shows the number below.`,
      then: null,
      entry: false,
    };
  }
  return { title: opts.early ? "No good picks yet" : "No good picks right now", why: said.why, then: null, entry: false };
}

/** What the desk is waiting for before it calls more picks good. Null when it isn't. */
export function waitingWords(waiting: Pick<PickCandidate, "player">[]): string | null {
  const [first, second, ...rest] = waiting.map((c) => c.player);
  if (!first) return null;
  const who = !second ? first : rest.length === 0 ? `${first} and ${second}` : `${first} and ${countWord(rest.length + 1)} others`;
  return `PrizePicks put up new numbers on ${who} after the desk read the sportsbooks' prices. They look good on the old prices, but most like that don't on new ones, so the desk is waiting for those.`;
}

/** Above a player's other good picks. */
export const ALSO_WORDS = "They mostly win or lose together, so play one of them, not several.";
export const alsoTitle = ({ c, also }: Pick<GoodPick, "c" | "also">): string => `${also.length} more on ${c.player}`;

/** How a day's good picks did: "5 of 9 hit, 2 to come". Null before any has finished. */
export function pastScore(picks: PastPick[]): string | null {
  const done = picks.filter((p) => p.state === "hit" || p.state === "miss");
  if (done.length === 0) return null;
  const open = picks.filter((p) => p.state === "playing" || p.state === "waiting").length;
  return `${done.filter((p) => p.state === "hit").length} of ${done.length} hit${open ? `, ${open} to come` : ""}`;
}

/** The day has no pick of the day, only the closest to one. Null when it has one, or the closest one's game has started. `lines`: everything that's up now. */
export function closestWords(shown: PickRecord | null, lines: PickCandidate[], bars: Bars, now: number): string | null {
  if (!shown || kindOf(shown) !== "lean" || Date.parse(shown.startsAt ?? "") <= now) return null;
  const live = lines.find((c) => c.key === shown.key);
  const changed = live ? null : numberNow(shown, lines, (c) => c);
  const at = `${shown.player}, ${plainPick(shown).toLowerCase()}, at about ${inHundred(countedOf(live ?? shown), bars.need)}`;
  return `No pick of the day yet: that takes ${needInHundred(bars.need)} in 100, enough for a 2-pick. ${
    live ? `The closest is ${at}.` : `The closest was ${at}. ${changed ? `${changedWords(changed, shown.lockedAt)}.` : `Since then ${GONE}`}`
  }`;
}
