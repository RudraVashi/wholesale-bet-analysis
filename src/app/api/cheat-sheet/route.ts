import { NextRequest, NextResponse } from "next/server";
import { getCheatSheets } from "@/lib/server/cheat-sheet";

/**
 * The API's free public cheat sheet, every sport. Keyless: spends no credits.
 * ?fresh=1 (the "Check again" button) reads past the 10-minute cache, at most once a minute.
 */
export async function GET(req: NextRequest) {
  const fresh = req.nextUrl.searchParams.get("fresh") === "1";
  return NextResponse.json(await getCheatSheets(fresh), { headers: { "Cache-Control": "no-store" } });
}
