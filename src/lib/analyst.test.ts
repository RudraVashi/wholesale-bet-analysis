import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  analystPrompt,
  costUsd,
  estimateUsd,
  contextFacts,
  fromGemini,
  lineFacts,
  providerOf,
  readGemini,
  resolveAnalysis,
  withAiPicks,
  type Analysis,
  type AnalystResult,
} from "./analyst";
import type { PickCandidate } from "./pick";
import type { GameLogEntry } from "./research";

function cand(over: Partial<PickCandidate> & { player: string; gameKey: string }): PickCandidate {
  return {
    key: `${over.player}|points|20.5|under`,
    propKey: `${over.player}|points|20.5`,
    league: "NBA",
    team: "SAS",
    opponent: "BOS",
    stat: "Points",
    line: 20.5,
    side: "under",
    startsAt: "2026-12-12T01:00:00Z",
    fair: 0.62,
    books: ["fanduel", "novig"],
    pricesAsOf: "2026-12-11T03:55:00Z",
    source: "cheatsheet",
    rowId: null,
    adjusted: false,
    lastGames: null,
    lastHits: null,
    ...over,
  };
}

const empty: Analysis = { verdict: "play", summary: "s", picks: [], pair: null, traps: [] };

describe("ai analyst", () => {
  it("keeps only lines that were sent, and the desk's own numbers", () => {
    const a = cand({ player: "A", gameKey: "g1" });
    const b = cand({ player: "B", gameKey: "g2" });
    const c = cand({ player: "C", gameKey: "g1" });
    const byId = new Map([
      ["L1", a],
      ["L2", b],
      ["L3", c],
    ]);
    const out = resolveAnalysis(
      {
        ...empty,
        picks: [
          { id: "L9", confidence: "high", why: ["made up"], risks: [] },
          { id: "L1", confidence: "medium", why: ["1", "2", "3", "4", "5"], risks: ["x"] },
          { id: "L1", confidence: "low", why: ["dupe"], risks: [] },
        ],
        pair: { ids: ["L1", "L3"], why: "same game" },
        traps: [{ id: "L2", why: "streak" }],
      },
      byId,
    );
    assert.equal(out.picks.length, 1);
    assert.equal(out.picks[0]!.candidate, a);
    assert.equal(out.picks[0]!.why.length, 4);
    assert.equal(out.pair, null); // same game is refused
    assert.equal(out.traps[0]!.candidate, b);
    assert.equal(out.dropped, 1);
    const paired = resolveAnalysis({ ...empty, picks: [{ id: "L1", confidence: "low", why: [], risks: [] }], pair: { ids: ["L1", "L2"], why: "ok" } }, byId);
    assert.deepEqual(paired.pair?.candidates, [a, b]);
  });

  it("treats no usable picks as a pass", () => {
    const out = resolveAnalysis({ ...empty, picks: [{ id: "nope", confidence: "high", why: [], risks: [] }] }, new Map());
    assert.equal(out.verdict, "pass");
    assert.deepEqual(out.picks, []);
  });

  it("prices runs from token counts", () => {
    assert.equal(costUsd("claude-opus-5-5", 1_000_000, 100_000), 6);
    assert.equal(costUsd("someone-else", 1, 1), null);
    assert.match(estimateUsd("claude-opus-5-5", 30)!, /^\$\d+\.\d\d–\$\d+\.\d\d$/);
  });

  it("describes a line with its history for the side played", () => {
    const logs: GameLogEntry[] = [30, 12, 15, 18, 25, 14, 16, 19, 22, 10, 17, 13].map((pts, i) => ({
      date: new Date(Date.parse("2026-12-10T00:00:00Z") - i * 2 * 86_400_000).toISOString(),
      season: "2026-27",
      postseason: false,
      opp: i === 0 ? "BOS" : "LAL",
      home: null,
      stats: { points: pts, minutes: 30 },
    }));
    const f = lineFacts("L1", cand({ player: "A", gameKey: "g1" }), { league: "NBA", logs });
    assert.equal(f.play, "Less 20.5 Points");
    assert.equal(f.payout, "standard");
    assert.deepEqual([f.market.pricedBy, f.market.booksLine, f.market.sinceOpen], ["sportsbooks", null, null]);
    assert.ok(typeof f.history !== "string");
    if (typeof f.history !== "string") {
      assert.equal(f.history.last10, "7/10"); // 3 of the last 10 went over 20.5
      assert.equal(f.history.vsOpponent, "0/1");
      assert.equal(f.history.run, null); // last game went over, the one before under
    }
    assert.equal(lineFacts("L2", cand({ player: "B", gameKey: "g2", league: "NBA" }), null).history, "No game logs for this league.");
    const moved = lineFacts(
      "L3",
      cand({ player: "C", gameKey: "g3", basis: "books", number: 18.5, moved: true, opened: { from: 20.5, to: 18.5, over: 0.5, now: 0.42 }, lineAsOf: "2026-12-11T03:50:00Z" }),
      null,
    ).market;
    assert.deepEqual([moved.booksLine, moved.lineSeen], [18.5, "2026-12-11T03:50:00Z"]);
    assert.equal(moved.sinceOpen, "books opened at 20.5, now 18.5; this side went from 50% to 58%");
    const alone = lineFacts("L4", cand({ player: "D", gameKey: "g4", basis: "sheet", counted: 0.528 }), null).market;
    assert.deepEqual([alone.pricedBy, alone.counted], ["free cheat sheet only", 0.528]);
    const p = analystPrompt([f], { breakEven: 0.57735, pairPayout: 3, now: "2026-12-11T04:00:00Z", streaks: "none" });
    assert.match(p, /57\.7%/);
    assert.match(p, /"id":"L1"/);
  });
});

describe("Gemini", () => {
  const answer = {
    verdict: "play",
    summary: "One line stands out.",
    picks: [{ id: "L1", confidence: "medium", why: ["Market 62%"], risks: ["Minutes"] }],
    pair: { ids: [], why: "" },
    traps: [],
  };

  it("routes models to the right provider and prices", () => {
    assert.equal(providerOf("gemini-3.8-flash"), "gemini");
    assert.equal(providerOf("claude-opus-5-5"), "claude");
    // Paid-tier price; a free-tier key pays nothing.
    const c = costUsd("gemini-3.8-flash", 1_000_000, 1_000_000);
    assert.ok(c === 4.5 || c === 9, String(c));
    assert.ok(estimateUsd("gemini-3.8-flash", 30));
  });

  it("reads the answer, leaving out thoughts, and bills thinking as output", () => {
    const r = readGemini({
      candidates: [{ content: { parts: [{ text: "thinking…", thought: true }, { text: JSON.stringify(answer) }] }, finishReason: "STOP" }],
      usageMetadata: { promptTokenCount: 15000, candidatesTokenCount: 900, thoughtsTokenCount: 4000 },
      modelVersion: "gemini-3.8-flash",
    });
    assert.equal(r.kind, "ok");
    if (r.kind !== "ok") return;
    assert.equal(r.outputTokens, 4900);
    const a = fromGemini(r.text);
    assert.ok(a);
    assert.equal(a.pair, null, "an empty pair becomes no pair");
    assert.equal(a.picks[0]?.id, "L1");
  });

  it("keeps a real pair, and rejects the wrong shape", () => {
    const a = fromGemini("```json\n" + JSON.stringify({ ...answer, pair: { ids: ["L1", "L2"], why: "two games" } }) + "\n```");
    assert.deepEqual(a?.pair, { ids: ["L1", "L2"], why: "two games" });
    assert.equal(fromGemini("not json"), null);
    assert.equal(fromGemini(JSON.stringify({ verdict: "maybe" })), null);
  });

  it("reports blocks and cut-offs", () => {
    assert.deepEqual(readGemini({ promptFeedback: { blockReason: "SAFETY" } }), { kind: "blocked", reason: "SAFETY" });
    assert.equal(readGemini({ candidates: [{ finishReason: "MAX_TOKENS" }] }).kind, "too_long");
    assert.equal(readGemini({ candidates: [{ content: { parts: [] }, finishReason: "OTHER" }] }).kind, "empty");
  });
});

describe("AI track record and context", () => {
  const result = (picks: AnalystResult["picks"]): AnalystResult => ({
    observedAt: "2026-12-11T04:00:00Z",
    model: "gemini-3.8-flash",
    provider: "gemini",
    considered: 2,
    breakEven: 0.577,
    verdict: "play",
    summary: "s",
    picks,
    pair: null,
    traps: [],
    usage: { inputTokens: 1, outputTokens: 1, costUsd: 0 },
    dropped: 0,
  });

  it("keeps each pick once per game day, newest first", () => {
    const a = cand({ player: "A", gameKey: "g1" });
    const b = cand({ player: "B", gameKey: "g2" });
    const first = withAiPicks([], result([{ candidate: a, confidence: "high", why: [], risks: [] }]));
    assert.equal(first.length, 1);
    assert.equal(first[0]?.result, "open");
    assert.equal(first[0]?.fair, 0.62);
    const second = withAiPicks(first, result([
      { candidate: a, confidence: "medium", why: [], risks: [] },
      { candidate: b, confidence: "low", why: [], risks: [] },
    ]));
    assert.deepEqual(second.map((r) => r.player), ["B", "A"], "A again on the same day isn't counted twice");
    assert.equal(second[1]?.confidence, "high", "the first call stands");
  });

  it("says plainly when the injury report is missing", () => {
    assert.equal(contextFacts(null), "Injury report and news unavailable for this player.");
  });
});
