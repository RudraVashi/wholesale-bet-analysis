import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { IDEAS } from "@/lib/ideas";
import type { Band, PickScore, ScoredLeague } from "@/lib/scorebook";
import { everyLine, scorebookStatus, type ScoredDay } from "@/lib/scorebook-status";

const band = (more: Partial<Band>): Band => ({ app: "prizepicks", league: "NBA", when: "found", from: 0, n: 400, said: 208, counted: 206, hit: 204, games: 5, off: 100, ...more });
const pick = (player: string, more: Partial<PickScore> = {}): PickScore => ({ player, team: "BOS", opponent: "NYK", stat: "Points", line: 20.5, side: "over", startsAt: "2026-12-26T00:30:00.000Z", at: "2026-12-25T23:30:00.000Z", chance: 0.57, said: 0.58, later: 0.575, close: 0.56, up: 5, books: 6, result: "hit", ...more });
const league = (day: string, more: Partial<ScoredLeague> = {}): ScoredLeague => ({ v: 1, league: "NBA", day, at: day, games: 5, over: 5, looks: 100, from: null, gap: null, lines: 400, left: {}, bands: [], picks: { rules: [] }, ...more });
const night = (day: string, leagues: ScoredLeague[], more: Partial<ScoredDay> = {}): ScoredDay => ({ day, at: day, tries: 1, done: true, failed: [], leagues: Object.fromEntries(leagues.map((l) => [l.league, l])), findings: [], ...more });

describe("what the scored nights come to", () => {
  const bands = [band({}), band({ from: 0.56, n: 20, said: 11.4, hit: 12, off: 5 }), band({ app: "underdog", n: 100, said: 53, hit: 50, off: 25 }), band({ when: "start", n: 300, said: 170, hit: 160 })];
  const days = [
    night("2026-12-24", [league("2026-12-24", { bands, picks: { rules: [pick("A One")] } })], { findings: [{ id: "sides", level: "fine", text: "No pick changed sides." }] }),
    night("2026-12-25", [league("2026-12-25", { bands, picks: { rules: [pick("B Two", { said: 0.6, later: 0.585, close: 0.6 }), pick("C Three", { close: null }), pick("D Four", { later: null })] } })]),
    // Begun, and not yet done.
    night("2026-12-26", [], { done: false }),
  ];

  it("adds up nights by app and by chance, and counts a line once", () => {
    const s = scorebookStatus(days);
    assert.deepEqual([s.nights, s.since], [2, "2026-12-24"]);
    assert.deepEqual(s.apps.map((a) => [a.app, a.n, a.games, a.said, a.hit, a.se]), [["prizepicks", 800, 10, 0.52, 0.51, Math.sqrt(200) / 800], ["underdog", 200, 10, 0.53, 0.5, Math.sqrt(50) / 200]]);
    assert.deepEqual(s.bands.map((b) => [b.from, b.n]), [[0.56, 40]]);
  });

  it("says what the picks were worth by the time you'd have played them, from those where all of it is known", () => {
    const { picks } = scorebookStatus(days);
    assert.deepEqual([picks!.n, ...[picks!.found, picks!.later, picks!.close].map((p) => p.toFixed(4))], [2, "0.5900", "0.5800", "0.5800"]);
  });

  it("has every idea, and what the last night that was checked had to say", () => {
    const s = scorebookStatus(days);
    assert.deepEqual(s.ideas.map((i) => [i.id, i.verdict]), IDEAS.map((i) => [i.id, "waiting"]));
    assert.deepEqual(s.last, { day: "2026-12-24", done: true, findings: days[0]!.findings });
  });

  it("is empty before the first night", () => {
    assert.deepEqual({ ...scorebookStatus([]), ideas: [] }, { nights: 0, since: null, apps: [], bands: [], picks: null, ideas: [], last: null });
  });

  it("puts every line in a sentence once there are enough of them", () => {
    const of = (n: number, said: number, hit: number, se = 0.01) => everyLine({ apps: [{ app: "prizepicks", n, games: 20, said, counted: said, hit, se }] });
    assert.equal(of(499, 0.52, 0.52), null);
    assert.equal(of(3312, 0.516, 0.529), "The desk said 52 in 100 for all 3,312 PrizePicks lines it judged, good or not, and 53 in 100 hit, so its chances come true.");
    assert.match(of(9000, 0.53, 0.49)!, /and 49 in 100 hit, less than it said\.$/);
  });
});
