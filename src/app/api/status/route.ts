import { NextRequest, NextResponse } from "next/server";
import { clearCache } from "@/lib/server/cache";
import { ESPORTS_KEY } from "@/lib/server/esports";
import { USAGE_KEY, apiConfigured, readUsage } from "@/lib/server/prizepicks-api";
import { getCoverage, getPayouts } from "@/lib/server/reference";
import { isSameOrigin } from "@/lib/server/same-origin";
import { savedLeagues } from "@/lib/server/saved-board";
import type { StatusPayload } from "@/lib/types";

export async function GET() {
  const configured = apiConfigured();
  const [payouts, coverage, cached] = await Promise.all([
    getPayouts(),
    configured ? getCoverage() : Promise.resolve(null),
    savedLeagues(),
  ]);
  const payload: StatusPayload = {
    configured,
    usage: await readUsage(),
    payouts,
    coverage: coverage?.leagues ?? [],
    coverageObservedAt: coverage?.observedAt ?? null,
    sourceStatus: coverage?.sourceStatus ?? null,
    cachedLeagues: cached,
    error: configured
      ? coverage?.error
      : { code: "not_configured", message: "Add PRIZEPICKS_API_KEY to .env.local and restart the dev server." },
  };
  return NextResponse.json(payload);
}

/** Clears cached API answers (not the credit ledger). */
export async function DELETE(req: NextRequest) {
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: { code: "forbidden", message: "Cross-site request refused" } }, { status: 403 });
  }
  return NextResponse.json({ cleared: await clearCache([USAGE_KEY, ESPORTS_KEY]) });
}
