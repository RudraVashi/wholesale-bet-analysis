/**
 * The AI analyst: Claude or Gemini reads the desk's own numbers for today's best-priced
 * lines (market chance, books, two seasons of history, minutes, rest, streaks)
 * and argues for a pick, a pair, a pass, and which lines are traps.
 *
 * Everything here is pure so it can be tested; the API call lives in
 * src/lib/server/analyst.ts.
 */
import { z } from "zod";
import { injuryLabel, LEVEL_WORD, type InjuryNote, type PlayerContext } from "@/lib/context";
import { dayKey } from "@/lib/format";
import { countedOf, type PickCandidate, type PickResult } from "@/lib/pick";
import { forSide, researchLine, researchNotes, type GameLogEntry, type ResearchLeague } from "@/lib/research";
import { currentRun, type StreakStudy } from "@/lib/streaks";

/** Claude bills per use; Gemini has a free tier on a Google AI Studio key. */
export type AiProvider = "claude" | "gemini";
export const DEFAULT_MODELS: Record<AiProvider, string> = { claude: "claude-opus-5-5", gemini: "gemini-3.8-flash" };
export const providerOf = (model: string): AiProvider => (/^gemini/i.test(model) ? "gemini" : "claude");
export const providerName = (p: AiProvider) => (p === "gemini" ? "Gemini" : "Claude");
/** At most this many lines go to the model: the best-priced ones. */
export const MAX_AI_LINES = 30;
export const DEFAULT_DAILY_LIMIT = 20;
/** A new run within this long of the last one is refused, so a double tap doesn't pay twice. */
export const MIN_GAP_MS = 2 * 60_000;

/**
 * Dollars per million tokens (input, output), list prices. Gemini's are its
 * paid tier; on the free tier a run costs nothing. Its Flash prices double on
 * 1 Jan 2027.
 */
const PRICES: Record<string, [number, number]> = {
  "claude-opus-5-5": [4, 20],
  "claude-sonnet-5-5": [2, 10],
  "claude-haiku-5-5": [0.1, 0.5],
  "gemini-3.8-flash": [0.75, 3.75],
  "gemini-3.6-flash": [0.75, 3.75],
};
const GEMINI_FLASH_2027: [number, number] = [1.5, 7.5];

function priceOf(model: string, at = Date.now()): [number, number] | undefined {
  const base = model.replace(/-\d{3,}$/, "");
  const p = PRICES[base];
  if (p && /^gemini-3\.(6|8)-flash$/.test(base) && at >= Date.parse("2027-01-01T08:00:00Z")) return GEMINI_FLASH_2027;
  return p;
}

export function costUsd(model: string, inputTokens: number, outputTokens: number): number | null {
  const p = priceOf(model);
  return p ? (inputTokens * p[0] + outputTokens * p[1]) / 1_000_000 : null;
}

/** A rough price for one run, shown on the button. */
export function estimateUsd(model: string, lines: number): string | null {
  const p = priceOf(model);
  if (!p) return null;
  const input = 3_000 + lines * 450;
  const lo = (input * p[0] + 3_000 * p[1]) / 1_000_000;
  const hi = (input * p[0] + 12_000 * p[1]) / 1_000_000;
  const f = (x: number) => (x < 0.01 ? "<$0.01" : `$${x.toFixed(2)}`);
  return `${f(lo)}–${f(hi)}`;
}

// ---------------------------------------------------------------------------
// What the model sees

export interface LineFacts {
  id: string;
  league: string;
  player: string;
  team: string | null;
  opponent: string | null;
  starts: string | null;
  play: string;
  market: {
    /** The market's chance at this number, and what a pick is judged by. */
    chance: number;
    counted: number;
    pricedBy: "sportsbooks" | "free cheat sheet only";
    books: number;
    /** The number the books hang when it isn't this one (their price is moved to it). */
    booksLine: number | null;
    /** What happened to this side since the books opened, when they say. */
    sinceOpen: string | null;
    pricesAsOf: string | null;
    /** When the desk last saw PrizePicks with this number. */
    lineSeen: string | null;
  };
  payout: "standard" | "odds-adjusted (may pay less)" | "unknown";
  history:
    | {
        last10: string;
        last10Values: number[];
        thisSeason: string;
        lastSeason: string;
        vsOpponent: string;
        avgLast10: number | null;
        avgThisSeason: number | null;
        minutesLast5VsSeason: string | null;
        restDays: number | null;
        run: string | null;
        historyChance: number | null;
        /** Two seasons, for the side played: "home 12/20, away 9/18". */
        homeAway: string;
        notesFor: string[];
        notesAgainst: string[];
      }
    | string;
  /** ESPN's injury report, player notes and tonight's venue; a string when unavailable. */
  context?:
    | {
        venue: "home" | "away" | "neutral" | "unknown";
        teamRecord: string | null;
        opponentRecord: string | null;
        injury: string;
        injuryReportAsOf: string | null;
        teammatesOut: string[];
        opponentsOut: string[];
        news: string[];
        newsFlags: string[];
      }
    | string;
}

const listed = (list: InjuryNote[], n = 8) => list.slice(0, n).map((i) => `${i.player} (${LEVEL_WORD[i.level]}${i.part ? `, ${i.part.toLowerCase()}` : ""})`);

/** The context in compact words for the model. */
export function contextFacts(ctx: PlayerContext | null): LineFacts["context"] {
  if (!ctx) return "Injury report and news unavailable for this player.";
  const rec = (r: PlayerContext["teamRecord"]) => (r ? [r.total && `${r.total} overall`, r.home && `${r.home} home`, r.road && `${r.road} road`].filter(Boolean).join(", ") : null);
  return {
    venue: ctx.venue ?? "unknown",
    teamRecord: rec(ctx.teamRecord),
    opponentRecord: rec(ctx.oppRecord),
    injury: ctx.injury
      ? `${injuryLabel(ctx.injury)}: ${ctx.injury.note ?? "no note"}`
      : ctx.asOf.injuries
        ? "not on the injury report"
        : "injury report unavailable",
    injuryReportAsOf: ctx.asOf.injuries,
    teammatesOut: listed(ctx.teammatesOut),
    opponentsOut: listed(ctx.opponentsOut),
    news: ctx.news.slice(0, 3).map((n) => `${n.at.slice(0, 10)}: ${n.headline}${n.story && n.story !== n.headline ? ` (${n.story.slice(0, 160)})` : ""}`),
    newsFlags: ctx.flags,
  };
}

/** Where a line's price comes from and what it's worth, in compact words for the model. */
function marketFacts(c: PickCandidate): LineFacts["market"] {
  const o = c.opened;
  const at = (over: number) => `${Math.round((c.side === "over" ? over : 1 - over) * 100)}%`;
  return {
    chance: round(c.fair, 3)!,
    counted: round(countedOf(c), 3)!,
    pricedBy: c.basis === "sheet" ? "free cheat sheet only" : "sportsbooks",
    books: c.books.length,
    booksLine: c.number != null && c.number !== c.line ? c.number : null,
    sinceOpen: o ? `books opened at ${o.from}, now ${o.to}; this side went from ${at(o.over)} to ${at(o.now)}` : null,
    pricesAsOf: c.pricesAsOf,
    lineSeen: c.lineAsOf ?? null,
  };
}

const rate = (hits: number, n: number) => (n > 0 ? `${hits}/${n}` : "none");
const round = (x: number | null, d = 1) => (x == null ? null : Math.round(x * 10 ** d) / 10 ** d);

/** One candidate as compact facts, with history when logs were found. */
export function lineFacts(
  id: string,
  c: PickCandidate,
  research: { league: ResearchLeague; logs: GameLogEntry[] } | null,
  minutesLabel = "Minutes",
  ctx: PlayerContext | null | undefined = undefined,
): LineFacts {
  const side = c.side === "over" ? "More" : "Less";
  const base = {
    id,
    league: c.league,
    player: c.player,
    team: c.team,
    opponent: c.opponent,
    starts: c.startsAt,
    play: `${side} ${c.line} ${c.stat}`,
    market: marketFacts(c),
    payout: c.adjusted === true ? ("odds-adjusted (may pay less)" as const) : c.adjusted === false ? ("standard" as const) : ("unknown" as const),
    ...(ctx === undefined ? {} : { context: contextFacts(ctx) }),
  };
  const tonight = ctx?.venue === "home" || ctx?.venue === "away" ? ctx.venue : null;
  if (!research) return { ...base, history: "No game logs for this league." };
  const r0 = researchLine(research.league, c.stat, c.line, research.logs, c.opponent, c.startsAt);
  if (!r0.supported) return { ...base, history: "Game logs don't cover this stat." };
  const r = forSide(r0, c.side);
  const notes = researchNotes(r, c.line, c.fair, minutesLabel, c.side, tonight);
  const decided = (h: { n: number; pushes: number }) => h.n - h.pushes;
  const run = currentRun(r0.last10Values, c.line);
  return {
    ...base,
    history: {
      last10: rate(r.last10.filter((m) => m === "hit").length, r.last10.filter((m) => m !== "push").length),
      last10Values: r.last10Values,
      thisSeason: `${rate(r.thisSeason.hits, decided(r.thisSeason))}${r.thisSeason.label ? ` (${r.thisSeason.label})` : ""}`,
      lastSeason: `${rate(r.lastSeason.hits, decided(r.lastSeason))}${r.lastSeason.label ? ` (${r.lastSeason.label})` : ""}`,
      vsOpponent: rate(r.h2h.hits, decided(r.h2h)),
      avgLast10: round(r.avg.last10),
      avgThisSeason: round(r.avg.thisSeason),
      minutesLast5VsSeason:
        r.minutes.last5 != null && r.minutes.season != null ? `${round(r.minutes.last5)} vs ${round(r.minutes.season)}` : null,
      restDays: r.restDays,
      run: run && run.length >= 2 ? `${run.length} straight ${run.side === "over" ? "overs" : "unders"}` : null,
      historyChance: round(r.history, 3),
      homeAway: `home ${rate(r.venue.home.hits, decided(r.venue.home))}, away ${rate(r.venue.away.hits, decided(r.venue.away))}`,
      notesFor: notes.good,
      notesAgainst: notes.bad,
    },
  };
}

/** The streak study in a few lines the model can use. */
export function streakSummary(study: StreakStudy | null): string {
  if (!study) return "Not available today.";
  const lines: string[] = [];
  for (const g of study.groups) {
    for (const c of g.cells) {
      if (c.k !== 5 || c.continued == null || c.usual == null) continue;
      lines.push(
        `${g.league}: after 5+ straight ${c.side}s the next game went ${c.side} ${Math.round(c.continued * 100)}% vs ${Math.round(c.usual * 100)}% in all their games (${c.events} streaks).`,
      );
    }
  }
  return lines.length ? lines.join("\n") : "Not enough data today.";
}

export const ANALYST_SYSTEM = `You are the analyst on a sports props desk. The user plays PrizePicks pick'em (More/Less on player stat lines) and is not a professional. Your job: read the desk's data for today's best-priced lines and give an honest second opinion on which to play.

How to weigh the evidence:
- The market chance (sportsbooks' and exchanges' prices with the vig removed, at this number or moved to it from the one they hang) is the strongest single signal. More books behind it makes it more trustworthy.
- "counted" is the market chance less the noise in its prices: one or two books, or books that disagree, count for less, since the best-looking lines are often the ones whose prices erred. Judge a pick against the break-even with counted, not chance.
- pricedBy "free cheat sheet only" means no sportsbook the desk reads has the line. Those chances have run high (lines called 54% or better hit about half the time), so counted keeps about a quarter of their lean. Don't recommend one on its chance.
- booksLine is the number the books hang when PrizePicks has another, and sinceOpen says how they've moved. A line PrizePicks hasn't moved yet is the best kind of edge, but only while the old number is still up: lineSeen is when the desk last saw it, so tell the user to check the app still shows it.
- History (two seasons of game logs against today's line) is color, not a price. Tested on finished games, adding it to the books' price made it no more accurate, so never let it outweigh the market. Head-to-head against one opponent is a handful of games: mostly noise.
- A minutes or role change, a back-to-back, or history that strongly disagrees with the market can mean something changed. Say so.
- Streaks: the desk measured what happens after runs of overs or unders (see the study). A streak barely predicts the next game. Never argue that a player is "due".
- Every pick needs at least the break-even chance to be worth playing at the standard payout. Odds-adjusted lines may pay less than standard, so they need more.
- Injuries and news: each line's context has ESPN's injury report (with the time it was read) and the player's notes from the last week. A player listed out or doubtful is not a pick, and is a trap if the line still looks good. Questionable or day-to-day is a real risk: say so. Teammates out can raise a player's usage (most when a star sits); opponents out change the matchup. The market usually prices news that came out before its price time (pricesAsOf), so news after that time matters most. News flags (suspension, personal matter, illness, playing-time limit, rest, trade talk, role change) deserve a sentence and usually a pass unless the market already reflects them.
- Home and away: the player's own home/away split is weak evidence unless the sample is large, and team home/road records are about the team, not one player's stat line. Use them as color, never as the main reason.
- You see only this data: no confirmed lineups and nothing newer than the times given. Never invent injuries or news; when a fact would matter, tell the user what to check before playing.
- Passing is a real answer. If nothing clears the bar with a margin, say pass.

Write plainly for a beginner: short sentences, no jargon without a quick explanation, no hype. Use only line ids from the data.`;

export function analystPrompt(facts: LineFacts[], opts: { breakEven: number; pairPayout: number; now: string; streaks: string }): string {
  return `Today: ${opts.now}
Break-even per pick at the standard 2-pick Power payout (${opts.pairPayout}x): ${(opts.breakEven * 100).toFixed(1)}%.

Streak study:
${opts.streaks}

Lines (best counted chance first, standard-payout lines before odds-adjusted ones):
${JSON.stringify(facts)}

Choose up to 3 picks, ranked. Suggest one 2-pick pair from different games if one is worth playing, or none. Name up to 3 traps: lines that look good on history or a streak but that the market, the injury report or the news argues against. If nothing is worth playing, set verdict to "pass" and leave picks empty.`;
}

// ---------------------------------------------------------------------------
// What the model returns

export const AnalysisSchema = z.object({
  verdict: z.enum(["play", "pass"]).describe("play: at least one pick is worth playing. pass: nothing is."),
  summary: z.string().describe("Two or three plain sentences: the overall read on today's board."),
  picks: z
    .array(
      z.object({
        id: z.string().describe("A line id from the data."),
        confidence: z.enum(["low", "medium", "high"]),
        why: z.array(z.string()).describe("Two to four short reasons, citing the numbers."),
        risks: z.array(z.string()).describe("One to three things that could make it miss, or to check before playing."),
      }),
    )
    .describe("Up to 3, best first."),
  pair: z
    .object({
      ids: z.array(z.string()).describe("Exactly two line ids from different games."),
      why: z.string(),
    })
    .nullable(),
  traps: z
    .array(
      z.object({
        id: z.string(),
        why: z.string(),
      }),
    )
    .describe("Up to 3 lines to avoid, and why."),
});

export type Analysis = z.infer<typeof AnalysisSchema>;

/**
 * The same shape as a plain JSON Schema for Gemini's structured output. It
 * avoids nullable types: "no pair" is an empty ids list, turned into null by
 * fromGemini.
 */
export const GEMINI_SCHEMA = {
  type: "object",
  properties: {
    verdict: { type: "string", enum: ["play", "pass"], description: "play: at least one pick is worth playing. pass: nothing is." },
    summary: { type: "string", description: "Two or three plain sentences: the overall read on today's board." },
    picks: {
      type: "array",
      description: "Up to 3, best first. Empty when the verdict is pass.",
      items: {
        type: "object",
        properties: {
          id: { type: "string", description: "A line id from the data." },
          confidence: { type: "string", enum: ["low", "medium", "high"] },
          why: { type: "array", items: { type: "string" }, description: "Two to four short reasons, citing the numbers." },
          risks: { type: "array", items: { type: "string" }, description: "One to three things that could make it miss, or to check before playing." },
        },
        required: ["id", "confidence", "why", "risks"],
      },
    },
    pair: {
      type: "object",
      description: "One 2-pick pair from different games. Leave ids empty if none is worth playing.",
      properties: {
        ids: { type: "array", items: { type: "string" }, description: "Exactly two line ids, or none." },
        why: { type: "string" },
      },
      required: ["ids", "why"],
    },
    traps: {
      type: "array",
      description: "Up to 3 lines to avoid, and why.",
      items: { type: "object", properties: { id: { type: "string" }, why: { type: "string" } }, required: ["id", "why"] },
    },
  },
  required: ["verdict", "summary", "picks", "pair", "traps"],
} as const;

/** Gemini's JSON (text) to the analysis, or null if it isn't the expected shape. */
export function fromGemini(text: string): Analysis | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, ""));
  } catch {
    return null;
  }
  if (raw && typeof raw === "object" && "pair" in raw) {
    const pair = (raw as { pair: unknown }).pair as { ids?: unknown } | null;
    if (!pair || !Array.isArray(pair.ids) || pair.ids.length !== 2) (raw as { pair: unknown }).pair = null;
  }
  const parsed = AnalysisSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

interface GeminiPart {
  text?: string;
  thought?: boolean;
}
export interface GeminiResponse {
  candidates?: { content?: { parts?: GeminiPart[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
  modelVersion?: string;
}

export type GeminiReading =
  | { kind: "ok"; text: string; inputTokens: number; outputTokens: number; model: string | null }
  | { kind: "blocked"; reason: string }
  | { kind: "too_long" }
  | { kind: "empty"; reason: string };

const BLOCKED = new Set(["SAFETY", "RECITATION", "LANGUAGE", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII"]);

/** Reads a generateContent response: the answer text (thoughts left out) and tokens billed. */
export function readGemini(body: GeminiResponse): GeminiReading {
  if (body.promptFeedback?.blockReason) return { kind: "blocked", reason: body.promptFeedback.blockReason };
  const cand = body.candidates?.[0];
  const finish = cand?.finishReason ?? "";
  if (BLOCKED.has(finish)) return { kind: "blocked", reason: finish };
  if (finish === "MAX_TOKENS") return { kind: "too_long" };
  const text = (cand?.content?.parts ?? [])
    .filter((p) => !p.thought && typeof p.text === "string")
    .map((p) => p.text)
    .join("");
  if (!text.trim()) return { kind: "empty", reason: finish || "no answer" };
  const u = body.usageMetadata ?? {};
  return {
    kind: "ok",
    text,
    // Thinking is billed as output.
    inputTokens: u.promptTokenCount ?? 0,
    outputTokens: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0),
    model: body.modelVersion ?? null,
  };
}

export interface AnalystPick {
  candidate: PickCandidate;
  confidence: "low" | "medium" | "high";
  why: string[];
  risks: string[];
}

export interface AnalystResult {
  observedAt: string;
  model: string;
  /** Missing on results saved before Gemini was an option: those are Claude. */
  provider?: AiProvider;
  /** Lines the model read. */
  considered: number;
  breakEven: number;
  verdict: "play" | "pass";
  summary: string;
  picks: AnalystPick[];
  pair: { candidates: [PickCandidate, PickCandidate]; why: string } | null;
  traps: { candidate: PickCandidate; why: string }[];
  /** For Gemini, the paid-tier price: on the free tier the run cost nothing. */
  usage: { inputTokens: number; outputTokens: number; costUsd: number | null };
  /** Ids the model named that weren't in the data, dropped. */
  dropped: number;
}

/** Keep only what refers to lines that were sent; the desk's own numbers ride along, not the model's. */
export function resolveAnalysis(
  a: Analysis,
  byId: Map<string, PickCandidate>,
): Pick<AnalystResult, "verdict" | "summary" | "picks" | "pair" | "traps" | "dropped"> {
  let dropped = 0;
  const get = (id: string) => {
    const c = byId.get(id.trim());
    if (!c) dropped += 1;
    return c ?? null;
  };
  const seen = new Set<string>();
  const picks: AnalystPick[] = [];
  for (const p of a.picks) {
    const c = get(p.id);
    if (!c || seen.has(c.key) || picks.length >= 3) continue;
    seen.add(c.key);
    picks.push({ candidate: c, confidence: p.confidence, why: p.why.slice(0, 4), risks: p.risks.slice(0, 3) });
  }
  let pair: AnalystResult["pair"] = null;
  if (a.pair && a.pair.ids.length === 2) {
    const x = get(a.pair.ids[0]!);
    const y = get(a.pair.ids[1]!);
    if (x && y && x.key !== y.key && x.gameKey !== y.gameKey) pair = { candidates: [x, y], why: a.pair.why };
  }
  const traps: AnalystResult["traps"] = [];
  for (const t of a.traps) {
    const c = get(t.id);
    if (c && traps.length < 3) traps.push({ candidate: c, why: t.why });
  }
  const verdict = picks.length === 0 ? "pass" : a.verdict;
  return { verdict, summary: a.summary, picks: verdict === "pass" ? [] : picks, pair: verdict === "pass" ? null : pair, traps, dropped };
}

// ---------------------------------------------------------------------------
// The AI's track record: every pick it makes is kept and graded from box scores

export interface AiPickRecord {
  /** Game day + line, so the same pick on the same day counts once. */
  id: string;
  day: string;
  /** When the analysis ran. */
  at: string;
  model: string;
  rank: number;
  confidence: "low" | "medium" | "high";
  league: string;
  player: string;
  team: string | null;
  opponent: string | null;
  stat: string;
  line: number;
  side: "over" | "under";
  startsAt: string | null;
  /** The market's chance when the AI picked it, and the desk's counted one (missing on records saved before Dec 15 2026). */
  fair: number;
  counted?: number;
  adjusted: boolean | null;
  result: PickResult;
  actual?: number | null;
  gradeNote?: string;
  /** Can't be graded from box scores (league or stat): stays open. */
  noAuto?: boolean;
}

/** Most kept; the oldest drop off. */
export const MAX_AI_RECORDS = 400;

/** Adds a run's picks: a line the AI already picked for that game day isn't counted twice. */
export function withAiPicks(records: AiPickRecord[], result: AnalystResult): AiPickRecord[] {
  const have = new Set(records.map((r) => r.id));
  const added: AiPickRecord[] = [];
  result.picks.forEach((p, i) => {
    const c = p.candidate;
    const day = dayKey(c.startsAt);
    if (!day) return;
    const id = `${day}|${c.key}`;
    if (have.has(id)) return;
    have.add(id);
    added.push({
      id,
      day,
      at: result.observedAt,
      model: result.model,
      rank: i + 1,
      confidence: p.confidence,
      league: c.league,
      player: c.player,
      team: c.team,
      opponent: c.opponent,
      stat: c.stat,
      line: c.line,
      side: c.side,
      startsAt: c.startsAt,
      fair: c.fair,
      counted: countedOf(c),
      adjusted: c.adjusted,
      result: "open",
    });
  });
  return [...added, ...records].slice(0, MAX_AI_RECORDS);
}
