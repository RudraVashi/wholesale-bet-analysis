import { NextResponse } from "next/server";
import { getStreakStudy } from "@/lib/server/streak-study";

/** Do streaks predict the next game? Built from today's lines and free ESPN logs; no PrizePicks credits. */
export async function GET() {
  try {
    return NextResponse.json(await getStreakStudy(), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return NextResponse.json(
      { error: { code: "streaks_failed", message: err instanceof Error ? err.message : "Streak study failed" } },
      { status: 502 },
    );
  }
}
