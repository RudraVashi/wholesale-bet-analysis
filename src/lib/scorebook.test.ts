import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { BoxScore } from "@/lib/box-scores";
import { appLinesAt, eveningAt, LATE, MIN, RULES_THEN, TIP } from "@/lib/evening.pretend";
import { BAR, IDEAS, LOCK, RULES_ID, type Idea } from "@/lib/ideas";
import { RULES } from "@/lib/pregame";
import { looksIn, replayer } from "@/lib/replay";
import { bandsOf, ideaScore, scorebook, together, type LineScore, type PickScore, type ScoredLeague } from "@/lib/scorebook";

const DAY = "2026-12-25";
const player = (name: string, team: string, stats: Record<string, number> | null) => ({ id: name, name, team, stats });
const GAMES: BoxScore[] = [
  {
    id: "1",
    league: "NBA",
    start: new Date(TIP).toISOString(),
    teams: ["BOS", "NYK"],
    final: true,
    players: [player("Left Behind", "BOS", { points: 24, totalRebounds: 3 }), player("Two Books", "BOS", { points: 2, totalRebounds: 9 }), player("Steady Edge", "NYK", { points: 9, totalRebounds: 8 }), player("Coin Flip", "NYK", { points: 15, totalRebounds: 1 }), player("Hurt Knee", "NYK", null)],
  },
  { id: "2", league: "NBA", start: new Date(LATE).toISOString(), teams: ["DEN", "UTA"], final: true, players: [player("Late Game", "DEN", { points: 30, totalRebounds: 4 })] },
];

/** The made-up evening, gone over from `from` minutes before the first game to the start of the second. */
function evening({ from = 100, every = 2, skip = (m: number) => m < -1000 } = {}) {
  const [desk, book] = [replayer("NBA", DAY), scorebook("NBA", DAY, IDEAS)];
  desk.rules(RULES_THEN);
  for (let m = from; m > -120; m -= every) {
    if (skip(m)) continue;
    const now = TIP - m * MIN;
    desk.apps({ at: new Date(now).toISOString(), lines: appLinesAt(now) });
    const look = desk.look(eveningAt(m), now);
    if (look) book.look(look);
  }
  return book.done(GAMES, LATE + 4 * 3600_000);
}
const brief = (p: PickScore) => [p.player, p.side, p.line, Math.round((TIP - Date.parse(p.at)) / MIN), p.chance, p.result];

describe("the picking rules", () => {
  /**
   * If this fails, a change has altered what the desk picks. The rules are locked until LOCK.picks of their picks have
   * been scored, or there's no telling how good they are. If the change fixes something broken, say so in the commit
   * and change what's expected here. If it's meant to pick better, it's an idea: write it down in lib/ideas instead.
   */
  it("are locked: the same evening gives the same picks", () => {
    assert.deepEqual([RULES, LOCK.rules], [4, 4], "new rules start their own record");
    const { scored } = evening();
    assert.deepEqual(scored.picks[RULES_ID]!.map(brief), [
      ["Steady Edge", "under", 7.5, 100, 0.5923, "miss"],
      ["Left Behind", "over", 20.5, 58, 0.617, "hit"],
      ["Late Game", "over", 24.5, -2, 0.5866, "hit"],
    ]);
  });

  it("leave out who may not play, what two sportsbooks say, and a number the sportsbooks have just moved on", () => {
    const first = evening({ from: 60, skip: (m) => m < 60 });
    assert.deepEqual(first.scored.picks[RULES_ID]!.map((p) => p.player), ["Left Behind", "Steady Edge"], "seen for the first time, there's no older price to doubt it by");
    const seen = evening({ from: 62, skip: (m) => m < 60 });
    assert.deepEqual(seen.scored.picks[RULES_ID]!.map((p) => p.player), ["Steady Edge"], "the number may be on its way up at PrizePicks too");
  });
});

describe("a day gone over", () => {
  const { scored, lines } = evening();

  it("scores every line it judged, in every app, and not only the picks", () => {
    assert.equal(scored.lines, lines.length);
    const has = (app: string, player: string, line: number) => lines.find((l) => l.app === app && l.player === player && l.line === line);
    assert.deepEqual([has("prizepicks", "Coin Flip", 14.5)?.actual, has("prizepicks", "Two Books", 5.5)?.actual, has("underdog", "Late Game", 22.5)?.actual], [15, 9, 30]);
    assert.deepEqual([has("prizepicks", "Hurt Knee", 17.5)?.actual, scored.left], [null, { "player out": 1 }]);
    // The number PrizePicks moved to is a line of its own, and the first one ends where it was taken down.
    const [was, is] = [has("prizepicks", "Left Behind", 20.5)!, has("prizepicks", "Left Behind", 22.5)!];
    assert.deepEqual([was.until, is.at], [new Date(TIP - 42 * MIN).toISOString(), new Date(TIP - 40 * MIN).toISOString()]);
  });

  it("holds each against the prices when it was found, five minutes later and at the start", () => {
    const l = lines.find((x) => x.app === "prizepicks" && x.player === "Left Behind" && x.line === 20.5)!;
    // Found near even, long before the sportsbooks went up two.
    assert.deepEqual([l.over, l.later], [0.5215, 0.5215]);
    assert.ok(l.close! > 0.6, "the last prices are for the number it had, though PrizePicks has another by then");
    const late = lines.find((x) => x.app === "prizepicks" && x.player === "Late Game")!;
    assert.ok(late.over < 0.545 && late.close! > 0.585);
  });

  it("says how long a pick stayed up and what it was worth by the time someone got to it", () => {
    const p = scored.picks[RULES_ID]!.find((x) => x.player === "Left Behind")!;
    assert.deepEqual([p.up, p.later, p.close], [16, p.said, p.said]);
    assert.equal(scored.picks[RULES_ID]!.find((x) => x.player === "Steady Edge")!.up, 98);
  });

  it("counts a pick once, however many looks it's in", () => {
    for (const picks of Object.values(scored.picks)) assert.equal(new Set(picks.map((p) => p.player)).size, picks.length);
  });

  it("says how long the desk went without looking while a game was near", () => {
    assert.equal(scored.gap?.minutes, 2);
    const out = evening({ skip: (m) => m < 50 && m > 20 }).scored;
    assert.deepEqual(out.gap, { from: new Date(TIP - 50 * MIN).toISOString(), minutes: 30 });
    assert.deepEqual(evening({ from: 600, every: 4, skip: (m) => m > 96 && m < 560 }).scored.gap?.minutes, 4, "nothing's near ten hours before");
  });

  it("has no closing price when nobody looked near the start", () => {
    const early = evening({ skip: (m) => m < 20 });
    assert.ok(early.lines.every((l) => l.close == null));
    assert.ok(early.scored.bands.every((b) => b.when === "found"));
  });
});

describe("the ideas", () => {
  const picked = (id: string) => evening().scored.picks[id]!.map((p) => [p.player, Math.round((TIP - Date.parse(p.at)) / MIN)]);

  it("each pick what they say", () => {
    assert.deepEqual(picked("stood"), [["Steady Edge", 98], ["Left Behind", 56], ["Late Game", -4]], "one look later than the rules");
    assert.deepEqual(picked("other-number"), [["Left Behind", 58]]);
    assert.deepEqual(picked("agree").map(([p]) => p), ["Steady Edge", "Left Behind", "Late Game"], "every sportsbook says the same here, about whatever number");
    assert.deepEqual(picked("sharp").map(([p]) => p), ["Steady Edge", "Left Behind", "Late Game"]);
    assert.ok(picked("as-they-say").length >= 3, "it only ever adds");
  });

  it("are written down before the nights that count for them", () => {
    assert.equal(new Set(IDEAS.map((i) => i.id)).size, IDEAS.length);
    assert.ok(IDEAS.every((i) => i.id !== RULES_ID && i.since > LOCK.since));
    assert.deepEqual(Object.keys(scorebook("NBA", "2026-12-23").done([], TIP).scored.picks), [RULES_ID], "a night before that isn't scored for them");
  });
});

/** A night of made-up picks: [game, closing chance]. */
const night = (day: string, picks: Record<string, [string, number][]>): ScoredLeague => ({
  v: 1,
  league: "NBA",
  day,
  at: `${day}T12:00:00.000Z`,
  games: 1,
  over: 1,
  looks: 1,
  from: null,
  gap: null,
  lines: 1,
  left: {},
  bands: [],
  picks: Object.fromEntries(Object.entries(picks).map(([id, ps]) => [id, ps.map(([game, close], i) => ({ player: `${game} ${i}`, team: game, opponent: "X", stat: "Points", line: 1.5, side: "over" as const, startsAt: `${day}T23:00:00.000Z`, at: `${day}T20:00:${String(i % 60).padStart(2, "0")}.000Z`, chance: 0.57, said: 0.57, later: null, close, up: 3, books: 5, result: "hit" as const }))])),
});
const days = (n: number, of: (d: number) => Record<string, [string, number][]>) => Array.from({ length: n }, (_, d) => night(`2027-01-${String(d + 1).padStart(2, "0")}`, of(d)));

describe("the bar an idea has to pass", () => {
  const fewer = { ...IDEAS.find((i) => i.kind === "fewer")!, id: "x", since: "2027-01-01" } satisfies Idea;
  const more = { ...fewer, kind: "more" } satisfies Idea;
  /** Ten picks a night in ten games. The idea keeps every other one, and those close `better` higher. */
  const nights = (n: number, better: number | ((d: number) => number), noise = 0.02) =>
    days(n, (d) => ({ rules: Array.from({ length: 10 }, (_, i): [string, number] => [`G${i}`, 0.55 + (i % 2 ? 0 : typeof better === "number" ? better : better(d)) + noise * Math.sin(d * 7 + i * 3)]) })).map((d) => ({ ...d, picks: { rules: d.picks.rules!, x: d.picks.rules!.filter((_, i) => i % 2 === 0) } }));

  it("waits for enough picks before saying anything", () => {
    const s = ideaScore(fewer, nights(19, 0.03));
    assert.deepEqual([s.verdict, s.nights, s.picks], ["waiting", 19, 95]);
    assert.ok(Math.abs(s.gap! - 0.03) < 0.005, "it can be looked at meanwhile");
  });

  it("passes one whose picks are clearly better than those it leaves out", () => assert.equal(ideaScore(fewer, nights(20, 0.03)).verdict, "passed"));
  it("fails one that's no better, or by too little to matter", () => assert.deepEqual([ideaScore(fewer, nights(20, 0)).verdict, ideaScore(fewer, nights(20, 0.006, 0.001)).verdict], ["failed", "failed"]));

  it("settles it once: nights after that don't change it", () => {
    assert.equal(ideaScore(fewer, nights(31, (d) => (d < 20 ? 0 : 0.2))).verdict, "failed");
    assert.equal(ideaScore(fewer, nights(31, (d) => (d < 20 ? 0.04 : -0.2))).verdict, "passed");
  });

  it("waits until there's enough on both sides to compare", () => {
    const lopsided = nights(20, 0.03).map((d) => ({ ...d, picks: { rules: d.picks.rules!, x: d.picks.rules!.slice(1) } }));
    assert.equal(ideaScore(fewer, lopsided).verdict, "waiting");
    assert.ok(BAR.least > 20);
  });

  it("asks of one that adds picks that they be worth playing by themselves", () => {
    const added = (close: number) => nights(40, 0).map((d) => ({ ...d, picks: { rules: d.picks.rules!, x: [...d.picks.rules!, ...night(d.day, { x: Array.from({ length: 5 }, (_, i): [string, number] => [`N${i}`, close + 0.01 * Math.sin(i + d.day.charCodeAt(9))]) }).picks.x!] } }));
    assert.deepEqual([ideaScore(more, added(0.57)).verdict, ideaScore(more, added(0.54)).verdict, ideaScore(more, added(0.57).slice(0, 30)).verdict], ["passed", "failed", "waiting"]);
  });

  it("leaves out nights from before it was written down", () => assert.equal(ideaScore({ ...fewer, since: "2027-01-11" }, nights(20, 0.03)).nights, 10));
});

describe("chances held against what happened", () => {
  const line = (over: number, actual: number | null, game: string, more: Partial<LineScore> = {}): LineScore => ({ app: "prizepicks", player: "A", team: game, opponent: "X", stat: "Points", line: 10.5, startsAt: "", at: "", over, counted: 0.5 + (over - 0.5) * 0.9, books: 5, until: "", later: null, close: null, actual, ...more });

  it("goes by the likelier side, and counts a game's lines as one test", () => {
    const bands = bandsOf("NBA", [line(0.55, 12, "G1"), line(0.45, 12, "G1"), line(0.55, 12, "G2"), line(0.55, 3, "G3")]);
    const t = together(bands.filter((b) => b.from === 0))!;
    assert.deepEqual([t.n, t.games, Number(t.said.toFixed(3)), Number(t.counted.toFixed(3)), t.hit], [4, 3, 0.55, 0.545, 0.5]);
    // G1's hit and miss mostly cancel: (0.45 - 0.55)² + 0.45² + 0.55², under the root and over 4.
    assert.ok(Math.abs(t.se - Math.sqrt(0.01 + 0.2025 + 0.3025) / 4) < 1e-6);
  });

  it("leaves out ties, players who sat out and lines too few sportsbooks price", () => {
    assert.deepEqual(bandsOf("NBA", [line(0.55, 10.5, "G"), line(0.55, null, "G"), line(0.6, 12, "G", { books: 3 })]), []);
    assert.equal(together([]), null);
  });

  it("keeps the start's prices apart from the ones it was found at", () => {
    const bands = bandsOf("NBA", [line(0.51, 12, "G", { close: 0.61 })]);
    assert.deepEqual(bands.map((b) => [b.when, b.from, b.hit]), [["found", 0, 1], ["found", 0.5, 1], ["start", 0, 1], ["start", 0.6, 1]]);
  });
});

it("takes reads moments apart for one look", () => {
  const at = (...s: number[]) => s.map((x) => ({ at: x * 1000 }));
  assert.deepEqual(looksIn(at(0, 120, 125, 131, 240)), at(0, 131, 240));
});
