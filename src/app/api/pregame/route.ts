import { NextRequest, NextResponse } from "next/server";
import { getCheatSheets } from "@/lib/server/cheat-sheet";
import { pregameStatus, setPregameCap } from "@/lib/server/pregame";
import { isSameOrigin } from "@/lib/server/same-origin";

const status = async () => NextResponse.json(await pregameStatus((await getCheatSheets()).sheets.flatMap((s) => s.rows)), { headers: { "Cache-Control": "no-store" } });

/** The check before games: how it stands. Spends nothing. */
export async function GET() {
  return status();
}

/** Sets how many credits a day it may use (0 to 3); this app's own pages only. */
export async function POST(req: NextRequest) {
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: { code: "forbidden", message: "Cross-site request refused" } }, { status: 403 });
  }
  const body = (await req.json().catch(() => ({}))) as { cap?: unknown };
  if (typeof body.cap !== "number" || !Number.isFinite(body.cap)) {
    return NextResponse.json({ error: { code: "bad_cap", message: "Send a number from 0 to 3" } }, { status: 400 });
  }
  await setPregameCap(body.cap);
  return status();
}
