import { NextRequest, NextResponse } from "next/server";
import { cachedBoards } from "@/lib/server/board";
import { clearCache } from "@/lib/server/cache";
import { ESPORTS_KEY } from "@/lib/server/esports";
import { USAGE_KEY, apiConfigured, readUsage } from "@/lib/server/prizepicks-api";
import { getCoverage, getPayouts } from "@/lib/server/reference";
import { cachedSlots } from "@/lib/server/slots";
import { isSameOrigin } from "@/lib/server/same-origin";
import type { StatusPayload } from "@/lib/types";

export async function GET() {
  const configured = apiConfigured();
  const [payouts, coverage, boards, slots] = await Promise.all([
    getPayouts(),
    configured ? getCoverage() : Promise.resolve(null),
    cachedBoards(),
    cachedSlots(),
  ]);
  // A league counts as cached when it has a saved board page or a game time loaded.
  const cached = [...boards];
  for (const s of slots) {
    const b = cached.find((c) => c.league === s.league);
    if (b) Object.assign(b, { rows: b.rows + s.rows, fetchedAt: b.fetchedAt > s.fetchedAt ? b.fetchedAt : s.fetchedAt });
    else cached.push(s);
  }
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
