import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import {
  ANALYST_SYSTEM,
  AnalysisSchema,
  DEFAULT_DAILY_LIMIT,
  DEFAULT_MODELS,
  GEMINI_SCHEMA,
  MAX_AI_LINES,
  MIN_GAP_MS,
  analystPrompt,
  costUsd,
  estimateUsd,
  fromGemini,
  lineFacts,
  providerOf,
  readGemini,
  resolveAnalysis,
  streakSummary,
  type AiPickRecord,
  type AiProvider,
  type Analysis,
  type AnalystResult,
  type GeminiResponse,
  withAiPicks,
} from "@/lib/analyst";
import { readyToGrade } from "@/lib/grade";
import { trackRecord, type TrackRecord } from "@/lib/pick";
import { gradePicks } from "@/lib/server/grade";
import type { PickCandidate } from "@/lib/pick";
import { researchLeague, type GameLogEntry, type ResearchLeague } from "@/lib/research";
import { readJson, writeJson } from "@/lib/server/cache";
import { playerContexts } from "@/lib/server/context";
import { researchLogs } from "@/lib/server/espn";
import type { PlayerContext } from "@/lib/context";
import { normName } from "@/lib/pick";
import { getStreakStudy } from "@/lib/server/streak-study";

/**
 * The AI analyst. Off unless the server has a key in .env.local:
 * - GEMINI_API_KEY (Google AI Studio; its free tier costs nothing), or
 * - Claude: ANTHROPIC_API_KEY, or DESK_AI=1 after `ant auth login` (billed per use).
 * With both, Gemini is used unless DESK_AI_PROVIDER=claude. Runs only happen
 * on a button press, with a cooldown and a daily cap. Keys never leave the server.
 */

const RESULT_KEY = "ai-analysis";
const RUNS_KEY = "ai-runs";
const PICKS_KEY = "ai-picks";
/** Box scores are checked for the AI's open picks at most this often. */
const GRADE_EVERY = 10 * 60_000;

const geminiKey = () => process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim() || null;
const claudeReady = () => Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.DESK_AI === "1");

/** Which AI runs the analysis, or null when no key is set. */
export function aiProvider(): AiProvider | null {
  const want = process.env.DESK_AI_PROVIDER?.trim().toLowerCase();
  if (want === "gemini") return geminiKey() ? "gemini" : null;
  if (want === "claude") return claudeReady() ? "claude" : null;
  return geminiKey() ? "gemini" : claudeReady() ? "claude" : null;
}

/** DESK_AI_MODEL if it belongs to the provider in use, else that provider's default. */
export function aiModel(): string {
  const p = aiProvider() ?? "gemini";
  const m = process.env.DESK_AI_MODEL?.trim();
  return m && providerOf(m) === p ? m : DEFAULT_MODELS[p];
}

function dailyLimit(): number {
  const n = Number(process.env.DESK_AI_DAILY_LIMIT);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : DEFAULT_DAILY_LIMIT;
}

type Runs = { day: string; count: number; lastAt: number };
const today = () => new Date().toISOString().slice(0, 10);

async function readRuns(): Promise<Runs> {
  const r = await readJson<Runs>(RUNS_KEY);
  return r && r.day === today() ? r : { day: today(), count: 0, lastAt: r?.lastAt ?? 0 };
}

export interface AnalystStatus {
  enabled: boolean;
  provider: AiProvider | null;
  model: string;
  runsToday: number;
  dailyLimit: number;
  /** Rough price of one run, e.g. "$0.09–0.27". */
  estimate: string | null;
  last: AnalystResult | null;
  /** Every pick the AI has made, graded from box scores. */
  track: { all: TrackRecord; high: TrackRecord; recent: AiPickRecord[] };
}

let lastGrade = 0;

/** The AI's picks, with any finished games graded first (throttled). */
async function gradedAiPicks(): Promise<AiPickRecord[]> {
  const records = (await readJson<AiPickRecord[]>(PICKS_KEY)) ?? [];
  const now = Date.now();
  const due = records.filter((r) => r.result === "open" && !r.noAuto && readyToGrade(r, now));
  if (!due.length || now - lastGrade < GRADE_EVERY) return records;
  lastGrade = now;
  try {
    const outcomes = new Map((await gradePicks(due, now)).map((o) => [o.id, o]));
    // Read again: a run may have added picks while ESPN was being asked.
    const latest = (await readJson<AiPickRecord[]>(PICKS_KEY)) ?? records;
    const next = latest.map((r): AiPickRecord => {
      const o = outcomes.get(r.id);
      if (!o || r.result !== "open") return r;
      if (o.result) return { ...r, result: o.result, actual: o.actual, gradeNote: o.note };
      return o.retry ? r : { ...r, noAuto: true, gradeNote: o.note };
    });
    await writeJson(PICKS_KEY, next);
    return next;
  } catch {
    return records;
  }
}

export async function analystStatus(): Promise<AnalystStatus> {
  const runs = await readRuns();
  return {
    enabled: aiProvider() != null,
    provider: aiProvider(),
    model: aiModel(),
    runsToday: runs.count,
    dailyLimit: dailyLimit(),
    estimate: estimateUsd(aiModel(), MAX_AI_LINES),
    last: await readJson<AnalystResult>(RESULT_KEY),
    track: await (async () => {
      const picks = await gradedAiPicks();
      return { all: trackRecord(picks), high: trackRecord(picks.filter((p) => p.confidence === "high")), recent: picks.slice(0, 20) };
    })(),
  };
}

export class AnalystError extends Error {
  constructor(
    public code: "off" | "cooldown" | "daily_limit" | "no_lines" | "auth" | "rate_limited" | "refused" | "too_long" | "bad_output" | "api",
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

let running: Promise<AnalystResult> | null = null;

export function runAnalyst(candidates: PickCandidate[], opts: { breakEven: number; pairPayout: number }): Promise<AnalystResult> {
  // One run at a time: a second press while one is going waits for the same answer.
  running ??= run(candidates, opts).finally(() => {
    running = null;
  });
  return running;
}

async function run(candidates: PickCandidate[], opts: { breakEven: number; pairPayout: number }): Promise<AnalystResult> {
  const provider = aiProvider();
  if (!provider) throw new AnalystError("off", "The AI analyst is off: add GEMINI_API_KEY (free) or ANTHROPIC_API_KEY to .env.local and restart.", 503);
  const runs = await readRuns();
  if (runs.count >= dailyLimit()) {
    throw new AnalystError("daily_limit", `Daily limit reached (${dailyLimit()} runs). Raise DESK_AI_DAILY_LIMIT in .env.local to allow more.`, 429);
  }
  const wait = runs.lastAt + MIN_GAP_MS - Date.now();
  if (wait > 0) throw new AnalystError("cooldown", `Last run was under 2 minutes ago. Try again in ${Math.ceil(wait / 1000)} s.`, 429);
  const lines = candidates.slice(0, MAX_AI_LINES);
  if (!lines.length) throw new AnalystError("no_lines", "No priced lines to analyze yet. Load a board or check the cheat sheet again.");

  // History for NBA, NFL and NHL lines (free ESPN logs, cached).
  const logs = new Map<string, GameLogEntry[]>();
  const byLeague = new Map<ResearchLeague, { name: string; team: string | null }[]>();
  for (const c of lines) {
    const rl = researchLeague(c.league);
    if (!rl) continue;
    const list = byLeague.get(rl) ?? [];
    if (!list.some((p) => p.name.toLowerCase() === c.player.toLowerCase())) list.push({ name: c.player, team: c.team });
    byLeague.set(rl, list);
  }
  for (const [league, players] of byLeague) {
    for (const r of await researchLogs(league, players)) if (!("error" in r)) logs.set(`${league}|${r.name.toLowerCase()}`, r.logs);
  }
  const study = await getStreakStudy().catch(() => null);
  // Injury report, player news and tonight's venue (ESPN, free).
  const ctxReqs = lines.flatMap((c) => {
    const rl = researchLeague(c.league);
    return rl ? [{ league: rl, player: c.player, team: c.team, opponent: c.opponent, startsAt: c.startsAt }] : [];
  });
  const contexts = new Map<string, PlayerContext>();
  for (const ctx of await playerContexts(ctxReqs).catch(() => [] as PlayerContext[])) contexts.set(`${ctx.league}|${normName(ctx.player)}`, ctx);

  const byId = new Map<string, PickCandidate>();
  const facts = lines.map((c, i) => {
    const id = `L${i + 1}`;
    byId.set(id, c);
    const rl = researchLeague(c.league);
    const got = rl ? logs.get(`${rl}|${c.player.toLowerCase()}`) : undefined;
    const ctx = rl ? (contexts.get(`${rl}|${normName(c.player)}`) ?? null) : undefined;
    return lineFacts(id, c, rl && got ? { league: rl, logs: got } : null, rl === "NHL" ? "Ice time" : "Minutes", ctx);
  });

  await writeJson<Runs>(RUNS_KEY, { day: today(), count: runs.count + 1, lastAt: Date.now() });

  const model = aiModel();
  const prompt = analystPrompt(facts, {
    breakEven: opts.breakEven,
    pairPayout: opts.pairPayout,
    now: new Date().toISOString(),
    streaks: streakSummary(study),
  });
  const answer = provider === "gemini" ? await askGemini(model, prompt) : await askClaude(model, prompt);

  const result: AnalystResult = {
    observedAt: new Date().toISOString(),
    model: answer.model,
    provider,
    considered: lines.length,
    breakEven: opts.breakEven,
    ...resolveAnalysis(answer.analysis, byId),
    usage: {
      inputTokens: answer.inputTokens,
      outputTokens: answer.outputTokens,
      costUsd: costUsd(answer.model, answer.inputTokens, answer.outputTokens),
    },
  };
  await writeJson(RESULT_KEY, result);
  await writeJson(PICKS_KEY, withAiPicks((await readJson<AiPickRecord[]>(PICKS_KEY)) ?? [], result));
  return result;
}

interface Answer {
  analysis: Analysis;
  model: string;
  inputTokens: number;
  outputTokens: number;
}

async function askClaude(model: string, prompt: string): Promise<Answer> {
  const client = new Anthropic();
  let msg;
  try {
    const stream = client.beta.messages.stream({
      model,
      max_tokens: 32_000,
      betas: ["server-side-fallback-2026-07-01"],
      // If the model declines, the API retries on the fallback Anthropic recommends.
      fallbacks: "default",
      output_config: { effort: "high", format: betaZodOutputFormat(AnalysisSchema) },
      system: ANALYST_SYSTEM,
      messages: [{ role: "user", content: prompt }],
    });
    msg = await stream.finalMessage();
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
      throw new AnalystError("auth", "Claude rejected the API key. Check ANTHROPIC_API_KEY in .env.local.", 502);
    }
    if (err instanceof Anthropic.RateLimitError) throw new AnalystError("rate_limited", "Claude is rate-limiting this key. Try again in a minute.", 429);
    if (err instanceof Anthropic.APIConnectionError) throw new AnalystError("api", "Couldn't reach Claude. Check the PC's internet connection.", 502);
    if (err instanceof Anthropic.APIError) throw new AnalystError("api", `Claude API error ${err.status ?? ""}: ${err.message}`.trim(), 502);
    throw err;
  }

  if (msg.stop_reason === "refusal") throw new AnalystError("refused", "Claude declined to analyze this board.", 502);
  if (msg.stop_reason === "max_tokens") throw new AnalystError("too_long", "The analysis ran too long and was cut off. Try again.", 502);
  const parsed = msg.parsed_output;
  if (!parsed) throw new AnalystError("bad_output", "Claude's answer didn't come back in the expected shape. Try again.", 502);
  const inputTokens =
    msg.usage.input_tokens + (msg.usage.cache_creation_input_tokens ?? 0) + (msg.usage.cache_read_input_tokens ?? 0);
  return { analysis: parsed, model: msg.model, inputTokens, outputTokens: msg.usage.output_tokens };
}

interface GoogleError {
  error?: { code?: number; message?: string; status?: string; details?: { reason?: string }[] };
}

/**
 * Gemini through its REST generateContent endpoint, with JSON output held to
 * GEMINI_SCHEMA. The key goes in a header, never the URL. If Google rejects
 * the schema or thinking settings, it retries once with the schema in the
 * prompt instead.
 */
async function askGemini(model: string, prompt: string): Promise<Answer> {
  const key = geminiKey()!;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const post = async (body: unknown) => {
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify(body),
        cache: "no-store",
        signal: AbortSignal.timeout(180_000),
      });
    } catch {
      throw new AnalystError("api", "Couldn't reach Gemini. Check the PC's internet connection.", 502);
    }
    return { res, json: (await res.json().catch(() => null)) as (GeminiResponse & GoogleError) | null };
  };
  const system = { parts: [{ text: ANALYST_SYSTEM }] };
  const thinking = /^gemini-([3-9]|\d{2})/.test(model) ? { thinkingConfig: { thinkingLevel: "HIGH" } } : {};
  let { res, json } = await post({
    systemInstruction: system,
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: { responseMimeType: "application/json", responseJsonSchema: GEMINI_SCHEMA, maxOutputTokens: 32_000, ...thinking },
  });
  const message = () => String(json?.error?.message ?? "").slice(0, 300);
  const keyProblem = () =>
    /api[_ ]?key/i.test(message()) || Boolean(json?.error?.details?.some((d) => /API_KEY/i.test(d.reason ?? "")));
  if (res.status === 400 && !keyProblem() && /schema|json|thinking|field|unknown name|payload/i.test(message())) {
    ({ res, json } = await post({
      systemInstruction: system,
      contents: [{ role: "user", parts: [{ text: `${prompt}\n\nAnswer with only a JSON object matching this JSON Schema:\n${JSON.stringify(GEMINI_SCHEMA)}` }] }],
      generationConfig: { responseMimeType: "application/json", maxOutputTokens: 32_000 },
    }));
  }
  if (!res.ok) {
    if (res.status === 401 || res.status === 403 || keyProblem()) {
      throw new AnalystError("auth", "Google rejected the Gemini key. Check GEMINI_API_KEY in .env.local (make one at aistudio.google.com/apikey).", 502);
    }
    if (res.status === 429) {
      throw new AnalystError("rate_limited", "Gemini's limit for this key was hit (per minute or per day; the daily one resets at midnight Pacific). Try again later.", 429);
    }
    if (res.status === 404) throw new AnalystError("api", `Gemini has no model called ${model}. Remove DESK_AI_MODEL from .env.local to use the default.`, 502);
    throw new AnalystError("api", `Gemini API error ${res.status}: ${message() || "no details"}`, 502);
  }
  const reading = readGemini(json ?? {});
  if (reading.kind === "blocked") throw new AnalystError("refused", `Gemini declined to analyze this board (${reading.reason.toLowerCase()}).`, 502);
  if (reading.kind === "too_long") throw new AnalystError("too_long", "The analysis ran too long and was cut off. Try again.", 502);
  if (reading.kind === "empty") throw new AnalystError("bad_output", `Gemini sent back no answer (${reading.reason.toLowerCase()}). Try again.`, 502);
  const analysis = fromGemini(reading.text);
  if (!analysis) throw new AnalystError("bad_output", "Gemini's answer didn't come back in the expected shape. Try again.", 502);
  return { analysis, model: reading.model ?? model, inputTokens: reading.inputTokens, outputTokens: reading.outputTokens };
}
