import { NextRequest, NextResponse } from "next/server";
import { getAvailability } from "@/lib/server/context";

/**
 * Who may not play: the NBA, NFL and NHL injury reports and the NHL's starting goalies, from ESPN's
 * public JSON. Free: spends no PrizePicks credits. ?fresh=1 (the Slip's "Check again") reads past
 * the 10-minute copy, at most every two minutes.
 */
export async function GET(req: NextRequest) {
  const payload = await getAvailability(req.nextUrl.searchParams.get("fresh") === "1");
  return NextResponse.json(payload, { headers: { "Cache-Control": "no-store" } });
}
