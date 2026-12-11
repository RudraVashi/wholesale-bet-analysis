import "server-only";
import { readJson, writeJson } from "@/lib/server/cache";
import { COMPARE_LEAGUES } from "@/lib/server/board";
import { PrizePicksApiError, TASK, ppGet } from "@/lib/server/prizepicks-api";
import { FALLBACK_PAYOUTS } from "@/lib/pricing/pickem";
import type { ApiErrorInfo, LeagueCoverage, PayoutEntry, PayoutTable } from "@/lib/types";

/** Reference data that costs no credits: the payout table and league coverage. */

const PAYOUTS_KEY = "pp-payouts";
const COVERAGE_KEY = "pp-coverage";
const PAYOUT_TTL_MS = 24 * 60 * 60 * 1000;
const COVERAGE_TTL_MS = 10 * 60 * 1000;

type Stamped<T> = { fetchedAt: number; data: T };

type RawPayout = {
  entry_type?: string;
  picks?: number;
  payouts?: { hits?: number; multiplier?: number }[];
  derived?: { break_even_probability?: number };
};

export async function getPayouts(): Promise<PayoutTable> {
  const cached = await readJson<Stamped<PayoutTable>>(PAYOUTS_KEY);
  if (cached && Date.now() - cached.fetchedAt < PAYOUT_TTL_MS) return cached.data;
  try {
    // The keyless twin serves the same official table and spends no credits.
    const { body } = await ppGet<{ data?: RawPayout[]; meta?: { source_url?: string; retrieved_at?: string } }>(
      "/api/v1/demo/payouts",
      { task: TASK.payouts, auth: false },
    );
    const entries: PayoutEntry[] = (body.data ?? [])
      .filter((r) => (r.entry_type === "power" || r.entry_type === "flex") && typeof r.picks === "number")
      .map((r) => ({
        entryType: r.entry_type as "power" | "flex",
        picks: r.picks!,
        payouts: (r.payouts ?? [])
          .filter((p) => typeof p.hits === "number" && typeof p.multiplier === "number")
          .map((p) => ({ hits: p.hits!, multiplier: p.multiplier! })),
        breakEven: r.derived?.break_even_probability ?? NaN,
      }))
      .filter((e) => e.payouts.length > 0 && Number.isFinite(e.breakEven));
    if (entries.length === 0) return cached?.data ?? FALLBACK_PAYOUTS;
    const table: PayoutTable = {
      entries,
      sourceUrl: body.meta?.source_url ?? null,
      retrievedAt: body.meta?.retrieved_at ?? null,
      fallback: false,
    };
    await writeJson(PAYOUTS_KEY, { fetchedAt: Date.now(), data: table });
    return table;
  } catch {
    return cached?.data ?? FALLBACK_PAYOUTS;
  }
}

type RawCoverage = {
  data?: { league?: string; projection_count?: number; status?: string; last_observed_at?: string }[];
  meta?: { observed_at?: string; source_status?: string };
};

export type CoverageResult = {
  leagues: LeagueCoverage[];
  observedAt: string | null;
  sourceStatus: string | null;
  error?: ApiErrorInfo;
};

export async function getCoverage(): Promise<CoverageResult> {
  const cached = await readJson<Stamped<CoverageResult>>(COVERAGE_KEY);
  if (cached && Date.now() - cached.fetchedAt < COVERAGE_TTL_MS) return cached.data;
  try {
    const { body } = await ppGet<RawCoverage>("/api/v1/coverage", {
      task: TASK.coverage,
      auth: true,
      useEtag: true,
    });
    const leagues: LeagueCoverage[] = (body.data ?? [])
      .filter((r) => r.league)
      .map((r) => ({
        league: r.league!,
        projections: r.projection_count ?? 0,
        status: r.status ?? "unknown",
        lastObservedAt: r.last_observed_at ?? null,
        comparable: (COMPARE_LEAGUES as readonly string[]).includes(r.league!),
      }))
      .sort((a, b) => b.projections - a.projections);
    const result: CoverageResult = {
      leagues,
      observedAt: body.meta?.observed_at ?? null,
      sourceStatus: body.meta?.source_status ?? null,
    };
    await writeJson(COVERAGE_KEY, { fetchedAt: Date.now(), data: result });
    return result;
  } catch (err) {
    const info: ApiErrorInfo =
      err instanceof PrizePicksApiError
        ? err.info
        : { code: "unknown", message: "Coverage unavailable" };
    return cached ? { ...cached.data, error: info } : { leagues: [], observedAt: null, sourceStatus: null, error: info };
  }
}
